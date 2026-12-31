/**
 * The five claims of the chat-made BASELINE-1 report, recomputed from the
 * records, each with the exact definition used here. The chat's own
 * definitions were not kept, so every number below states what it counts.
 *
 * Design recap (E2, e2-base-001): per meme, ten (a) records — a reading
 * (Pass 1) and its translation (Pass 2) made live in one call — and, for each
 * of those ten readings, ten (c) records that translate the same frozen
 * reading again. "Reading" and "pin" mean the same thing here.
 */

import { DEFAULT_TRANSLATION_LEXICON } from '../../../src/prompts/translationLexicon.default.js';
import { OPERATOR_IDS } from '../../../src/prompts/translationLexicon.default.js';
import type { ConfidenceVector } from '../../../src/lib/operators/types.js';
import type { ExportedTranslation } from '../lib/readBatchExport.js';
import {
  auc, countBy, decompose, entropyBetweenShare, pairwiseAgreement, pool, repeatsOthers, spearman,
  categoricalSumOfSquares, type Counts, type PooledDecomposition,
} from './stats.js';

export const CONFIDENCE_AXES: Array<keyof ConfidenceVector> = [
  'rhetorical_clarity', 'site_resonance', 'affective_coherence', 'operational_specificity',
];
export const CUTTER_TYPES = ['box', 'sphere', 'cylinder', 'plane', 'taper'] as const;

/** What the chat-made report said, as quoted in the brief of 2026-12-31. */
export const CHAT_CLAIMS = {
  operatorFromReading: { text: 'variation in the operator comes mostly from the reading step (about 85%)', value: 0.85 },
  cutterFromTranslation: { text: 'variation in the cutter type comes mostly from the translation step (about 74%)', value: 0.74 },
  lexiconMatch: { text: 'the operator matches the lexicon\'s entry for the first move named about 85% of the time', value: 0.85 },
  rotation22: { text: 'about 80% of cuts are rotated by exactly 22 degrees', value: 0.80 },
  confidence: { text: 'the model\'s confidence scores barely predict whether it repeats itself', value: null },
} as const;

export type Verdict = 'holds' | 'holds, with a condition' | 'does not hold';

export interface MemeMatrix {
  memeId: string;
  /** Meme number 1…N in id order — the same numbering the cut atlas uses. */
  number: number;
  /** [reading][replicate] → category, (c) records only. */
  cells: string[][];
  /** The live (a) record's category for each reading. */
  live: string[];
  /** Categories by frequency in this meme's (c) records, most common first. */
  ranked: Array<{ category: string; count: number }>;
  /** This meme's own split (null when the outcome never varies in it). */
  readingShare: number | null;
}

export interface SourceSplit {
  outcome: 'operator' | 'cutter type';
  /** Headline: variance components over (c) records, pooled within memes. */
  readingShare: number;
  translationShare: number;
  /** The same split before the small-sample adjustment. */
  readingShareUnadjusted: number;
  /** Entropy-based version, unadjusted — a check on the choice of measure. */
  readingShareEntropy: number;
  /** With the live (a) translation counted as an eleventh translation of
   *  its own reading. */
  readingShareWithLive: number;
  memesThatVary: number;
  memes: number;
  /** All (c) variation split three ways, unadjusted: which meme it is, which
   *  reading of it, which translation of that reading. */
  threeLevel: { meme: number; reading: number; translation: number };
  /** How often a translation equals the most common value among the other
   *  nine translations of the same frozen reading. */
  repeatsWithinReading: number;
  /** How often the live (a) translation equals the most common value among
   *  the ten frozen-reading translations of its own reading. */
  liveMatchesFrozen: number;
  matrices: MemeMatrix[];
  pooled: PooledDecomposition;
}

