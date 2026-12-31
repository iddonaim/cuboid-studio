#!/usr/bin/env node
/**
 * Renders the POETIKS system section as one self-contained HTML page.
 *
 *   node scripts/system-section/build.mjs <section_data_v7.json> <overlay.json> <out.html>
 *
 * Inputs
 *   - the canonical section data (lives in Drive, not in this repo — see
 *     src/research/ontology.ts for where); nodes, edges, tracks and palette
 *     are drawn exactly as that file states them;
 *   - docs/system-section/overlay.v8-candidate.json: the where-it-runs aspect
 *     and the proposals that wait for a ruling.
 *
 * Nothing here edits the section data. No dependencies.
 */
import fs from 'node:fs';

const [v7Path, overlayPath, outPath] = process.argv.slice(2);
if (!v7Path || !overlayPath || !outPath) {
  console.error('usage: build.mjs <section_data.json> <overlay.json> <out.html>');
  process.exit(1);
}
const v7 = JSON.parse(fs.readFileSync(v7Path, 'utf8'));
const ov = JSON.parse(fs.readFileSync(overlayPath, 'utf8'));
const PAL = v7.palette;

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const byOrder = (a, b) => a.order - b.order;
const actorKey = (id) => id.replace(/^actor_/, '');

// ---------------------------------------------------------------- model
const stages = [...v7.stages].sort(byOrder);
const bands = [...v7.bands].sort(byOrder);
const ghosts = (ov.proposed?.ghost_nodes ?? []).map((g) => ({ ...g, ghost: true, fill: 'empty', solid: 'cylinder', slot: 0.9 }));
const nodes = [...v7.nodes.map((n) => ({ ...n })), ...ghosts];
const nodeById = new Map(nodes.map((n) => [n.id, n]));

const allEdges = [
  ...v7.edges.map(([s, t, verb, by]) => ({ s, t, verb, by })),
  ...ghosts.flatMap((g) => g.edges.map(([s, t, verb, by]) => ({ s, t, verb, by, ghost: true }))),
];
const flowEdges = allEdges.filter((e) => !e.s.startsWith('actor_'));
for (const e of allEdges) {
  if (!e.s.startsWith('actor_')) continue;
  const n = nodeById.get(e.t);
  (n.actedBy ??= []).push({ actor: actorKey(e.s), verb: e.verb });
}

const runtimeById = new Map(ov.deployment.runtimes.map((r) => [r.id, r]));
for (const n of nodes) {
  n.rt = ov.deployment.node_runtime[n.id] ?? (n.ghost ? { runs: ['browser'], tag: n.tag, note: '', source: [] } : null);
  n.tracks = v7.cross_sections.filter((c) => c.nodes.includes(n.id)).map((c) => c.id);
}
const additions = new Map();
for (const a of ov.proposed?.item_additions ?? []) (additions.get(a.node) ?? additions.set(a.node, []).get(a.node)).push(a);
const touched = new Set(ov.audit.changes_since_v7.flatMap((c) => c.touches));
for (const g of ghosts) touched.add(g.id);

// ---------------------------------------------------------------- layout
// The drawing follows the v7 plate: white paper, hairlines, colour for the
// actor only, three frames (box holds, stadium runs, circle is an output),
// right-angle connectors.
const NW = 144, NH = 72, GAP = 22, PAD = 18;
const LEFT = 24, GUT = 128, TITLE_H = 100, HEAD_H = 78, ROW_H = 138, TOPPAD = 44, LANE = 4;
const OUT_R = 26, OUT_H = 90, OUT_RING = 5; // output circle radius; height it occupies with its caption
const colX0 = LEFT + GUT;
const cellNodes = (st, bd) => nodes.filter((n) => n.stage === st && n.band === bd).sort((a, b) => a.slot - b.slot);

let x = colX0;
const cols = stages.map((st) => {
  const n = Math.max(...bands.map((b) => cellNodes(st.id, b.id).length), 2);
  const w = n * NW + (n - 1) * GAP + 2 * PAD;
  const col = { ...st, x, w, cx: x + w / 2 };
  x += w;
  return col;
});
const colX1 = x;
const IW = colX1 - colX0;
const W = colX1 + LEFT;
const headY = TITLE_H;
const bandsY = headY + HEAD_H;
const rowTop = (r) => bandsY + TOPPAD + r * ROW_H;
const bandsBottom = rowTop(bands.length - 1) + NH + 50;

bands.forEach((bd, bi) => {
  for (const col of cols) {
    const list = cellNodes(col.id, bd.id);
    list.forEach((n, i) => {
      n.cx = col.cx + (i - (list.length - 1) / 2) * (NW + GAP);
      n.x = n.cx - NW / 2;
      n.y = rowTop(bi);
      n.row = bi;
      n.shape = n.solid === 'sphere' ? 'circle' : n.solid === 'cylinder' ? 'stadium' : 'box';
      n.h = n.shape === 'circle' ? OUT_R * 2 : NH;
      n.cy = n.y + n.h / 2;
    });
  }
});
const rowBottom = (r) => rowTop(r) + (nodes.some((n) => n.row === r && n.shape === 'circle') ? OUT_H : NH);

