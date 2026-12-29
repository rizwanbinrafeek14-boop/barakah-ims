import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { BellRing, Building2, X, UserCheck, CheckCircle2, Circle, Copy, Database, DownloadCloud, Grid3x3, ImageUp, SlidersHorizontal, ExternalLink, ShieldCheck } from 'lucide-react';
import { Badge, Button, Card, CardHeader, Field, Input, PageHeader, Segmented } from '@/components/ui';
import { fetchAll, useInvalidate, useSettings, saveSetting, qk } from '@/data/queries';
import { uploadPublic } from '@/data/mutations';
import { isSchemaError, sb, SUPABASE_URL } from '@/lib/supabase';
import { logActivity } from '@/lib/auth';
import { COMPANIES, type CompanyCode } from '@/domain/types';
import { COMPANY_INFO, COMPANY_NAMES, type CompanySettings } from '@/domain/companies';
import { CATEGORIES, MATERIALS, catalogueMaterials, isCatEnabled, type Brand, type CatMatrix } from '@/domain/catalogue';
import { cn, errMsg, todayISO } from '@/lib/utils';
import { useTranslation } from 'react-i18next';
import { NAV } from '@/lib/nav';
import { ALWAYS_ON, canUse, NO_FEATURES_OFF, type FeatureOff } from '@/domain/access';
import { enablePush, generatePushKeys, pushPublicKey } from '@/lib/push';
import sql001 from '../../../supabase/migrations/001_po_customers.sql?raw';
import sql002 from '../../../supabase/migrations/002_suppliers.sql?raw';
import sql003 from '../../../supabase/migrations/003_movements_backfill.sql?raw';
import sql004 from '../../../supabase/migrations/004_doc_numbers.sql?raw';
import sql005 from '../../../supabase/migrations/005_security.sql?raw';
import sql006 from '../../../supabase/migrations/006_invoices_realtime.sql?raw';
import sql007 from '../../../supabase/migrations/007_enquiries_rfq.sql?raw';
import sql008 from '../../../supabase/migrations/008_chat.sql?raw';
import sql009 from '../../../supabase/migrations/009_calls.sql?raw';
import sql010 from '../../../supabase/migrations/010_profile_notifications.sql?raw';
import sql011 from '../../../supabase/migrations/011_quotation_terms.sql?raw';
import sql012 from '../../../supabase/migrations/012_product_details.sql?raw';
import sql013 from '../../../supabase/migrations/013_atomic_stock.sql?raw';
import sql014 from '../../../supabase/migrations/014_invoice_payments.sql?raw';
import sql015 from '../../../supabase/migrations/015_product_sheet.sql?raw';
import sql016 from '../../../supabase/migrations/016_heat_numbers.sql?raw';
import sql017 from '../../../supabase/migrations/017_product_cards.sql?raw';
import sql018 from '../../../supabase/migrations/018_stock_take_reset.sql?raw';
import sql019 from '../../../supabase/migrations/019_push_keys_fix.sql?raw';
import sql020 from '../../../supabase/migrations/020_activity_log_invoices.sql?raw';
import sql021 from '../../../supabase/migrations/021_company_access.sql?raw';
import sql022 from '../../../supabase/migrations/022_signup_invoice_rules.sql?raw';
import sql023 from '../../../supabase/migrations/023_code_audit_rules.sql?raw';
import makeAdminSql from '../../../supabase/snippets/make_admin.sql?raw';

type Tab = 'general' | 'companies' | 'catalogue' | 'access' | 'database' | 'backup';

export default function Settings() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'general';
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true });
  return (
    <div>
      <PageHeader title="Settings" subtitle="Company details, stock rules, catalogue and database" />
      <div className="mb-5 overflow-x-auto"><Segmented value={tab} onChange={setTab} options={[
        { value: 'general', label: <span className="flex items-center gap-1.5"><SlidersHorizontal className="size-4" />General</span> },
        { value: 'companies', label: <span className="flex items-center gap-1.5"><Building2 className="size-4" />Companies</span> },
        { value: 'catalogue', label: <span className="flex items-center gap-1.5"><Grid3x3 className="size-4" />Catalogue</span> },
        { value: 'access', label: <span className="flex items-center gap-1.5"><UserCheck className="size-4" />Employee access</span> },
        { value: 'database', label: <span className="flex items-center gap-1.5"><Database className="size-4" />Database setup</span> },
        { value: 'backup', label: <span className="flex items-center gap-1.5"><DownloadCloud className="size-4" />Backup</span> },
      ]} /></div>
      {tab === 'general' && <General />}
      {tab === 'companies' && <Companies />}
      {tab === 'catalogue' && <div className="grid gap-5"><Materials /><Brands /><Matrix /></div>}
      {tab === 'access' && <Access />}
      {tab === 'database' && <DatabaseSetup />}
      {tab === 'backup' && <Backup />}
    </div>
  );
}

