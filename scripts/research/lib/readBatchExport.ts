/**
 * Reads a batch export (research-data/<batch_id>/<batch_id>.jsonl.gz) back
 * into typed translation records — the starting point of every derived
 * analysis (spec principle 1: analyses run on the records, never on a derived
 * table).
 *
 * Read-only by construction: the file is opened for reading and nothing here
 * writes to Firestore or to the export. Research records are append-only.
 *
 * Cell, pin and replicate are not envelope fields — they live in the document
 * id (`…__cell-<x>[__p<k>]__r<n>`, see matrix.ts), so they are parsed from it
 * with the same helpers the CSV export uses.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { TranslationPass1, TranslationPass2 } from '../../../src/lib/operators/types.js';
import { cellFromDocId, pinFromDocId } from './exportBatch.js';

export interface ExportedTranslation {
  docId: string;
  recordId: string;
  batchId: string;
  baselineTag: string;
  memeId: string;
  /** sha256 over the meme document's stored fields at run time. */
  memeContentHash: string | null;
  language: string | null;
  /** "a": both passes live in one call. "c": Pass 1 frozen from an (a) record. */
  cell: 'a' | 'c';
  /** The reading this record belongs to: for (a) its own replicate index, for
   *  (c) the (a) replicate whose Pass 1 was frozen. */
  pin: number;
  /** Replicate index within the cell (and, for (c), within the pin). */
  replicate: number;
  /** record_id of the (a) record whose Pass 1 was frozen; null for (a). */
  frozenFrom: string | null;
  targetCube: string | null;
  compositionRef: string | null;
  pass1: TranslationPass1;
  pass2: TranslationPass2;
}

export interface BatchExport {
  batchId: string;
  file: string;
  /** sha256 of the .jsonl.gz bytes — pins derived outputs to one export. */
  sha256: string;
  totalLines: number;
  /** Records that are not usable translations (failed, or another kind),
   *  by reason. Empty for e2-base-001. */
  skipped: Record<string, number>;
  records: ExportedTranslation[];
}

export function batchExportPath(dataDir: string, batchId: string): string {
  return path.join(dataDir, batchId, `${batchId}.jsonl.gz`);
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(bytes).digest('hex');
}

/** Parses the lines of an export. Exported for tests. */
export function parseExportLines(batchId: string, lines: string[]): Pick<BatchExport, 'records' | 'skipped' | 'totalLines'> {
  const records: ExportedTranslation[] = [];
  const skipped: Record<string, number> = {};
  const skip = (reason: string) => { skipped[reason] = (skipped[reason] ?? 0) + 1; };
  let totalLines = 0;

  for (const line of lines) {
    if (!line.trim()) continue;
    totalLines += 1;
    const r = JSON.parse(line) as Record<string, any>;
    if (r.batch_id !== batchId) { skip('other batch'); continue; }
    if (r.kind !== 'translation') { skip(`kind ${String(r.kind)}`); continue; }
    const p = r.payload ?? {};
    if (p.parse_status !== 'ok' || !p.pass1?.parsed || !p.pass2?.parsed) { skip('failed record'); continue; }
    const docId = String(r._doc_id);
    const cell = cellFromDocId(docId);
    if (cell !== 'a' && cell !== 'c') { skip(`cell "${cell}"`); continue; }
    const pinText = pinFromDocId(docId);
    const replicate = Number(r.replicate_index);
    const mode = String(p.pass1_input_mode ?? '');
    records.push({
      docId,
      recordId: String(r.record_id),
      batchId: String(r.batch_id),
      baselineTag: String(r.baseline_tag ?? ''),
      memeId: String(p.meme_id),
      memeContentHash: typeof p.meme_content_hash === 'string' ? p.meme_content_hash : null,
      language: p.language ?? null,
      cell,
      pin: cell === 'a' ? replicate : Number(pinText),
      replicate,
      frozenFrom: mode.startsWith('frozen:') ? mode.slice('frozen:'.length) : null,
      targetCube: p.target_cube ?? null,
      compositionRef: p.composition_ref ?? null,
      pass1: p.pass1.parsed as TranslationPass1,
      pass2: p.pass2.parsed as TranslationPass2,
    });
  }
  return { records, skipped, totalLines };
}

/**
 * Where the export's bytes come from, in order:
 *   1. <dataDir>/<batch_id>/<batch_id>.jsonl.gz when it exists (a local
 *      export, or a checkout of the research-data branch);
 *   2. the `research-data` branch itself, read straight out of git
 *      (`origin/research-data`, fetched first when possible) — exports are
 *      never on main, and this spares copying a file between branches.
 */
export function loadExportBytes(dataDir: string, batchId: string, repoRoot: string): { bytes: Buffer; source: string } {
  const file = batchExportPath(dataDir, batchId);
  if (fs.existsSync(file)) return { bytes: fs.readFileSync(file), source: file };

  const git = (args: string[]) => execFileSync('git', args, { cwd: repoRoot, maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] });
  try { git(['fetch', '--quiet', 'origin', 'research-data']); } catch { /* offline: use what is already fetched */ }
  const inRepo = `research-data/${batchId}/${batchId}.jsonl.gz`;
  for (const ref of ['origin/research-data', 'research-data']) {
    try {
      const commit = git(['rev-parse', '--short', ref]).toString().trim();
      return { bytes: git(['show', `${ref}:${inRepo}`]), source: `${ref}@${commit}:${inRepo}` };
    } catch { /* try the next ref */ }
  }
  throw new Error(
    `No export for ${batchId}: looked for ${file} and for ${inRepo} on the research-data branch. ` +
    `Pass --data-dir <folder holding ${batchId}/${batchId}.jsonl.gz>.`,
  );
}

/** A derived text file kept beside the export (a CSV, a meta file): from the
 *  working copy when it is there, else from the research-data branch. */
export function loadDerivedText(dataDir: string, batchId: string, fileName: string, repoRoot: string): { text: string; source: string } | null {
  const file = path.join(dataDir, batchId, fileName);
  if (fs.existsSync(file)) return { text: fs.readFileSync(file, 'utf8'), source: file };
  const inRepo = `research-data/${batchId}/${fileName}`;
  for (const ref of ['origin/research-data', 'research-data']) {
    try {
      const text = execFileSync('git', ['show', `${ref}:${inRepo}`], { cwd: repoRoot, maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8');
      return { text, source: `${ref}:${inRepo}` };
    } catch { /* try the next ref */ }
  }
  return null;
}

export async function readBatchExport(dataDir: string, batchId: string, repoRoot: string): Promise<BatchExport> {
  const { bytes, source } = loadExportBytes(dataDir, batchId, repoRoot);
  const text = zlib.gunzipSync(bytes).toString('utf8');
  const parsed = parseExportLines(batchId, text.split('\n'));
  return { batchId, file: source, sha256: await sha256Hex(bytes), ...parsed };
}
