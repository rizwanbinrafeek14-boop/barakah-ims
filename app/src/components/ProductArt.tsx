import { useId, type ReactNode } from 'react';
import { artKind, type ArtKind } from '@/domain/art';

/** Metal or plastic colours: light, mid, dark, outline. */
const FINISH: Record<string, [string, string, string, string]> = {
  CS: ['#9aa1a9', '#5a6068', '#2b2f35', '#1b1e22'],
  GI: ['#f4f6f7', '#c3c9cf', '#868e96', '#5c636a'],
  SS: ['#ffffff', '#d5dade', '#949ba3', '#646b73'],
  BMI: ['#777b81', '#3b3e43', '#1a1c1f', '#0d0e10'],
  BRASS: ['#fdf0b8', '#d9ac45', '#92691a', '#5e430f'],
  BRONZE: ['#f3d3a0', '#b9803c', '#7a4f1c', '#4d3110'],
  COPPER: ['#f9cdae', '#c97638', '#7d4017', '#4f280e'],
  PVC: ['#ffffff', '#e3e6e9', '#aeb4ba', '#7d848b'],
  CPVC: ['#fbf3df', '#e7d3a3', '#b39762', '#7f6a40'],
  PPR: ['#f7fbf7', '#d8e6d8', '#9fb39f', '#6c806c'],
  HDPE: ['#5d6166', '#2e3135', '#151719', '#08090a'],
};
const RED = '#c62828';
const RUBBER = '#26282b';

function finishOf(material: string | null | undefined, name: string) {
  const m = (material || '').toUpperCase();
  return FINISH[m] || FINISH[Object.keys(FINISH).find((k) => name.toUpperCase().startsWith(k + ' ')) || 'CS'];
}