function General() {
  const { data: s } = useSettings();
  const invalidate = useInvalidate();
  const [th, setTh] = useState('10'); const [vat, setVat] = useState('15'); const [busy, setBusy] = useState(false); const [lh, setLh] = useState(false);
  useEffect(() => { if (s) { setTh(String(s.lowStockThreshold)); setVat(String(s.vatRate)); } }, [s]);
  const save = async () => {
    const t = Number(th), v = Number(vat);
    if (!th.trim() || !Number.isInteger(t) || t < 0) { toast.error('The low-stock threshold must be a whole number, 0 or more'); return; }
    if (!vat.trim() || !(v >= 0 && v <= 100)) { toast.error('The VAT rate must be between 0 and 100'); return; }
    setBusy(true);
    try { await saveSetting('lowStockThreshold', String(t)); await saveSetting('vatRate', String(v)); logActivity('settings', `Threshold ${th}, VAT ${vat}%`); await invalidate(qk.settings); toast.success('Settings saved'); }
    catch (e) { toast.error('Save failed', { description: errMsg(e) }); } finally { setBusy(false); }
  };
  const uploadLetterhead = async (f: File) => {
    setLh(true);
    try { const url = await uploadPublic('letterheads', `letterhead_${Date.now()}.${f.name.split('.').pop()}`, f); await saveSetting('letterheadUrl', url); await invalidate(qk.settings); toast.success('Letterhead uploaded — choose “Use uploaded letterhead” when printing'); }
    catch (e) { toast.error('Upload failed', { description: errMsg(e) }); } finally { setLh(false); }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title="Stock & tax" />
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field label="Low-stock threshold" hint="A product is LOW when every company has fewer than this"><Input type="number" min="0" value={th} onChange={(e) => setTh(e.target.value)} /></Field>
          <Field label="VAT rate (%)"><Input type="number" min="0" step="0.5" value={vat} onChange={(e) => setVat(e.target.value)} /></Field>
          <Button variant="primary" loading={busy} onClick={save} className="sm:col-span-2 sm:justify-self-start">Save</Button>
        </div>
      </Card>
      <PushSetup />
      <Card>
        <CardHeader title="Letterhead image" subtitle="Optional — used instead of the generated header when printing" />
        <div className="flex items-center gap-4 p-5">
          {s?.letterheadUrl ? <img src={s.letterheadUrl} alt="" className="h-16 max-w-[220px] rounded-lg border border-line object-contain" /> : <span className="grid h-16 w-40 place-items-center rounded-lg border border-dashed border-line-strong text-xs text-muted">No letterhead</span>}
          <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-line-strong px-4 text-sm font-semibold text-ink-2 hover:bg-surface-2">
            <ImageUp className="size-4" />{lh ? 'Uploading…' : 'Upload'}<input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && uploadLetterhead(e.target.files[0])} />
          </label>
        </div>
      </Card>
    </div>
  );
}

/** Turn on phone/desktop notifications for the whole team: make the signing keys once. */
function PushSetup() {
  const [key, setKey] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void pushPublicKey().then(setKey); }, []);
  const make = async () => {
    if (key && !confirm('Make new keys? Everyone (you too) will need to turn notifications on again in My profile.')) return;
    setBusy(true);
    try {
      const k = await generatePushKeys();
      const { error } = await sb.rpc('push_set_keys', { p_public: k.publicKey, p_private: k.privateKey });
      if (error) throw new Error(/push_set_keys|schema cache|does not exist/i.test(error.message) ? 'Run database update 010 first (Database setup tab).' : /requires a WHERE/i.test(error.message) ? 'Run database update 019 (Database setup tab), then try again.' : error.message);
      setKey(k.publicKey); logActivity('settings', key ? 'Replaced the notification keys' : 'Turned on notifications');
      toast.success('Notifications are on for the team', { description: 'Each person turns them on for their phone in My profile.' });
      try { await enablePush(); } catch { /* the admin can do this from My profile */ }
    } catch (e) { toast.error('Could not turn on notifications', { description: errMsg(e) }); } finally { setBusy(false); }
  };
  return (
    <Card>
      <CardHeader title="Notifications" icon={BellRing} subtitle="Rings phones for team calls, even when the app is closed" />
      <div className="grid gap-3 p-5">
        <div className="flex items-center gap-2 text-sm">
          {key === undefined ? <span className="text-muted">Checking…</span> : key ? <><Badge tone="ok" dot>On</Badge><span className="text-ink-2">Each person turns them on for their own phone in My profile.</span></>
            : <><Badge tone="neutral" dot>Off</Badge><span className="text-ink-2">Needs database update 010 and the team-actions function (see DEPLOY.md).</span></>}
        </div>
        <p className="text-xs text-muted">iPhone and iPad: the app must be added to the Home Screen first (Share → Add to Home Screen, iOS 16.4 or newer). Notifications play the phone’s normal alert sound.</p>
        <Button variant={key ? 'outline' : 'primary'} size="sm" loading={busy} disabled={key === undefined} onClick={make} className="justify-self-start">{key ? 'Make new keys' : 'Turn on notifications'}</Button>
      </div>
    </Card>
  );
}

