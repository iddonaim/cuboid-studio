/**
 * The cut atlas's sheets. Pictures carry it; text is labels.
 *
 * Colour: the vermilion accent means one thing here — the cut. Cut faces, the
 * wash of cut faces behind a wall, and the cutter's outline are accent;
 * everything else is ink and paper tones.
 */

import type { LLMCutterResult } from '../../../src/lib/operators/types.js';
import {
  ACCENT, FIELD_BOTTOM, FIELD_TOP, HAIR, INK, SHEET, TEXT_2, TONE_LIGHT, TONE_MID,
  esc, line, paragraph, rect, sheet, text, type SheetMeta,
} from '../lib/sheet.js';
import { MISS_BELOW, NEAR_TOTAL_FROM } from './measure.js';

export interface Picture { key: string }

interface Cell {
  cutId: string;
  operator: string;
  cutterType: string;
  picture: Picture;
  shareOnReference: number | null;
  medianShare: number | null;
  shares: number[] | null;
}

export interface AtlasMeme {
  number: number;
  memeId: string;
  imageFile: string | null;
  image: { dataUrl: string; width: number; height: number } | null;
  records: number;
  distinctCuts: number;
  cutterTypes: Array<[string, number]>;
  operators: Array<[string, number]>;
  missShare: number | null;
  medianShare: number | null;
  readings: Array<{ pin: number; moves: string[]; live: Cell | null; frozen: Cell[] }>;
  featured: {
    cutId: string;
    cutter: LLMCutterResult;
    timesRecorded: number;
    blockPicture: Picture;
    blockShare: number | null;
    onCubes: Array<{ variation: string; picture: Picture; share: number | null }>;
  };
  perCube: Array<{ min: number; q1: number; median: number; q3: number; max: number } | null>;
}

export interface AtlasData {
  batchId: string;
  exportSha256: string;
  appCommit: string;
  generatedOn: string;
  fingerprint: string;
  records: number;
  totalMemes: number;
  partial: boolean;
  referenceId: string;
  overall: { cuts: number; pairs: number; miss: number; partial: number; nearTotal: number; csgError: number; cutsMissingEvery: number; cutsMissingSome: number; recordPairs: number; recordMiss: number; recordsMissingSome: number };
  histogram: number[];
  medianShareAll: number;
  byType: Array<{ type: string; pairs: number; miss: number; cuts: number }>;
  cubes: Array<{ id: string; volume: number; missShare: number | null; picture: Picture }>;
  blockVolume: number;
  legendPicture: Picture;
  legendCutter: LLMCutterResult;
  memes: AtlasMeme[];
  pictureHref: (p: Picture) => string;
}

const M = SHEET.margin;
const two = (n: number) => String(n).padStart(2, '0');
const pct = (x: number, digits = 1) => `${(100 * x).toFixed(digits)}%`;
const num = (n: number) => n.toLocaleString('en');
const EXPLORATORY = 'EXPLORATORY — BASELINE-1 pinned no target cube; which cube a cut lands on was not declared before the run';

/** Scale of the little bars under pictures: full width = this share. */
const BAR_FULL = 0.15;

function image(href: string, x: number, y: number, w: number, h: number, extra = ''): string {
  return `<image href="${href}" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" ${extra}/>`;
}

/** A bar under a picture: share of the cube's material removed. A miss gets a
 *  hollow mark instead of a zero-length bar. */
function shareBar(x: number, y: number, w: number, share: number | null): string {
  if (share === null) return '';
  let s = line(x, y + 0.6, x + w, y + 0.6, HAIR, 0.25);
  if (share < MISS_BELOW) {
    s += `<circle cx="${(x + 0.9).toFixed(2)}" cy="${(y + 0.6).toFixed(2)}" r="0.75" fill="#fff" stroke="${INK}" stroke-width="0.3"/>`;
    s += text(x + 2.4, y + 1.35, 'miss', { size: 6, fill: TEXT_2 });
    return s;
  }
  const over = share > BAR_FULL;
  s += rect(x, y, Math.min(1, share / BAR_FULL) * w, 1.2, INK);
  if (over) s += line(x + w, y - 0.6, x + w, y + 1.8, INK, 0.5);
  return s;
}

