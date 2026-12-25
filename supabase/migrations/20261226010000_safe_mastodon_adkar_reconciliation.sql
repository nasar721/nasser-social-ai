-- Safe Mastodon Adkar publishing: reconcile outcomes, avoid blind retries,
-- and learn the connected instance's advertised status character limit.
-- This migration does not publish content while it is being applied.

create table if not exists private.mastodon_instance_limits (
  instance_url text primary key,
  max_characters integer not null default 500 check (max_characters > 0),
  requested_at timestamptz,
  request_id bigint,
  updated_at timestamptz not null default now()
);

alter table private.adkar_publish_log
  drop constraint if exists adkar_publish_log_status_check;
alter table private.adkar_publish_log
  add constraint adkar_publish_log_status_check
  check (status = any (array['queued','published','failed','ambiguous']::text[]));

create or replace function private.publish_adkar()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_account record;
  v_item record;
  v_limit record;
  v_response record;
  v_request_id bigint;
  v_detected_limit integer;
  v_max_characters integer := 500;
  v_status_config jsonb;
begin
  if not pg_try_advisory_xact_lock(827341, 1) then
    return jsonb_build_object('ok', false, 'reason', 'publisher_already_running');
  end if;

  if not exists (select 1 from private.adkar_settings where id = 1 and enabled) then
    return jsonb_build_object('ok', false, 'reason', 'disabled');
  end if;

  -- Resolve every request for which a provider response has arrived.
  -- An ambiguous request is never resent; a late response can still resolve it.
  update private.adkar_publish_log l
  set status = case
        when r.status_code between 200 and 299
          and not coalesce(r.timed_out, false)
          and r.error_msg is null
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
        then r.created
        else null
      end
  from net._http_response r
  where l.request_id = r.id
    and l.status in ('queued','ambiguous');

  -- A request with no response after 30 minutes becomes ambiguous, not failed.
  update private.adkar_publish_log l
  set status = 'ambiguous'
  where l.status = 'queued'
    and l.created_at < now() - interval '30 minutes'
    and not exists (select 1 from net._http_response r where r.id = l.request_id);

  if exists (select 1 from private.adkar_publish_log where status = 'queued') then
    return jsonb_build_object('ok', false, 'reason', 'previous_request_pending');
  end if;

  select a.id, c.instance_url, c.access_token
  into v_account
  from private.adkar_settings s
  join public.social_accounts a on a.id = s.social_account_id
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

  insert into private.mastodon_instance_limits(instance_url, max_characters)
  values (v_account.instance_url, 500)
  on conflict (instance_url) do nothing;

  select * into v_limit
  from private.mastodon_instance_limits
  where instance_url = v_account.instance_url
  for update;

  -- Consume a previously queued, unauthenticated /api/v2/instance lookup.
  if v_limit.request_id is not null then
    select r.status_code, r.content, r.timed_out, r.error_msg
    into v_response
    from net._http_response r
    where r.id = v_limit.request_id;

    if found then
      v_detected_limit := null;
      if v_response.status_code between 200 and 299
         and not coalesce(v_response.timed_out, false)
         and v_response.error_msg is null then
        begin
          v_status_config := v_response.content::jsonb;
          v_detected_limit :=
            nullif(v_status_config #>> '{configuration,statuses,max_characters}', '')::integer;
        exception when others then
          v_detected_limit := null;
        end;
      end if;

      update private.mastodon_instance_limits
      set max_characters = case when v_detected_limit > 0
                                then v_detected_limit else max_characters end,
          request_id = null,
          updated_at = now()
      where instance_url = v_account.instance_url;
    elsif coalesce(v_limit.requested_at, '-infinity'::timestamptz) < now() - interval '30 minutes' then
      -- The metadata lookup itself stalled; keep the conservative cached value.
      update private.mastodon_instance_limits
      set request_id = null,
          requested_at = now() - interval '25 hours'
      where instance_url = v_account.instance_url;
    end if;
  end if;

  select * into v_limit
  from private.mastodon_instance_limits
  where instance_url = v_account.instance_url;

  -- Refresh the public instance metadata at most once per day.
  if v_limit.request_id is null
     and (v_limit.requested_at is null or v_limit.requested_at < now() - interval '24 hours') then
    v_request_id := net.http_get(
      url := rtrim(v_account.instance_url, '/') || '/api/v2/instance',
      timeout_milliseconds := 10000
    );
    update private.mastodon_instance_limits
    set requested_at = now(),
        request_id = v_request_id
    where instance_url = v_account.instance_url;
  end if;

  v_max_characters := greatest(1, coalesce(v_limit.max_characters, 500) - 20);

  -- Use the same trimmed text for length checks, hashing, and publishing.
  -- A 20-character safety margin avoids edge differences in Unicode counting.
  select cat.key as category,
         trim(item->>'content') as content,
         md5(trim(item->>'content')) as content_hash
  into v_item
  from private.adkar_source src
  cross join lateral jsonb_each(src.data) as cat(key, value)
  cross join lateral jsonb_array_elements(cat.value) as item
  where nullif(trim(item->>'content'), '') is not null
    and char_length(trim(item->>'content')) <= v_max_characters
    and not exists (
      select 1 from private.adkar_publish_log l
      where l.content_hash = md5(trim(item->>'content'))
        and l.status in ('queued','published','ambiguous')
    )
  order by random()
  limit 1;

  if not found then
    select cat.key as category,
           trim(item->>'content') as content,
           md5(trim(item->>'content')) as content_hash
    into v_item
    from private.adkar_source src
    cross join lateral jsonb_each(src.data) as cat(key, value)
    cross join lateral jsonb_array_elements(cat.value) as item
    where nullif(trim(item->>'content'), '') is not null
      and char_length(trim(item->>'content')) <= v_max_characters
      and md5(trim(item->>'content')) <> coalesce(
        (select content_hash from private.adkar_publish_log
         where status = 'published'
         order by published_at desc nulls last limit 1), ''
      )
      and not exists (
        select 1 from private.adkar_publish_log l
        where l.content_hash = md5(trim(item->>'content'))
          and l.status = 'ambiguous'
      )
    order by random()
    limit 1;
  end if;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'reason', 'no_adkar_available_within_safe_instance_limit',
      'max_characters', v_max_characters
    );
  end if;

  v_request_id := net.http_post(
    url := rtrim(v_account.instance_url, '/') || '/api/v1/statuses',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || v_account.access_token,
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object('status', v_item.content, 'visibility', 'public'),
    timeout_milliseconds := 15000
  );

  insert into private.adkar_publish_log(content_hash, category, content, request_id, status)
  values (v_item.content_hash, v_item.category, v_item.content, v_request_id, 'queued');

  return jsonb_build_object(
    'ok', true,
    'queued', true,
    'category', v_item.category,
    'request_id', v_request_id,
    'safe_character_limit', v_max_characters
  );
end;
$function$;
