import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import * as DM from '@radix-ui/react-dropdown-menu';
import { FileText, MessageSquare, PhoneMissed, UserRound, ScanLine, Bell, ChevronRight, Languages, LogOut, Menu, Moon, Plus, Search, Sun, LayoutDashboard, Package, ArrowLeftRight, TriangleAlert } from 'lucide-react';
import { NAV, type NavItem } from '@/lib/nav';
import { usePerms, useAuth, setActivityUser } from '@/lib/auth';
import { useCanSee } from '@/lib/access';
import { useUI } from '@/lib/ui-store';
import { useTheme } from '@/lib/theme';
import { setLanguage } from '@/i18n';
import { cn, safeLocal } from '@/lib/utils';
import { AppIcon, Logo } from '@/components/Logo';
import { useProducts, useProfiles, useSettings } from '@/data/queries';
import { isLowStock } from '@/domain/stock';
import { Button } from '@/components/ui';
import { CommandPalette } from './CommandPalette';
import { GlobalDialogs } from '@/features/products/GlobalDialogs';
import { useLive } from '@/lib/realtime';
import { useChat } from '@/data/chat';
import { useMissedCalls } from '@/data/calls';
import { toast } from 'sonner';
import { UserAvatar } from '@/components/UserAvatar';
import { ProfileDialog } from '@/features/profile/ProfileDialog';
import { useMyRequests, usePendingRequests, type AccountRequest } from '@/data/account';
import { clearCallNotifications, syncPush } from '@/lib/push';

function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <div className="relative flex h-full w-full items-center px-1">
      <AppIcon className={cn('absolute start-1 size-10 transition-[opacity,transform] duration-300', collapsed ? 'opacity-100' : 'scale-90 opacity-0')} />
      <div className="sb-fade leading-tight">
        <Logo variant="white" className="h-6 w-auto" />
        <p className="mt-1 text-xs text-white/50">Inventory system</p>
      </div>
    </div>
  );
}

type Tip = { label: string; x: number; y: number; rtl: boolean } | null;

function NavEntry({ item, collapsed, onNavigate, onHover }: { item: NavItem; collapsed: boolean; onNavigate?(): void; onHover(el: HTMLElement, label: string): void }) {
  const { t } = useTranslation();
  const { open } = useUI();
  const Icon = item.icon;
  const { unreadTotal } = useChat();
  const { data: missedCalls = 0 } = useMissedCalls();
  const { isAdmin } = usePerms();
  const { data: pending = [] } = usePendingRequests(isAdmin && item.key === 'users');
  const count = item.key === 'chat' ? unreadTotal : item.key === 'calls' ? missedCalls : item.key === 'users' ? pending.length : 0;
  const badge = count > 0 ? <span title={item.key === 'calls' ? `${count} missed call${count === 1 ? '' : 's'}` : item.key === 'users' ? `${count} waiting for approval` : undefined} className={cn('grid min-w-5 place-items-center rounded-full px-1.5 text-[10.5px] font-semibold text-white', item.key === 'calls' ? 'bg-bad' : 'bg-gold', collapsed ? 'absolute start-8 top-0.5 min-w-4 px-1 text-[9px] ring-2 ring-navy' : 'ms-auto')}>{count > 99 ? '99+' : count}</span> : null;
  const cls = (active: boolean) => cn(
    'sb-item group relative z-[1] flex h-10 w-full items-center gap-3 rounded-[14px] px-[17px] text-[13.5px] font-medium transition-[background-color,color,box-shadow] duration-200 outline-none focus-visible:ring-2 focus-visible:ring-gold-2/80',
    active ? 'bg-white/[.13] text-white shadow-[inset_0_1px_0_rgba(255,255,255,.28),0_1px_2px_rgba(0,0,0,.25)] ring-1 ring-white/15 [&_.sb-ico]:text-gold-2' : 'text-white/60 hover:text-white',
  );
  const label = t(`nav.${item.key}`);
  const hover = { onMouseEnter: (e: React.MouseEvent<HTMLElement>) => onHover(e.currentTarget, label), onFocus: (e: React.FocusEvent<HTMLElement>) => onHover(e.currentTarget, label) };
  const body = <><Icon className="sb-ico size-[18px] shrink-0" /><span className="sb-fade sb-lab truncate">{label}</span>{badge}</>;
  if (item.action === 'transfer') {
    return (
      <button type="button" aria-label={collapsed ? label : undefined} className={cls(false)} onClick={() => { open({ kind: 'transfer' }); onNavigate?.(); }} {...hover}>{body}</button>
    );
  }
  return (
    <NavLink to={item.to!} end={item.to === '/'} aria-label={collapsed ? label : undefined} onClick={onNavigate} className={({ isActive }) => cls(isActive)} {...hover}>{body}</NavLink>
  );
}

function SidebarNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?(): void }) {
  const { t } = useTranslation();
  const canSee = useCanSee();
  const navRef = useRef<HTMLElement>(null);
  const [pill, setPill] = useState<{ y: number; h: number } | null>(null);
  const [tip, setTip] = useState<Tip>(null);
  const onHover = (el: HTMLElement, label: string) => {
    const nav = navRef.current; if (!nav) return;
    const r = el.getBoundingClientRect(), n = nav.getBoundingClientRect();
    setPill({ y: r.top - n.top, h: r.height });
    const rtl = document.documentElement.dir === 'rtl';
    setTip(collapsed ? { label, rtl, x: rtl ? r.left - 14 : r.right + 14, y: r.top + r.height / 2 } : null);
  };
  const leave = () => { setPill(null); setTip(null); };
  useEffect(leave, [collapsed]);
  const { pathname } = useLocation();
  // keep the current page's entry in view when the menu is longer than the screen
  useEffect(() => { navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' }); }, [pathname]);
  useEffect(() => {
    const sc = navRef.current?.parentElement; if (!sc) return;
    const off = () => setTip(null);
    sc.addEventListener('scroll', off, { passive: true }); return () => sc.removeEventListener('scroll', off);
  }, []);
  return (
    <nav ref={navRef} className="relative flex flex-col gap-4" onMouseLeave={leave} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) leave(); }}>
      <div className="sb-pill" aria-hidden style={pill ? { opacity: 1, height: pill.h, transform: `translateY(${pill.y}px)` } : undefined} />
      {NAV.map((g) => {
        const items = g.items.filter(canSee);
        if (!items.length) return null;
        return (
          <div key={g.key} className="flex flex-col gap-0.5">
            <div className="relative mb-1 flex h-4 items-center px-3">
              <p className="sb-fade text-xs font-medium text-white/45">{t(`nav.${g.key}`)}</p>
              <span aria-hidden className={cn('absolute start-[19px] h-px w-3.5 bg-white/20 transition-opacity duration-300', collapsed ? 'opacity-100' : 'opacity-0')} />
            </div>
            {items.map((i) => <NavEntry key={i.key} item={i} collapsed={collapsed} onNavigate={onNavigate} onHover={onHover} />)}
          </div>
        );
      })}
      <div className="sb-tip" role="tooltip" aria-hidden style={tip ? { opacity: 1, transform: `translate(${tip.x}px, ${tip.y}px) translate(${tip.rtl ? '-100%' : '0'}, -50%)` } : { opacity: 0 }}>{tip?.label}</div>
    </nav>
  );
}

function SidebarUser() {
  const { profile } = useAuth();
  const { connected } = useLive();
  const { openProfile } = useProfileDialog();
  return (
    <button type="button" onClick={openProfile} title="My profile" className="flex w-full items-center gap-3 rounded-2xl px-1.5 py-1 text-start outline-none hover:bg-white/[.06] focus-visible:ring-2 focus-visible:ring-gold-2/80">
      <UserAvatar name={profile?.full_name || profile?.email} url={profile?.avatar_url} className="size-10 border-2 border-white/50 bg-navy text-[13px] text-gold-2">
        <span className={cn('absolute -end-0.5 -bottom-0.5 size-3 rounded-full border-2 border-white', connected ? 'bg-ok' : 'bg-white/40')} title={connected ? 'Live sync on' : 'Live sync offline'} />
      </UserAvatar>
      <span className="sb-fade min-w-0 leading-tight">
        <span className="block truncate text-[13.5px] font-semibold text-white">{profile?.full_name || profile?.username}</span>
        <span className="block truncate text-[11.5px] text-white/50 capitalize">{profile?.role}</span>
      </span>
    </button>
  );
}

