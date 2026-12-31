/**
 * research:atlas — the cut atlas of a batch: pictures of the cut cubes,
 * organised by meme.
 *
 *   npm run research:atlas -- --batch e2-base-001 [--memes 1,7,23] [--workers 4]
 *                             [--out-dir <dir>] [--memes-dir <dir>] [--allow-partial]
 *
 * Needs the measurements from research:cuts (it reads the same cache) and,
 * for the meme pictures, the sidecar from research:memes. Every picture is a
 * cube cut again by the app's own path (applyLLMOperator) and drawn by the
 * renderer in render.ts; pictures are cached on disk so a re-run only prints.
 *
 * EXPLORATORY, and every sheet says so: BASELINE-1 pinned no target cube.
 *
 * Sheets: 1 how to read + how many cuts miss · 2 the 70 cubes ·
 * then two per meme — A: its ten readings × eleven translations on one
 * reference cube; B: its most recorded cut on all 70 cubes, with how much
 * the removed share moves from one translation to the next and from one cube
 * to the next.
 */

import { fork, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { LLMCutterResult } from '../../../src/lib/operators/types.js';
import { loadDerivedText, readBatchExport, type ExportedTranslation } from '../lib/readBatchExport.js';
import { documentHtml, downscaleImages, htmlToPdf } from '../lib/sheet.js';
import { buildAtlasSheets, type AtlasData, type AtlasMeme, type Picture } from './atlasSheets.js';
import { cachePath, readCache, resultsFromCsv } from './build.js';
import { BLOCK_ID, cutCube, cutterAsResult, geometryFingerprint, loadCubes } from './cubes.js';
import { canonicalCutter, cutIdOf } from './distinctCuts.js';
import { classifyOutcome } from './measure.js';
import { renderCubePng } from './render.js';

const THIS_FILE = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(THIS_FILE), '../../..');

export const PICTURE_PX = 160;
const LEGEND_PX = 560;
const BLOCK_PX = 300;

interface RenderTask { key: string; cubeId: string; cutter: LLMCutterResult | null; size: number; ghost: boolean }

// ---------------------------------------------------------------------------
// Render worker
// ---------------------------------------------------------------------------

async function workerMain(): Promise<void> {
  const cubes = await loadCubes(REPO_ROOT);
  const byId = new Map([...cubes.variations, cubes.block].map((c) => [c.id, c]));
  const { createCutterFromLLMOutput } = await import('../../../src/lib/operators/applyOperator.js');
  process.on('message', (task: RenderTask | 'stop') => {
    if (task === 'stop') process.exit(0);
    void (async () => {
      const cube = byId.get(task.cubeId)!;
      let png: Buffer;
      if (!task.cutter) {
        png = renderCubePng(cube.geometry, { size: task.size });
      } else {
        const { geometry } = await cutCube(cube, task.cutter);
        const log = console.log; console.log = () => {};
        const ghost = task.ghost ? createCutterFromLLMOutput(cutterAsResult(task.cutter)) : null;
        console.log = log;
        png = renderCubePng(geometry, { size: task.size, ghost });
        geometry.dispose();
        ghost?.dispose();
      }
      process.send!({ key: task.key, png: png.toString('base64') });
    })();
  });
  process.send!('ready');
}

