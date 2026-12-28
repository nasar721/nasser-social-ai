-- User-owned RSS/Atom sources for cross-device app synchronization.
create table if not exists public.rss_feed_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  feed_url text not null check (char_length(feed_url) <= 2048),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rss_feed_sources_user_url_unique unique (user_id, feed_url)
);

alter table public.rss_feed_sources enable row level security;

drop policy if exists "owners manage RSS feed sources" on public.rss_feed_sources;
create policy "owners manage RSS feed sources" on public.rss_feed_sources
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.rss_feed_sources to authenticated;

create index if not exists rss_feed_sources_user_created_idx
  on public.rss_feed_sources(user_id, created_at desc);

drop trigger if exists rss_feed_sources_set_updated_at on public.rss_feed_sources;
create trigger rss_feed_sources_set_updated_at
  before update on public.rss_feed_sources
  for each row execute function public.set_updated_at();
