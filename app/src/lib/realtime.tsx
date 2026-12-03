import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { sb } from './supabase';
import { useAuth } from './auth';
import { qk } from '@/data/queries';

export interface OnlineUser { id: string; name: string; role: string; page: string; since: string }
interface Live { online: OnlineUser[]; connected: boolean }
const Ctx = createContext<Live>({ online: [], connected: false });

const TABLE_KEYS: Record<string, readonly (readonly string[])[]> = {
  products: [qk.products],
  stock_movements: [qk.movements],
  quotations: [qk.quotations],
  quotation_lines: [qk.quotations],
  purchase_orders: [qk.pos],
  invoices: [['invoices']],
  activity_log: [qk.activity],
};

/**
 * Live sync: database changes made by anyone refresh the matching lists on every open screen,
 * and a presence channel shows who is online. Needs migration 006 (tables added to realtime).
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { profile } = useAuth();
  const loc = useLocation();
  const [online, setOnline] = useState<OnlineUser[]>([]);
  const [connected, setConnected] = useState(false);
  const chanRef = useRef<ReturnType<typeof sb.channel> | null>(null);
  const pending = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!profile) return;
    const flush = () => {
      const tables = [...pending.current]; pending.current.clear();
      const keys = new Set(tables.flatMap((t) => (TABLE_KEYS[t] || []).map((k) => JSON.stringify(k))));
      keys.forEach((k) => void qc.invalidateQueries({ queryKey: JSON.parse(k) }));
    };
    const ch = sb.channel('bims-live', { config: { presence: { key: profile.id } } });
    for (const table of Object.keys(TABLE_KEYS)) {
      ch.on('postgres_changes', { event: '*', schema: 'public', table }, (payload) => {
        pending.current.add(table);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(flush, 600); // batch bursts (imports, PO receipts)
        if (table === 'activity_log' && payload.eventType === 'INSERT') {
          const row = payload.new as { user_id?: string; user_name?: string; details?: string; type?: string };
          if (row.user_id && row.user_id !== profile.id && row.type !== 'login' && row.details) {
            toast(row.user_name || 'Someone', { description: row.details, duration: 4000 });
          }
        }
      });
    }
    ch.on('presence', { event: 'sync' }, () => {
      const state = ch.presenceState<OnlineUser>();
      const users = Object.values(state).map((arr) => arr[0]).filter(Boolean);
      setOnline(users.sort((a, b) => a.name.localeCompare(b.name)));
    });
    ch.subscribe(async (status) => {
      setConnected(status === 'SUBSCRIBED');
      if (status === 'SUBSCRIBED') {
        await ch.track({ id: profile.id, name: profile.full_name || profile.username || 'User', role: profile.role, page: location.pathname, since: new Date().toISOString() });
      }
    });
    chanRef.current = ch;
    return () => { if (timer.current) clearTimeout(timer.current); void sb.removeChannel(ch); chanRef.current = null; };
  }, [profile, qc]);

  // Tell others which page you're on
  useEffect(() => {
    const ch = chanRef.current;
    if (ch && profile && connected) void ch.track({ id: profile.id, name: profile.full_name || profile.username || 'User', role: profile.role, page: loc.pathname, since: new Date().toISOString() });
  }, [loc.pathname, profile, connected]);

  return <Ctx.Provider value={{ online, connected }}>{children}</Ctx.Provider>;
}

export function useLive() { return useContext(Ctx); }
