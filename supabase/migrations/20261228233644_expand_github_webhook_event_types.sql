alter table public.github_webhook_events drop constraint if exists github_webhook_events_event_name_check;
alter table public.github_webhook_events add constraint github_webhook_events_event_name_check check (event_name ~ '^[a-z_]{1,80}$');
create index if not exists github_webhook_events_event_name_received_at_idx on public.github_webhook_events (event_name, received_at desc);