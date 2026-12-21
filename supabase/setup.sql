-- Run once in Supabase: SQL Editor > New query > paste > Run.
create table if not exists public.entries (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.entries enable row level security;
drop policy if exists "own rows" on public.entries;
create policy "own rows" on public.entries
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- Live sync between your phone and computer
alter publication supabase_realtime add table public.entries;

-- Ideas sent from the "Suggest an idea" button. Read them in Table Editor > suggestions.
create table if not exists public.suggestions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  email text,
  text text not null check (char_length(text) <= 2000),
  created_at timestamptz not null default now()
);
alter table public.suggestions enable row level security;
drop policy if exists "send own" on public.suggestions;
create policy "send own" on public.suggestions for insert with check (auth.uid() = user_id);
