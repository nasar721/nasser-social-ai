create table if not exists public.github_webhook_events (
    id uuid primary key default gen_random_uuid(),
    delivery_id text not null unique,
    event_name text not null check (event_name in ('push', 'pull_request')),
    action text,
    repository_id bigint,
    repository_full_name text,
    sender_login text,
    installation_id bigint,
    ref text,
    head_sha text,
    base_ref text,
    pull_request_number bigint,
    processing_status text not null default 'received'
      check (processing_status in ('received', 'processed', 'ignored', 'failed')),
    summary jsonb not null default '{}'::jsonb,
    received_at timestamptz not null default now()
  );

  create index if not exists github_webhook_events_received_at_idx
    on public.github_webhook_events (received_at desc);

  create index if not exists github_webhook_events_repository_idx
    on public.github_webhook_events (repository_full_name, received_at desc);

  alter table public.github_webhook_events enable row level security;
  revoke all on table public.github_webhook_events from anon, authenticated;
  grant all on table public.github_webhook_events to service_role;