export interface AnalysisResult {
  batchId: string;
  records: { total: number; a: number; c: number; memes: number; readings: number };
  /** [fewest, most] — both [10, 10] for a complete BASELINE-1 batch. */
  design: { readingsPerMeme: [number, number]; translationsPerReading: [number, number] };
  operator: SourceSplit;
  cutter: SourceSplit;
  lexicon: {
    moves: Array<{ move: string; lexiconOperator: string | null }>;
    operators: string[];
    /** [move][operator] → records whose FIRST named move is this move. */
    matrix: number[][];
    matchAll: number;
    matchWhereListed: number;
    firstMoveUnlisted: number;
    anyNamedMoveMatches: number;
    matchLiveOnly: number;
    /** Counted over the 450 distinct readings rather than 4,950 records. */
    matchPerReading: number;
    unlistedMoves: Counts;
  };
  rotation: {
    yExactly22: number;
    anyAxis22: number;
    exactly0_22_0: number;
    nonSphereAnyAxis22: number;
    sphereShare: number;
    /** Mutually exclusive groups that add to 1. */
    groups: Array<{ label: string; share: number; count: number }>;
    /** Per axis: angle → records. */
    perAxis: Array<{ axis: 'x' | 'y' | 'z'; values: Array<{ angle: number; count: number }> }>;
    byCutter: Array<{ cutter: string; count: number; yExactly22: number }>;
    siteDirectionality: string | null;
  };
  confidence: {
    /** For each definition of "repeats itself". */
    definitions: Array<{
      key: 'operator' | 'operator+cutter' | 'exact cut';
      label: string;
      repeatRate: number;
      /** AUC per axis (and for the mean of the four). 0.5 = chance. */
      auc: Record<string, number>;
      /** Spearman ρ, per reading: mean confidence vs pairwise agreement. */
      readingLevelRho: Record<string, number>;
    }>;
    /** For the primary definition: per axis, per distinct score. */
    curves: Array<{ axis: string; points: Array<{ score: number; n: number; repeatRate: number }> }>;
    distinctScores: Record<string, number>;
  };
  /** Meme numbers used on every sheet, with the first live reading's own
   *  one-line summary as a reminder of which meme it is. */
  memeKey: Array<{ number: number; memeId: string; language: string | null; summary: string }>;
  verdicts: Array<{ claim: string; chat: string; recomputed: string; verdict: Verdict; note: string }>;
  definitions: Array<{ claim: string; definition: string }>;
}

const norm = (s: string) => s.trim().toLowerCase();
const pct = (x: number, digits = 1) => `${(100 * x).toFixed(digits)}%`;

function splitBySource(
  outcome: SourceSplit['outcome'],
  records: ExportedTranslation[],
  memeIds: string[],
  value: (r: ExportedTranslation) => string,
): SourceSplit {
  const matrices: MemeMatrix[] = [];
  const units: string[][][] = [];
  const unitsWithLive: string[][][] = [];
  let repeats = 0, repeatsN = 0, liveMatches = 0, liveN = 0;
  let withinMeme = 0, withinReading = 0;

  memeIds.forEach((memeId, index) => {
    const own = records.filter((r) => r.memeId === memeId);
    const readings = [...new Set(own.map((r) => r.pin))].sort((x, y) => x - y);
    const cells = readings.map((pin) => own
      .filter((r) => r.cell === 'c' && r.pin === pin)
      .sort((x, y) => x.replicate - y.replicate)
      .map(value));
    const live = readings.map((pin) => {
      const a = own.find((r) => r.cell === 'a' && r.pin === pin);
      return a ? value(a) : '';
    });
    units.push(cells);
    unitsWithLive.push(cells.map((group, i) => (live[i] ? [...group, live[i]] : group)));

    const counts = countBy(cells.flat(), (x) => x);
    const ranked = Object.entries(counts).map(([category, count]) => ({ category, count }))
      .sort((x, y) => y.count - x.count || (x.category < y.category ? -1 : 1));
    const d = decompose(cells);
    matrices.push({ memeId, number: index + 1, cells, live, ranked, readingShare: d.total > 0 ? d.between / d.total : null });

    withinMeme += categoricalSumOfSquares(counts);
    cells.forEach((group, i) => {
      withinReading += categoricalSumOfSquares(countBy(group, (x) => x));
      group.forEach((_, k) => { repeatsN += 1; if (repeatsOthers(group, k)) repeats += 1; });
      if (live[i] && group.length > 0) {
        const groupCounts = countBy(group, (x) => x);
        liveN += 1;
        if (groupCounts[live[i]] === Math.max(...Object.values(groupCounts))) liveMatches += 1;
      }
    });
  });

  const replicates = Math.round(units.flat().reduce((a, g) => a + g.length, 0) / units.flat().length);
  const pooled = pool(units.map(decompose), replicates);
  const pooledWithLive = pool(unitsWithLive.map(decompose), replicates + 1);
  const all = categoricalSumOfSquares(countBy(units.flat(2), (x) => x));

  return {
    outcome,
    readingShare: pooled.betweenShareAdjusted,
    translationShare: 1 - pooled.betweenShareAdjusted,
    readingShareUnadjusted: pooled.betweenShare,
    readingShareEntropy: entropyBetweenShare(units),
    readingShareWithLive: pooledWithLive.betweenShareAdjusted,
    memesThatVary: pooled.unitsWithVariation,
    memes: pooled.units,
    threeLevel: {
      meme: (all - withinMeme) / all,
      reading: (withinMeme - withinReading) / all,
      translation: withinReading / all,
    },
    repeatsWithinReading: repeats / repeatsN,
    liveMatchesFrozen: liveMatches / liveN,
    matrices,
    pooled,
  };
}

