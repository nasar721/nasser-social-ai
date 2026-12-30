create table if not exists public.telegram_content_generation_runs (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.telegram_managed_channels(id) on delete cascade,
  local_date date not null,
  status text not null default 'processing' check (status in ('processing','completed','failed')),
  posts_created integer not null default 0 check (posts_created between 0 and 3),
  error_code text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (channel_id, local_date)
);

alter table public.telegram_content_generation_runs enable row level security;
revoke all on public.telegram_content_generation_runs from anon, authenticated;
grant all on public.telegram_content_generation_runs to service_role;

create index if not exists telegram_content_generation_runs_date_idx
  on public.telegram_content_generation_runs(local_date desc, status);

-- Daily generation at 06:05 Yemen time (UTC+3), leaving time before the first 09:00 post.
select cron.schedule(
  'telegram-content-generator-daily',
  '5 3 * * *',
  $$
  select net.http_post(
    url := 'https://jokwkhgwqgscflyubfoc.supabase.co/functions/v1/telegram-content-generator',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-telegram-scheduler-secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'telegram_scheduler_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  );
  $$
);
