-- ============================================================================
-- ARMORED ARENA — CENTRAL ACCOUNT SYSTEM
-- Migration 0002: shared rate limiting, atomic callsign reservation,
--                 suspended-account write guard
--
-- Target: Supabase PostgreSQL (run as `postgres` — SQL Editor or
--         scripts/apply-supabase-migrations.mjs).  NOT APPLIED TO ANY LIVE
--         PROJECT BY THIS REPOSITORY; the operator runs it.
--
-- Idempotent: safe to re-run.
--
-- WHY THIS FILE EXISTS (findings from FINAL_READINESS_AUDIT.md)
--   • D-1  The Edge Function's limiter lived in process memory and was rebuilt
--          per request, so no limit was enforced. 0002 gives the function an
--          atomic, cross-isolate counter it can use instead.
--   • D-4  A callsign collision during signup was silently turned into
--          `player_<hex>`. 0002 makes a requested callsign a promise: a
--          collision aborts the signup so the website can say "already in use".
--   • D-5  A suspended player kept full write access to their own profile row.
--          The RLS policy and change_username() now require an active account.
--
-- Backward compatibility
--   • Additive for profiles (no column changes, no data migration).
--   • New table + function are inert until the Edge Function is deployed with
--     the matching code; the old function keeps working if it is not.
--   • Rollback is provided at the bottom.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Rate-limit buckets (shared by every Edge Function isolate)
-- ---------------------------------------------------------------------------
create table if not exists public.rate_limits (
  key          text        primary key,
  window_start timestamptz not null default now(),
  count        integer     not null default 0,
  updated_at   timestamptz not null default now()
);

comment on table public.rate_limits is
  'Fixed-window request counters for the game account API. Written only by rate_limit_hit() (SECURITY DEFINER); contains no personal data.';

create index if not exists rate_limits_window_start_idx
  on public.rate_limits (window_start);

-- Server-side only. Nothing in the browser may read or write counters.
alter table public.rate_limits enable row level security;
revoke all on table public.rate_limits from public, anon, authenticated;
grant select, insert, update, delete on table public.rate_limits to service_role;

-- ---------------------------------------------------------------------------
-- 2. Atomic hit-and-decide
--    Increment and read happen in ONE statement, so two concurrent requests
--    can never both observe "limit - 1" and both be allowed.
-- ---------------------------------------------------------------------------
create or replace function public.rate_limit_hit(
  p_key            text,
  p_limit          integer,
  p_window_seconds integer
)
returns table (allowed boolean, retry_after integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count    integer;
  v_start    timestamptz;
  v_window   integer := greatest(1, coalesce(p_window_seconds, 300));
  v_limit    integer := greatest(1, coalesce(p_limit, 1));
begin
  if p_key is null or length(p_key) = 0 or length(p_key) > 200 then
    raise exception 'RATE_LIMIT_KEY_INVALID';
  end if;

  insert into public.rate_limits as rl (key, window_start, count, updated_at)
  values (p_key, now(), 1, now())
  on conflict (key) do update
    set count = case
                  when rl.window_start <= now() - make_interval(secs => v_window) then 1
                  else rl.count + 1
                end,
        window_start = case
                         when rl.window_start <= now() - make_interval(secs => v_window) then now()
                         else rl.window_start
                       end,
        updated_at = now()
  returning rl.count, rl.window_start into v_count, v_start;

  -- Opportunistic garbage collection (≈2% of calls): no cron job required,
  -- and a stale bucket is never allowed to influence a decision.
  if random() < 0.02 then
    delete from public.rate_limits where window_start < now() - interval '1 hour';
  end if;

  allowed := v_count <= v_limit;
  retry_after := case
                   when allowed then 0
                   else greatest(
                          1,
                          ceil(extract(epoch from (v_start + make_interval(secs => v_window) - now())))::integer
                        )
                 end;
  return next;
end;
$$;

revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Signup must not silently rename a player
--    A requested callsign that is already taken now FAILS the signup
--    (transaction rolls back; no auth user is left behind) instead of quietly
--    creating `player_<hex>`.  Accounts without a usable callsign in their
--    metadata (admin invite, external provider) still get a generated,
--    guaranteed-unique handle.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_requested  text;
  v_display    text;
  v_suffix     text := substr(replace(new.id::text, '-', ''), 1, 10);
  v_candidate  text;
  v_constraint text;
  i            integer;
begin
  v_requested := nullif(trim(coalesce(new.raw_user_meta_data ->> 'username', '')), '');
  v_display   := nullif(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '');

  if v_requested is not null and v_requested ~ '^[A-Za-z0-9_]{3,16}$' then
    begin
      insert into public.profiles
        (id, username, username_normalized, display_name, email, email_verified)
      values
        (new.id, v_requested, lower(v_requested), coalesce(v_display, v_requested),
         lower(new.email), new.email_confirmed_at is not null);
    exception
      when unique_violation then
        get stacked diagnostics v_constraint = constraint_name;
        -- A duplicate email is not a callsign problem: let it surface as-is.
        if v_constraint = 'profiles_email_key' then
          raise;
        end if;
        raise exception 'USERNAME_TAKEN' using errcode = '23505';
    end;
    return new;
  end if;

  v_candidate := 'player_' || v_suffix;
  for i in 1..5 loop
    begin
      insert into public.profiles
        (id, username, username_normalized, display_name, email, email_verified)
      values
        (new.id, v_candidate, lower(v_candidate), coalesce(v_display, v_candidate),
         lower(new.email), new.email_confirmed_at is not null);
      return new;
    exception
      when unique_violation then
        v_candidate := 'player_' || v_suffix || '_' || substr(md5(random()::text), 1, 4);
    end;
  end loop;

  raise exception 'USERNAME_GENERATION_FAILED';
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Suspended accounts cannot edit their public identity
--    RLS restricts the ROW; the column grants from 0001 still restrict the
--    COLUMNS. Together: only display_name/avatar_url, only while active.
-- ---------------------------------------------------------------------------
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update to authenticated
  using (auth.uid() = id and account_status = 'active')
  with check (auth.uid() = id and account_status = 'active');

-- ---------------------------------------------------------------------------
-- 5. change_username() refuses suspended/banned accounts as well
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

  if not exists (
    select 1 from public.profiles p
     where p.id = v_current and p.account_status = 'active'
  ) then
    raise exception 'ACCOUNT_SUSPENDED';
  end if;

  if v_username !~ '^[A-Za-z0-9_]{3,16}$' then
    raise exception 'USERNAME_INVALID';
  end if;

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
     set username            = v_username,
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

-- ---------------------------------------------------------------------------
-- Rollback (manual; keeps data)
-- ---------------------------------------------------------------------------
-- drop policy if exists "profiles_update_own" on public.profiles;
-- create policy "profiles_update_own" on public.profiles for update to authenticated
--   using (auth.uid() = id) with check (auth.uid() = id);
-- drop function if exists public.rate_limit_hit(text, integer, integer);
-- drop table if exists public.rate_limits;
-- (handle_new_user and change_username: re-run the 0001 definitions)
-- ============================================================================
