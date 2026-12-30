alter table public.telegram_channel_posts
  add column if not exists attempt_count integer not null default 0 check (attempt_count between 0 and 10),
  add column if not exists last_attempt_at timestamptz;

create table if not exists public.telegram_channel_publish_logs (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.telegram_channel_posts(id) on delete cascade,
  channel_id uuid not null references public.telegram_managed_channels(id) on delete cascade,
  attempt_number integer not null check (attempt_number between 1 and 10),
  outcome text not null check (outcome in ('claimed','published','failed','ambiguous','skipped')),
  telegram_message_id bigint,
  error_code text,
  created_at timestamptz not null default now()
);

alter table public.telegram_channel_publish_logs enable row level security;
revoke all on public.telegram_channel_publish_logs from anon, authenticated;
grant all on public.telegram_channel_publish_logs to service_role;

create index if not exists telegram_channel_publish_logs_post_idx
  on public.telegram_channel_publish_logs(post_id, created_at desc);
create index if not exists telegram_channel_publish_logs_channel_idx
  on public.telegram_channel_publish_logs(channel_id, created_at desc);
