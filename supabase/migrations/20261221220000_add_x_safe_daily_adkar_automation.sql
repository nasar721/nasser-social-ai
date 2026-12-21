-- X daily Adkar automation: isolated settings, queue, deduplication and server-only scheduler.
-- Does not modify Facebook or Mastodon schedules.

create table if not exists public.x_adkar_automation_settings (
  social_account_id uuid primary key references public.social_accounts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  consent_at timestamptz,
  schedule_time time not null default time '20:00',
  timezone text not null default 'Asia/Aden' check (timezone = 'Asia/Aden'),
  last_scheduled_date date,
  paused_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.x_adkar_queue (
  id uuid primary key default gen_random_uuid(),
  social_account_id uuid not null references public.social_accounts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  scheduled_date date not null,
  scheduled_at timestamptz not null,
  category text not null,
  content text not null,
  content_hash text not null,
  idempotency_key uuid not null default gen_random_uuid(),
  status text not null default 'queued'
    check (status in ('queued','processing','published','failed','ambiguous')),
  provider_post_id text,
  permalink text,
  http_status integer,
  error_code text,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique (social_account_id, scheduled_date),
  unique (social_account_id, content_hash),
  unique (idempotency_key)
);

alter table public.x_adkar_automation_settings enable row level security;
alter table public.x_adkar_queue enable row level security;
revoke all on public.x_adkar_automation_settings from anon, authenticated;
revoke all on public.x_adkar_queue from anon, authenticated;
grant all on public.x_adkar_automation_settings to service_role;
grant all on public.x_adkar_queue to service_role;

create index if not exists x_adkar_settings_user_idx
  on public.x_adkar_automation_settings(user_id, enabled);
create index if not exists x_adkar_queue_user_idx
  on public.x_adkar_queue(user_id, created_at desc);
create index if not exists x_adkar_queue_due_idx
  on public.x_adkar_queue(status, scheduled_at);

-- Select only short, unused source entries. Religious source text is preserved verbatim.
create or replace function public.x_adkar_pick(p_account_id uuid)
returns table(category text, content text, content_hash text)
language sql
security definer
set search_path = ''
as $$
  select candidate.category,
         candidate.content,
         encode(extensions.digest(E'ذكر اليوم\\n\\n' || candidate.content, 'sha256'), 'hex') as content_hash
  from (
    select cat.key as category, item->>'content' as content
    from private.adkar_source src
    cross join lateral jsonb_each(src.data) as cat(key, value)
    cross join lateral jsonb_array_elements(cat.value) as item
    where nullif(trim(item->>'content'), '') is not null
      and char_length(item->>'content') <= 130
  ) candidate
  where not exists (
    select 1
    from public.x_adkar_queue q
    where q.social_account_id = p_account_id
      and q.content_hash = encode(extensions.digest(E'ذكر اليوم\\n\\n' || candidate.content, 'sha256'), 'hex')
      and q.status in ('queued','processing','published','ambiguous')
  )
  order by random()
  limit 1;
$$;
revoke all on function public.x_adkar_pick(uuid) from public, anon, authenticated;
grant execute on function public.x_adkar_pick(uuid) to service_role;

-- Verify the scheduler's secret without exposing Vault to API roles.
create or replace function public.verify_x_adkar_cron_secret(p_secret text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select coalesce(
    exists (
      select 1 from vault.decrypted_secrets
      where name = 'x_adkar_cron_secret'
        and decrypted_secret = p_secret
    ), false
  );
$$;
revoke all on function public.verify_x_adkar_cron_secret(text) from public, anon, authenticated;
grant execute on function public.verify_x_adkar_cron_secret(text) to service_role;

-- Generate the scheduler credential inside Vault; it is never returned to clients or stored in cron SQL.
select vault.create_secret(replace(gen_random_uuid()::text, '-', ''), 'x_adkar_cron_secret')
where not exists (select 1 from vault.secrets where name = 'x_adkar_cron_secret');

-- Invoke the existing x-oauth function every five minutes. It publishes only after explicit opt-in
-- and only when the local Asia/Aden schedule is due.
select cron.schedule(
  'nasser-x-adkar-safe-daily',
  '*/5 * * * *',
  $job$
    select net.http_post(
      url := 'https://jokwkhgwqgscflyubfoc.supabase.co/functions/v1/x-oauth',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'x_adkar_cron_secret')
      ),
      body := '{"action":"run_scheduled"}'::jsonb,
      timeout_milliseconds := 15000
    );
  $job$
)
where not exists (select 1 from cron.job where jobname = 'nasser-x-adkar-safe-daily');
