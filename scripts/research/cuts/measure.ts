/**
 * Measurements on cut cubes. Pure functions over BufferGeometry.
 *
 * Volume is the enclosed volume of the mesh as the app holds it (divergence
 * theorem over its triangles). The shipped cubes are thin shells — a 42 mm
 * cube holds roughly 13,000 mm³ of material, not 74,088 — so "share removed"
 * is a share of that material, not of the 42 mm block. The method was checked
 * against an independent point-sampling estimate (measure.test.ts).
 */

import type * as THREE from 'three';

/** Enclosed volume, mm³. Works on indexed and non-indexed geometry. */
export function enclosedVolume(geometry: THREE.BufferGeometry): number {
  const p = geometry.attributes.position.array as ArrayLike<number>;
  const index = geometry.index?.array as ArrayLike<number> | undefined;
  const n = index ? index.length : p.length / 3;
  let six = 0;
  for (let i = 0; i < n; i += 3) {
    const a = (index ? index[i] : i) * 3;
    const b = (index ? index[i + 1] : i + 1) * 3;
    const c = (index ? index[i + 2] : i + 2) * 3;
    six += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1])
         - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c])
         + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return six / 6;
}

/** Triangles in the result that came from the cutter (the cut surface).
 *  The app's subtraction gives the two brushes separate materials, so the
 *  result carries them as geometry groups: 0 = the cube's own faces,
 *  1 = faces the cutter left behind. */
export function cutSurfaceTriangles(result: THREE.BufferGeometry): number {
  let count = 0;
  for (const group of result.groups) if (group.materialIndex === 1) count += group.count;
  return count / 3;
}

export type CutOutcome = 'miss' | 'partial' | 'near_total' | 'csg_error';

/** Below this share of the cube's material the cutter counts as a miss. */
export const MISS_BELOW = 0.001;
/** At or above this share the cutter counts as removing nearly all of it. */
export const NEAR_TOTAL_FROM = 0.95;

export function classifyOutcome(shareRemoved: number, csgError: boolean): CutOutcome {
  if (csgError) return 'csg_error';
  if (shareRemoved < MISS_BELOW) return 'miss';
  if (shareRemoved >= NEAR_TOTAL_FROM) return 'near_total';
  return 'partial';
}
