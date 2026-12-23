import { describe, expect, it } from 'vitest';
import { BUILT_IN_PRESETS, DEFAULT_PARAMS, RULES, allDrawings, buildInstructions, buildJigs, tunnelDrawings, computeDesign, cutListCsv, r1 } from './index';
import type { Design, Params } from './index';

const make = (over: Partial<Params> = {}) => computeDesign({ ...DEFAULT_PARAMS, ...over });
const errors = (d: Design) => d.issues.filter((i) => i.level === 'error');

/** A spread of valid and invalid configurations. Invalid ones must be rejected, valid ones must hold every invariant. */
function grid(): Params[] {
  const out: Params[] = [];
  for (const construction of ['louvred', 'slotted'] as const)
    for (const mounting of ['surface', 'flush'] as const)
      for (const sections of [1, 2, 3])
        for (const sectionDirection of ['stacked', 'side'] as const)
          for (const [openingWidth, openingHeight] of [[150, 300], [400, 120], [250, 250], [90, 600]])
            for (const louvreAngle of [20, 45, 60])
              for (const locatingRebate of [false, true])
                out.push({
                  ...DEFAULT_PARAMS,
                  construction, mounting, sections, sectionDirection, openingWidth, openingHeight, louvreAngle, locatingRebate,
                  joinery: sections === 3 ? 'stub-tenon' : louvreAngle === 60 ? 'mitre' : 'dowel',
                });
  // Stepped (table-saw) joint: flat louvres, dowelled corners, step on either face.
  for (const mounting of ['surface', 'flush'] as const)
    for (const sections of [1, 2, 3])
      for (const sectionDirection of ['stacked', 'side'] as const)
        for (const [openingWidth, openingHeight] of [[150, 300], [400, 120], [250, 250], [314, 107]])
          for (const locatingRebate of [false, true])
            for (const stepFace of ['back', 'front'] as const)
              out.push({
                ...DEFAULT_PARAMS,
                construction: 'louvred', louvreJoint: 'stepped', louvreAngle: 0, joinery: 'dowel', louvreThickness: 8, dowelDiameter: 4,
                mounting, sections, sectionDirection, openingWidth, openingHeight, locatingRebate, stepFace,
              });
  return out;
}

describe('default design', () => {
  const d = make();
  it('is valid', () => {
    expect(errors(d)).toEqual([]);
    expect(d.ok).toBe(true);
  });
  it('derives overall size from opening and overlap', () => {
    expect(d.overall).toEqual({ w: 180, h: 330, t: 19 });
    expect(d.clear).toEqual({ w: 124, h: 274 });
  });
  it('has stable part identifiers', () => {
    const ids = d.parts.map((p) => p.id);
    expect(ids.slice(0, 5)).toEqual(['STL-L', 'STL-R', 'RL-B', 'RL-T', 'DIV-1']);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('LV-1-01');
    expect(ids).toContain(`LV-2-${String(d.louvre!.perCell).padStart(2, '0')}`);
  });
  it('is deterministic', () => {
    const again = make();
    expect(again.id).toBe(d.id);
    expect(JSON.stringify(again)).toBe(JSON.stringify(d));
    expect(make({ openingWidth: 151 }).id).not.toBe(d.id);
  });
  it('gives the same result sized by opening or by overall', () => {
    const o = make({ sizeBy: 'overall', overallWidth: 180, overallHeight: 330 });
    expect(o.opening).toEqual(d.opening);
    expect(o.cutList.map((r) => [r.code, r.qty, r.length, r.width])).toEqual(d.cutList.map((r) => [r.code, r.qty, r.length, r.width]));
  });
});

