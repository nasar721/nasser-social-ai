-- Reconcile Meta publishing outcomes before pg_net's default response retention expires.
-- This function never sends posts; it only records provider responses and marks stale requests ambiguous.
create or replace function private.reconcile_meta_adkar_publish_results()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_resolved integer := 0;
  v_stale integer := 0;
begin
  with response_rows as (
    select
      l.ctid as row_tid,
      r.status_code,
      r.content,
      r.timed_out,
      r.error_msg,
      r.created,
      case
        when r.status_code between 200 and 299
          and not coalesce(r.timed_out, false)
          and r.error_msg is null
          and pg_catalog.jsonb_typeof(
            case when pg_catalog.jsonb_typeof(
              pg_catalog.to_jsonb(r.content)::jsonb
            ) = 'object' then r.content::jsonb else '{}'::jsonb end
          ) = 'object'
          and nullif((r.content::jsonb)->>'id', '') is not null
        then 'published'
        when r.status_code between 400 and 499
          and not coalesce(r.timed_out, false)
          and r.error_msg is null
        then 'failed'
        else 'ambiguous'
      end as new_status,
      case
        when r.status_code between 200 and 299
          and not coalesce(r.timed_out, false)
          and r.error_msg is null
        then nullif((r.content::jsonb)->>'id', '')
        else null
      end as post_id,
      case
        when r.status_code between 200 and 299
          and not coalesce(r.timed_out, false)
          and r.error_msg is null
          and nullif((r.content::jsonb)->>'id', '') is not null
        then 'https://www.facebook.com/' || ((r.content::jsonb)->>'id')
        else null
      end as post_permalink,
      case
        when r.status_code between 200 and 299
          and not coalesce(r.timed_out, false)
          and r.error_msg is null
          and nullif((r.content::jsonb)->>'id', '') is not null
        then null
        when r.status_code between 400 and 499
          and not coalesce(r.timed_out, false)
          and r.error_msg is null
        then coalesce((r.content::jsonb #>> '{error,code}'), 'meta_publish_failed')
        else coalesce(nullif(r.error_msg, ''), 'provider_response_uncertain')
      end as new_error_code,
      r.status_code as new_http_status,
      case
        when r.status_code between 200 and 299
          and not coalesce(r.timed_out, false)
          and r.error_msg is null
          and nullif((r.content::jsonb)->>'id', '') is not null
        then r.created
        else null
      end as new_published_at
    from public.meta_adkar_publish_log l
    join net._http_response r on r.id = l.request_id
    where l.status in ('publishing','ambiguous','failed')
      and l.provider_post_id is null
      and l.request_id is not null
  ),
  updated as (
    update public.meta_adkar_publish_log l
    set status = x.new_status,
        provider_post_id = x.post_id,
        permalink = x.post_permalink,
        error_code = x.new_error_code,
        http_status = x.new_http_status,
        published_at = x.new_published_at
    from response_rows x
    where l.ctid = x.row_tid
    returning 1
  )
  select count(*) into v_resolved from updated;

  update public.meta_adkar_publish_log l
  set status = 'ambiguous',
      error_code = 'stale_publish_result_unknown'
  where l.status = 'publishing'
    and l.created_at < now() - interval '30 minutes'
    and not exists (
      select 1 from net._http_response r where r.id = l.request_id
    );

  get diagnostics v_stale = row_count;

  return jsonb_build_object(
    'ok', true,
    'resolved', v_resolved,
    'marked_ambiguous', v_stale,
    'sent_posts', 0
  );
end;
$function$;

do $schedule$
begin
  if not exists (
    select 1 from cron.job
    where jobname = 'nasser-meta-adkar-reconcile-every-5-min'
  ) then
    perform cron.schedule(
      'nasser-meta-adkar-reconcile-every-5-min',
      '*/5 * * * *',
      'select private.reconcile_meta_adkar_publish_results();'
    );
  end if;
end;
$schedule$;
