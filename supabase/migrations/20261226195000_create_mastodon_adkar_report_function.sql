-- User-scoped report data for the existing private Mastodon Adkar automation.
-- This migration only exposes read-only aggregate/report data to service_role.
-- It does not modify automation settings or publish/retry any social post.

create or replace function public.get_mastodon_adkar_report(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  with account as (
    select s.enabled, s.timezone, s.interval_minutes
    from private.adkar_settings as s
    join public.social_accounts as a on a.id = s.social_account_id
    where s.id = 1 and a.user_id = p_user_id
    limit 1
  ),
  logs as (
    select l.status, l.created_at, l.published_at, l.http_status
    from private.adkar_publish_log as l
    cross join account
  ),
  counts as (
    select coalesce(
      pg_catalog.jsonb_object_agg(grouped.status, grouped.total),
      '{}'::jsonb
    ) as value
    from (
      select status, pg_catalog.count(*) as total
      from logs
      group by status
    ) as grouped
  ),
  recent as (
    select coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'status', latest.status,
          'created_at', latest.created_at,
          'published_at', latest.published_at,
          'http_status', latest.http_status
        ) order by latest.created_at desc
      ),
      '[]'::jsonb
    ) as value
    from (
      select * from logs order by created_at desc limit 10
    ) as latest
  )
  select pg_catalog.jsonb_build_object(
    'config', (select pg_catalog.to_jsonb(account) from account),
    'counts', (select value from counts),
    'recent', (select value from recent)
  );
$function$;

revoke all on function public.get_mastodon_adkar_report(uuid) from public, anon, authenticated;
grant execute on function public.get_mastodon_adkar_report(uuid) to service_role;
