import type { ProductImage } from './types';

/** Columns added by database update 012; left out of a save until that update is run. */
export const FIELDS_012 = ['model_number', 'short_description', 'pressure_rating', 'connection_type', 'end_connection', 'standard', 'coating', 'origin', 'specs', 'show_price', 'archived_at'] as const;
export function withoutFields012<T extends object>(row: T): T {
  const out = { ...row } as Record<string, unknown>;
  for (const k of FIELDS_012) delete out[k];
  return out as T;
}

/** Image drafts in the editor, in order. The first gallery image is the product's main image (products.photo_url). */
export type ImageDraft = Pick<ProductImage, 'photo_id' | 'file_url' | 'kind'> & { file?: File };
export const mainImage = (imgs: ImageDraft[]) => imgs.find((i) => i.kind === 'gallery')?.file_url ?? null;

/** Moves item `from` to position `to` (both indexes in the same list). */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = list.slice();
  const [it] = next.splice(from, 1);
  next.splice(to, 0, it);
  return next;
}