// ------------------------------------------------------------- connectors
const r1 = (v) => Math.round(v * 10) / 10;
const sidesOf = new Map(nodes.map((n) => [n.id, { top: [], bottom: [], left: [], right: [] }]));
const rowHas = (row, a, b) => nodes.some((n) => n.row === row && n.cx > Math.min(a, b) + 1 && n.cx < Math.max(a, b) - 1);
for (const e of flowEdges) {
  const s = nodeById.get(e.s), t = nodeById.get(e.t);
  if (s.row === t.row) {
    if (!rowHas(s.row, s.cx, t.cx)) { e.kind = 'side'; e.ss = s.cx < t.cx ? 'right' : 'left'; e.ts = s.cx < t.cx ? 'left' : 'right'; }
    else { e.kind = 'over'; e.ss = 'top'; e.ts = 'top'; }
  } else if (t.row > s.row) { e.kind = 'down'; e.ss = 'bottom'; e.ts = 'top'; }
  else { e.kind = 'up'; e.ss = 'top'; e.ts = 'bottom'; }
  sidesOf.get(s.id)[e.ss].push({ e, end: 's', other: t });
  sidesOf.get(t.id)[e.ts].push({ e, end: 't', other: s });
}
function port(n, side, frac) {
  if (side === 'top' || side === 'bottom') {
    const nudge = side === 'bottom' ? 2 : -2; // keeps a leg leaving one row off a leg entering the next
    if (n.shape === 'circle') {
      const px = n.cx + (frac - 0.5) * 30 + nudge;
      const dy = Math.sqrt((OUT_R + OUT_RING) ** 2 - (px - n.cx) ** 2);
      return [px, side === 'top' ? n.cy - dy : n.cy + dy];
    }
    const inset = n.shape === 'stadium' ? 38 : 14;
    return [n.x + inset + (NW - 2 * inset) * frac + nudge, side === 'top' ? n.y : n.y + n.h];
  }
  if (n.shape === 'circle') {
    const py = n.cy + (frac - 0.5) * 16;
    const dx = Math.sqrt((OUT_R + OUT_RING) ** 2 - (py - n.cy) ** 2);
    return [side === 'left' ? n.cx - dx : n.cx + dx, py];
  }
  const py = n.y + 14 + (n.h - 28) * frac;
  const bulge = n.shape === 'stadium' ? NH / 2 - Math.sqrt((NH / 2) ** 2 - (py - n.cy) ** 2) : 0;
  return [side === 'left' ? n.x + bulge : n.x + NW - bulge, py];
}
for (const n of nodes) {
  const sd = sidesOf.get(n.id);
  for (const side of ['top', 'bottom', 'left', 'right']) {
    const key = side === 'top' || side === 'bottom' ? 'cx' : 'cy';
    const list = sd[side].sort((a, b) => a.other[key] - b.other[key]);
    list.forEach((a, k) => { a.e[a.end + 'p'] = port(n, side, (k + 1) / (list.length + 1)); });
  }
}
// Horizontal runs live in lanes in the gap between two rows; long vertical
// runs live in whatever column of free space clears the rows in between.
const gapRange = (g) => [g < 0 ? bandsY + 8 : rowBottom(g) + 10, g >= bands.length - 1 ? bandsBottom - 6 : rowTop(g + 1) - 10];
const laneStore = {};
function lanesFor(g) {
  if (!laneStore[g]) {
    const [lo, hi] = gapRange(g);
    const n = Math.max(1, Math.floor((hi - lo) / LANE) + 1);
    const start = lo + (hi - lo - (n - 1) * LANE) / 2, mid = (lo + hi) / 2;
    laneStore[g] = Array.from({ length: n }, (_, i) => ({ y: start + i * LANE, segs: [] })).sort((a, b) => Math.abs(a.y - mid) - Math.abs(b.y - mid));
  }
  return laneStore[g];
}
function allocH(g, xa, xb) {
  const x1 = Math.min(xa, xb) - 6, x2 = Math.max(xa, xb) + 6;
  const L = lanesFor(g);
  let lane = L.find((l) => l.segs.every(([a, b]) => x2 < a || x1 > b));
  if (!lane) { lane = L.reduce((m, l) => (l.segs.length < m.segs.length ? l : m)); allocH.shared = (allocH.shared ?? 0) + 1; }
  lane.segs.push([x1, x2]);
  return lane.y;
}
const extent = (n) => (n.shape === 'circle' ? [n.cx - OUT_R - OUT_RING - 4, n.cx + OUT_R + OUT_RING + 4] : [n.x, n.x + NW]);
const vruns = [];
function allocV(xa, xb, rowA, rowB, yTop, yBot) {
  // The free column that adds the least sideways travel between the two ends.
  let best = null;
  for (let px = colX0 + 4; px <= colX1 - 4; px += LANE) {
    const cost = Math.abs(px - xa) + Math.abs(px - xb) + Math.abs(px - xb) * 0.01;
    if (best && cost >= best.cost) continue;
    if (nodes.some((n) => n.row >= rowA && n.row <= rowB && px > extent(n)[0] - 6 && px < extent(n)[1] + 6)) continue;
    if (!vruns.every((v) => Math.abs(v.x - px) >= LANE || v.y2 < yTop || v.y1 > yBot)) continue;
    best = { px, cost };
  }
  const px = best ? best.px : xb;
  vruns.push({ x: px, y1: yTop, y2: yBot });
  return px;
}
function route(e) {
  const s = nodeById.get(e.s), t = nodeById.get(e.t);
  const [sx, sy] = e.sp, [tx, ty] = e.tp;
  if (e.kind === 'side') return [[sx, sy], [(sx + tx) / 2, sy], [(sx + tx) / 2, ty], [tx, ty]];
  if (e.kind === 'over') { const y = allocH(s.row - 1, sx, tx); return [[sx, sy], [sx, y], [tx, y], [tx, ty]]; }
  const down = e.kind === 'down';
  const g1 = down ? s.row : s.row - 1, g2 = down ? t.row - 1 : t.row;
  if (g1 === g2) {
    if (Math.abs(sx - tx) < 1.5) return [[sx, sy], [sx, ty]];
    const y = allocH(g1, sx, tx);
    return [[sx, sy], [sx, y], [tx, y], [tx, ty]];
  }
  const rA = Math.min(s.row, t.row) + 1, rB = Math.max(s.row, t.row) - 1;
  const span = [gapRange(Math.min(g1, g2))[0], gapRange(Math.max(g1, g2))[1]];
  const xg = allocV(sx, tx, rA, rB, span[0], span[1]);
  const y1 = allocH(g1, sx, xg), y2 = allocH(g2, xg, tx);
  return [[sx, sy], [sx, y1], [xg, y1], [xg, y2], [tx, y2], [tx, ty]];
}
function roundPath(raw, r = 5) {
  const pts = [];
  for (const p of raw) if (!pts.length || Math.hypot(p[0] - pts.at(-1)[0], p[1] - pts.at(-1)[1]) > 0.05) pts.push(p);
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
    const l1 = Math.hypot(x1 - x0, y1 - y0), l2 = Math.hypot(x2 - x1, y2 - y1);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    d += ` L${r1(x1 - ((x1 - x0) / l1) * rr)} ${r1(y1 - ((y1 - y0) / l1) * rr)} Q${r1(x1)} ${r1(y1)} ${r1(x1 + ((x2 - x1) / l2) * rr)} ${r1(y1 + ((y2 - y1) / l2) * rr)}`;
  }
  return d + ` L${r1(pts.at(-1)[0])} ${r1(pts.at(-1)[1])}`;
}
const spanOf = (e) => Math.abs(nodeById.get(e.s).row - nodeById.get(e.t).row) * 2000 + Math.abs(e.sp[0] - e.tp[0]);
for (const e of [...flowEdges].sort((a, b) => spanOf(a) - spanOf(b))) e.d = roundPath(route(e));

