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
// The sheet is drawn as a section. The eight outputs sit on one ground line;
// what runs stands above it as solid blocks, what is held is outlined, and
// the external band lies below ground. Only the hand-offs into and out of
// the outputs, and what rises from below ground, are drawn by default; every
// other connection appears when its node is pointed at.
const LEFT = 24, GUT = 136, PITCH = 158, PAD = 22, GUTTER = 92;
const HOLD = { w: 140, h: 62 }, RUN = { w: 148, h: 78 };
const OUT_R = 29, OUT_RING = 6, CAPTION = 52;
const TITLE_H = 104, HEAD_H = 122, TOPPAD = 48, ROWGAP = 72, LANE = 3.5;
const colX0 = LEFT + GUT;
const cellNodes = (st, bd) => nodes.filter((n) => n.stage === st && n.band === bd).sort((a, b) => a.slot - b.slot);
for (const n of nodes) {
  n.shape = n.solid === 'sphere' ? 'circle' : n.solid === 'cylinder' ? 'run' : 'hold';
  const d = n.shape === 'run' ? RUN : HOLD;
  n.w = n.shape === 'circle' ? OUT_R * 2 : d.w;
  n.h = n.shape === 'circle' ? OUT_R * 2 : d.h;
}
let x = colX0;
const cols = stages.map((st, i) => {
  const k = Math.max(...bands.map((b) => cellNodes(st.id, b.id).length), 2);
  const w = (k - 1) * PITCH + RUN.w + 2 * PAD;
  const col = { ...st, x, w, cx: x + w / 2 };
  x += w + (i < stages.length - 1 ? GUTTER : 0);
  return col;
});
const colX1 = x;
const IW = colX1 - colX0;
const W = colX1 + LEFT;
const headY = TITLE_H;
const bandsY = headY + HEAD_H;
const isOutBand = (b) => nodes.some((n) => n.band === b.id && n.shape === 'circle');
const rowH = bands.map((b) => Math.max(...nodes.filter((n) => n.band === b.id).map((n) => n.h)));
const rowY = [];
{
  let y = bandsY + TOPPAD;
  bands.forEach((b, i) => { rowY[i] = y; y += rowH[i] + ROWGAP + (isOutBand(b) ? CAPTION : 0); });
}
const rowTop = (r) => rowY[r];
const rowBottom = (r) => rowY[r] + rowH[r] + (isOutBand(bands[r]) ? CAPTION : 0);
const bandsBottom = rowY.at(-1) + rowH.at(-1) + 46;
bands.forEach((bd, bi) => {
  for (const col of cols) {
    const list = cellNodes(col.id, bd.id);
    list.forEach((n, i) => {
      n.cx = col.cx + (i - (list.length - 1) / 2) * PITCH;
      n.x = n.cx - n.w / 2;
      n.y = rowTop(bi) + (rowH[bi] - n.h) / 2;
      n.cy = n.y + n.h / 2;
      n.row = bi;
    });
  }
});
const outRow = bands.findIndex(isOutBand);
const groundY = rowY[outRow] + rowH[outRow] / 2;
const earthTop = rowBottom(outRow) + 14;

// Three outputs of one stage are one composition in three states (rulings A07, A08):
// they are ringed together, and a connection made to all three is drawn once.
const groups = stages
  .map((st) => nodes.filter((n) => n.stage === st.id && n.shape === 'circle').sort((a, b) => a.cx - b.cx))
  .filter((l) => l.length >= 3)
  .map((l) => {
    const pad = 9, r = OUT_R + OUT_RING + pad;
    const gx = l[0].cx - r, gx2 = l.at(-1).cx + r;
    return { id: 'grp_' + l[0].stage, shape: 'group', members: l.map((n) => n.id), row: l[0].row, stage: l[0].stage, band: l[0].band, x: gx, w: gx2 - gx, y: l[0].cy - r, h: 2 * r, cx: (gx + gx2) / 2, cy: l[0].cy };
  });
