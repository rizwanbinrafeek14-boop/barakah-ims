import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Bell, BellOff, Camera, KeyRound, Mail, Share, Trash2, X } from 'lucide-react';
import { Badge, Button, Dialog, Field, Input, Textarea } from '@/components/ui';
import { UserAvatar } from '@/components/UserAvatar';
import { useAuth } from '@/lib/auth';
import { useInvalidate, qk } from '@/data/queries';
import { cancelRequest, removeAvatar, requestChange, saveDisplayName, setNewPassword, uploadAvatar, useMyRequests, type AccountRequest, type RequestKind } from '@/data/account';
import { disablePush, enablePush, pushState, type PushState } from '@/lib/push';
import { cn, errMsg, relTime } from '@/lib/utils';

const STATUS: Record<AccountRequest['status'], { label: string; tone: 'warn' | 'ok' | 'bad' | 'neutral' | 'info' }> = {
  pending: { label: 'Waiting for an admin', tone: 'warn' },
  approved: { label: 'Approved', tone: 'ok' },
  rejected: { label: 'Not approved', tone: 'bad' },
  done: { label: 'Done', tone: 'ok' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

/** "My profile": picture, display name, notifications, and asking an admin to change your email or password. */
export function ProfileDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const { profile, refreshProfile } = useAuth();
  const invalidate = useInvalidate();
  const uid = profile?.id;
  const { data: requests } = useMyRequests(open ? uid : undefined);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<RequestKind | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => { if (open) { setName(profile?.full_name || ''); setAsking(null); } }, [open, profile?.full_name]);
  if (!profile || !uid) return null;

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    try { await fn(); if (ok) toast.success(ok); return true; } catch (e) { toast.error(errMsg(e)); return false; } finally { setBusy(null); }
  };
  const afterProfile = async () => { await refreshProfile(); await invalidate(qk.profiles); };

  const latest = (k: RequestKind) => (requests || []).find((r) => r.kind === k && (r.status === 'pending' || r.status === 'approved' || (r.decided_at && Date.now() - new Date(r.decided_at).getTime() < 7 * 864e5)));
  const open_ = (k: RequestKind) => { const r = latest(k); return !!r && (r.status === 'pending' || r.status === 'approved'); };
  const setUp = requests !== null;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()} title="My profile" description="How you appear to the team, and your sign-in details." size="md">
      <div className="grid gap-6">
        {/* Picture + name */}
        <section className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <div className="flex flex-col items-center gap-2">
            <button type="button" onClick={() => file.current?.click()} className="group relative rounded-full outline-none focus-visible:ring-2 focus-visible:ring-gold" aria-label="Change picture" disabled={!setUp || !!busy}>
              <UserAvatar name={profile.full_name || profile.username} url={profile.avatar_url} className="size-24 bg-gradient-to-br from-gold-2 to-gold text-2xl text-white" />
              <span className="absolute inset-0 grid place-items-center rounded-full bg-black/45 text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100"><Camera className="size-6" /></span>
            </button>
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run('pic', async () => { await uploadAvatar(uid, f); await afterProfile(); }, 'Picture updated'); }} />
            <div className="flex gap-1">
              <Button size="sm" variant="outline" loading={busy === 'pic'} disabled={!setUp} onClick={() => file.current?.click()}><Camera />{profile.avatar_url ? 'Change' : 'Add picture'}</Button>
              {profile.avatar_url && <Button size="icon-sm" variant="ghost" aria-label="Remove picture" title="Remove picture" loading={busy === 'rm'} onClick={() => void run('rm', async () => { await removeAvatar(uid); await afterProfile(); }, 'Picture removed')}><Trash2 /></Button>}
            </div>
          </div>
          <div className="grid flex-1 gap-2">
            <Field label="Display name" hint="Shown in chat, calls and on everything you do.">
              <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void run('name', async () => { await saveDisplayName(uid, name); await afterProfile(); }, 'Name saved'); }} />
            </Field>
            <Button variant="primary" size="sm" className="justify-self-start" loading={busy === 'name'} disabled={!name.trim() || name.trim() === (profile.full_name || '')}
              onClick={() => void run('name', async () => { await saveDisplayName(uid, name); await afterProfile(); }, 'Name saved')}>Save name</Button>
          </div>
        </section>
        {!setUp && <p className="-mt-3 rounded-xl bg-warn-soft px-3 py-2 text-xs text-ink-2">Pictures and change requests need database update 010. Ask an admin to run it (Settings → Database setup).</p>}

        {/* Sign-in details */}
        <section className="grid gap-3">
          <h3 className="text-[13px] font-bold tracking-wide text-muted uppercase">Sign-in</h3>
          <Row icon={Mail} title="Email" value={profile.email || '—'}
            action={!open_('email') && <Button size="sm" variant="outline" disabled={!setUp} onClick={() => setAsking(asking === 'email' ? null : 'email')}>Ask to change</Button>} />
          {asking === 'email' && <AskForm kind="email" current={profile.email} busy={busy === 'ask'} onCancel={() => setAsking(null)}
            onSend={async (newEmail, reason) => { if (await run('ask', () => requestChange('email', { newEmail, reason }), 'Sent to an admin for approval')) setAsking(null); }} />}
          <RequestLine r={latest('email')} busy={busy} onCancel={(id) => void run('cx', () => cancelRequest(id), 'Request cancelled')} />

          <Row icon={KeyRound} title="Password" value="••••••••"
            action={!open_('password') && <Button size="sm" variant="outline" disabled={!setUp} onClick={() => setAsking(asking === 'password' ? null : 'password')}>Ask to change</Button>} />
          {asking === 'password' && <AskForm kind="password" busy={busy === 'ask'} onCancel={() => setAsking(null)}
            onSend={async (_e, reason) => { if (await run('ask', () => requestChange('password', { reason }), 'Sent to an admin for approval')) setAsking(null); }} />}
          <RequestLine r={latest('password')} busy={busy} onCancel={(id) => void run('cx', () => cancelRequest(id), 'Request cancelled')} />
          {latest('password')?.status === 'approved' && <NewPassword r={latest('password')!} onDone={() => invalidate(['account_requests'])} />}
          <p className="text-xs text-muted">Email and password changes are checked by an admin first. You’ll get a notification when they decide.</p>
        </section>

        <NotificationsRow open={open} />
      </div>
    </Dialog>
  );
}

