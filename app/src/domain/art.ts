/** Which drawing stands in for a product that has no photo, read from its sub-category and name. */
export type ArtKind =
  | 'elbow90' | 'elbow45' | 'streetElbow' | 'tee' | 'redTee' | 'coupling' | 'redCoupling' | 'cap' | 'plug'
  | 'bushing' | 'hexNipple' | 'redHexNipple' | 'kingNipple' | 'hoseMender' | 'pipeNipple' | 'closeNipple' | 'groovedNipple'
  | 'sleeve' | 'reducer' | 'eccReducer' | 'union' | 'flange' | 'blindFlange' | 'weldNeck' | 'spadeBlind' | 'ring' | 'stubEnd'
  | 'ballValve' | 'gateValve' | 'globeValve' | 'checkValve' | 'butterfly' | 'footValve' | 'strainer' | 'smallValve' | 'tap'
  | 'olet' | 'boss' | 'hoseClamp' | 'uBolt' | 'cClamp' | 'clamp' | 'hanger' | 'rubberClamp' | 'bandCoupling'
  | 'maleAdapter' | 'femaleAdapter' | 'gauge' | 'expansion' | 'nut' | 'bolt' | 'plate' | 'disc' | 'tape' | 'spray' | 'can'
  | 'hose' | 'drill' | 'rod' | 'blade' | 'level' | 'sheet' | 'box';

// First match wins, so the narrower words come before the wider ones.
const RULES: [RegExp, ArtKind][] = [
  [/WELD ?NECK|WNRF/, 'weldNeck'],
  [/SPADE|SPECTACLE/, 'spadeBlind'],
  [/BLIND|BLDRF/, 'blindFlange'],
  [/STUB END/, 'stubEnd'],
  [/FLANGE|SORF|SWRF|THRD RF/, 'flange'],
  [/GASKET|O RING|^RING/, 'ring'],
  [/BALL VALVE/, 'ballValve'],
  [/GATE VALVE/, 'gateValve'],
  [/GLOBE|NEEDLE|REGULATING|ANGLE VALVE|PEACOCK/, 'globeValve'],
  [/CHECK VALVE|NRV/, 'checkValve'],
  [/BUTTERFLY/, 'butterfly'],
  [/FOOT VALVE/, 'footValve'],
  [/STRAINER/, 'strainer'],
  [/AIR VENT|RELIEF|FLOAT VALVE/, 'smallValve'],
  [/\bTAP\b|BIB/, 'tap'],
  [/STREET ELBOW/, 'streetElbow'],
  [/COMPRESSION ELBOW|ELBOW.*45|45.*ELBOW/, 'elbow45'],
  [/ELBOW/, 'elbow90'],
  [/RED(UCER|UCING)? TEE/, 'redTee'],
  [/TEE/, 'tee'],
  [/OLET/, 'olet'],
  [/WELDING BOSS/, 'boss'],
  [/RED(UCER|UCING)? HEX NIPPLE/, 'redHexNipple'],
  [/KING NIPPLE/, 'kingNipple'],
  [/HOSE MENDER/, 'hoseMender'],
  [/HEX NIPPLE/, 'hexNipple'],
  [/SWAGE|CON(C|CENTRIC)? REDUCER/, 'reducer'],
  [/ECC(ENTRIC)? REDUCER/, 'eccReducer'],
  [/CLOSE NIPPLE/, 'closeNipple'],
  [/GROOVED NIPPLE/, 'groovedNipple'],
  [/NIPPLE/, 'pipeNipple'],
  [/BUSH/, 'bushing'],
  [/UNION/, 'union'],
  [/VJ COUPLING|NO HUB|REPAIR COUPLING|REPAIR CLAMP/, 'bandCoupling'],
  [/RED(UCER|UCING)? COUPLING/, 'redCoupling'],
  [/COUPLING|CAMLOCK/, 'coupling'],
  [/CAP/, 'cap'],
  [/PLUG/, 'plug'],
  [/HOSE CLAMP/, 'hoseClamp'],
  [/U BOLT/, 'uBolt'],
  [/C CLAMP/, 'cClamp'],
  [/SWIVEL|HANGER/, 'hanger'],
  [/RUBBER CLAMP|INSULATION SUPPORT/, 'rubberClamp'],
  [/CLAMP/, 'clamp'],
  [/FEMALE ADAPT|HYDRAULIC/, 'femaleAdapter'],
  [/MALE ADAPT/, 'maleAdapter'],
  [/GAUGE|METER/, 'gauge'],
  [/EXPANSION/, 'expansion'],
  [/NUT/, 'nut'],
  [/SCREW|ANCHOR|FISHER|BOLT/, 'bolt'],
  [/BASE PLATE/, 'plate'],
  [/DISC/, 'disc'],
  [/TAPE/, 'tape'],
  [/SPRAY/, 'spray'],
  [/GLUE|SEALANT|GREASE|LUBRICANT|CLEANER|CEMENT/, 'can'],
  [/HOSE|GAS CONNECTION/, 'hose'],
  [/DRILL/, 'drill'],
  [/WELDING ROD|ELECTRODE/, 'rod'],
  [/HACKSAW|BLADE/, 'blade'],
  [/LEVEL/, 'level'],
  [/SAND ?PAPER/, 'sheet'],
  [/SLEEVE|PIPE/, 'sleeve'],
];

export function artKind(p: { name?: string | null; sub_type?: string | null }): ArtKind {
  for (const text of [p.sub_type, p.name]) {
    const t = (text || '').toUpperCase();
    if (t) for (const [re, kind] of RULES) if (re.test(t)) return kind;
  }
  return 'box';
}
