import type { Design, Pt } from './types';
import { RULES, louvreSection, r1 } from './design';
import { speciesOf } from './params';
import { box, sliceAtX } from './drawings';
import type { DDim, DShape, Drawing } from './drawings';

export interface JigPart {
  code: string;
  name: string;
  qty: number;
  l: number;
  w: number;
  t: number;
  material: string;
  note: string;
}

/** A shop-made jig or template. `name` matches the `ref` tag on the machining steps that use it. */
export interface Jig {
  name: string;
  purpose: string;
  specs: [string, string][];
  steps: string[];
  parts: JigPart[];
  drawings: Drawing[];
}

const mm = (n: number) => `${r1(n)} mm`;
const SHEET = 'MDF or birch ply';

/** Interval of a polygon crossed by the vertical line x = xc, or null. */
const span = (poly: Pt[], xc: number): [number, number] | null => {
  const iv = sliceAtX(poly, xc + 0.0137);
  return iv.length ? [iv[0][0], iv[iv.length - 1][1]] : null;
};

/** Rounded-end slot outline, centred on (cx, cy), running along x. */
function stadium(cx: number, cy: number, len: number, wid: number): Pt[] {
  const r = wid / 2;
  const a = len / 2 - r;
  const pts: Pt[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = -Math.PI / 2 + (i / 12) * Math.PI;
    pts.push([cx + a + r * Math.cos(t), cy + r * Math.sin(t)]);
  }
  for (let i = 0; i <= 12; i++) {
    const t = Math.PI / 2 + (i / 12) * Math.PI;
    pts.push([cx - a + r * Math.cos(t), cy + r * Math.sin(t)]);
  }
  return pts;
}

