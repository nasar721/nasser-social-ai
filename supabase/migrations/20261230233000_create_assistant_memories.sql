-- User-owned central assistant memory.
-- Only authenticated owners can read and manage their own records.
-- Do not store passwords, access tokens, private keys, or authentication secrets here.

create table if not exists public.assistant_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  memory_key text not null check (char_length(memory_key) between 1 and 160),
  title text not null check (char_length(title) between 1 and 180),
  content text not null check (char_length(content) between 1 and 5000),
  category text not null default 'project'
    check (category in ('project','preference','decision','workflow','reference')),
  source_type text not null default 'user'
    check (source_type in ('user','conversation','project_document','system_import')),
  source_ref text,
  importance smallint not null default 3 check (importance between 1 and 5),
  tags text[] not null default '{}',
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  is_active boolean not null default true,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, memory_key)
);

alter table public.assistant_memories enable row level security;

drop policy if exists "owners manage assistant memories" on public.assistant_memories;
create policy "owners manage assistant memories" on public.assistant_memories
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.assistant_memories to authenticated;

create index if not exists assistant_memories_owner_active_idx
  on public.assistant_memories(user_id, is_active, updated_at desc);

create index if not exists assistant_memories_owner_category_idx
  on public.assistant_memories(user_id, category, updated_at desc);

create index if not exists assistant_memories_expiry_idx
  on public.assistant_memories(expires_at)
  where expires_at is not null;

drop trigger if exists assistant_memories_set_updated_at on public.assistant_memories;
create trigger assistant_memories_set_updated_at
  before update on public.assistant_memories
  for each row execute function public.set_updated_at();

comment on table public.assistant_memories is
  'User-owned durable assistant context. Excludes credentials and authentication secrets.';
comment on column public.assistant_memories.memory_key is
  'Stable per-user key for safe upsert and deduplication.';
comment on column public.assistant_memories.source_ref is
  'Optional non-secret reference to the originating project document or record.';
