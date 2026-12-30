create table if not exists public.rss_feed_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  feed_url text not null check (char_length(feed_url) <= 2048 and feed_url ~* '^https://'),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  constraint rss_feed_sources_user_feed_unique unique (user_id, feed_url)
);
create index if not exists rss_feed_sources_user_created_idx
  on public.rss_feed_sources (user_id, created_at);
alter table public.rss_feed_sources enable row level security;
drop policy if exists "Users can read their own RSS sources" on public.rss_feed_sources;
create policy "Users can read their own RSS sources"
  on public.rss_feed_sources for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "Users can add their own RSS sources" on public.rss_feed_sources;
create policy "Users can add their own RSS sources"
  on public.rss_feed_sources for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "Users can update their own RSS sources" on public.rss_feed_sources;
create policy "Users can update their own RSS sources"
  on public.rss_feed_sources for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
drop policy if exists "Users can delete their own RSS sources" on public.rss_feed_sources;
create policy "Users can delete their own RSS sources"
  on public.rss_feed_sources for delete to authenticated
  using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.rss_feed_sources to authenticated;