describe('invariants across the configuration grid', () => {
  const designs = grid().map(computeDesign);
  const valid = designs.filter((d) => d.ok);

  it('covers plenty of valid and some rejected designs', () => {
    expect(valid.length).toBeGreaterThan(200);
    expect(designs.length - valid.length).toBeGreaterThan(0);
  });

  it('never returns parts for a rejected design', () => {
    for (const d of designs) if (!d.ok && errors(d).some((e) => e.rule !== 'R11')) expect(d.parts).toEqual([]);
  });

  it('keeps every louvre inside its section and inside the thickness', () => {
    for (const d of valid) {
      if (!d.louvre) continue;
      const p = d.params;
      const stepped = p.louvreJoint === 'stepped';
      const setback = stepped ? 0 : p.faceSetback;
      const reach = stepped ? p.stepWidth : p.housingDepth;
      for (const part of d.parts.filter((x) => x.type === 'louvre')) {
        const cell = d.cells[Number(part.id.split('-')[1]) - 1];
        for (const pr of part.prisms)
          for (const [y, z] of pr.outline) {
            expect(y).toBeGreaterThanOrEqual(cell.y0 + d.louvre!.endGap - 1e-6);
            expect(y).toBeLessThanOrEqual(cell.y1 - d.louvre!.endGap + 1e-6);
            expect(z).toBeGreaterThanOrEqual(d.grille.z0 + setback - 1e-6);
            expect(z).toBeLessThanOrEqual(d.grille.z1 - setback + 1e-6);
          }
        // Ends reach into the housings or the step with the stated float.
        const from = Math.min(...part.prisms.map((x) => x.from));
        const to = Math.max(...part.prisms.map((x) => x.to));
        expect(from).toBeCloseTo(cell.x0 - reach + RULES.LOUVRE_END_FLOAT, 6);
        expect(to - from).toBeCloseTo(part.length, 6);
      }
      if (d.louvre.perCell > 1) expect(d.louvre.throat).toBeGreaterThanOrEqual(RULES.MIN_THROAT);
    }
  });

  it('keeps every slot inside its section', () => {
    for (const d of valid) {
      if (!d.slot) continue;
      const panel = d.parts.find((x) => x.type === 'panel')!;
      expect(panel.prisms[0].holes!.length).toBe(d.slot.total);
      for (const hole of panel.prisms[0].holes!) {
        const cx = hole.reduce((s, q) => s + q[0], 0) / hole.length;
        const cy = hole.reduce((s, q) => s + q[1], 0) / hole.length;
        const cell = d.cells.find((c) => cx > c.x0 && cx < c.x1 && cy > c.y0 && cy < c.y1)!;
        expect(cell).toBeDefined();
        for (const [x, y] of hole) {
          expect(x).toBeGreaterThanOrEqual(cell.x0 - 1e-6);
          expect(x).toBeLessThanOrEqual(cell.x1 + 1e-6);
          expect(y).toBeGreaterThanOrEqual(cell.y0 - 1e-6);
          expect(y).toBeLessThanOrEqual(cell.y1 + 1e-6);
        }
      }
    }
  });

  it('sections and dividers add up to the clear aperture', () => {
    for (const d of valid) {
      const n = d.cells.length;
      const stacked = d.params.sectionDirection === 'stacked' || n === 1;
      const c = d.cells[0];
      const dw = n > 1 ? d.params.dividerWidth : 0;
      if (stacked) expect(n * (c.y1 - c.y0) + (n - 1) * dw).toBeCloseTo(d.clear.h, 6);
      else expect(n * (c.x1 - c.x0) + (n - 1) * dw).toBeCloseTo(d.clear.w, 6);
      expect(d.clear.w).toBeCloseTo(d.grille.w - 2 * d.params.stileWidth, 6);
      expect(d.clear.h).toBeCloseTo(d.grille.h - 2 * d.params.railWidth, 6);
    }
  });

  it('keeps all geometry inside the overall envelope', () => {
    for (const d of valid) {
      const { w, h, t } = d.overall;
      for (const part of d.parts)
        for (const pr of part.prisms) {
          const xs = pr.axis === 'z' ? pr.outline.map((q) => q[0]) : [pr.from, pr.to];
          const ys = pr.axis === 'z' ? pr.outline.map((q) => q[1]) : pr.outline.map((q) => q[0]);
          const zs = pr.axis === 'z' ? [pr.from, pr.to] : pr.outline.map((q) => q[1]);
          expect(Math.max(...xs.map(Math.abs))).toBeLessThanOrEqual(w / 2 + 1e-6);
          expect(Math.max(...ys.map(Math.abs))).toBeLessThanOrEqual(h / 2 + 1e-6);
          expect(Math.min(...zs)).toBeGreaterThanOrEqual(-1e-6);
          expect(Math.max(...zs)).toBeLessThanOrEqual(t + 1e-6);
        }
    }
  });

  it('flush inserts fit their pocket with the stated clearance and sit flush', () => {
    for (const d of valid) {
      if (!d.surround) continue;
      const c = d.params.insertClearance;
      expect(d.grille.w).toBeCloseTo(d.surround.pocket.w - 2 * c, 6);
      expect(d.grille.h).toBeCloseTo(d.surround.pocket.h - 2 * c, 6);
      expect(d.grille.z1).toBeCloseTo(d.overall.t, 6);
      expect(d.surround.ledgeThickness).toBeGreaterThanOrEqual(RULES.MIN_LEDGE_THICKNESS);
      expect(d.parts.filter((p) => p.type.startsWith('surround')).length).toBe(4);
    }
  });

  it('cut list accounts for every part exactly once', () => {
    for (const d of valid) {
      expect(d.cutList.reduce((s, r) => s + r.qty, 0)).toBe(d.parts.length);
      const listed = d.cutList.flatMap((r) => r.partIds).sort();
      expect(listed).toEqual(d.parts.map((p) => p.id).sort());
      for (const part of d.parts) {
        const row = d.cutList.find((r) => r.code === part.code)!;
        expect(row.length).toBe(r1(part.length));
        expect(row.width).toBe(r1(part.width));
      }
    }
  });

  it('stock layout places every piece once, with kerf, inside the board', () => {
    for (const d of valid) {
      const s = d.stock!;
      const need = new Map<string, number>();
      for (const part of d.parts) for (const it of part.stock) need.set(`${part.code}|${r1(it.length)}`, (need.get(`${part.code}|${r1(it.length)}`) ?? 0) + 1);
      const got = new Map<string, number>();
      for (const b of s.boards) {
        let y = 0;
        for (const rip of b.rips) {
          expect(rip.yOffset).toBeGreaterThanOrEqual(y - 1e-6);
          expect(rip.yOffset + rip.ripWidth).toBeLessThanOrEqual(s.stockWidth + 1e-6);
          y = rip.yOffset + rip.ripWidth + s.kerf;
          let x = s.endTrim;
          for (const c of rip.cuts) {
            expect(c.offset).toBeGreaterThanOrEqual(x - 1e-6);
            expect(c.offset + c.length).toBeLessThanOrEqual(s.stockLength + 1e-6);
            x = c.offset + c.length + s.kerf;
            got.set(`${c.code}|${r1(c.length)}`, (got.get(`${c.code}|${r1(c.length)}`) ?? 0) + 1);
          }
        }
      }
      expect(got).toEqual(need);
      expect(s.yieldPct).toBeGreaterThan(0);
      expect(s.yieldPct).toBeLessThanOrEqual(100);
    }
  });

  it('drawings and instructions quote the engine values', () => {
    for (const d of valid.filter((_, i) => i % 7 === 0)) {
      const [front, section] = allDrawings(d);
      const overallDim = front.dims.find((x) => x.side === 'bottom' && x.level === 2)!;
      expect(overallDim.b - overallDim.a).toBeCloseTo(d.overall.w, 6);
      expect(section.shapes.some((s) => s.style === 'cut')).toBe(true);
      const ins = buildInstructions(d);
      const text = [...ins.machining.steps, ...ins.assembly.steps].map((s) => s.text).join(' ');
      expect(text).toContain(`${r1(d.opening.w)} × ${r1(d.opening.h)} mm`);
      if (d.louvre) expect(text).toContain(`${r1(d.louvre.length)} mm`);
      if (d.slot) expect(text).toContain(`${d.slot.total} through slots`);
      expect(text).not.toMatch(/NaN|undefined|Infinity/);
      expect(cutListCsv(d).split('\r\n').length).toBe(d.cutList.length + 2);
    }
  });
});