function memePhoto(m: AtlasMeme, x: number, y: number, boxW: number, boxH: number): { svg: string; height: number } {
  if (!m.image) {
    return {
      svg: rect(x, y, boxW, boxW * 0.6, '#fff', `stroke="${HAIR}" stroke-width="0.25"`) + text(x + boxW / 2, y + boxW * 0.3, 'meme picture not in the sidecar', { size: 7, anchor: 'middle', fill: TEXT_2 }),
      height: boxW * 0.6,
    };
  }
  const scale = Math.min(boxW / m.image.width, boxH / m.image.height);
  const w = m.image.width * scale, h = m.image.height * scale;
  return { svg: image(m.image.dataUrl, x, y, w, h) + rect(x, y, w, h, 'none', `stroke="${INK}" stroke-width="0.25"`), height: h };
}

function tones(x: number, y: number, w: number, parts: Array<[string, number]>, total: number): string {
  const fills = [INK, TONE_MID, TONE_LIGHT, '#fff'];
  let s = '';
  let cursor = x;
  parts.slice(0, 4).forEach(([, count], i) => {
    const pw = (count / total) * w;
    s += rect(cursor, y, Math.max(0, pw - 0.5), 2.6, fills[i], i === 3 ? `stroke="${INK}" stroke-width="0.25"` : '');
    cursor += pw;
  });
  parts.slice(0, 4).forEach(([name, count], i) => {
    const ky = y + 6 + i * 3.6;
    s += rect(x, ky - 2.1, 2.1, 2.1, fills[i], i === 3 ? `stroke="${INK}" stroke-width="0.25"` : '');
    s += text(x + 3.6, ky, name, { size: 7 }) + text(x + w, ky, num(count), { size: 7, mono: true, anchor: 'end', fill: TEXT_2 });
  });
  return s;
}

// ---------------------------------------------------------------------------
// Sheet 1 — how to read, and how many miss
// ---------------------------------------------------------------------------

