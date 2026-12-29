import {
  LayoutDashboard, Package, LayoutGrid, ArrowLeftRight, Repeat, TriangleAlert, Activity, FileText, Users, ShoppingCart,
  Truck, Calculator, FolderOpen, BarChart3, Sparkles, History, UserCog, Settings, Image, ScanLine, ReceiptText, Inbox, MessageSquare, FileStack, PhoneCall, Store, ClipboardList, PencilRuler, type LucideIcon,
} from 'lucide-react';
import type { Role } from '@/domain/types';

export interface NavItem { key: string; to?: string; action?: 'transfer'; icon: LucideIcon; role?: Role }
export interface NavGroup { key: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  { key: 'overview', items: [
    { key: 'dashboard', to: '/', icon: LayoutDashboard },
    { key: 'chat', to: '/chat', icon: MessageSquare },
    { key: 'calls', to: '/calls', icon: PhoneCall },
    { key: 'insights', to: '/insights', icon: Sparkles },
  ] },
  { key: 'sales', items: [
    { key: 'enquiries', to: '/enquiries', icon: Inbox, role: 'manager' },
    { key: 'shop', to: '/shop', icon: Store },
    { key: 'cart', to: '/cart', icon: ClipboardList },
    { key: 'quotations', to: '/quotations', icon: FileText },
    { key: 'invoices', to: '/invoices', icon: ReceiptText },
    { key: 'customers', to: '/customers', icon: Users, role: 'manager' },
  ] },
  { key: 'inventory_group', items: [
    { key: 'inventory', to: '/products', icon: Package },
    { key: 'catalogue', to: '/catalogue', icon: LayoutGrid },
    { key: 'movements', to: '/movements', icon: ArrowLeftRight },
    { key: 'transfer', action: 'transfer', icon: Repeat, role: 'manager' },
    { key: 'stockCount', to: '/stock-count', icon: ScanLine, role: 'manager' },
    { key: 'lowStock', to: '/low-stock', icon: TriangleAlert },
    { key: 'analysis', to: '/analysis', icon: Activity },
  ] },
  { key: 'procurement', items: [
    { key: 'purchaseOrders', to: '/purchase-orders', icon: ShoppingCart, role: 'manager' },
    { key: 'suppliers', to: '/suppliers', icon: Truck, role: 'admin' },
  ] },
  { key: 'tools', items: [
    { key: 'documents', to: '/documents', icon: FolderOpen },
    { key: 'photos', to: '/photos', icon: Image },
    { key: 'pdfTools', to: '/pdf-tools', icon: FileStack },
    { key: 'weight', to: '/weight-calculator', icon: Calculator },
  ] },
  { key: 'admin', items: [
    { key: 'reports', to: '/reports', icon: BarChart3 },
    { key: 'productEditor', to: '/product-editor', icon: PencilRuler, role: 'admin' },
    { key: 'activity', to: '/activity', icon: History, role: 'admin' },
    { key: 'users', to: '/users', icon: UserCog, role: 'admin' },
    { key: 'settings', to: '/settings', icon: Settings, role: 'admin' },
  ] },
];