describe('validation', () => {
  it('rejects mitres with unequal stile and rail widths', () => {
    expect(errors(make({ joinery: 'mitre', railWidth: 35 })).map((e) => e.rule)).toContain('R07');
  });
  it('rejects a louvre that is too wide for the thickness', () => {
    expect(errors(make({ louvreWidthMode: 'manual', louvreWidth: 30 })).map((e) => e.rule)).toContain('R04');
  });
  it('rejects louvres packed too tightly', () => {
    expect(errors(make({ louvreCountMode: 'manual', louvreCount: 40 })).map((e) => e.rule)).toContain('R05');
  });
  it('rejects out-of-range and non-numeric input', () => {
    expect(errors(make({ openingWidth: 5 })).map((e) => e.rule)).toContain('R01');
    expect(errors(make({ thickness: Number.NaN })).map((e) => e.rule)).toContain('R01');
  });
  it('rejects stock that is too short, too narrow or too thin', () => {
    expect(errors(make({ stockLength: 300 })).map((e) => e.rule)).toContain('R11');
    expect(errors(make({ dividerWidth: 120, stockWidth: 90 })).map((e) => e.rule)).toContain('R11');
    expect(errors(make({ stockThickness: 15 })).map((e) => e.rule)).toContain('R11');
  });
  it('rejects a flush insert that leaves no ledge', () => {
    expect(errors(make({ mounting: 'flush', insertThickness: 18 })).map((e) => e.rule)).toContain('R10');
  });
  it('rejects a locating rebate wider than the frame allows', () => {
    expect(errors(make({ locatingRebate: true, overlap: 25 })).map((e) => e.rule)).toContain('R09');
  });
});

