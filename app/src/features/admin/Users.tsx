import { useState } from 'react';
import { toast } from 'sonner';
import { Check, Copy, KeyRound, Mail, Pencil, UserPlus, UserCog, X } from 'lucide-react';
import { Badge, Button, Card, CardHeader, Dialog, EmptyState, Field, Input, PageHeader, Select, Skeleton, Table, Td, Textarea } from '@/components/ui';
import { UserAvatar } from '@/components/UserAvatar';
import { decideRequest, usePendingRequests, type AccountRequest } from '@/data/account';
import { useInvalidate, useProfiles, qk } from '@/data/queries';
import { isolatedClient, must, sb } from '@/lib/supabase';
import { useAuth, logActivity } from '@/lib/auth';
import type { Profile, Role } from '@/domain/types';
import { COMPANY_NAMES } from '@/domain/companies';
import { errMsg, relTime } from '@/lib/utils';

const ROLE_TONE = { admin: 'gold', manager: 'info', viewer: 'neutral' } as const;
const ROLE_HELP: Record<Role, string> = { admin: 'Everything, including users, settings, suppliers and deleting', manager: 'Products, stock, quotations, customers and purchase orders', viewer: 'Read-only' };

export default function Users() {
  const { data: users = [], isLoading } = useProfiles();
  const { profile } = useAuth();
  const invalidate = useInvalidate();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Profile | null>(null);
  const [form, setForm] = useState({ full_name: '', email: '', username: '', password: '', role: 'viewer' as Role, company_access: 'all' });
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);

  const create = async () => {
    if (!form.email || !form.full_name) { toast.error('Name and email are required'); return; }
    if (form.password.length < 8) { toast.error('Password must be at least 8 characters'); return; }
    setBusy(true);
    try {
      // Separate, non-persisting client: the admin stays signed in.
      const { data, error } = await isolatedClient().auth.signUp({ email: form.email.trim(), password: form.password, options: { data: { full_name: form.full_name } } });
      // Supabase answers a taken email with a made-up user that has no identities (when email confirmation is on)
      if (/already/i.test(error?.message || '') || data.user?.identities?.length === 0) throw new Error('This email already has an account. Find it in the list: Edit sets the role, Enable lets them in.');
      if (error) throw error;
      const id = data.user?.id;
      if (!id) throw new Error('Supabase did not return the new user.');
      must(await sb.from('profiles').upsert({ id, email: form.email.trim(), full_name: form.full_name, username: form.username || form.email.split('@')[0], role: form.role, company_access: form.company_access, status: 'active' }));
      logActivity('user_create', `Added user ${form.email} as ${form.role}`);
      await invalidate(qk.profiles);
      setCreated({ email: form.email, password: form.password });
      setAdding(false); setForm({ full_name: '', email: '', username: '', password: '', role: 'viewer', company_access: 'all' });
    } catch (e) { toast.error('Could not create user', { description: errMsg(e) }); } finally { setBusy(false); }
  };
  const update = async (u: Profile, patch: Partial<Profile>) => {
    try {
      must(await sb.from('profiles').update(patch).eq('id', u.id));
      logActivity('user_update', `Updated ${u.email}: ${Object.entries(patch).map(([k, v]) => `${k}=${v}`).join(', ')}`);
      await invalidate(qk.profiles); toast.success('User updated'); setEditing(null);
    } catch (e) { toast.error('Update failed', { description: errMsg(e) }); }
  };

  return (
    <div>
      <PageHeader title="Users" subtitle={`${users.length} accounts`} actions={<Button variant="primary" onClick={() => setAdding(true)}><UserPlus />Add user</Button>} />
      <PendingRequests users={users} me={profile?.id} />
      <Card className="overflow-hidden">
        {isLoading ? <div className="grid gap-3 p-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
          : users.length === 0 ? <EmptyState icon={UserCog} title="No users" />
          : (
            <Table head={['User', 'Role', 'Company access', 'Last login', 'Status', '']}>
              {users.map((u) => (
                <tr key={u.id}>
                  <Td><div className="flex items-center gap-3"><UserAvatar name={u.full_name || u.username} url={u.avatar_url} className="size-9 bg-surface-2 text-xs text-ink-2 ring-1 ring-line" /><div className="min-w-0"><p className="font-semibold text-ink">{u.full_name || u.username}{u.id === profile?.id && <span className="ms-2 text-xs text-muted">(you)</span>}</p><p className="text-xs text-muted">{u.email}</p></div></div></Td>
                  <Td><Badge tone={ROLE_TONE[u.role] || 'neutral'} className="capitalize">{u.role}</Badge></Td>
                  <Td className="text-[13px]">{!u.company_access || u.company_access === 'all' ? 'All companies' : COMPANY_NAMES[u.company_access]}</Td>
                  <Td className="text-xs text-muted">{u.last_login ? relTime(u.last_login) : 'Never'}</Td>
                  <Td><Badge tone={u.status === 'inactive' ? 'bad' : 'ok'} dot>{u.status === 'inactive' ? 'Disabled' : 'Active'}</Badge></Td>
                  <Td className="text-end whitespace-nowrap">
                    {u.id !== profile?.id && <>
                      <Button size="icon-sm" variant="ghost" aria-label="Edit" onClick={() => setEditing(u)}><Pencil /></Button>
                      <Button size="sm" variant="ghost" className={u.status === 'inactive' ? 'text-ok' : 'text-bad'} onClick={() => update(u, { status: u.status === 'inactive' ? 'active' : 'inactive' })}>{u.status === 'inactive' ? 'Enable' : 'Disable'}</Button>
                    </>}
                  </Td>
                </tr>
              ))}
            </Table>
          )}
      </Card>

      <Dialog open={adding} onOpenChange={setAdding} title="Add user" description="They sign in with this email and password."
        footer={<><Button onClick={() => setAdding(false)}>Cancel</Button><Button variant="primary" loading={busy} onClick={create}>Create user</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name" required><Input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></Field>
          <Field label="Email" required><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="Username"><Input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="optional" /></Field>
          <Field label="Password" required hint="At least 8 characters"><Input type="text" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
          <Field label="Role" hint={ROLE_HELP[form.role]}><Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}><option value="viewer">Viewer</option><option value="manager">Manager</option><option value="admin">Admin</option></Select></Field>
          <Field label="Company access"><Select value={form.company_access} onChange={(e) => setForm({ ...form, company_access: e.target.value })}><option value="all">All companies</option>{Object.entries(COMPANY_NAMES).map(([k, v]) => <option key={k} value={k}>{v} only</option>)}</Select></Field>
        </div>
        <p className="mt-3 text-xs text-muted">If email confirmation is switched on in Supabase, the user must confirm their email before the first sign-in.</p>
      </Dialog>

      {editing && <EditUser user={editing} onClose={() => setEditing(null)} onSave={(p) => update(editing, p)} />}

      <Dialog open={!!created} onOpenChange={(v) => !v && setCreated(null)} title="User created" size="sm" footer={<Button variant="primary" onClick={() => setCreated(null)}>Done</Button>}>
        <p className="mb-3 text-sm text-ink-2">Share these sign-in details privately. The password isn't shown again.</p>
        <div className="rounded-xl bg-surface-2 p-3 font-mono text-sm">{created?.email}<br />{created?.password}</div>
        <Button className="mt-3" size="sm" onClick={() => { void navigator.clipboard.writeText(`Barakah IMS\n${location.origin}\nEmail: ${created?.email}\nPassword: ${created?.password}`); toast.success('Copied'); }}><Copy />Copy</Button>
      </Dialog>
    </div>
  );
}