function frontSheet(d: AtlasData, meta: (title: string, subtitle: string) => SheetMeta): string {
  let s = '';
  const o = d.overall;
  // -- left: one picture, annotated
  const px = M + 4, py = FIELD_TOP + 22, ps = 118;
  s += text(M, FIELD_TOP + 9, 'How to read a picture', { size: 11, weight: 600 });
  s += text(M, FIELD_TOP + 14, `one recorded cut on cube ${d.referenceId} · drawn from the mesh the app's own cutting function returns`, { size: 8, fill: TEXT_2 });
  s += image(d.pictureHref(d.legendPicture), px, py, ps, ps);
  const notes: Array<[string, string]> = [
    ['paper tones', 'the cube as shipped — a thin shell, about 1.6 mm of wall around a hollow; darker where you look into it'],
    ['vermilion face', 'a face the cutter left behind'],
    ['vermilion wash', 'a cut face hidden behind one of the cube\'s own walls, seen through it'],
    ['vermilion outline', 'the cutter itself, drawn through everything — where it sits whether or not it meets material'],
    ['bar under a picture', `share of the cube's material removed; full width = ${Math.round(BAR_FULL * 100)}%`],
    ['hollow dot, “miss”', `the cutter removes under ${MISS_BELOW * 100}% of the cube: it sits in the hollow, or in an opening`],
  ];
  let ny = py + 6;
  const nx = px + ps + 8, nw = 72;
  for (const [label, body] of notes) {
    s += text(nx, ny, label, { size: 8.5, weight: 600 });
    const p = paragraph(nx, ny + 4, body, nw, { size: 7.6, fill: TEXT_2 });
    s += p.svg;
    ny += p.height + 8.5;
  }
  s += shareBar(nx, ny - 2, 21, 0.08) + shareBar(nx + 30, ny - 2, 21, 0);
  const c = d.legendCutter;
  s += text(px, py + ps + 6, `${c.type} · proportions ${c.proportions.join(' × ')} · position ${c.position.join(', ')} · rotation ${c.rotation.join(', ')}°`, { size: 6.5, mono: true, fill: TEXT_2 });
  const p2 = paragraph(M, py + ps + 16, `Every distinct recorded cutter (${num(o.cuts)}) was built on every one of the 70 cubes by the app's own path, applyLLMOperator, and measured: ${num(o.pairs)} cut cubes. The measurements are in the three CSV files beside this atlas. A cut is the cutter's type, proportions, position and rotation — the only fields the cutting path reads.`, 200, { size: 8, fill: TEXT_2 });
  s += p2.svg;
  s += paragraph(M, py + ps + 16 + p2.height + 4, `Reference cube for the reading sheets: ${d.referenceId}, the variation whose miss rate is the median of the 70. Chosen by that rule after the run, because no cube was pinned before it.`, 200, { size: 8, fill: TEXT_2 }).svg;

  // -- right: how many miss
  const ax = 236, aw = SHEET.w - M - ax;
  s += line(ax - 10, FIELD_TOP + 6, ax - 10, FIELD_BOTTOM - 6, HAIR, 0.25);
  let y = FIELD_TOP + 9;
  s += text(ax, y, 'How many cuts miss', { size: 11, weight: 600 });
  if (o.pairs > 0) {
    y += 20;
    s += text(ax, y, pct(o.miss / o.pairs), { size: 34, weight: 600 });
    s += text(ax + 52, y - 5.5, `${num(o.miss)} of ${num(o.pairs)} cut cubes:`, { size: 9 });
    s += text(ax + 52, y - 1, 'the cutter removes nothing', { size: 9 });
    y += 9;
    const parts: Array<[string, number, string, boolean]> = [
      ['miss', o.miss, '#fff', true], ['removes part', o.partial, TONE_MID, false], ['removes nearly all', o.nearTotal, INK, false],
    ];
    let cursor = ax;
    for (const [, count, fill, outline] of parts) {
      const w = (count / o.pairs) * aw;
      s += rect(cursor, y, Math.max(0, w - 0.6), 7, fill, outline ? `stroke="${INK}" stroke-width="0.25"` : '');
      cursor += w;
    }
    y += 12;
    parts.forEach(([label, count, fill, outline], i) => {
      const kx = ax + i * (aw / 3);
      s += rect(kx, y - 2.4, 2.6, 2.6, fill, outline ? `stroke="${INK}" stroke-width="0.25"` : '');
      s += text(kx + 4.2, y, `${label} — ${num(count)}`, { size: 7.5, fill: TEXT_2 });
    });
    y += 5;
    s += text(ax, y, `miss: under ${MISS_BELOW * 100}% of the cube's material · nearly all: ${NEAR_TOTAL_FROM * 100}% or more · subtraction errors: ${o.csgError}`, { size: 6.8, fill: TEXT_2 });
    if (o.recordPairs > 0) {
      y += 4;
      s += text(ax, y, `Counted per record instead (${num(d.records)} records, each cutter as often as it was recorded): ${pct(o.recordMiss / o.recordPairs)} miss.`, { size: 6.8, fill: TEXT_2 });
      y += 3.4;
      s += text(ax, y, `${num(o.recordsMissingSome)} of the ${num(d.records)} records have a cutter that misses at least one of the 70 cubes.`, { size: 6.8, fill: TEXT_2 });
    }

    y += 12;
    s += line(ax, y - 6, ax + aw, y - 6, HAIR, 0.25);
    const stat = (value: string, label: string[], sx: number) => {
      let b = text(sx, y + 4, value, { size: 18, weight: 600 });
      label.forEach((l, i) => { b += text(sx, y + 9 + i * 3.4, l, { size: 7.5, fill: TEXT_2 }); });
      return b;
    };
    s += stat(num(o.cutsMissingEvery), [`of ${num(o.cuts)} cutters miss`, 'every one of the 70 cubes'], ax);
    s += stat(num(o.cutsMissingSome), [`of ${num(o.cuts)} cutters miss`, 'at least one cube'], ax + aw / 3);
    s += stat(pct(d.medianShareAll), ['of a cube\'s material:', 'the median cut'], ax + (2 * aw) / 3);

    // histogram of share removed
    y += 30;
    s += line(ax, y - 8, ax + aw, y - 8, HAIR, 0.25);
    s += text(ax, y - 2, 'Share of the cube removed, all cut cubes', { size: 8.5, weight: 600 });
    const hH = 44, hy = y + 4 + hH, maxBin = Math.max(...d.histogram);
    const binW = aw / d.histogram.length;
    d.histogram.forEach((count, i) => {
      const h = (count / maxBin) * hH;
      s += rect(ax + i * binW + 0.2, hy - h, binW - 0.4, h, i === 0 ? TONE_MID : INK);
    });
    s += line(ax, hy, ax + aw, hy, INK, 0.25);
    for (const tick of [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3]) {
      const tx = ax + (tick / 0.3) * aw;
      s += line(tx, hy, tx, hy + 1.2, INK, 0.25) + text(tx, hy + 4.2, tick === 0.3 ? '30% +' : `${Math.round(tick * 100)}%`, { size: 6.5, anchor: tick === 0.3 ? 'end' : 'middle', fill: TEXT_2 });
    }
    s += text(ax + binW + 1.5, hy - hH + 2, `first bar, grey: 0–0.5%, mostly misses (${num(d.histogram[0])})`, { size: 6.8, fill: TEXT_2 });

    // by cutter type
    y = hy + 14;
    s += line(ax, y - 5, ax + aw, y - 5, HAIR, 0.25);
    s += text(ax, y, 'Misses by cutter type', { size: 8.5, weight: 600 });
    s += text(ax + aw, y, 'share of that type\'s cut cubes that miss', { size: 7, fill: TEXT_2, anchor: 'end' });
    y += 6;
    for (const t of d.byType) {
      s += text(ax, y, t.type, { size: 7.5 }) + text(ax + 36, y, `${num(t.cuts)} cutters`, { size: 7, mono: true, anchor: 'end', fill: TEXT_2 });
      s += rect(ax + 40, y - 2.2, aw - 56, 2.2, TONE_LIGHT) + rect(ax + 40, y - 2.2, (aw - 56) * (t.miss / t.pairs), 2.2, INK);
      s += text(ax + aw, y, pct(t.miss / t.pairs), { size: 7.5, mono: true, anchor: 'end' });
      y += 5.2;
    }
  } else {
    s += text(ax, y + 10, 'No measurements yet — run research:cuts.', { size: 8.5, fill: TEXT_2 });
  }
  return sheet(meta('Cut atlas — e2-base-001', 'What the recorded cuts do to the cubes, meme by meme'), s);
}