function housingJig(d: Design): Jig | null {
  const L = d.louvre;
  if (!L || d.params.louvreJoint === 'stepped') return null;
  const p = d.params;
  const G = d.grille;
  const sheet = p.jigSheetThickness;
  const off = Math.max(0, p.jigBushDiameter - p.jigCutterDiameter);
  const Pl = p.jigPlateLength;
  const Pw = p.jigPlateWidth;
  const mullions = d.stations[1] ? d.parts.filter((x) => x.type === 'divider').length : 0;
  const drop = mullions ? Math.min(p.stileWidth, p.dividerWidth) : p.stileWidth;
  const indexed = L.perCell > 1;
  const perEdge = d.stations[0].values.length;
  const edges = 2 + 2 * mullions;
  const stop = (G.t - L.depthProj) / 2;
  const keyLen = p.housingDepth - RULES.LOUVRE_END_FLOAT;

  // Plan, looking down on the stile edge. x runs along the stile (bottom end left), y across the edge (front face up).
  const housing = louvreSection(0, 0, L.width, L.thickness, L.angle);
  const slot = louvreSection(0, 0, L.width + off, L.thickness + off, L.angle);
  const plan: DShape[] = [
    { pts: box(-Pl / 2, -Pw / 2, Pl / 2, Pw / 2), holes: [slot], style: 'solid', closed: true },
    { pts: box(-Pl / 2, -G.t / 2, Pl / 2, G.t / 2), style: 'dashed', closed: true },
    { pts: box(-Pl / 2, G.t / 2, Pl / 2, G.t / 2 + sheet), style: 'dashed', closed: true },
    { pts: box(-Pl / 2, -G.t / 2 - sheet, Pl / 2, -G.t / 2), style: 'dashed', closed: true },
    { pts: housing, style: 'thin', closed: true },
  ];
  if (indexed) plan.push({ pts: louvreSection(-L.pitch, 0, L.width, L.thickness, L.angle), style: 'cut', closed: true });
  const planDims: DDim[] = [
    { a: -Pl / 2, b: Pl / 2, side: 'bottom', level: 1 },
    { a: -Pw / 2, b: Pw / 2, side: 'left', level: 2 },
    { a: -G.t / 2, b: G.t / 2, side: 'left', level: 1 },
  ];
  if (indexed) planDims.push({ a: -L.pitch, b: 0, side: 'top', level: 1, text: `${r1(L.pitch)} index` });

  // Enlarged detail of the slot and index offcut, same axes as the plan.
  const a = (L.angle * Math.PI) / 180;
  const along = (L.width + off) * Math.sin(a) + (L.thickness + off) * Math.cos(a);
  const reach = G.t / 2 + sheet + 3;
  const dx0 = -(indexed ? L.pitch : 0) - along / 2 - 4;
  const dx1 = along / 2 + 4;
  const detail: DShape[] = [
    { pts: [[dx0, G.t / 2], [dx1, G.t / 2]], style: 'dashed', closed: false },
    { pts: [[dx0, -G.t / 2], [dx1, -G.t / 2]], style: 'dashed', closed: false },
    { pts: box(dx0, G.t / 2, dx1, G.t / 2 + sheet), style: 'thin', closed: true },
    { pts: box(dx0, -G.t / 2 - sheet, dx1, -G.t / 2), style: 'thin', closed: true },
    { pts: slot, style: 'solid', closed: true },
    { pts: housing, style: 'thin', closed: true },
  ];
  if (indexed) detail.push({ pts: louvreSection(-L.pitch, 0, L.width, L.thickness, L.angle), style: 'cut', closed: true });
  const detailDims: DDim[] = [
    { a: -G.t / 2, b: G.t / 2, side: 'left', level: 1 },
    { a: -G.t / 2 - sheet, b: -G.t / 2, side: 'right', level: 1 },
    { a: G.t / 2, b: G.t / 2 + sheet, side: 'right', level: 1 },
  ];
  if (indexed) detailDims.push({ a: -L.pitch, b: 0, side: 'top', level: 1, text: `${r1(L.pitch)}` });

  // End section through the slot centre. x across the edge (front face right), y up from the stile edge.
  const plateGap = span(slot.map(([a, b]) => [a, b] as Pt), 0) ?? [0, 0];
  const housingGap = span(housing, 0) ?? [0, 0];
  const sec: DShape[] = [
    { pts: box(-Pw / 2, 0, plateGap[0], sheet), style: 'cut', closed: true },
    { pts: box(plateGap[1], 0, Pw / 2, sheet), style: 'cut', closed: true },
    { pts: box(G.t / 2, -drop, G.t / 2 + sheet, 0), style: 'cut', closed: true },
    { pts: box(-G.t / 2 - sheet, -drop, -G.t / 2, 0), style: 'cut', closed: true },
    { pts: box(-G.t / 2, -drop - 8, G.t / 2, 0), style: 'dashed', closed: true },
    { pts: box(housingGap[0], -p.housingDepth, housingGap[1], 0), style: 'thin', closed: true },
  ];
  const secDims: DDim[] = [
    { a: -G.t / 2 - sheet, b: -G.t / 2, side: 'bottom', level: 1 },
    { a: -G.t / 2, b: G.t / 2, side: 'bottom', level: 1 },
    { a: G.t / 2, b: G.t / 2 + sheet, side: 'bottom', level: 1 },
    { a: -Pw / 2, b: Pw / 2, side: 'bottom', level: 2 },
    { a: -drop, b: 0, side: 'left', level: 1 },
    { a: 0, b: sheet, side: 'left', level: 2 },
    { a: -p.housingDepth, b: 0, side: 'right', level: 1, text: `${r1(p.housingDepth)} deep` },
  ];

  const parts: JigPart[] = [
    { code: 'J1', name: 'Template plate', qty: 1, l: Pl, w: Pw, t: sheet, material: SHEET, note: `Slot ${r1(L.thickness + off)} × ${r1(L.width + off)} at ${L.angle}°, centred` },
    { code: 'J2', name: 'Cheek', qty: 2, l: Pl, w: drop, t: sheet, material: SHEET, note: `Glued under the plate, ${mm(G.t)} apart` },
  ];
  if (indexed)
    parts.push({ code: 'J3', name: 'Index key', qty: 1, l: keyLen, w: L.width, t: L.thickness, material: `${speciesOf(p.species).name} louvre offcut`, note: `${mm(L.pitch)} below the slot centre, same tilt` });

  return {
    name: 'Housing jig',
    purpose: `A saddle that sits over the ${mm(G.t)} edge of a stile and guides a router with a ø${r1(p.jigBushDiameter)} mm bush to cut one louvre housing at a time.`,
    specs: [
      ['Cuts', `${mm(L.thickness)} wide × ${mm(L.width)} long × ${mm(p.housingDepth)} deep`],
      ['Tilt', L.angle ? `${L.angle}° from square across the edge, front end lower` : 'Square across the edge (0°)'],
      ['Position', `Centred in the thickness, ${mm(stop)} short of each face`],
      ['Router', `ø${r1(p.jigCutterDiameter)} mm straight cutter in a ø${r1(p.jigBushDiameter)} mm bush, plunge stop at ${mm(p.housingDepth)}`],
      ['Template slot', `${r1(L.thickness + off)} × ${r1(L.width + off)} mm: the housing plus ${mm(off)} bush offset`],
      ['Housings', `${perEdge} per edge, ${edges} edges`],
    ],
    steps: [
      `Mark out the template slot on J1 at the drawn tilt and cut it with a scroll saw or by drilling and filing. Keep its edges straight and square to the face.`,
      `Glue and pin the two cheeks (J2) under the plate, ${mm(G.t)} apart and parallel to the long edge, so the jig slides over the stile with no play. Mark the front cheek FRONT.`,
      indexed
        ? `Cut one housing in a scrap of the same thickness, glue a ${mm(keyLen)} louvre offcut (J3) into it, and epoxy it under the plate ${mm(L.pitch)} below the slot centre so it seats in the last housing cut.`
        : `With one louvre per section there is no index. Align the slot centre to each station mark.`,
      `Test on offcut first: a louvre should press into the housing snugly. Set the first housing of each section from the station list${indexed ? ', then index the rest' : ''}, with FRONT on the front face of every stile.`,
      `The cutter leaves rounded ends. Square them with a chisel, or round the louvre corners to match.`,
    ],
    parts,
    drawings: [
      { key: 'jig-plan', title: 'Housing jig · plan', subtitle: `Front face up · index offcut shaded · hidden saddle dashed`, bounds: { x0: -Pl / 2, y0: -Pw / 2, x1: Pl / 2, y1: Pw / 2 }, shapes: plan, dims: planDims },
      { key: 'jig-detail', title: 'Slot detail', subtitle: `Template slot ${r1(L.thickness + off)} × ${r1(L.width + off)} at ${L.angle}° · housing inside · offcut shaded`, bounds: { x0: dx0, y0: -reach, x1: dx1, y1: reach }, shapes: detail, dims: detailDims },
      { key: 'jig-section', title: 'End section', subtitle: 'Through the slot · stile dashed', bounds: { x0: -Pw / 2, y0: -drop - 8, x1: Pw / 2, y1: sheet }, shapes: sec, dims: secDims },
    ],
  };
}

