import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { analyze } from './claims';
import { buildReportSheets } from './report';
import { loadExportBytes, parseExportLines, readBatchExport, type ExportedTranslation } from '../lib/readBatchExport';

const REPO_ROOT = path.resolve(__dirname, '../../..');

function record(o: {
  meme: string; cell: 'a' | 'c'; pin: number; replicate: number;
  operator?: string; cutter?: string; moves?: string[]; rotation?: [number, number, number]; confidence?: number;
}): ExportedTranslation {
  const c = o.confidence ?? 0.7;
  return {
    docId: `t__E2__translation__${o.meme}__m__cell-${o.cell}${o.cell === 'c' ? `__p${o.pin}` : ''}__r${o.replicate}`,
    recordId: `${o.meme}-${o.cell}-${o.pin}-${o.replicate}`,
    batchId: 't', baselineTag: 'TEST', memeId: o.meme, memeContentHash: null, language: 'latin',
    cell: o.cell, pin: o.pin, replicate: o.replicate,
    frozenFrom: o.cell === 'c' ? `${o.meme}-a-${o.pin}-${o.pin}` : null,
    targetCube: null, compositionRef: null,
    pass1: { pass: 1, rhetorical_moves: o.moves ?? ['irony'], cultural_tensions: [], functional_affects: [], site_resonance: '', meme_summary: `summary of ${o.meme}` },
    pass2: {
      pass: 2, operator: (o.operator ?? 'inversion') as any, targets: [], target_reasoning: '', magnitude: 0.5, decay: 0.2,
      cutter: { type: (o.cutter ?? 'box') as any, proportions: [0.5, 0.5, 0.5], position: [0, 0, 0], rotation: o.rotation ?? [0, 22, 0], geometry_reasoning: '' },
      confidence_vector: { rhetorical_clarity: c, site_resonance: c, affective_coherence: c, operational_specificity: c },
      confidence_note: '', reasoning: '',
    },
  };
}

/** Two memes × two readings × (1 live + 4 frozen). Operator follows the
 *  reading exactly; cutter type flips inside every reading. */
function toyBatch(): ExportedTranslation[] {
  const out: ExportedTranslation[] = [];
  for (const meme of ['m1', 'm2']) {
    for (const pin of [0, 1]) {
      const operator = pin === 0 ? 'inversion' : 'drift';
      const moves = pin === 0 ? ['irony', 'satire'] : ['satire'];
      out.push(record({ meme, cell: 'a', pin, replicate: pin, operator, moves, cutter: 'box' }));
      for (let k = 0; k < 4; k++) {
        out.push(record({ meme, cell: 'c', pin, replicate: k, operator, moves, cutter: k % 2 ? 'sphere' : 'box', rotation: k % 2 ? [0, 0, 0] : [0, 22, 0], confidence: k % 2 ? 0.6 : 0.8 }));
      }
    }
  }
  return out;
}

describe('analyze — a toy batch with known answers', () => {
  const result = analyze('t', toyBatch());

  it('counts the design', () => {
    expect(result.records).toEqual({ total: 20, a: 4, c: 16, memes: 2, readings: 4 });
    expect(result.design.translationsPerReading).toEqual([4, 4]);
  });

  it('operator: all from the reading; cutter type: all from the translation', () => {
    expect(result.operator.readingShareUnadjusted).toBeCloseTo(1, 12);
    expect(result.operator.readingShare).toBeCloseTo(1, 12);
    expect(result.cutter.readingShareUnadjusted).toBeCloseTo(0, 12);
    expect(result.cutter.translationShare).toBeCloseTo(1, 12);
    expect(result.operator.matrices).toHaveLength(2);
    expect(result.operator.matrices[0].cells).toEqual([
      ['inversion', 'inversion', 'inversion', 'inversion'],
      ['drift', 'drift', 'drift', 'drift'],
    ]);
    expect(result.operator.matrices[0].live).toEqual(['inversion', 'drift']);
    expect(result.operator.repeatsWithinReading).toBe(1);
    expect(result.operator.liveMatchesFrozen).toBe(1);
  });

  it('lexicon: irony → inversion and satire → drift both match', () => {
    expect(result.lexicon.matchAll).toBe(1);
    expect(result.lexicon.firstMoveUnlisted).toBe(0);
    const irony = result.lexicon.moves.findIndex((m) => m.move === 'irony');
    const inversion = result.lexicon.operators.indexOf('inversion');
    expect(result.lexicon.matrix[irony][inversion]).toBe(10);
  });

  it('rotation: half the frozen translations and all live ones carry y = 22', () => {
    expect(result.rotation.yExactly22).toBeCloseTo(12 / 20, 12);
    expect(result.rotation.groups.reduce((a, g) => a + g.share, 0)).toBeCloseTo(1, 12);
    expect(result.rotation.groups.find((g) => g.label.startsWith('no 22°: spheres'))!.count).toBe(8);
  });

  it('gives one verdict and one definition per claim, and seven sheets', () => {
    expect(result.verdicts).toHaveLength(5);
    expect(result.definitions.length).toBeGreaterThanOrEqual(5);
    const sheets = buildReportSheets(result, { batchId: 't', exportSha256: 'f'.repeat(64), exportSource: 'test', appCommit: 'abc', generatedOn: '2026-12-31' });
    expect(sheets).toHaveLength(7);
    // a toy batch where everything repeats has no AUC — the sheets say so
    // rather than printing NaN
    expect(sheets.filter((sheet) => /NaN|undefined/.test(sheet))).toHaveLength(0);
  });
});