describe('louvre layout', () => {
  it('auto width fills the thickness less the setbacks', () => {
    const d = make();
    expect(d.louvre!.depthProj).toBeLessThanOrEqual(19 - 2);
    expect(d.louvre!.depthProj).toBeGreaterThan(19 - 2 - 0.5);
  });
  it('spaces louvres evenly at a pitch close to the target', () => {
    const d = make({ louvrePitch: 14 });
    const c = d.louvre!.centres[0];
    for (let i = 1; i < c.length; i++) expect(c[i] - c[i - 1]).toBeCloseTo(d.louvre!.pitch, 6);
    expect(Math.abs(d.louvre!.pitch - 14)).toBeLessThan(2);
  });
  it('honours a manual count', () => {
    const d = make({ louvreCountMode: 'manual', louvreCount: 6 });
    expect(d.louvre!.perCell).toBe(6);
    expect(d.parts.filter((p) => p.type === 'louvre').length).toBe(12);
  });
  it('reports slot open area exactly', () => {
    const d = make({ construction: 'slotted' });
    const s = d.slot!;
    expect(d.openArea.mm2).toBeCloseTo(s.total * ((s.length - s.width) * s.width + (Math.PI * s.width ** 2) / 4), 6);
  });
});

describe('issue fixes and related inputs', () => {
  const broken: Partial<Params>[] = [
    { joinery: 'mitre', railWidth: 35 },
    { louvreWidthMode: 'manual', louvreWidth: 30 },
    { louvreCountMode: 'manual', louvreCount: 40 },
    { louvrePitch: 5 },
    { openingWidth: 5 },
    { thickness: Number.NaN },
    { stockLength: 300 },
    { dividerWidth: 120, stockWidth: 90 },
    { stockThickness: 15 },
    { mounting: 'flush', insertThickness: 18 },
    { mounting: 'flush', ledgeWidth: 38 },
    { mounting: 'flush', locatingRebate: true, overlap: 40 },
    { mounting: 'flush', locatingRebate: true, rebateDepth: 12, ledgeWidth: 20 },
    { locatingRebate: true, overlap: 25 },
    { locatingRebate: true, overlap: 25, joinery: 'mitre' },
    { locatingRebate: true, rebateDepth: 17 },
    { housingDepth: 14, stileWidth: 16 },
    { sections: 3, sectionDirection: 'side', openingWidth: 400, dividerWidth: 12 },
    { joinery: 'stub-tenon', tenonLength: 30 },
    { dowelDiameter: 12, thickness: 14, stockThickness: 19 },
    { stileWidth: 85 },
    { sections: 6 },
    { sizeBy: 'overall', overallWidth: 100, overallHeight: 100, overlap: 60 },
    { construction: 'slotted', sections: 6, openingHeight: 120 },
    { sections: 2.5 },
  ];

  it('names at least one input for every issue', () => {
    for (const d of [...grid().map(computeDesign), ...broken.map(make)])
      for (const i of d.issues) expect(i.fields.length, i.message).toBeGreaterThan(0);
  });

  it('every offered fix clears the issue it belongs to', () => {
    let fixes = 0;
    for (const over of broken) {
      const d = make(over);
      expect(errors(d).length, JSON.stringify(over)).toBeGreaterThan(0);
      for (const issue of errors(d)) {
        if (!issue.fix) continue;
        fixes += 1;
        const after = computeDesign({ ...d.params, ...issue.fix.patch });
        expect(after.issues.map((i) => i.message), `${issue.fix.label} for ${JSON.stringify(over)}`).not.toContain(issue.message);
      }
    }
    expect(fixes).toBeGreaterThan(20);
  });

  it('repeated fixes always reach a valid design', () => {
    for (const over of broken) {
      let d = make(over);
      for (let step = 0; step < 8 && !d.ok; step++) {
        const next = errors(d).find((i) => i.fix);
        if (!next) break;
        d = computeDesign({ ...d.params, ...next.fix!.patch });
      }
      expect(d.ok, JSON.stringify(over) + ' -> ' + errors(d).map((e) => e.message).join(' | ')).toBe(true);
    }
  });
});

