
alter table public.meta_adkar_publish_log
  add column if not exists request_id bigint;

create or replace function private.publish_meta_adkar_daily()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := '18225b3f-43a2-4d5f-b2ee-2cf7108e6018';
  v_targets uuid[] := array[
    '6da6ed62-73fe-4429-a3f4-41c548244a42'::uuid,
    '8e0a513b-ef4c-4b6e-a7a3-82d345d43409'::uuid
  ];
  v_ready integer;
  v_item record;
  v_account record;
  v_request_id bigint;
  v_post text;
  v_hash text;
  v_sent integer := 0;
begin
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('meta-adkar-daily-publish')) then
    return jsonb_build_object('ok', false, 'reason', 'already_running');
  end if;

  -- Reconcile asynchronous Meta responses from the previous run.
  update public.meta_adkar_publish_log l
  set status = case
        when r.status_code between 200 and 299
          and nullif((r.content::jsonb)->>'id', '') is not null
        then 'published' else 'failed' end,
      provider_post_id = nullif((r.content::jsonb)->>'id', ''),
      permalink = case
        when nullif((r.content::jsonb)->>'id', '') is not null
        then 'https://www.facebook.com/' || (r.content::jsonb)->>'id'
        else null end,
      http_status = r.status_code,
      error_code = case
        when r.status_code between 200 and 299
          and nullif((r.content::jsonb)->>'id', '') is not null
        then null
        else coalesce((r.content::jsonb #>> '{error,code}'), 'meta_publish_failed') end,
      published_at = case
        when r.status_code between 200 and 299
          and nullif((r.content::jsonb)->>'id', '') is not null
        then r.created else null end
  from net._http_response r
  where l.request_id = r.id and l.status = 'publishing';

  update public.meta_adkar_publish_log
  set status = 'failed', error_code = 'network_timeout'
  where status = 'publishing'
    and created_at < now() - interval '30 minutes';

  if exists (
    select 1 from public.meta_adkar_publish_log
    where social_account_id = any(v_targets) and status = 'publishing'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'previous_request_pending');
  end if;

  -- Both explicitly approved Pages must still be connected and authorized.
  select count(*) into v_ready
  from public.social_accounts a
  join public.meta_page_credentials c
    on c.social_account_id = a.id and c.user_id = a.user_id
  where a.id = any(v_targets)
    and a.user_id = v_user_id
    and a.provider = 'meta'
    and a.account_kind = 'page'
    and a.connection_status = 'connected'
    and nullif(a.external_account_id, '') is not null
    and nullif(c.page_access_token, '') is not null
    and coalesce(c.tasks, '[]'::jsonb) ?| array[
      'CREATE_CONTENT','PROFILE_PLUS_CREATE_CONTENT','MANAGE',
      'PROFILE_PLUS_MANAGE','PROFILE_PLUS_FULL_CONTROL'
    ];

  if v_ready <> cardinality(v_targets) then
    return jsonb_build_object('ok', false, 'reason', 'page_connection_or_permission_missing');
  end if;

  -- Choose one fresh item from the user's synchronized Adkar source.
  select e.key as category, item->>'content' as content
  into v_item
  from private.adkar_source src
  cross join lateral jsonb_each(src.data) e
  cross join lateral jsonb_array_elements(e.value) item
  where nullif(pg_catalog.btrim(item->>'content'), '') is not null
    and not exists (
      select 1 from public.meta_adkar_publish_log l
      where l.content_hash = pg_catalog.md5(
        '🌿 ' || e.key || E'\n\n' || pg_catalog.btrim(item->>'content') ||
        E'\n\n🤍 اجعل ذكر الله رفيق يومك. #أذكار #ذكر_الله'
      )
        and l.social_account_id = any(v_targets)
    )
  order by random()
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'no_new_adkar_available');
  end if;

  v_post := '🌿 ' || v_item.category || E'\n\n' ||
    pg_catalog.btrim(v_item.content) ||
    E'\n\n🤍 اجعل ذكر الله رفيق يومك. #أذكار #ذكر_الله';
  v_hash := pg_catalog.md5(v_post);

  for v_account in
    select a.id, a.external_account_id, c.page_access_token
    from public.social_accounts a
    join public.meta_page_credentials c
      on c.social_account_id = a.id and c.user_id = a.user_id
    where a.id = any(v_targets)
      and a.user_id = v_user_id
      and a.provider = 'meta'
      and a.account_kind = 'page'
      and a.connection_status = 'connected'
    order by a.id
  loop
    insert into public.meta_adkar_publish_log
      (user_id, social_account_id, content_hash, content, status)
    values
      (v_user_id, v_account.id, v_hash, v_post, 'publishing');

    begin
      v_request_id := net.http_post(
        url := 'https://graph.facebook.com/v27.0/' ||
          v_account.external_account_id || '/feed',
        headers := jsonb_build_object(
          'Authorization', 'Bearer ' || v_account.page_access_token,
          'Content-Type', 'application/x-www-form-urlencoded'
        ),
        body := jsonb_build_object('message', v_post),
        timeout_milliseconds := 15000
      );

      update public.meta_adkar_publish_log
      set request_id = v_request_id
      where social_account_id = v_account.id and content_hash = v_hash;
      v_sent := v_sent + 1;
    exception when others then
      update public.meta_adkar_publish_log
      set status = 'failed', error_code = 'request_enqueue_failed'
      where social_account_id = v_account.id and content_hash = v_hash;
    end;
  end loop;

  return jsonb_build_object('ok', v_sent = cardinality(v_targets), 'queued_pages', v_sent);
end;
$$;

revoke all on function private.publish_meta_adkar_daily() from public, anon, authenticated;

select cron.schedule(
  'nasser-facebook-adkar-daily',
  '0 6 * * *',
  $job$select private.publish_meta_adkar_daily();$job$
);
