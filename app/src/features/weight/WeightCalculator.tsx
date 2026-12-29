import { useState } from 'react';
import { Card, Field, Input, PageHeader, Select } from '@/components/ui';
import { DENSITIES, kgPerMetre, PIPE_SCHEDULES, PIPES, SHAPES } from '@/domain/steelWeight';
import { cn } from '@/lib/utils';

const fmt = (n: number | null) => (n == null ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: 2 }));

export default function WeightCalculator() {
  const [shapeKey, setShapeKey] = useState('pipe');
  const [dims, setDims] = useState<Record<string, string>>({});
  const [size, setSize] = useState('');
  const [nps, setNps] = useState('');
  const [sch, setSch] = useState('');
  const [density, setDensity] = useState(DENSITIES['Carbon steel']);
  const [length, setLength] = useState('6');
  const [pieces, setPieces] = useState('1');

  const shape = SHAPES.find((s) => s.key === shapeKey)!;
  const pickShape = (key: string) => { setShapeKey(key); setDims({}); setSize(''); setNps(''); setSch(''); };
  const pickPipe = (n: string, s: string) => {
    setNps(n); setSch(s);
    const pipe = PIPES[n];
    if (pipe) setDims((d) => ({ od: String(pipe[0]), t: s ? String(pipe[PIPE_SCHEDULES.indexOf(s) + 1]) : d.t ?? '' }));
  };
  const setDim = (key: string, v: string) => { setDims((d) => ({ ...d, [key]: v })); setNps(''); setSch(''); };

  const nums = Object.fromEntries(Object.entries(dims).map(([k, v]) => [k, Number(v)]));
  const perMetre = kgPerMetre(shape, nums, size, density);
  const perPiece = perMetre != null && Number(length) > 0 ? perMetre * Number(length) : null;
  const total = perPiece != null && Number(pieces) > 0 ? perPiece * Number(pieces) : null;
  const impossible = perMetre == null && !!shape.dims?.every((d) => dims[d.key]);

  const num = (value: string, onChange: (v: string) => void, step = 'any') => (
    <Input type="number" inputMode="decimal" min="0" step={step} value={value} onChange={(e) => onChange(e.target.value)} />
  );

  return (
    <div>
      <PageHeader title="Weight Calculator" subtitle="Weight of pipes, plates, bars, angles, channels and beams" />
      <div className="grid items-start gap-4 lg:grid-cols-[320px_1fr]">
        <Card className="hidden p-2 lg:block">
          {SHAPES.map((s) => (
            <button key={s.key} type="button" aria-pressed={s.key === shapeKey} onClick={() => pickShape(s.key)}
              className={cn('block w-full rounded-xl px-3 py-2 text-start text-sm transition', s.key === shapeKey ? 'bg-gold-soft font-semibold text-gold-ink' : 'text-ink-2 hover:bg-surface-2')}>
              {s.label}
            </button>
          ))}
        </Card>
        <Card className="p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Shape" className="sm:col-span-2 lg:hidden">
              <Select value={shapeKey} onChange={(e) => pickShape(e.target.value)}>
                {SHAPES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </Select>
            </Field>
            {shapeKey === 'pipe' && (
              <>
                <Field label="Pipe size" hint="Or type the diameter and wall below">
                  <Select value={nps} onChange={(e) => pickPipe(e.target.value, sch)}>
                    <option value="">Choose…</option>
                    {Object.keys(PIPES).map((n) => <option key={n}>{n}</option>)}
                  </Select>
                </Field>
                <Field label="Schedule">
                  <Select value={sch} onChange={(e) => pickPipe(nps, e.target.value)}>
                    <option value="">Choose…</option>
                    {PIPE_SCHEDULES.map((s) => <option key={s} value={s}>SCH {s}</option>)}
                  </Select>
                </Field>
              </>
            )}
            {shape.sizes && (
              <Field label="Size">
                <Select value={size} onChange={(e) => setSize(e.target.value)}>
                  <option value="">Choose…</option>
                  {Object.keys(shape.sizes).sort((a, b) => Number(a) - Number(b)).map((s) => <option key={s}>{s}</option>)}
                </Select>
              </Field>
            )}
            {shape.dims?.map((d) => <Field key={d.key} label={d.label}>{num(dims[d.key] ?? '', (v) => setDim(d.key, v))}</Field>)}
            <Field label="Material">
              <Select value={density} onChange={(e) => setDensity(Number(e.target.value))}>
                {Object.entries(DENSITIES).map(([name, d]) => <option key={name} value={d}>{name}</option>)}
              </Select>
            </Field>
            <Field label="Length of one piece (m)">{num(length, setLength)}</Field>
            <Field label="Pieces">{num(pieces, setPieces, '1')}</Field>
          </div>
          {impossible && <p role="alert" className="mt-4 text-sm text-bad">These dimensions are not possible. Check the thickness.</p>}
          <dl aria-live="polite" className="mt-5 grid grid-cols-2 gap-4 border-t border-line pt-5 sm:grid-cols-3">
            <div><dt className="text-xs text-muted">Per metre</dt><dd className="text-lg font-semibold text-ink">{fmt(perMetre)} kg</dd></div>
            <div><dt className="text-xs text-muted">Per piece</dt><dd className="text-lg font-semibold text-ink">{fmt(perPiece)} kg</dd></div>
            <div className="col-span-2 sm:col-span-1"><dt className="text-xs text-muted">Total weight</dt><dd className="text-2xl font-semibold text-gold-ink">{fmt(total)} kg</dd></div>
          </dl>
          <p className="mt-4 text-xs text-muted">Theoretical weight. Actual weight varies with mill tolerance.</p>
        </Card>
      </div>
    </div>
  );
}
