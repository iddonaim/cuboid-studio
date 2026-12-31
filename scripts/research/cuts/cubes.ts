/**
 * The cubes and the cut, exactly as the app makes them, callable headless.
 *
 *   loadCubes()  → the 70 variations through the app's own loader
 *                  (getVariationGeometryAsync), plus one reference solid.
 *   cutCube()    → applyLLMOperator(target, result) — the function every app
 *                  surface calls to cut a cube. No second implementation: the
 *                  cutter is built, clamped, placed and subtracted by
 *                  src/lib/operators/applyOperator.ts.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import type { LLMCutterResult, LLMOperatorResult } from '../../../src/lib/operators/types.js';
import { installBrowserShims } from './browserShims.js';
import { enclosedVolume } from './measure.js';

export interface Cube {
  /** "v-00" … "v-69", or "block" for the reference solid. */
  id: string;
  geometry: THREE.BufferGeometry;
  volume: number;
  triangles: number;
}

export const BLOCK_ID = 'block';

/** The app's console.log / console.error are noisy per cut ("[CSG] …") and
 *  its subtraction swallows failures (it logs and returns the cube uncut).
 *  This silences the first and counts the second. */
const quiet = {
  errors: 0,
  log: console.log,
  error: console.error,
  on() {
    console.log = () => {};
    console.error = (...args: unknown[]) => {
      quiet.errors += 1;
      if (process.env.RESEARCH_CUTS_DEBUG) quiet.error(...args);
    };
  },
  off() { console.log = quiet.log; console.error = quiet.error; },
};

export async function loadCubes(repoRoot: string): Promise<{ variations: Cube[]; block: Cube }> {
  installBrowserShims(repoRoot);
  quiet.on();
  try {
    const { getVariationGeometryAsync } = await import('../../../src/lib/cube/csgUtils.js');
    const { CUBE_VARIATIONS } = await import('../../../src/lib/cube/specifications.js');
    const { CUBE_SIZE } = await import('../../../src/lib/cube/constants.js');

    const variations: Cube[] = [];
    for (const variation of CUBE_VARIATIONS) {
      const before = quiet.errors;
      const geometry = await getVariationGeometryAsync(variation);
      // The app's loader falls back to runtime CSG when a model fails to load
      // (it logs an error and carries on). A fallback cube is not the shipped
      // cube — refuse it rather than measure the wrong thing.
      if (quiet.errors !== before) {
        throw new Error(`${variation.id}: the model did not load through the app's loader (it fell back to runtime CSG). Set RESEARCH_CUTS_DEBUG=1 to see why.`);
      }
      variations.push({ id: variation.id, geometry, volume: enclosedVolume(geometry), triangles: triangleCount(geometry) });
    }

    // Reference only, not one of the 70: the uncut 42 mm solid, placed like
    // the app's own base cube (one corner on the origin).
    const blockGeometry = new THREE.BoxGeometry(CUBE_SIZE, CUBE_SIZE, CUBE_SIZE);
    blockGeometry.translate(CUBE_SIZE / 2, CUBE_SIZE / 2, CUBE_SIZE / 2);
    const block: Cube = { id: BLOCK_ID, geometry: blockGeometry, volume: enclosedVolume(blockGeometry), triangles: triangleCount(blockGeometry) };

    return { variations, block };
  } finally {
    quiet.off();
  }
}

function triangleCount(geometry: THREE.BufferGeometry): number {
  return (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
}

let applyLLMOperatorRef: ((target: THREE.BufferGeometry, result: LLMOperatorResult) => THREE.BufferGeometry) | null = null;

/** The geometry fields are the whole of what applyLLMOperator reads; the rest
 *  of the result is provenance (see LLMOperatorResult). */
export function cutterAsResult(cutter: LLMCutterResult): LLMOperatorResult {
  return { operator: 'drift', targets: [], magnitude: 0, decay: 0, reasoning: '', cutter };
}

/** Cuts one cube with one recorded cutter through the app's path. */
export async function cutCube(cube: Cube, cutter: LLMCutterResult): Promise<{ geometry: THREE.BufferGeometry; csgError: boolean }> {
  if (!applyLLMOperatorRef) {
    applyLLMOperatorRef = (await import('../../../src/lib/operators/applyOperator.js')).applyLLMOperator;
  }
  quiet.on();
  const before = quiet.errors;
  try {
    const geometry = applyLLMOperatorRef(cube.geometry, cutterAsResult(cutter));
    return { geometry, csgError: quiet.errors !== before };
  } finally {
    quiet.off();
  }
}

/**
 * Identity of everything that decides a cut's geometry: the 70 model files,
 * the Draco decoder, the cutting and loading source files, and the two
 * geometry libraries' versions. Cached measurements are reused only under the
 * same fingerprint, and it is written next to the outputs.
 */
export function geometryFingerprint(repoRoot: string): { fingerprint: string; parts: Record<string, string> } {
  const hashFile = (rel: string) => createHash('sha256').update(fs.readFileSync(path.join(repoRoot, rel))).digest('hex');
  const models = createHash('sha256');
  for (const name of fs.readdirSync(path.join(repoRoot, 'public/models')).filter((f) => /^v-\d\d\.glb$/.test(f)).sort()) {
    models.update(name).update(fs.readFileSync(path.join(repoRoot, 'public/models', name)));
  }
  const version = (pkg: string) => JSON.parse(fs.readFileSync(path.join(repoRoot, 'node_modules', pkg, 'package.json'), 'utf8')).version as string;
  const parts: Record<string, string> = {
    models_v00_v69: models.digest('hex'),
    draco_decoder_wasm: hashFile('public/draco/draco_decoder.wasm'),
    applyOperator_ts: hashFile('src/lib/operators/applyOperator.ts'),
    csgUtils_ts: hashFile('src/lib/cube/csgUtils.ts'),
    cube_constants_ts: hashFile('src/lib/cube/constants.ts'),
    three: version('three'),
    three_bvh_csg: version('three-bvh-csg'),
    three_mesh_bvh: version('three-mesh-bvh'),
  };
  const fingerprint = createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16);
  return { fingerprint, parts };
}
