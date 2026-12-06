import { useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import * as DM from '@radix-ui/react-dropdown-menu';
import { MessageSquare, ScanLine, Bell, ChevronsLeft, ChevronsRight, Languages, LogOut, Menu, Moon, Plus, Search, Sun, LayoutDashboard, Package, ArrowLeftRight, TriangleAlert } from 'lucide-react';
import { NAV, type NavItem } from '@/lib/nav';
import { usePerms, useAuth, setActivityUser } from '@/lib/auth';
import { useUI } from '@/lib/ui-store';
import { useTheme } from '@/lib/theme';
import { setLanguage } from '@/i18n';
import { cn, safeLocal } from '@/lib/utils';
import { AppIcon, Logo } from '@/components/Logo';
import { useProducts, useSettings } from '@/data/queries';
import { isLowStock } from '@/domain/stock';
import { Button } from '@/components/ui';
import { CommandPalette } from './CommandPalette';
import { GlobalDialogs } from '@/features/products/GlobalDialogs';
import { useLive } from '@/lib/realtime';
import { useChat } from '@/data/chat';

function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 px-2">
      {collapsed ? <AppIcon className="size-10" /> : (
        <div className="leading-tight">
          <Logo variant="white" className="h-6 w-auto" />
          <p className="mt-1.5 text-[10px] font-semibold tracking-[0.14em] text-white/45 uppercase">Inventory System</p>
        </div>
      )}
    </div>
  );
}

function NavEntry({ item, collapsed, onNavigate }: { item: NavItem; collapsed: boolean; onNavigate?(): void }) {
  const { t } = useTranslation();
  const { open } = useUI();
  const Icon = item.icon;
  const { unreadTotal } = useChat();
  const badge = item.key === 'chat' && unreadTotal > 0 ? <span className={cn('grid min-w-5 place-items-center rounded-full bg-gold px-1.5 text-[10.5px] font-bold text-white', collapsed ? 'absolute end-1 top-0.5 min-w-4 px-1 text-[9px]' : 'ms-auto')}>{unreadTotal > 99 ? '99+' : unreadTotal}</span> : null;
  const cls = (active: boolean) => cn(
    'group relative flex w-full items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] font-medium transition-[background-color,color,box-shadow] duration-200',
    active ? 'bg-white/[.11] text-white shadow-[inset_0_1px_0_rgba(255,255,255,.12),0_1px_2px_rgba(0,0,0,.25)] ring-1 ring-white/10 [&_svg]:text-gold-2' : 'text-white/60 hover:bg-white/[.06] hover:text-white',
    collapsed && 'justify-center px-0',
  );
  const label = t(`nav.${item.key}`);
  if (item.action === 'transfer') {
    return (
      <button type="button" title={collapsed ? label : undefined} className={cls(false)} onClick={() => { open({ kind: 'transfer' }); onNavigate?.(); }}>
        <Icon className="size-[18px] shrink-0" />{!collapsed && <span className="truncate">{label}</span>}
      </button>
    );
  }
  return (
    <NavLink to={item.to!} end={item.to === '/'} title={collapsed ? label : undefined} onClick={onNavigate} className={({ isActive }) => cls(isActive)}>
      <Icon className="size-[18px] shrink-0" />{!collapsed && <span className="truncate">{label}</span>}{badge}
    </NavLink>
  );
}

function SidebarNav({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?(): void }) {
  const { t } = useTranslation();
  const perms = usePerms();
  return (
    <nav className="flex flex-col gap-5">
      {NAV.map((g) => {
        const items = g.items.filter((i) => !i.role || perms.at(i.role));
        if (!items.length) return null;
        return (
          <div key={g.key} className="flex flex-col gap-0.5">
            {!collapsed && <p className="mb-1 px-3 text-[10.5px] font-bold tracking-[0.12em] text-white/35 uppercase">{t(`nav.${g.key}`)}</p>}
            {items.map((i) => <NavEntry key={i.key} item={i} collapsed={collapsed} onNavigate={onNavigate} />)}
          </div>
        );
      })}
    </nav>
  );
}