// ---------------------------------------------------------------------------
// Sheet 2 — the 70 cubes
// ---------------------------------------------------------------------------

function cubesSheet(d: AtlasData, meta: (title: string, subtitle: string) => SheetMeta): string {
  let s = '';
  const cols = 14, cellW = (SHEET.w - 2 * M) / cols, cellH = 47, ps = 25;
  s += text(M, FIELD_TOP + 7, 'Uncut, as the app loads them (public/models). Under each: its material in cm³, and the share of all recorded cutters that miss it.', { size: 8, fill: TEXT_2 });
  d.cubes.forEach((cube, i) => {
    const x = M + (i % cols) * cellW, y = FIELD_TOP + 13 + Math.floor(i / cols) * cellH;
    s += image(d.pictureHref(cube.picture), x + (cellW - ps) / 2 - 1, y, ps, ps);
    const isRef = cube.id === d.referenceId;
    s += text(x + 1, y + ps + 3.5, cube.id, { size: 7.5, weight: 600, mono: true });
    if (isRef) s += text(x + 12, y + ps + 3.5, 'reference', { size: 6.5, fill: TEXT_2 });
    s += text(x + 1, y + ps + 7.2, `${(cube.volume / 1000).toFixed(1)} cm³`, { size: 6.8, mono: true, fill: TEXT_2 });
    if (cube.missShare !== null) {
      s += rect(x + 1, y + ps + 9, cellW - 13, 1.6, TONE_LIGHT) + rect(x + 1, y + ps + 9, (cellW - 13) * cube.missShare, 1.6, INK);
      s += text(x + cellW - 2.5, y + ps + 10.6, pct(cube.missShare, 0), { size: 6.5, mono: true, anchor: 'end' });
    }
  });
  s += text(M, FIELD_BOTTOM - 3, `A solid 42 mm block would hold ${(d.blockVolume / 1000).toFixed(1)} cm³. The cubes are shells: most of a cutter's volume passes through the hollow.`, { size: 7.5, fill: TEXT_2 });
  return sheet(meta('The 70 cubes', 'What every cut in this atlas is made on'), s);
}

