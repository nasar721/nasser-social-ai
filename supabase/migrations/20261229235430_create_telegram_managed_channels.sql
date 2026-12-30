
create table if not exists public.telegram_managed_channels (
  id uuid primary key default gen_random_uuid(),
  chat_id bigint not null unique,
  username text,
  title text not null,
  chat_type text not null default 'channel',
  category text not null default 'general',
  status text not null default 'active' check (status in ('active','paused')),
  auto_publish_enabled boolean not null default false,
  can_post_messages boolean not null default false,
  added_by_telegram_id bigint not null,
  verified_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.telegram_managed_channels enable row level security;
revoke all on public.telegram_managed_channels from anon, authenticated;
grant all on public.telegram_managed_channels to service_role;
create index if not exists telegram_managed_channels_status_idx
  on public.telegram_managed_channels(status, title);
