-- Safely parse Meta provider response bodies before JSON field access.
-- Invalid, empty, or non-object response bodies remain ambiguous; they are never retried.
create or replace function private.try_parse_jsonb(p_value text)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $function$
begin
  if p_value is null or btrim(p_value) = '' then
    return null;
  end if;
  return p_value::jsonb;
exception
  when others then
    return null;
end;
$function$;

create or replace function private.reconcile_meta_adkar_publish_results()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_resolved integer := 0;
  v_stale integer := 0;
begin
  with response_rows as (
    select
      l.ctid as row_tid,
      r.status_code,
      parsed.payload,
      r.timed_out,
      r.error_msg,
      r.created,
      case
        when r.status_code between 200 and 299
          and not coalesce(r.timed_out, false)
          and r.error_msg is null
          and pg_catalog.jsonb_typeof(parsed.payload) = 'object'
          and nullif(parsed.payload ->> 'id', '') is not null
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
          and pg_catalog.jsonb_typeof(parsed.payload) = 'object'
        then nullif(parsed.payload ->> 'id', '')
        else null
      end as post_id,
      case
        when r.status_code between 200 and 299
          and not coalesce(r.timed_out, false)
          and r.error_msg is null
          and pg_catalog.jsonb_typeof(parsed.payload) = 'object'
          and nullif(parsed.payload ->> 'id', '') is not null
        then 'https://www.facebook.com/' || (parsed.payload ->> 'id')
        else null
      end as post_permalink,
      case
        when r.status_code between 200 and 299
          and not coalesce(r.timed_out, false)
          and r.error_msg is null
          and pg_catalog.jsonb_typeof(parsed.payload) = 'object'
          and nullif(parsed.payload ->> 'id', '') is not null
        then null
        when r.status_code between 400 and 499
          and not coalesce(r.timed_out, false)
          and r.error_msg is null
        then coalesce(
          case when pg_catalog.jsonb_typeof(parsed.payload) = 'object'
            then parsed.payload #>> '{error,code}' end,
          'meta_publish_failed'
        )
        else coalesce(nullif(r.error_msg, ''), 'provider_response_uncertain')
      end as new_error_code,
      r.status_code as new_http_status,
      case
        when r.status_code between 200 and 299
          and not coalesce(r.timed_out, false)
          and r.error_msg is null
          and pg_catalog.jsonb_typeof(parsed.payload) = 'object'
          and nullif(parsed.payload ->> 'id', '') is not null
        then r.created
        else null
      end as new_published_at
    from public.meta_adkar_publish_log l
    join net._http_response r on r.id = l.request_id
    cross join lateral (
      select private.try_parse_jsonb(r.content) as payload
    ) parsed
    where l.status in ('publishing', 'ambiguous', 'failed')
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

-- Ensure the reconciliation job exists even when this migration is applied independently.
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

-- Keep both SECURITY DEFINER functions inaccessible to client-facing roles.
revoke all on function private.try_parse_jsonb(text) from public, anon, authenticated;
revoke all on function private.reconcile_meta_adkar_publish_results() from public, anon, authenticated;

do $test$
begin
  if (private.try_parse_jsonb('{"id":"valid"}') ->> 'id') <> 'valid' then
    raise exception 'safe JSON parser valid-object test failed';
  end if;
  if private.try_parse_jsonb('not-json') is not null then
    raise exception 'safe JSON parser malformed-body test failed';
  end if;
  if private.try_parse_jsonb('') is not null then
    raise exception 'safe JSON parser empty-body test failed';
  end if;
end;
$test$;
