import {
  LayoutDashboard, Package, LayoutGrid, ArrowLeftRight, Repeat, TriangleAlert, Activity, FileText, Users, ShoppingCart,
  Truck, FolderOpen, BarChart3, Sparkles, History, UserCog, Settings, Image, type LucideIcon,
} from 'lucide-react';
import type { Role } from '@/domain/types';

export interface NavItem { key: string; to?: string; action?: 'transfer'; icon: LucideIcon; role?: Role }
export interface NavGroup { key: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  { key: 'overview', items: [
    { key: 'dashboard', to: '/', icon: LayoutDashboard },
    { key: 'insights', to: '/insights', icon: Sparkles },
  ] },
  { key: 'inventory_group', items: [
    { key: 'inventory', to: '/products', icon: Package },
    { key: 'catalogue', to: '/catalogue', icon: LayoutGrid },
    { key: 'movements', to: '/movements', icon: ArrowLeftRight },
    { key: 'transfer', action: 'transfer', icon: Repeat, role: 'manager' },
    { key: 'lowStock', to: '/low-stock', icon: TriangleAlert },
    { key: 'analysis', to: '/analysis', icon: Activity },
    { key: 'documents', to: '/documents', icon: FolderOpen },
    { key: 'photos', to: '/photos', icon: Image },
  ] },
  { key: 'sales', items: [
    { key: 'quotations', to: '/quotations', icon: FileText },
    { key: 'customers', to: '/customers', icon: Users, role: 'manager' },
  ] },
  { key: 'procurement', items: [
    { key: 'purchaseOrders', to: '/purchase-orders', icon: ShoppingCart, role: 'manager' },
    { key: 'suppliers', to: '/suppliers', icon: Truck, role: 'admin' },
  ] },
  { key: 'admin', items: [
    { key: 'reports', to: '/reports', icon: BarChart3 },
    { key: 'activity', to: '/activity', icon: History, role: 'admin' },
    { key: 'users', to: '/users', icon: UserCog, role: 'admin' },
    { key: 'settings', to: '/settings', icon: Settings, role: 'admin' },
  ] },
];
