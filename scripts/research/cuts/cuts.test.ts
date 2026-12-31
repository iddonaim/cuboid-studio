import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { beforeAll, describe, expect, it } from 'vitest';
import type { LLMCutterResult } from '../../../src/lib/operators/types';
import type { ExportedTranslation } from '../lib/readBatchExport';
import { measureCut, readCache, resultsFromCsv, writeOutputs, type CutResult } from './build';
import { BLOCK_ID, cutCube, cutterAsResult, geometryFingerprint, loadCubes, type Cube } from './cubes';
import { canonicalCutter, cutIdOf, distinctCuts } from './distinctCuts';
import { classifyOutcome, cutSurfaceTriangles, enclosedVolume, MISS_BELOW, NEAR_TOTAL_FROM } from './measure';
import { encodePng, renderCube, renderCubePng } from './render';

const REPO_ROOT = path.resolve(__dirname, '../../..');
const cutter = (o: Partial<LLMCutterResult> = {}): LLMCutterResult => ({ type: 'box', proportions: [0.5, 0.5, 0.5], position: [0, 0, 0], rotation: [0, 0, 0], ...o });

function record(memeId: string, cell: 'a' | 'c', pin: number, replicate: number, c: LLMCutterResult): ExportedTranslation {
  return {
    docId: `b__E2__translation__${memeId}__m__cell-${cell}${cell === 'c' ? `__p${pin}` : ''}__r${replicate}`,
    recordId: `${memeId}-${cell}-${pin}-${replicate}`, batchId: 'b', baselineTag: 'T', memeId, memeContentHash: null, language: null,
    cell, pin, replicate, frozenFrom: null, targetCube: null, compositionRef: null,
    pass1: { pass: 1, rhetorical_moves: [], cultural_tensions: [], functional_affects: [], site_resonance: '', meme_summary: '' },
    pass2: { pass: 2, operator: 'drift', targets: [], target_reasoning: '', magnitude: 0, decay: 0, cutter: { ...c, geometry_reasoning: '' }, confidence_vector: { rhetorical_clarity: 0, site_resonance: 0, affective_coherence: 0, operational_specificity: 0 }, confidence_note: '', reasoning: '' },
  };
}

describe('distinct cuts', () => {
  it('a cut is the ten recorded numbers and the type — nothing else, no rounding', () => {
    const a = cutter();
    expect(cutIdOf(a)).toBe(cutIdOf({ ...a }));
    expect(cutIdOf(a)).toMatch(/^cut-[0-9a-f]{10}$/);
    expect(cutIdOf(a)).not.toBe(cutIdOf(cutter({ rotation: [0, 22, 0] })));
    expect(cutIdOf(a)).not.toBe(cutIdOf(cutter({ proportions: [0.5, 0.5, 0.500001] })));
    expect(cutIdOf(a)).not.toBe(cutIdOf(cutter({ type: 'sphere' })));
    // provenance fields riding on the cutter object do not change the cut
    expect(cutIdOf({ ...a, geometry_reasoning: 'x' } as LLMCutterResult)).toBe(cutIdOf(a));
    expect(canonicalCutter({ ...a, geometry_reasoning: 'x' } as LLMCutterResult)).toEqual(a);
  });

  it('groups records by cut, sorted by id', () => {
    const cuts = distinctCuts([
      record('m1', 'a', 0, 0, cutter()),
      record('m1', 'c', 0, 0, cutter()),
      record('m2', 'a', 0, 0, cutter()),
      record('m2', 'a', 1, 1, cutter({ type: 'sphere' })),
    ]);
    expect(cuts).toHaveLength(2);
    const box = cuts.find((c) => c.cutter.type === 'box')!;
    expect(box.docIds).toHaveLength(3);
    expect(box.memeIds).toEqual(['m1', 'm2']);
    expect(cuts.map((c) => c.cutId)).toEqual([...cuts.map((c) => c.cutId)].sort());
  });
});

describe('measures', () => {
  it('enclosed volume of a 42 mm block, indexed or not', () => {
    const box = new THREE.BoxGeometry(42, 42, 42);
    box.translate(21, 21, 21);
    expect(enclosedVolume(box)).toBeCloseTo(74088, 6);
    expect(enclosedVolume(box.toNonIndexed())).toBeCloseTo(74088, 6);
  });

  it('outcome thresholds', () => {
    expect(classifyOutcome(0, false)).toBe('miss');
    expect(classifyOutcome(MISS_BELOW - 1e-9, false)).toBe('miss');
    expect(classifyOutcome(MISS_BELOW, false)).toBe('partial');
    expect(classifyOutcome(NEAR_TOTAL_FROM - 1e-9, false)).toBe('partial');
    expect(classifyOutcome(NEAR_TOTAL_FROM, false)).toBe('near_total');
    expect(classifyOutcome(0.5, true)).toBe('csg_error');
  });
});