// ---------------------------------------------------------------------------
// Meme sheet A — readings × translations on the reference cube
// ---------------------------------------------------------------------------

function readingSheet(d: AtlasData, m: AtlasMeme, meta: (title: string, subtitle: string) => SheetMeta): string {
  let s = '';
  // left column: the meme
  const lw = 74;
  const photo = memePhoto(m, M, FIELD_TOP + 8, lw, 96);
  s += photo.svg;
  let y = FIELD_TOP + 8 + photo.height + 7;
  s += text(M, y, m.memeId, { size: 6.5, mono: true, fill: TEXT_2 });
  y += 9;
  s += text(M, y, `${m.distinctCuts}`, { size: 18, weight: 600 }) + text(M + 15, y - 3.2, `distinct cuts in`, { size: 7.5, fill: TEXT_2 }) + text(M + 15, y, `${m.records} records`, { size: 7.5, fill: TEXT_2 });
  y += 9;
  s += line(M, y - 4, M + lw, y - 4, HAIR, 0.25);
  s += text(M, y, 'Cutter type', { size: 8, weight: 600 });
  s += tones(M, y + 2.5, lw, m.cutterTypes, m.records);
  y += 9 + Math.min(4, m.cutterTypes.length) * 3.6 + 5;
  s += line(M, y - 4, M + lw, y - 4, HAIR, 0.25);
  s += text(M, y, 'Operator', { size: 8, weight: 600 });
  s += tones(M, y + 2.5, lw, m.operators, m.records);
  y += 9 + Math.min(4, m.operators.length) * 3.6 + 5;
  if (m.missShare !== null && m.medianShare !== null) {
    s += line(M, y - 4, M + lw, y - 4, HAIR, 0.25);
    s += text(M, y, 'On all 70 cubes', { size: 8, weight: 600 });
    y += 5;
    s += text(M, y, 'cut cubes that miss', { size: 7.2, fill: TEXT_2 }) + text(M + lw, y, pct(m.missShare), { size: 8.5, weight: 600, anchor: 'end' });
    s += rect(M, y + 1.5, lw, 2, TONE_LIGHT) + rect(M, y + 1.5, lw * m.missShare, 2, INK);
    y += 9;
    s += text(M, y, 'median share of the cube removed', { size: 7.2, fill: TEXT_2 }) + text(M + lw, y, pct(m.medianShare), { size: 8.5, weight: 600, anchor: 'end' });
  }

  // field: 10 readings × (live + 10)
  const fx = M + lw + 30, fw = SHEET.w - M - fx, cols = 11, liveGap = 3;
  const cw = (fw - liveGap) / cols, ps = Math.min(cw - 2.2, 20.5);
  const top = FIELD_TOP + 11, rowH = (FIELD_BOTTOM - 3 - top) / Math.max(10, m.readings.length);
  s += text(fx + cw / 2 - 1, FIELD_TOP + 5, 'live', { size: 7.5, weight: 600, anchor: 'middle' });
  s += text(fx + cw + liveGap, FIELD_TOP + 5, 'the same reading, frozen and translated ten more times', { size: 7.5, weight: 600 });
  s += text(SHEET.w - M, FIELD_TOP + 5, `cube ${d.referenceId} · bar = share removed, full width ${Math.round(BAR_FULL * 100)}%`, { size: 7, fill: TEXT_2, anchor: 'end' });
  s += line(fx + cw + liveGap / 2 - 0.5, top - 2, fx + cw + liveGap / 2 - 0.5, FIELD_BOTTOM - 4, HAIR, 0.25);

  const defs = new Map<string, string>();
  const use = (p: Picture, x: number, yy: number, size: number) => {
    if (!defs.has(p.key)) defs.set(p.key, `p${defs.size}`);
    return `<use href="#${defs.get(p.key)}" x="${x.toFixed(2)}" y="${yy.toFixed(2)}" width="${size}" height="${size}"/>`;
  };
  let body = '';
  m.readings.forEach((reading, i) => {
    const ry = top + i * rowH;
    body += text(fx - 26, ry + 5.5, `reading ${reading.pin + 1}`, { size: 7.5, weight: 600 });
    reading.moves.slice(0, 3).forEach((move, k) => { body += text(fx - 26, ry + 9.3 + k * 3.1, move, { size: 6.5, fill: TEXT_2 }); });
    const operators = [...new Set([reading.live, ...reading.frozen].filter(Boolean).map((c) => c!.operator))];
    body += text(fx - 26, ry + 9.3 + Math.min(3, reading.moves.length) * 3.1 + 0.8, operators.slice(0, 2).join(', ') + (operators.length > 2 ? '…' : ''), { size: 6.5, weight: 600 });
    const cells: Array<Cell | null> = [reading.live, ...reading.frozen];
    cells.forEach((cell, k) => {
      if (!cell) return;
      const cx = fx + k * cw + (k > 0 ? liveGap : 0) + (cw - ps) / 2 - 1;
      body += use(cell.picture, cx, ry, ps);
      body += shareBar(cx + 0.5, ry + ps + 0.3, ps - 1, cell.shareOnReference);
    });
  });
  s += `<defs>${symbolsFor(defs, d)}</defs>` + body;
  return sheet(meta(`Meme ${two(m.number)} — what its readings do to form`, `Ten readings down, eleven translations across, all on cube ${d.referenceId} · ${EXPLORATORY}`), s);
}