function UserMenu() {
  const { profile, signOut } = useAuth();
  const { t, i18n } = useTranslation();
  const { dark, toggle } = useTheme();
  const { openProfile } = useProfileDialog();
  return (
    <DM.Root>
      <DM.Trigger asChild>
        <button className="flex items-center gap-2 rounded-xl p-1 pe-2 transition hover:bg-surface-2" aria-label="Account">
          <UserAvatar name={profile?.full_name || profile?.email} url={profile?.avatar_url} className="size-8 rounded-lg bg-gold text-[12px] text-navy" />
          <span className="hidden text-start leading-tight md:block">
            <span className="block max-w-[140px] truncate text-[13px] font-semibold text-ink">{profile?.full_name || profile?.username}</span>
            <span className="block text-[11px] text-muted capitalize">{profile?.role}</span>
          </span>
        </button>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={8} className="z-50 min-w-[220px] rounded-2xl border border-line/70 bg-surface/95 p-1.5 shadow-pop backdrop-blur-xl">
          <div className="px-2.5 py-2">
            <p className="truncate text-sm font-semibold text-ink">{profile?.full_name}</p>
            <p className="truncate text-xs text-muted">{profile?.email}</p>
          </div>
          <DM.Separator className="my-1 h-px bg-line" />
          {[
            { icon: UserRound, label: 'My profile', on: openProfile },
            { icon: dark ? Sun : Moon, label: dark ? 'Light mode' : 'Dark mode', on: toggle },
            { icon: Languages, label: t('common.language'), on: () => setLanguage(i18n.language === 'ar' ? 'en' : 'ar') },
            { icon: LogOut, label: t('common.signOut'), on: () => void signOut() },
          ].map(({ icon: I, label, on }) => (
            <DM.Item key={label} onSelect={on} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink-2 outline-none data-[highlighted]:bg-surface-2 data-[highlighted]:text-ink">
              <I className="size-4" />{label}
            </DM.Item>
          ))}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

function ChatButton() {
  const { unreadTotal, mentionTotal } = useChat();
  const nav = useNavigate();
  return (
    <Button variant="ghost" size="icon" aria-label={`Team chat${unreadTotal ? `, ${unreadTotal} unread` : ''}`} className="relative" onClick={() => nav('/chat')}>
      <MessageSquare />
      {unreadTotal > 0 && <span className={cn('absolute end-1.5 top-1.5 grid min-w-4 place-items-center rounded-full px-1 text-[9px] font-semibold text-white', mentionTotal ? 'bg-bad' : 'bg-gold')}>{unreadTotal > 99 ? '99+' : unreadTotal}</span>}
    </Button>
  );
}

/** Only shows when you have missed calls you haven't looked at (the sidebar badge isn't on phones). */
function MissedCallsButton() {
  const { data: missed = 0 } = useMissedCalls();
  const nav = useNavigate();
  if (!missed) return null;
  return (
    <Button variant="ghost" size="icon" aria-label={`${missed} missed call${missed === 1 ? '' : 's'}`} title="Missed calls" className="relative text-bad" onClick={() => nav('/calls')}>
      <PhoneMissed />
      <span className="absolute end-1.5 top-1.5 grid min-w-4 place-items-center rounded-full bg-bad px-1 text-[9px] font-semibold text-white">{missed > 99 ? '99+' : missed}</span>
    </Button>
  );
}

function Notifications() {
  const { data: products = [] } = useProducts();
  const { data: s } = useSettings();
  const nav = useNavigate();
  const low = useMemo(() => products.filter((p) => isLowStock(p, s?.lowStockThreshold)), [products, s?.lowStockThreshold]);
  return (
    <DM.Root>
      <DM.Trigger asChild>
        <Button variant="ghost" size="icon" aria-label="Notifications" className="relative">
          <Bell />
          {low.length > 0 && <span className="absolute end-1.5 top-1.5 grid min-w-4 place-items-center rounded-full bg-bad px-1 text-[9px] font-semibold text-white">{low.length > 99 ? '99+' : low.length}</span>}
        </Button>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={8} className="z-50 w-[320px] rounded-2xl border border-line/70 bg-surface/95 p-1.5 shadow-pop backdrop-blur-xl">
          <p className="px-2.5 py-2 text-sm font-semibold text-ink">Alerts</p>
          {low.length === 0 ? <p className="px-2.5 pb-3 text-sm text-muted">All stock levels are healthy.</p> : (
            <>
              {low.slice(0, 6).map((p) => (
                <DM.Item key={p.id} onSelect={() => nav('/low-stock')} className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 outline-none data-[highlighted]:bg-surface-2">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" />
                  <span className="min-w-0"><span className="block truncate text-[13px] font-semibold text-ink">{p.name}</span><span className="text-xs text-muted">Low in all companies</span></span>
                </DM.Item>
              ))}
              <DM.Item onSelect={() => nav('/low-stock')} className="cursor-pointer rounded-lg px-2.5 py-2 text-center text-[13px] font-semibold text-gold outline-none data-[highlighted]:bg-surface-2">
                View all {low.length} low-stock items
              </DM.Item>
            </>
          )}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

function OnlineNow() {
  const { online, connected } = useLive();
  const { profile } = useAuth();
  const others = online.filter((u) => u.id !== profile?.id);
  const { data: people = [] } = useProfiles();
  const avatars = useMemo(() => new Map(people.map((p) => [p.id, p.avatar_url])), [people]);
  return (
    <DM.Root>
      <DM.Trigger asChild>
        <button className="hidden items-center gap-1.5 rounded-xl px-2 py-1.5 hover:bg-surface-2 md:flex" aria-label="Who is online" title={connected ? 'Live sync on' : 'Live sync offline'}>
          <span className={`size-2 rounded-full ${connected ? 'bg-ok shadow-[0_0_0_3px_var(--green-soft)]' : 'bg-line-strong'}`} />
          <span className="flex -space-x-1.5 rtl:space-x-reverse">
            {others.slice(0, 3).map((u) => <UserAvatar key={u.id} name={u.name} url={avatars.get(u.id)} className="size-6 border-2 border-bg bg-info text-[9px] text-white" />)}
          </span>
          <span className="text-xs font-semibold text-muted">{connected ? (others.length ? `${others.length} online` : 'Live') : 'Offline'}</span>
        </button>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={8} className="z-50 w-64 rounded-2xl border border-line/70 bg-surface/95 p-1.5 shadow-pop backdrop-blur-xl">
          <p className="px-2.5 py-2 text-sm font-semibold text-ink">{connected ? 'Live — changes appear instantly' : 'Live sync is offline'}</p>
          {online.map((u) => (
            <div key={u.id} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm">
              <span className="size-2 rounded-full bg-ok" /><span className="min-w-0 flex-1"><span className="block truncate font-semibold text-ink">{u.name}{u.id === profile?.id && ' (you)'}</span><span className="block truncate text-xs text-muted">{u.page === '/' ? 'Dashboard' : u.page.replace(/^\//, '').split('/')[0].replace(/-/g, ' ')}</span></span>
            </div>
          ))}
          {!connected && <p className="px-2.5 pb-2 text-xs text-muted">Run database update 006 to turn on live sync. Lists still refresh when you return to the tab.</p>}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

const ProfileCtx = createContext<{ openProfile(): void }>({ openProfile: () => {} });
const useProfileDialog = () => useContext(ProfileCtx);

/**
 * Notifications and account requests while the app is open: keeps this device's notifications pointed at whoever
 * is signed in, clears "calling you" notifications once the app is on screen, follows notification taps without
 * reloading (so a call isn't cut off), and tells you when an admin decides on your request.
 */
function useAccountBridge() {
  const { profile, refreshProfile } = useAuth();
  const { isAdmin } = usePerms();
  const nav = useNavigate();
  const uid = profile?.id;
  useEffect(() => { if (uid) void syncPush(); }, [uid]);
  useEffect(() => {
    void clearCallNotifications();
    const vis = () => { if (document.visibilityState === 'visible') void clearCallNotifications(); };
    document.addEventListener('visibilitychange', vis);
    const msg = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null;
      if (d?.type !== 'bims-open' || !d.url) return;
      try { const u = new URL(d.url); if (u.origin === location.origin) nav(u.pathname + u.search); } catch { /* ignore */ }
    };
    navigator.serviceWorker?.addEventListener('message', msg);
    return () => { document.removeEventListener('visibilitychange', vis); navigator.serviceWorker?.removeEventListener('message', msg); };
  }, [nav]);
  usePendingRequests(isAdmin, true);
  const { data: mine } = useMyRequests(uid, true);
  const seen = useRef<Map<string, AccountRequest['status']> | null>(null);
  useEffect(() => {
    if (!mine) return;
    const prev = seen.current;
    seen.current = new Map(mine.map((r) => [r.id, r.status]));
    if (!prev) return;
    for (const r of mine) {
      const was = prev.get(r.id);
      if (!was || was === r.status || was !== 'pending') continue;
      const what = r.kind === 'email' ? 'email change' : 'password change';
      if (r.status === 'done' && r.kind === 'email') { toast.success('Your email was changed', { description: `Sign in with ${r.new_email} from now on.` }); void refreshProfile(); }
      else if (r.status === 'approved') toast.success('Password change approved', { description: 'Open My profile to choose your new password.', action: { label: 'Open', onClick: () => nav('?profile=1') } });
      else if (r.status === 'rejected') toast.error(`Your ${what} was not approved`, { description: r.admin_note || undefined });
    }
  }, [mine, refreshProfile, nav]);
}

const mobileTabs = (quotations: boolean) => [
  { to: '/', key: 'home', icon: LayoutDashboard },
  { to: '/products', key: 'inventory', icon: Package },
  // staff without Quotations (Settings → Employee access) keep Stock here
  quotations ? { to: '/quotations', key: 'quotations', icon: FileText } : { to: '/movements', key: 'stock', icon: ArrowLeftRight },
  { to: '/more', key: 'more', icon: Menu },
];

/**
 * The app keeps its size on a phone, like a native app: no pinch or double-tap zoom. Printed documents
 * still zoom, because an A4 page is too small to read on a phone.
 */
function useFixedZoom(fixed: boolean) {
  useEffect(() => {
    if (!fixed) return;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const prev = meta?.content;
    if (meta) meta.content = `${prev}, maximum-scale=1, user-scalable=no`; // also undoes a zoom left over from a document
    document.documentElement.classList.add('no-zoom');
    const stop = (e: Event) => e.preventDefault(); // iPhones ignore user-scalable; their pinch starts with this event
    document.addEventListener('gesturestart', stop, { passive: false });
    return () => {
      if (meta && prev != null) meta.content = prev;
      document.documentElement.classList.remove('no-zoom');
      document.removeEventListener('gesturestart', stop);
    };
  }, [fixed]);
}

export function AppShell() {
  const { t } = useTranslation();
  const { profile } = useAuth();
  const perms = usePerms();
  const tabs = mobileTabs(useCanSee()({ key: 'quotations' }));
  const { setPaletteOpen, open } = useUI();
  const loc = useLocation();
  const [collapsed, setCollapsed] = useState(() => safeLocal('bims_sidebar_collapsed') === '1');
  const [params, setParams] = useSearchParams();
  const profileOpen = params.get('profile') === '1';
  const openProfile = useCallback(() => setParams((p) => { const n = new URLSearchParams(p); n.set('profile', '1'); return n; }), [setParams]);
  const closeProfile = useCallback(() => setParams((p) => { const n = new URLSearchParams(p); n.delete('profile'); return n; }, { replace: true }), [setParams]);
  const profileCtx = useMemo(() => ({ openProfile }), [openProfile]);
  useAccountBridge();

  useEffect(() => { setActivityUser(profile); }, [profile]);
  useEffect(() => { safeLocal('bims_sidebar_collapsed', collapsed ? '1' : '0'); }, [collapsed]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen(true); } };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [setPaletteOpen]);
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);

  const isPrint = loc.pathname.includes('/print') || loc.pathname.includes('/delivery-note') || loc.pathname === '/labels' || loc.pathname === '/catalogue-print';
  useFixedZoom(!isPrint);
  if (isPrint) return <Outlet />;

  return (
    <ProfileCtx.Provider value={profileCtx}>
    <div className="min-h-dvh">
      <div aria-hidden className={cn('app-photo', collapsed && 'sb-closed-bg')} />
      {/* Desktop sidebar: a floating frost pane */}
      <aside className={cn('fixed inset-y-3 start-3 z-30 hidden lg:block transition-[width] duration-[450ms] ease-[var(--ease-smooth)]', collapsed ? 'sb-closed w-[76px]' : 'sb-open w-[256px]')}>
        <div className="liquid-frost frost-panel relative flex h-full flex-col overflow-hidden text-white">
          <div className="relative z-[1] flex h-[68px] shrink-0 items-center border-b border-white/[.07] px-3"><Brand collapsed={collapsed} /></div>
          <div className="relative z-[1] flex-1 overflow-x-hidden overflow-y-auto px-3 py-5 [scrollbar-color:rgba(255,255,255,.15)_transparent] [scrollbar-width:none]"><SidebarNav collapsed={collapsed} /></div>
          <div className="relative z-[1] shrink-0 border-t border-white/[.09] px-3 py-3.5"><SidebarUser /></div>
        </div>
        <button
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="absolute -end-3.5 top-[84px] z-[2] grid size-7 place-items-center rounded-full bg-white text-navy shadow-[0_6px_18px_rgba(0,0,0,.35)] ring-1 ring-black/5 transition-transform duration-[450ms] ease-[var(--ease-smooth)] outline-none hover:scale-[1.18] focus-visible:ring-2 focus-visible:ring-gold-2"
        >
          <ChevronRight className={cn('size-4 stroke-[2.6] transition-transform duration-500 ease-[var(--ease-smooth)]', collapsed ? 'rtl:rotate-180' : 'rotate-180 rtl:rotate-0')} />
        </button>
      </aside>

      <div className={cn('flex min-h-dvh flex-col transition-[padding] duration-[450ms] ease-[var(--ease-smooth)]', collapsed ? 'lg:ps-[88px]' : 'lg:ps-[268px]')}>
        {/* Top bar */}
        <header className="liquid-frost frost-bar frost-thick sticky top-3 z-20 mx-3 mt-3 flex h-14 items-center gap-2 px-3 sm:mx-6 sm:px-4">
          <AppIcon className="size-9 rounded-lg lg:hidden" />
          <button onClick={() => setPaletteOpen(true)} className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-full border border-line/70 bg-surface/70 px-4 text-sm text-muted shadow-soft transition hover:border-line-strong hover:bg-surface sm:max-w-md">
            <Search className="size-4 shrink-0" /><span className="truncate">Search products, codes, pages…</span>
            <kbd className="ms-auto hidden rounded-md border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] sm:block">Ctrl K</kbd>
          </button>
          <div className="ms-auto flex items-center gap-1">
            <OnlineNow />
            <Button variant="ghost" size="icon" aria-label="Scan barcode" title="Scan a QR label or barcode" onClick={() => open({ kind: 'scan' })}><ScanLine /></Button>
            {perms.canEdit && <Button variant="primary" size="sm" className="hidden sm:inline-flex" onClick={() => open({ kind: 'product-form' })}><Plus />Product</Button>}
            <MissedCallsButton />
            <ChatButton />
            <Notifications />
            <UserMenu />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1500px] flex-1 px-4 pt-5 pb-28 sm:px-6 lg:pb-10">
          <Outlet />
        </main>
      </div>

      {/* Phone bottom tabs */}
      <nav className="liquid-frost frost-tabs frost-thick safe-bottom fixed inset-x-3 bottom-3 z-30 lg:hidden">
        <div className="relative mx-auto grid max-w-lg grid-cols-5 items-end">
          {tabs.slice(0, 2).map((tab) => <TabLink key={tab.to} to={tab.to} icon={tab.icon} label={t(`nav.${tab.key}`)} />)}
          <div className="flex justify-center">
            {perms.canEdit ? (
              <button onClick={() => open({ kind: 'product-form' })} aria-label="Add product" className="-mt-5 grid size-14 place-items-center rounded-full bg-gold text-navy shadow-pop ring-4 ring-bg/70 transition-transform duration-150 active:scale-95">
                <Plus className="size-6" />
              </button>
            ) : <span />}
          </div>
          {tabs.slice(2).map((tab) => <TabLink key={tab.to} to={tab.to} icon={tab.icon} label={t(`nav.${tab.key}`)} />)}
        </div>
      </nav>

      <CommandPalette />
      <GlobalDialogs />
      <ProfileDialog open={profileOpen} onClose={closeProfile} />
    </div>
    </ProfileCtx.Provider>
  );
}

function TabLink({ to, icon: Icon, label }: { to: string; icon: typeof Menu; label: string }) {
  return (
    <NavLink to={to} end={to === '/'} className={({ isActive }) => cn('flex flex-col items-center gap-0.5 py-2.5 text-[10.5px] font-semibold transition', isActive ? 'text-gold' : 'text-muted')}>
      <Icon className="size-[22px]" />{label}
    </NavLink>
  );
}

/** Phone "More" page: every nav destination as a grid. */
export function MorePage() {
  const { t } = useTranslation();
  const canSee = useCanSee();
  const { open } = useUI();
  const nav = useNavigate();
  return (
    <div className="flex flex-col gap-5">
      {NAV.map((g) => {
        const items = g.items.filter(canSee);
        if (!items.length) return null;
        return (
          <section key={g.key}>
            <p className="mb-2 px-1 text-xs font-medium text-muted">{t(`nav.${g.key}`)}</p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {items.map((i) => (
                <button key={i.key} onClick={() => (i.action ? open({ kind: 'transfer' }) : nav(i.to!))}
                  className="flex flex-col items-center gap-2 rounded-2xl border border-line bg-surface p-3.5 text-center text-[12px] font-semibold text-ink-2 shadow-soft active:scale-[.98]">
                  <span className="grid size-10 place-items-center rounded-xl bg-gold-soft text-gold-ink"><i.icon className="size-5" /></span>
                  {t(`nav.${i.key}`)}
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