async function renderAll(tasks: RenderTask[], cacheDir: string, workers: number): Promise<void> {
  fs.mkdirSync(cacheDir, { recursive: true });
  const pending = tasks.filter((task) => !fs.existsSync(path.join(cacheDir, `${task.key}.png`)));
  if (pending.length === 0) return;
  console.log(`drawing ${pending.length} pictures (${tasks.length - pending.length} already drawn) on ${workers} worker(s)…`);
  const started = Date.now();
  let next = 0, finished = 0;
  await new Promise<void>((resolve, reject) => {
    const feed = (child: ChildProcess) => {
      if (next < pending.length) child.send(pending[next++]); else child.send('stop');
    };
    for (let w = 0; w < Math.min(workers, pending.length); w++) {
      const child = fork(THIS_FILE, ['--atlas-worker'], { execArgv: process.execArgv });
      child.on('message', (message: { key: string; png: string } | 'ready') => {
        if (message !== 'ready') {
          fs.writeFileSync(path.join(cacheDir, `${message.key}.png`), Buffer.from(message.png, 'base64'));
          finished += 1;
          if (finished % 500 === 0 || finished === pending.length) {
            const left = Math.round(((pending.length - finished) * (Date.now() - started)) / finished / 60000);
            console.log(`  ${finished}/${pending.length} pictures — about ${left} min left`);
          }
          if (finished === pending.length) resolve();
        }
        feed(child);
      });
      child.on('error', reject);
      child.on('exit', (code) => { if (code) reject(new Error(`render worker exited with code ${code}`)); });
    }
  });
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const median = (values: number[]) => {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  return (s[Math.floor((s.length - 1) / 2)] + s[Math.ceil((s.length - 1) / 2)]) / 2;
};

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      batch: { type: 'string' },
      'data-dir': { type: 'string' },
      'out-dir': { type: 'string' },
      'memes-dir': { type: 'string' },
      memes: { type: 'string' },
      workers: { type: 'string' },
      'allow-partial': { type: 'boolean' },
      date: { type: 'string' },
      'html-only': { type: 'boolean' },
    },
  });
  if (!values.batch) throw new Error('--batch <batch_id> is required (e.g. --batch e2-base-001)');
  const batchId = values.batch;
  const dataDir = path.resolve(values['data-dir'] ?? path.join(REPO_ROOT, 'research-data'));
  const outDir = path.resolve(values['out-dir'] ?? path.join(REPO_ROOT, 'research-data', batchId));
  const memesDir = path.resolve(values['memes-dir'] ?? path.join(REPO_ROOT, 'research-data', `${batchId}-memes`));
  const workers = Math.max(1, Number(values.workers ?? os.cpus().length));
  fs.mkdirSync(outDir, { recursive: true });

  const exported = await readBatchExport(dataDir, batchId, REPO_ROOT);
  const { fingerprint } = geometryFingerprint(REPO_ROOT);
  const cubes = await loadCubes(REPO_ROOT);
  // Measurements: this machine's build cache when it has them, otherwise the
  // CSVs committed beside the export (so the atlas can be redrawn without
  // repeating a two-hour build).
  let results = readCache(cachePath(batchId, fingerprint));
  const wantedCuts = new Set(exported.records.map((r) => cutIdOf(canonicalCutter(r.pass2.cutter))));
  if ([...wantedCuts].some((id) => !results.has(id))) {
    const measurements = loadDerivedText(dataDir, batchId, `${batchId}-cut-measurements.csv`, REPO_ROOT);
    const cutsFile = loadDerivedText(dataDir, batchId, `${batchId}-cuts.csv`, REPO_ROOT);
    const metaFile = loadDerivedText(dataDir, batchId, `${batchId}-cuts.meta.json`, REPO_ROOT);
    if (measurements && cutsFile) {
      const builtWith = metaFile ? (JSON.parse(metaFile.text).geometry_fingerprint as string | undefined) : undefined;
      if (builtWith && builtWith !== fingerprint) {
        console.log(`note: the committed measurements were built with geometry ${builtWith}; the models or cutting code here are ${fingerprint}. Pictures are drawn with the code here — re-run research:cuts if the two should agree.`);
      }
      results = resultsFromCsv(measurements.text, cutsFile.text, cubes.block.volume);
      console.log(`measurements: ${measurements.source}`);
    }
  }
  const variationIds = cubes.variations.map((c) => c.id);
  const volumes = cubes.variations.map((c) => c.volume);

  const cutOf = (r: ExportedTranslation) => canonicalCutter(r.pass2.cutter);
  const allCutIds = new Set(exported.records.map((r) => cutIdOf(cutOf(r))));
  const missing = [...allCutIds].filter((id) => !results.has(id));
  if (missing.length > 0 && !values['allow-partial']) {
    throw new Error(`${missing.length} of ${allCutIds.size} cuts have no measurement yet — run \`npm run research:cuts -- --batch ${batchId}\` first (or pass --allow-partial for a draft).`);
  }

  /** share removed on each of the 70 cubes, or null when not measured */
  const sharesOf = (cutId: string): number[] | null => {
    const result = results.get(cutId);
    return result ? result.cubes.map(([removed], i) => removed / volumes[i]) : null;
  };

  // --- overall numbers (front sheet) ----------------------------------------
  const overall = { cuts: 0, pairs: 0, miss: 0, partial: 0, nearTotal: 0, csgError: 0, cutsMissingEvery: 0, cutsMissingSome: 0, recordPairs: 0, recordMiss: 0, recordsMissingSome: 0 };
  const histogram = new Array<number>(60).fill(0); // 0–30% in half-point bins
  const missByCube = new Array<number>(variationIds.length).fill(0);
  const byType = new Map<string, { pairs: number; miss: number; cuts: number }>();
  const typeOfCut = new Map<string, string>();
  const recordsOfCut = new Map<string, number>();
  for (const r of exported.records) {
    const id = cutIdOf(cutOf(r));
    typeOfCut.set(id, r.pass2.cutter.type);
    recordsOfCut.set(id, (recordsOfCut.get(id) ?? 0) + 1);
  }
  const allShares: number[] = [];
  for (const cutId of [...allCutIds].sort()) {
    const result = results.get(cutId);
    if (!result) continue;
    overall.cuts += 1;
    let misses = 0;
    const type = typeOfCut.get(cutId)!;
    const t = byType.get(type) ?? { pairs: 0, miss: 0, cuts: 0 };
    t.cuts += 1;
    result.cubes.forEach(([removed, , error], i) => {
      const share = removed / volumes[i];
      const outcome = classifyOutcome(share, error === 1);
      overall.pairs += 1; t.pairs += 1;
      if (outcome === 'miss') { overall.miss += 1; misses += 1; missByCube[i] += 1; t.miss += 1; }
      else if (outcome === 'near_total') overall.nearTotal += 1;
      else if (outcome === 'csg_error') overall.csgError += 1;
      else overall.partial += 1;
      histogram[Math.min(histogram.length - 1, Math.max(0, Math.floor(share * 200)))] += 1;
      allShares.push(share);
    });
    byType.set(type, t);
    if (misses === result.cubes.length) overall.cutsMissingEvery += 1;
    if (misses > 0) overall.cutsMissingSome += 1;
    const recorded = recordsOfCut.get(cutId) ?? 0;
    overall.recordPairs += result.cubes.length * recorded;
    overall.recordMiss += misses * recorded;
    if (misses > 0) overall.recordsMissingSome += recorded;
  }

  // Reference cube for the reading sheets: the variation whose miss rate is
  // the median of the 70 (ties → lowest id). A typical cube, chosen by rule.
  const order = missByCube.map((m, i) => [m, i] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const referenceIndex = order[Math.floor((order.length - 1) / 2)][1];
  const referenceId = variationIds[referenceIndex];

  // --- per meme ---------------------------------------------------------------
  const memeIds = [...new Set(exported.records.map((r) => r.memeId))].sort();
  const wanted = values.memes ? new Set(values.memes.split(',').map((n) => Number(n.trim()))) : null;
  const sidecarFile = path.join(memesDir, 'memes-all.json');
  const sidecar: Array<{ id: string; image_file: string | null }> = fs.existsSync(sidecarFile)
    ? JSON.parse(fs.readFileSync(sidecarFile, 'utf8')).memes : [];
  if (sidecar.length === 0) console.log(`no meme sidecar at ${path.relative(REPO_ROOT, sidecarFile)} — sheets will carry the meme id without its picture (run research:memes)`);

  const tasks = new Map<string, RenderTask>();
  const picture = (cubeId: string, cutter: LLMCutterResult | null, size: number, ghost = true): Picture => {
    const key = `${cutter ? cutIdOf(cutter) : 'uncut'}-${cubeId}-${size}${cutter && !ghost ? '-plain' : ''}`;
    if (!tasks.has(key)) tasks.set(key, { key, cubeId, cutter, size, ghost });
    return { key };
  };

  const memes: AtlasMeme[] = [];
  memeIds.forEach((memeId, index) => {
    const number = index + 1;
    if (wanted && !wanted.has(number)) return;
    const own = exported.records.filter((r) => r.memeId === memeId);
    const readingIds = [...new Set(own.map((r) => r.pin))].sort((a, b) => a - b);
    const cell = (r: ExportedTranslation) => {
      const cutter = cutOf(r);
      const cutId = cutIdOf(cutter);
      const shares = sharesOf(cutId);
      return {
        cutId,
        operator: r.pass2.operator as string,
        cutterType: cutter.type as string,
        picture: picture(referenceId, cutter, PICTURE_PX),
        shareOnReference: shares ? shares[referenceIndex] : null,
        medianShare: shares ? median(shares) : null,
        shares,
      };
    };
    const readings = readingIds.map((pin) => {
      const live = own.find((r) => r.cell === 'a' && r.pin === pin) ?? null;
      const frozen = own.filter((r) => r.cell === 'c' && r.pin === pin).sort((a, b) => a.replicate - b.replicate);
      return {
        pin,
        moves: (live ?? frozen[0])?.pass1.rhetorical_moves ?? [],
        live: live ? cell(live) : null,
        frozen: frozen.map(cell),
      };
    });

    // The meme's most recorded cut (ties → lowest cut id), on all 70 cubes.
    const counts = new Map<string, { n: number; cutter: LLMCutterResult }>();
    for (const r of own) {
      const cutter = cutOf(r);
      const id = cutIdOf(cutter);
      const entry = counts.get(id) ?? { n: 0, cutter };
      entry.n += 1;
      counts.set(id, entry);
    }
    const [featuredId, featured] = [...counts.entries()].sort((a, b) => b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1))[0];
    const featuredShares = sharesOf(featuredId);
    const featuredResult = results.get(featuredId);

    // Across the meme's records, per cube: how the removed share is spread.
    const perCube = variationIds.map((_, i) => {
      const column = own.map((r) => sharesOf(cutIdOf(cutOf(r)))).filter((s): s is number[] => !!s).map((s) => s[i]).sort((a, b) => a - b);
      if (column.length === 0) return null;
      const q = (p: number) => column[Math.min(column.length - 1, Math.max(0, Math.round(p * (column.length - 1))))];
      return { min: column[0], q1: q(0.25), median: q(0.5), q3: q(0.75), max: column[column.length - 1] };
    });
    const memeShares = own.flatMap((r) => sharesOf(cutIdOf(cutOf(r))) ?? []);

    const side = sidecar.find((m) => m.id === memeId);
    memes.push({
      number,
      memeId,
      imageFile: side?.image_file ? path.join(memesDir, side.image_file) : null,
      image: null,
      records: own.length,
      distinctCuts: counts.size,
      cutterTypes: Object.entries(own.reduce<Record<string, number>>((acc, r) => { acc[r.pass2.cutter.type] = (acc[r.pass2.cutter.type] ?? 0) + 1; return acc; }, {})).sort((a, b) => b[1] - a[1]),
      operators: Object.entries(own.reduce<Record<string, number>>((acc, r) => { acc[r.pass2.operator] = (acc[r.pass2.operator] ?? 0) + 1; return acc; }, {})).sort((a, b) => b[1] - a[1]),
      missShare: memeShares.length ? memeShares.filter((s) => classifyOutcome(s, false) === 'miss').length / memeShares.length : null,
      medianShare: memeShares.length ? median(memeShares) : null,
      readings,
      featured: {
        cutId: featuredId,
        cutter: featured.cutter,
        timesRecorded: featured.n,
        blockPicture: picture(BLOCK_ID, featured.cutter, BLOCK_PX),
        blockShare: featuredResult ? featuredResult.block[0] / cubes.block.volume : null,
        onCubes: variationIds.map((id, i) => ({
          variation: id,
          picture: picture(id, featured.cutter, PICTURE_PX),
          share: featuredShares ? featuredShares[i] : null,
        })),
      },
      perCube,
    });
  });

  // front matter pictures
  const legendRecord = exported.records.find((r) => {
    const shares = sharesOf(cutIdOf(cutOf(r)));
    return r.pass2.cutter.type === 'box' && shares !== null && shares[referenceIndex] > 0.05;
  }) ?? exported.records[0];
  const legendPicture = picture(referenceId, cutOf(legendRecord), LEGEND_PX);
  const uncut = variationIds.map((id) => picture(id, null, PICTURE_PX));

  const pictureDir = path.join(REPO_ROOT, '.research-cache', 'pictures', fingerprint);
  await renderAll([...tasks.values()], pictureDir, workers);

  // meme photographs, scaled for print
  const thumbs = await downscaleImages(memes.map((m) => m.imageFile ?? ''), 900);
  memes.forEach((m, i) => { m.image = thumbs[i]; });

  const data: AtlasData = {
    batchId,
    exportSha256: exported.sha256,
    appCommit: (await import('node:child_process')).execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT }).toString().trim(),
    generatedOn: values.date ?? new Date().toISOString().slice(0, 10),
    fingerprint,
    records: exported.records.length,
    totalMemes: memeIds.length,
    partial: missing.length > 0,
    referenceId,
    overall,
    histogram,
    medianShareAll: median(allShares),
    byType: [...byType.entries()].map(([type, t]) => ({ type, ...t })).sort((a, b) => b.pairs - a.pairs),
    cubes: cubes.variations.map((c, i) => ({ id: c.id, volume: c.volume, missShare: overall.cuts ? missByCube[i] / overall.cuts : null, picture: uncut[i] })),
    blockVolume: cubes.block.volume,
    legendPicture,
    legendCutter: cutOf(legendRecord),
    memes,
    pictureHref: (p: Picture) => `data:image/png;base64,${fs.readFileSync(path.join(pictureDir, `${p.key}.png`)).toString('base64')}`,
  };

  const sheets = buildAtlasSheets(data);
  const html = documentHtml(REPO_ROOT, `${batchId} — cut atlas`, sheets);
  const suffix = wanted ? `-draft-${[...wanted].join('-')}` : '';
  const pdfFile = path.join(outDir, `${batchId}-cut-atlas${suffix}.pdf`);
  if (values['html-only']) {
    fs.writeFileSync(pdfFile.replace(/\.pdf$/, '.html'), html);
  } else {
    await htmlToPdf(html, pdfFile);
    console.log(`wrote ${path.relative(REPO_ROOT, pdfFile)} — ${sheets.length} sheets, ${(fs.statSync(pdfFile).size / 1e6).toFixed(1)} MB`);
  }
  console.log(`reference cube for the reading sheets: ${referenceId} (median miss rate of the 70)`);
  if (overall.pairs) console.log(`of ${overall.pairs} cut cubes: ${overall.miss} miss (${(100 * overall.miss / overall.pairs).toFixed(1)}%), ${overall.nearTotal} near-total, ${overall.csgError} subtraction errors`);
}

if (process.argv.includes('--atlas-worker')) {
  workerMain().catch((error) => { console.error(error); process.exit(1); });
} else if (process.argv[1] && path.resolve(process.argv[1]) === THIS_FILE) {
  main().then(() => process.exit(0), (error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
}