function EditUser({ user, onClose, onSave }: { user: Profile; onClose(): void; onSave(p: Partial<Profile>): void }) {
  const [role, setRole] = useState<Role>(user.role);
  const [access, setAccess] = useState<string>(user.company_access || 'all');
  const [name, setName] = useState(user.full_name || '');
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title={`Edit ${user.email}`} size="sm"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => onSave({ role, company_access: access as Profile['company_access'], full_name: name })}>Save</Button></>}>
      <div className="grid gap-3">
        <Field label="Full name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Role" hint={ROLE_HELP[role]}><Select value={role} onChange={(e) => setRole(e.target.value as Role)}><option value="viewer">Viewer</option><option value="manager">Manager</option><option value="admin">Admin</option></Select></Field>
        <Field label="Company access"><Select value={access} onChange={(e) => setAccess(e.target.value)}><option value="all">All companies</option>{Object.entries(COMPANY_NAMES).map(([k, v]) => <option key={k} value={k}>{v} only</option>)}</Select></Field>
      </div>
    </Dialog>
  );
}

/** Email/password change requests waiting for an admin (migration 010 + the team-actions function). */
function PendingRequests({ users, me }: { users: Profile[]; me?: string }) {
  const { data: reqs = [], refetch } = usePendingRequests(true);
  const invalidate = useInvalidate();
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<AccountRequest | null>(null);
  const [note, setNote] = useState('');
  if (!reqs.length) return null;
  const byId = new Map(users.map((u) => [u.id, u]));
  const otherAdmins = users.some((u) => u.role === 'admin' && u.status !== 'inactive' && u.id !== me);
  const decide = async (r: AccountRequest, approve: boolean, why?: string) => {
    setBusy(r.id + approve);
    try {
      await decideRequest(r.id, approve, why);
      const who = byId.get(r.user_id);
      logActivity('user_update', `${approve ? 'Approved' : 'Rejected'} ${r.kind} change for ${who?.email || 'a user'}${r.kind === 'email' && approve ? ` → ${r.new_email}` : ''}`);
      toast.success(approve ? (r.kind === 'email' ? 'Email changed' : 'Approved — they can set a new password for the next 24 hours') : 'Request rejected');
      setRejecting(null); setNote('');
      await Promise.all([refetch(), invalidate(qk.profiles)]);
    } catch (e) { toast.error('Could not finish that', { description: errMsg(e) }); } finally { setBusy(null); }
  };
  return (
    <Card className="mb-4 overflow-hidden border-gold/40">
      <CardHeader title={`Waiting for approval (${reqs.length})`} subtitle="People asking to change how they sign in" />
      <div className="divide-y divide-line">
        {reqs.map((r) => {
          const u = byId.get(r.user_id);
          const mine = r.user_id === me && otherAdmins;
          return (
            <div key={r.id} className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center">
              <UserAvatar name={u?.full_name || u?.username} url={u?.avatar_url} className="size-10 bg-surface-2 text-xs text-ink-2 ring-1 ring-line" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-ink">{u?.full_name || u?.username || 'Unknown user'} <span className="font-normal text-muted">· {relTime(r.created_at)}</span></p>
                <p className="flex items-center gap-1.5 text-[13px] text-ink-2">
                  {r.kind === 'email' ? <><Mail className="size-3.5 shrink-0" />Email: <span className="text-muted line-through">{u?.email}</span> → <span className="font-semibold">{r.new_email}</span></> : <><KeyRound className="size-3.5 shrink-0" />Wants to change their password</>}
                </p>
                {r.reason && <p className="text-xs text-muted">“{r.reason}”</p>}
              </div>
              {mine ? <span className="text-xs text-muted">Another admin needs to approve this</span> : (
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" variant="ghost" className="text-bad" disabled={!!busy} onClick={() => { setRejecting(r); setNote(''); }}><X />Reject</Button>
                  <Button size="sm" variant="success" loading={busy === r.id + true} disabled={!!busy} onClick={() => void decide(r, true)}><Check />Approve</Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <Dialog open={!!rejecting} onOpenChange={(v) => !v && setRejecting(null)} title="Reject this request?" size="sm"
        footer={<><Button onClick={() => setRejecting(null)}>Back</Button><Button variant="danger" loading={!!rejecting && busy === rejecting.id + false} onClick={() => rejecting && void decide(rejecting, false, note.trim() || undefined)}>Reject</Button></>}>
        <Field label="Note to them" hint="Optional — they’ll see this."><Textarea rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Please use your company email" /></Field>
      </Dialog>
    </Card>
  );
}