const NO_DETAILS: CompanySettings = {}; // one object, so the form isn't reset on every render
function Companies() {
  const { data: s } = useSettings();
  return <div className="grid gap-4 xl:grid-cols-3">{COMPANIES.map((co) => <CompanyCard key={co} co={co} saved={s?.company[co] || NO_DETAILS} />)}</div>;
}
function CompanyCard({ co, saved }: { co: CompanyCode; saved: CompanySettings }) {
  const invalidate = useInvalidate();
  const base = COMPANY_INFO[co];
  const [f, setF] = useState<CompanySettings>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { setF(saved); }, [saved]);
  const save = async (next = f) => {
    setBusy(true);
    try { await saveSetting(`company_${co}`, JSON.stringify(next)); logActivity('settings', `Updated ${COMPANY_NAMES[co]} details`, { company: co }); await invalidate(qk.settings); toast.success(`${COMPANY_NAMES[co]} saved`); }
    catch (e) { toast.error('Save failed', { description: errMsg(e) }); } finally { setBusy(false); }
  };
  const logo = async (file: File) => {
    try { const url = await uploadPublic('product-images', `logos/company_${co}_${Date.now()}.${file.name.split('.').pop()}`, file); const next = { ...f, logoUrl: url }; setF(next); await save(next); }
    catch (e) { toast.error('Logo upload failed', { description: errMsg(e) }); }
  };
  const fld = (k: keyof CompanySettings, label: string, ph: string) => <Field label={label}><Input value={f[k] || ''} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  return (
    <Card>
      <CardHeader title={COMPANY_NAMES[co]} subtitle="Printed on quotations, delivery notes and POs"
        action={<label className="grid size-12 cursor-pointer place-items-center overflow-hidden rounded-xl border border-dashed border-line-strong bg-surface-2 hover:border-gold" title="Upload logo">
          {f.logoUrl ? <img src={f.logoUrl} alt="" className="size-full object-contain p-1" /> : <ImageUp className="size-5 text-muted" />}
          <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && logo(e.target.files[0])} />
        </label>} />
      <div className="grid gap-3 p-5">
        {fld('name', 'Name on documents', base.nameEn)}
        <div className="grid grid-cols-2 gap-3">{fld('cr', 'CR number', base.cr)}{fld('vat', 'VAT number', base.vat)}</div>
        {fld('phone', 'Phone', base.phone)}
        {fld('email', 'Email', base.email)}
        {fld('addr', 'Address', base.address)}
        <p className="text-xs text-muted">Empty fields use the built-in letterhead details shown as placeholders.</p>
        <Button variant="primary" loading={busy} onClick={() => save()} className="justify-self-start">Save</Button>
      </div>
    </Card>
  );
}

/** Materials offered in the product forms: the built-in ones plus those added here. */
function Materials() {
  const { data: s } = useSettings();
  const invalidate = useInvalidate();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const all = s?.materials ?? MATERIALS;
  const extra = all.filter((m) => !MATERIALS.includes(m));
  const store = async (list: string[], msg: string) => {
    setBusy(true);
    try { await saveSetting('materials', JSON.stringify(list)); logActivity('settings', msg); await invalidate(qk.settings); toast.success(msg); setName(''); }
    catch (e) { toast.error('Save failed', { description: errMsg(e) }); } finally { setBusy(false); }
  };
  const add = () => {
    const m = name.trim();
    if (!m) return;
    if (all.some((x) => x.toLowerCase() === m.toLowerCase())) { toast.error(`${m} is already in the list`); return; }
    void store([...extra, m], `Material added: ${m}`);
  };
  return (
    <Card>
      <CardHeader title="Materials" subtitle="Offered in Add products and the product form. Removing one here leaves products that use it unchanged." />
      <div className="grid gap-4 p-5">
        <div className="flex flex-wrap gap-1.5">
          {MATERIALS.map((m) => <Badge key={m}>{m}</Badge>)}
          {extra.map((m) => (
            <span key={m} className="inline-flex items-center gap-1 rounded-full border border-gold/30 bg-gold-soft py-0.5 ps-2.5 pe-1 text-xs font-medium text-gold-ink">
              {m}<button type="button" aria-label={`Remove ${m}`} disabled={busy} onClick={() => void store(extra.filter((x) => x !== m), `Material removed: ${m}`)} className="grid size-4 place-items-center rounded-full hover:bg-gold/20"><X className="size-3" /></button>
            </span>
          ))}
        </div>
        <form className="flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <Input aria-label="New material" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Duplex 2205" />
          <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>Add material</Button>
        </form>
      </div>
    </Card>
  );
}