/** A drawing of what the product looks like, coloured by its material: shown wherever it has no photo yet. */
export function ProductArt({ p, className }: { p: { name?: string | null; sub_type?: string | null; material?: string | null }; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [hi, mid, lo, line] = finishOf(p.material, p.name || '');
  const c = { hi, mid, lo, line, v: `url(#v${id})`, h: `url(#h${id})`, r: `url(#r${id})` };
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        {/* v: a pipe lying flat, lit from above. h: a pipe standing up. r: a round face. */}
        <linearGradient id={`v${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={mid} /><stop offset=".3" stopColor={hi} /><stop offset="1" stopColor={lo} /></linearGradient>
        <linearGradient id={`h${id}`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor={mid} /><stop offset=".3" stopColor={hi} /><stop offset="1" stopColor={lo} /></linearGradient>
        <radialGradient id={`r${id}`} cx=".35" cy=".3" r=".8"><stop offset="0" stopColor={hi} /><stop offset=".6" stopColor={mid} /><stop offset="1" stopColor={lo} /></radialGradient>
      </defs>
      {draw(artKind(p), c)}
    </svg>
  );
}

type C = { hi: string; mid: string; lo: string; line: string; v: string; h: string; r: string };

function draw(kind: ArtKind, c: C): ReactNode {
  const sw = { stroke: c.line, strokeWidth: 0.8 };
  /** A bent or straight run of pipe drawn along a path, shaded as a round tube. */
  const tube = (d: string, w: number) => (
    <g fill="none" strokeLinejoin="round">
      <path d={d} stroke={c.line} strokeWidth={w + 1.4} />
      <path d={d} stroke={c.lo} strokeWidth={w} />
      <path d={d} stroke={c.mid} strokeWidth={w * 0.72} />
      <path d={d} stroke={c.hi} strokeWidth={w * 0.24} opacity={0.85} />
    </g>
  );
  const box = (x: number, y: number, w: number, h: number, up = false, rx = 1) => <rect x={x} y={y} width={w} height={h} rx={rx} fill={up ? c.h : c.v} {...sw} />;
  /** Male thread: a run of fine ridges. */
  const thread = (x: number, y: number, w: number, h: number, up = false) => (
    <g>
      {box(x, y, w, h, up, 0.5)}
      {Array.from({ length: Math.floor((up ? h : w) / 2.2) }, (_, i) => up
        ? <line key={i} x1={x} x2={x + w} y1={y + 1.2 + i * 2.2} y2={y + 1.2 + i * 2.2} stroke={c.lo} strokeWidth={0.7} />
        : <line key={i} y1={y} y2={y + h} x1={x + 1.2 + i * 2.2} x2={x + 1.2 + i * 2.2} stroke={c.lo} strokeWidth={0.7} />)}
    </g>
  );
  /** A hex seen from the side: three faces. */
  const hex = (x: number, y: number, w: number, h: number) => (
    <g>{box(x, y, w, h, false, 0.5)}<line x1={x} x2={x + w} y1={y + h / 4} y2={y + h / 4} {...sw} /><line x1={x} x2={x + w} y1={y + (3 * h) / 4} y2={y + (3 * h) / 4} {...sw} /></g>
  );
  const bolts = (cx: number, cy: number, r: number, n: number, size: number) =>
    Array.from({ length: n }, (_, i) => { const a = (Math.PI * 2 * i) / n + Math.PI / n; return <circle key={i} cx={cx + r * Math.cos(a)} cy={cy + r * Math.sin(a)} r={size} fill={c.line} />; });
  const wheel = (cx: number, cy: number, rx: number) => (
    <g><ellipse cx={cx} cy={cy} rx={rx} ry={rx / 3.2} fill="none" stroke={RED} strokeWidth={2.6} /><line x1={cx - rx} x2={cx + rx} y1={cy} y2={cy} stroke={RED} strokeWidth={1.4} /><circle cx={cx} cy={cy} r={2} fill={RED} /></g>
  );
  const barbs = (x: number, n: number, dir = 1) => Array.from({ length: n }, (_, i) => {
    const a = x + dir * i * 7, b = a + dir * 7;
    return <polygon key={i} points={`${a},26 ${b},24 ${b},40 ${a},38`} fill={c.v} {...sw} />;
  });
  const flangeFace = (bore: boolean) => (
    <g>
      <circle cx={32} cy={32} r={27} fill={c.r} {...sw} />
      <circle cx={32} cy={32} r={16} fill="none" stroke={c.lo} strokeWidth={1} />
      {bolts(32, 32, 21.5, 8, 2.6)}
      {bore && <circle cx={32} cy={32} r={9} fill={c.line} />}
      {bore && <circle cx={32} cy={32} r={9} fill="none" stroke={c.lo} strokeWidth={1.4} />}
    </g>
  );

  switch (kind) {
    case 'elbow90': return <>{tube('M10 24 H24 A16 16 0 0 1 40 40 V54', 15)}{box(5, 15, 7, 18)}{box(31, 51, 18, 7, true)}</>;
    case 'streetElbow': return <>{tube('M12 24 H24 A16 16 0 0 1 40 40 V48', 15)}{box(6, 15, 7, 18)}{thread(34, 46, 12, 13, true)}</>;
    case 'elbow45': return <>{tube('M10 42 H18 Q26 42 31 37 L43 25', 15)}{box(4, 33, 7, 18)}<g transform="rotate(-45 45 23)">{box(42, 14, 7, 18)}</g></>;
    case 'tee': return <>{tube('M32 30 V52', 15)}{tube('M9 26 H55', 15)}{box(4, 17, 7, 18)}{box(53, 17, 7, 18)}{box(23, 50, 18, 7, true)}</>;
    case 'redTee': return <>{tube('M32 30 V52', 10)}{tube('M9 26 H55', 15)}{box(4, 17, 7, 18)}{box(53, 17, 7, 18)}{box(25, 50, 14, 6, true)}</>;
    case 'coupling': return <>{box(13, 21, 38, 22, false, 2)}{box(10, 19, 7, 26)}{box(47, 19, 7, 26)}</>;
    case 'redCoupling': return <>{box(8, 18, 20, 28, false, 2)}<path d="M28 19 L38 24 V40 L28 45 Z" fill={c.v} {...sw} />{box(38, 23, 18, 18, false, 2)}{box(6, 17, 6, 30)}{box(52, 22, 6, 20)}</>;
    case 'cap': return <>{box(16, 20, 22, 24)}<path d="M38 20 Q52 20 52 32 Q52 44 38 44 Z" fill={c.v} {...sw} />{box(13, 18, 7, 28)}</>;
    case 'plug': return <>{thread(8, 23, 28, 18)}{box(36, 18, 8, 28)}{box(44, 21, 12, 22)}<line x1={44} x2={56} y1={32} y2={32} {...sw} /></>;
    case 'bushing': return <>{hex(8, 15, 16, 34)}{thread(24, 23, 30, 18)}<ellipse cx={8} cy={32} rx={1.6} ry={9} fill={c.line} /></>;
    case 'hexNipple': return <>{thread(5, 23, 21, 18)}{hex(26, 16, 12, 32)}{thread(38, 23, 21, 18)}</>;
    case 'redHexNipple': return <>{thread(5, 21, 21, 22)}{hex(26, 15, 12, 34)}{thread(38, 25, 21, 14)}</>;
    case 'kingNipple': return <>{thread(4, 23, 18, 18)}{hex(22, 16, 12, 32)}{barbs(34, 3)}</>;
    case 'hoseMender': return <>{barbs(4, 3)}{box(25, 24, 14, 16)}{barbs(60, 3, -1)}</>;
    case 'pipeNipple': return <>{thread(3, 24, 14, 16)}{box(17, 24, 30, 16, false, 0)}{thread(47, 24, 14, 16)}</>;
    case 'closeNipple': return thread(14, 23, 36, 18);
    case 'groovedNipple': return <>{box(3, 22, 58, 20, false, 0)}<rect x={10} y={22} width={2.5} height={20} fill={c.line} /><rect x={51.5} y={22} width={2.5} height={20} fill={c.line} /></>;
    case 'sleeve': return box(4, 21, 56, 22, false, 0);
    case 'reducer': return <>{box(3, 17, 19, 30, false, 0)}<path d="M22 17 L40 25 V39 L22 47 Z" fill={c.v} {...sw} />{box(40, 25, 21, 14, false, 0)}</>;
    case 'eccReducer': return <>{box(3, 17, 19, 30, false, 0)}<path d="M22 17 L40 31 V47 L22 47 Z" fill={c.v} {...sw} />{box(40, 31, 21, 16, false, 0)}</>;
    case 'union': return <>{box(4, 23, 14, 18)}{hex(18, 14, 22, 36)}{box(40, 20, 6, 24)}{box(46, 23, 14, 18)}</>;
    case 'flange': return flangeFace(true);
    case 'blindFlange': return flangeFace(false);
    case 'weldNeck': return <>{box(5, 16, 5, 32, true, 0.5)}{box(10, 5, 10, 54, true, 1)}<path d="M20 13 L42 24 V40 L20 51 Z" fill={c.v} {...sw} />{box(42, 24, 18, 16, false, 0)}</>;
    case 'stubEnd': return <>{box(8, 10, 6, 44, true)}{box(14, 22, 46, 20, false, 0)}</>;
    case 'spadeBlind': return <>{box(28, 3, 8, 18, true)}<circle cx={32} cy={38} r={22} fill={c.r} {...sw} /><circle cx={32} cy={38} r={13} fill="none" stroke={c.lo} /></>;
    case 'ring': return <><circle cx={32} cy={32} r={24} fill="none" stroke={RUBBER} strokeWidth={9} /><circle cx={32} cy={32} r={24} fill="none" stroke="#4a4d52" strokeWidth={2} /></>;
    case 'ballValve': return <>{hex(3, 24, 13, 22)}{box(15, 20, 34, 30, false, 9)}{hex(48, 24, 13, 22)}{box(29, 11, 6, 10, true, 0.5)}<rect x={8} y={5} width={34} height={7} rx={3.5} fill={RED} stroke="#7f1d1d" strokeWidth={0.8} /><circle cx={32} cy={8.5} r={2.2} fill={c.mid} {...sw} /></>;
    case 'gateValve': return <>{box(3, 36, 13, 16)}{box(48, 36, 13, 16)}<ellipse cx={32} cy={44} rx={17} ry={13} fill={c.r} {...sw} />{box(24, 20, 16, 13, true)}<rect x={30.8} y={7} width={2.4} height={14} fill={c.lo} />{wheel(32, 8, 15)}</>;
    case 'globeValve': return <>{box(3, 36, 13, 16)}{box(48, 36, 13, 16)}<circle cx={32} cy={44} r={15} fill={c.r} {...sw} /><path d="M24 31 L27 19 H37 L40 31 Z" fill={c.h} {...sw} /><rect x={30.8} y={8} width={2.4} height={12} fill={c.lo} />{wheel(32, 9, 13)}</>;
    case 'checkValve': return <>{box(3, 30, 13, 18)}{box(15, 24, 34, 28, false, 6)}{box(48, 30, 13, 18)}{box(19, 15, 26, 10, false, 1.5)}{bolts(32, 20, 9, 4, 1.3)}<path d="M23 38 H39 M35 34 L40 38 L35 42" fill="none" stroke={c.hi} strokeWidth={2} strokeLinecap="round" /></>;
    case 'butterfly': return <>{box(28, 12, 8, 14, true, 0.5)}<rect x={10} y={5} width={40} height={7} rx={3.5} fill={RED} stroke="#7f1d1d" strokeWidth={0.8} /><circle cx={32} cy={43} r={19} fill={c.r} {...sw} /><circle cx={32} cy={43} r={13} fill={RUBBER} /><ellipse cx={32} cy={43} rx={3.5} ry={12.5} fill={c.mid} {...sw} /></>;
    case 'footValve': return <>{thread(24, 3, 16, 11, true)}{box(18, 14, 28, 16, true, 3)}{box(20, 30, 24, 30, true, 2)}{[35, 40, 45, 50, 55].map((y) => <line key={y} x1={22} x2={42} y1={y} y2={y} stroke={c.line} strokeWidth={1.6} />)}</>;
    case 'strainer': return <>{tube('M30 34 L45 52', 13)}<g transform="rotate(-50 47 54)">{box(38, 50, 18, 7, true)}</g>{box(4, 18, 56, 18, false, 3)}{box(3, 16, 6, 22)}{box(55, 16, 6, 22)}</>;
    case 'smallValve': return <>{thread(26, 48, 12, 13, true)}{box(20, 28, 24, 21, true, 4)}<path d="M24 28 Q24 12 32 12 Q40 12 40 28 Z" fill={c.h} {...sw} /><circle cx={32} cy={9} r={3} fill={RED} /></>;
    case 'tap': return <>{thread(4, 26, 12, 14)}{box(16, 22, 30, 22, false, 6)}{box(40, 36, 9, 20, true)}{box(28, 12, 6, 11, true, 0.5)}<rect x={18} y={6} width={26} height={7} rx={3.5} fill={RED} /></>;
    case 'olet': return <>{tube('M1 54 H63', 14)}<path d="M13 49 Q32 44 51 49 L43 19 H21 Z" fill={c.h} {...sw} /><ellipse cx={32} cy={19} rx={11} ry={3} fill={c.line} /></>;
    case 'boss': return <>{tube('M1 54 H63', 14)}{box(20, 14, 24, 35, true, 1)}<ellipse cx={32} cy={14} rx={12} ry={3} fill={c.mid} {...sw} /><ellipse cx={32} cy={14} rx={6} ry={1.6} fill={c.line} /></>;
    case 'hoseClamp': return <><circle cx={32} cy={36} r={21} fill="none" stroke={c.lo} strokeWidth={6} /><circle cx={32} cy={36} r={21} fill="none" stroke={c.hi} strokeWidth={2.4} />{box(22, 6, 18, 13, false, 2)}{thread(40, 9, 8, 7)}<circle cx={51} cy={12.5} r={4} fill={c.v} {...sw} /></>;
    case 'uBolt': return <>{tube('M18 6 V34 A14 14 0 0 0 46 34 V6', 5)}{box(6, 18, 52, 5, false, 0.5)}{hex(13, 12, 10, 6)}{hex(41, 12, 10, 6)}</>;
    case 'cClamp': return <>{tube('M46 10 H18 V54 H46', 9)}{thread(40, 15, 6, 30, true)}<circle cx={43} cy={48} r={3} fill={c.mid} {...sw} /></>;
    case 'clamp': return <><circle cx={32} cy={38} r={18} fill="none" stroke={c.lo} strokeWidth={5} /><circle cx={32} cy={38} r={18} fill="none" stroke={c.hi} strokeWidth={1.6} />{box(9, 16, 16, 6)}{box(39, 16, 16, 6)}{thread(14, 6, 4, 22, true)}{thread(46, 6, 4, 22, true)}</>;
    case 'hanger': return <>{thread(30, 2, 4, 18, true)}{hex(27, 14, 10, 6)}<path d="M20 22 H44 L44 26 H20 Z" fill={c.v} {...sw} /><circle cx={32} cy={42} r={17} fill="none" stroke={c.lo} strokeWidth={5} /><circle cx={32} cy={42} r={17} fill="none" stroke={c.hi} strokeWidth={1.6} /></>;
    case 'rubberClamp': return <><circle cx={32} cy={38} r={18} fill="none" stroke={c.lo} strokeWidth={5} /><circle cx={32} cy={38} r={14} fill="none" stroke={RUBBER} strokeWidth={4} />{box(9, 16, 16, 6)}{box(39, 16, 16, 6)}{thread(14, 6, 4, 22, true)}{thread(46, 6, 4, 22, true)}</>;
    case 'bandCoupling': return <>{box(6, 18, 52, 30, false, 3)}{[14, 26, 38, 50].map((x) => <g key={x}>{box(x - 2, 10, 4, 10, true, 0.5)}{hex(x - 4, 8, 8, 4)}</g>)}<rect x={6} y={30} width={52} height={2} fill={c.lo} /></>;
    case 'maleAdapter': return <>{box(4, 19, 22, 26, false, 2)}{hex(26, 17, 10, 30)}{thread(36, 24, 23, 16)}</>;
    case 'femaleAdapter': return <>{box(4, 21, 24, 22, false, 2)}{hex(28, 14, 28, 36)}</>;
    case 'gauge': return <>{thread(28, 50, 8, 12, true)}{hex(25, 44, 14, 7)}<circle cx={32} cy={24} r={21} fill={c.r} {...sw} /><circle cx={32} cy={24} r={17} fill="#fff" stroke={c.lo} />{Array.from({ length: 9 }, (_, i) => { const a = Math.PI * (0.75 + (i * 1.5) / 8); return <line key={i} x1={32 + 14 * Math.cos(a)} y1={24 + 14 * Math.sin(a)} x2={32 + 16 * Math.cos(a)} y2={24 + 16 * Math.sin(a)} stroke="#333" strokeWidth={1} />; })}<line x1={32} y1={24} x2={42} y2={16} stroke={RED} strokeWidth={1.6} strokeLinecap="round" /><circle cx={32} cy={24} r={1.8} fill="#333" /></>;
    case 'expansion': return <>{[14, 26, 38].map((x) => <rect key={x} x={x} y={14} width={12} height={36} rx={6} fill={RUBBER} stroke="#000" strokeWidth={0.8} />)}{box(6, 6, 8, 52, true)}{box(50, 6, 8, 52, true)}</>;
    case 'nut': return <><polygon points="32,8 53,20 53,44 32,56 11,44 11,20" fill={c.r} {...sw} /><circle cx={32} cy={32} r={17} fill="none" stroke={c.lo} /><circle cx={32} cy={32} r={9} fill={c.line} /></>;
    case 'bolt': return <>{hex(4, 18, 11, 28)}{box(15, 26, 14, 12, false, 0)}{thread(29, 26, 31, 12)}</>;
    case 'plate': return <><rect x={8} y={8} width={48} height={48} rx={2} fill={c.r} {...sw} />{[[16, 16], [48, 16], [16, 48], [48, 48]].map(([x, y]) => <circle key={x + y * 99} cx={x} cy={y} r={3} fill={c.line} />)}</>;
    case 'disc': return <><circle cx={32} cy={32} r={27} fill="#3f4146" stroke="#1a1b1e" /><circle cx={32} cy={32} r={13} fill="#1f5fb4" /><circle cx={32} cy={32} r={5} fill="#d5dade" stroke="#555" /></>;
    case 'tape': return <><circle cx={32} cy={32} r={24} fill="#f4f4f2" stroke="#b9bcc0" /><circle cx={32} cy={32} r={18} fill="none" stroke="#e1e3e5" /><circle cx={32} cy={32} r={11} fill="#c79a5b" stroke="#8f6a37" /><circle cx={32} cy={32} r={8} fill="#fff" stroke="#8f6a37" /></>;
    case 'spray': return <><rect x={26} y={4} width={12} height={10} rx={2} fill={RED} /><rect x={20} y={14} width={24} height={46} rx={4} fill="#c9ced3" stroke="#555" /><rect x={20} y={26} width={24} height={20} fill={RED} /></>;
    case 'can': return <><ellipse cx={32} cy={14} rx={16} ry={4} fill="#c9ced3" stroke="#555" /><rect x={16} y={14} width={32} height={42} fill="#d5dade" stroke="#555" /><rect x={16} y={24} width={32} height={20} fill="#1f5fb4" /><ellipse cx={32} cy={56} rx={16} ry={4} fill="#aab1b8" stroke="#555" /></>;
    case 'hose': return <>{[24, 18, 12].map((r) => <circle key={r} cx={32} cy={32} r={r} fill="none" stroke="#2f6f3e" strokeWidth={5} />)}<circle cx={32} cy={32} r={24} fill="none" stroke="#4f9a60" strokeWidth={1.5} /></>;
    case 'drill': return <g transform="rotate(-35 32 32)">{box(4, 28, 22, 8, false, 0)}<rect x={26} y={28} width={32} height={8} fill={c.v} {...sw} />{[30, 36, 42, 48, 54].map((x) => <line key={x} x1={x} y1={28} x2={x + 4} y2={36} stroke={c.line} strokeWidth={1.2} />)}<path d="M58 28 L62 32 L58 36 Z" fill={c.lo} /></g>;
    case 'rod': return <>{[22, 30, 38].map((y) => <g key={y} transform={`rotate(-25 32 ${y})`}><rect x={6} y={y - 2} width={44} height={4} fill="#a1662f" /><rect x={50} y={y - 1.5} width={10} height={3} fill={c.mid} /></g>)}</>;
    case 'blade': return <><rect x={4} y={26} width={56} height={10} fill="#2f6fb8" stroke="#1d4f8a" /><path d={`M4 36 ${Array.from({ length: 18 }, (_, i) => `L${5.5 + i * 3.1} 39 L${7 + i * 3.1} 36`).join(' ')}`} fill="#cfd5db" /><circle cx={8} cy={31} r={1.6} fill="#fff" /><circle cx={56} cy={31} r={1.6} fill="#fff" /></>;
    case 'level': return <><rect x={3} y={24} width={58} height={16} rx={2} fill="#f2c230" stroke="#9a7a10" /><rect x={25} y={27} width={14} height={10} rx={5} fill="#b8f0a8" stroke="#5a8a4a" /><circle cx={33} cy={32} r={2.5} fill="#fff" /></>;
    case 'sheet': return <><rect x={10} y={8} width={44} height={48} fill="#b98a53" stroke="#7d5a30" /><rect x={14} y={12} width={36} height={40} fill="#c79a63" /></>;
    case 'box': return <><path d="M32 8 L54 18 V46 L32 56 L10 46 V18 Z" fill="#d6b37a" stroke="#8f6a37" /><path d="M10 18 L32 28 L54 18 M32 28 V56" fill="none" stroke="#8f6a37" /><path d="M21 13 L43 23 V30" fill="none" stroke="#efe0c0" strokeWidth={2} /></>;
  }
}
