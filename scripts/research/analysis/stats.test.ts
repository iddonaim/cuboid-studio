import { describe, expect, it } from 'vitest';
import {
  auc, categoricalSumOfSquares, countBy, decompose, entropyBetweenShare, pairwiseAgreement, pool, repeatsOthers, spearman,
} from './stats';

describe('categorical variance split', () => {
  it('total = between + within, exactly', () => {
    const d = decompose([['a', 'a', 'b'], ['b', 'b', 'c'], ['a', 'c', 'c']]);
    expect(d.between + d.within).toBeCloseTo(d.total, 12);
    expect(d.n).toBe(9);
    expect(d.groups).toBe(3);
  });

  it('is all between when every group is uniform and groups differ', () => {
    const d = decompose([['a', 'a', 'a'], ['b', 'b', 'b']]);
    expect(d.within).toBe(0);
    expect(d.between).toBeCloseTo(d.total, 12);
    expect(pool([d], 3).betweenShare).toBeCloseTo(1, 12);
    expect(pool([d], 3).betweenShareAdjusted).toBeCloseTo(1, 12);
  });

  it('is all within when every group has the same mix', () => {
    const d = decompose([['a', 'b'], ['a', 'b'], ['b', 'a']]);
    expect(d.between).toBeCloseTo(0, 12);
    const pooled = pool([d], 2);
    expect(pooled.betweenShare).toBeCloseTo(0, 12);
    // identical groups vary LESS than chance would — the component floors at 0
    expect(pooled.betweenShareAdjusted).toBe(0);
  });

  it('half the chance two draws differ', () => {
    // 2 a + 2 b: P(differ) = 1 − (0.25 + 0.25) = 0.5 → (n/2)·0.5 = 1
    expect(categoricalSumOfSquares(countBy(['a', 'a', 'b', 'b'], (x) => x))).toBeCloseTo(1, 12);
    expect(categoricalSumOfSquares({})).toBe(0);
  });

  it('the adjustment takes out what sampling alone puts between groups', () => {
    // Groups drawn from one mix: the unadjusted between-share is positive by
    // chance; the adjusted one is not.
    let seed = 7;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const units = Array.from({ length: 200 }, () =>
      Array.from({ length: 10 }, () => Array.from({ length: 10 }, () => (random() < 0.5 ? 'a' : 'b'))));
    const pooled = pool(units.map(decompose), 10);
    expect(pooled.betweenShare).toBeGreaterThan(0.06);
    expect(pooled.betweenShare).toBeLessThan(0.12);
    expect(pooled.betweenShareAdjusted).toBeLessThan(0.02);
  });

  it('entropy version agrees at the extremes', () => {
    expect(entropyBetweenShare([[['a', 'a'], ['b', 'b']]])).toBeCloseTo(1, 12);
    expect(entropyBetweenShare([[['a', 'b'], ['a', 'b']]])).toBeCloseTo(0, 12);
    expect(entropyBetweenShare([[['a', 'a'], ['a', 'a']]])).toBe(0);
  });
});

describe('prediction measures', () => {
  it('AUC: perfect, inverted, uninformative, ties', () => {
    expect(auc([0.1, 0.2, 0.8, 0.9], [false, false, true, true])).toBe(1);
    expect(auc([0.9, 0.8, 0.2, 0.1], [false, false, true, true])).toBe(0);
    expect(auc([0.5, 0.5, 0.5, 0.5], [false, true, false, true])).toBe(0.5);
    expect(auc([0.1, 0.5, 0.5, 0.9], [false, false, true, true])).toBeCloseTo(0.875, 12);
    expect(auc([0.1, 0.2], [true, true])).toBeNaN();
  });

  it('Spearman follows rank order, not scale', () => {
    expect(spearman([1, 2, 3, 4], [10, 100, 1000, 10000])).toBeCloseTo(1, 12);
    expect(spearman([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1, 12);
  });

  it('pairwise agreement and repeats-the-others', () => {
    expect(pairwiseAgreement(['a', 'a', 'a'])).toBe(1);
    expect(pairwiseAgreement(['a', 'b', 'c'])).toBe(0);
    expect(pairwiseAgreement(['a', 'a', 'b', 'b'])).toBeCloseTo(2 / 6, 12);
    const group = ['a', 'a', 'a', 'b'];
    expect(repeatsOthers(group, 0)).toBe(true);
    expect(repeatsOthers(group, 3)).toBe(false);
    // tie among the others counts as a match with either tied value
    expect(repeatsOthers(['a', 'a', 'b', 'b', 'a'], 4)).toBe(true);
    expect(repeatsOthers(['a', 'a', 'b', 'b', 'c'], 4)).toBe(false);
  });
});
