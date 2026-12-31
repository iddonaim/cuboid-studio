/**
 * The distinct recorded cuts of a batch.
 *
 * A "cut" is exactly what the app's cutting path reads from a translation:
 * the Pass-2 cutter's type, proportions, position and rotation (operator,
 * targets, magnitude and decay are provenance — never read by geometry, see
 * LLMOperatorResult). Two records are the same cut when those ten values are
 * identical as recorded; no rounding, no tolerance.
 */

import { createHash } from 'node:crypto';
import type { LLMCutterResult } from '../../../src/lib/operators/types.js';
import type { ExportedTranslation } from '../lib/readBatchExport.js';

export interface DistinctCut {
  /** "cut-" + first 10 hex of sha256 over the canonical cutter. Stable across
   *  runs and batches: the same recorded cutter always gets the same id. */
  cutId: string;
  cutter: LLMCutterResult;
  /** doc ids of the records that produced this cutter, in export order. */
  docIds: string[];
  memeIds: string[];
}

export function canonicalCutter(cutter: LLMCutterResult): LLMCutterResult {
  const triple = (v: readonly number[]): [number, number, number] => [Number(v[0]), Number(v[1]), Number(v[2])];
  return {
    type: cutter.type,
    proportions: triple(cutter.proportions),
    position: triple(cutter.position),
    rotation: triple(cutter.rotation),
  };
}

export function cutIdOf(cutter: LLMCutterResult): string {
  const c = canonicalCutter(cutter);
  const key = JSON.stringify([c.type, c.proportions, c.position, c.rotation]);
  return 'cut-' + createHash('sha256').update(key).digest('hex').slice(0, 10);
}

/** Distinct cuts, sorted by id (deterministic output order). */
export function distinctCuts(records: ExportedTranslation[]): DistinctCut[] {
  const byId = new Map<string, DistinctCut>();
  for (const record of records) {
    const cutter = canonicalCutter(record.pass2.cutter);
    const cutId = cutIdOf(cutter);
    let entry = byId.get(cutId);
    if (!entry) {
      entry = { cutId, cutter, docIds: [], memeIds: [] };
      byId.set(cutId, entry);
    } else if (JSON.stringify(entry.cutter) !== JSON.stringify(cutter)) {
      throw new Error(`cut id collision on ${cutId}`);
    }
    entry.docIds.push(record.docId);
    if (!entry.memeIds.includes(record.memeId)) entry.memeIds.push(record.memeId);
  }
  return [...byId.values()].sort((a, b) => (a.cutId < b.cutId ? -1 : 1));
}
