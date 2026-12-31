/**
 * research:cuts — build every distinct recorded cut of a batch as geometry.
 *
 *   npm run research:cuts -- --batch e2-base-001 [--workers 4] [--limit 20]
 *                            [--data-dir research-data] [--out-dir <dir>]
 *
 * For each distinct cutter in the batch's export, on each of the 70 shipped
 * variations (and on one reference solid), the cube is cut by the app's own
 * path — applyLLMOperator — and the result is measured. No model call, no
 * Firestore, nothing written to the records.
 *
 * EXPLORATORY. BASELINE-1 pinned no target cube (`target_cube: null` on every
 * record), so which cube a cut lands on was never declared before the run.
 * Everything this produces is a post-hoc look across all 70.
 *
 * Long-running (e2-base-001: 3,428 cuts × 71 solids ≈ 3–4 hours on 4 cores),
 * so it is resumable: finished cuts are appended to a cache file keyed by a
 * fingerprint of the models and the cutting code, and a re-run picks up where
 * it stopped. Writes three CSVs (see writeOutputs).
 */

import { fork, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { LLMCutterResult } from '../../../src/lib/operators/types.js';
import { readBatchExport, type ExportedTranslation } from '../lib/readBatchExport.js';
import { BLOCK_ID, cutCube, geometryFingerprint, loadCubes, type Cube } from './cubes.js';
import { distinctCuts, cutIdOf, canonicalCutter, type DistinctCut } from './distinctCuts.js';
import { classifyOutcome, cutSurfaceTriangles, enclosedVolume, MISS_BELOW, NEAR_TOTAL_FROM } from './measure.js';

const THIS_FILE = fileURLToPath(import.meta.url);
export const REPO_ROOT = path.resolve(path.dirname(THIS_FILE), '../../..');

/** One solid's measurement for one cut: [volume removed mm³, cut-surface
 *  triangles, 1 when the app's subtraction threw]. */
type Measured = [number, number, 0 | 1];

export interface CutResult {
  cutId: string;
  block: Measured;
  /** In variation order v-00 … v-69. */
  cubes: Measured[];
}

// ---------------------------------------------------------------------------
// Worker: loads the cubes once, then measures cuts as they arrive
// ---------------------------------------------------------------------------

async function measureOne(cube: Cube, cutter: LLMCutterResult): Promise<Measured> {
  const { geometry, csgError } = await cutCube(cube, cutter);
  const removed = cube.volume - enclosedVolume(geometry);
  const triangles = cutSurfaceTriangles(geometry);
  geometry.dispose();
  return [Math.round(removed * 1000) / 1000, triangles, csgError ? 1 : 0];
}

export async function measureCut(cubes: { variations: Cube[]; block: Cube }, cutId: string, cutter: LLMCutterResult): Promise<CutResult> {
  const block = await measureOne(cubes.block, cutter);
  const measured: Measured[] = [];
  for (const cube of cubes.variations) measured.push(await measureOne(cube, cutter));
  return { cutId, block, cubes: measured };
}

async function workerMain(): Promise<void> {
  const cubes = await loadCubes(REPO_ROOT);
  process.on('message', (message: { cutId: string; cutter: LLMCutterResult } | 'stop') => {
    if (message === 'stop') process.exit(0);
    void measureCut(cubes, message.cutId, message.cutter).then((result) => process.send!(result));
  });
  process.send!('ready');
}

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

export function cachePath(batchId: string, fingerprint: string): string {
  return path.join(REPO_ROOT, '.research-cache', 'cuts', `${batchId}-${fingerprint}.ndjson`);
}

export function readCache(file: string): Map<string, CutResult> {
  const done = new Map<string, CutResult>();
  if (!fs.existsSync(file)) return done;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const result = JSON.parse(line) as CutResult;
      if (result.cutId && Array.isArray(result.cubes)) done.set(result.cutId, result);
    } catch { /* a line cut short by an interrupted run — recomputed */ }
  }
  return done;
}

/**
 * Measurements back out of the committed CSVs — so the atlas can be redrawn
 * from what is on the research-data branch without repeating the build.
 * Volumes come back at the CSV's precision (0.1 mm³), which is finer than
 * anything the atlas draws.
 */