describe('built-in presets', () => {
  it('are all valid designs with unique names', () => {
    expect(new Set(BUILT_IN_PRESETS.map((p) => p.name)).size).toBe(BUILT_IN_PRESETS.length);
    for (const p of BUILT_IN_PRESETS) {
      const d = computeDesign(p.params);
      expect(errors(d), p.name).toEqual([]);
    }
  });

  it('Flat Slat Mitred is a 330 square, single-section vent with level louvres and mitred corners', () => {
    const d = computeDesign(BUILT_IN_PRESETS.find((p) => p.name === 'Flat Slat Mitred')!.params);
    expect(d.overall).toEqual({ w: 330, h: 330, t: 18 });
    expect(d.cells.length).toBe(1);
    expect(d.louvre!.angle).toBe(0);
    expect(d.params.joinery).toBe('mitre');
    expect(d.rebate).toEqual({ width: 15, depth: 12 });
  });
});

describe('jigs', () => {
  it('every jig tag on a step has a jig spec behind it', () => {
    for (const over of [{}, { construction: 'slotted' as const }, { sections: 1 }, { sectionDirection: 'side' as const }, ...BUILT_IN_PRESETS.map((x) => x.params)]) {
      const d = computeDesign({ ...DEFAULT_PARAMS, ...over });
      const ins = buildInstructions(d);
      const names = new Set(ins.jigs.map((j) => j.name));
      for (const s of ins.machining.steps) if (s.ref && s.ref !== 'Dowel jig') expect(names.has(s.ref), s.ref).toBe(true);
    }
  });
  it('housing jig is sized from the design and jig inputs', () => {
    const d = computeDesign(DEFAULT_PARAMS);
    const p = d.params;
    const L = d.louvre!;
    const jig = buildJigs(d).find((j) => j.name === 'Housing jig')!;
    const part = (c: string) => jig.parts.find((x) => x.code === c)!;
    expect(part('J1')).toMatchObject({ qty: 1, l: p.jigPlateLength, w: p.jigPlateWidth, t: p.jigSheetThickness });
    expect(part('J2')).toMatchObject({ qty: 2, l: p.jigPlateLength, w: p.stileWidth, t: p.jigSheetThickness });
    expect(part('J3')).toMatchObject({ w: L.width, t: L.thickness, l: p.housingDepth - RULES.LOUVRE_END_FLOAT });
    const off = p.jigBushDiameter - p.jigCutterDiameter;
    expect(part('J1').note).toContain(`${r1(L.thickness + off)} × ${r1(L.width + off)}`);
    const plan = jig.drawings[0];
    expect(plan.dims).toContainEqual({ a: -L.pitch, b: 0, side: 'top', level: 1, text: `${r1(L.pitch)} index` });
    expect(plan.dims).toContainEqual({ a: -d.grille.t / 2, b: d.grille.t / 2, side: 'left', level: 1 });
    // The template slot is the housing grown by the bush offset, and sits inside the plate.
    const hole = plan.shapes[0].holes![0];
    for (const [x, y] of hole) {
      expect(Math.abs(x)).toBeLessThan(p.jigPlateLength / 2);
      expect(Math.abs(y)).toBeLessThan(p.jigPlateWidth / 2);
    }
    expect(d.issues.filter((i) => i.rule === 'R14' || i.rule === 'R15')).toEqual([]);
  });

  it('slot template puts the cut the stile width in from the fence', () => {
    const d = computeDesign({ ...DEFAULT_PARAMS, construction: 'slotted' });
    const jig = buildJigs(d)[0];
    expect(jig.name).toBe('Slot template');
    expect(jig.drawings[0].dims).toContainEqual({ a: 0, b: d.params.stileWidth, side: 'bottom', level: 1 });
    expect(jig.drawings[0].dims).toContainEqual({ a: d.params.stileWidth, b: d.params.stileWidth + d.slot!.length, side: 'bottom', level: 1 });
    expect(d.issues.filter((i) => i.rule === 'R14' || i.rule === 'R15')).toEqual([]);
  });

  it('jig settings never change the design ID', () => {
    const a = computeDesign(DEFAULT_PARAMS);
    const b = computeDesign({ ...DEFAULT_PARAMS, jigBushDiameter: 16, jigPlateLength: 300 });
    expect(b.id).toBe(a.id);
  });

  it('jig warnings come with fixes that clear them', () => {
    for (const over of [{ jigCutterDiameter: 8 }, { jigBushDiameter: 4 }, { jigPlateWidth: 60 }, { jigPlateLength: 80, louvrePitch: 30 }, { construction: 'slotted' as const, slotWidth: 12 }]) {
      const p = { ...DEFAULT_PARAMS, ...over };
      const d = computeDesign(p);
      const jigIssues = d.issues.filter((i) => i.rule === 'R14' || i.rule === 'R15');
      expect(jigIssues.length, JSON.stringify(over)).toBeGreaterThan(0);
      for (const i of jigIssues) {
        expect(i.level).toBe('warning');
        const fixed = computeDesign({ ...p, ...i.fix!.patch });
        expect(fixed.issues.some((x) => x.message === i.message), i.message).toBe(false);
      }
    }
  });
});

