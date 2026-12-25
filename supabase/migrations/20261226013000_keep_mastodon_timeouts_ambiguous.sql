-- A timed-out/erroring HTTP response does not prove that Mastodon rejected
-- the status. Keep such outcomes ambiguous so their content is never retried.
do $patch$
declare
  v_definition text;
  v_old text := $old$
  update private.adkar_publish_log l
  set status = case when r.status_code between 200 and 299 then 'published' else 'failed' end,
      http_status = r.status_code,
      published_at = case when r.status_code between 200 and 299 then r.created else null end
  from net._http_response r
  where l.request_id = r.id
    and l.status in ('queued','ambiguous');
$old$;
  v_new text := $new$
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
$new$;
begin
  select pg_get_functiondef('private.publish_adkar()'::regprocedure)
    into v_definition;

  if position(v_old in v_definition) = 0 then
    raise exception 'Expected Mastodon response reconciliation block was not found; refusing to patch a changed function.';
  end if;

  v_definition := replace(v_definition, v_old, v_new);
  execute v_definition;
end
$patch$;
