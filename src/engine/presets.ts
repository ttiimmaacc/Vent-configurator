import { DEFAULT_PARAMS } from './params';
import type { Params } from './types';

export interface Preset {
  name: string;
  params: Params;
}

/** Each built-in lists only what differs from the defaults. */
const preset = (name: string, over: Partial<Params>): Preset => ({ name, params: { ...DEFAULT_PARAMS, ...over } });

/** 314 × 107 opening, 18 mm thick, flat 8 mm slats with routed housings and dowelled corners. */
const FLAT_SLAT_DOWELLED: Partial<Params> = {
  openingWidth: 314,
  openingHeight: 107,
  overlap: 18,
  thickness: 18,
  stileWidth: 30,
  railWidth: 28,
  sections: 1,
  joinery: 'dowel',
  dowelDiameter: 4,
  louvreThickness: 8,
  louvreAngle: 0,
  louvrePitch: 14,
  housingDepth: 5,
  endClearance: 1,
  locatingRebate: true,
  rebateDepth: 6,
  fitClearance: 1,
  stockThickness: 38,
  stockWidth: 77,
  endTrim: 0,
};

/** Presets that ship with the app. Presets a user saves stay in their own browser. */
export const BUILT_IN_PRESETS: Preset[] = [
  preset('Flat Slat Mitred', {
    openingWidth: 300,
    openingHeight: 300,
    thickness: 18,
    sections: 1,
    joinery: 'mitre',
    dowelDiameter: 10,
    louvreThickness: 8,
    louvreAngle: 0,
    louvrePitch: 18,
    housingDepth: 2,
    endClearance: 10,
    locatingRebate: true,
    rebateDepth: 12,
    fitClearance: 0,
    stockThickness: 18,
    stockWidth: 70,
  }),
  preset('Flat Slat Dowelled', FLAT_SLAT_DOWELLED),
  preset('Flat Slat Stepped', { ...FLAT_SLAT_DOWELLED, louvreJoint: 'stepped', stepWidth: 5, stepDepth: 5, stepFace: 'back' }),
];