describe('stepped louvre joint', () => {
  const base = BUILT_IN_PRESETS.find((x) => x.name === 'Flat Slat Stepped')!.params;
  const d = computeDesign(base);

  it('keeps the dowelled dimensions and switches only the joint', () => {
    const housed = computeDesign(BUILT_IN_PRESETS.find((x) => x.name === 'Flat Slat Dowelled')!.params);
    expect(errors(d)).toEqual([]);
    expect(d.overall).toEqual(housed.overall);
    expect(d.overall).toEqual({ w: 350, h: 143, t: 18 });
    expect(d.louvre!.total).toBe(housed.louvre!.total);
    expect(d.louvre!.width).toBe(18); // full thickness, planed flush after glue-up
  });

  it('cuts the step and tongues so they fill each other exactly', () => {
    const p = d.params;
    const G = d.grille;
    const stile = d.parts.find((x) => x.id === 'STL-L')!;
    // The stile keeps the front 13 mm on its 5 mm stepped strip.
    const width = (pr: { outline: [number, number][] }) => Math.max(...pr.outline.map(([x]) => x)) - Math.min(...pr.outline.map(([x]) => x));
    const strip = stile.prisms.filter((x) => Math.abs(width(x) - p.stepWidth) < 1e-6);
    expect(strip.length).toBeGreaterThan(0);
    expect(Math.min(...strip.map((x) => x.from))).toBeCloseTo(G.z0 + p.stepDepth, 6);
    expect(Math.max(...strip.map((x) => x.to))).toBeCloseTo(G.z1, 6);
    // Each louvre has a back tongue 5 mm thick, reaching the step shoulder less the end float.
    for (const lv of d.parts.filter((x) => x.type === 'louvre')) {
      const tongues = lv.prisms.slice(1);
      expect(tongues).toHaveLength(2);
      for (const t of tongues) {
        const zs = t.outline.map(([, z]) => z);
        expect(Math.min(...zs)).toBeCloseTo(G.z0, 6);
        expect(Math.max(...zs)).toBeCloseTo(G.z0 + p.stepDepth, 6);
        expect(t.to - t.from).toBeCloseTo(p.stepWidth - RULES.LOUVRE_END_FLOAT, 6);
      }
    }
    // Rails carry the same tongue so the step is filled past the corners.
    const rail = d.parts.find((x) => x.id === 'RL-T')!;
    expect(rail.length).toBeCloseTo(d.clear.w + 2 * p.stepWidth, 6);
    expect(d.cutList.find((r) => r.name === 'Louvre')!.length).toBeCloseTo(d.clear.w + 2 * (p.stepWidth - RULES.LOUVRE_END_FLOAT), 1);
  });

  it('uses spacers instead of the routed housing jig', () => {
    const ins = buildInstructions(d);
    expect(ins.jigs.map((j) => j.name)).toEqual(['Spacers']);
    expect(ins.tools.some((t) => t.includes('Housing jig'))).toBe(false);
    expect(ins.machining.steps.some((s) => /rout/i.test(s.text))).toBe(false);
    const spacer = ins.jigs[0].parts.find((x) => x.code === 'S1')!;
    expect(spacer.t).toBeCloseTo(d.louvre!.throat, 6);
    expect(spacer.qty).toBe(2 * (d.louvre!.perCell + 1)); // even layout: the rail gaps take spacers too
    expect(ins.assembly.steps.some((s) => s.ref === 'Spacers')).toBe(true);
  });

  it('rejects angled louvres and mitred corners, with fixes', () => {
    for (const over of [{ louvreAngle: 30 }, { joinery: 'mitre' as const }, { stepWidth: 28 }, { stepDepth: 15 }]) {
      const p = { ...base, ...over };
      const bad = computeDesign(p);
      const e = errors(bad).filter((i) => i.rule === 'R16');
      expect(e.length, JSON.stringify(over)).toBeGreaterThan(0);
      for (const i of e) expect(computeDesign({ ...p, ...i.fix!.patch }).issues.some((x) => x.message === i.message)).toBe(false);
    }
  });
});