describe('the app\'s cubes and the app\'s cut, headless', () => {
  let cubes: { variations: Cube[]; block: Cube };
  beforeAll(async () => { cubes = await loadCubes(REPO_ROOT); }, 120_000);

  it('loads the 70 shipped models through the app\'s loader, not its CSG fallback', () => {
    expect(cubes.variations).toHaveLength(70);
    expect(cubes.variations.map((c) => c.id)[0]).toBe('v-00');
    expect(cubes.variations.map((c) => c.id)[69]).toBe('v-69');
    for (const cube of cubes.variations) {
      cube.geometry.computeBoundingBox();
      const box = cube.geometry.boundingBox!;
      expect(box.min.x).toBeGreaterThan(-0.01);
      expect(Math.max(box.max.x, box.max.y, box.max.z)).toBeLessThan(42.01);
      // thin shells: between a seventh and a fifth of a solid block
      expect(cube.volume).toBeGreaterThan(10_000);
      expect(cube.volume).toBeLessThan(15_500);
    }
    // the shipped v-00 mesh, not a runtime-CSG stand-in (which has no uv-less
    // 29,942-triangle shell)
    expect(cubes.variations[0].triangles).toBe(29942);
    expect(cubes.block.id).toBe(BLOCK_ID);
    expect(cubes.block.volume).toBeCloseTo(74088, 3);
  });

  it('cutCube is applyLLMOperator and nothing else', async () => {
    const { applyLLMOperator } = await import('../../../src/lib/operators/applyOperator');
    const c = cutter({ type: 'taper', proportions: [0.55, 0.72, 0.38], position: [0.18, 0, 0.12], rotation: [0, 22, 0] });
    const cube = cubes.variations[69];
    const mine = await cutCube(cube, c);
    const log = console.log; console.log = () => {};
    const theirs = applyLLMOperator(cube.geometry, cutterAsResult(c));
    console.log = log;
    expect(mine.csgError).toBe(false);
    expect(mine.geometry.attributes.position.count).toBe(theirs.attributes.position.count);
    expect(enclosedVolume(mine.geometry)).toBeCloseTo(enclosedVolume(theirs), 6);
    expect(Array.from(mine.geometry.attributes.position.array.slice(0, 300))).toEqual(Array.from(theirs.attributes.position.array.slice(0, 300)));
  });

  it('a box wholly inside the solid block removes exactly its own volume', async () => {
    const { geometry } = await cutCube(cubes.block, cutter({ proportions: [0.5, 0.5, 0.5] }));
    expect(cubes.block.volume - enclosedVolume(geometry)).toBeCloseTo(21 ** 3, 0);
    expect(cutSurfaceTriangles(geometry)).toBeGreaterThan(0);
  });

  it('the removed share agrees with an independent point-sampling estimate', async () => {
    const cube = cubes.variations[69];
    const c = cutter({ type: 'taper', proportions: [0.55, 0.72, 0.38], position: [0.18, 0, 0.12], rotation: [0, 22, 0] });
    const { geometry } = await cutCube(cube, c);
    const share = (cube.volume - enclosedVolume(geometry)) / cube.volume;

    const { createCutterFromLLMOutput } = await import('../../../src/lib/operators/applyOperator');
    const inside = (g: THREE.BufferGeometry) => {
      const bvh = new MeshBVH(g.clone());
      const ray = new THREE.Ray();
      const directions = [new THREE.Vector3(1, 0.0137, 0.0071).normalize(), new THREE.Vector3(0.0093, 1, 0.0171).normalize(), new THREE.Vector3(0.0119, 0.0057, 1).normalize()];
      return (point: THREE.Vector3) => directions.filter((d) => { ray.origin.copy(point); ray.direction.copy(d); return bvh.raycast(ray, THREE.DoubleSide).length % 2 === 1; }).length >= 2;
    };
    const inCube = inside(cube.geometry), inCutter = inside(createCutterFromLLMOutput(cutterAsResult(c)));
    let seed = 99;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    let material = 0, removed = 0;
    for (let i = 0; i < 40_000; i++) {
      const point = new THREE.Vector3(random() * 42, random() * 42, random() * 42);
      if (!inCube(point)) continue;
      material += 1;
      if (inCutter(point)) removed += 1;
    }
    expect(material).toBeGreaterThan(5000);
    expect(Math.abs(removed / material - share)).toBeLessThan(0.012);
  }, 120_000);

  it('a small sphere in the middle of a shell is a miss, and says so', async () => {
    const result = await measureCut(cubes, 'cut-test', cutter({ type: 'sphere', proportions: [0.1, 0.1, 0.1] }));
    expect(result.cubes).toHaveLength(70);
    expect(result.block[0]).toBeGreaterThan(30);        // it does bite the solid block
    const misses = result.cubes.filter(([removed], i) => classifyOutcome(removed / cubes.variations[i].volume, false) === 'miss').length;
    expect(misses).toBeGreaterThan(35);                  // and most hollow shells not at all
  }, 120_000);

  it('draws a cut cube: paper, ink, and accent where the cutter was', async () => {
    const c = cutter({ proportions: [0.6, 0.3, 0.8], position: [0, 0.6, 0], rotation: [0, 22, 0] });
    const { geometry } = await cutCube(cubes.block, c);
    const size = 96;
    const pixels = renderCube(geometry, { size });
    let paper = 0, accent = 0, dark = 0;
    for (let i = 0; i < pixels.length; i += 3) {
      const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
      if (r > 250 && g > 250 && b > 250) paper += 1;
      if (r - b > 40 && r > 150) accent += 1;
      if (r < 140 && g < 140 && b < 140) dark += 1; // ink lines, softened by anti-aliasing
    }
    expect(paper).toBeGreaterThan(size * size * 0.2);
    expect(accent).toBeGreaterThan(30);
    expect(dark).toBeGreaterThan(30);
    const png = renderCubePng(geometry, { size });
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(png.readUInt32BE(16)).toBe(size);
    expect(encodePng(new Uint8Array(12), 2, 2).length).toBeGreaterThan(50);
  });

  it('fingerprints the models and the cutting code', () => {
    const a = geometryFingerprint(REPO_ROOT);
    expect(a.fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(Object.keys(a.parts)).toContain('applyOperator_ts');
    expect(geometryFingerprint(REPO_ROOT).fingerprint).toBe(a.fingerprint);
  });
});

describe('outputs', () => {
  it('writes the three CSVs and a meta file that says the look is exploratory', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cuts-'));
    const records = [record('m1', 'a', 0, 0, cutter()), record('m1', 'c', 0, 0, cutter()), record('m2', 'a', 0, 0, cutter({ type: 'sphere' }))];
    const cuts = distinctCuts(records);
    const variations = [{ id: 'v-00', volume: 1000, triangles: 10 }, { id: 'v-01', volume: 2000, triangles: 10 }];
    const results = new Map<string, CutResult>();
    for (const cut of cuts) {
      results.set(cut.cutId, cut.cutter.type === 'box'
        ? { cutId: cut.cutId, block: [9261, 12, 0], cubes: [[100, 8, 0], [0, 0, 0]] }
        : { cutId: cut.cutId, block: [500, 12, 0], cubes: [[0, 0, 0], [1990, 4, 0]] });
    }
    const out = writeOutputs({ outDir: dir, batchId: 'b', records, cuts, results, variations, blockVolume: 74088, meta: { batch_id: 'b' } });
    expect(out.summary).toMatchObject({ cuts: 2, pairs: 4, miss: 2, partial: 1, near_total: 1, csg_error: 0, cuts_missing_every_cube: 0, cuts_missing_some_cube: 2 });
    const measurements = fs.readFileSync(out.measurements, 'utf8').trim().split('\n');
    expect(measurements[0]).toBe('cut_id,variation,volume_before_mm3,volume_removed_mm3,share_removed,cut_surface_triangles,outcome');
    expect(measurements).toHaveLength(5);
    expect(measurements.filter((l) => l.endsWith(',miss'))).toHaveLength(2);
    expect(measurements.some((l) => l.includes(',v-01,2000,1990,0.995,4,near_total'))).toBe(true);
    expect(fs.readFileSync(out.recordCuts, 'utf8').trim().split('\n')).toHaveLength(4);
    expect(fs.readFileSync(out.cuts, 'utf8').trim().split('\n')).toHaveLength(3);
    expect(JSON.parse(fs.readFileSync(out.meta, 'utf8')).exploratory).toMatch(/no target cube/);
    // …and the CSVs read back give the atlas the same measurements
    const back = resultsFromCsv(fs.readFileSync(out.measurements, 'utf8'), fs.readFileSync(out.cuts, 'utf8'), 74088);
    for (const cut of cuts) {
      expect(back.get(cut.cutId)!.cubes).toEqual(results.get(cut.cutId)!.cubes);
      expect(back.get(cut.cutId)!.block[0]).toBeCloseTo(results.get(cut.cutId)!.block[0], 0);
    }
    expect(() => writeOutputs({ outDir: dir, batchId: 'b', records, cuts, results: new Map(), variations, blockVolume: 74088, meta: {} })).toThrow(/did not finish/);
  });

  it('a cache line cut short by an interrupted run is recomputed, not trusted', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cache-')), 'c.ndjson');
    fs.writeFileSync(file, JSON.stringify({ cutId: 'cut-a', block: [1, 1, 0], cubes: [[1, 1, 0]] }) + '\n{"cutId":"cut-b","block":[1,1');
    expect([...readCache(file).keys()]).toEqual(['cut-a']);
    expect(readCache(path.join(os.tmpdir(), 'does-not-exist.ndjson')).size).toBe(0);
  });
});
