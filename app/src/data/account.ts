// Your own profile (picture, display name) and email/password change requests that an admin approves. Migration 010.
import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { must, sb } from '@/lib/supabase';
import { teamAction } from '@/lib/push';

export type RequestKind = 'email' | 'password';
export type RequestStatus = 'pending' | 'approved' | 'rejected' | 'done' | 'cancelled';
export interface AccountRequest {
  id: string;
  user_id: string;
  kind: RequestKind;
  new_email: string | null;
  reason: string | null;
  status: RequestStatus;
  admin_note: string | null;
  decided_by: string | null;
  decided_at: string | null;
  expires_at: string | null;
  created_at: string;
}

export const ak = {
  mine: (uid: string) => ['account_requests', 'mine', uid] as const,
  pending: ['account_requests', 'pending'] as const,
};

const notSetUp = (e: { code?: string; message?: string } | null) => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message || ''));

/** Live updates for the request lists (subscribed once, from the app shell) (only once migration 010 is in, so a missing table can't break anything). */
function useRequestsLive(enabled: boolean, filter?: string) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const ch = sb.channel(`acct-req-${filter || 'all'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'account_requests', ...(filter ? { filter } : {}) }, () => { void qc.invalidateQueries({ queryKey: ['account_requests'] }); })
      .subscribe();
    return () => { void sb.removeChannel(ch); };
  }, [enabled, filter, qc]);
}

/** Your requests from the last 30 days (null = migration 010 not run). */
export function useMyRequests(uid: string | undefined, live = false) {
  const q = useQuery({
    queryKey: ak.mine(uid || '-'),
    enabled: !!uid,
    queryFn: async () => {
      const since = new Date(Date.now() - 30 * 864e5).toISOString();
      const r = await sb.from('account_requests').select('*').eq('user_id', uid!).gte('created_at', since).order('created_at', { ascending: false });
      if (notSetUp(r.error)) return null;
      return must(r) as AccountRequest[];
    },
  });
  useRequestsLive(live && !!uid && Array.isArray(q.data), uid ? `user_id=eq.${uid}` : undefined);
  return q;
}

/** Admin: requests waiting for a decision. */
export function usePendingRequests(isAdmin: boolean, live = false) {
  const q = useQuery({
    queryKey: ak.pending,
    enabled: isAdmin,
    queryFn: async () => {
      const r = await sb.from('account_requests').select('*').eq('status', 'pending').order('created_at');
      if (notSetUp(r.error)) return [] as AccountRequest[];
      return must(r) as AccountRequest[];
    },
  });
  useRequestsLive(live && isAdmin && q.isSuccess);
  return q;
}

export async function requestChange(kind: RequestKind, opts: { newEmail?: string; reason?: string }) {
  const r = await sb.from('account_requests').insert({ kind, new_email: kind === 'email' ? opts.newEmail?.trim().toLowerCase() : null, reason: opts.reason?.trim() || null }).select().single();
  if (r.error) {
    if (r.error.code === '23505') throw new Error(`You already have an open ${kind} change request.`);
    if (notSetUp(r.error)) throw new Error('An admin needs to run database update 010 first.');
    if (r.error.code === '23514') throw new Error('That email address doesn’t look right.');
    throw new Error(r.error.message);
  }
  const row = r.data as AccountRequest;
  void teamAction('request', { request_id: row.id }).catch(() => { /* admins still see it in Users */ });
  return row;
}

export async function cancelRequest(id: string) {
  must(await sb.rpc('account_request_cancel', { p_id: id }));
}

export const decideRequest = (id: string, approve: boolean, note?: string) =>
  teamAction(approve ? 'approve' : 'reject', { request_id: id, ...(note ? { note } : {}) });

export const setNewPassword = (id: string, password: string) => teamAction('set-password', { request_id: id, password });

/** Square, centred, 256 px JPEG, so pictures are small and load fast everywhere. */
export async function squareAvatar(file: File, size = 256): Promise<Blob> {
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('That file isn’t a picture this browser can read.'); });
  const s = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size);
  ctx.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size);
  bmp.close();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not prepare the picture.'))), 'image/jpeg', 0.86));
}

export async function uploadAvatar(uid: string, file: File): Promise<string> {
  const blob = await squareAvatar(file);
  const path = `${uid}/${Date.now()}.jpg`;
  const up = await sb.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: true });
  if (up.error) throw new Error(/bucket not found/i.test(up.error.message) ? 'An admin needs to run database update 010 first.' : up.error.message);
  const url = sb.storage.from('avatars').getPublicUrl(path).data.publicUrl;
  must(await sb.from('profiles').update({ avatar_url: url }).eq('id', uid));
  // Tidy up older pictures (best-effort).
  const old = await sb.storage.from('avatars').list(uid);
  const stale = (old.data || []).map((f) => `${uid}/${f.name}`).filter((p) => p !== path);
  if (stale.length) void sb.storage.from('avatars').remove(stale);
  return url;
}

export async function removeAvatar(uid: string) {
  must(await sb.from('profiles').update({ avatar_url: null }).eq('id', uid));
  const old = await sb.storage.from('avatars').list(uid);
  const all = (old.data || []).map((f) => `${uid}/${f.name}`);
  if (all.length) void sb.storage.from('avatars').remove(all);
}

export async function saveDisplayName(uid: string, name: string) {
  const n = name.trim().slice(0, 80);
  if (!n) throw new Error('Please enter a name.');
  must(await sb.from('profiles').update({ full_name: n }).eq('id', uid));
}
