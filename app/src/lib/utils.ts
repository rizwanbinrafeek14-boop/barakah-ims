import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) { return twMerge(clsx(inputs)); }

export function safeLocal(key: string, value?: string | null): string | null {
  try {
    if (value === undefined) return localStorage.getItem(key);
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
  } catch { /* storage blocked */ }
  return null;
}

export function fmtDate(d: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' }): string {
  if (!d) return '—';
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? '—' : t.toLocaleDateString('en-GB', opts);
}
export function fmtDateTime(d: string | null | undefined): string {
  return fmtDate(d, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}
export function relTime(d: string | null | undefined): string {
  if (!d) return '—';
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return fmtDate(d);
}
/** A moment's calendar date (yyyy-mm-dd) where the user is: toISOString() is UTC, still yesterday until 3 am in Saudi Arabia. */
export function dayISO(d: string | number | Date): string { return new Date(d).toLocaleDateString('en-CA'); }
export function todayISO(): string { return dayISO(new Date()); }

export function downloadBlob(content: BlobPart, filename: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function toCSV(rows: (string | number | null | undefined)[][]): string {
  return rows.map((r) => r.map((c) => {
    let s = c == null ? '' : String(c);
    // Excel runs a cell that starts like a formula; the quote makes it plain text (real numbers stay numbers)
    if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\n');
}

export function errMsg(e: unknown): string {
  return (e as Error)?.message || String(e);
}