describe('parseExportLines', () => {
  const line = (docId: string, extra: Record<string, unknown> = {}) => JSON.stringify({
    _doc_id: docId, record_id: 'r1', batch_id: 'b', baseline_tag: 'X', kind: 'translation', replicate_index: 3,
    payload: {
      meme_id: 'm', language: 'hebrew', parse_status: 'ok', pass1_input_mode: 'frozen:src', target_cube: null, composition_ref: 'c',
      pass1: { parsed: { pass: 1, rhetorical_moves: [] } }, pass2: { parsed: { pass: 2 } },
    },
    ...extra,
  });

  it('reads cell, pin and replicate from the document id', () => {
    const { records } = parseExportLines('b', [line('b__E2__translation__m__x__cell-c__p7__r3'), '']);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ cell: 'c', pin: 7, replicate: 3, frozenFrom: 'src', memeId: 'm' });
  });

  it('an (a) record is its own reading', () => {
    const live = JSON.parse(line('b__E2__translation__m__x__cell-a__r3'));
    live.payload.pass1_input_mode = 'live';
    const { records } = parseExportLines('b', [JSON.stringify(live)]);
    expect(records[0]).toMatchObject({ cell: 'a', pin: 3, replicate: 3, frozenFrom: null });
  });

  it('counts what it leaves out instead of dropping it silently', () => {
    const failed = JSON.parse(line('b__E2__translation__m__x__cell-a__r0'));
    failed.payload.parse_status = 'failed';
    const { records, skipped, totalLines } = parseExportLines('b', [
      JSON.stringify(failed),
      line('b__E3__evolve_step__x__r0', { kind: 'evolve_step' }),
      line('other__E2__translation__m__x__cell-a__r0', { batch_id: 'other' }),
    ]);
    expect(records).toHaveLength(0);
    expect(totalLines).toBe(3);
    expect(skipped).toEqual({ 'failed record': 1, 'kind evolve_step': 1, 'other batch': 1 });
  });
});

// The frozen batch itself, when its export can be reached (a local copy or a
// fetched research-data branch). CI checks out main alone, so this is skipped
// there; it runs wherever the report can actually be regenerated.
function baselineAvailable(): boolean {
  try { loadExportBytes(path.join(REPO_ROOT, 'research-data'), 'e2-base-001', REPO_ROOT); return true; } catch { return false; }
}

describe.skipIf(!baselineAvailable())('e2-base-001 — the recomputed figures', () => {
  it('reproduces the five figures the report prints', async () => {
    const exported = await readBatchExport(path.join(REPO_ROOT, 'research-data'), 'e2-base-001', REPO_ROOT);
    expect(exported.records).toHaveLength(4950);
    expect(exported.skipped).toEqual({});
    const r = analyze('e2-base-001', exported.records);
    expect(r.records).toEqual({ total: 4950, a: 450, c: 4500, memes: 45, readings: 450 });
    expect(r.operator.readingShare).toBeCloseTo(0.847, 3);
    expect(r.operator.readingShareUnadjusted).toBeCloseTo(0.850, 3);
    expect(r.cutter.translationShare).toBeCloseTo(0.741, 3);
    expect(r.lexicon.matchAll).toBeCloseTo(0.845, 3);
    expect(r.rotation.yExactly22).toBeCloseTo(0.798, 3);
    expect(r.confidence.definitions[0].repeatRate).toBeCloseTo(0.843, 3);
    for (const value of Object.values(r.confidence.definitions[0].auc)) {
      expect(Math.abs(value - 0.5)).toBeLessThan(0.15);
    }
    expect(r.verdicts.map((v) => v.verdict)).toEqual(['holds, with a condition', 'holds', 'holds', 'holds', 'holds']);
  }, 60_000);
});
