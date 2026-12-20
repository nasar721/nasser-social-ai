-- Dedicated Facebook Adkar publish log; does not alter the Mastodon scheduler.
create table if not exists public.meta_adkar_publish_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  social_account_id uuid not null references public.social_accounts(id) on delete cascade,
  content_hash text not null,
  content text not null,
  status text not null check (status in ('publishing','published','failed')),
  provider_post_id text,
  permalink text,
  http_status integer,
  error_code text,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  constraint meta_adkar_publish_log_account_hash_key unique (social_account_id, content_hash)
);
alter table public.meta_adkar_publish_log enable row level security;
revoke all on public.meta_adkar_publish_log from anon, authenticated;
grant all on public.meta_adkar_publish_log to service_role;
create index if not exists meta_adkar_publish_log_user_created_idx
  on public.meta_adkar_publish_log(user_id, created_at desc);