function slotTemplate(d: Design): Jig | null {
  const S = d.slot;
  if (!S || S.perCell < 1) return null;
  const p = d.params;
  const G = d.grille;
  const sheet = p.jigSheetThickness;
  const Pw = p.jigPlateWidth;
  const off = Math.max(0, p.jigBushDiameter - S.width);
  const tl = S.length + off; // template slot length
  const tw = S.width + off;
  const border = Math.max(20, (Pw - tw) / 2);
  const fence = p.stileWidth - off / 2; // fence face to template slot end
  const indexed = S.perCell > 1;
  const side = d.cells.length > 1 && p.sectionDirection === 'side';
  // x along the slot, from the fence face. y across the panel, slot centre at 0.
  const ts0 = fence;
  const x0 = -sheet;
  const x1 = ts0 + tl + border;
  const cut0 = p.stileWidth;
  const cut1 = cut0 + S.length;
  const keyLen = S.length - S.width;
  const keyH = Math.min(S.width, G.t);

  const plan: DShape[] = [
    { pts: box(x0, -Pw / 2, x1, Pw / 2), holes: [stadium(ts0 + tl / 2, 0, tl, tw)], style: 'solid', closed: true },
    { pts: box(x0, -Pw / 2, 0, Pw / 2), style: 'dashed', closed: true },
    { pts: stadium((cut0 + cut1) / 2, 0, S.length, S.width), style: 'thin', closed: true },
  ];
  if (indexed) plan.push({ pts: box((cut0 + cut1) / 2 - keyLen / 2, -S.pitch - S.width / 2, (cut0 + cut1) / 2 + keyLen / 2, -S.pitch + S.width / 2), style: 'cut', closed: true });
  const planDims: DDim[] = [
    { a: 0, b: cut0, side: 'bottom', level: 1 },
    { a: cut0, b: cut1, side: 'bottom', level: 1 },
    { a: x0, b: x1, side: 'bottom', level: 2 },
    { a: -Pw / 2, b: Pw / 2, side: 'left', level: 1 },
  ];
  if (indexed) planDims.push({ a: -S.pitch, b: 0, side: 'right', level: 1, text: `${r1(S.pitch)} index` });

  const sec: DShape[] = [
    { pts: box(x0, 0, ts0, sheet), style: 'cut', closed: true },
    { pts: box(ts0 + tl, 0, x1, sheet), style: 'cut', closed: true },
    { pts: box(x0, -G.t, 0, 0), style: 'cut', closed: true },
    { pts: box(0, -G.t, x1, 0), style: 'dashed', closed: true },
  ];
  const secDims: DDim[] = [
    { a: x0, b: ts0, side: 'bottom', level: 1 },
    { a: ts0, b: ts0 + tl, side: 'bottom', level: 1, text: `slot ${r1(tl)}` },
    { a: -G.t, b: 0, side: 'left', level: 1 },
    { a: 0, b: sheet, side: 'left', level: 2 },
  ];

  const parts: JigPart[] = [
    { code: 'J1', name: 'Template plate', qty: 1, l: x1 - x0, w: Pw, t: sheet, material: SHEET, note: `Slot ${r1(tw)} × ${r1(tl)}, round ends, ${mm(ts0 + sheet)} from the fence end` },
    { code: 'J2', name: 'Fence', qty: 1, l: Pw, w: G.t, t: sheet, material: SHEET, note: 'Glued under the fence end of the plate' },
  ];
  if (indexed) parts.push({ code: 'J3', name: 'Index key', qty: 1, l: keyLen, w: S.width, t: keyH, material: SHEET, note: `${mm(S.pitch)} below the slot centre` });

  return {
    name: 'Slot template',
    purpose: `A plate with a fence that hooks over the side edge of the panel and guides a ø${r1(p.jigBushDiameter)} mm bush to rout one slot at a time.`,
    specs: [
      ['Cuts', `${mm(S.width)} wide × ${mm(S.length)} long, through ${mm(G.t)}`],
      ['Router', `ø${r1(S.width)} mm straight cutter in a ø${r1(p.jigBushDiameter)} mm bush`],
      ['Template slot', `${r1(tw)} × ${r1(tl)} mm: the slot plus ${mm(off)} bush offset`],
      ['From the edge', `Slots start ${mm(p.stileWidth)} in from the fence face`],
      ['Slots', `${S.perCell} per section, ${S.total} in all`],
    ],
    steps: [
      `Cut the template slot in J1 with round ends, ${mm(ts0 + sheet)} from the fence end of the plate.`,
      `Glue and pin the fence (J2) under that end, square to the slot.`,
      indexed
        ? `Rout one slot in scrap, then glue the index key (J3) under the plate ${mm(S.pitch)} below the slot centre so it drops into the last slot cut.`
        : 'With one slot per section there is no index. Align the slot centre to each station mark.',
      `Set the first slot of each section from the station list${indexed ? ', then index the rest' : ''}. Take several shallow passes over a backing board.`,
      ...(side ? [`For the next section across, clamp a straight batten ${mm(S.length + p.dividerWidth)} further along as the fence.`] : []),
    ],
    parts,
    drawings: [
      { key: 'jig-plan', title: 'Slot template · plan', subtitle: 'Fence dashed at left · index key shaded', bounds: { x0, y0: -Pw / 2, x1, y1: Pw / 2 }, shapes: plan, dims: planDims },
      { key: 'jig-section', title: 'Section along the slot', subtitle: 'Panel dashed', bounds: { x0, y0: -G.t, x1, y1: sheet }, shapes: sec, dims: secDims },
    ],
  };
}

