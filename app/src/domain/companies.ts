import type { CompanyCode } from './types';

export const COMPANY_NAMES: Record<CompanyCode, string> = { bv: 'Barakah Valves', is: 'Iron Spring', sw: 'Stable Way' };
export const COMPANY_COLORS: Record<CompanyCode, string> = { bv: '#2563eb', is: '#dc2626', sw: '#0f766e' };

export interface CompanyInfo {
  nameEn: string; nameAr: string; taglineEn: string; taglineAr: string;
  cr: string; vat: string; address: string; addressAr: string; phone: string; email: string;
  license?: string; mobile?: string; website?: string;
  accentColor: string; accentColor2: string; logoUrl?: string;
}

export const COMPANY_INFO: Record<CompanyCode, CompanyInfo> = {
  bv: {
    nameEn: 'BARAKAH VALVES TRADING CO.', nameAr: 'شركة صمام البركة التجارية',
    taglineEn: 'Safety - Electro Mechanical - All kind of Pipes & Fittings',
    taglineAr: 'سلامة - جميع الادوات الصحية - الكترونيات - وميكانيكية - مواسير جميع أنواع الأنابيب والتجهيزات',
    cr: '2051234523', vat: '300773565600003', license: '124074310150644',
    address: 'P.O.Box 3525, Prince Talal St. Cross 2, Al-Khobar 34427 - KSA',
    addressAr: 'ص.ب ٣٥٢٥، شارع الأمير طلال تقاطع ٢، الخبر ٣٤٤٢٧ - المملكة العربية السعودية',
    phone: '+966 13 8941999 / +966 13 8939298', mobile: '+966 50 8877 528 / +966 50 9252 686',
    email: 'info@barakahvalves.com | sales@barakahvalves.com', website: 'www.barakahvalves.com',
    accentColor: '#1e3a5f', accentColor2: '#2563eb',
  },
  is: {
    nameEn: 'IRON SPRING TRADING EST.', nameAr: 'مؤسسة ربيع الحديد للتجارة',
    taglineEn: 'Electro - Mechanical - Pipe & Fittings', taglineAr: 'جميع الادوات الصحية - الكترونيات - وميكانيكية - مواسير',
    cr: '2051162001', vat: '300400015800003',
    address: 'Prince Talal St. Cross 4/5, Al-Khobar, Kingdom of Saudi Arabia',
    addressAr: 'شارع الأمير تلال تقاطع ٤/٥ الخبر المملكة العربية السعودية',
    phone: 'Telefax 013 8952399', email: 'ironspring786@gmail.com',
    accentColor: '#8b1c1c', accentColor2: '#dc2626',
  },
  sw: {
    nameEn: 'STABLE WAY TRD EST.', nameAr: 'مؤسسة الطريق المستقر التجارية',
    taglineEn: 'For all types of Carbon Steel & Stainless Steel Pipes, Fittings, Valves, Flanges, Electrical & Safety Solutions',
    taglineAr: 'لجميع أنواع الأنابيب الفولاذية والمقاومة للصدأ، التركيبات والمحابس',
    cr: '2051256696', vat: '312016296800003',
    address: 'Prince Mohammed Street, Cross Between 4/5, Al-Khobar, Saudi Arabia',
    addressAr: 'شارع الأمير محمد تقاطع ٤/٥، الخبر، المملكة العربية السعودية',
    phone: '013-8952399 / 013-8944344', email: 'sales@stablewayksa.com',
    accentColor: '#1c3b47', accentColor2: '#2a5f75',
  },
};

/** Settings saved in-app (settings.company_xx JSON) override the built-in letterhead defaults. */
export interface CompanySettings { name?: string; cr?: string; vat?: string; phone?: string; addr?: string; email?: string; logoUrl?: string }

export function parseCompanySettings(raw: string | undefined | null): CompanySettings {
  if (!raw) return {};
  try { return JSON.parse(raw) as CompanySettings; } catch { return {}; }
}

export function companyInfo(co: CompanyCode, saved: CompanySettings = {}): CompanyInfo {
  const base = COMPANY_INFO[co];
  return {
    ...base,
    nameEn: saved.name?.trim() ? saved.name.toUpperCase() : base.nameEn,
    cr: saved.cr || base.cr,
    vat: saved.vat || base.vat,
    phone: saved.phone || base.phone,
    address: saved.addr || base.address,
    email: saved.email || base.email,
    logoUrl: saved.logoUrl || undefined,
  };
}
