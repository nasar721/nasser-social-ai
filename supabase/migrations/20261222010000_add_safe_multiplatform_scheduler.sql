-- Safe, user-approved scheduled publishing across connected social accounts.
-- No content is generated or published unless the user explicitly queues it.
create table if not exists public.scheduled_social_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  social_account_id uuid not null references public.social_accounts(id) on delete cascade,
  provider text not null check (provider in ('x','mastodon','meta')),
  content text not null check (char_length(trim(content)) between 1 and 60000),
  visibility text not null default 'unlisted' check (visibility in ('public','unlisted')),
  scheduled_at timestamptz not null,
  approved_at timestamptz not null,
  status text not null default 'queued'
    check (status in ('queued','processing','published','failed','ambiguous','cancelled')),
  idempotency_key uuid not null default gen_random_uuid() unique,
  provider_post_id text,
  permalink text,
  http_status integer,
  error_code text,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.scheduled_social_posts enable row level security;
revoke all on public.scheduled_social_posts from anon, authenticated;
grant all on public.scheduled_social_posts to service_role;

create index if not exists scheduled_social_posts_due_idx
  on public.scheduled_social_posts(status, scheduled_at);
create index if not exists scheduled_social_posts_owner_idx
  on public.scheduled_social_posts(user_id, created_at desc);
create index if not exists scheduled_social_posts_account_idx
  on public.scheduled_social_posts(social_account_id, status);

create or replace function public.verify_social_scheduler_cron_secret(p_secret text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select coalesce(
    exists (
      select 1 from vault.decrypted_secrets
      where name = 'social_scheduler_cron_secret'
        and decrypted_secret = p_secret
    ), false
  );
$$;
revoke all on function public.verify_social_scheduler_cron_secret(text) from public, anon, authenticated;
grant execute on function public.verify_social_scheduler_cron_secret(text) to service_role;

select vault.create_secret(replace(gen_random_uuid()::text, '-', ''), 'social_scheduler_cron_secret')
where not exists (select 1 from vault.secrets where name = 'social_scheduler_cron_secret');

select cron.schedule(
  'nasser-safe-social-scheduler',
  '* * * * *',
  $job$
    select net.http_post(
      url := 'https://jokwkhgwqgscflyubfoc.supabase.co/functions/v1/social-scheduler',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'social_scheduler_cron_secret')
      ),
      body := '{"action":"run_due"}'::jsonb,
      timeout_milliseconds := 45000
    );
  $job$
)
where not exists (select 1 from cron.job where jobname = 'nasser-safe-social-scheduler');
