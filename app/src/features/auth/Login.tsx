import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff, Languages, Moon, Sun, ShieldCheck, Boxes, FileText } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { setLanguage } from '@/i18n';
import { Button, Field, Input } from '@/components/ui';

export function Login() {
  const { t, i18n } = useTranslation();
  const { signIn, error } = useAuth();
  const { dark, toggle } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) { setErr('Enter your email and password.'); return; }
    setBusy(true); setErr(null);
    try { await signIn(email, password); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-navy p-12 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute -end-40 -top-40 size-[520px] rounded-full bg-gold/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-48 -start-24 size-[420px] rounded-full bg-blue-500/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <img src="/icon.svg" alt="" className="size-11 rounded-xl" />
          <div><p className="text-lg font-extrabold">Barakah Group</p><p className="text-xs text-white/50">Inventory Management System</p></div>
        </div>
        <div className="relative mt-auto max-w-lg">
          <h2 className="text-4xl leading-tight font-extrabold tracking-tight">Every valve, fitting and flange — <span className="text-gold-2">accounted for.</span></h2>
          <p className="mt-4 text-[15px] leading-relaxed text-white/60">{t('login.tagline')}</p>
          <div className="mt-10 grid grid-cols-3 gap-3">
            {[{ i: Boxes, l: 'Live stock across 3 companies' }, { i: FileText, l: 'Quotations, POs & delivery notes' }, { i: ShieldCheck, l: 'Role-based access' }].map(({ i: I, l }) => (
              <div key={l} className="rounded-2xl border border-white/10 bg-white/5 p-4"><I className="mb-3 size-5 text-gold-2" /><p className="text-[13px] leading-snug text-white/80">{l}</p></div>
            ))}
          </div>
        </div>
      </aside>

      <main className="flex flex-col p-6 sm:p-10">
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={() => setLanguage(i18n.language === 'ar' ? 'en' : 'ar')}><Languages />{t('common.language')}</Button>
          <Button variant="ghost" size="icon-sm" onClick={toggle} aria-label="Theme">{dark ? <Sun /> : <Moon />}</Button>
        </div>
        <form onSubmit={submit} className="m-auto w-full max-w-sm animate-fade-up">
          <img src="/icon.svg" alt="" className="mb-6 size-12 rounded-2xl shadow-card lg:hidden" />
          <h1 className="text-3xl font-extrabold tracking-tight text-ink">{t('login.title')}</h1>
          <p className="mt-1.5 text-sm text-muted">{t('login.subtitle')}</p>
          <div className="mt-8 grid gap-4">
            <Field label={t('login.email')}><Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@barakahgroup.com" className="h-11" autoFocus /></Field>
            <Field label={t('login.password')}>
              <div className="relative">
                <Input type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 pe-11" />
                <button type="button" onClick={() => setShow((s) => !s)} className="absolute end-1.5 top-1/2 -translate-y-1/2 rounded-lg p-2 text-muted hover:text-ink" aria-label="Show password">{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
              </div>
            </Field>
            {(err || error) && <p role="alert" className="rounded-xl border border-bad/20 bg-bad-soft px-3 py-2.5 text-sm text-bad">{err || error}</p>}
            <Button type="submit" variant="primary" size="lg" loading={busy} className="mt-2 w-full">{t('login.submit')}</Button>
          </div>
          <p className="mt-8 text-center text-xs text-muted">Forgot your password? Ask an administrator to reset it.</p>
        </form>
      </main>
    </div>
  );
}