const drawn = [];
{
  const used = new Set();
  const push = (m, k, v) => (m.get(k) ?? m.set(k, []).get(k)).push(v);
  for (const g of groups) {
    const mem = new Set(g.members), into = new Map(), outOf = new Map();
    flowEdges.forEach((e, i) => {
      if (mem.has(e.t) && !mem.has(e.s)) push(into, e.s, i);
      if (mem.has(e.s) && !mem.has(e.t)) push(outOf, e.t, i);
    });
    for (const [src, idx] of into) if (new Set(idx.map((i) => flowEdges[i].t)).size === g.members.length) {
      idx.forEach((i) => used.add(i));
      drawn.push({ s: src, t: g.id, by: flowEdges[idx[0]].by, ghost: flowEdges[idx[0]].ghost, ids: [[src], g.members] });
    }
    for (const [dst, idx] of outOf) if (new Set(idx.map((i) => flowEdges[i].s)).size === g.members.length) {
      idx.forEach((i) => used.add(i));
      drawn.push({ s: g.id, t: dst, by: flowEdges[idx[0]].by, ghost: flowEdges[idx[0]].ghost, ids: [g.members, [dst]] });
    }
  }
  flowEdges.forEach((e, i) => { if (!used.has(i)) drawn.push({ s: e.s, t: e.t, by: e.by, ghost: e.ghost, ids: [[e.s], [e.t]] }); });
}
const shapeById = new Map([...nodes, ...groups].map((n) => [n.id, n]));
const isOut = (n) => n.shape === 'circle' || n.shape === 'group';
for (const e of drawn) {
  const S = shapeById.get(e.s), Tn = shapeById.get(e.t);
  e.major = isOut(S) || isOut(Tn) || S.band === 'roots';
}

