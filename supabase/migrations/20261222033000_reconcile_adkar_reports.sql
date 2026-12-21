-- Reconcile confirmed Adkar responses and expose a minimal, user-scoped report.
-- This migration never retries a provider request or creates a social post.

-- Add an explicit state for requests whose remote outcome cannot be proven.
alter table private.adkar_publish_log
  drop constraint if exists adkar_publish_log_status_check;
alter table private.adkar_publish_log
  add constraint adkar_publish_log_status_check
  check (status = any (array['queued','published','failed','ambiguous']::text[]));

alter table public.meta_adkar_publish_log
  drop constraint if exists meta_adkar_publish_log_status_check;
alter table public.meta_adkar_publish_log
  add constraint meta_adkar_publish_log_status_check
  check (status = any (array['publishing','published','failed','ambiguous']::text[]));

update private.adkar_publish_log l
set status = 'published',
    http_status = r.status_code,
    published_at = r.created
from net._http_response r
where l.request_id = r.id
  and l.status = 'queued'
  and r.status_code between 200 and 299
  and nullif((r.content::jsonb)->>'id', '') is not null;

update public.meta_adkar_publish_log l
set status = 'ambiguous',
    error_code = 'provider_response_missing'
where l.status = 'publishing'
  and l.created_at < now() - interval '30 minutes'
  and not exists (
    select 1 from net._http_response r where r.id = l.request_id
  );

-- Preserve the Meta queue's normal operation, but never retry the same
-- ambiguous content: the existing content-hash check covers all log statuses.
do $patch$
declare
  v_definition text;
  v_old_timeout text := $old$
  update public.meta_adkar_publish_log
  set status = 'failed', error_code = 'network_timeout'
  where status = 'publishing'
    and created_at < now() - interval '30 minutes';
$old$;
  v_new_timeout text := $new$
  update public.meta_adkar_publish_log
  set status = 'ambiguous', error_code = 'provider_response_missing'
  where status = 'publishing'
    and created_at < now() - interval '30 minutes'
    and not exists (
      select 1 from net._http_response r
      where r.id = public.meta_adkar_publish_log.request_id
    );
$new$;
begin
  select pg_get_functiondef('private.publish_meta_adkar_daily()'::regprocedure)
    into v_definition;
  if position(v_old_timeout in v_definition) = 0 then
    raise exception 'Expected Meta Adkar timeout block was not found; refusing to patch a changed function.';
  end if;
  v_definition := replace(v_definition, v_old_timeout, v_new_timeout);
  execute v_definition;
end
$patch$;

-- Expire old Mastodon requests without a recorded response. Keep the
-- automation available for different content, but exclude ambiguous content
-- hashes so the exact same item is never blindly retried.
do $mastodon_patch$
declare
  v_definition text;
  v_old_guard text := $old$if exists (select 1 from private.adkar_publish_log where status = 'queued') then
    return jsonb_build_object('ok', false, 'reason', 'previous_request_pending');
  end if;$old$;
  v_new_guard text := $new$update private.adkar_publish_log
  set status = 'ambiguous'
  where status = 'queued'
    and created_at < now() - interval '30 minutes'
    and not exists (
      select 1 from net._http_response r
      where r.id = private.adkar_publish_log.request_id
    );

  if exists (
    select 1 from private.adkar_publish_log
    where status = 'queued'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'previous_request_pending');
  end if;$new$;
  v_old_first_filter text := 'and l.status in (''queued'',''published'')';
  v_new_first_filter text := 'and l.status in (''queued'',''published'',''ambiguous'')';
  v_old_fallback text := $old$    where nullif(trim(item->>'content'), '') is not null
      and md5(item->>'content') <> coalesce(
        (select content_hash from private.adkar_publish_log
         where status = 'published' order by published_at desc nulls last limit 1), ''
      )$old$;
  v_new_fallback text := $new$    where nullif(trim(item->>'content'), '') is not null
      and md5(item->>'content') <> coalesce(
        (select content_hash from private.adkar_publish_log
         where status = 'published' order by published_at desc nulls last limit 1), ''
      )
      and not exists (
        select 1 from private.adkar_publish_log l
        where l.content_hash = md5(item->>'content')
          and l.status = 'ambiguous'
      )$new$;
begin
  select pg_get_functiondef('private.publish_adkar()'::regprocedure)
    into v_definition;
  if position(v_old_guard in v_definition) = 0
     or position(v_old_first_filter in v_definition) = 0
     or position(v_old_fallback in v_definition) = 0 then
    raise exception 'Expected Mastodon Adkar safety fragments were not found; refusing to patch a changed function.';
  end if;
  v_definition := replace(v_definition, v_old_guard, v_new_guard);
  v_definition := replace(v_definition, v_old_first_filter, v_new_first_filter);
  v_definition := replace(v_definition, v_old_fallback, v_new_fallback);
  execute v_definition;
end
$mastodon_patch$;

create or replace function public.get_mastodon_adkar_report(p_user_id uuid)
returns jsonb
language sql
security definer
set search_path = ''
as $function$
  with account as (
    select s.enabled, s.timezone, s.interval_minutes
    from private.adkar_settings s
    join public.social_accounts a on a.id = s.social_account_id
    where s.id = 1 and a.user_id = p_user_id
    limit 1
  ),
  logs as (
    select l.status, l.created_at, l.published_at, l.http_status
    from private.adkar_publish_log l
    cross join account
  ),
  counts as (
    select coalesce(jsonb_object_agg(status, total), '{}'::jsonb) as value
    from (select status, count(*) as total from logs group by status) grouped
  ),
  recent as (
    select coalesce(
      jsonb_agg(jsonb_build_object(
        'status', status,
        'created_at', created_at,
        'published_at', published_at,
        'http_status', http_status
      ) order by created_at desc),
      '[]'::jsonb
    ) as value
    from (select * from logs order by created_at desc limit 10) latest
  )
  select jsonb_build_object(
    'config', (select to_jsonb(account) from account),
    'counts', (select value from counts),
    'recent', (select value from recent)
  );
$function$;

revoke all on function public.get_mastodon_adkar_report(uuid) from public, anon, authenticated;
grant execute on function public.get_mastodon_adkar_report(uuid) to service_role;