/** Each distinct picture once per sheet, placed with <use>. */
function symbolsFor(defs: Map<string, string>, d: AtlasData): string {
  return [...defs.entries()].map(([key, id]) =>
    `<symbol id="${id}" viewBox="0 0 1 1" preserveAspectRatio="none"><image href="${d.pictureHref({ key })}" width="1" height="1" preserveAspectRatio="none"/></symbol>`).join('');
}

// ---------------------------------------------------------------------------
// Meme sheet B — one cut on the 70 cubes, and the two spreads
// ---------------------------------------------------------------------------

function cubeSheet(d: AtlasData, m: AtlasMeme, meta: (title: string, subtitle: string) => SheetMeta): string {
  let s = '';
  const f = m.featured;
  const lw = 74;
  // left column: the cut itself
  let y = FIELD_TOP + 8;
  const photo = memePhoto(m, M, y, 34, 40);
  s += photo.svg;
  s += text(M + 38, y + 4, 'The cut shown', { size: 8, weight: 600 });
  s += paragraph(M + 38, y + 8, `this meme's most recorded cutter: ${f.timesRecorded} of its ${m.records} records`, lw - 38, { size: 7.2, fill: TEXT_2 }).svg;
  y += Math.max(photo.height, 24) + 4;
  const bs = 46;
  s += image(d.pictureHref(f.blockPicture), M - 2, y, bs, bs);
  const c = f.cutter;
  const params: Array<[string, string]> = [
    ['type', c.type], ['proportions', c.proportions.join('  ')], ['position', c.position.join('  ')], ['rotation', c.rotation.join('  ')],
  ];
  params.forEach(([k, v], i) => {
    s += text(M + bs + 1, y + 8 + i * 8, k, { size: 6.5, fill: TEXT_2 });
    s += text(M + bs + 1, y + 11.4 + i * 8, v, { size: 7, mono: true });
  });
  y += bs + 2;
  s += paragraph(M, y, `in a solid 42 mm block — a reference, not one of the 70${f.blockShare !== null ? `. There the cutter takes ${pct(f.blockShare)} of the block.` : '.'}`, lw, { size: 7, fill: TEXT_2 }).svg;

  // chart 1: from one translation to the next
  y += 15;
  s += line(M, y - 5, M + lw, y - 5, HAIR, 0.25);
  s += text(M, y, 'From one translation to the next', { size: 8, weight: 600 });
  s += paragraph(M, y + 3.6, 'each dot is one translation of that reading: its cut\'s median share removed over the 70 cubes · ring = the live one', lw, { size: 6.6, fill: TEXT_2 }).svg;
  const all = m.readings.flatMap((r) => [r.live, ...r.frozen]).filter((cell): cell is Cell => !!cell && cell.medianShare !== null);
  const xmax = Math.max(0.1, Math.ceil(Math.max(0, ...all.map((cell) => cell.medianShare!)) * 20) / 20);
  const cx0 = M + 9, cw1 = lw - 11, cy0 = y + 14, rh = 5.4;
  const sx = (v: number) => cx0 + (v / xmax) * cw1;
  m.readings.forEach((reading, i) => {
    const ry = cy0 + i * rh;
    s += text(M, ry + 0.9, `${reading.pin + 1}`, { size: 6.5, mono: true, fill: TEXT_2 });
    s += line(cx0, ry, cx0 + cw1, ry, HAIR, 0.25);
    for (const cell of reading.frozen) {
      if (cell.medianShare === null) continue;
      s += `<circle cx="${sx(cell.medianShare).toFixed(2)}" cy="${ry.toFixed(2)}" r="0.85" fill="${INK}" fill-opacity="0.55"/>`;
    }
    if (reading.live && reading.live.medianShare !== null) {
      s += `<circle cx="${sx(reading.live.medianShare).toFixed(2)}" cy="${ry.toFixed(2)}" r="1.25" fill="none" stroke="${INK}" stroke-width="0.4"/>`;
    }
  });
  const axisY = cy0 + m.readings.length * rh - 1;
  s += line(cx0, axisY, cx0 + cw1, axisY, INK, 0.25);
  for (const tick of [0, xmax / 2, xmax]) {
    s += line(sx(tick), axisY, sx(tick), axisY + 1.1, INK, 0.25);
    s += text(sx(tick), axisY + 4, `${(tick * 100).toFixed(tick * 100 % 1 ? 1 : 0)}%`, { size: 6.5, anchor: 'middle', fill: TEXT_2 });
  }
  s += text(M, cy0 - 3.4, 'reading', { size: 6.2, fill: TEXT_2 });

  // field: the featured cut on all 70
  const fx = M + lw + 10, fw = SHEET.w - M - fx, cols = 14, cw = fw / cols, ps = Math.min(cw - 1.6, 20.5), rowH = 29.5;
  const top = FIELD_TOP + 8;
  s += text(fx, FIELD_TOP + 4.5, 'The same cutter on each of the 70 cubes', { size: 7.5, weight: 600 });
  s += text(SHEET.w - M, FIELD_TOP + 4.5, `bar = share of that cube removed, full width ${Math.round(BAR_FULL * 100)}%`, { size: 7, fill: TEXT_2, anchor: 'end' });
  const defs = new Map<string, string>();
  let body = '';
  f.onCubes.forEach((cube, i) => {
    const x = fx + (i % cols) * cw + (cw - ps) / 2, yy = top + Math.floor(i / cols) * rowH;
    if (!defs.has(cube.picture.key)) defs.set(cube.picture.key, `q${defs.size}`);
    body += `<use href="#${defs.get(cube.picture.key)}" x="${x.toFixed(2)}" y="${yy.toFixed(2)}" width="${ps}" height="${ps}"/>`;
    body += shareBar(x + 0.5, yy + ps + 0.3, ps - 1, cube.share);
    body += text(x + 0.5, yy + ps + 5, cube.variation, { size: 6.2, mono: true, fill: cube.variation === d.referenceId ? INK : TEXT_2, weight: cube.variation === d.referenceId ? 600 : 400 });
    if (cube.share !== null && cube.share >= MISS_BELOW) body += text(x + ps - 0.5, yy + ps + 5, pct(cube.share), { size: 6.2, mono: true, anchor: 'end', fill: TEXT_2 });
  });
  s += `<defs>${symbolsFor(defs, d)}</defs>` + body;

  // chart 2: from one cube to the next, across all of this meme's cuts
  const gy = top + 5 * rowH + 6, gh = FIELD_BOTTOM - 9 - gy;
  s += line(fx, gy - 4, fx + fw, gy - 4, HAIR, 0.25);
  s += text(fx, gy, 'From one cube to the next', { size: 8, weight: 600 });
  s += text(fx + 42, gy, `all ${m.records} of this meme's recorded cuts on each cube: hairline = smallest to largest share removed, bar = middle half, dot = median`, { size: 6.8, fill: TEXT_2 });
  const present = m.perCube.filter((p): p is NonNullable<typeof p> => !!p);
  if (present.length) {
    const ymax = Math.max(0.1, Math.ceil(Math.max(...present.map((p) => p.max)) * 20) / 20);
    const py0 = gy + 4, ph = gh - 8, base = py0 + ph;
    const gx = fx + 9, gw = fw - 9, step = gw / m.perCube.length;
    const sy = (v: number) => base - (v / ymax) * ph;
    for (const tick of [0, ymax / 2, ymax]) {
      s += line(gx, sy(tick), gx + gw, sy(tick), HAIR, 0.25);
      s += text(gx - 1.5, sy(tick) + 0.9, `${(tick * 100).toFixed(tick * 100 % 1 ? 1 : 0)}%`, { size: 6.5, anchor: 'end', fill: TEXT_2 });
    }
    m.perCube.forEach((p, i) => {
      if (!p) return;
      const x = gx + (i + 0.5) * step;
      s += line(x, sy(p.max), x, sy(p.min), INK, 0.25);
      s += rect(x - 0.7, sy(p.q3), 1.4, Math.max(0.3, sy(p.q1) - sy(p.q3)), TONE_MID);
      s += `<circle cx="${x.toFixed(2)}" cy="${sy(p.median).toFixed(2)}" r="0.8" fill="${INK}"/>`;
      if (i % 10 === 0 || i === m.perCube.length - 1) s += text(x, base + 3.6, d.cubes[i].id, { size: 6.2, mono: true, anchor: 'middle', fill: TEXT_2 });
    });
  }
  return sheet(meta(`Meme ${two(m.number)} — one cut, seventy cubes`, `Its most recorded cutter on every variation, and how far the removed share moves · ${EXPLORATORY}`), s);
}

// ---------------------------------------------------------------------------

export function buildAtlasSheets(d: AtlasData): string[] {
  const total = 2 + d.memes.length * 2;
  let n = 0;
  const meta = (title: string, subtitle: string): SheetMeta => {
    n += 1;
    return {
      title,
      subtitle,
      provenance: [
        `${d.batchId} · BASELINE-1 · ${num(d.records)} records · exploratory`,
        `export sha256 ${d.exportSha256.slice(0, 16)}… · geometry ${d.fingerprint}`,
        `code ${d.appCommit.slice(0, 10)} · ${d.generatedOn}${d.partial ? ' · DRAFT: measurements incomplete' : ''}`,
      ],
      folio: `${n} / ${total}`,
      running: `${d.batchId} cut atlas · every cut built by the app's applyLLMOperator · npm run research:cuts, research:atlas · vermilion = the cut`,
    };
  };
  const sheets = [frontSheet(d, meta), cubesSheet(d, meta)];
  for (const m of d.memes) {
    sheets.push(readingSheet(d, m, meta));
    sheets.push(cubeSheet(d, m, meta));
  }
  return sheets;
}

export { ACCENT, esc };
