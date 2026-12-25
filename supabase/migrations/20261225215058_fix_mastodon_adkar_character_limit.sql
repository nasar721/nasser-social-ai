-- Keep automatically selected Mastodon Adkar within the instance's 500-character status limit.
-- Existing failed/queued requests are not retried; the publisher still records their final response first.

create or replace function private.publish_adkar()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_account record;
  v_item record;
  v_request_id bigint;
begin
  if not exists (select 1 from private.adkar_settings where id = 1 and enabled) then
    return jsonb_build_object('ok', false, 'reason', 'disabled');
  end if;

  update private.adkar_publish_log l
  set status = case when r.status_code between 200 and 299 then 'published' else 'failed' end,
      http_status = r.status_code,
      published_at = case when r.status_code between 200 and 299 then r.created else null end
  from net._http_response r
  where l.request_id = r.id and l.status = 'queued';

  if exists (select 1 from private.adkar_publish_log where status = 'queued') then
    return jsonb_build_object('ok', false, 'reason', 'previous_request_pending');
  end if;

  select a.id, c.instance_url, c.access_token
  into v_account
  from private.adkar_settings s
  join public.social_accounts a on a.id = s.social_account_id
  join public.mastodon_credentials c on c.social_account_id = a.id and c.user_id = a.user_id
  where s.id = 1 and s.enabled and a.provider = 'mastodon' and a.connection_status = 'connected'
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'mastodon_not_connected');
  end if;

  select cat.key as category, trim(item->>'content') as content,
         md5(trim(item->>'content')) as content_hash
  into v_item
  from private.adkar_source src
  cross join lateral jsonb_each(src.data) as cat(key, value)
  cross join lateral jsonb_array_elements(cat.value) as item
  where nullif(trim(item->>'content'), '') is not null
    and char_length(trim(item->>'content')) <= 500
    and not exists (
      select 1 from private.adkar_publish_log l
      where l.content_hash = md5(trim(item->>'content'))
        and l.status in ('queued','published')
    )
  order by random()
  limit 1;

  if not found then
    select cat.key as category, trim(item->>'content') as content,
           md5(trim(item->>'content')) as content_hash
    into v_item
    from private.adkar_source src
    cross join lateral jsonb_each(src.data) as cat(key, value)
    cross join lateral jsonb_array_elements(cat.value) as item
    where nullif(trim(item->>'content'), '') is not null
      and char_length(trim(item->>'content')) <= 500
      and md5(trim(item->>'content')) <> coalesce(
        (select content_hash from private.adkar_publish_log
         where status = 'published' order by published_at desc nulls last limit 1), ''
      )
    order by random()
    limit 1;
  end if;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'no_adkar_available_within_500_characters');
  end if;

  v_request_id := net.http_post(
    url := v_account.instance_url || '/api/v1/statuses',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || v_account.access_token,
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object('status', v_item.content, 'visibility', 'public'),
    timeout_milliseconds := 10000
  );

  insert into private.adkar_publish_log(content_hash, category, content, request_id, status)
  values (v_item.content_hash, v_item.category, v_item.content, v_request_id, 'queued');

  return jsonb_build_object('ok', true, 'queued', true, 'category', v_item.category, 'request_id', v_request_id);
end;
$function$;