// ------------------------------------------------------------- connectors
const r1 = (v) => Math.round(v * 10) / 10;
const sidesOf = new Map([...shapeById.keys()].map((id) => [id, { top: [], bottom: [], left: [], right: [] }]));
const rowHas = (row, a, b) => nodes.some((n) => n.row === row && n.cx > Math.min(a, b) + 1 && n.cx < Math.max(a, b) - 1);
for (const e of drawn) {
  const S = shapeById.get(e.s), Tn = shapeById.get(e.t);
  if (S.row === Tn.row) {
    if (!rowHas(S.row, S.cx, Tn.cx)) { e.kind = 'side'; e.ss = S.cx < Tn.cx ? 'right' : 'left'; e.ts = S.cx < Tn.cx ? 'left' : 'right'; e.onSpine = S.shape === 'circle' && Tn.shape === 'circle'; }
    else { e.kind = 'over'; e.ss = 'top'; e.ts = 'top'; }
  } else if (Tn.row > S.row) { e.kind = 'down'; e.ss = 'bottom'; e.ts = 'top'; }
  else { e.kind = 'up'; e.ss = 'top'; e.ts = 'bottom'; }
  sidesOf.get(S.id)[e.ss].push({ e, end: 's', other: Tn });
  sidesOf.get(Tn.id)[e.ts].push({ e, end: 't', other: S });
}
function port(n, side, frac) {
  const R = OUT_R + OUT_RING;
  if (side === 'top' || side === 'bottom') {
    const nudge = side === 'bottom' ? 2 : -2;
    if (n.shape === 'circle') {
      const px = n.cx + (frac - 0.5) * 34 + nudge;
      const dy = Math.sqrt(R * R - (px - n.cx) ** 2);
      return [px, side === 'top' ? n.cy - dy : n.cy + dy];
    }
    const inset = n.shape === 'group' ? n.h / 2 + 6 : 16;
    return [n.x + inset + (n.w - 2 * inset) * frac + nudge, side === 'top' ? n.y : n.y + n.h];
  }
  if (n.shape === 'circle') return [side === 'left' ? n.cx - R : n.cx + R, n.cy];
  if (n.shape === 'group') return [side === 'left' ? n.x : n.x + n.w, n.cy];
  return [side === 'left' ? n.x : n.x + n.w, n.y + 14 + (n.h - 28) * frac];
}
for (const [id, sd] of sidesOf) {
  const n = shapeById.get(id);
  for (const side of ['top', 'bottom', 'left', 'right']) {
    const key = side === 'top' || side === 'bottom' ? 'cx' : 'cy';
    const list = sd[side].sort((a, b) => a.other[key] - b.other[key]);
    list.forEach((a, k) => { a.e[a.end + 'p'] = port(n, side, (k + 1) / (list.length + 1)); });
  }
}
// Horizontal runs live in lanes in the gap between two rows; long vertical runs
// take whatever free column clears the rows in between (the gaps between stages first).
const gapRange = (g) => [g < 0 ? bandsY + 12 : rowBottom(g) + 12, g >= bands.length - 1 ? bandsBottom - 8 : rowTop(g + 1) - 12];
const laneStore = {};
let sharedLanes = 0;
function lanesFor(g) {
  if (!laneStore[g]) {
    const [lo, hi] = gapRange(g);
    const n = Math.max(3, Math.floor((hi - lo) / LANE) + 1);
    const start = lo + (hi - lo - (n - 1) * LANE) / 2;
    laneStore[g] = Array.from({ length: n }, (_, i) => ({ y: start + i * LANE, segs: [] }));
  }
  return laneStore[g];
}
function allocH(g, xa, xb, wide) {
  const x1 = Math.min(xa, xb) - 8, x2 = Math.max(xa, xb) + 8;
  const L = lanesFor(g), mid = (L.length - 1) / 2;
  const free = (l) => l.segs.every(([a, b]) => x2 < a || x1 > b);
  const order = [...L.keys()].sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
  if (wide) for (const i of order) if (i >= 1 && i + 1 < L.length && free(L[i - 1]) && free(L[i]) && free(L[i + 1])) {
    [-1, 0, 1].forEach((k) => L[i + k].segs.push([x1, x2]));
    return L[i].y;
  }
  for (const i of order) if (free(L[i])) { L[i].segs.push([x1, x2]); return L[i].y; }
  sharedLanes++;
  L[order[0]].segs.push([x1, x2]);
  return L[order[0]].y;
}
const extent = (n) => (n.shape === 'circle' ? [n.cx - OUT_R - OUT_RING - 2, n.cx + OUT_R + OUT_RING + 2] : [n.x, n.x + n.w]);
const vruns = [];
function allocV(xa, xb, rowA, rowB, yTop, yBot, wide) {
  const gapX = wide ? 9 : 4, margin = wide ? 10 : 6;
  let best = null;
  for (let px = colX0 + 6; px <= colX1 - 6; px += 2) {
    const cost = Math.abs(px - xa) + Math.abs(px - xb) * 1.01;
    if (best && cost >= best.cost) continue;
    if (nodes.some((n) => n.row >= rowA && n.row <= rowB && px > extent(n)[0] - margin && px < extent(n)[1] + margin)) continue;
    if (!vruns.every((v) => Math.abs(v.x - px) >= Math.max(gapX, v.gapX) || v.y2 < yTop || v.y1 > yBot)) continue;
    best = { px, cost };
  }
  const px = best ? best.px : xb;
  vruns.push({ x: px, y1: yTop, y2: yBot, gapX });
  return px;
}
function route(e) {
  const S = shapeById.get(e.s), Tn = shapeById.get(e.t);
  const [sx, sy] = e.sp, [tx, ty] = e.tp;
  if (e.kind === 'side') return [[sx, sy], [(sx + tx) / 2, sy], [(sx + tx) / 2, ty], [tx, ty]];
  if (e.kind === 'over') { const y = allocH(S.row - 1, sx, tx, e.major); return [[sx, sy], [sx, y], [tx, y], [tx, ty]]; }
  const down = e.kind === 'down';
  const g1 = down ? S.row : S.row - 1, g2 = down ? Tn.row - 1 : Tn.row;
  if (g1 === g2) {
    if (Math.abs(sx - tx) < 1.5) return [[sx, sy], [sx, ty]];
    const y = allocH(g1, sx, tx, e.major);
    return [[sx, sy], [sx, y], [tx, y], [tx, ty]];
  }
  const rA = Math.min(S.row, Tn.row) + 1, rB = Math.max(S.row, Tn.row) - 1;
  const xg = allocV(sx, tx, rA, rB, gapRange(Math.min(g1, g2))[0], gapRange(Math.max(g1, g2))[1], e.major);
  const y1 = allocH(g1, sx, xg, e.major), y2 = allocH(g2, xg, tx, e.major);
  return [[sx, sy], [sx, y1], [xg, y1], [xg, y2], [tx, y2], [tx, ty]];
}
function roundPath(raw, r) {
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
const spanOf = (e) => Math.abs(shapeById.get(e.s).row - shapeById.get(e.t).row) * 2000 + Math.abs(e.sp[0] - e.tp[0]);
// the drawn-by-default lines get first choice of the space
for (const e of [...drawn].sort((a, b) => (b.major - a.major) || spanOf(a) - spanOf(b))) e.d = roundPath(route(e), e.major ? 9 : 5);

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
const INK = PAL.ink, WHITE = '#FFFFFF', PAPER = '#F1EFE8', MUTED = '#65625B', RULE = '#E2DFD6', EARTH = '#E6E2D7';
const mix = (a, b, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
// The actor colours as given, deepened so white type reads on a solid block and a
// line holds on white. The yellow stays yellow as a fill and deepens only as a line.
const ACTORS = ['architect', 'user', 'llm', 'external'];
const LINE = Object.fromEntries(ACTORS.map((a) => [a, mix(PAL[a], INK, a === 'external' ? 0.4 : 0.22)]));
const SOLID = Object.fromEntries(ACTORS.map((a) => [a, a === 'external' ? PAL[a] : mix(PAL[a], INK, 0.22)]));
const ONSOLID = Object.fromEntries(ACTORS.map((a) => [a, a === 'external' ? INK : WHITE]));
const PROPER = { railway: 'Railway', vercel: 'Vercel', firestore: 'Firestore', firebase: 'Firebase', anthropic: 'Anthropic', openrouter: 'OpenRouter', localstorage: 'localStorage' };
const tagText = (t) => { const low = t.toLowerCase().replace(/[a-z]+/g, (w) => PROPER[w] ?? w); return /^localStorage/.test(low) ? low : low.charAt(0).toUpperCase() + low.slice(1); };
const T = (cls, x, y, text, extra = '') => `<text class="${cls}" x="${r1(x)}" y="${r1(y)}"${extra}>${esc(text)}</text>`;

// ------------------------------------------------------------- svg: section
const svg = [];
const head = (id, size, fill) => `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="${size}" markerHeight="${size}" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0.5 0.8 L9.5 5 L0.5 9.2z" fill="${fill}"/></marker>`;
const defs = ACTORS.map((a) => head(`ah-${a}`, 8, LINE[a]) + head(`ahb-${a}`, 14, LINE[a])).join('') + head('ah-ink', 8, INK) + head('ah-paper', 11, WHITE)
  + `<pattern id="earth" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="9" height="9" fill="${EARTH}"/><line x1="0" y1="0" x2="0" y2="9" stroke="#CFCABB" stroke-width="1.4"/></pattern>`;

// title block
svg.push(T('t-word', LEFT, 46, 'POETIKS'));
svg.push(T('t-sub', LEFT, 72, v7.meta.subtitle));
svg.push(T('t-reg', W - LEFT, 34, v7.meta.title, ' text-anchor="end"'));
svg.push(T('t-reg', W - LEFT, 51, `SECTION DATA V7 · 2026-09-05 · ${v7.nodes.length} NODES · ${v7.edges.length} EDGES · ${bands.length} BANDS · ${stages.length} STAGES`, ' text-anchor="end"'));
svg.push(T('t-reg', W - LEFT, 68, `CHECKED AGAINST CODE ${ov.meta.written} · WHERE IT RUNS ADDED, CANDIDATE`, ' text-anchor="end"'));
svg.push(`<line x1="${LEFT}" y1="88" x2="${W - LEFT}" y2="88" stroke="${INK}" stroke-width="1"/>`);

// each stage is a white panel under a large name
for (const c of cols) {
  const [num, ...name] = c.title.split(' ');
  svg.push(`<rect x="${c.x}" y="${bandsY - 10}" width="${c.w}" height="${bandsBottom - bandsY + 10}" fill="${WHITE}"/>`);
  svg.push(`<rect x="${c.x}" y="${bandsY - 18}" width="${c.w}" height="8" fill="${c.color}"/>`);
  svg.push(`<circle cx="${c.x + 24}" cy="${headY + 36}" r="24" fill="${INK}"/>`);
  svg.push(T('t-stagenum', c.x + 24, headY + 43, num, ' text-anchor="middle"'));
  svg.push(T('t-stage', c.x + 62, headY + 53, name.join(' ')));
  svg.push(T('t-he', c.x + 62, headY + 84, c.title_he));
  svg.push(T('t-small', c.x + 62 + c.title_he.length * 10.5 + 16, headY + 83, c.subtitle));
}
// below the ground line: the external band, hatched as earth
svg.push(`<rect x="${LEFT}" y="${r1(earthTop)}" width="${W - 2 * LEFT}" height="${r1(bandsBottom - earthTop)}" fill="url(#earth)"/>`);
// band rules and labels
bands.forEach((b, i) => {
  if (i > 0 && i !== outRow + 1) {
    const y = (rowBottom(i - 1) + rowTop(i)) / 2;
    for (const c of cols) svg.push(`<line x1="${c.x}" y1="${r1(y)}" x2="${c.x + c.w}" y2="${r1(y)}" stroke="${RULE}" stroke-width="1"/>`);
  }
  const [num, ...rest] = b.title.split(' ');
  const ty = i === outRow ? groundY - 62 : rowTop(i) + 10;
  const bl = wrap(rest.join(' '), 13);
  svg.push(T('t-small', LEFT, ty, num));
  bl.forEach((ln, k) => svg.push(T('t-band', LEFT, ty + 19 + k * 15, ln)));
  svg.push(T('t-he-s', LEFT, ty + 19 + bl.length * 15 + 5, b.title_he));
});
svg.push(`<line x1="${LEFT}" y1="${bandsBottom}" x2="${W - LEFT}" y2="${bandsBottom}" stroke="${INK}" stroke-width="1"/>`);

// tracks drawn through the section (shown only when that reading is on)
for (const c of v7.cross_sections) {
  const pts = c.nodes.map((id) => nodeById.get(id)).filter(Boolean).map((n) => `${r1(n.cx)} ${r1(n.cy)}`);
  svg.push(`<path class="track track-${c.id}" d="M${pts.join(' L')}" fill="none" stroke="${PAL[c.color]}" stroke-width="9" stroke-linejoin="round" stroke-linecap="round" opacity="0.45"/>`);
}
// connectors
for (const e of drawn.filter((q) => !q.onSpine)) {
  const cls = ['edge', e.major ? 'major' : '', e.ghost ? 'ghost' : ''].filter(Boolean).join(' ');
  svg.push(`<path class="${cls}" data-s="${e.ids[0].join(' ')}" data-t="${e.ids[1].join(' ')}" d="${e.d}" fill="none" stroke="${LINE[e.by]}" stroke-width="${e.major ? 3.2 : 1.3}"${e.ghost ? ` stroke-dasharray="${e.major ? '7 6' : '3 3'}"` : ''} marker-end="url(#${e.major ? 'ahb' : 'ah'}-${e.by})"/>`);
}
// the ground line: the band the data calls the active-product axis
svg.push(`<line class="axis" x1="${colX0 - 14}" y1="${r1(groundY)}" x2="${W - LEFT}" y2="${r1(groundY)}" stroke="${INK}" stroke-width="9"/>`);
for (const e of drawn.filter((q) => q.onSpine)) {
  svg.push(`<path class="edge major spine" data-s="${e.ids[0].join(' ')}" data-t="${e.ids[1].join(' ')}" d="M${r1(e.sp[0] + 4)} ${r1(groundY)} L${r1(e.tp[0] + (e.tp[0] < e.sp[0] ? 3 : -3))} ${r1(groundY)}" fill="none" stroke="${WHITE}" stroke-width="2.4" marker-end="url(#ah-paper)"/>`);
}
for (const g of groups) {
  svg.push(`<rect class="group" x="${r1(g.x)}" y="${r1(g.y)}" width="${r1(g.w)}" height="${r1(g.h)}" rx="${r1(g.h / 2)}" fill="none" stroke="${INK}" stroke-width="1.6"/>`);
}
// nodes
for (const n of nodes) {
  const line = LINE[n.actor];
  const rtFill = n.rt ? runtimeById.get(n.rt.runs[0]).color : WHITE;
  const unfilled = n.fill === 'empty' || n.ghost;
  const solid = n.shape === 'run' && !unfilled;
  const cls = ['node', n.shape, solid ? 'solid' : '', n.ghost ? 'ghost' : '', touched.has(n.id) ? 'delta' : ''].filter(Boolean).join(' ');
  const g = [`<g class="${cls}" data-id="${n.id}" data-tracks="${n.tracks.join(' ')}" data-rt="${n.rt ? n.rt.runs.join(' ') : ''}" tabindex="0" role="button" aria-label="${esc(n.title)}">`];
  const m = /^O(\d) — (.+)$/.exec(n.title);
  if (n.shape === 'circle') {
    const c = `cx="${r1(n.cx)}" cy="${r1(n.cy)}"`;
    g.push(`<circle ${c} r="${OUT_R + OUT_RING}" fill="${WHITE}"/>`);
    g.push(`<circle class="outline" ${c} r="${OUT_R + OUT_RING - 1.6}" fill="none" stroke="${line}" stroke-width="3"/>`);
    g.push(`<circle ${c} r="${OUT_R}" fill="${INK}"/>`);
    g.push(T('t-outnum', n.cx, n.cy + 9, m ? m[1] : '', ' text-anchor="middle"'));
    g.push(T('t-title halo', n.cx, n.cy + OUT_R + OUT_RING + 30, m ? m[2] : n.title, ' text-anchor="middle"'));
    if (n.rt) g.push(T('t-tag halo', n.cx, n.cy + OUT_R + OUT_RING + 44, tagText(n.rt.tag), ' text-anchor="middle"'));
    (n.actedBy ?? []).forEach((a, k) => g.push(`<circle cx="${r1(n.cx + OUT_R + OUT_RING + 8 + k * 11)}" cy="${r1(n.y - 2)}" r="4" fill="${PAL[a.actor]}" stroke="${WHITE}" stroke-width="1.2"/>`));
  } else {
    const box = `x="${r1(n.x)}" y="${r1(n.y)}" width="${n.w}" height="${n.h}" rx="${solid ? 5 : 3}"`;
    g.push(`<rect ${box} fill="${WHITE}"/>`);
    if (solid) g.push(`<rect class="f-law" ${box} fill="${SOLID[n.actor]}"/>`);
    g.push(`<rect class="f-rt" ${box} fill="${rtFill}"/>`);
    g.push(`<rect class="outline" ${box} fill="none" stroke="${line}" stroke-width="2.2"${unfilled ? ' stroke-dasharray="6 5"' : ''}/>`);
    const lines = wrap(n.title, 15).slice(0, 3);
    const inv = solid ? ` style="fill:${ONSOLID[n.actor]}"` : '';
    const y0 = n.y + n.h / 2 + (n.rt ? -4 : 5) - (lines.length - 1) * 7.5;
    lines.forEach((ln, k) => g.push(T(solid ? 't-title on' : 't-title', n.cx, y0 + k * 15, ln, ` text-anchor="middle"${inv}`)));
    if (n.rt) g.push(T(solid ? 't-tag on' : 't-tag', n.cx, n.y + n.h - 10, tagText(n.rt.tag), ` text-anchor="middle"${inv}`));
    (n.actedBy ?? []).forEach((a, k) => g.push(`<circle cx="${r1(n.x + n.w - 11 - k * 11)}" cy="${r1(n.y + 11)}" r="4" fill="${PAL[a.actor]}" stroke="${WHITE}" stroke-width="1.2"/>`));
    if (additions.has(n.id) || n.ghost) {
      g.push(`<circle cx="${r1(n.x + n.w)}" cy="${r1(n.y + n.h)}" r="10" fill="${INK}"/>`);
      g.push(T('t-delta', n.x + n.w, n.y + n.h + 4.4, 'Δ', ' text-anchor="middle"'));
    }
  }
  g.push('</g>');
  svg.push(g.join(''));
}
if (sharedLanes) console.warn(`note: ${sharedLanes} connector runs share a lane`);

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
  for (const px of xs) g.push(`<circle cx="${r1(px)}" cy="${y}" r="4.5" fill="${PAL[c.color]}"/>`);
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
const legY = yB + HB + 40;
svg.push(`<line x1="${LEFT}" y1="${legY}" x2="${W - LEFT}" y2="${legY}" stroke="${INK}" stroke-width="1"/>`);
const blockW = (W - 2 * LEFT) / 4;
const block = (i, title, sub) => {
  const bx = LEFT + i * blockW;
  svg.push(T('t-band', bx, legY + 28, title), T('t-note', bx, legY + 46, sub));
  svg.push(`<line x1="${r1(bx)}" y1="${legY + 56}" x2="${r1(bx + blockW - 36)}" y2="${legY + 56}" stroke="${INK}" stroke-width="0.6"/>`);
  return bx;
};
const legRow = (k) => legY + 78 + k * 20;
let bx = block(0, 'ACTOR', 'Colour: who authored it, who delivers the arrow');
v7.actors.forEach((a, k) => {
  const key = actorKey(a.id), y = legRow(k);
  svg.push(`<rect x="${r1(bx)}" y="${y - 11}" width="28" height="14" rx="2" fill="${SOLID[key]}"/>`);
  const name = key === 'llm' ? 'LLM' : a.title.charAt(0) + a.title.slice(1).toLowerCase();
  svg.push(T('t-line', bx + 40, y, name), T('t-he-s', bx + 40 + name.length * 6.8 + 14, y, a.title_he));
});
bx = block(1, 'FRAME', 'Shape: what kind of thing it is');
[['Runs: a process', 'run'], ['Holds: an input, a choice, a rule', 'hold'], ['Output: O1 to O8, on the ground line', 'circle'], ['Declared, held empty', 'empty']].forEach(([t, k], i) => {
  const y = legRow(i);
  if (k === 'circle') svg.push(`<circle cx="${r1(bx + 14)}" cy="${y - 4}" r="7.5" fill="${INK}"/>`);
  else svg.push(`<rect x="${r1(bx)}" y="${y - 11}" width="28" height="14" rx="2" fill="${k === 'run' ? INK : WHITE}" stroke="${INK}" stroke-width="1.6"${k === 'empty' ? ' stroke-dasharray="4 3"' : ''}/>`);
  svg.push(T('t-line', bx + 40, y, t));
});
bx = block(2, 'LINE', 'What is drawn, and what waits');
svg.push(`<line x1="${r1(bx)}" y1="${legRow(0) - 4}" x2="${r1(bx + 28)}" y2="${legRow(0) - 4}" stroke="${INK}" stroke-width="3.2"/>`, T('t-line', bx + 40, legRow(0), 'Into or out of an output, or up from below ground'));
svg.push(`<line x1="${r1(bx)}" y1="${legRow(1) - 4}" x2="${r1(bx + 28)}" y2="${legRow(1) - 4}" stroke="${INK}" stroke-width="1.3"/>`, T('t-line', bx + 40, legRow(1), 'Every other connection: point at a node to see its own'));
svg.push(`<rect x="${r1(bx)}" y="${legRow(2) - 11}" width="28" height="14" rx="7" fill="none" stroke="${INK}" stroke-width="1.6"/>`, T('t-line', bx + 40, legRow(2), 'Three states of one composition, connected as one'));
svg.push(`<circle cx="${r1(bx + 14)}" cy="${legRow(3) - 4}" r="8" fill="${INK}"/>`, T('t-delta-s', bx + 14, legRow(3) - 0.4, 'Δ', ' text-anchor="middle"'), T('t-line', bx + 40, legRow(3), 'Changed since v7: proposed, not ruled'));
bx = block(3, 'RUNS ON', 'The line at the foot of each node');
ov.deployment.runtimes.forEach((r, k) => {
  const cx0 = bx + (k % 2) * (blockW / 2 - 14), y = legRow(Math.floor(k / 2));
  svg.push(`<rect x="${r1(cx0)}" y="${y - 11}" width="14" height="14" fill="${r.color}" stroke="${INK}" stroke-width="0.8"/>`);
  svg.push(T('t-line', cx0 + 24, y, r.short));
});
svg.push(T('t-reg', LEFT, legY + 178, `${v7.meta.source.toUpperCase()} · DATA: SECTION DATA V7 · OVERLAY ${ov.meta.written} · NOTHING HERE IS RULED`));
svg.push(T('t-reg', W - LEFT, legY + 178, v7.meta.title, ' text-anchor="end"'));
const H = legY + 196;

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
  ['section', 'Section'], ['all', 'All connections'],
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
  .t-word { font-size:32px; font-weight:700; letter-spacing:5px; }
  .t-sub { font-size:12px; font-weight:500; letter-spacing:2.4px; }
  .t-reg { font-size:9px; letter-spacing:1.2px; fill:var(--muted); }
  .t-stagenum { font-size:19px; font-weight:700; fill:#fff; }
  .t-stage { font-size:46px; font-weight:700; letter-spacing:1px; }
  .t-he { font-size:20px; font-weight:500; }
  .t-he-s { font-size:11.5px; fill:var(--muted); }
  .t-small { font-size:9px; letter-spacing:1.1px; fill:var(--muted); text-transform:uppercase; }
  .t-band { font-size:13px; font-weight:700; letter-spacing:1px; }
  .t-title { font-size:12.6px; font-weight:650; letter-spacing:.25px; }
  .t-tag { font-size:10px; fill:var(--muted); }
  .t-tag.on { opacity:.82; }
  .t-outnum { font-size:26px; font-weight:700; fill:#fff; }
  .t-delta { font-size:13px; font-weight:700; fill:#fff; }
  .t-delta-s { font-size:10px; font-weight:700; fill:#fff; }
  .t-read { font-size:9.8px; font-weight:600; letter-spacing:1px; }
  .t-seam { font-size:9px; letter-spacing:.9px; fill:var(--ink); }
  .t-host { font-size:15px; font-weight:600; }
  .t-line { font-size:11px; }
  .t-note { font-size:10.5px; fill:var(--muted); }
  .node, .host, .reading { cursor:pointer; outline-offset:3px; }
  .node:focus:not(:focus-visible), .host:focus:not(:focus-visible), .reading:focus:not(:focus-visible) { outline:none; }
  .edge { opacity:0; pointer-events:none; transition:opacity .18s cubic-bezier(.2,.8,.2,1); }
  .edge.major { opacity:1; }
  .halo { paint-order:stroke; stroke:#fff; stroke-width:5px; stroke-linejoin:round; }
  .group { transition:opacity .18s; }
  .node, .host, .seam, .reading { transition:opacity .18s cubic-bezier(.2,.8,.2,1); }
  .track, .f-rt { display:none; }
  .reading:hover line { stroke-width:2; }
  svg[data-mode="all"] .edge { opacity:.9; }
  svg[data-mode^="t-"] .edge { opacity:0; }
  svg[data-mode^="t-"] .edge.major { opacity:.1; }
  svg[data-mode="runs"] .f-rt { display:inline; }
  svg[data-mode="runs"] .f-law { display:none; }
  svg[data-mode="runs"] .edge.major { opacity:.22; }
  svg[data-mode="runs"] .node.solid text { fill:var(--ink) !important; }
  svg[data-mode="delta"] .node:not(.delta) { opacity:.18; }
  svg[data-mode="delta"] .edge.major { opacity:.08; }
  svg[data-mode="delta"] .edge.ghost { opacity:1; }
  svg[data-mode="delta"] .group, svg[data-mode^="t-"] .group { opacity:.2; }
  ${trackCss}
  svg.focus .edge { opacity:0; }
  svg.focus .edge.major { opacity:.1; }
  svg.focus .edge.hl { opacity:1; }
  svg.focus .edge.hl:not(.major) { stroke-width:2; }
  svg[data-mode^="t-"] .axis, svg[data-mode="delta"] .axis { opacity:.2; }
  svg.focus .node:not(.hl) { opacity:.25; }
  svg.hostfocus .node:not(.hl) { opacity:.18; }
  svg.hostfocus .edge.major { opacity:.08; }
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
  <p>Columns are the four stages; rows are the six bands. The sheet is drawn as a section. The eight outputs sit on one ground line. What runs stands above it as solid blocks, what is held is outlined, and the external band lies below ground. Colour is the actor: who authored a node, who delivers an arrow. Only the hand-offs into and out of the outputs, and what rises from below ground, are drawn at first; point at a node to see all of its own connections, select it for what it holds, receives and delivers, or switch to All connections. The small line at the foot of each node says where that part physically runs; the two rows under the readings show those places and how they connect. The row of readings at the top, or the six lines under the section, switch to one track at a time, to where it runs, or to what changed since v7.</p>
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
  sheet.querySelectorAll('.edge').forEach(e => { const all = (e.dataset.s + ' ' + e.dataset.t).split(' '); if (all.includes(id)) { e.classList.add('hl'); all.forEach(k => keep.add(k)); } });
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
