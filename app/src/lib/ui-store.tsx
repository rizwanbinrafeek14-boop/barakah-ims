import type { Product } from '@/domain/types';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

/** App-wide dialogs that can be opened from anywhere (nav, command palette, rows). */
type DialogState =
  | { kind: 'none' }
  | { kind: 'product-form'; id?: string; preset?: Partial<Product> }
  | { kind: 'product-detail'; id: string }
  | { kind: 'stock-update'; id: string }
  | { kind: 'transfer'; productId?: string }
  | { kind: 'movement'; productId?: string }
  | { kind: 'scan' };

interface UI { dialog: DialogState; open(d: DialogState): void; close(): void; paletteOpen: boolean; setPaletteOpen(v: boolean): void }
const Ctx = createContext<UI | null>(null);

export function UIProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const open = useCallback((d: DialogState) => setDialog(d), []);
  const close = useCallback(() => setDialog({ kind: 'none' }), []);
  const v = useMemo(() => ({ dialog, open, close, paletteOpen, setPaletteOpen }), [dialog, open, close, paletteOpen]);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
export function useUI() { const v = useContext(Ctx); if (!v) throw new Error('useUI outside provider'); return v; }
