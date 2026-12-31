/**
 * A small software renderer for cut cubes: orthographic axonometric, depth
 * buffer, toned faces, ink lines where the surface turns or breaks. No WebGL,
 * no browser — the atlas has to be regenerable anywhere Node runs.
 *
 * It draws what the app's cutting path returned and nothing more:
 *   - the cube's own faces in paper tones (three levels by facing);
 *   - faces the cutter left behind (geometry group 1 of the app's result) in
 *     the accent;
 *   - cut faces hidden behind the cube's own walls, as a lighter accent
 *     wash seen through them (most recorded cuts land inside the shell);
 *   - optionally the cutter itself as a ghost — outline and a light wash,
 *     drawn through everything — so a cut that lands in a void, or on the far
 *     side, is still visible as a cutter.
 */

import zlib from 'node:zlib';
import type * as THREE from 'three';

export interface RenderOptions {
  /** Output size in pixels (square). */
  size: number;
  /** Supersampling factor per axis. */
  supersample?: number;
  /** The cutter's mesh, for the ghost. */
  ghost?: THREE.BufferGeometry | null;
  /** View direction, from the cube towards the eye. */
  eye?: [number, number, number];
}

const PAPER: [number, number, number] = [255, 255, 255];
const INK: [number, number, number] = [36, 35, 30];
const ACCENT: [number, number, number] = [189, 66, 31];
/** Face tones by facing: towards the light → away from it → seen from behind
 *  (the inside of the shell). */
const TONES: Array<[number, number, number]> = [[250, 249, 246], [226, 222, 214], [196, 191, 181], [150, 145, 136]];

const CUBE = 42;

interface Camera {
  right: [number, number, number];
  up: [number, number, number];
  forward: [number, number, number]; // from eye into the scene
  scale: number;                      // px per mm (supersampled)
  cx: number; cy: number;
}