export function resultsFromCsv(measurementsCsv: string, cutsCsv: string, blockVolume: number): Map<string, CutResult> {
  const results = new Map<string, CutResult>();
  const rows = (csv: string) => csv.split('\n').slice(1).filter((l) => l.trim()).map((l) => l.split(','));
  const cutsHeader = cutsCsv.split('\n')[0].split(',');
  const blockColumn = cutsHeader.indexOf('block_share');
  for (const cells of rows(cutsCsv)) {
    results.set(cells[0], { cutId: cells[0], block: [Number(cells[blockColumn]) * blockVolume, 0, 0], cubes: [] });
  }
  for (const [cutId, , , removed, , triangles, outcome] of rows(measurementsCsv)) {
    const entry = results.get(cutId);
    if (!entry) throw new Error(`measurement for ${cutId}, which the cuts file does not list`);
    entry.cubes.push([Number(removed), Number(triangles), outcome === 'csg_error' ? 1 : 0]);
  }
  return results;
}

// ---------------------------------------------------------------------------
// Outputs
// ---------------------------------------------------------------------------

const csvLine = (cells: Array<string | number>) => cells.map((c) => {
  const s = String(c);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}).join(',');

const round = (value: number, digits: number) => { const f = 10 ** digits; return Math.round(value * f) / f; };

export interface OutputPaths { cuts: string; measurements: string; recordCuts: string; meta: string }

export function outputPaths(outDir: string, batchId: string): OutputPaths {
  return {
    cuts: path.join(outDir, `${batchId}-cuts.csv`),
    measurements: path.join(outDir, `${batchId}-cut-measurements.csv`),
    recordCuts: path.join(outDir, `${batchId}-record-cuts.csv`),
    meta: path.join(outDir, `${batchId}-cuts.meta.json`),
  };
}

