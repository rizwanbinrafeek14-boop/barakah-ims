// Phone/desktop notifications (Web Push) for calls and account requests.
// The keys live in the database (migration 010); the team-actions edge function sends the pushes.
import { sb } from './supabase';
import { errMsg } from './utils';

/** Call the team-actions edge function. Throws with the function's own message. */
export async function teamAction<T = { ok: true }>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await sb.functions.invoke('team-actions', { body: { action, ...body } });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    let msg = errMsg(error);
    try { const j = await ctx?.json(); if (j?.error) msg = j.error; } catch { /* keep msg */ }
    if (ctx?.status === 404 || /Failed to send a request/i.test(msg)) msg = 'The team-actions function is not deployed yet (see DEPLOY.md).';
    throw new Error(msg);
  }
  return data as T;
}

/** Alert the person you're ringing on their devices. Best-effort: resolves to why it can't reach them, or null. */
export async function notifyCall(callId: string, calleeId: string, event: 'ring' | 'missed'): Promise<'not-deployed' | 'no-devices' | null> {
  try { return (await teamAction<{ sent: number }>('call', { call_id: callId, callee_id: calleeId, event })).sent === 0 ? 'no-devices' : null; }
  catch (e) { return /not deployed/.test(errMsg(e)) ? 'not-deployed' : null; }
}

/** A notification from the open app. Android Chrome refuses `new Notification` and only shows them through the service worker. */
export function showNotification(title: string, opts: NotificationOptions, url?: string, onOpen?: () => void) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(title, { icon: '/icon-192.png', ...opts });
    n.onclick = () => { window.focus(); onOpen?.(); n.close(); };
  } catch {
    void navigator.serviceWorker?.ready.then((r) => r.showNotification(title, { icon: '/icon-192.png', ...opts, data: { url: url || location.href } })).catch(() => undefined);
  }
}

export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isAppleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** iPhone/iPad only allow notifications for apps added to the Home Screen. */
export const needsHomeScreen = () => isAppleMobile() && !standalone();

const b64u = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function fromB64u(s: string): Uint8Array<ArrayBuffer> {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(b.length));
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

async function registration(timeoutMs = 8000): Promise<ServiceWorkerRegistration | null> {
  if (!pushSupported()) return null;
  return Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), timeoutMs))]);
}

/** The notification key everyone signs up with, or null when an admin hasn't set notifications up. */
export async function pushPublicKey(): Promise<string | null> {
  const { data, error } = await sb.rpc('push_public_key');
  if (error) return null;
  return (data as string | null) || null;
}

function deviceName() {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return `${os}${br ? ' · ' + br : ''}${standalone() ? ' (app)' : ''}`;
}

async function save(sub: PushSubscription) {
  const j = sub.toJSON();
  const { error } = await sb.rpc('push_subscribe', { p_endpoint: sub.endpoint, p_p256dh: j.keys?.p256dh ?? '', p_auth: j.keys?.auth ?? '', p_device: deviceName() });
  if (error) throw new Error(error.message);
}

const sameKey = (sub: PushSubscription, key: string) => {
  const k = sub.options?.applicationServerKey;
  return !k || b64u(k) === key; // browsers that don't report the key: assume it matches
};

export type PushState = 'unsupported' | 'home-screen' | 'not-set-up' | 'blocked' | 'off' | 'on';

/** Notifications for this device, as the person sees them. */
export async function pushState(): Promise<PushState> {
  if (needsHomeScreen() && !pushSupported()) return 'home-screen';
  if (!pushSupported()) return 'unsupported';
  const key = await pushPublicKey();
  if (!key) return 'not-set-up';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await registration();
  if (!reg) return 'unsupported';
  const sub = await reg.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' && sameKey(sub, key) ? 'on' : 'off';
}

/** Ask permission and turn notifications on for this device. Must run from a tap/click (iPhone requires it). */
export async function enablePush(): Promise<void> {
  if (needsHomeScreen()) throw new Error('On iPhone and iPad, add the app to your Home Screen first (Share → Add to Home Screen), then open it from there.');
  if (!pushSupported()) throw new Error('This browser cannot show notifications.');
  const key = await pushPublicKey();
  if (!key) throw new Error('An admin needs to turn on notifications in Settings first.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Notifications are blocked for this site. Allow them in your browser or phone settings.' : 'Notifications were not allowed.');
  const reg = await registration();
  if (!reg) throw new Error('The app is still installing. Reload the page and try again.');
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, key)) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(key) });
  await save(sub);
}

/** Turn notifications off for this device. */
export async function disablePush(): Promise<void> {
  const reg = await registration(3000);
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await sb.rpc('push_unsubscribe', { p_endpoint: sub.endpoint });
  await sub.unsubscribe();
}

/** Stop this device getting the signed-in person's notifications, but keep permission for the next sign-in. */
export async function forgetPushUser(): Promise<void> {
  try {
    const reg = await registration(1500);
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await sb.rpc('push_unsubscribe', { p_endpoint: sub.endpoint });
  } catch { /* best-effort */ }
}

/**
 * After sign-in: if this device already allowed notifications, make sure they go to whoever is signed in now,
 * and re-subscribe if an admin replaced the keys. Never asks for permission.
 */
export async function syncPush(): Promise<void> {
  try {
    if (!pushSupported() || Notification.permission !== 'granted') return;
    const reg = await registration();
    const sub = await reg?.pushManager.getSubscription();
    if (!reg || !sub) return;
    const key = await pushPublicKey();
    if (!key) return;
    if (sameKey(sub, key)) { await save(sub); return; }
    await sub.unsubscribe();
    await save(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(key) }));
  } catch { /* best-effort */ }
}

/** The app is open: clear "X is calling you" notifications (the call screen shows them instead). */
export async function clearCallNotifications(): Promise<void> {
  try {
    const reg = await registration(1500);
    const list = await reg?.getNotifications();
    list?.forEach((n) => { if ((n.data as { kind?: string } | null)?.kind === 'call') n.close(); });
  } catch { /* ignore */ }
}

/** Admin: make the key pair notifications are signed with (in the browser; the private half goes to the database). */
export async function generatePushKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const raw = await crypto.subtle.exportKey('raw', kp.publicKey);
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  if (!jwk.d) throw new Error('This browser could not make the keys.');
  return { publicKey: b64u(raw), privateKey: jwk.d };
}
