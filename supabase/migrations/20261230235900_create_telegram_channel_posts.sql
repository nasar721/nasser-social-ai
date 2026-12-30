create table if not exists public.telegram_channel_posts (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.telegram_managed_channels(id) on delete cascade,
  created_by_telegram_id bigint not null,
  content text not null check (char_length(content) between 1 and 3900),
  status text not null default 'draft'
    check (status in ('draft','approved','rejected','scheduled','processing','published','failed','cancelled','ambiguous')),
  scheduled_at timestamptz,
  approved_by_telegram_id bigint,
  approved_at timestamptz,
  published_at timestamptz,
  telegram_message_id bigint,
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (status in ('scheduled','processing','published','failed','ambiguous') and approved_at is not null)
    or status in ('draft','approved','rejected','cancelled')
  )
);

alter table public.telegram_channel_posts enable row level security;
revoke all on public.telegram_channel_posts from anon, authenticated;
grant all on public.telegram_channel_posts to service_role;

create index if not exists telegram_channel_posts_queue_idx
  on public.telegram_channel_posts(status, scheduled_at, created_at);
create index if not exists telegram_channel_posts_channel_idx
  on public.telegram_channel_posts(channel_id, created_at desc);
create index if not exists telegram_channel_posts_owner_idx
  on public.telegram_channel_posts(created_by_telegram_id, status, created_at desc);
