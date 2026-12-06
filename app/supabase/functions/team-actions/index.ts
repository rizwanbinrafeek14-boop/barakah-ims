// Supabase Edge Function "team-actions": phone/desktop notifications for calls, and admin approval of
// email/password change requests. Needs migration 010. Deploy it from the Supabase dashboard (see DEPLOY.md)
// with "Verify JWT" ON. It needs no secrets of its own: Supabase gives every function SUPABASE_URL,
// SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY, and the notification keys live in the push_config table.
//
// POST { action, ... } with the signed-in user's token (the app's sb.functions.invoke does this):
//   call        { call_id, callee_id, event: 'ring' | 'missed' }  – the caller tells the person rung (checked against call_logs)
//   request     { request_id }                                    – tell admins someone asked to change their email/password
//   approve     { request_id }                                    – admin: email changes at once; password may be set for 24 h
//   reject      { request_id, note? }                             – admin
//   set-password{ request_id, password }                          – the person, after approval
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

// deno-lint-ignore no-explicit-any
const D = (globalThis as any).Deno;
const env = (k: string) => D?.env?.get(k) as string;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const fail = (msg: string, status = 400) => json({ error: msg }, status);
const PASSWORD_WINDOW_H = 24;

type Push = { title: string; body: string; tag?: string; url?: string; kind?: 'call' | 'missed' | 'account'; requireInteraction?: boolean };

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail('POST only', 405);
  const url = env('SUPABASE_URL'), anon = env('SUPABASE_ANON_KEY'), service = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anon || !service) return fail('Function is missing its Supabase settings', 500);

  // Who is asking (their own token, so row security applies to this client).
  const authz = req.headers.get('Authorization') || '';
  const asUser = createClient(url, anon, { global: { headers: { Authorization: authz } }, auth: { persistSession: false } });
  const { data: u } = await asUser.auth.getUser();
  if (!u?.user) return fail('Sign in first', 401);
  const me = u.user.id;
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: myProfile } = await admin.from('profiles').select('id, full_name, username, role, status').eq('id', me).maybeSingle();
  if (!myProfile || myProfile.status === 'inactive') return fail('Not allowed', 403);
  const myName = myProfile.full_name || myProfile.username || 'Someone';
  const isAdmin = myProfile.role === 'admin';

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail('Bad request'); }
  const action = String(body.action || '');

  /** Send a notification to every device of these people; forget devices the push service says are gone. */
  const pushTo = async (userIds: string[], msg: Push) => {
    if (!userIds.length) return 0;
    const { data: cfg } = await admin.from('push_config').select('public_key, private_key').eq('id', 1).maybeSingle();
    if (!cfg?.public_key || !cfg?.private_key) return 0; // notifications not set up yet
    webpush.setVapidDetails(`mailto:notifications@${new URL(req.headers.get('origin') || 'https://barakahims.com').hostname}`, cfg.public_key, cfg.private_key);
    const { data: subs } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').in('user_id', userIds);
    let sent = 0;
    await Promise.all((subs || []).map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: msg.kind === 'call' ? 45 : 86400, urgency: msg.kind === 'call' ? 'high' : 'normal' });
        sent++;
        void admin.from('push_subscriptions').update({ last_used_at: new Date().toISOString() }).eq('id', s.id);
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await admin.from('push_subscriptions').delete().eq('id', s.id);
      }
    }));
    return sent;
  };
  const getRequest = async (id: unknown) => {
    const { data } = await admin.from('account_requests').select('*').eq('id', String(id || '')).maybeSingle();
    return data as null | { id: string; user_id: string; kind: 'email' | 'password'; new_email: string | null; status: string; expires_at: string | null };
  };

  switch (action) {
    case 'call': {
      const callId = String(body.call_id || ''), callee = String(body.callee_id || ''), event = body.event === 'missed' ? 'missed' : 'ring';
      // Only the caller of a logged call may notify the person they rang.
      const { data: log } = await admin.from('call_logs').select('kind, status, room_id').eq('call_id', callId).eq('callee_id', callee).eq('caller_id', me).maybeSingle();
      if (!log) return fail('No such call', 404);
      const video = log.kind === 'video';
      const msg: Push = event === 'ring'
        ? { kind: 'call', title: `${myName} is ${video ? 'video ' : ''}calling you`, body: 'Open Barakah IMS to answer', tag: `call-${callId}`, url: '/', requireInteraction: true }
        : { kind: 'missed', title: `Missed ${video ? 'video ' : ''}call from ${myName}`, body: 'Tap to see your calls', tag: `call-${callId}`, url: '/calls' };
      return json({ sent: await pushTo([callee], msg) });
    }
    case 'request': {
      const r = await getRequest(body.request_id);
      if (!r || r.user_id !== me || r.status !== 'pending') return fail('No such request', 404);
      const { data: admins } = await admin.from('profiles').select('id').eq('role', 'admin').neq('status', 'inactive');
      const what = r.kind === 'email' ? 'their email' : 'their password';
      return json({ sent: await pushTo((admins || []).map((a) => a.id).filter((id) => id !== me), { kind: 'account', title: 'Approval needed', body: `${myName} asked to change ${what}`, tag: `req-${r.id}`, url: '/users' }) });
    }
    case 'approve':
    case 'reject': {
      if (!isAdmin) return fail('Only an admin can do that', 403);
      const r = await getRequest(body.request_id);
      if (!r || r.status !== 'pending') return fail('This request is no longer waiting', 409);
      if (r.user_id === me) {
        // An admin's own request needs another admin, unless they are the only one.
        const { data: others } = await admin.from('profiles').select('id').eq('role', 'admin').neq('status', 'inactive').neq('id', me);
        if (others?.length) return fail('Ask another admin to approve your own request', 403);
      }
      const now = new Date().toISOString();
      if (action === 'reject') {
        const note = String(body.note || '').slice(0, 300) || null;
        await admin.from('account_requests').update({ status: 'rejected', admin_note: note, decided_by: me, decided_at: now }).eq('id', r.id);
        await pushTo([r.user_id], { kind: 'account', title: `Your ${r.kind} change was not approved`, body: note || 'Ask your admin for details', tag: `req-${r.id}`, url: '/?profile=1' });
        return json({ ok: true });
      }
      if (r.kind === 'email') {
        const email = String(r.new_email || '').trim().toLowerCase();
        const { error } = await admin.auth.admin.updateUserById(r.user_id, { email, email_confirm: true });
        if (error) return fail(/already|exists|registered/i.test(error.message) ? 'That email is already used by another account' : error.message, 400);
        await admin.from('profiles').update({ email }).eq('id', r.user_id);
        await admin.from('account_requests').update({ status: 'done', decided_by: me, decided_at: now }).eq('id', r.id);
        await pushTo([r.user_id], { kind: 'account', title: 'Your email was changed', body: `Sign in with ${email} from now on`, tag: `req-${r.id}`, url: '/?profile=1' });
        return json({ ok: true, done: true });
      }
      const expires = new Date(Date.now() + PASSWORD_WINDOW_H * 3600_000).toISOString();
      await admin.from('account_requests').update({ status: 'approved', decided_by: me, decided_at: now, expires_at: expires }).eq('id', r.id);
      await pushTo([r.user_id], { kind: 'account', title: 'Password change approved', body: `Open My profile to set your new password (within ${PASSWORD_WINDOW_H} hours)`, tag: `req-${r.id}`, url: '/?profile=1' });
      return json({ ok: true, expires_at: expires });
    }
    case 'set-password': {
      const r = await getRequest(body.request_id);
      if (!r || r.user_id !== me || r.kind !== 'password' || r.status !== 'approved') return fail('Your password change has not been approved', 403);
      if (!r.expires_at || new Date(r.expires_at).getTime() < Date.now()) {
        await admin.from('account_requests').update({ status: 'cancelled' }).eq('id', r.id);
        return fail('The approval has expired. Please ask again.', 410);
      }
      const password = String(body.password || '');
      if (password.length < 8) return fail('Use at least 8 characters');
      if (password.length > 72) return fail('Use at most 72 characters');
      const { error } = await admin.auth.admin.updateUserById(me, { password });
      if (error) return fail(error.message, 400);
      await admin.from('account_requests').update({ status: 'done' }).eq('id', r.id);
      return json({ ok: true });
    }
    default:
      return fail('Unknown action');
  }
}

if (D?.serve && !D?.env?.get('TEAM_ACTIONS_NO_SERVE')) D.serve(handle);
