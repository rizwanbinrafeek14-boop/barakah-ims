import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { safeLocal } from '@/lib/utils';

const en = {
  nav: {
    overview: 'Overview', inventory_group: 'Inventory', sales: 'Sales', procurement: 'Procurement', tools: 'Tools', admin: 'Admin',
    dashboard: 'Dashboard', inventory: 'Products', catalogue: 'Catalogue', movements: 'Stock Movements', transfer: 'Stock Transfer',
    lowStock: 'Low Stock', analysis: 'Movement Analysis', chat: 'Team Chat', calls: 'Calls', enquiries: 'Enquiries & RFQs', quotations: 'Quotations', customers: 'Customers',
    purchaseOrders: 'Purchase Orders', suppliers: 'Suppliers', documents: 'Documents', reports: 'Reports', insights: 'Insights',
    productEditor: 'Bulk Edit', activity: 'Activity Log', users: 'Users', settings: 'Settings', photos: 'Photo Library', pdfTools: 'PDF Tools', weight: 'Weight Calculator', shop: 'Shop', cart: 'Quote Cart', stockCount: 'Stock Count', invoices: 'Tax Invoices', stock: 'Stock', more: 'More', home: 'Home', alerts: 'Alerts',
  },
  common: {
    search: 'Search…', add: 'Add', save: 'Save', cancel: 'Cancel', delete: 'Delete', edit: 'Edit', close: 'Close', refresh: 'Refresh',
    export: 'Export', import: 'Import', print: 'Print', all: 'All', allCompanies: 'All companies', loading: 'Loading…', signOut: 'Sign out',
    theme: 'Theme', language: 'العربية', noResults: 'Nothing matches your filters.', actions: 'Actions', status: 'Status', date: 'Date',
    company: 'Company', product: 'Product', qty: 'Qty', total: 'Total', notes: 'Notes', reference: 'Reference', items: 'items',
  },
  status: { draft: 'Draft', sent: 'Sent', accepted: 'Accepted', rejected: 'Rejected', cancelled: 'Cancelled', pending: 'Pending', partial: 'Partial', received: 'Received', low: 'Low', ok: 'OK', critical: 'Critical' },
  login: { title: 'Welcome back', subtitle: 'Sign in to Barakah Group IMS', email: 'Email', password: 'Password', submit: 'Sign in', tagline: 'Inventory, quotations and purchasing for Barakah Valves, Iron Spring and Stable Way — in one place.' },
};

const ar: typeof en = {
  nav: {
    overview: 'نظرة عامة', inventory_group: 'المخزون', sales: 'المبيعات', procurement: 'المشتريات', tools: 'الأدوات', admin: 'الإدارة',
    dashboard: 'لوحة التحكم', inventory: 'المنتجات', catalogue: 'الكتالوج', movements: 'حركات المخزون', transfer: 'تحويل مخزون',
    lowStock: 'مخزون منخفض', analysis: 'تحليل الحركة', chat: 'محادثة الفريق', calls: 'المكالمات', enquiries: 'الاستفسارات وطلبات الأسعار', quotations: 'عروض الأسعار', customers: 'العملاء',
    purchaseOrders: 'أوامر الشراء', suppliers: 'الموردون', documents: 'المستندات', reports: 'التقارير', insights: 'رؤى',
    productEditor: 'تعديل جماعي', activity: 'سجل النشاط', users: 'المستخدمون', settings: 'الإعدادات', photos: 'مكتبة الصور', pdfTools: 'أدوات PDF', weight: 'حاسبة الوزن', shop: 'المتجر', cart: 'سلة العرض', stockCount: 'جرد المخزون', invoices: 'الفواتير الضريبية', stock: 'المخزون', more: 'المزيد', home: 'الرئيسية', alerts: 'تنبيهات',
  },
  common: {
    search: 'بحث…', add: 'إضافة', save: 'حفظ', cancel: 'إلغاء', delete: 'حذف', edit: 'تعديل', close: 'إغلاق', refresh: 'تحديث',
    export: 'تصدير', import: 'استيراد', print: 'طباعة', all: 'الكل', allCompanies: 'كل الشركات', loading: 'جارٍ التحميل…', signOut: 'تسجيل الخروج',
    theme: 'المظهر', language: 'English', noResults: 'لا توجد نتائج مطابقة.', actions: 'إجراءات', status: 'الحالة', date: 'التاريخ',
    company: 'الشركة', product: 'المنتج', qty: 'الكمية', total: 'الإجمالي', notes: 'ملاحظات', reference: 'المرجع', items: 'عناصر',
  },
  status: { draft: 'مسودة', sent: 'مرسل', accepted: 'مقبول', rejected: 'مرفوض', cancelled: 'ملغى', pending: 'قيد الانتظار', partial: 'جزئي', received: 'مستلم', low: 'منخفض', ok: 'جيد', critical: 'حرج' },
  login: { title: 'مرحباً بعودتك', subtitle: 'سجّل الدخول إلى نظام مجموعة البركة', email: 'البريد الإلكتروني', password: 'كلمة المرور', submit: 'تسجيل الدخول', tagline: 'المخزون وعروض الأسعار والمشتريات لشركات صمام البركة وربيع الحديد والطريق المستقر — في مكان واحد.' },
};

const lang = safeLocal('bims_lang') === 'ar' ? 'ar' : 'en';
void i18n.use(initReactI18next).init({ resources: { en: { translation: en }, ar: { translation: ar } }, lng: lang, fallbackLng: 'en', interpolation: { escapeValue: false } });

export function setLanguage(l: 'en' | 'ar') {
  safeLocal('bims_lang', l);
  document.documentElement.lang = l;
  document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
  void i18n.changeLanguage(l);
}
export default i18n;