// ------------------------------------------------------------- text helpers
function wrap(text, max) {
  const out = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && (line + ' ' + word).length > max) { out.push(line); line = word; }
    else line = line ? line + ' ' + word : word;
  }
  if (line) out.push(line);
  return out;
}
const SANS = `Geist, Rubik, 'Helvetica Neue', Helvetica, Arial, 'Arial Hebrew', sans-serif`;
const MONO = `'Geist Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace`;
const INK = PAL.ink, PAPER = PAL.paper, WHITE = '#FFFFFF', MUTED = '#65625B', RULE = '#DEDBD1', FAINT = '#ECE9E0';
const mix = (a, b, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
// The actor colours as given are for swatches; a light one (the yellow) vanishes as a hairline.
// Lines take the same hue darkened toward ink, fills the same hue thinned toward white.
const LINE = Object.fromEntries(['architect', 'user', 'llm', 'external'].map((a) => [a, mix(PAL[a], INK, a === 'external' ? 0.42 : 0.2)]));
const fieldOf = (stageId) => mix(stages.find((st) => st.id === stageId).color, PAPER, 0.7);
const TINT = Object.fromEntries(['architect', 'user', 'llm', 'external'].map((a) => [a, mix(PAL[a], WHITE, 0.82)]));
const PROPER = { railway: 'Railway', vercel: 'Vercel', firestore: 'Firestore', firebase: 'Firebase', anthropic: 'Anthropic', openrouter: 'OpenRouter', localstorage: 'localStorage' };
const tagText = (t) => { const low = t.toLowerCase().replace(/[a-z]+/g, (w) => PROPER[w] ?? w); return /^localStorage/.test(low) ? low : low.charAt(0).toUpperCase() + low.slice(1); };
const T = (cls, x, y, text, extra = '') => `<text class="${cls}" x="${r1(x)}" y="${r1(y)}"${extra}>${esc(text)}</text>`;

// ------------------------------------------------------------- svg: section
const svg = [];
const defs = ['architect', 'user', 'llm', 'external', 'ink']
  .map((a) => `<marker id="ah-${a}" viewBox="0 0 8 8" refX="7.4" refY="4" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M0.6 1 L7.4 4 L0.6 7z" fill="${a === 'ink' ? INK : LINE[a]}"/></marker>`)
  .join('');

// title block
svg.push(T('t-word', LEFT, 42, 'POETIKS'));
svg.push(T('t-sub', LEFT, 66, v7.meta.subtitle));
svg.push(T('t-reg', W - LEFT, 32, v7.meta.title, ' text-anchor="end"'));
svg.push(T('t-reg', W - LEFT, 49, `SECTION DATA V7 · 2026-09-05 · ${v7.nodes.length} NODES · ${v7.edges.length} EDGES · ${bands.length} BANDS · ${stages.length} STAGES`, ' text-anchor="end"'));
svg.push(T('t-reg', W - LEFT, 66, `CHECKED AGAINST CODE ${ov.meta.written} · WHERE IT RUNS ADDED, CANDIDATE`, ' text-anchor="end"'));
svg.push(`<line x1="${LEFT}" y1="82" x2="${W - LEFT}" y2="82" stroke="${INK}" stroke-width="1"/>`);

// stage line, with a numbered marker per stage
const stageY = headY + 28;
for (const c of cols) svg.push(`<rect x="${c.x + (c === cols[0] ? 0 : 3)}" y="${stageY + 40}" width="${c.w - (c === cols[0] ? 3 : c === cols.at(-1) ? 3 : 6)}" height="${bandsBottom - stageY - 40}" fill="${fieldOf(c.id)}"/>`);
svg.push(`<line x1="${colX0}" y1="${stageY}" x2="${W - LEFT}" y2="${stageY}" stroke="${INK}" stroke-width="2.4"/>`);
for (const c of cols) {
  const [num, ...name] = c.title.split(' ');
  const mx = c.x + PAD + 15;
  svg.push(`<circle cx="${mx}" cy="${stageY}" r="17" fill="${INK}"/>`);
  svg.push(T('t-stagenum', mx, stageY + 4.8, num, ' text-anchor="middle"'));
  svg.push(`<rect x="${mx + 22}" y="${stageY - 14}" width="${name.join(' ').length * 19.5 + 20}" height="28" fill="${PAPER}"/>`);
  svg.push(T('t-stage', mx + 31, stageY + 8.5, name.join(' ')));
  svg.push(T('t-he', mx + 31, stageY + 31, c.title_he));
  svg.push(T('t-small', mx + 31 + c.title_he.length * 8.6 + 14, stageY + 31, c.subtitle));
}
// band rules and labels
bands.forEach((b, i) => {
  const y = i === 0 ? bandsY : (rowBottom(i - 1) + rowTop(i)) / 2;
  if (i > 0) svg.push(`<line x1="${LEFT}" y1="${r1(y)}" x2="${W - LEFT}" y2="${r1(y)}" stroke="${RULE}" stroke-width="0.8"/>`);
  const [num, ...rest] = b.title.split(' ');
  const ty = rowTop(i) + 9;
  const bl = wrap(rest.join(' '), 13);
  svg.push(T('t-small', LEFT, ty, num));
  bl.forEach((ln, k) => svg.push(T('t-band', LEFT, ty + 18 + k * 14, ln)));
  svg.push(T('t-he-s', LEFT, ty + 18 + bl.length * 14 + 4, b.title_he));
});
svg.push(`<line x1="${LEFT}" y1="${bandsBottom}" x2="${W - LEFT}" y2="${bandsBottom}" stroke="${INK}" stroke-width="0.8"/>`);

// the band the data calls the active-product axis: one heavy line through the outputs
{
  const outs = nodes.filter((n) => n.shape === 'circle');
  if (outs.length) svg.push(`<line class="axis" x1="${colX0}" y1="${r1(outs[0].cy)}" x2="${W - LEFT}" y2="${r1(outs[0].cy)}" stroke="${INK}" stroke-width="6"/>`);
}
// tracks drawn through the section (shown only when that reading is on)
for (const c of v7.cross_sections) {
  const pts = c.nodes.map((id) => nodeById.get(id)).filter(Boolean).map((n) => `${r1(n.cx)} ${r1(n.cy)}`);
  svg.push(`<path class="track track-${c.id}" d="M${pts.join(' L')}" fill="none" stroke="${PAL[c.color]}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round" opacity="0.4"/>`);
}
// connectors, under the nodes
for (const e of flowEdges) {
  const major = nodeById.get(e.s).shape === 'circle' || nodeById.get(e.t).shape === 'circle';
  svg.push(`<path class="edge${major ? ' major' : ''}${e.ghost ? ' ghost' : ''}" data-s="${e.s}" data-t="${e.t}" d="${e.d}" fill="none" stroke="${LINE[e.by]}" stroke-width="${major ? 1.7 : 1.1}"${e.ghost ? ' stroke-dasharray="3 3"' : ''} marker-end="url(#ah-${e.by})"/>`);
}
// nodes
for (const n of nodes) {
  const actorColor = LINE[n.actor], actorTint = TINT[n.actor];
  const rtFill = n.rt ? runtimeById.get(n.rt.runs[0]).color : WHITE;
  const unfilled = n.fill === 'empty' || n.ghost;
  const cls = ['node', n.shape, n.ghost ? 'ghost' : '', touched.has(n.id) ? 'delta' : ''].filter(Boolean).join(' ');
  const g = [`<g class="${cls}" data-id="${n.id}" data-tracks="${n.tracks.join(' ')}" data-rt="${n.rt ? n.rt.runs.join(' ') : ''}" tabindex="0" role="button" aria-label="${esc(n.title)}">`];
  const m = /^O(\d) — (.+)$/.exec(n.title);
  if (n.shape === 'circle') {
    const c = `cx="${r1(n.cx)}" cy="${r1(n.cy)}"`;
    g.push(`<rect x="${r1(n.cx - 66)}" y="${r1(n.y - 4)}" width="132" height="${OUT_H + 4}" fill="${PAPER}" opacity="0"/>`);
    const field = fieldOf(n.stage);
    g.push(`<circle ${c} r="${OUT_R + OUT_RING}" fill="${field}"/>`);
    g.push(`<circle class="outline" ${c} r="${OUT_R + OUT_RING - 1.5}" fill="none" stroke="${actorColor}" stroke-width="2.4"/>`);
    g.push(`<circle ${c} r="${OUT_R}" fill="${INK}"/>`);
    g.push(T('t-outnum', n.cx, n.cy + 7.5, m ? m[1] : '', ' text-anchor="middle"'));
    g.push(T('t-title halo', n.cx, n.y + OUT_R * 2 + 22, m ? m[2] : n.title, ` text-anchor="middle" style="stroke:${field}"`));
    if (n.rt) g.push(T('t-tag halo', n.cx, n.y + OUT_R * 2 + 36, tagText(n.rt.tag), ` text-anchor="middle" style="stroke:${field}"`));
    (n.actedBy ?? []).forEach((a, k) => g.push(`<circle cx="${r1(n.cx + OUT_R + OUT_RING + 7 + k * 10)}" cy="${r1(n.y + 4)}" r="3.4" fill="${PAL[a.actor]}" stroke="${LINE[a.actor]}" stroke-width="0.8"/>`));
  } else {
    const rx = n.shape === 'stadium' ? NH / 2 : 3;
    const box = `x="${r1(n.x)}" y="${r1(n.y)}" width="${NW}" height="${NH}" rx="${rx}"`;
    g.push(`<rect ${box} fill="${PAPER}"/><rect class="f-law" ${box} fill="${unfilled ? PAPER : actorTint}"/><rect class="f-rt" ${box} fill="${rtFill}"/>`);
    g.push(`<rect class="outline" ${box} fill="none" stroke="${actorColor}" stroke-width="1.5"${unfilled ? ' stroke-dasharray="4 3.5"' : ''}/>`);
    const lines = wrap(n.title, n.shape === 'stadium' ? 14 : 15).slice(0, 3);
    const y0 = n.y + (n.rt ? 31 : 40) - (lines.length - 1) * 7;
    lines.forEach((ln, k) => g.push(T('t-title', n.cx, y0 + k * 14, ln, ' text-anchor="middle"')));
    if (n.rt) g.push(T('t-tag', n.cx, n.y + NH - 9, tagText(n.rt.tag), ' text-anchor="middle"'));
    const inset = n.shape === 'stadium' ? 30 : 10;
    (n.actedBy ?? []).forEach((a, k) => g.push(`<circle cx="${r1(n.x + NW - inset - k * 10)}" cy="${r1(n.y + 10)}" r="3.4" fill="${PAL[a.actor]}" stroke="${LINE[a.actor]}" stroke-width="0.8"/>`));
    if (additions.has(n.id) || n.ghost) {
      const bx = n.x + NW - (n.shape === 'stadium' ? 8 : 0), by = n.shape === 'stadium' ? n.y + 10 : n.y + NH;
      g.push(`<circle cx="${r1(bx)}" cy="${r1(by)}" r="9" fill="${INK}"/>`);
      g.push(T('t-delta', bx, by + 4, 'Δ', ' text-anchor="middle"'));
    }
  }
  g.push('</g>');
  svg.push(g.join(''));
}

// ------------------------------------------------------------- svg: the six readings
const readY = bandsBottom + 34;
svg.push(T('t-band', LEFT, readY, `${v7.cross_sections.length === 6 ? 'SIX' : v7.cross_sections.length} DECLARED READINGS`));
v7.cross_sections.forEach((c, i) => {
  const y = readY + 26 + i * 21;
  const xs = c.nodes.map((id) => nodeById.get(id)).filter(Boolean).map((n) => n.cx);
  const g = [`<g class="reading" data-mode="t-${c.id}" tabindex="0" role="button" aria-label="Show the ${esc(c.title.toLowerCase())} reading">`];
  g.push(`<rect x="${LEFT}" y="${y - 10.5}" width="${W - 2 * LEFT}" height="21" fill="${PAPER}"/>`);
  g.push(`<text class="t-read" x="${LEFT}" y="${y + 3.4}" style="fill:${mix(PAL[c.color], INK, 0.35)}">${esc(c.title)}</text>`);
  g.push(`<line x1="${r1(Math.min(...xs))}" y1="${y}" x2="${r1(Math.max(...xs))}" y2="${y}" stroke="${PAL[c.color]}" stroke-width="1.6"/>`);
  for (const px of xs) g.push(`<circle cx="${r1(px)}" cy="${y}" r="4" fill="${PAL[c.color]}"/>`);
  g.push(T('t-small', W - LEFT, y + 3.4, String(xs.length), ' text-anchor="end"'));
  g.push('</g>');
  svg.push(g.join(''));
});
const readBottom = readY + 26 + v7.cross_sections.length * 21;
svg.push(`<line x1="${LEFT}" y1="${readBottom + 8}" x2="${W - LEFT}" y2="${readBottom + 8}" stroke="${INK}" stroke-width="0.8"/>`);

// ------------------------------------------------------------- svg: where it runs
const stripY = readBottom + 44;
const HA = 116, HB = 116, LANEGAP = 76;
const yA = stripY, yB = stripY + HA + LANEGAP;
const sx = (v) => colX0 + (v / 1796) * IW;
const hostLayout = {
  h_railway: [0, 290, yA], h_vercel: [374, 1040, yA], h_actions: [1124, 1336, yA], h_hosting: [1356, 1556, yA], h_hub: [1576, 1796, yA],
  h_geo: [0, 350, yB], h_local: [374, 654, yB], h_llm: [674, 970, yB], h_firebase: [990, 1796, yB],
};
svg.push(T('t-small', LEFT, yA + 10, '07'));
wrap('WHERE IT RUNS', 13).forEach((ln, k) => svg.push(T('t-band', LEFT, yA + 28 + k * 14, ln)));
['Added here;', 'not in v7.'].forEach((ln, k) => svg.push(T('t-note', LEFT, yA + 64 + k * 13, ln)));
svg.push(T('t-small', LEFT, yB + 10, '08'));
wrap('WHAT IT RELIES ON', 13).forEach((ln, k) => svg.push(T('t-band', LEFT, yB + 28 + k * 14, ln)));

const hostBox = {};
for (const h of ov.deployment.hosts) {
  const [a, b, y] = hostLayout[h.id];
  hostBox[h.id] = { x: sx(a), w: sx(b) - sx(a), y, h: y === yA ? HA : HB };
}
const seamGeom = {
  'h_railway>h_geo': { v: 145 }, 'h_vercel>h_geo': { from: 394, to: 320, lane: 0.62 }, 'h_vercel>h_local': { v: 514 },
  'h_vercel>h_llm': { v: 822 }, 'h_vercel>h_firebase': { v: 1015, ly: 0.78 }, 'h_actions>h_llm': { from: 1146, to: 944, lane: 0.36, hop: 1015 },
  'h_actions>h_firebase': { v: 1236, ly: 0.78 }, 'h_hosting>h_firebase': { v: 1456 },
};
const label = (cx, cy, text, anchor = 'middle') => {
  const w = text.length * 6.5 + 12;
  const x0 = anchor === 'start' ? cx - 4 : cx - w / 2;
  return `<rect x="${r1(x0)}" y="${r1(cy - 8)}" width="${r1(w)}" height="15" fill="${PAPER}"/>` + T('t-seam', anchor === 'start' ? cx + 2 : cx, cy + 3, text, ` text-anchor="${anchor}"`);
};
const seamOut = [];
for (const s of ov.deployment.seams) {
  const key = `${s.from}>${s.to}`;
  const two = s.kind === 'data' && /READ/.test(s.label);
  const attrs = `class="seam" data-a="${s.from}" data-b="${s.to}" fill="none" stroke="${INK}" stroke-width="1.1" marker-end="url(#ah-ink)"${two ? ' marker-start="url(#ah-ink)"' : ''}${s.kind === 'http' ? ' stroke-dasharray="5 4"' : ''}`;
  if (s.kind === 'embed' || s.kind === 'file') {
    // A short horizontal link between two neighbours in the top row.
    const A = hostBox[s.from], B = hostBox[s.to];
    const ltr = A.x < B.x;
    const x1 = ltr ? A.x + A.w : A.x, x2 = ltr ? B.x - 1 : B.x + B.w + 1;
    const y = yA + ({ 'h_vercel>h_railway': 44, 'h_railway>h_vercel': 88 }[key] ?? 66);
    seamOut.push(`<path class="seam" data-a="${s.from}" data-b="${s.to}" d="M${r1(x1)} ${y} L${r1(x2)} ${y}" fill="none" stroke="${INK}" stroke-width="1.1" stroke-dasharray="2 3.5" marker-end="url(#ah-ink)"/>`);
    seamOut.push(label((x1 + x2) / 2, y - 14, s.label));
    continue;
  }
  const gm = seamGeom[key];
  const y1 = yA + HA, y2 = yB - 1;
  if (gm.v !== undefined) {
    const X = sx(gm.v);
    seamOut.push(`<path ${attrs} d="M${r1(X)} ${y1 + (two ? 1 : 0)} L${r1(X)} ${y2}"/>`);
    seamOut.push(label(X + 9, y1 + LANEGAP * (gm.ly ?? 0.5), s.label, 'start'));
  } else {
    const X1 = sx(gm.from), X2 = sx(gm.to), yl = y1 + LANEGAP * gm.lane, r = 6, d = X2 < X1 ? -1 : 1;
    let p = `M${r1(X1)} ${y1} L${r1(X1)} ${r1(yl - r)} Q${r1(X1)} ${r1(yl)} ${r1(X1 + d * r)} ${r1(yl)}`;
    if (gm.hop !== undefined) {
      const xh = sx(gm.hop);
      p += ` L${r1(xh - d * 5)} ${r1(yl)} A5 5 0 0 ${d < 0 ? 0 : 1} ${r1(xh + d * 5)} ${r1(yl)}`;
    }
    p += ` L${r1(X2 - d * r)} ${r1(yl)} Q${r1(X2)} ${r1(yl)} ${r1(X2)} ${r1(yl + r)} L${r1(X2)} ${y2}`;
    seamOut.push(`<path ${attrs} d="${p}"/>`);
    seamOut.push(label(X2 + 9, (yl + y2) / 2 + 4, s.label, 'start'));
  }
}
svg.push(seamOut.join(''));
for (const h of ov.deployment.hosts) {
  const b = hostBox[h.id];
  const tint = h.runtimes.length ? runtimeById.get(h.runtimes[0]).color : null;
  const box = `x="${r1(b.x)}" y="${b.y}" width="${r1(b.w)}" height="${b.h}" rx="2"`;
  const g = [`<g class="host" data-id="${h.id}" data-rt="${h.runtimes.join(' ')}" tabindex="0" role="button" aria-label="${esc(h.title + ' ' + h.name)}">`];
  g.push(`<rect ${box} fill="${WHITE}"/>`);
  if (tint) g.push(`<rect class="f-rt" ${box} fill="${tint}"/>`);
  g.push(`<rect class="outline" ${box} fill="none" stroke="${INK}" stroke-width="1.1"${h.id === 'h_hub' ? ' stroke-dasharray="4 3.5"' : ''}/>`);
  if (tint) g.push(`<rect x="${r1(b.x + b.w - 24)}" y="${b.y + 11}" width="12" height="12" fill="${tint}" stroke="${INK}" stroke-width="0.8"/>`);
  g.push(T('t-small', b.x + 14, b.y + 21, h.title.toUpperCase()));
  g.push(T('t-host', b.x + 14, b.y + 42, h.name));
  h.lines.forEach((ln, k) => g.push(T('t-line', b.x + 14, b.y + 61 + k * 14, ln)));
  g.push('</g>');
  svg.push(g.join(''));
}

// ------------------------------------------------------------- svg: register
const legY = yB + HB + 38;
svg.push(`<line x1="${LEFT}" y1="${legY}" x2="${W - LEFT}" y2="${legY}" stroke="${INK}" stroke-width="1"/>`);
const blockW = (W - 2 * LEFT) / 4;
const block = (i, title, sub) => {
  const bx = LEFT + i * blockW;
  svg.push(T('t-band', bx, legY + 26, title), T('t-note', bx, legY + 43, sub));
  svg.push(`<line x1="${r1(bx)}" y1="${legY + 52}" x2="${r1(bx + blockW - 32)}" y2="${legY + 52}" stroke="${RULE}" stroke-width="1"/>`);
  return bx;
};
const rowY = (k) => legY + 72 + k * 18;
let bx = block(0, 'ACTOR', 'Colour: who authored a frame, who delivers an arrow');
v7.actors.forEach((a, k) => {
  const key = actorKey(a.id), y = rowY(k);
  svg.push(`<rect x="${r1(bx)}" y="${y - 10}" width="26" height="13" rx="2" fill="${TINT[key]}" stroke="${LINE[key]}" stroke-width="1.5"/>`);
  const name = key === 'llm' ? 'LLM' : a.title.charAt(0) + a.title.slice(1).toLowerCase();
  svg.push(T('t-line', bx + 36, y, name), T('t-he-s', bx + 36 + name.length * 6.2 + 12, y, a.title_he));
});
bx = block(1, 'FRAME', 'Shape: what kind of thing it is');
[['Holds: an input, a choice, a rule', 'box'], ['Runs: a process', 'stadium'], ['Output: O1 to O8', 'circle'], ['Declared, held empty', 'empty']].forEach(([t, k], i) => {
  const y = rowY(i);
  if (k === 'circle') svg.push(`<circle cx="${r1(bx + 13)}" cy="${y - 3.5}" r="6.5" fill="${WHITE}" stroke="${INK}" stroke-width="1.3"/>`);
  else svg.push(`<rect x="${r1(bx)}" y="${y - 10}" width="26" height="13" rx="${k === 'stadium' ? 6.5 : 2}" fill="${k === 'empty' ? PAPER : WHITE}" stroke="${INK}" stroke-width="1.3"${k === 'empty' ? ' stroke-dasharray="4 3"' : ''}/>`);
  svg.push(T('t-line', bx + 36, y, t));
});
bx = block(2, 'MARK', 'The small signs');
svg.push(`<circle cx="${r1(bx + 13)}" cy="${rowY(0) - 3.5}" r="3.4" fill="${PAL.user}" stroke="${LINE.user}" stroke-width="0.8"/>`, T('t-line', bx + 36, rowY(0), 'An actor acts on this node directly'));
svg.push(`<circle cx="${r1(bx + 13)}" cy="${rowY(1) - 3.5}" r="7.5" fill="${INK}"/>`, T('t-delta-s', bx + 13, rowY(1) - 0.2, 'Δ', ' text-anchor="middle"'), T('t-line', bx + 36, rowY(1), 'Changed since v7: proposed, not ruled'));
svg.push(`<line x1="${r1(bx)}" y1="${rowY(2) - 3.5}" x2="${r1(bx + 26)}" y2="${rowY(2) - 3.5}" stroke="${INK}" stroke-width="1.1" stroke-dasharray="5 4"/>`, T('t-line', bx + 36, rowY(2), 'A call over the network'));
svg.push(`<line x1="${r1(bx)}" y1="${rowY(3) - 3.5}" x2="${r1(bx + 26)}" y2="${rowY(3) - 3.5}" stroke="${INK}" stroke-width="1.1" stroke-dasharray="2 3.5"/>`, T('t-line', bx + 36, rowY(3), 'Embedded, or a file carried by hand'));
bx = block(3, 'RUNS ON', 'The line at the foot of each node');
ov.deployment.runtimes.forEach((r, k) => {
  const cx0 = bx + (k % 2) * (blockW / 2 - 12), y = rowY(Math.floor(k / 2));
  svg.push(`<rect x="${r1(cx0)}" y="${y - 10}" width="13" height="13" fill="${r.color}" stroke="${INK}" stroke-width="0.8"/>`);
  svg.push(T('t-line', cx0 + 22, y, r.short));
});
svg.push(T('t-reg', LEFT, legY + 164, `${v7.meta.source.toUpperCase()} · DATA: SECTION DATA V7 · OVERLAY ${ov.meta.written} · NOTHING HERE IS RULED`));
svg.push(T('t-reg', W - LEFT, legY + 164, v7.meta.title, ' text-anchor="end"'));
const H = legY + 182;

// ------------------------------------------------------------- page
const data = {
  nodes: nodes.map((n) => ({
    id: n.id, title: n.title, stage: n.stage, band: n.band, actor: n.actor, items: n.items ?? [], ghost: !!n.ghost,
    proposal: n.proposal ?? null, rt: n.rt, tracks: n.tracks, actedBy: n.actedBy ?? [], add: (additions.get(n.id) ?? []).map((a) => ({ p: a.proposal, item: a.item })),
  })),
  edges: flowEdges.map((e) => ({ s: e.s, t: e.t, verb: e.verb, by: e.by, ghost: !!e.ghost })),
  stages: Object.fromEntries(stages.map((s) => [s.id, s.title])),
  bands: Object.fromEntries(bands.map((b) => [b.id, b.title])),
  runtimes: Object.fromEntries(ov.deployment.runtimes.map((r) => [r.id, r.title])),
  hosts: ov.deployment.hosts, seams: ov.deployment.seams, changes: ov.audit.changes_since_v7,
  tracks: v7.cross_sections.map((c) => ({ id: c.id, title: c.title, color: PAL[c.color] })),
  pal: PAL,
};
const trackCss = v7.cross_sections.map((c) =>
  `svg[data-mode="t-${c.id}"] .track-${c.id}{display:inline}svg[data-mode="t-${c.id}"] .node:not([data-tracks~="${c.id}"]){opacity:.18}svg[data-mode="t-${c.id}"] .reading:not([data-mode="t-${c.id}"]){opacity:.28}`).join('\n');
const buttons = [
  ['section', 'Section'],
  ...v7.cross_sections.map((c) => ['t-' + c.id, c.title.charAt(0) + c.title.slice(1).toLowerCase(), PAL[c.color]]),
  ['runs', 'Where it runs'], ['delta', 'Since v7'],
].map(([id, t, color]) => `<button type="button" data-mode="${id}"${id === 'section' ? ' aria-pressed="true"' : ''}>${color ? `<i style="background:${color}"></i>` : ''}${esc(t)}</button>`).join('');

const changeHtml = ov.audit.changes_since_v7.map((c) => `
  <article>
    <h3><span class="pid">${esc(c.id)}</span> ${esc(c.what)}</h3>
    <p class="meta">${esc(c.date)} · ${esc(c.commit)} · ${c.needs_iddo ? '<b>needs your ruling</b>' : 'no ruling needed'}</p>
    <p>${esc(c.detail)}</p>
    <p><b>On the sheet:</b> ${esc(c.v7_effect)}</p>
    <p><b>Proposed:</b> ${esc(c.proposal)}</p>
    <p class="src">${c.source.map(esc).join('<br>')}</p>
  </article>`).join('');
const li = (arr) => arr.map((t) => `<li>${esc(t)}</li>`).join('');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>POETIKS system section — checked against code ${esc(ov.meta.written)}</title>
<meta name="claude:search" content="The POETIKS system section drawn as one interactive sheet: four stages (Map, Encode, Evolution, Decode) across six bands, with every node, connection and track from the section data. Buttons switch between aspects, including where each part runs and what changed since the last version; selecting a box shows what it holds and what it connects to. A system diagram, architecture map and code-check record in one page.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&family=Rubik:wght@400;500;700&display=swap" rel="stylesheet">
<style>
  :root { --ink:${INK}; --paper:${PAPER}; --muted:${MUTED}; --rule:${RULE}; --sans:${SANS}; --mono:${MONO}; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--paper); color:var(--ink); font-family:var(--sans); font-size:15px; line-height:1.55; -webkit-font-smoothing:antialiased; }
  header.bar { position:sticky; top:0; z-index:5; background:var(--paper); border-bottom:1px solid var(--ink); padding:0 24px; display:flex; flex-wrap:wrap; column-gap:2px; align-items:stretch; }
  header.bar .lab { font-size:10px; font-weight:600; letter-spacing:.18em; color:var(--muted); margin-right:14px; align-self:center; }
  header.bar button { font:inherit; font-size:12.5px; font-weight:500; letter-spacing:.01em; padding:13px 11px 11px; border:0; border-bottom:2px solid transparent; background:transparent; color:var(--muted); cursor:pointer; display:inline-flex; align-items:center; gap:7px; transition:color .15s, border-color .15s; }
  header.bar button i { width:7px; height:7px; border-radius:50%; display:inline-block; }
  header.bar button:hover { color:var(--ink); }
  header.bar button[aria-pressed="true"] { color:var(--ink); border-bottom-color:var(--ink); }
  header.bar button:focus-visible, .node:focus-visible, .host:focus-visible, .reading:focus-visible, aside button:focus-visible { outline:2px solid ${PAL.architect}; outline-offset:2px; }
  header.bar .zoomer { margin-left:auto; display:inline-flex; align-items:stretch; }
  header.bar .zoomer button { padding-left:10px; padding-right:10px; color:var(--ink); }
  header.bar .zoomer output { align-self:center; min-width:44px; text-align:center; font-size:12px; color:var(--muted); font-variant-numeric:tabular-nums; }
  .stage { display:grid; grid-template-columns:minmax(0,1fr); align-items:start; }
  body.has-panel .stage { grid-template-columns:minmax(0,1fr) 348px; }
  .canvas { overflow:auto; }
  .canvas svg { display:block; width:100%; height:auto; }

  aside { display:none; position:sticky; top:46px; max-height:calc(100vh - 46px); overflow:auto; border-left:1px solid var(--ink); padding:22px 24px 48px; }
  body.has-panel aside { display:block; }
  aside button.close { float:right; font:inherit; font-size:11px; letter-spacing:.12em; text-transform:uppercase; border:0; background:transparent; color:var(--muted); padding:4px 0; cursor:pointer; }
  aside button.close:hover { color:var(--ink); }
  aside h2 { font-size:15px; font-weight:700; letter-spacing:.1em; margin:0 0 4px; clear:both; padding-top:6px; }
  aside .where { font-size:10.5px; letter-spacing:.14em; color:var(--muted); margin:0 0 14px; text-transform:uppercase; }
  aside h4 { font-size:10px; font-weight:600; letter-spacing:.18em; color:var(--muted); margin:22px 0 4px; text-transform:uppercase; }
  aside ul { margin:0; padding:0; list-style:none; }
  aside li { font-size:13.5px; line-height:1.45; padding:7px 0; border-top:1px solid var(--rule); }
  aside li .k { font-size:10px; letter-spacing:.1em; color:var(--muted); margin-left:8px; text-transform:uppercase; white-space:nowrap; }
  aside li .by { display:inline-block; width:7px; height:7px; border-radius:50%; margin-right:8px; vertical-align:1px; }
  aside li.variable { color:${PAL.variable}; }
  aside li.neutral { color:var(--muted); }
  aside li.prop { border-top-style:dashed; border-top-color:var(--ink); }
  aside .src { font-family:var(--mono); font-size:11px; line-height:1.6; color:var(--muted); word-break:break-word; }
  aside p { font-size:13.5px; margin:8px 0; }
  main.notes { max-width:76ch; padding:56px 24px 96px; }
  main.notes h2 { font-size:12px; font-weight:700; letter-spacing:.18em; text-transform:uppercase; margin:56px 0 12px; padding-top:14px; border-top:1px solid var(--ink); }
  main.notes h2:first-child { margin-top:0; }
  main.notes article { padding:18px 0 6px; }
  main.notes article + article { border-top:1px solid var(--rule); }
  main.notes h3 { font-size:18px; font-weight:600; line-height:1.3; margin:0 0 4px; text-wrap:balance; }
  main.notes .pid { font-size:11px; font-weight:700; letter-spacing:.08em; background:var(--ink); color:var(--paper); padding:2px 7px; margin-right:8px; vertical-align:3px; }
  main.notes .meta { font-size:12px; letter-spacing:.04em; color:var(--muted); }
  main.notes .src { font-family:var(--mono); font-size:11.5px; line-height:1.7; color:var(--muted); }
  main.notes p { margin:10px 0; }
  main.notes ul { padding-left:18px; }
  main.notes li { margin:8px 0; }
  svg text { font-family:var(--sans); fill:var(--ink); }
  .t-word { font-size:28px; font-weight:700; letter-spacing:4px; }
  .t-sub { font-size:12px; font-weight:500; letter-spacing:2.4px; }
  .t-reg { font-size:9px; letter-spacing:1.2px; fill:var(--muted); }
  .t-stagenum { font-size:13.5px; font-weight:700; fill:var(--paper); letter-spacing:.3px; }
  .t-stage { font-size:24px; font-weight:700; letter-spacing:4px; }
  .t-he { font-size:13.5px; font-weight:500; }
  .t-he-s { font-size:11.5px; fill:var(--muted); }
  .t-small { font-size:9px; letter-spacing:1.1px; fill:var(--muted); text-transform:uppercase; }
  .t-band { font-size:12px; font-weight:700; letter-spacing:1.2px; }
  .t-title { font-size:11.8px; font-weight:600; letter-spacing:.3px; }
  .t-tag { font-size:9.6px; fill:var(--muted); }
  .t-outnum { font-size:22px; font-weight:700; fill:var(--paper); }
  .t-delta { font-size:11.5px; font-weight:700; fill:var(--paper); }
  .t-delta-s { font-size:9.5px; font-weight:700; fill:var(--paper); }
  .t-read { font-size:9.8px; font-weight:600; letter-spacing:1px; }
  .t-seam { font-size:9px; letter-spacing:.9px; fill:var(--ink); }
  .t-host { font-size:15px; font-weight:600; }
  .t-line { font-size:11px; }
  .t-note { font-size:10.5px; fill:var(--muted); }
  .node, .host, .reading { cursor:pointer; outline-offset:3px; }
  .node:focus:not(:focus-visible), .host:focus:not(:focus-visible), .reading:focus:not(:focus-visible) { outline:none; }
  .edge { opacity:.5; transition:opacity .18s cubic-bezier(.2,.8,.2,1); }
  .edge.major { opacity:.85; }
  .halo { paint-order:stroke; stroke-width:5px; stroke-linejoin:round; }
  .node, .host, .seam, .reading { transition:opacity .18s cubic-bezier(.2,.8,.2,1); }
  .track, .f-rt { display:none; }
  .reading:hover line { stroke-width:2; }
  svg[data-mode^="t-"] .edge { opacity:.08; }
  svg[data-mode="runs"] .f-rt { display:inline; }
  svg[data-mode="runs"] .f-law { display:none; }
  svg[data-mode="runs"] .edge { opacity:.14; }
  svg[data-mode="delta"] .node:not(.delta) { opacity:.18; }
  svg[data-mode="delta"] .edge { opacity:.06; }
  svg[data-mode="delta"] .edge.ghost { opacity:1; }
  ${trackCss}
  svg.focus .edge { opacity:.06; }
  svg.focus .edge.hl { opacity:1; stroke-width:2.4; }
  svg[data-mode^="t-"] .axis, svg[data-mode="delta"] .axis { opacity:.2; }
  svg.focus .node:not(.hl) { opacity:.25; }
  svg.hostfocus .node:not(.hl) { opacity:.18; }
  svg.hostfocus .edge { opacity:.06; }
  svg.hostfocus .host:not(.hl) { opacity:.3; }
  svg.hostfocus .seam:not(.hl) { opacity:.12; }
  svg.hostfocus .f-rt { display:inline; }
  .sel .outline { stroke-width:2.6; }
  @media (max-width: 980px) { body.has-panel .stage { grid-template-columns:1fr; } aside { position:static; max-height:none; border-left:0; border-top:1px solid var(--ink); } .canvas svg { min-width:1180px; } header.bar { padding:0 12px; } }
  @media (prefers-reduced-motion: reduce) { .edge, .node, .host, .seam, .reading, header.bar button { transition:none; } }