function Row({ icon: Icon, title, value, action }: { icon: typeof Mail; title: string; value: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-surface-2/50 px-3 py-2.5">
      <Icon className="size-4 shrink-0 text-muted" />
      <div className="min-w-0 flex-1"><p className="text-xs text-muted">{title}</p><p className="truncate text-sm font-semibold text-ink">{value}</p></div>
      {action}
    </div>
  );
}

function AskForm({ kind, current, busy, onSend, onCancel }: { kind: RequestKind; current?: string | null; busy: boolean; onSend(email: string, reason: string): void; onCancel(): void }) {
  const [email, setEmail] = useState('');
  const [reason, setReason] = useState('');
  const bad = kind === 'email' && (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) || email.trim().toLowerCase() === (current || '').toLowerCase());
  return (
    <div className="grid gap-3 rounded-xl border border-gold/40 bg-gold-soft/40 p-3">
      {kind === 'email' && <Field label="New email" required><Input type="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" /></Field>}
      <Field label="Reason" hint="Optional — helps the admin decide."><Textarea rows={2} maxLength={300} autoFocus={kind === 'password'} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={kind === 'password' ? 'e.g. I think someone knows my password' : 'e.g. New company email'} /></Field>
      <div className="flex gap-2"><Button size="sm" variant="primary" loading={busy} disabled={bad} onClick={() => onSend(email, reason)}>Send for approval</Button><Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button></div>
    </div>
  );
}

function RequestLine({ r, busy, onCancel }: { r?: AccountRequest; busy: string | null; onCancel(id: string): void }) {
  if (!r) return null;
  const st = STATUS[r.status];
  const what = r.kind === 'email' ? `Change email to ${r.new_email}` : 'Change password';
  return (
    <div className="-mt-1 flex flex-wrap items-center gap-2 px-1 text-[13px]">
      <Badge tone={st.tone} dot>{st.label}</Badge>
      <span className="min-w-0 flex-1 text-ink-2">{what} · <span className="text-muted">{relTime(r.decided_at || r.created_at)}</span>
        {r.status === 'rejected' && r.admin_note && <span className="block text-xs text-muted">Admin: “{r.admin_note}”</span>}
        {r.status === 'done' && r.kind === 'email' && <span className="block text-xs text-muted">Sign in with the new email from now on.</span>}
      </span>
      {(r.status === 'pending' || r.status === 'approved') && <Button size="sm" variant="ghost" loading={busy === 'cx'} onClick={() => onCancel(r.id)}><X />Cancel</Button>}
    </div>
  );
}