function normalize(v: [number, number, number]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
const cross = (a: number[], b: number[]): [number, number, number] =>
  [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function camera(sizePx: number, eye: [number, number, number]): Camera {
  const toEye = normalize(eye);
  const forward: [number, number, number] = [-toEye[0], -toEye[1], -toEye[2]];
  const right = normalize(cross([0, 1, 0], toEye));
  const up = cross(toEye, right);
  // The cube's diagonal (≈72.7 mm) is the widest it can ever be on screen;
  // the frame also leaves room for a cutter that pokes out of the cube.
  const scale = sizePx / (CUBE * 2.05);
  return { right, up, forward, scale, cx: sizePx / 2, cy: sizePx / 2 };
}

/** Rasterises one geometry into the buffers. `kind` 0 = cube, per-group. */
function drawSolid(
  geometry: THREE.BufferGeometry, cam: Camera, W: number,
  depth: Float32Array, tone: Uint8Array, normalBuf: Float32Array, ids: Int32Array,
): void {
  const pos = geometry.attributes.position.array as ArrayLike<number>;
  const nor = geometry.attributes.normal?.array as ArrayLike<number> | undefined;
  const index = geometry.index?.array as ArrayLike<number> | undefined;
  const count = index ? index.length : pos.length / 3;
  const cutRanges = geometry.groups.filter((g) => g.materialIndex === 1).map((g) => [g.start, g.start + g.count]);
  const light = normalize([-0.35, 0.85, 0.4]);
  const c = CUBE / 2;

  const px = new Float64Array(3), py = new Float64Array(3), pz = new Float64Array(3);
  const nx = new Float64Array(3), ny = new Float64Array(3), nz = new Float64Array(3);

  for (let i = 0; i < count; i += 3) {
    const isCut = cutRanges.some(([a, b]) => i >= a && i < b);
    for (let k = 0; k < 3; k++) {
      const v = (index ? index[i + k] : i + k) * 3;
      const x = pos[v] - c, y = pos[v + 1] - c, z = pos[v + 2] - c;
      px[k] = cam.cx + (x * cam.right[0] + y * cam.right[1] + z * cam.right[2]) * cam.scale;
      py[k] = cam.cy - (x * cam.up[0] + y * cam.up[1] + z * cam.up[2]) * cam.scale;
      pz[k] = x * cam.forward[0] + y * cam.forward[1] + z * cam.forward[2];
      if (nor) { nx[k] = nor[v]; ny[k] = nor[v + 1]; nz[k] = nor[v + 2]; }
    }
    const area = (px[1] - px[0]) * (py[2] - py[0]) - (px[2] - px[0]) * (py[1] - py[0]);
    if (Math.abs(area) < 1e-9) continue;
    // Geometric normal decides front/back (inside of the shell reads darker).
    const e1 = [pos[(index ? index[i + 1] : i + 1) * 3] - pos[(index ? index[i] : i) * 3], pos[(index ? index[i + 1] : i + 1) * 3 + 1] - pos[(index ? index[i] : i) * 3 + 1], pos[(index ? index[i + 1] : i + 1) * 3 + 2] - pos[(index ? index[i] : i) * 3 + 2]];
    const e2 = [pos[(index ? index[i + 2] : i + 2) * 3] - pos[(index ? index[i] : i) * 3], pos[(index ? index[i + 2] : i + 2) * 3 + 1] - pos[(index ? index[i] : i) * 3 + 1], pos[(index ? index[i + 2] : i + 2) * 3 + 2] - pos[(index ? index[i] : i) * 3 + 2]];
    const gn = normalize(cross(e1, e2));
    const facing = -(gn[0] * cam.forward[0] + gn[1] * cam.forward[1] + gn[2] * cam.forward[2]);
    const back = facing < 0;

    const minX = Math.max(0, Math.floor(Math.min(px[0], px[1], px[2])));
    const maxX = Math.min(W - 1, Math.ceil(Math.max(px[0], px[1], px[2])));
    const minY = Math.max(0, Math.floor(Math.min(py[0], py[1], py[2])));
    const maxY = Math.min(W - 1, Math.ceil(Math.max(py[0], py[1], py[2])));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const sx = x + 0.5, sy = y + 0.5;
        const w0 = ((px[1] - sx) * (py[2] - sy) - (px[2] - sx) * (py[1] - sy)) / area;
        const w1 = ((px[2] - sx) * (py[0] - sy) - (px[0] - sx) * (py[2] - sy)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        const z = w0 * pz[0] + w1 * pz[1] + w2 * pz[2];
        const o = y * W + x;
        if (z >= depth[o]) continue;
        depth[o] = z;
        // Smooth normal where the mesh has one (curved faces stay unfaceted).
        let sn = gn;
        if (nor) {
          sn = normalize([w0 * nx[0] + w1 * nx[1] + w2 * nx[2], w0 * ny[0] + w1 * ny[1] + w2 * ny[2], w0 * nz[0] + w1 * nz[1] + w2 * nz[2]]);
          if (!Number.isFinite(sn[0])) sn = gn;
        }
        normalBuf[o * 3] = sn[0]; normalBuf[o * 3 + 1] = sn[1]; normalBuf[o * 3 + 2] = sn[2];
        const lit = back ? -1 : sn[0] * light[0] + sn[1] * light[1] + sn[2] * light[2];
        const level = back ? 3 : lit > 0.55 ? 0 : lit > 0.05 ? 1 : 2;
        tone[o] = isCut ? 4 + Math.min(level, 2) : level;
        ids[o] = isCut ? 2 : 1;
      }
    }
  }
}

/** Coverage of a mesh's projection, ignoring depth. With `cutOnly`, only the
 *  faces the cutter left behind (group 1) are counted. */
function coverage(geometry: THREE.BufferGeometry, cam: Camera, W: number, cutOnly = false): Uint8Array {
  const mask = new Uint8Array(W * W);
  const pos = geometry.attributes.position.array as ArrayLike<number>;
  const index = geometry.index?.array as ArrayLike<number> | undefined;
  const count = index ? index.length : pos.length / 3;
  const cutRanges = geometry.groups.filter((g) => g.materialIndex === 1).map((g) => [g.start, g.start + g.count]);
  const c = CUBE / 2;
  const px = [0, 0, 0], py = [0, 0, 0];
  for (let i = 0; i < count; i += 3) {
    if (cutOnly && !cutRanges.some(([a, b]) => i >= a && i < b)) continue;
    for (let k = 0; k < 3; k++) {
      const v = (index ? index[i + k] : i + k) * 3;
      const x = pos[v] - c, y = pos[v + 1] - c, z = pos[v + 2] - c;
      px[k] = cam.cx + (x * cam.right[0] + y * cam.right[1] + z * cam.right[2]) * cam.scale;
      py[k] = cam.cy - (x * cam.up[0] + y * cam.up[1] + z * cam.up[2]) * cam.scale;
    }
    const area = (px[1] - px[0]) * (py[2] - py[0]) - (px[2] - px[0]) * (py[1] - py[0]);
    if (Math.abs(area) < 1e-9) continue;
    const minX = Math.max(0, Math.floor(Math.min(px[0], px[1], px[2])));
    const maxX = Math.min(W - 1, Math.ceil(Math.max(px[0], px[1], px[2])));
    const minY = Math.max(0, Math.floor(Math.min(py[0], py[1], py[2])));
    const maxY = Math.min(W - 1, Math.ceil(Math.max(py[0], py[1], py[2])));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const sx = x + 0.5, sy = y + 0.5;
        const w0 = ((px[1] - sx) * (py[2] - sy) - (px[2] - sx) * (py[1] - sy)) / area;
        const w1 = ((px[2] - sx) * (py[0] - sy) - (px[0] - sx) * (py[2] - sy)) / area;
        if (w0 < 0 || w1 < 0 || w0 + w1 > 1) continue;
        mask[y * W + x] = 1;
      }
    }
  }
  return mask;
}