</style>
</head>
<body>
<header class="bar"><span class="lab">READING</span>${buttons}<span class="zoomer" role="group" aria-label="Zoom"><button type="button" id="zout" aria-label="Zoom out">−</button><output id="zval"></output><button type="button" id="zin" aria-label="Zoom in">+</button><button type="button" id="zfit">Fit</button></span></header>
<div class="stage">
  <div class="canvas">
    <svg id="sheet" data-mode="section" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="POETIKS system section: four stages by six bands, with where each part runs">
      <defs>${defs}</defs>
      <rect width="${W}" height="${H}" fill="${PAPER}"/>
      ${svg.join('\n      ')}
    </svg>
  </div>
  <aside id="panel" aria-live="polite"></aside>
</div>
<main class="notes">
  <h2>Reading the sheet</h2>
  <p>Columns are the four stages; rows are the six bands. A frame takes the colour of whoever authored it, and an arrow the colour of whoever delivers. Boxes hold, rounded frames run, numbered circles are the eight outputs. The small line at the foot of each node says where that part physically runs; the two rows under the readings show those places and how they connect. Point at a node to see only its own connections, and select it for what it holds, receives and delivers. The row of readings at the top, or the six lines under the section, switch to one track at a time, to where it runs, or to what changed since v7.</p>
  <h2>What the check found</h2>
  <p>${esc(ov.audit.result)}</p>
  ${changeHtml}
  <h2>Checked, no change</h2>
  <ul>${li(ov.audit.checked_no_change)}</ul>
  <h2>Not checked</h2>
  <ul>${li(ov.audit.not_checked)}</ul>
  <h2>How it was checked</h2>
  <p>${esc(ov.meta.method)}</p>
  <p class="src">${Object.entries(ov.meta.checked_against).map(([k, v]) => esc(k + ' ' + v)).join('<br>')}</p>
