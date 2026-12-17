-- ============================================================================
-- ARMORED ARENA — CENTRAL ACCOUNT SYSTEM
-- Migration 0001: player profiles, auth triggers, RLS, column grants, RPC
--
-- Target: Supabase PostgreSQL (run as `postgres` role — Supabase SQL Editor
--         or scripts/apply-supabase-migrations.mjs with SUPABASE_DB_URL).
--
-- Identity model:
--   * Supabase Auth (auth.users) owns authentication (email, password hash,
--     email confirmation, sessions/JWTs). Nothing here stores credentials.
--   * public.profiles owns the player profile and is 1:1 with auth.users.id.
--   * A trigger creates the profile automatically when an auth user is created.
--   * Users can only ever update display_name / avatar_url on their own row
--     (RLS + column-level grants). Username changes go through the controlled
--     change_username() RPC only.
--
-- Idempotent: safe to re-run.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. profiles table
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id                 uuid primary key references auth.users (id) on delete cascade,
  username           text        not null check (username ~ '^[A-Za-z0-9_]{3,16}$'),
  -- lower(username): case-insensitive global uniqueness is enforced here.
  username_normalized text       not null,
  display_name       text        not null
                     check (display_name ~ '^[\p{L}\p{N} _.:-]{2,24}$'),
  -- Mirror of auth.users.email (lowercased). Never returned by the game API.
  email              text,
  email_verified     boolean     not null default false,
  avatar_url         text,
  account_status     text        not null default 'active'
                     check (account_status in ('active', 'suspended', 'banned')),
  suspension_reason  text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  last_login_at      timestamptz
);

comment on table public.profiles is
  'Armored Arena player profile — 1:1 with auth.users. Authentication lives in Supabase Auth; this table never stores passwords.';

-- Case-insensitive unique username (the permanent account identifier).
create unique index if not exists profiles_username_normalized_key
  on public.profiles (username_normalized);
-- Unique lowercased email mirror (fast duplicate-email checks).
create unique index if not exists profiles_email_key
  on public.profiles (email) where email is not null;
-- Admin queries (list suspended accounts etc.).
create index if not exists profiles_account_status_idx
  on public.profiles (account_status);

-- ---------------------------------------------------------------------------
-- 2. updated_at maintenance trigger
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. Profile provisioning — fires on every new auth user (sign-up / admin
--    invite). SECURITY DEFINER because the profile row must exist even though
--    the end user has no direct insert grant.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_username text;
  v_display  text;
  v_fallback text := 'player_' || substr(replace(new.id::text, '-', ''), 1, 10);
begin
  v_username := nullif(trim(coalesce(new.raw_user_meta_data ->> 'username', '')), '');
  v_display  := nullif(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '');

  if v_username is null or v_username !~ '^[A-Za-z0-9_]{3,16}$' then
    v_username := v_fallback;
  end if;
  if v_display is null or char_length(v_display) < 2 then
    v_display := v_username;
  end if;

  begin
    insert into public.profiles
      (id, username, username_normalized, display_name, email, email_verified)
    values
      (new.id, v_username, lower(v_username), v_display, lower(new.email),
       new.email_confirmed_at is not null);
  exception
    when unique_violation then
      -- Username already taken (e.g. admin-created user without metadata):
      -- fall back to a guaranteed-unique handle instead of leaving the
      -- account without a profile.
      insert into public.profiles
        (id, username, username_normalized, display_name, email, email_verified)
      values
        (new.id, v_fallback, v_fallback, v_display, lower(new.email),
         new.email_confirmed_at is not null)
      on conflict (id) do nothing;
  end;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 4. Profile <-> auth sync — keeps the email mirror and email_verified in
--    sync when Supabase Auth confirms or changes an email address.
-- ---------------------------------------------------------------------------
create or replace function public.sync_profile_from_auth()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
     set email         = lower(new.email),
         email_verified = new.email_confirmed_at is not null
   where id = new.id;
  return new;
end;
$$;

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
  after update on auth.users
  for each row
  when (old.email is distinct from new.email
        or old.email_confirmed_at is distinct from new.email_confirmed_at)
  execute function public.sync_profile_from_auth();

-- ---------------------------------------------------------------------------
-- 5. RLS — players can see and (partially) update ONLY their own row.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select to authenticated
  using (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- No INSERT/DELETE policies: provisioning happens through the trigger and
-- removal through the auth.users cascade. Users can never create or delete
-- profile rows directly.

-- ---------------------------------------------------------------------------
-- 6. Column-level privileges — the DB itself forbids players from touching
--    protected columns, even with a forged request. RLS restricts rows;
--    these grants restrict columns.
-- ---------------------------------------------------------------------------
revoke all on table public.profiles from anon;
revoke update, insert, delete on table public.profiles from authenticated;
grant select on table public.profiles to authenticated;
-- Players may only edit their public identity fields:
grant update (display_name, avatar_url) on table public.profiles to authenticated;
-- service_role (API server) keeps full access by default.

-- ---------------------------------------------------------------------------
-- 7. Controlled username change (server-side RPC).
--    * authenticated user's JWT required (auth.uid())
--    * atomic uniqueness check + update in one statement (no TOCTOU race)
--    * mirrors the validation rules enforced by the website backend
-- ---------------------------------------------------------------------------
create or replace function public.change_username(p_username text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_username text := trim(coalesce(p_username, ''));
  v_current  uuid  := auth.uid();
begin
  if v_current is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if v_username !~ '^[A-Za-z0-9_]{3,16}$' then
    raise exception 'USERNAME_INVALID';
  end if;

  -- Reserved administrative / system handles (prefixes end with %).
  if v_username ilike any (array[
    'admin', 'admin_%', 'administrator', 'administrator_%',
    'mod', 'mod_%', 'moderator', 'moderator_%',
    'staff', 'staff_%', 'support', 'support_%',
    'system', 'system_%', 'official', 'official_%',
    'root', 'root_%', 'nora', 'nora_%', 'ai_%',
    'armored', 'armored_%', 'arena', 'arena_%'
  ]) then
    raise exception 'USERNAME_RESERVED';
  end if;

  update public.profiles
     set username           = v_username,
         username_normalized = lower(v_username)
   where id = v_current
     and not exists (
       select 1 from public.profiles p
        where p.username_normalized = lower(v_username)
          and p.id <> v_current
     );

  if not found then
    raise exception 'USERNAME_TAKEN';
  end if;

  return lower(v_username);
end;
$$;

revoke all on function public.change_username(text) from public, anon;
grant execute on function public.change_username(text) to authenticated;

-- Done. Apply moderation actions (suspend/ban) with:
--   update public.profiles set account_status='suspended',
--          suspension_reason='tos-violation' where username_normalized='...';
--   update public.profiles set account_status='active', suspension_reason=null
--     where username_normalized='...';