const mix = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Renders a cut cube to RGB pixels (size × size × 3). */
export function renderCube(geometry: THREE.BufferGeometry, options: RenderOptions): Uint8Array {
  const ss = options.supersample ?? 3;
  const W = options.size * ss;
  const cam = camera(W, options.eye ?? [1, 0.82, 1.25]);
  const depth = new Float32Array(W * W).fill(Infinity);
  const tone = new Uint8Array(W * W).fill(255);
  const normalBuf = new Float32Array(W * W * 3);
  const ids = new Int32Array(W * W);
  drawSolid(geometry, cam, W, depth, tone, normalBuf, ids);
  const ghost = options.ghost ? coverage(options.ghost, cam, W) : null;
  // Cut faces hidden behind the cube's own walls, shown through them.
  const hiddenCut = geometry.groups.some((g) => g.materialIndex === 1) ? coverage(geometry, cam, W, true) : null;

  const lineHalf = Math.max(1, Math.round(ss * 0.5));
  const big = new Float32Array(W * W * 3);
  const depthStep = 1.1 / cam.scale * 3; // mm of depth per pixel that counts as a break
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const o = y * W + x;
      let colour: number[];
      const t = tone[o];
      if (t === 255) colour = PAPER;
      else if (t >= 4) colour = mix(ACCENT, PAPER, [0.12, 0.3, 0.45][t - 4]);
      else colour = TONES[t];

      // ink where the surface breaks (silhouette, depth step, crease, or the
      // boundary between the cube's faces and the cut's)
      let edge = false;
      for (const [dx, dy] of [[lineHalf, 0], [0, lineHalf]] as const) {
        const x2 = x + dx, y2 = y + dy;
        if (x2 >= W || y2 >= W) continue;
        const p = y2 * W + x2;
        if ((ids[o] === 0) !== (ids[p] === 0)) { edge = true; break; }
        if (ids[o] === 0) continue;
        if (ids[o] !== ids[p]) { edge = true; break; }
        if (Math.abs(depth[o] - depth[p]) > depthStep + Math.abs(dx + dy) * 0.9 / cam.scale * 2.2) { edge = true; break; }
        const dot = normalBuf[o * 3] * normalBuf[p * 3] + normalBuf[o * 3 + 1] * normalBuf[p * 3 + 1] + normalBuf[o * 3 + 2] * normalBuf[p * 3 + 2];
        if (dot < 0.8) { edge = true; break; }
      }
      if (hiddenCut && hiddenCut[o] && ids[o] !== 2) colour = mix(colour, ACCENT, 0.3);
      if (edge) colour = INK;

      if (ghost) {
        if (ghost[o]) colour = mix(colour, ACCENT, 0.07);
        const left = x >= lineHalf ? ghost[o - lineHalf] : 0, upPx = y >= lineHalf ? ghost[o - lineHalf * W] : 0;
        if (ghost[o] !== left || ghost[o] !== upPx) colour = mix(colour, ACCENT, 0.9);
      }
      big[o * 3] = colour[0]; big[o * 3 + 1] = colour[1]; big[o * 3 + 2] = colour[2];
    }
  }

  // box-filter down
  const out = new Uint8Array(options.size * options.size * 3);
  const n = ss * ss;
  for (let y = 0; y < options.size; y++) {
    for (let x = 0; x < options.size; x++) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < ss; dy++) {
        for (let dx = 0; dx < ss; dx++) {
          const o = ((y * ss + dy) * W + (x * ss + dx)) * 3;
          r += big[o]; g += big[o + 1]; b += big[o + 2];
        }
      }
      const o = (y * options.size + x) * 3;
      // 6-bit channels: flat tones stay flat after anti-aliasing, which keeps
      // eight thousand pictures small enough to page through.
      out[o] = Math.min(255, Math.round(r / n / 4) * 4); out[o + 1] = Math.min(255, Math.round(g / n / 4) * 4); out[o + 2] = Math.min(255, Math.round(b / n / 4) * 4);
    }
  }
  return out;
}

// --- PNG ---------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** RGB pixels → PNG bytes. */
export function encodePng(rgb: Uint8Array, width: number, height: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 2; header[10] = 0; header[11] = 0; header[12] = 0;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    Buffer.from(rgb.buffer, rgb.byteOffset + y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

export function renderCubePng(geometry: THREE.BufferGeometry, options: RenderOptions): Buffer {
  return encodePng(renderCube(geometry, options), options.size, options.size);
}