/** Stepped joint: no routing jig, just spacers and packers that set the louvre gaps at glue-up. */
function spacers(d: Design): Jig | null {
  const L = d.louvre;
  const p = d.params;
  if (!L || p.louvreJoint !== 'stepped') return null;
  const G = d.grille;
  const sw = p.stileWidth;
  const sW = p.stepWidth;
  const sD = p.stepDepth;
  const back = p.stepFace !== 'front';
  const z0 = G.z0;
  const z1 = G.z1;
  const k: [number, number] = back ? [z0 + sD, z1] : [z0, z1 - sD];
  const tl = sW - RULES.LOUVRE_END_FLOAT;
  const gap = L.throat;
  const sections = d.cells.length;
  const even = p.louvreLayout !== 'ends';
  // Even layout: the rail gaps match the louvre gaps, so the same spacers go there too.
  const gaps = (Math.max(0, L.perCell - 1) + (even ? 2 : 0)) * sections;
  const packers = !even && L.endGap > 0 ? 2 * sections : 0;
  const sp = speciesOf(p.species).name;

  // 1. Plan section through a louvre at the left stile. x across the vent, y is depth (front up).
  const xo = -G.w / 2;
  const xs = xo + sw - sW;
  const xi = xo + sw;
  const xe = xi + Math.max(25, sw);
  const rb = d.rebate && !d.surround ? d.rebate : null;
  const stileOutline: Pt[] = [
    [xo, z0 + (rb ? rb.depth : 0)],
    ...(rb ? ([[xo + rb.width, z0 + rb.depth], [xo + rb.width, z0]] as Pt[]) : []),
    ...((back
      ? [[xs, z0], [xs, k[0]], [xi, k[0]], [xi, z1]]
      : [[xi, z0], [xi, k[1]], [xs, k[1]], [xs, z1]]) as Pt[]),
    [xo, z1],
  ];
  const louvreOutline: Pt[] = back
    ? [[xi - tl, z0], [xe, z0], [xe, z1], [xi, z1], [xi, z0 + sD], [xi - tl, z0 + sD]]
    : [[xi, z0], [xe, z0], [xe, z1], [xi - tl, z1], [xi - tl, z1 - sD], [xi, z1 - sD]];
  const joint: Drawing = {
    key: 'step-joint',
    title: 'Step joint · section',
    subtitle: `Looking down through a louvre · front at top · stile shaded`,
    bounds: { x0: xo, y0: z0, x1: xe, y1: z1 },
    shapes: [
      { pts: stileOutline, style: 'cut', closed: true },
      { pts: louvreOutline, style: 'solid', closed: true },
    ],
    dims: [
      { a: xo, b: xs, side: 'bottom', level: 1 },
      { a: xs, b: xi, side: 'bottom', level: 1 },
      { a: xo, b: xi, side: 'bottom', level: 2 },
      { a: xi - tl, b: xi, side: 'top', level: 1, text: `tongue ${r1(tl)}` },
      ...(back
        ? [
            { a: z0, b: z0 + sD, side: 'right' as const, level: 1 },
            { a: z0 + sD, b: z1, side: 'right' as const, level: 1 },
          ]
        : [
            { a: z0, b: z1 - sD, side: 'right' as const, level: 1 },
            { a: z1 - sD, b: z1, side: 'right' as const, level: 1 },
          ]),
      { a: z0, b: z1, side: 'right', level: 2 },
    ],
  };

  // 2. Glue-up, seen from the stepped face at the bottom left corner: rail, packer, louvres and spacers.
  const c = d.cells[0];
  const ys = L.centres[0].slice(0, 3);
  const top = ys[ys.length - 1] + L.thickness / 2 + (ys.length < L.perCell ? gap : 0);
  const yb = -G.h / 2;
  const railTop = c.y0;
  const shapes: DShape[] = [
    { pts: box(xo, yb, xi, top), style: 'solid', closed: true },
    { pts: [[xs, yb], [xs, top]], style: 'dashed', closed: false },
    { pts: box(xi, yb, xe, railTop), style: 'solid', closed: true },
  ];
  for (const cy of ys) shapes.push({ pts: box(xi - tl, cy - L.thickness / 2, xe, cy + L.thickness / 2), style: 'solid', closed: true });
  const spLen = Math.min(sw, xe - xi - 2);
  if (L.endGap > 0) shapes.push({ pts: box(xi, railTop, xi + spLen, railTop + L.endGap), style: 'cut', closed: true });
  for (let i = 0; i + 1 < ys.length; i++)
    shapes.push({ pts: box(xi, ys[i] + L.thickness / 2, xi + spLen, ys[i + 1] - L.thickness / 2), style: 'cut', closed: true });
  const chainY = [railTop, ...ys.flatMap((cy) => [cy - L.thickness / 2, cy + L.thickness / 2])].filter((v, i, a) => i === 0 || v - a[i - 1] > 1e-6);
  const glue: Drawing = {
    key: 'glue-up',
    title: 'Glue-up with spacers',
    subtitle: `Seen from the ${back ? 'back' : 'front'} · ${even ? 'spacers' : 'spacers and packer'} shaded · step dashed`,
    bounds: { x0: xo, y0: yb, x1: xe, y1: top },
    shapes,
    dims: [
      ...chainY.slice(1).map((v, i) => ({ a: chainY[i], b: v, side: 'right' as const, level: 1 })),
      { a: yb, b: railTop, side: 'left', level: 1 },
    ],
  };

  const parts: JigPart[] = [];
  if (gaps) parts.push({ code: 'S1', name: 'Spacer', qty: 2 * gaps, l: spLen, w: G.t, t: gap, material: `${sp} offcut`, note: `One at each end of every gap${even ? ', including the gaps at the rails' : ''}. Wax it so glue cannot grab` });
  if (packers) parts.push({ code: 'S2', name: 'Packer', qty: packers, l: spLen, w: G.t, t: L.endGap, material: `${sp} offcut or card`, note: 'Between the rail and the first louvre, each end' });

  return {
    name: 'Spacers',
    purpose: `No router or jig: the louvres drop into the table-saw step and loose spacers set the gaps while the glue cures.`,
    specs: [
      ['Step in stiles', `${mm(sW)} wide × ${mm(sD)} deep on the ${back ? 'back' : 'front'}, full length`],
      ['Louvre ends', `Notched to leave a ${mm(sD)} tongue, ${mm(tl)} long`],
      ['Blade heights', `${mm(sD)} and ${mm(sW)} for the step, ${mm(G.t - sD)} for the notches`],
      ['Gap between louvres', `${mm(gap)}${L.perCell > 1 ? ` at ${mm(L.pitch)} centres` : ''}`],
      ['At the rails', even ? `${mm(L.endGap)}, the same gap as between louvres` : `${mm(L.endGap)} off the rail`],
      ['Louvres', `${L.perCell} per section, ${L.total} in all`],
    ],
    steps: [
      `Rip offcuts and plane them to exactly ${mm(even ? L.endGap : gap)} thick${packers ? `, and a strip to ${mm(L.endGap)} for the packers` : ''}. Check a spacer between two louvres matches the drawn pitch before cutting them all.`,
      `Crosscut ${2 * gaps} spacers${packers ? ` and ${packers} packers` : ''} about ${mm(spLen)} long. Length is not critical.`,
      `Wax every spacer so it comes out once the glue has set.`,
      `Glue up ${back ? 'face down, so the fronts of the louvres and frame line up on the bench' : 'from the front, with the back of the frame on a flat bench'}, then plane or sand the louvres flush on the other face.`,
    ],
    parts,
    drawings: [joint, glue],
  };
}

export function buildJigs(d: Design): Jig[] {
  return [housingJig(d), spacers(d), slotTemplate(d)].filter((j): j is Jig => !!j);
}
