-- Football Career Manager: Supabase schema with row-level security.
-- Run once in the Supabase SQL editor (Project > SQL Editor > New query).

create extension if not exists pgcrypto;

-- Public reference data: clubs and players. Anyone may read; only the seed script (service key) writes.
create table if not exists public.clubs (
  club_id       bigint primary key,
  club_name     text not null,
  league        text,
  country       text,
  squad_size    int
);

create table if not exists public.players (
  player_id          bigint primary key,
  name               text not null,
  short_name         text,
  nationality        text,
  dob                date,
  positions          text[] not null default '{}',
  club_id            bigint references public.clubs(club_id),   -- null = unattached
  loaned_from_text   text,                                      -- parent club as stored in the source; resolved in a later pass
  is_loaned          boolean not null default false
);

create index if not exists players_club_idx on public.players(club_id);
create index if not exists players_name_idx on public.players(lower(name));

-- Per-user data. Every row carries user_id, and RLS limits each user to their own rows.
create table if not exists public.careers (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null,
  manager     text,
  season      text not null,
  club_id     bigint references public.clubs(club_id),
  club_name   text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

create table if not exists public.career_players (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  career_id      uuid not null references public.careers(id) on delete cascade,
  player_id      bigint not null references public.players(player_id),
  name           text not null,
  positions      text[] not null default '{}',
  preferred_foot text not null default 'Right',
  weak_foot      int not null default 3 check (weak_foot between 1 and 5),
  loaned_out     boolean not null default false,
  unique (career_id, player_id)
);

create table if not exists public.fixtures (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  career_id    uuid not null references public.careers(id) on delete cascade,
  matchday     int,
  match_date   date,
  opponent     text not null,
  competition  text,
  venue        text check (venue in ('Home','Away','Neutral')),
  home_goals   int,
  away_goals   int,
  played       boolean not null default false
);

create table if not exists public.match_lines (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  fixture_id   uuid not null references public.fixtures(id) on delete cascade,
  career_id    uuid not null references public.careers(id) on delete cascade,
  player_id    bigint not null references public.players(player_id),
  minutes      int not null default 0 check (minutes >= 0),
  goals        int not null default 0 check (goals >= 0),
  assists      int not null default 0 check (assists >= 0),
  card         text check (card in ('Yellow','Red') or card is null)
);

create table if not exists public.user_settings (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  settings   jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Row-level security
alter table public.clubs enable row level security;
alter table public.players enable row level security;
alter table public.careers enable row level security;
alter table public.career_players enable row level security;
alter table public.fixtures enable row level security;
alter table public.match_lines enable row level security;
alter table public.user_settings enable row level security;

drop policy if exists "read clubs" on public.clubs;
create policy "read clubs" on public.clubs for select to anon, authenticated using (true);

drop policy if exists "read players" on public.players;
create policy "read players" on public.players for select to anon, authenticated using (true);

do $$
declare t text;
begin
  foreach t in array array['careers','career_players','fixtures','match_lines','user_settings']
  loop
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- Keep updated_at current on careers.
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

drop trigger if exists careers_touch on public.careers;
create trigger careers_touch before update on public.careers
for each row execute function public.touch_updated_at();

-- ===== Academy players and players you create (idempotent: safe to run again) =====

-- Players created by the user (academy graduates who are not in the database). Private to that user.
create table if not exists public.custom_players (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name             text not null,
  nationality      text,
  dob              date,
  positions        text[] not null default '{}',
  academy_club_id  bigint references public.clubs(club_id),
  created_at       timestamptz not null default now()
);
alter table public.custom_players enable row level security;
drop policy if exists "own rows" on public.custom_players;
create policy "own rows" on public.custom_players for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- A squad row now points at either a database player or a player the user created.
alter table public.career_players alter column player_id drop not null;
alter table public.career_players add column if not exists custom_player_id uuid references public.custom_players(id) on delete cascade;
alter table public.career_players add column if not exists is_academy boolean not null default false;
alter table public.career_players add column if not exists academy_club_id bigint references public.clubs(club_id);
alter table public.career_players drop constraint if exists career_players_one_source;
alter table public.career_players add constraint career_players_one_source
  check ((player_id is null) <> (custom_player_id is null));

-- Match lines follow the squad row, so they work for created players too.
alter table public.match_lines alter column player_id drop not null;
alter table public.match_lines add column if not exists career_player_id uuid references public.career_players(id) on delete cascade;
