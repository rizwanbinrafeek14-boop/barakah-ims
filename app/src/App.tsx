import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth, usePerms } from '@/lib/auth';
import { useCanSee } from '@/lib/access';
import { NAV } from '@/lib/nav';
import { UIProvider } from '@/lib/ui-store';
import { LiveProvider } from '@/lib/realtime';
import { ChatProvider } from '@/data/chat';
import { CallProvider } from '@/data/calls';
import { CallOverlay } from '@/features/chat/CallOverlay';
import { AppShell, MorePage } from '@/components/layout/AppShell';
import { Login } from '@/features/auth/Login';
import { AppIcon } from '@/components/Logo';
import { Inventory } from '@/features/inventory/Inventory';
import type { Role } from '@/domain/types';

const Dashboard = lazy(() => import('@/features/dashboard/Dashboard').then((m) => ({ default: m.Dashboard })));
const Catalogue = lazy(() => import('@/features/catalogue/Catalogue'));
const Shop = lazy(() => import('@/features/shop/Shop'));
const Cart = lazy(() => import('@/features/shop/Cart'));
const Movements = lazy(() => import('@/features/stock/Movements'));
const LowStock = lazy(() => import('@/features/stock/LowStock'));
const Analysis = lazy(() => import('@/features/stock/Analysis'));
const Quotations = lazy(() => import('@/features/quotations/Quotations'));
const Chat = lazy(() => import('@/features/chat/Chat'));
const Calls = lazy(() => import('@/features/chat/Calls'));
const Enquiries = lazy(() => import('@/features/enquiries/Enquiries'));
const EnquiryDetail = lazy(() => import('@/features/enquiries/EnquiryDetail'));
const RfqPrint = lazy(() => import('@/features/print/RfqPrint'));
const QuotationPrint = lazy(() => import('@/features/print/QuotationPrint'));
const DeliveryNotePrint = lazy(() => import('@/features/print/DeliveryNotePrint'));
const PoPrint = lazy(() => import('@/features/print/PoPrint'));
const Customers = lazy(() => import('@/features/customers/Customers'));
const PurchaseOrders = lazy(() => import('@/features/purchasing/PurchaseOrders'));
const Suppliers = lazy(() => import('@/features/purchasing/Suppliers'));
const SupplierDetail = lazy(() => import('@/features/purchasing/SupplierDetail'));
const Documents = lazy(() => import('@/features/media/Documents'));
const Photos = lazy(() => import('@/features/media/Photos'));
const PdfTools = lazy(() => import('@/features/pdf/PdfTools'));
const Reports = lazy(() => import('@/features/reports/Reports'));
const Insights = lazy(() => import('@/features/reports/Insights'));
const ActivityLog = lazy(() => import('@/features/admin/ActivityLog'));
const ProductEditor = lazy(() => import('@/features/admin/ProductEditor'));
const Users = lazy(() => import('@/features/admin/Users'));
const Settings = lazy(() => import('@/features/admin/Settings'));
const Labels = lazy(() => import('@/features/scan/Labels'));
const StockCount = lazy(() => import('@/features/scan/StockCount'));
const Invoices = lazy(() => import('@/features/invoices/Invoices'));
const InvoicePrint = lazy(() => import('@/features/print/InvoicePrint'));
const CataloguePrint = lazy(() => import('@/features/print/CataloguePrint'));
const StatementPrint = lazy(() => import('@/features/print/StatementPrint'));
const ProductSheet = lazy(() => import('@/features/sheet/ProductSheet'));
const ProductEditorPage = lazy(() => import('@/features/products/ProductEditorPage'));
const AddSeveral = lazy(() => import('@/features/products/AddSeveral'));

const qc = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: true, retry: 1 } },
});

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center bg-bg">
      <div className="flex flex-col items-center gap-4">
        <AppIcon className="size-16 animate-pulse rounded-2xl" />
        <p className="text-sm font-semibold text-muted">Loading Barakah IMS…</p>
      </div>
    </div>
  );
}

function PageFallback() {
  return <div className="grid gap-3"><div className="skeleton h-8 w-56" /><div className="skeleton h-28" /><div className="skeleton h-64" /></div>;
}

function Guard({ role, children }: { role: Role; children: ReactNode }) {
  const perms = usePerms();
  return perms.at(role) ? <>{children}</> : <Navigate to="/" replace />;
}

