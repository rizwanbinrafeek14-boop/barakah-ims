import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { sb } from './supabase';
import { forgetPushUser } from './push';
import type { CompanyCode, Profile, Role } from '@/domain/types';

interface AuthState {
  loading: boolean;
  session: Session | null;
  profile: Profile | null;
  error: string | null;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  refreshProfile(): Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

async function fetchProfile(session: Session): Promise<Profile> {
  const { data, error } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  if (error) throw new Error('Could not load your profile: ' + error.message);
  if (data) return data as Profile;
  // No profile row: create a VIEWER profile (legacy auto-created admins — a security hole).
  const fallback: Profile = {
    id: session.user.id,
    username: session.user.email?.split('@')[0] ?? null,
    full_name: session.user.email?.split('@')[0] ?? null,
    email: session.user.email ?? null,
    role: 'viewer',
    company_access: 'all',
    status: 'inactive',
    last_login: null,
  };
  const ins = await sb.from('profiles').upsert(fallback).select().maybeSingle();
  if (ins.error) throw new Error('Your account has no profile yet. Ask an admin to add you. (' + ins.error.message + ')');
  return (ins.data as Profile) ?? fallback;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const userIdRef = useRef<string | null>(null);
  const qc = useQueryClient();

  const load = useCallback(async (s: Session | null) => {
    setSession(s);
    if (!s) { setProfile(null); userIdRef.current = null; setLoading(false); return; }
    if (userIdRef.current === s.user.id) { setLoading(false); return; } // token refresh: keep state
    try {
      const p = await fetchProfile(s);
      if (p.status === 'inactive') {
        await sb.auth.signOut();
        setError('Your account is not enabled. Ask an admin to enable it in Users.');
        setProfile(null); setSession(null);
      } else {
        userIdRef.current = s.user.id;
        setProfile(p); setError(null);
        void sb.from('profiles').update({ last_login: new Date().toISOString(), email: s.user.email }).eq('id', s.user.id).then(); // a query is only sent once it is awaited or .then()'d
      }
    } catch (e) {
      setError((e as Error).message);
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => { if (active) setLoading(false); }, 12000);
    sb.auth.getSession().then(({ data }) => { if (active) void load(data.session); }).catch(() => setLoading(false));
    const { data: sub } = sb.auth.onAuthStateChange((event, s) => {
      if (event === 'INITIAL_SESSION') return; // handled by getSession above
      if (event === 'SIGNED_OUT') { qc.clear(); userIdRef.current = null; // the next person on this device must not see this one's data
        setSession(null); setProfile(null); return; }
      if (s) void load(s);
    });
    return () => { active = false; clearTimeout(timer); sub.subscription.unsubscribe(); };
  }, [load, qc]);

  const signIn = useCallback(async (email: string, password: string) => {
    setError(null);
    const res = await Promise.race([
      sb.auth.signInWithPassword({ email: email.trim(), password }),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Sign-in timed out. Check your internet and try again.')), 15000)),
    ]);
    if (res.error) throw new Error(res.error.message === 'Invalid login credentials' ? 'Wrong email or password.' : res.error.message);
    setLoading(true);
    await load(res.data.session);
    void logActivityRaw(res.data.session?.user.id ?? null, 'login', 'Logged in');
  }, [load]);

  const signOut = useCallback(async () => {
    await forgetPushUser(); // this device stops getting their notifications
    await sb.auth.signOut();
    userIdRef.current = null;
    setSession(null); setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!session) return;
    userIdRef.current = null;
    await load(session);
  }, [session, load]);

  const value = useMemo(() => ({ loading, session, profile, error, signIn, signOut, refreshProfile }), [loading, session, profile, error, signIn, signOut, refreshProfile]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside provider');
  return v;
}

const RANK: Record<Role, number> = { viewer: 0, manager: 1, admin: 2 };
export function usePerms() {
  const { profile } = useAuth();
  const role: Role = profile?.role ?? 'viewer';
  const access = profile?.company_access ?? 'all';
  return {
    role,
    isAdmin: role === 'admin',
    canEdit: RANK[role] >= RANK.manager,
    at: (r: Role) => RANK[role] >= RANK[r],
    /** Companies this user may see/act on; update 021 holds non-admins to the same in the database. */
    companies: (access === 'all' || !access ? ['bv', 'is', 'sw'] : [access]) as CompanyCode[],
    canCompany: (co: CompanyCode) => access === 'all' || !access || access === co,
  };
}

let _profileCache: Pick<Profile, 'id' | 'full_name' | 'username' | 'role'> | null = null;
export function setActivityUser(p: Pick<Profile, 'id' | 'full_name' | 'username' | 'role'> | null) { _profileCache = p; }

async function logActivityRaw(userId: string | null, type: string, details: string, extra: { company?: string | null; product_id?: string | null; ref_id?: string | null } = {}) {
  try {
    await sb.from('activity_log').insert({
      user_id: userId ?? _profileCache?.id ?? null,
      user_name: _profileCache?.full_name || _profileCache?.username || null,
      user_role: _profileCache?.role || null,
      type, details,
      company: extra.company ?? null, product_id: extra.product_id ?? null, ref_id: extra.ref_id ?? null,
    });
  } catch { /* activity log is best-effort */ }
}
export function logActivity(type: string, details: string, extra?: { company?: string | null; product_id?: string | null; ref_id?: string | null }) {
  void logActivityRaw(null, type, details, extra);
}