export function analyze(batchId: string, records: ExportedTranslation[], siteDirectionality: string | null = null): AnalysisResult {
  const memeIds = [...new Set(records.map((r) => r.memeId))].sort();
  const a = records.filter((r) => r.cell === 'a');
  const c = records.filter((r) => r.cell === 'c');

  const readingsPerMeme = memeIds.map((m) => new Set(records.filter((r) => r.memeId === m).map((r) => r.pin)).size);
  const perReading = new Map<string, ExportedTranslation[]>();
  for (const r of c) {
    const key = `${r.memeId}|${r.pin}`;
    if (!perReading.has(key)) perReading.set(key, []);
    perReading.get(key)!.push(r);
  }

  // --- Claims 1 and 2 -------------------------------------------------------
  const operator = splitBySource('operator', records, memeIds, (r) => r.pass2.operator);
  const cutter = splitBySource('cutter type', records, memeIds, (r) => r.pass2.cutter.type);

  // --- Claim 3: lexicon -----------------------------------------------------
  const lexiconOperator = new Map(DEFAULT_TRANSLATION_LEXICON.rhetorical_moves.map((m) => [norm(m.label), m.operator as string]));
  const firstMove = (r: ExportedTranslation) => norm(r.pass1.rhetorical_moves[0] ?? '(none)');
  const firstMatches = (r: ExportedTranslation) => lexiconOperator.get(firstMove(r)) === r.pass2.operator;
  const listed = records.filter((r) => lexiconOperator.has(firstMove(r)));
  const firstCounts = countBy(records, firstMove);
  const moveOrder = [
    ...DEFAULT_TRANSLATION_LEXICON.rhetorical_moves.map((m) => norm(m.label)),
    ...Object.keys(firstCounts).filter((m) => !lexiconOperator.has(m)).sort(),
  ];
  const operators = [...OPERATOR_IDS] as string[];
  const matrix = moveOrder.map((move) => operators.map((op) =>
    records.filter((r) => firstMove(r) === move && r.pass2.operator === op).length));
  const unlistedMoves = countBy(
    records.flatMap((r) => r.pass1.rhetorical_moves.map(norm)).filter((m) => !lexiconOperator.has(m)), (x) => x);

  // --- Claim 4: rotation ----------------------------------------------------
  const rot = (r: ExportedTranslation) => r.pass2.cutter.rotation;
  const share = (rs: ExportedTranslation[], test: (r: ExportedTranslation) => boolean) => rs.filter(test).length / rs.length;
  const any22 = (r: ExportedTranslation) => rot(r).some((v) => Math.abs(v) === 22);
  const isSphere = (r: ExportedTranslation) => r.pass2.cutter.type === 'sphere';
  const groupOf = (r: ExportedTranslation): string => {
    const [x, y, z] = rot(r);
    if (x === 0 && y === 22 && z === 0) return 'y = 22°, nothing else';
    if (y === 22) return 'y = 22° plus a tilt on x or z';
    if (any22(r)) return '22° on another axis, or −22°';
    if (isSphere(r)) return 'no 22°: spheres (rotation has no effect)';
    return 'no 22°: other cutters';
  };
  const groupLabels = [
    'y = 22°, nothing else', 'y = 22° plus a tilt on x or z', '22° on another axis, or −22°',
    'no 22°: spheres (rotation has no effect)', 'no 22°: other cutters',
  ];
  const groupCounts = countBy(records, groupOf);
  const perAxis = (['x', 'y', 'z'] as const).map((axis, i) => ({
    axis,
    values: Object.entries(countBy(records, (r) => String(rot(r)[i])))
      .map(([angle, count]) => ({ angle: Number(angle), count }))
      .sort((p, q) => p.angle - q.angle),
  }));

  // --- Claim 5: confidence --------------------------------------------------
  const exactCut = (r: ExportedTranslation) => JSON.stringify([r.pass2.cutter.type, r.pass2.cutter.proportions, r.pass2.cutter.position, r.pass2.cutter.rotation]);
  const repeatDefinitions = [
    { key: 'operator+cutter' as const, label: 'same operator and same cutter type', value: (r: ExportedTranslation) => `${r.pass2.operator}/${r.pass2.cutter.type}` },
    { key: 'operator' as const, label: 'same operator', value: (r: ExportedTranslation) => r.pass2.operator },
    { key: 'exact cut' as const, label: 'the identical cutter, number for number', value: exactCut },
  ];
  const meanConfidence = (r: ExportedTranslation) => CONFIDENCE_AXES.reduce((s, ax) => s + r.pass2.confidence_vector[ax], 0) / CONFIDENCE_AXES.length;
  const scoreOf: Record<string, (r: ExportedTranslation) => number> = { mean_of_four: meanConfidence };
  for (const axis of CONFIDENCE_AXES) scoreOf[axis] = (r) => r.pass2.confidence_vector[axis];

  let primaryRepeats: Array<{ record: ExportedTranslation; repeats: boolean }> = [];
  const definitions = repeatDefinitions.map((def) => {
    const flags: Array<{ record: ExportedTranslation; repeats: boolean }> = [];
    const agreement: number[] = [];
    const groupMeans: Record<string, number[]> = {};
    for (const group of perReading.values()) {
      const values = group.map(def.value);
      group.forEach((record, i) => flags.push({ record, repeats: repeatsOthers(values, i) }));
      agreement.push(pairwiseAgreement(values));
      for (const [name, score] of Object.entries(scoreOf)) {
        (groupMeans[name] ??= []).push(group.reduce((s, r) => s + score(r), 0) / group.length);
      }
    }
    if (def.key === 'operator+cutter') primaryRepeats = flags;
    const aucs: Record<string, number> = {};
    const rhos: Record<string, number> = {};
    for (const [name, score] of Object.entries(scoreOf)) {
      aucs[name] = auc(flags.map((f) => score(f.record)), flags.map((f) => f.repeats));
      rhos[name] = spearman(groupMeans[name], agreement);
    }
    return { key: def.key, label: def.label, repeatRate: flags.filter((f) => f.repeats).length / flags.length, auc: aucs, readingLevelRho: rhos };
  });
  const curves = CONFIDENCE_AXES.map((axis) => {
    const byScore = new Map<number, { n: number; repeats: number }>();
    for (const { record, repeats } of primaryRepeats) {
      const score = record.pass2.confidence_vector[axis];
      const entry = byScore.get(score) ?? { n: 0, repeats: 0 };
      entry.n += 1; if (repeats) entry.repeats += 1;
      byScore.set(score, entry);
    }
    return { axis: axis as string, points: [...byScore.entries()].sort((p, q) => p[0] - q[0]).map(([score, e]) => ({ score, n: e.n, repeatRate: e.repeats / e.n })) };
  });
  const distinctScores: Record<string, number> = {};
  for (const axis of CONFIDENCE_AXES) distinctScores[axis] = new Set(records.map((r) => r.pass2.confidence_vector[axis])).size;

  const readingsFirstMatch = a.filter(firstMatches).length / a.length;
  const result: AnalysisResult = {
    batchId,
    records: { total: records.length, a: a.length, c: c.length, memes: memeIds.length, readings: a.length },
    design: {
      readingsPerMeme: [Math.min(...readingsPerMeme), Math.max(...readingsPerMeme)],
      translationsPerReading: [
        Math.min(...[...perReading.values()].map((g) => g.length)),
        Math.max(...[...perReading.values()].map((g) => g.length)),
      ],
    },
    operator,
    cutter,
    lexicon: {
      moves: moveOrder.map((move) => ({ move, lexiconOperator: lexiconOperator.get(move) ?? null })),
      operators,
      matrix,
      matchAll: share(records, firstMatches),
      matchWhereListed: listed.filter(firstMatches).length / listed.length,
      firstMoveUnlisted: 1 - listed.length / records.length,
      anyNamedMoveMatches: share(records, (r) => r.pass1.rhetorical_moves.some((m) => lexiconOperator.get(norm(m)) === r.pass2.operator)),
      matchLiveOnly: readingsFirstMatch,
      matchPerReading: readingsFirstMatch,
      unlistedMoves,
    },
    rotation: {
      yExactly22: share(records, (r) => rot(r)[1] === 22),
      anyAxis22: share(records, any22),
      exactly0_22_0: share(records, (r) => rot(r)[0] === 0 && rot(r)[1] === 22 && rot(r)[2] === 0),
      nonSphereAnyAxis22: share(records.filter((r) => !isSphere(r)), any22),
      sphereShare: share(records, isSphere),
      groups: groupLabels.map((label) => ({ label, count: groupCounts[label] ?? 0, share: (groupCounts[label] ?? 0) / records.length })),
      perAxis,
      byCutter: CUTTER_TYPES.map((type) => {
        const own = records.filter((r) => r.pass2.cutter.type === type);
        return { cutter: type as string, count: own.length, yExactly22: own.length ? share(own, (r) => rot(r)[1] === 22) : 0 };
      }).filter((row) => row.count > 0),
      siteDirectionality,
    },
    confidence: { definitions, curves, distinctScores },
    memeKey: memeIds.map((memeId, i) => {
      const first = a.filter((r) => r.memeId === memeId).sort((x, y) => x.pin - y.pin)[0] ?? records.find((r) => r.memeId === memeId)!;
      return { number: i + 1, memeId, language: first.language, summary: first.pass1.meme_summary };
    }),
    verdicts: [],
    definitions: [],
  };

  // --- Verdicts -------------------------------------------------------------
  const near = (x: number, target: number) => Math.abs(x - target) <= 0.05;
  const primary = definitions[0];
  // AUC is undefined when every translation repeats (or none does).
  const finite = (values: number[]) => values.filter((v) => Number.isFinite(v));
  const aucValues = finite(CONFIDENCE_AXES.map((ax) => primary.auc[ax]));
  const aucSpread = aucValues.length ? `${Math.min(...aucValues).toFixed(2)}–${Math.max(...aucValues).toFixed(2)}` : 'not defined';
  const maxDistance = Math.max(0, ...finite(definitions.flatMap((d) => Object.values(d.auc))).map((v) => Math.abs(v - 0.5)));

  result.verdicts = [
    {
      claim: CHAT_CLAIMS.operatorFromReading.text,
      chat: 'about 85% from reading',
      recomputed: `${pct(operator.readingShare)} from reading`,
      verdict: operator.readingShare > 0.5 && near(operator.readingShare, 0.85) ? 'holds, with a condition' : 'does not hold',
      note: `Among frozen-reading translations only. Counting the live translation as an eleventh, the reading share is ${pct(operator.readingShareWithLive)}: the live translation departs from its frozen re-runs in ${pct(1 - operator.liveMatchesFrozen)} of readings. The operator varies inside ${operator.memesThatVary} of ${operator.memes} memes; in the others every record agrees.`,
    },
    {
      claim: CHAT_CLAIMS.cutterFromTranslation.text,
      chat: 'about 74% from translation',
      recomputed: `${pct(cutter.translationShare)} from translation`,
      verdict: cutter.translationShare > 0.5 && near(cutter.translationShare, 0.74) ? 'holds' : 'does not hold',
      note: `Before the small-sample adjustment the figure is ${pct(1 - cutter.readingShareUnadjusted)}; the chat's 74% matches the adjusted one.`,
    },
    {
      claim: CHAT_CLAIMS.lexiconMatch.text,
      chat: 'about 85%',
      recomputed: pct(result.lexicon.matchAll),
      verdict: near(result.lexicon.matchAll, 0.85) ? 'holds' : 'does not hold',
      note: `${pct(result.lexicon.matchWhereListed)} when the first move is one the lexicon lists (${pct(result.lexicon.firstMoveUnlisted)} of records open with a move it does not list). The operator equals the lexicon entry of some named move, first or not, in ${pct(result.lexicon.anyNamedMoveMatches)}.`,
    },
    {
      claim: CHAT_CLAIMS.rotation22.text,
      chat: 'about 80%',
      recomputed: `${pct(result.rotation.yExactly22)} (y axis exactly 22°)`,
      verdict: near(result.rotation.yExactly22, 0.80) ? 'holds' : 'does not hold',
      note: `${pct(result.rotation.anyAxis22)} carry ±22° on some axis; ${pct(result.rotation.exactly0_22_0)} are exactly (0, 22, 0). Leaving spheres aside, ${pct(result.rotation.nonSphereAnyAxis22)} of cutters carry a 22.`,
    },
    {
      claim: CHAT_CLAIMS.confidence.text,
      chat: 'barely',
      recomputed: aucValues.length ? `AUC ${aucSpread} (0.50 is chance)` : 'AUC not defined (nothing to tell apart)',
      verdict: maxDistance <= 0.15 ? 'holds' : 'does not hold',
      note: `No axis, under any of the three meanings of "repeats", moves further than ${maxDistance.toFixed(2)} from chance. Each axis takes only ${Math.min(...Object.values(distinctScores))}–${Math.max(...Object.values(distinctScores))} distinct values across ${records.length.toLocaleString('en')} records.`,
    },
  ];

  result.definitions = [
    {
      claim: 'Where the operator\'s variation comes from',
      definition: 'Records: the (c) cells only — 45 memes × 10 frozen readings × 10 translations. Variation of a categorical outcome = half the chance that two draws differ (Light & Margolin\'s categorical analysis of variance). Inside each meme it splits exactly into between-readings and within-reading parts. Both parts are summed over memes, turned into mean squares, and the reading component is (MS between − MS within) ÷ 10; reading share = component ÷ (component + MS within). Translation share is the rest. This is the variance-components form, which removes the ~9% that ten-per-group sampling alone would credit to readings. Variation between memes is left out: it belongs to neither step.',
    },
    {
      claim: 'Where the cutter type\'s variation comes from',
      definition: 'The same computation with the Pass-2 cutter type (box, sphere, cylinder, plane, taper) as the outcome.',
    },
    {
      claim: 'Operator matches the lexicon entry for the first move named',
      definition: 'Records: all 4,950. First move = the first item of Pass 1\'s rhetorical_moves, lower-cased. Lexicon entry = the operator the built-in translation lexicon (src/prompts/translationLexicon.default.ts, the lexicon BASELINE-1 ran on) maps that move to. A record matches when its Pass-2 operator equals that entry; a first move the lexicon does not list counts as no match. A frozen reading is counted once per record that used it.',
    },
    {
      claim: 'Rotated by exactly 22 degrees',
      definition: 'Records: all 4,950. The Pass-2 cutter rotation is three angles in degrees, [x, y, z]. Headline: the y angle equals 22 exactly. Also given: any of the three equals 22 or −22; and the rotation is exactly [0, 22, 0].',
    },
    {
      claim: 'Confidence predicts repetition',
      definition: 'Records: the 4,500 (c) records. A translation "repeats" when its operator and cutter type equal the most common pair among the other nine translations of the same frozen reading (a tie for most common counts as a match). For each of the four confidence scores, AUC = the chance that a repeating translation carries a higher score than a non-repeating one; 0.5 means the score says nothing, 1.0 that it sorts them perfectly. Two other meanings of "repeats" are reported beside it: same operator alone, and the identical cutter number for number. Per reading: Spearman rank correlation between the reading\'s mean score and the share of its translation pairs that agree.',
    },
    {
      claim: '"Holds"',
      definition: 'A percentage claim holds when the recomputed figure, under the definition above, is within 5 points of the chat\'s and on the same side of 50%. The confidence claim holds when no score\'s AUC is further than 0.15 from 0.5 under any of the three meanings.',
    },
  ];

  return result;
}
