-- Profiles and episode history are intentionally shared without login for this
-- controlled, non-sensitive installation. Anyone with the app URL and public
-- Supabase publishable key can read or change these rows. Do not store secrets.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 32),
  avatar text not null default '🌙',
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists profiles_one_default_idx
  on public.profiles (is_default)
  where is_default;

create table if not exists public.episode_progress (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  anime_id integer not null check (anime_id > 0),
  episode integer not null check (episode > 0),
  accessed boolean not null default true,
  "current_time" numeric(12, 3) not null default 0 check ("current_time" >= 0),
  updated_at timestamptz not null default now(),
  primary key (profile_id, anime_id, episode)
);

create index if not exists episode_progress_recent_idx
  on public.episode_progress (profile_id, updated_at desc);

alter table public.profiles enable row level security;
alter table public.episode_progress enable row level security;

grant usage on schema public to anon;
grant select, insert, update, delete on public.profiles to anon;
grant select, insert, update, delete on public.episode_progress to anon;

drop policy if exists "public profiles access" on public.profiles;
create policy "public profiles access"
  on public.profiles for all to anon
  using (true) with check (true);

drop policy if exists "public episode progress access" on public.episode_progress;
create policy "public episode progress access"
  on public.episode_progress for all to anon
  using (true) with check (true);

create or replace function public.set_default_profile(profile_uuid uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  update public.profiles set is_default = false where is_default and id <> profile_uuid;
  update public.profiles set is_default = true, updated_at = now() where id = profile_uuid;
  if not found then
    raise exception 'Profile not found';
  end if;
end;
$$;

grant execute on function public.set_default_profile(uuid) to anon;
