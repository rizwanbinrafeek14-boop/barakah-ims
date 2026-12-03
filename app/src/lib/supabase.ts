import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// The anon key is public by design (row-level security protects the data).
// Override per environment with VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://cmxmqofpnwyftliwuvgp.supabase.co';
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNteG1xb2Zwbnd5ZnRsaXd1dmdwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzcxMjI2MDcsImV4cCI6MjA5MjY5ODYwN30.P-Sc5gD3dOAAgtrH7-80JSo_IO6yFkct1jQDyKgrEoA';

/** Edge/Firefox tracking prevention can block localStorage — fall back to sessionStorage, then memory. */
function safeStorage(): Storage | { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } {
  try {
    localStorage.setItem('__bims_test__', '1');
    localStorage.removeItem('__bims_test__');
    return localStorage;
  } catch {
    const mem: Record<string, string> = {};
    return {
      getItem: (k) => { try { return sessionStorage.getItem(k); } catch { return mem[k] ?? null; } },
      setItem: (k, v) => { try { sessionStorage.setItem(k, v); } catch { mem[k] = v; } },
      removeItem: (k) => { try { sessionStorage.removeItem(k); } catch { delete mem[k]; } },
    };
  }
}

export const sb: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { storage: safeStorage(), persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

/** Separate, non-persisting client so creating a user never replaces the admin's own session. */
export function isolatedClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'bims-isolated' },
  });
}

/** Throw on Supabase errors so React Query / try-catch see them (Supabase returns, not throws). */
export function must<T>(res: { data: T | null; error: { message: string; code?: string } | null }): T {
  if (res.error) {
    const e = new Error(res.error.message) as Error & { code?: string };
    e.code = res.error.code;
    throw e;
  }
  return res.data as T;
}

export function isSchemaError(e: unknown): boolean {
  const msg = (e as Error)?.message || '';
  const code = (e as { code?: string })?.code || '';
  return code === '42P01' || code === '42703' || code === 'PGRST204' || code === 'PGRST205' || /schema cache|does not exist|relation/i.test(msg);
}
