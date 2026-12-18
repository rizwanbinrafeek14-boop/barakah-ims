import { useId } from 'react';
import { Input } from '@/components/ui';
import { useSettings } from '@/data/queries';
import { brandsFor } from '@/domain/catalogue';

/**
 * Brand box with one-click choices: the brands listed in Settings for this material (with logos), or, when none are
 * listed, the brands already used on products. Typing a new name still works. Clicking the chosen brand clears it.
 */
export function BrandPicker({ value, onChange, material, used, placeholder }: {
  value: string; onChange(v: string): void; material?: string; used: (string | null | undefined)[]; placeholder?: string;
}) {
  const { data: settings } = useSettings();
  const id = useId();
  const listed = brandsFor(settings?.brands ?? [], material ?? '');
  const usedNames = [...new Set(used.map((b) => b?.trim()).filter((b): b is string => !!b))].sort((a, b) => a.localeCompare(b));
  const chips = listed.length ? listed : usedNames.slice(0, 12).map((name) => ({ name, logo: null }));
  const all = [...new Set([...listed.map((b) => b.name), ...usedNames])];
  return (
    <div className="grid gap-1.5">
      {/* the chips sit inside the Field's label, so the box gets its own name */}
      <Input value={value} onChange={(e) => onChange(e.target.value)} list={id} placeholder={placeholder} aria-label="Brand" />
      <datalist id={id}>{all.map((b) => <option key={b} value={b} />)}</datalist>
      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Brands">
          {chips.map((b) => {
            const on = value.trim().toLowerCase() === b.name.toLowerCase();
            return (
              <button key={b.name} type="button" aria-pressed={on} onClick={() => onChange(on ? '' : b.name)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2 py-1 text-xs font-semibold transition-colors ${on ? 'border-gold bg-gold-soft text-gold-ink' : 'border-line bg-surface text-ink-2 hover:bg-surface-2'}`}>
                {b.logo && <img src={b.logo} alt="" className="size-6 rounded bg-white object-contain" />}{b.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
