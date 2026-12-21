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

-- Daily count of Claude requests per person, used by the Edge Function's DAILY_LIMIT.
create table if not exists public.usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null default (now() at time zone 'Asia/Kuala_Lumpur')::date,
  n int not null default 0,
  primary key (user_id, day)
);
alter table public.usage enable row level security; -- no policies: only the server can touch it
create or replace function public.bump_usage(p_user uuid) returns int
language sql security definer set search_path = public as $$
  insert into public.usage (user_id, day, n) values (p_user, (now() at time zone 'Asia/Kuala_Lumpur')::date, 1)
  on conflict (user_id, day) do update set n = public.usage.n + 1
  returning n;
$$;
revoke all on function public.bump_usage(uuid) from public, anon, authenticated;
grant execute on function public.bump_usage(uuid) to service_role;

-- Admin page: per-person daily limit overrides (0 blocks a person) and a done flag on suggestions.
create table if not exists public.user_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  daily_limit int not null check (daily_limit >= 0)
);
alter table public.user_limits enable row level security; -- server only
alter table public.suggestions add column if not exists done boolean not null default false;