/** Brands offered in Add products, with a logo, and the materials each is sold in (a brand × material matrix). Admin only: the database refuses others. */
function Brands() {
  const { data: s } = useSettings();
  const invalidate = useInvalidate();
  const [name, setName] = useState('');
  const [logo, setLogo] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const brands = s?.brands ?? [];
  const mats = s?.materials ?? MATERIALS;
  const store = async (list: Brand[], msg: string) => {
    setBusy(true);
    try { await saveSetting('brands', JSON.stringify(list)); logActivity('settings', msg); await invalidate(qk.settings); toast.success(msg); return true; }
    catch (e) { toast.error('Save failed', { description: errMsg(e) }); return false; } finally { setBusy(false); }
  };
  const add = async () => {
    const n = name.trim();
    if (!n) return;
    if (brands.some((b) => b.name.toLowerCase() === n.toLowerCase())) { toast.error(`${n} is already in the list`); return; }
    setBusy(true);
    let url: string | null = null;
    try { if (logo) url = await uploadPublic('letterheads', `brands/${Date.now()}.${logo.name.split('.').pop()}`, logo); }
    catch (e) { toast.error('Logo upload failed', { description: errMsg(e) }); setBusy(false); return; }
    if (await store([...brands, { name: n, logo: url, materials: [] }], `Brand added: ${n}`)) { setName(''); setLogo(null); }
  };
  const tick = (b: Brand, m: string) => void store(brands.map((x) => x === b ? { ...x, materials: x.materials.includes(m) ? x.materials.filter((y) => y !== m) : [...x.materials, m] } : x), `Brand ${b.name}: materials updated`);
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Brands" subtitle="Offered when adding products. Tick the materials each brand is sold in; a brand with none ticked shows for every material." />
      <div className="grid gap-4 p-5">
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <Input aria-label="New brand" value={name} onChange={(e) => setName(e.target.value.toUpperCase())} placeholder="e.g. BIS" className="max-w-56" />
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-sm text-ink-2 hover:bg-surface-2">
            <ImageUp className="size-4" />{logo ? logo.name : 'Logo (optional)'}
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => setLogo(e.target.files?.[0] ?? null)} />
          </label>
          <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>Add brand</Button>
        </form>
        {brands.length > 0 && (
          <div className="overflow-auto">
            <table className="text-[12.5px]">
              <thead><tr><th className="px-3 py-2 text-start font-semibold">Brand</th>{mats.map((m) => <th key={m} className="px-2 py-2 text-center font-semibold whitespace-nowrap text-muted">{m}</th>)}<th /></tr></thead>
              <tbody className="divide-y divide-line">
                {brands.map((b) => (
                  <tr key={b.name}>
                    <td className="px-3 py-1.5"><span className="flex items-center gap-2 font-semibold whitespace-nowrap">{b.logo ? <img src={b.logo} alt="" className="size-7 rounded-md border border-line bg-white object-contain" /> : <span className="grid size-7 place-items-center rounded-md border border-dashed border-line-strong text-[10px] text-muted">{b.name.slice(0, 2)}</span>}{b.name}</span></td>
                    {mats.map((m) => <td key={m} className="px-2 py-1.5 text-center"><input type="checkbox" checked={b.materials.includes(m)} disabled={busy} onChange={() => tick(b, m)} className="size-4 cursor-pointer accent-[var(--gold)]" aria-label={`${b.name} ${m}`} /></td>)}
                    <td className="px-2"><Button size="icon-sm" variant="ghost" aria-label={`Remove ${b.name}`} disabled={busy} onClick={() => void store(brands.filter((x) => x !== b), `Brand removed: ${b.name}`)}><X /></Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Card>
  );
}

function Matrix() {
  const { data: s } = useSettings();
  const invalidate = useInvalidate();
  const [m, setM] = useState<CatMatrix>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (s) setM(JSON.parse(JSON.stringify(s.catMatrix || {}))); }, [s]);
  const mats = catalogueMaterials(s?.materials ?? MATERIALS);
  const toggle = (mat: string, cat: string) => setM((x) => ({ ...x, [mat]: { ...(x[mat] || {}), [cat]: !isCatEnabled(x, mat, cat) } }));
  const save = async () => {
    setBusy(true);
    try { await saveSetting('catalogue_matrix', JSON.stringify(m)); logActivity('settings', 'Updated catalogue matrix'); await invalidate(qk.settings); toast.success('Catalogue matrix saved'); }
    catch (e) { toast.error('Save failed', { description: errMsg(e) }); } finally { setBusy(false); }
  };
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Which categories appear under each material" subtitle="Unticked categories are hidden in the catalogue and the product form" action={<Button variant="primary" loading={busy} onClick={save}>Save</Button>} />
      <div className="overflow-auto">
        <table className="text-[12.5px]">
          <thead className="sticky top-0 bg-surface-2">
            <tr><th className="sticky start-0 bg-surface-2 px-3 py-2 text-start font-semibold">Material</th>{CATEGORIES.map((c) => <th key={c} className="px-2 py-2 text-center font-semibold whitespace-nowrap text-muted">{c}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-line">
            {mats.map(([mat, { label }]) => (
              <tr key={mat}>
                <td className="sticky start-0 bg-surface px-3 py-2 font-semibold whitespace-nowrap">{label}</td>
                {CATEGORIES.map((c) => <td key={c} className="px-2 py-1.5 text-center"><input type="checkbox" checked={isCatEnabled(m, mat, c)} onChange={() => toggle(mat, c)} className="size-4 cursor-pointer accent-[var(--gold)]" aria-label={`${mat} ${c}`} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Which pages managers and viewers may open. Admins always see everything; a role never gets more than it already had. */
function Access() {
  const { t } = useTranslation();
  const { data: s } = useSettings();
  const invalidate = useInvalidate();
  const [off, setOff] = useState<FeatureOff>(NO_FEATURES_OFF);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (s) setOff(s.featureOff); }, [s]);
  const roles = [['manager', 'Manager'], ['viewer', 'Viewer']] as const;
  const toggle = (role: keyof FeatureOff, key: string) => setOff((o) => ({ ...o, [role]: o[role].includes(key) ? o[role].filter((k) => k !== key) : [...o[role], key] }));
  const save = async () => {
    setBusy(true);
    try {
      await saveSetting('feature_access', JSON.stringify(off));
      logActivity('settings', `Employee access: managers without ${off.manager.join(', ') || 'none'}; viewers without ${off.viewer.join(', ') || 'none'}`);
      await invalidate(qk.settings); toast.success('Employee access saved');
    } catch (e) { toast.error('Save failed', { description: errMsg(e) }); } finally { setBusy(false); }
  };
  // admin-only pages and the dashboard aren't choices
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.role !== 'admin' && !ALWAYS_ON.has(i.key)) })).filter((g) => g.items.length);
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Which features employees can use" subtitle="Untick to hide a page from that role, in the menu and by link. Admins always see everything." action={<Button variant="primary" loading={busy} onClick={save}>Save</Button>} />
      <div className="overflow-auto">
        <table className="w-full text-[13px]">
          <thead className="bg-surface-2"><tr><th className="px-4 py-2 text-start font-semibold">Feature</th>{roles.map(([r, label]) => <th key={r} className="w-28 px-3 py-2 text-center font-semibold">{label}</th>)}</tr></thead>
          {groups.map((g) => (
            <tbody key={g.key} className="divide-y divide-line">
              <tr><td colSpan={3} className="bg-surface-2/50 px-4 py-1.5 text-xs font-medium text-muted">{t(`nav.${g.key}`)}</td></tr>
              {g.items.map((i) => (
                <tr key={i.key}>
                  <td className="px-4 py-2"><span className="flex items-center gap-2"><i.icon className="size-4 text-muted" />{t(`nav.${i.key}`)}</span></td>
                  {roles.map(([r, label]) => {
                    const allowed = canUse(i.key, i.role, r, NO_FEATURES_OFF);
                    return (
                      <td key={r} className="px-3 py-2 text-center">
                        {allowed
                          ? <input type="checkbox" checked={!off[r].includes(i.key)} onChange={() => toggle(r, i.key)} className="size-4 cursor-pointer accent-[var(--gold)]" aria-label={`${label}: ${t(`nav.${i.key}`)}`} />
                          : <span title={`Needs the ${i.role} role`} className="text-xs text-muted">—</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </Card>
  );
}

const MIGRATIONS = [
  { id: '001', title: 'Purchase orders & customers', why: 'Fixes “Could not find the expected_date column”. Adds any missing columns to your existing tables.', sql: sql001,
    check: async () => !(await sb.from('purchase_orders').select('id,expected_date,po_no').limit(1)).error && !(await sb.from('customers').select('id,vat_number').limit(1)).error },
  { id: '002', title: 'Suppliers (admin only)', why: 'Supplier list, what each supplier sells and their latest prices. Creates suppliers from names already on your POs.', sql: sql002,
    check: async () => !(await sb.from('suppliers').select('id').limit(1)).error },
  { id: '003', title: 'Unify stock movement quantities', why: 'Old desktop and mobile apps saved quantities in different columns. This fills the empty one so every report counts every movement.', sql: sql003,
    check: async () => { const r = await sb.from('stock_movements').select('id', { count: 'exact', head: true }).is('qty', null).not('qty_change', 'is', null); return !r.error && (r.count ?? 0) === 0; } },
  { id: '004', title: 'Running document numbers', why: 'Quotations and POs get numbers like QT-BV-2026-0001 that can never clash.', sql: sql004,
    check: async () => { const r = await sb.rpc('next_doc_no', { p_prefix: 'invalid' }); return !!r.error && /Invalid prefix/i.test(r.error.message); } },
  { id: '006', title: 'Tax invoices & live sync', why: 'Adds the invoices table (ZATCA QR invoices) and turns on instant updates across every open screen.', sql: sql006,
    check: async () => !(await sb.from('invoices').select('id').limit(1)).error },
  { id: '007', title: 'Enquiries & supplier RFQs', why: 'Adds customer enquiries, supplier RFQs with price comparison, and ENQ-/RFQ- running numbers. Managers and admins only.', sql: sql007,
    check: async () => !(await sb.from('enquiries').select('id').limit(1)).error },
  { id: '008', title: 'Team chat', why: 'Adds the employee chat: channels, groups, direct messages, file sharing (25 MB), record threads and read ticks.', sql: sql008,
    check: async () => !(await sb.from('chat_rooms').select('id').limit(1)).error },
  { id: '009', title: 'Call history', why: 'Keeps a history of team voice calls (missed, incoming, outgoing) and shows a missed-call badge. Needs 008 first.', sql: sql009,
    check: async () => !(await sb.from('call_logs').select('id').limit(1)).error },
  { id: '010', title: 'Profiles & notifications', why: 'Profile pictures, display names, email/password change requests that an admin approves, and phone notifications for calls. Needs 002 and 009 first, then deploy the team-actions function (DEPLOY.md).', sql: sql010,
    check: async () => !(await sb.from('account_requests').select('id').limit(1)).error },
  { id: '011', title: 'Quotation terms', why: 'Gives quotations their own Validity, Delivery time and Payment terms fields, printed in the quotation’s details box.', sql: sql011,
    check: async () => !(await sb.from('quotations').select('validity, delivery_time, payment_terms').limit(1)).error },
  { id: '012', title: 'Product editor', why: 'Model number, pressure rating, connections, standard, coating, origin, custom specifications, archiving, and several images per product (main image, drawings, application photos) linked to the Photo Library.', sql: sql012,
    check: async () => !(await sb.from('product_images').select('id').limit(1)).error && !(await sb.from('products').select('id, specs, archived_at').limit(1)).error },
  { id: '013', title: 'Safe stock changes', why: 'When two people change the same item’s stock at once, both changes count. Until it is run, one of them can be lost.', sql: sql013,
    // a made-up product: the function answers "not found" when it exists, PGRST202 when it doesn't; nothing changes
    check: async () => (await sb.rpc('adjust_stock', { p_product: '00000000-0000-0000-0000-000000000000', p_company: 'bv', p_delta: 0 })).error?.code !== 'PGRST202' },
  { id: '014', title: 'Customer payments', why: 'Record payments against tax invoices (part payments too), due dates, overdue amounts per customer and printable statements. An invoice is marked paid once its payments reach the total.', sql: sql014,
    check: async () => !(await sb.from('invoice_payments').select('id').limit(1)).error && !(await sb.from('invoices').select('id, due_date').limit(1)).error },
  { id: '015', title: 'Shareable product page', why: 'Share → a link customers open without signing in: specs, photos, drawings, datasheets and certificates. Never stock numbers, suppliers, purchase prices or mill certificates; the price only when “show price” is on. Run 012 first.', sql: sql015,
    check: async () => (await sb.rpc('product_sheet', { p_id: '00000000-0000-0000-0000-000000000000' })).error?.code !== 'PGRST202' },
  { id: '016', title: 'Heat numbers & MTC', why: 'Record the heat (batch) number and attach the mill test certificate when goods are received (PO receipt or Stock in), and print the heat number on delivery notes and quotations.', sql: sql016,
    check: async () => !(await sb.from('stock_movements').select('id, heat_no, mtc_doc_id').limit(1)).error },
  { id: '017', title: 'Product cards', why: 'Put similar products (other brands or sizes of the same item) on one card in the shop and the products page, picked by searching in the product editor. Until it is run, cards are grouped automatically.', sql: sql017,
    check: async () => !(await sb.from('products').select('id, card_id').limit(1)).error },
  { id: '018', title: 'Stock take reset', why: 'Lets an admin set every product’s stock to 0 before a full count (Stock count page). Each old quantity is kept in the stock history. Nothing changes until an admin runs it.', sql: sql018,
    // check mode only counts; it never resets
    check: async () => (await sb.rpc('zero_all_stock', { p_check: true })).error?.code !== 'PGRST202' },
  { id: '019', title: 'Notifications fix', why: 'Fixes “Could not turn on notifications: DELETE requires a WHERE clause” in Settings → General. Run 010 first.', sql: sql019, check: null },
  { id: '020', title: 'Private activity log & safe invoices', why: 'Closes the activity log to anyone not signed in (today the website’s public key can read it). Issuing an invoice saves it and takes its stock in one step, so a line that sold out meanwhile can’t leave a half-deducted invoice. Run 006 and 013 first.', sql: sql020,
    // a made-up company is refused before anything is saved
    check: async () => (await sb.rpc('issue_invoice', { p_invoice: {}, p_deduct: 'x' })).error?.code !== 'PGRST202' },
  { id: '021', title: 'Company access in the database', why: 'A user limited to one company (Users → Company access) is held to it outside the app too: they can’t see the other companies’ quotations, invoices, orders, enquiries or stock history, or change their stock. Admins and “All companies” users are not affected. Run 005, 006, 007, 013 and 014 first.', sql: sql021,
    check: async () => (await sb.rpc('bims_can_company', { p_company: 'bv' })).error?.code !== 'PGRST202' },
  { id: '022', title: 'Sign-up lock & invoice fixes', why: 'Someone who signs themselves up starts Disabled and sees nothing until an admin enables them in Users. A quotation can have only one invoice that isn’t void. Voiding an invoice (admins only) puts its stock back. Enquiry chat threads follow the enquiry’s company. Run 005, 006, 008, 013, 020 and 021 first.', sql: sql022,
    // a made-up invoice id is refused (not an admin / not found) without changing anything
    check: async () => (await sb.rpc('void_invoice', { p_id: '00000000-0000-0000-0000-000000000000' })).error?.code !== 'PGRST202' },
  { id: '005', title: 'Role protection (recommended)', why: 'New sign-ups become viewers, nobody can promote themselves, and viewers can’t change data even outside the app.', sql: sql005, check: null },
  { id: '023', title: 'Code audit security fixes', why: 'Private chats can’t be entered by moving a membership. Only managers and admins take document numbers, only admins delete users, and an issued invoice’s amounts can’t be changed. A purchase order line is received once and never more than ordered. Nothing is reachable without signing in, except a shared product sheet. Run every other update first, 005 included.', sql: sql023,
    // a made-up line id is refused without changing anything
    check: async () => (await sb.rpc('receive_po_line', { p_line: '00000000-0000-0000-0000-000000000000', p_qty: 1 })).error?.code !== 'PGRST202' },
];

function DatabaseSetup() {
  const [status, setStatus] = useState<Record<string, boolean | null>>({});
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    const out: Record<string, boolean | null> = {};
    for (const m of MIGRATIONS) { try { out[m.id] = m.check ? await m.check() : null; } catch { out[m.id] = false; } }
    setStatus(out); setChecking(false);
  };
  useEffect(() => { void check(); }, []);
  const projectRef = SUPABASE_URL.match(/https:\/\/([^.]+)/)?.[1];
  return (
    <div className="grid gap-4">
      <Card className="p-5 text-sm leading-relaxed text-ink-2">
        <p className="font-semibold text-ink">How to run an update</p>
        <ol className="mt-2 list-decimal space-y-1 ps-5">
          <li>Take a backup first (Backup tab, or Supabase → Database → Backups).</li>
          <li>Click <b>Copy SQL</b> on an update below that isn’t done yet.</li>
          <li>Open the Supabase SQL editor, paste, and click <b>Run</b>. Run them in the order of the list below, from the top.</li>
          <li>Come back and press <b>Check again</b>.</li>
        </ol>
        <p className="mt-2 text-xs text-muted">Every script only adds tables, columns and rules. None of them deletes or rewrites your data, and each can safely be run twice.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {projectRef && <a href={`https://supabase.com/dashboard/project/${projectRef}/sql/new`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-navy px-4 text-[13px] font-semibold text-white"><ExternalLink className="size-4" />Open Supabase SQL editor</a>}
          <Button size="sm" loading={checking} onClick={check}>Check again</Button>
        </div>
      </Card>
      <MakeAdmin />
      {MIGRATIONS.map((m) => {
        const st = status[m.id];
        return (
          <Card key={m.id} className={cn('flex flex-col gap-3 p-5 sm:flex-row sm:items-center', st === true && 'opacity-80')}>
            {st === true ? <CheckCircle2 className="size-6 shrink-0 text-ok" /> : <Circle className="size-6 shrink-0 text-muted" />}
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 font-semibold text-ink"><span className="font-mono text-xs text-muted">{m.id}</span>{m.title}
                {st === true ? <Badge tone="ok">Done</Badge> : st === false ? <Badge tone="warn">Not run yet</Badge> : <Badge>Run once</Badge>}</p>
              <p className="mt-0.5 text-[13px] text-muted">{m.why}</p>
            </div>
            <Button onClick={() => { void navigator.clipboard.writeText(m.sql); toast.success(`SQL ${m.id} copied — paste it in the Supabase SQL editor`); }}><Copy />Copy SQL</Button>
          </Card>
        );
      })}
    </div>
  );
}

/** SQL that promotes an existing sign-in account to admin. Never contains a password. */
export function makeAdminSqlFor(email: string): string {
  const safe = email.trim().toLowerCase().replace(/'/g, "''");
  return makeAdminSql.replaceAll("'admin@barakahgroup.com'", `'${safe}'`);
}
const EMAIL_RE = /^[^\s@']+@[^\s@']+\.[^\s@']+$/;

function MakeAdmin() {
  const [email, setEmail] = useState('admin@barakahgroup.com');
  const ok = EMAIL_RE.test(email.trim());
  return (
    <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-end">
      <ShieldCheck className="size-6 shrink-0 text-gold sm:mb-2" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink">Make an account admin</p>
        <p className="mt-0.5 mb-2 text-[13px] text-muted">First create the account in Supabase → Authentication → Users → <b>Add user</b> (set the password there and tick “Auto confirm user”). Then copy this SQL and run it in the SQL editor.</p>
        <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Admin email" className="max-w-sm" />
      </div>
      <Button disabled={!ok} onClick={() => { void navigator.clipboard.writeText(makeAdminSqlFor(email)); toast.success(`SQL for ${email.trim()} copied — paste it in the Supabase SQL editor`); }}><Copy />Copy SQL</Button>
    </Card>
  );
}

/** Chats, calls and notification settings are left out: they aren't business records. */
const BACKUP_TABLES = ['invoices', 'invoice_payments', 'enquiries', 'rfqs', 'product_images', 'account_requests', 'products', 'stock_movements', 'quotations', 'quotation_lines', 'customers', 'purchase_orders', 'purchase_order_lines', 'suppliers', 'supplier_products', 'product_documents', 'photo_library', 'settings', 'profiles', 'activity_log'];

const BACKUP_KEY: Record<string, string> = { settings: 'key' };
/** An Excel cell holds at most 32,767 characters: a longer value (a long enquiry's lines) runs on in "name (2)", "name (3)"… */
export function backupRow(r: Record<string, unknown>): Record<string, unknown> {
  const MAX = 32_000;
  return Object.fromEntries(Object.entries(r).flatMap(([k, v]): [string, unknown][] => {
    const s = v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
    if (typeof s !== 'string' || s.length <= MAX) return [[k, s]];
    return Array.from({ length: Math.ceil(s.length / MAX) }, (_, i) => [i ? `${k} (${i + 1})` : k, s.slice(i * MAX, (i + 1) * MAX)]);
  }));
}

function Backup() {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const run = async () => {
    setBusy(true);
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();
      for (const t of BACKUP_TABLES) {
        setProgress(`Reading ${t}…`);
        let rows: Record<string, unknown>[];
        // a table that isn't set up yet gets a note; any other error stops the backup, so a part one never looks complete
        try { rows = await fetchAll<Record<string, unknown>>((a, b) => sb.from(t).select('*').order(BACKUP_KEY[t] || 'id').range(a, b), 1000, Infinity); }
        catch (e) { if (!isSchemaError(e)) throw e; rows = [{ note: `Not available: ${errMsg(e)}` }]; }
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.map(backupRow)), t.slice(0, 31));
      }
      XLSX.writeFile(wb, `Barakah_IMS_backup_${todayISO()}-${new Date().toTimeString().slice(0, 5).replace(':', '-')}.xlsx`);
      toast.success('Backup downloaded');
    } catch (e) { toast.error('Backup failed', { description: errMsg(e) }); } finally { setBusy(false); setProgress(''); }
  };
  return (
    <Card className="p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <span className="grid size-12 place-items-center rounded-2xl bg-gold-soft text-gold-ink"><DownloadCloud className="size-6" /></span>
        <div className="flex-1"><p className="font-semibold text-ink">Download a full backup</p><p className="text-sm text-muted">Every table as a sheet in one Excel file. Keep a copy before running database updates or big imports.</p></div>
        <Button variant="primary" loading={busy} onClick={run}>{busy ? progress || 'Preparing…' : 'Download backup'}</Button>
      </div>
    </Card>
  );
}