describe('louvre spacing', () => {
  const gapsOf = (d: ReturnType<typeof computeDesign>) => {
    const L = d.louvre!;
    const c = d.cells[0];
    const ys = L.centres[0];
    const out = [ys[0] - L.heightProj / 2 - c.y0];
    for (let i = 1; i < ys.length; i++) out.push(ys[i] - ys[i - 1] - L.heightProj);
    out.push(c.y1 - ys[ys.length - 1] - L.heightProj / 2);
    return out;
  };

  it('spaces three flat louvres with equal gaps at the rails and between them', () => {
    const p = { ...BUILT_IN_PRESETS.find((x) => x.name === 'Flat Slat Stepped')!.params, louvreCountMode: 'manual' as const, louvreCount: 3 };
    const d = computeDesign(p);
    expect(errors(d)).toEqual([]);
    const gaps = gapsOf(d);
    expect(gaps).toHaveLength(4);
    for (const g of gaps) expect(g).toBeCloseTo((87 - 3 * 8) / 4, 6); // 87 mm clear height, three 8 mm louvres
    expect(d.louvre!.endGap).toBeCloseTo(15.75, 6);
  });

  it('keeps equal gaps for every valid flat design in the even layout', () => {
    for (const d of grid().map(computeDesign).filter((x) => x.ok && x.louvre && x.params.louvreAngle === 0)) {
      const gaps = gapsOf(d);
      for (const g of gaps) expect(g).toBeCloseTo(gaps[0], 6);
    }
  });

  it('puts the outer louvres at the rails in the ends layout', () => {
    const p = { ...BUILT_IN_PRESETS.find((x) => x.name === 'Flat Slat Stepped')!.params, louvreCountMode: 'manual' as const, louvreCount: 3, louvreLayout: 'ends' as const };
    const gaps = gapsOf(computeDesign(p));
    expect(gaps[0]).toBeCloseTo(p.endClearance, 6);
    expect(gaps[3]).toBeCloseTo(p.endClearance, 6);
  });

  it('keeps overlapping angled louvres at the rails, where there is no gap to repeat', () => {
    const d = computeDesign(DEFAULT_PARAMS);
    expect(d.louvre!.heightProj).toBeGreaterThan(d.louvre!.pitch);
    expect(d.louvre!.endGap).toBe(DEFAULT_PARAMS.endClearance);
  });
});