/** Pages the admin switched off for this user's role (Settings → Employee access) bounce to the dashboard, links included. */
function FeatureGuard() {
  const { pathname } = useLocation();
  const canSee = useCanSee();
  const item = NAV.flatMap((g) => g.items).find((i) => i.to && i.to !== '/' && (pathname === i.to || pathname.startsWith(i.to + '/')));
  return item && !canSee(item) ? <Navigate to="/" replace /> : <Outlet />;
}

function Gate() {
  const { loading, session, profile } = useAuth();
  if (loading) return <Splash />;
  if (!session || !profile) return <Login />;
  return (
    <UIProvider>
      <LiveProvider>
      <ChatProvider>
      <CallProvider>
      <CallOverlay />
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route element={<AppShell />}>
          <Route element={<FeatureGuard />}>
            <Route index element={<Dashboard />} />
            <Route path="products" element={<Inventory />} />
            <Route path="products/new" element={<Guard role="manager"><ProductEditorPage /></Guard>} />
            <Route path="products/new/several" element={<Guard role="manager"><AddSeveral /></Guard>} />
            <Route path="products/:id/edit" element={<Guard role="manager"><ProductEditorPage /></Guard>} />
            <Route path="catalogue/:mat?/:cat?" element={<Catalogue />} />
            <Route path="movements" element={<Movements />} />
            <Route path="low-stock" element={<LowStock />} />
            <Route path="analysis" element={<Analysis />} />
            <Route path="chat" element={<Chat />} />
            <Route path="calls" element={<Calls />} />
            <Route path="enquiries" element={<Guard role="manager"><Enquiries /></Guard>} />
            <Route path="enquiries/:id" element={<Guard role="manager"><EnquiryDetail /></Guard>} />
            <Route path="rfqs/:id/print" element={<Guard role="manager"><RfqPrint /></Guard>} />
            <Route path="shop" element={<Shop />} />
            <Route path="cart" element={<Cart />} />
            <Route path="quotations" element={<Quotations />} />
            <Route path="quotations/:id/print" element={<QuotationPrint />} />
            <Route path="quotations/:id/delivery-note" element={<DeliveryNotePrint />} />
            <Route path="customers" element={<Guard role="manager"><Customers /></Guard>} />
            <Route path="customers/:id/statement" element={<Guard role="manager"><StatementPrint /></Guard>} />
            <Route path="purchase-orders" element={<Guard role="manager"><PurchaseOrders /></Guard>} />
            <Route path="purchase-orders/:id/print" element={<Guard role="manager"><PoPrint /></Guard>} />
            <Route path="suppliers" element={<Guard role="admin"><Suppliers /></Guard>} />
            <Route path="suppliers/:id" element={<Guard role="admin"><SupplierDetail /></Guard>} />
            <Route path="documents" element={<Documents />} />
            <Route path="photos" element={<Photos />} />
            <Route path="pdf-tools" element={<PdfTools />} />
            <Route path="reports" element={<Reports />} />
            <Route path="insights" element={<Insights />} />
            <Route path="product-editor" element={<Guard role="admin"><ProductEditor /></Guard>} />
            <Route path="activity" element={<Guard role="admin"><ActivityLog /></Guard>} />
            <Route path="users" element={<Guard role="admin"><Users /></Guard>} />
            <Route path="settings" element={<Guard role="admin"><Settings /></Guard>} />
            <Route path="labels" element={<Labels />} />
            <Route path="stock-count" element={<Guard role="manager"><StockCount /></Guard>} />
            <Route path="invoices" element={<Invoices />} />
            <Route path="invoices/:id/print" element={<InvoicePrint />} />
            <Route path="catalogue-print" element={<CataloguePrint />} />
            <Route path="more" element={<MorePage />} />
            <Route path="mobile.html" element={<Navigate to="/" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
          </Route>
        </Routes>
      </Suspense>
      </CallProvider>
      </ChatProvider>
      </LiveProvider>
    </UIProvider>
  );
}

export function App() {
  return (
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* Public: the product sheet customers open from a shared link, no sign-in */}
            <Route path="sheet/:id" element={<Suspense fallback={null}><ProductSheet /></Suspense>} />
            <Route path="*" element={<Gate />} />
          </Routes>
        </BrowserRouter>
        <Toaster position="top-right" richColors closeButton toastOptions={{ style: { fontFamily: 'var(--font-sans)' } }} />
      </AuthProvider>
    </QueryClientProvider>
  );
}