</main>
<script>
const D = ${JSON.stringify(data).replace(/</g, '\\u003c')};
const sheet = document.getElementById('sheet'), panel = document.getElementById('panel');
const N = Object.fromEntries(D.nodes.map(n => [n.id, n]));
const h = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const cap = s => s === 'llm' ? 'LLM' : s.charAt(0).toUpperCase() + s.slice(1);
let selected = null;
function intro() { document.body.classList.remove('has-panel'); panel.innerHTML = ''; }
const open = html => { panel.innerHTML = '<button type="button" class="close" aria-label="Close details">Close</button>' + html; document.body.classList.add('has-panel'); panel.querySelector('.close').addEventListener('click', () => select(null, null)); };
function showNode(id) {
  const n = N[id];
  const inn = D.edges.filter(e => e.t === id), out = D.edges.filter(e => e.s === id);
  const edge = (e, other) => '<li' + (e.ghost ? ' class="prop"' : '') + '><i class="by" style="background:' + D.pal[e.by] + '"></i>' + h(e.verb) + '<span class="k">' + (other === 's' ? 'from ' : 'to ') + h(N[e[other]].title) + '</span></li>';
  let s = '<h2>' + h(n.title) + '</h2><p class="where">' + h(D.stages[n.stage]) + ' · ' + h(D.bands[n.band]) + ' · ' + h(cap(n.actor)) + '</p>';
  if (n.ghost) s += '<p><b>Proposed (' + h(n.proposal) + '), not in v7.</b> Drawn dashed until you rule on it.</p>';
  s += '<h4>What it holds</h4><ul>' + n.items.map(i => '<li class="' + h(i[1]) + '">' + h(i[0]) + '<span class="k">' + h(i[1]) + '</span></li>').join('') +
       n.add.map(a => '<li class="prop">' + h(a.item[0]) + '<span class="k">proposed · ' + h(a.p) + '</span></li>').join('') + '</ul>';
  if (n.actedBy.length) s += '<h4>Who acts on it</h4><ul>' + n.actedBy.map(a => '<li><i class="by" style="background:' + D.pal[a.actor] + '"></i>' + h(cap(a.actor)) + ' ' + h(a.verb) + '</li>').join('') + '</ul>';
  if (inn.length) s += '<h4>Receives</h4><ul>' + inn.map(e => edge(e, 's')).join('') + '</ul>';
  if (out.length) s += '<h4>Delivers</h4><ul>' + out.map(e => edge(e, 't')).join('') + '</ul>';
  if (n.rt) s += '<h4>Where it runs</h4><ul>' + n.rt.runs.map(r => '<li>' + h(D.runtimes[r]) + '</li>').join('') + '</ul>' + (n.rt.note ? '<p>' + h(n.rt.note) + '</p>' : '') + '<p class="src">' + n.rt.source.map(h).join('<br>') + '</p>';
  if (n.tracks.length) s += '<h4>Tracks</h4><p>' + n.tracks.map(t => h(D.tracks.find(x => x.id === t).title)).join(' · ') + '</p>';
  open(s);
}
function showHost(id) {
  const x = D.hosts.find(q => q.id === id);
  const seams = D.seams.filter(q => q.from === id || q.to === id);
  const name = q => { const o = D.hosts.find(z => z.id === q); return o.title + ' · ' + o.name; };
  open('<h2>' + h(x.name) + '</h2><p class="where">' + h(x.title) + '</p><ul>' + x.lines.map(l => '<li>' + h(l) + '</li>').join('') + '</ul>' +
    (seams.length ? '<h4>Connections</h4><ul>' + seams.map(q => '<li>' + h(q.label.toLowerCase()) + '<span class="k">' + (q.from === id ? 'to ' + h(name(q.to)) : 'from ' + h(name(q.from))) + '</span>' + (q.note ? '<br>' + h(q.note) : '') + '</li>').join('') + '</ul>' : '<p>No data connection to the other parts.</p>') +
    '<h4>Read from</h4><p class="src">' + x.source.map(h).join('<br>') + '</p>');
}
function focusNode(id) {
  sheet.classList.remove('hostfocus'); sheet.classList.toggle('focus', !!id);
  sheet.querySelectorAll('.hl').forEach(e => e.classList.remove('hl'));
  if (!id) return;
  const keep = new Set([id]);
  sheet.querySelectorAll('.edge').forEach(e => { if (e.dataset.s === id || e.dataset.t === id) { e.classList.add('hl'); keep.add(e.dataset.s); keep.add(e.dataset.t); } });
  sheet.querySelectorAll('.node').forEach(g => { if (keep.has(g.dataset.id)) g.classList.add('hl'); });
}
function focusHost(id) {
  sheet.classList.remove('focus'); sheet.classList.toggle('hostfocus', !!id);
  sheet.querySelectorAll('.hl').forEach(e => e.classList.remove('hl'));
  if (!id) return;
  const host = D.hosts.find(q => q.id === id), keep = new Set([id]);
  sheet.querySelectorAll('.seam').forEach(e => { if (e.dataset.a === id || e.dataset.b === id) { e.classList.add('hl'); keep.add(e.dataset.a); keep.add(e.dataset.b); } });
  sheet.querySelectorAll('.host').forEach(g => { if (keep.has(g.dataset.id)) g.classList.add('hl'); });
  sheet.querySelectorAll('.node').forEach(g => { if (g.dataset.rt.split(' ').some(r => host.runtimes.includes(r))) g.classList.add('hl'); });
}
function select(kind, id) {
  sheet.querySelectorAll('.sel').forEach(e => e.classList.remove('sel'));
  selected = id ? { kind, id } : null;
  if (!id) { intro(); focusNode(null); return; }
  sheet.querySelector('[data-id="' + id + '"]').classList.add('sel');
  if (kind === 'node') { showNode(id); focusNode(id); } else { showHost(id); focusHost(id); }
}
const restore = () => { if (!selected) { focusNode(null); } else if (selected.kind === 'node') focusNode(selected.id); else focusHost(selected.id); };
sheet.querySelectorAll('.node').forEach(g => {
  g.addEventListener('mouseenter', () => { if (!selected) focusNode(g.dataset.id); });
  g.addEventListener('mouseleave', restore);
  g.addEventListener('click', ev => { ev.stopPropagation(); select('node', g.dataset.id); });
  g.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); select('node', g.dataset.id); } });
});
sheet.querySelectorAll('.host').forEach(g => {
  g.addEventListener('mouseenter', () => { if (!selected) focusHost(g.dataset.id); });
  g.addEventListener('mouseleave', restore);
  g.addEventListener('click', ev => { ev.stopPropagation(); select('host', g.dataset.id); });
  g.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); select('host', g.dataset.id); } });
});
sheet.addEventListener('click', () => select(null, null));
document.addEventListener('keydown', ev => { if (ev.key === 'Escape') select(null, null); });
document.querySelectorAll('header.bar button[data-mode]').forEach(b => b.addEventListener('click', () => {
  sheet.dataset.mode = b.dataset.mode;
  document.querySelectorAll('header.bar button[data-mode]').forEach(o => o.setAttribute('aria-pressed', String(o === b)));
}));
const STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2], VBW = sheet.viewBox.baseVal.width;
let zoom = null;
function setZoom(z) {
  zoom = z;
  sheet.style.width = z ? VBW * z + 'px' : '';
  showZoom();
}
function showZoom() { document.getElementById('zval').textContent = Math.round((zoom ?? sheet.getBoundingClientRect().width / VBW) * 100) + '%'; }
addEventListener('resize', showZoom);
const current = () => zoom ?? sheet.getBoundingClientRect().width / VBW;
document.getElementById('zin').addEventListener('click', () => setZoom(STEPS.find(v => v > current() + 0.01) ?? STEPS.at(-1)));
document.getElementById('zout').addEventListener('click', () => setZoom([...STEPS].reverse().find(v => v < current() - 0.01) ?? STEPS[0]));
document.getElementById('zfit').addEventListener('click', () => setZoom(null));
sheet.querySelectorAll('.reading').forEach(g => {
  const go = ev => { ev.stopPropagation(); const cur = sheet.dataset.mode === g.dataset.mode; document.querySelector('header.bar button[data-mode="' + (cur ? 'section' : g.dataset.mode) + '"]').click(); };
  g.addEventListener('click', go);
  g.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); go(ev); } });
});
const m = new URLSearchParams(location.search).get('mode');
if (m) { const b = document.querySelector('header.bar button[data-mode="' + m + '"]'); if (b) b.click(); }
intro();
showZoom();
</script>
</body>
</html>
`;
fs.writeFileSync(outPath, html);
if (allocH.shared) console.warn(`note: ${allocH.shared} connector runs share a lane (the gaps between rows are full)`);
console.log(`wrote ${outPath}: ${nodes.length} nodes (${ghosts.length} proposed), ${flowEdges.length} drawn connections, ${W}x${H}`);