function UserMenu() {
  const { profile, signOut } = useAuth();
  const { t, i18n } = useTranslation();
  const { dark, toggle } = useTheme();
  const initials = (profile?.full_name || profile?.email || '?').split(/\s+/).map((s) => s[0]).join('').slice(0, 2).toUpperCase();
  return (
    <DM.Root>
      <DM.Trigger asChild>
        <button className="flex items-center gap-2 rounded-xl p-1 pe-2 transition hover:bg-surface-2" aria-label="Account">
          <span className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-gold-2 to-gold text-[12px] font-bold text-white">{initials}</span>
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
      {unreadTotal > 0 && <span className={cn('absolute end-1.5 top-1.5 grid min-w-4 place-items-center rounded-full px-1 text-[9px] font-bold text-white', mentionTotal ? 'bg-bad' : 'bg-gold')}>{unreadTotal > 99 ? '99+' : unreadTotal}</span>}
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
          {low.length > 0 && <span className="absolute end-1.5 top-1.5 grid min-w-4 place-items-center rounded-full bg-bad px-1 text-[9px] font-bold text-white">{low.length > 99 ? '99+' : low.length}</span>}
        </Button>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={8} className="z-50 w-[320px] rounded-2xl border border-line/70 bg-surface/95 p-1.5 shadow-pop backdrop-blur-xl">
          <p className="px-2.5 py-2 text-sm font-bold text-ink">Alerts</p>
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
  return (
    <DM.Root>
      <DM.Trigger asChild>
        <button className="hidden items-center gap-1.5 rounded-xl px-2 py-1.5 hover:bg-surface-2 md:flex" aria-label="Who is online" title={connected ? 'Live sync on' : 'Live sync offline'}>
          <span className={`size-2 rounded-full ${connected ? 'bg-ok shadow-[0_0_0_3px_var(--green-soft)]' : 'bg-line-strong'}`} />
          <span className="flex -space-x-1.5 rtl:space-x-reverse">
            {others.slice(0, 3).map((u) => <span key={u.id} className="grid size-6 place-items-center rounded-full border-2 border-bg bg-info text-[9px] font-bold text-white">{u.name.split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase()}</span>)}
          </span>
          <span className="text-xs font-semibold text-muted">{connected ? (others.length ? `${others.length} online` : 'Live') : 'Offline'}</span>
        </button>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={8} className="z-50 w-64 rounded-2xl border border-line/70 bg-surface/95 p-1.5 shadow-pop backdrop-blur-xl">
          <p className="px-2.5 py-2 text-sm font-bold text-ink">{connected ? 'Live — changes appear instantly' : 'Live sync is offline'}</p>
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

const MOBILE_TABS = [
  { to: '/', key: 'home', icon: LayoutDashboard },
  { to: '/products', key: 'inventory', icon: Package },
  { to: '/movements', key: 'stock', icon: ArrowLeftRight },
  { to: '/more', key: 'more', icon: Menu },
];

export function AppShell() {
  const { t } = useTranslation();
  const { profile } = useAuth();
  const perms = usePerms();
  const { setPaletteOpen, open } = useUI();
  const loc = useLocation();
  const [collapsed, setCollapsed] = useState(() => safeLocal('bims_sidebar_collapsed') === '1');

  useEffect(() => { setActivityUser(profile); }, [profile]);
  useEffect(() => { safeLocal('bims_sidebar_collapsed', collapsed ? '1' : '0'); }, [collapsed]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen(true); } };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [setPaletteOpen]);
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);

  const isPrint = loc.pathname.includes('/print') || loc.pathname.includes('/delivery-note') || loc.pathname === '/labels' || loc.pathname === '/catalogue-print';
  if (isPrint) return <Outlet />;

  return (
    <div className="min-h-dvh">
      {/* Desktop sidebar */}
      <aside className={cn('fixed inset-y-0 start-0 z-30 hidden flex-col bg-gradient-to-b from-[#12254a] via-navy to-[#0b1830] transition-[width] duration-300 ease-[var(--ease-smooth)] lg:flex', collapsed ? 'w-[76px]' : 'w-[256px]')}>
        <div className="flex h-16 items-center border-b border-white/5 px-3"><Brand collapsed={collapsed} /></div>
        <div className="flex-1 overflow-y-auto px-3 py-5 [scrollbar-color:rgba(255,255,255,.15)_transparent]"><SidebarNav collapsed={collapsed} /></div>
        <button onClick={() => setCollapsed((c) => !c)} className="m-3 flex items-center justify-center gap-2 rounded-xl py-2 text-xs font-semibold text-white/50 transition hover:bg-white/5 hover:text-white">
          {collapsed ? <ChevronsRight className="size-4 rtl:rotate-180" /> : <><ChevronsLeft className="size-4 rtl:rotate-180" />Collapse</>}
        </button>
      </aside>

      <div className={cn('flex min-h-dvh flex-col transition-[padding] duration-300 ease-[var(--ease-smooth)]', collapsed ? 'lg:ps-[76px]' : 'lg:ps-[256px]')}>
        {/* Top bar */}
        <header className="glass sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-line/60 px-4 sm:px-6">
          <AppIcon className="size-9 rounded-lg lg:hidden" />
          <button onClick={() => setPaletteOpen(true)} className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-full border border-line/70 bg-surface/70 px-4 text-sm text-muted shadow-soft transition hover:border-line-strong hover:bg-surface sm:max-w-md">
            <Search className="size-4 shrink-0" /><span className="truncate">Search products, codes, pages…</span>
            <kbd className="ms-auto hidden rounded-md border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] sm:block">Ctrl K</kbd>
          </button>
          <div className="ms-auto flex items-center gap-1">
            <OnlineNow />
            <Button variant="ghost" size="icon" aria-label="Scan barcode" title="Scan a QR label or barcode" onClick={() => open({ kind: 'scan' })}><ScanLine /></Button>
            {perms.canEdit && <Button variant="primary" size="sm" className="hidden sm:inline-flex" onClick={() => open({ kind: 'product-form' })}><Plus />Product</Button>}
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
      <nav className="glass glass-top safe-bottom fixed inset-x-0 bottom-0 z-30 border-t lg:hidden">
        <div className="relative mx-auto grid max-w-lg grid-cols-5 items-end">
          {MOBILE_TABS.slice(0, 2).map((tab) => <TabLink key={tab.to} to={tab.to} icon={tab.icon} label={t(`nav.${tab.key}`)} />)}
          <div className="flex justify-center">
            {perms.canEdit ? (
              <button onClick={() => open({ kind: 'product-form' })} aria-label="Add product" className="-mt-5 grid size-14 place-items-center rounded-full bg-gradient-to-b from-gold-2 to-gold text-white shadow-pop ring-4 ring-bg/70 transition-transform duration-150 active:scale-95">
                <Plus className="size-6" />
              </button>
            ) : <span />}
          </div>
          {MOBILE_TABS.slice(2).map((tab) => <TabLink key={tab.to} to={tab.to} icon={tab.icon} label={t(`nav.${tab.key}`)} />)}
        </div>
      </nav>

      <CommandPalette />
      <GlobalDialogs />
    </div>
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
  const perms = usePerms();
  const { open } = useUI();
  const nav = useNavigate();
  return (
    <div className="flex flex-col gap-5">
      {NAV.map((g) => {
        const items = g.items.filter((i) => !i.role || perms.at(i.role));
        if (!items.length) return null;
        return (
          <section key={g.key}>
            <p className="mb-2 px-1 text-[11px] font-bold tracking-widest text-muted uppercase">{t(`nav.${g.key}`)}</p>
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