describe('internal tunnel', () => {
  const base = { ...BUILT_IN_PRESETS.find((x) => x.name === 'Flat Slat Stepped')!.params, tunnel: true };
  const d = computeDesign(base);

  it('lines the wall opening with 10 mm sides and bottom and a 7 mm top, independent of the spigot', () => {
    expect(errors(d)).toEqual([]);
    const T = d.tunnel!;
    expect(T.outer).toEqual({ w: 314 - 2, h: 107 - 2 }); // wall opening less the 1 mm clearance each side
    expect(T.inner).toEqual({ w: 312 - 20, h: 105 - 17 });
    // Changing the spigot (stile and rail width) leaves the tunnel alone.
    const wide = computeDesign({ ...base, stileWidth: 37, railWidth: 37 });
    expect(wide.tunnel).toEqual(T);
    expect(T.z1).toBe(0);
    expect(T.z0).toBe(-750);
    const rows = d.tunnelCutList.map((r) => [r.code, r.name, r.qty, r.length, r.width, r.thickness]);
    expect(rows).toEqual([
      ['T1', 'Tunnel side', 2, 750, 105, 10],
      ['T2', 'Tunnel top', 1, 750, 292, 7],
      ['T3', 'Tunnel bottom', 1, 750, 292, 10],
    ]);
  });

  it('is cut separately from the frame and does not change it', () => {
    const plain = computeDesign({ ...base, tunnel: false });
    expect(d.cutList).toEqual(plain.cutList);
    expect(d.stock).toEqual(plain.stock);
    expect(d.parts.map((x) => x.id)).toEqual(plain.parts.map((x) => x.id));
    expect(d.tunnelStock!.stockThickness).toBe(base.tunnelStockThickness);
    const cut = d.tunnelStock!.boards.flatMap((b) => b.rips.flatMap((r) => r.cuts.map((c) => c.code)));
    expect(new Set(cut)).toEqual(new Set(['T1', 'T2', 'T3']));
    expect(plain.tunnelParts).toEqual([]);
  });

  it('builds a closed box whose boards do not overlap', () => {
    const [l, r, t, b] = ['TUN-L', 'TUN-R', 'TUN-T', 'TUN-B'].map((id) => d.tunnelParts.find((x) => x.id === id)!.prisms[0]);
    const xs = (pr: typeof l) => pr.outline.map(([x]) => x);
    const ys = (pr: typeof l) => pr.outline.map(([, y]) => y);
    expect(Math.max(...xs(l))).toBeCloseTo(Math.min(...xs(t)), 6);
    expect(Math.max(...xs(t))).toBeCloseTo(Math.min(...xs(r)), 6);
    expect(Math.max(...ys(t)) - Math.min(...ys(t))).toBeCloseTo(7, 6);
    expect(Math.max(...ys(b)) - Math.min(...ys(b))).toBeCloseTo(10, 6);
    for (const pr of [l, r, t, b]) {
      expect(pr.from).toBe(-750);
      expect(pr.to).toBe(0);
    }
  });

  it('comes with steps, drawings and CSV rows', () => {
    const ins = buildInstructions(d);
    expect(ins.tunnel!.steps.length).toBeGreaterThan(3);
    expect(ins.tunnel!.steps.some((x) => x.text.includes('750 mm'))).toBe(true);
    expect(tunnelDrawings(d).map((x) => x.key)).toEqual(['tunnel-end', 'tunnel-section']);
    expect(cutListCsv(d)).toContain('T2,Tunnel top,1,750,292,7');
  });

  it('needs the locating rebate and thick enough boards, with fixes', () => {
    for (const over of [{ locatingRebate: false }, { tunnelStockThickness: 8 }]) {
      const p = { ...base, ...over };
      const e = errors(computeDesign(p)).filter((i) => i.rule === 'R17');
      expect(e.length, JSON.stringify(over)).toBeGreaterThan(0);
      const fixed = e.reduce((acc, i) => ({ ...acc, ...i.fix!.patch }), p);
      expect(errors(computeDesign(fixed)), JSON.stringify(over)).toEqual([]);
    }
  });

  it('warns when the tunnel walls would show inside the spigot', () => {
    const w = computeDesign({ ...base, tunnelSide: 12 }).issues.filter((i) => i.rule === 'R17');
    expect(w.map((i) => i.level)).toEqual(['warning']);
  });

  it('dimensions the spigot width and depth on the drawings', () => {
    const [front, section] = allDrawings(computeDesign({ ...base, stileWidth: 37, railWidth: 37 }));
    expect(front.dims.filter((x) => x.text === 'spigot 18').length).toBe(2);
    expect(section.dims.filter((x) => x.text === 'spigot 18').length).toBe(2);
    expect(section.dims.some((x) => x.text?.startsWith('spigot') && x.text.endsWith('deep'))).toBe(true);
  });
});