function timeLeft(iso: string) {
  const m = Math.max(1, Math.round((new Date(iso).getTime() - Date.now()) / 60000));
  return m >= 60 ? `${Math.round(m / 60)} h` : `${m} min`;
}

function NewPassword({ r, onDone }: { r: AccountRequest; onDone(): void }) {
  const [a, setA] = useState(''); const [b, setB] = useState(''); const [busy, setBusy] = useState(false);
  const err = a && a.length < 8 ? 'At least 8 characters' : a.length > 72 ? 'At most 72 characters' : b && a !== b ? 'The two passwords don’t match' : null;
  const save = async () => {
    setBusy(true);
    try { await setNewPassword(r.id, a); toast.success('Password changed', { description: 'Use it the next time you sign in.' }); setA(''); setB(''); onDone(); }
    catch (e) { toast.error(errMsg(e)); onDone(); } finally { setBusy(false); }
  };
  return (
    <form className="grid gap-3 rounded-xl border border-ok/40 bg-ok-soft/40 p-3" onSubmit={(e) => { e.preventDefault(); if (!err && a && a === b) void save(); }}>
      <p className="text-sm font-semibold text-ink">Choose your new password{r.expires_at && <span className="font-normal text-muted"> · within {timeLeft(r.expires_at)}</span>}</p>
      <input type="text" name="username" autoComplete="username" className="hidden" readOnly value="" />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="New password"><Input type="password" autoComplete="new-password" value={a} onChange={(e) => setA(e.target.value)} /></Field>
        <Field label="Type it again" error={err}><Input type="password" autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} /></Field>
      </div>
      <Button type="submit" size="sm" variant="success" className="justify-self-start" loading={busy} disabled={!a || a !== b || !!err}>Set new password</Button>
    </form>
  );
}

const PUSH_TEXT: Record<PushState, string> = {
  on: 'On for this device — you’ll be told about calls even when the app is closed.',
  off: 'Off for this device.',
  blocked: 'Blocked in this browser. Allow notifications for this site in your browser or phone settings, then try again.',
  'not-set-up': 'An admin needs to turn on notifications first (Settings → General).',
  'home-screen': 'On iPhone and iPad: tap Share, then “Add to Home Screen”, and open the app from there to turn on notifications.',
  unsupported: 'This browser can’t show notifications.',
};

function NotificationsRow({ open }: { open: boolean }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setState(null); void pushState().then(setState); } }, [open]);
  const toggle = async () => {
    setBusy(true);
    try {
      if (state === 'on') { await disablePush(); toast.success('Notifications off for this device'); }
      else { await enablePush(); toast.success('Notifications on', { description: 'You’ll get calls even when the app is closed.' }); }
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); setState(await pushState()); }
  };
  const canToggle = state === 'on' || state === 'off' || state === 'blocked';
  return (
    <section className="grid gap-2">
      <h3 className="text-[13px] font-bold tracking-wide text-muted uppercase">Notifications</h3>
      <div className="flex items-center gap-3 rounded-xl border border-line bg-surface-2/50 px-3 py-2.5">
        {state === 'home-screen' ? <Share className="size-4 shrink-0 text-muted" /> : state === 'on' ? <Bell className="size-4 shrink-0 text-ok" /> : <BellOff className="size-4 shrink-0 text-muted" />}
        <p className={cn('min-w-0 flex-1 text-[13px]', state === 'on' ? 'text-ink' : 'text-ink-2')}>{state ? PUSH_TEXT[state] : 'Checking…'}</p>
        {canToggle && <Button size="sm" variant={state === 'on' ? 'outline' : 'primary'} loading={busy} onClick={toggle}>{state === 'on' ? 'Turn off' : 'Turn on'}</Button>}
      </div>
    </section>
  );
}
