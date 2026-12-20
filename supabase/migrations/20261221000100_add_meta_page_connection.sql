-- Facebook Page credentials are only accessible to the service role.
create table if not exists public.meta_page_credentials (
  social_account_id uuid primary key references public.social_accounts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  page_access_token text not null,
  tasks text[] not null default '{}'::text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.meta_page_credentials enable row level security;
revoke all on public.meta_page_credentials from anon, authenticated;
grant all on public.meta_page_credentials to service_role;

create index if not exists meta_page_credentials_user_idx
  on public.meta_page_credentials(user_id);
