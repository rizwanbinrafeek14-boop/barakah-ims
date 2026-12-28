import { describe, expect, it } from 'vitest';
import { artKind } from './art';

describe('artKind', () => {
  it('reads the sub-category first, narrow words before wide ones', () => {
    const cases: [string, string][] = [
      ['RED HEX NIPPLE', 'redHexNipple'], ['HEX NIPPLE', 'hexNipple'], ['PIPE NIPPLE', 'pipeNipple'],
      ['BMI ELBOW 150 45° NPT', 'elbow45'], ['ELBOW 90°', 'elbow90'], ['STREET ELBOW', 'streetElbow'],
      ['RED TEE', 'redTee'], ['EQUAL TEE', 'tee'], ['SOCKOLET COUPLING', 'olet'], ['RED COUPLING', 'redCoupling'],
      ['FLANGE - WELD NECK', 'weldNeck'], ['CS BLDRF CLASS 600', 'blindFlange'], ['SS SORF CLASS 150', 'flange'],
      ['TEFLON TAPE', 'tape'], ['GARDEN TAP', 'tap'], ['T BOLT CLAMP', 'clamp'], ['U BOLT', 'uBolt'],
      ['SWAGE NIPPLE', 'reducer'], ['ECC REDUCER', 'eccReducer'], ['BALL VALVE', 'ballValve'], ['FEMALE ADAPTER', 'femaleAdapter'], ['MALE ADAPTER', 'maleAdapter'], ['FLUSH TANK', 'box'],
    ];
    for (const [sub, kind] of cases) expect(artKind({ sub_type: sub }), sub).toBe(kind);
  });
  it('falls back to the name when there is no sub-category', () => {
    expect(artKind({ sub_type: null, name: 'GI UNION 1/2"' })).toBe('union');
  });
});
