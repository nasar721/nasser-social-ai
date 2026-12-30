
alter table private.adkar_publish_log
  drop constraint if exists adkar_publish_log_status_check;

alter table private.adkar_publish_log
  add constraint adkar_publish_log_status_check
  check (status = any (array['queued'::text, 'published'::text, 'failed'::text, 'ambiguous'::text]));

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
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('mastodon-adkar-publish')) then
    return jsonb_build_object('ok', false, 'reason', 'already_running');
  end if;

  if not exists (
    select 1 from private.adkar_settings
    where id = 1 and enabled
  ) then
    return jsonb_build_object('ok', false, 'reason', 'disabled');
  end if;

  update private.adkar_publish_log l
  set status = case
        when r.status_code between 200 and 299
          and not coalesce(r.timed_out, false)
          and r.error_msg is null
          and coalesce(r.content ~ '"id"\s*:\s*"[^"]+"', false)
        then 'published'
        when r.status_code between 400 and 499
          and not coalesce(r.timed_out, false)
          and r.error_msg is null
        then 'failed'
        else 'ambiguous'
      end,
      http_status = r.status_code,
      published_at = case
        when r.status_code between 200 and 299
          and not coalesce(r.timed_out, false)
          and r.error_msg is null
          and coalesce(r.content ~ '"id"\s*:\s*"[^"]+"', false)
        then r.created
        else null
      end
  from net._http_response r
  where l.request_id = r.id
    and l.status = 'queued';

  update private.adkar_publish_log l
  set status = 'ambiguous'
  where l.status = 'queued'
    and l.created_at < now() - interval '30 minutes'
    and not exists (
      select 1 from net._http_response r where r.id = l.request_id
    );

  if exists (
    select 1 from private.adkar_publish_log
    where status in ('queued', 'ambiguous')
  ) then
    return jsonb_build_object('ok', false, 'reason', 'previous_request_requires_review');
  end if;

  select a.id, c.instance_url, c.access_token
  into v_account
  from private.adkar_settings s
  join public.social_accounts a
    on a.id = s.social_account_id
  join public.mastodon_credentials c
    on c.social_account_id = a.id and c.user_id = a.user_id
  where s.id = 1
    and s.enabled
    and a.provider = 'mastodon'
    and a.connection_status = 'connected'
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'mastodon_not_connected');
  end if;

  select cat.key as category,
         item->>'content' as content,
         md5(item->>'content') as content_hash
  into v_item
  from private.adkar_source src
  cross join lateral jsonb_each(src.data) as cat(key, value)
  cross join lateral jsonb_array_elements(cat.value) as item
  where nullif(trim(item->>'content'), '') is not null
    and char_length(trim(item->>'content')) <= 500
    and not exists (
      select 1
      from private.adkar_publish_log l
      where l.content_hash = md5(item->>'content')
    )
  order by random()
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'no_unused_adkar_available_within_500_characters');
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

  insert into private.adkar_publish_log
    (content_hash, category, content, request_id, status)
  values
    (v_item.content_hash, v_item.category, v_item.content, v_request_id, 'queued');

  return jsonb_build_object(
    'ok', true,
    'queued', true,
    'category', v_item.category,
    'request_id', v_request_id
  );
end;
$function$;
