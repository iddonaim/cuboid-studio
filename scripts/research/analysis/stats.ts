/**
 * Statistics for the batch analysis. Pure functions, no I/O.
 *
 * The decomposition used for the two "where does the variation come from"
 * claims is the categorical analysis of variance (Light & Margolin 1971):
 * a categorical outcome's variation is half the chance that two draws differ,
 * and it splits exactly into a between-groups and a within-groups part, the
 * way a sum of squares does. Here the outcome is the operator (or the cutter
 * type), the groups are a meme's readings, and the draws inside a group are
 * the translations of one frozen reading.
 */

export interface Counts { [category: string]: number }

export function countBy<T>(items: T[], key: (item: T) => string): Counts {
  const counts: Counts = {};
  for (const item of items) { const k = key(item); counts[k] = (counts[k] ?? 0) + 1; }
  return counts;
}

/** Variation of one group of categorical draws: (n/2)·(1 − Σ p²). */
export function categoricalSumOfSquares(counts: Counts): number {
  const values = Object.values(counts);
  const n = values.reduce((a, b) => a + b, 0);
  if (n === 0) return 0;
  return n / 2 - values.reduce((a, c) => a + c * c, 0) / (2 * n);
}

export interface Decomposition {
  /** Total variation, and its two parts (total = between + within). */
  total: number;
  between: number;
  within: number;
  groups: number;
  n: number;
}

/** One-way split of a categorical outcome's variation across groups. */
export function decompose(groups: string[][]): Decomposition {
  const all: Counts = {};
  let within = 0;
  let n = 0;
  for (const group of groups) {
    const counts = countBy(group, (x) => x);
    within += categoricalSumOfSquares(counts);
    for (const [k, c] of Object.entries(counts)) all[k] = (all[k] ?? 0) + c;
    n += group.length;
  }
  const total = categoricalSumOfSquares(all);
  return { total, between: total - within, within, groups: groups.length, n };
}

export interface PooledDecomposition {
  /** Σ between / Σ total over the units (memes). The headline share. */
  betweenShare: number;
  /** 1 − betweenShare. */
  withinShare: number;
  /** The same split with the small-sample inflation of the between part
   *  removed: variance components from mean squares,
   *  σ²_between = (MS_between − MS_within) / replicates,
   *  share = σ²_between / (σ²_between + MS_within). With ten draws per group
   *  a between-part of ~9% appears even when groups do not differ at all. */
  betweenShareAdjusted: number;
  /** Unweighted mean of the per-unit shares, over units that vary at all. */
  betweenShareMeanOfUnits: number;
  unitsWithVariation: number;
  units: number;
}

export function pool(parts: Decomposition[], replicatesPerGroup: number): PooledDecomposition {
  const sum = (f: (d: Decomposition) => number) => parts.reduce((a, d) => a + f(d), 0);
  const total = sum((d) => d.total);
  const between = sum((d) => d.between);
  const within = sum((d) => d.within);
  const dfBetween = sum((d) => d.groups - 1);
  const dfWithin = sum((d) => d.n - d.groups);
  const msBetween = between / dfBetween;
  const msWithin = within / dfWithin;
  const component = Math.max(0, (msBetween - msWithin) / replicatesPerGroup);
  const varying = parts.filter((d) => d.total > 0);
  return {
    betweenShare: between / total,
    withinShare: within / total,
    betweenShareAdjusted: component / (component + msWithin),
    betweenShareMeanOfUnits: varying.reduce((a, d) => a + d.between / d.total, 0) / varying.length,
    unitsWithVariation: varying.length,
    units: parts.length,
  };
}

/** Shannon entropy in bits. */
export function entropy(counts: Counts): number {
  const values = Object.values(counts);
  const n = values.reduce((a, b) => a + b, 0);
  let h = 0;
  for (const c of values) if (c > 0) h -= (c / n) * Math.log2(c / n);
  return h;
}

/** Entropy version of the same split, as a cross-check on the measure:
 *  share of a unit's outcome entropy that knowing the group removes,
 *  pooled as Σ(H_total − H_within) / Σ H_total. */
export function entropyBetweenShare(units: string[][][]): number {
  let total = 0;
  let explained = 0;
  for (const groups of units) {
    const all = countBy(groups.flat(), (x) => x);
    const n = groups.reduce((a, g) => a + g.length, 0);
    const hTotal = entropy(all);
    const hWithin = groups.reduce((a, g) => a + (g.length / n) * entropy(countBy(g, (x) => x)), 0);
    total += hTotal;
    explained += hTotal - hWithin;
  }
  return total === 0 ? 0 : explained / total;
}

/** Area under the ROC curve of `score` for telling `positive` from not
 *  (probability a random positive outscores a random negative; ties count
 *  half). 0.5 = no information. */
export function auc(scores: number[], positive: boolean[]): number {
  const order = scores.map((s, i) => [s, positive[i]] as const).sort((a, b) => a[0] - b[0]);
  let rankSumPositive = 0;
  let nPositive = 0;
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j < order.length && order[j][0] === order[i][0]) j++;
    const midRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) if (order[k][1]) { rankSumPositive += midRank; nPositive += 1; }
    i = j;
  }
  const nNegative = order.length - nPositive;
  if (nPositive === 0 || nNegative === 0) return NaN;
  return (rankSumPositive - (nPositive * (nPositive + 1)) / 2) / (nPositive * nNegative);
}

function ranks(values: number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(values.length);
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j < order.length && order[j][0] === order[i][0]) j++;
    for (let k = i; k < j; k++) out[order[k][1]] = (i + 1 + j) / 2;
    i = j;
  }
  return out;
}

export function pearson(x: number[], y: number[]): number {
  const n = x.length;
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx === 0 || syy === 0 ? NaN : sxy / Math.sqrt(sxx * syy);
}

/** Spearman rank correlation. */
export function spearman(x: number[], y: number[]): number {
  return pearson(ranks(x), ranks(y));
}

/** Share of unordered pairs in a group that are equal. */
export function pairwiseAgreement(group: string[]): number {
  const n = group.length;
  if (n < 2) return NaN;
  let same = 0;
  for (const c of Object.values(countBy(group, (x) => x))) same += (c * (c - 1)) / 2;
  return same / ((n * (n - 1)) / 2);
}

/** Does item i equal the most common value among the OTHER items of its
 *  group? (A tie for most common counts as a match with any of the tied
 *  values.) */
export function repeatsOthers(group: string[], i: number): boolean {
  const counts = countBy(group.filter((_, k) => k !== i), (x) => x);
  const top = Math.max(...Object.values(counts));
  return counts[group[i]] === top;
}
