-- Independent Facebook Adkar publishing. This migration does not alter Mastodon settings or cron.
create table if not exists public.facebook_adkar_previews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  target_account_ids uuid[] not null,
  category text not null,
  content text not null,
  content_hash text not null,
  expires_at timestamptz not null default (now() + interval '20 minutes'),
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.facebook_adkar_publish_log (
  id uuid primary key default gen_random_uuid(),
  social_account_id uuid not null references public.social_accounts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  content_hash text not null,
  category text not null,
  content text not null,
  status text not null default 'pending' check (status in ('pending','published','failed')),
  provider_post_id text,
  error_code text,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique (social_account_id, content_hash)
);

alter table public.facebook_adkar_previews enable row level security;
alter table public.facebook_adkar_publish_log enable row level security;
revoke all on public.facebook_adkar_previews from anon, authenticated;
revoke all on public.facebook_adkar_publish_log from anon, authenticated;
grant all on public.facebook_adkar_previews to service_role;
grant all on public.facebook_adkar_publish_log to service_role;

create index if not exists facebook_adkar_previews_user_idx
  on public.facebook_adkar_previews(user_id, created_at desc);
create index if not exists facebook_adkar_publish_log_user_idx
  on public.facebook_adkar_publish_log(user_id, created_at desc);

-- Read from the existing private source without exposing that schema to clients.
create or replace function public.facebook_adkar_pick(p_account_ids uuid[])
returns table(category text, content text, content_hash text)
language sql
security definer
set search_path = ''
as $$
  select candidate.category,
         candidate.content,
         encode(extensions.digest(candidate.content, 'sha256'), 'hex') as content_hash
  from (
    select cat.key as category, item->>'content' as content
    from private.adkar_source src
    cross join lateral jsonb_each(src.data) as cat(key, value)
    cross join lateral jsonb_array_elements(cat.value) as item
    where nullif(trim(item->>'content'), '') is not null
  ) candidate
  where not exists (
    select 1
    from public.facebook_adkar_publish_log l
    where l.social_account_id = any(p_account_ids)
      and l.content_hash = encode(extensions.digest(candidate.content, 'sha256'), 'hex')
      and l.status in ('pending','published')
  )
  order by random()
  limit 1;
$$;

revoke all on function public.facebook_adkar_pick(uuid[]) from public, anon, authenticated;
grant execute on function public.facebook_adkar_pick(uuid[]) to service_role;