export function writeOutputs(args: {
  outDir: string;
  batchId: string;
  records: ExportedTranslation[];
  cuts: DistinctCut[];
  results: Map<string, CutResult>;
  variations: Array<{ id: string; volume: number; triangles: number }>;
  blockVolume: number;
  meta: Record<string, unknown>;
}): OutputPaths & { summary: Record<string, number> } {
  const { outDir, batchId, records, cuts, results, variations, blockVolume } = args;
  fs.mkdirSync(outDir, { recursive: true });
  const paths = outputPaths(outDir, batchId);

  const cutRows: string[] = [csvLine([
    'cut_id', 'cutter', 'prop_x', 'prop_y', 'prop_z', 'pos_x', 'pos_y', 'pos_z', 'rot_x', 'rot_y', 'rot_z',
    'records', 'memes', 'block_share',
    'share_removed_mean', 'share_removed_median', 'share_removed_min', 'share_removed_max',
    'cubes_missed', 'cubes_near_total', 'cubes_csg_error',
  ])];
  const measurementRows: string[] = [csvLine([
    'cut_id', 'variation', 'volume_before_mm3', 'volume_removed_mm3', 'share_removed', 'cut_surface_triangles', 'outcome',
  ])];

  // Two ways to count: each distinct cutter once (pairs, miss), and each record's
  // cutter once (record_pairs, record_miss) — a cutter recorded by 40 records counts 40 times.
  const summary = {
    cuts: cuts.length, pairs: 0, miss: 0, partial: 0, near_total: 0, csg_error: 0,
    cuts_missing_every_cube: 0, cuts_missing_some_cube: 0,
    records: 0, record_pairs: 0, record_miss: 0, records_missing_some_cube: 0,
  };

  for (const cut of cuts) {
    const result = results.get(cut.cutId);
    if (!result) throw new Error(`no measurement for ${cut.cutId} — the build did not finish`);
    const shares: number[] = [];
    const counts = { miss: 0, partial: 0, near_total: 0, csg_error: 0 };
    result.cubes.forEach(([removed, triangles, error], i) => {
      const cube = variations[i];
      const share = removed / cube.volume;
      const outcome = classifyOutcome(share, error === 1);
      counts[outcome] += 1;
      shares.push(share);
      measurementRows.push(csvLine([
        cut.cutId, cube.id, round(cube.volume, 1), round(removed, 1), round(share, 5), triangles, outcome,
      ]));
    });
    const sorted = [...shares].sort((a, b) => a - b);
    const median = (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.ceil((sorted.length - 1) / 2)]) / 2;
    const c = cut.cutter;
    cutRows.push(csvLine([
      cut.cutId, c.type, ...c.proportions, ...c.position, ...c.rotation,
      cut.docIds.length, cut.memeIds.length, round(result.block[0] / blockVolume, 5),
      round(shares.reduce((a, b) => a + b, 0) / shares.length, 5), round(median, 5), round(sorted[0], 5), round(sorted[sorted.length - 1], 5),
      counts.miss, counts.near_total, counts.csg_error,
    ]));
    summary.pairs += shares.length;
    summary.miss += counts.miss;
    summary.partial += counts.partial;
    summary.near_total += counts.near_total;
    summary.csg_error += counts.csg_error;
    if (counts.miss === shares.length) summary.cuts_missing_every_cube += 1;
    if (counts.miss > 0) summary.cuts_missing_some_cube += 1;
    summary.records += cut.docIds.length;
    summary.record_pairs += shares.length * cut.docIds.length;
    summary.record_miss += counts.miss * cut.docIds.length;
    if (counts.miss > 0) summary.records_missing_some_cube += cut.docIds.length;
  }

  const recordRows: string[] = [csvLine(['doc_id', 'record_id', 'meme_id', 'cell', 'pin', 'replicate', 'cut_id'])];
  for (const record of [...records].sort((a, b) => (a.docId < b.docId ? -1 : 1))) {
    recordRows.push(csvLine([
      record.docId, record.recordId, record.memeId, record.cell, record.pin, record.replicate,
      cutIdOf(canonicalCutter(record.pass2.cutter)),
    ]));
  }

  fs.writeFileSync(paths.cuts, cutRows.join('\n') + '\n');
  fs.writeFileSync(paths.measurements, measurementRows.join('\n') + '\n');
  fs.writeFileSync(paths.recordCuts, recordRows.join('\n') + '\n');
  fs.writeFileSync(paths.meta, JSON.stringify({
    ...args.meta,
    exploratory: 'BASELINE-1 pinned no target cube (target_cube: null on every record). Which cube a cut lands on was not declared before the run; every number here is a post-hoc look across all 70 variations.',
    definitions: {
      cut: 'the Pass-2 cutter as recorded: type, proportions, position, rotation — the only fields the app\'s cutting path reads',
      volume_before_mm3: 'enclosed volume of the variation\'s mesh as the app loads it (a thin shell, not a 42 mm solid)',
      volume_removed_mm3: 'volume_before minus the enclosed volume of the mesh applyLLMOperator returns',
      share_removed: 'volume_removed / volume_before',
      outcome: { miss: `share_removed < ${MISS_BELOW}`, near_total: `share_removed >= ${NEAR_TOTAL_FROM}`, partial: 'anything between', csg_error: 'the app\'s subtraction threw and returned the cube uncut' },
      block_share: `share of a solid 42 mm block (${round(blockVolume, 0)} mm³, not one of the 70) the same cutter removes — the size of the cut regardless of which cube it meets`,
      cut_surface_triangles: 'triangles in the result that came from the cutter (the new surface the cut leaves)',
    },
    variations: variations.map((v) => ({ id: v.id, volume_mm3: round(v.volume, 1), triangles: v.triangles })),
    summary,
  }, null, 2) + '\n');
  return { ...paths, summary };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      batch: { type: 'string' },
      'data-dir': { type: 'string' },
      'out-dir': { type: 'string' },
      workers: { type: 'string' },
      limit: { type: 'string' },
    },
  });
  if (!values.batch) throw new Error('--batch <batch_id> is required (e.g. --batch e2-base-001)');
  const batchId = values.batch;
  const dataDir = path.resolve(values['data-dir'] ?? path.join(REPO_ROOT, 'research-data'));
  const outDir = path.resolve(values['out-dir'] ?? path.join(REPO_ROOT, 'research-data', batchId));
  const workers = Math.max(1, Number(values.workers ?? Math.max(1, os.cpus().length)));

  const exported = await readBatchExport(dataDir, batchId, REPO_ROOT);
  let cuts = distinctCuts(exported.records);
  const allCuts = cuts.length;
  if (values.limit) cuts = cuts.slice(0, Number(values.limit));
  const { fingerprint, parts } = geometryFingerprint(REPO_ROOT);
  const cacheFile = cachePath(batchId, fingerprint);
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  const results = readCache(cacheFile);
  const pending = cuts.filter((cut) => !results.has(cut.cutId));

  console.log(`${batchId}: ${exported.records.length} records → ${allCuts} distinct cuts` + (values.limit ? ` (limited to ${cuts.length})` : ''));
  console.log(`export: ${exported.file}`);
  console.log(`geometry fingerprint ${fingerprint}; cache ${path.relative(REPO_ROOT, cacheFile)} holds ${cuts.length - pending.length} of ${cuts.length}`);

  if (pending.length > 0) {
    console.log(`building ${pending.length} cuts × 71 solids on ${workers} worker(s)…`);
    const cacheStream = fs.createWriteStream(cacheFile, { flags: 'a' });
    const started = Date.now();
    let next = 0;
    let finished = 0;
    await new Promise<void>((resolve, reject) => {
      const children: ChildProcess[] = [];
      const feed = (child: ChildProcess) => {
        if (next < pending.length) {
          const cut = pending[next++];
          child.send({ cutId: cut.cutId, cutter: cut.cutter });
        } else {
          child.send('stop');
        }
      };
      for (let w = 0; w < Math.min(workers, pending.length); w++) {
        const child = fork(THIS_FILE, ['--cuts-worker'], { execArgv: process.execArgv });
        children.push(child);
        child.on('message', (message: CutResult | 'ready') => {
          if (message !== 'ready') {
            results.set(message.cutId, message);
            cacheStream.write(JSON.stringify(message) + '\n');
            finished += 1;
            if (finished % 25 === 0 || finished === pending.length) {
              const perCut = (Date.now() - started) / finished;
              const left = Math.round(((pending.length - finished) * perCut) / 60000);
              console.log(`  ${finished}/${pending.length} cuts — about ${left} min left`);
            }
            if (finished === pending.length) { cacheStream.end(); resolve(); }
          }
          feed(child);
        });
        child.on('error', reject);
        child.on('exit', (code) => { if (code) reject(new Error(`worker exited with code ${code}`)); });
      }
    });
  }

  // Volumes of the uncut solids, for the share columns.
  const cubes = await loadCubes(REPO_ROOT);
  const written = writeOutputs({
    outDir, batchId, records: exported.records, cuts, results,
    variations: cubes.variations.map((c) => ({ id: c.id, volume: c.volume, triangles: c.triangles })),
    blockVolume: cubes.block.volume,
    meta: {
      batch_id: batchId,
      export_source: exported.file,
      export_sha256: exported.sha256,
      records: exported.records.length,
      distinct_cuts: allCuts,
      cuts_built: cuts.length,
      geometry_fingerprint: fingerprint,
      geometry_fingerprint_parts: parts,
      cutting_path: 'src/lib/operators/applyOperator.ts applyLLMOperator, on cubes from src/lib/cube/csgUtils.ts getVariationGeometryAsync',
      reference_solid: BLOCK_ID,
    },
  });
  const s = written.summary;
  console.log(`\n${s.cuts} cuts × ${cubes.variations.length} cubes = ${s.pairs} cut cubes`);
  console.log(`  miss (removes < ${MISS_BELOW * 100}% of the cube): ${s.miss} (${(100 * s.miss / s.pairs).toFixed(1)}%)`);
  console.log(`  near-total (removes ≥ ${NEAR_TOTAL_FROM * 100}%): ${s.near_total} (${(100 * s.near_total / s.pairs).toFixed(1)}%)`);
  console.log(`  subtraction errors: ${s.csg_error}`);
  console.log(`  cuts that miss every cube: ${s.cuts_missing_every_cube}; cuts that miss at least one: ${s.cuts_missing_some_cube}`);
  console.log(`  counted per record (${s.records} records × ${cubes.variations.length} cubes): ${s.record_miss} of ${s.record_pairs} miss (${(100 * s.record_miss / s.record_pairs).toFixed(1)}%); records whose cut misses at least one cube: ${s.records_missing_some_cube}`);
  for (const file of [written.cuts, written.measurements, written.recordCuts, written.meta]) console.log(`wrote ${path.relative(REPO_ROOT, file)}`);
}

if (process.argv.includes('--cuts-worker') && path.resolve(process.argv[1] ?? '') === THIS_FILE) {
  workerMain().catch((error) => { console.error(error); process.exit(1); });
} else if (process.argv[1] && path.resolve(process.argv[1]) === THIS_FILE) {
  main().then(() => process.exit(0), (error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
}
