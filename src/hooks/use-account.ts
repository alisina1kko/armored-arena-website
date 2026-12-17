"use client";

/**
 * ARMORED ARENA — client-side account state hook (static build).
 *
 * Single source of truth for the current session. The identity is always
 * re-read from Supabase (`auth.getUser()`) and the profile from `public.profiles`
 * under RLS — never from localStorage or from anything the page can forge.
 */

import { useCallback, useEffect, useState } from "react";

import { getMe, logout as logoutAction, type AccountProfile } from "@/lib/auth/static-actions";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/browser";

export type { AccountProfile };

export interface AccountState {
  loading: boolean;
  /** false when the auth backend is not configured (missing Supabase env). */
  backendConfigured: boolean;
  authenticated: boolean;
  email: string | null;
  emailVerified: boolean;
  profile: AccountProfile | null;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

export function useAccount(): AccountState {
  const [state, setState] = useState({
    loading: true,
    backendConfigured: isSupabaseConfigured,
    authenticated: false,
    email: null as string | null,
    emailVerified: false,
    profile: null as AccountProfile | null,
  });

  const refresh = useCallback(async () => {
    const result = await getMe();
    if (!result.ok) {
      setState({
        loading: false,
        backendConfigured: result.error.code !== "SUPABASE_NOT_CONFIGURED",
        authenticated: false,
        email: null,
        emailVerified: false,
        profile: null,
      });
      return;
    }
    const me = result.data;
    setState({
      loading: false,
      backendConfigured: true,
      authenticated: Boolean(me.authenticated),
      email: me.user?.email ?? null,
      emailVerified: Boolean(me.user?.emailVerified),
      profile: me.profile ?? null,
    });
  }, []);

  useEffect(() => {
    // Data-fetch on mount: state updates happen asynchronously inside
    // refresh() AFTER Supabase responds — an allowed external-system sync.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  // Keep every screen in sync with sign-in / sign-out / token refresh that
  // happens anywhere in the tab (auth gate, recovery page, another component).
  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange(() => {
      void refresh();
    });
    return () => data.subscription.unsubscribe();
  }, [refresh]);

  const logout = useCallback(async () => {
    await logoutAction();
    await refresh();
  }, [refresh]);

  return { ...state, refresh, logout };
}
