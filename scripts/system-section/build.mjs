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
const NW = 140, NH = 68, GAP = 16, PAD = 18;
const LEFT = 20, GUT = 150, TITLE_H = 78, HEAD_H = 58, ROW_H = 110;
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
const bandsBottom = bandsY + bands.length * ROW_H;

bands.forEach((bd, bi) => {
  for (const col of cols) {
    const list = cellNodes(col.id, bd.id);
    list.forEach((n, i) => {
      n.cx = col.cx + (i - (list.length - 1) / 2) * (NW + GAP);
      n.x = n.cx - NW / 2;
      n.y = bandsY + bi * ROW_H + (ROW_H - NH) / 2;
      n.cy = n.y + NH / 2;
      n.row = bi;
    });
  }
});

// ------------------------------------------------------------- edges
const sidesOf = new Map(nodes.map((n) => [n.id, { top: [], bottom: [], left: [], right: [] }]));
for (const e of flowEdges) {
  const s = nodeById.get(e.s), t = nodeById.get(e.t);
  if (s.row === t.row) {
    const between = nodes.some((n) => n.row === s.row && n !== s && n !== t && n.cx > Math.min(s.cx, t.cx) && n.cx < Math.max(s.cx, t.cx));
    if (!between) { e.kind = 'side'; e.ss = s.cx < t.cx ? 'right' : 'left'; e.ts = s.cx < t.cx ? 'left' : 'right'; }
    else if (s.cx < t.cx) { e.kind = 'arc'; e.ss = 'top'; e.ts = 'top'; }
    else { e.kind = 'arc'; e.ss = 'bottom'; e.ts = 'bottom'; }
  } else if (t.row > s.row) { e.kind = 'vert'; e.ss = 'bottom'; e.ts = 'top'; }
  else { e.kind = 'vert'; e.ss = 'top'; e.ts = 'bottom'; }
  sidesOf.get(s.id)[e.ss].push({ e, end: 's', other: t });
  sidesOf.get(t.id)[e.ts].push({ e, end: 't', other: s });
}
for (const n of nodes) {
  const sd = sidesOf.get(n.id);
  for (const side of ['top', 'bottom']) {
    const list = sd[side].sort((a, b) => a.other.cx - b.other.cx);
    list.forEach((a, k) => {
      const px = n.x + 14 + ((NW - 28) * (k + 1)) / (list.length + 1);
      a.e[a.end + 'p'] = [px, side === 'top' ? n.y : n.y + NH];
    });
  }
  for (const side of ['left', 'right']) {
    const list = sd[side].sort((a, b) => a.other.cy - b.other.cy);
    list.forEach((a, k) => {
      const py = n.y + 10 + ((NH - 20) * (k + 1)) / (list.length + 1);
      a.e[a.end + 'p'] = [side === 'left' ? n.x : n.x + NW, py];
    });
  }
}
const r1 = (v) => Math.round(v * 10) / 10;
function edgePath(e) {
  const [sx, sy] = e.sp, [tx, ty] = e.tp;
  if (e.kind === 'side') {
    const d = (tx - sx) / 2;
    return `M${r1(sx)} ${r1(sy)} C${r1(sx + d)} ${r1(sy)} ${r1(tx - d)} ${r1(ty)} ${r1(tx)} ${r1(ty)}`;
  }
  if (e.kind === 'arc') {
    const b = e.ss === 'top' ? -34 : 34;
    return `M${r1(sx)} ${r1(sy)} C${r1(sx)} ${r1(sy + b)} ${r1(tx)} ${r1(ty + b)} ${r1(tx)} ${r1(ty)}`;
  }
  const dir = ty > sy ? 1 : -1;
  const k = Math.max(18, Math.min(130, Math.abs(ty - sy) * 0.5));
  return `M${r1(sx)} ${r1(sy)} C${r1(sx)} ${r1(sy + dir * k)} ${r1(tx)} ${r1(ty - dir * k)} ${r1(tx)} ${r1(ty)}`;
}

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
const SANS = `Geist, Inter, 'Helvetica Neue', Helvetica, Arial, 'Noto Sans Hebrew', 'Arial Hebrew', sans-serif`;
const MONO = `'Geist Mono', ui-monospace, 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace`;
const INK = PAL.ink, PAPER = PAL.paper, MUTED = '#6B6A66', RULE = '#D9D6CC';

// ------------------------------------------------------------- svg: section
const svg = [];
const defs = ['architect', 'user', 'llm', 'external']
  .map((a) => `<marker id="ah-${a}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0.8 L7.2 4 L0 7.2z" fill="${PAL[a]}"/></marker>`)
  .join('') + `<marker id="ah-ink" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0.8 L7.2 4 L0 7.2z" fill="${INK}"/></marker>`;

// title block
svg.push(`<text x="${LEFT}" y="38" font-family="${SANS}" font-size="26" font-weight="700" fill="${INK}" letter-spacing="0.5">${esc(v7.meta.title)}</text>`);
svg.push(`<text x="${LEFT}" y="60" font-family="${MONO}" font-size="11" fill="${MUTED}" letter-spacing="1.2">${esc(v7.meta.subtitle)}</text>`);
svg.push(`<text x="${W - LEFT}" y="34" text-anchor="end" font-family="${MONO}" font-size="10" fill="${MUTED}" letter-spacing="0.6">SECTION DATA V7 · 2026-09-05 · ${v7.nodes.length} NODES · ${v7.edges.length} CONNECTIONS</text>`);
svg.push(`<text x="${W - LEFT}" y="50" text-anchor="end" font-family="${MONO}" font-size="10" fill="${MUTED}" letter-spacing="0.6">CHECKED AGAINST CODE ${esc(ov.meta.written)} · WHERE-IT-RUNS ASPECT ADDED (CANDIDATE)</text>`);

// stage headers + column rules
for (const c of cols) {
  svg.push(`<rect x="${c.x + 4}" y="${headY}" width="${c.w - 8}" height="6" fill="${c.color}"/>`);
  svg.push(`<text x="${c.x + PAD}" y="${headY + 28}" font-family="${SANS}" font-size="15" font-weight="700" fill="${INK}" letter-spacing="0.8">${esc(c.title)}</text>`);
  svg.push(`<text x="${c.x + c.w - PAD}" y="${headY + 28}" text-anchor="end" font-family="${SANS}" font-size="14" font-weight="600" fill="${INK}">${esc(c.title_he)}</text>`);
  svg.push(`<text x="${c.x + PAD}" y="${headY + 44}" font-family="${MONO}" font-size="9" fill="${MUTED}" letter-spacing="0.5">${esc(c.subtitle.toUpperCase())}</text>`);
  if (c !== cols[0]) svg.push(`<line x1="${c.x}" y1="${headY}" x2="${c.x}" y2="${bandsBottom}" stroke="${RULE}" stroke-width="1"/>`);
}
// band rows
bands.forEach((b, i) => {
  const y = bandsY + i * ROW_H;
  if (i % 2 === 0) svg.push(`<rect x="${LEFT}" y="${y}" width="${W - 2 * LEFT}" height="${ROW_H}" fill="#F4F2EA" opacity="0.7"/>`);
  svg.push(`<line x1="${LEFT}" y1="${y}" x2="${W - LEFT}" y2="${y}" stroke="${RULE}" stroke-width="1"/>`);
  const [num, ...rest] = b.title.split(' ');
  svg.push(`<text x="${LEFT + 8}" y="${y + 26}" font-family="${MONO}" font-size="9" fill="${MUTED}" letter-spacing="1">${esc(num)}</text>`);
  wrap(rest.join(' '), 15).forEach((ln, k) =>
    svg.push(`<text x="${LEFT + 8}" y="${y + 42 + k * 13}" font-family="${SANS}" font-size="10.5" font-weight="700" fill="${INK}" letter-spacing="0.6">${esc(ln)}</text>`));
  svg.push(`<text x="${LEFT + 8}" y="${y + ROW_H - 14}" font-family="${SANS}" font-size="11" fill="${MUTED}">${esc(b.title_he)}</text>`);
});
svg.push(`<line x1="${LEFT}" y1="${bandsBottom}" x2="${W - LEFT}" y2="${bandsBottom}" stroke="${INK}" stroke-width="1"/>`);

// tracks (hidden unless a track aspect is on)
for (const c of v7.cross_sections) {
  const pts = c.nodes.map((id) => nodeById.get(id)).filter(Boolean).map((n) => `${r1(n.cx)} ${r1(n.cy)}`);
  svg.push(`<path class="track track-${c.id}" d="M${pts.join(' L')}" fill="none" stroke="${PAL[c.color]}" stroke-width="9" stroke-linejoin="round" stroke-linecap="round" opacity="0.55"/>`);
}
// edges (under nodes)
for (const e of flowEdges) {
  svg.push(`<path class="edge${e.ghost ? ' ghost' : ''}" data-s="${e.s}" data-t="${e.t}" d="${edgePath(e)}" fill="none" stroke="${PAL[e.by]}" stroke-width="1.3"${e.ghost ? ' stroke-dasharray="4 3"' : ''} marker-end="url(#ah-${e.by})"/>`);
}
// nodes
for (const n of nodes) {
  const col = cols.find((c) => c.id === n.stage);
  const isOut = n.solid === 'sphere';
  const rx = isOut ? 24 : 4;
  const lawFill = n.fill === 'stage' ? col.color : n.fill === 'white' ? '#FFFFFF' : PAPER;
  const rtFill = n.rt ? runtimeById.get(n.rt.runs[0]).color : PAPER;
  const dashed = n.fill === 'empty' || n.ghost;
  const actorColor = PAL[n.actor];
  const cls = ['node', n.ghost ? 'ghost' : '', touched.has(n.id) ? 'delta' : ''].filter(Boolean).join(' ');
  const g = [`<g class="${cls}" data-id="${n.id}" data-tracks="${n.tracks.join(' ')}" data-rt="${n.rt ? n.rt.runs.join(' ') : ''}" tabindex="0" role="button" aria-label="${esc(n.title)}">`];
  g.push(`<rect x="${r1(n.x)}" y="${r1(n.y)}" width="${NW}" height="${NH}" rx="${rx}" fill="${PAPER}"/>`);
  g.push(`<rect class="f-law" x="${r1(n.x)}" y="${r1(n.y)}" width="${NW}" height="${NH}" rx="${rx}" fill="${lawFill}"/>`);
  g.push(`<rect class="f-rt" x="${r1(n.x)}" y="${r1(n.y)}" width="${NW}" height="${NH}" rx="${rx}" fill="${rtFill}"/>`);
  if (isOut) {
    g.push(`<rect class="outline" x="${r1(n.x)}" y="${r1(n.y)}" width="${NW}" height="${NH}" rx="${rx}" fill="none" stroke="${actorColor}" stroke-width="2.4"/>`);
  } else {
    g.push(`<rect x="${r1(n.x)}" y="${r1(n.y)}" width="5" height="${NH}" fill="${actorColor}"/>`);
    g.push(`<rect class="outline" x="${r1(n.x)}" y="${r1(n.y)}" width="${NW}" height="${NH}" rx="${rx}" fill="none" stroke="${INK}" stroke-width="1"${dashed ? ' stroke-dasharray="4 3"' : ''}/>`);
    if (n.solid === 'cylinder') g.push(`<line x1="${r1(n.x + 5)}" y1="${r1(n.y + 4)}" x2="${r1(n.x + NW)}" y2="${r1(n.y + 4)}" stroke="${INK}" stroke-width="1"/>`);
  }
  const m = /^O(\d) — (.+)$/.exec(n.title);
  const tx = isOut ? n.cx : n.x + 5 + (NW - 5) / 2;
  if (m) {
    g.push(`<text x="${r1(tx)}" y="${r1(n.y + 25)}" text-anchor="middle" font-family="${SANS}" font-size="16" font-weight="700" fill="${INK}">O${m[1]}</text>`);
    g.push(`<text x="${r1(tx)}" y="${r1(n.y + 40)}" text-anchor="middle" font-family="${SANS}" font-size="9.5" font-weight="700" fill="${INK}" letter-spacing="0.5">${esc(m[2])}</text>`);
  } else {
    const lines = wrap(n.title, 16).slice(0, 3);
    const y0 = n.y + 9 + (36 - lines.length * 12) / 2 + 9;
    lines.forEach((ln, k) =>
      g.push(`<text x="${r1(tx)}" y="${r1(y0 + k * 12)}" text-anchor="middle" font-family="${SANS}" font-size="10" font-weight="700" fill="${INK}" letter-spacing="0.4">${esc(ln)}</text>`));
  }
  if (n.rt) g.push(`<text class="tag" x="${r1(tx)}" y="${r1(n.y + NH - 8)}" text-anchor="middle" font-family="${MONO}" font-size="7.2" fill="${MUTED}" letter-spacing="0.3">${esc(n.rt.tag)}</text>`);
  (n.actedBy ?? []).forEach((a, k) =>
    g.push(`<circle cx="${r1(n.x + NW - 9 - k * 9)}" cy="${r1(n.y + (isOut ? 12 : 13))}" r="3.2" fill="${PAL[a.actor]}" stroke="${INK}" stroke-width="0.6"/>`));
  if (additions.has(n.id) || n.ghost) {
    g.push(`<circle cx="${r1(n.x + NW - 1)}" cy="${r1(n.y + NH - 1)}" r="8" fill="${INK}"/>`);
    g.push(`<text x="${r1(n.x + NW - 1)}" y="${r1(n.y + NH + 2.6)}" text-anchor="middle" font-family="${SANS}" font-size="10" font-weight="700" fill="${PAPER}">Δ</text>`);
  }
  g.push('</g>');
  svg.push(g.join(''));
}

// ------------------------------------------------------------- svg: where it runs
const stripY = bandsBottom + 44;
const HA = 96, HB = 96, LANE = 68;
const yA = stripY, yB = stripY + HA + LANE;
const sx = (v) => colX0 + (v / 1796) * IW;
const hostLayout = {
  h_railway: [0, 300, yA], h_vercel: [384, 1100, yA], h_actions: [1184, 1384, yA], h_hosting: [1406, 1592, yA], h_hub: [1614, 1796, yA],
  h_geo: [0, 360, yB], h_local: [384, 664, yB], h_llm: [688, 1016, yB], h_firebase: [1040, 1796, yB],
};
svg.push(`<text x="${LEFT + 8}" y="${yA + 14}" font-family="${MONO}" font-size="9" fill="${MUTED}" letter-spacing="1">07</text>`);
svg.push(`<text x="${LEFT + 8}" y="${yA + 30}" font-family="${SANS}" font-size="10.5" font-weight="700" fill="${INK}" letter-spacing="0.6">WHERE IT RUNS</text>`);
['Added aspect, not in v7.', 'Each node above', 'carries its tag.'].forEach((ln, k) =>
  svg.push(`<text x="${LEFT + 8}" y="${yA + 50 + k * 12}" font-family="${SANS}" font-size="9.5" fill="${MUTED}">${ln}</text>`));
svg.push(`<text x="${LEFT + 8}" y="${yB + 14}" font-family="${MONO}" font-size="9" fill="${MUTED}" letter-spacing="1">08</text>`);
svg.push(`<text x="${LEFT + 8}" y="${yB + 30}" font-family="${SANS}" font-size="10.5" font-weight="700" fill="${INK}" letter-spacing="0.6">WHAT IT RELIES ON</text>`);

const hostBox = {};
for (const h of ov.deployment.hosts) {
  const [a, b, y] = hostLayout[h.id];
  hostBox[h.id] = { x: sx(a), w: sx(b) - sx(a), y, h: y === yA ? HA : HB, a, b };
}
// seams first (under boxes)
const seamGeom = {
  'h_railway>h_geo': { v: 150 }, 'h_vercel>h_geo': { from: 404, to: 330, lane: 0.62 }, 'h_vercel>h_local': { v: 524 },
  'h_vercel>h_llm': { v: 852 }, 'h_vercel>h_firebase': { v: 1070, ly: 0.76 }, 'h_actions>h_llm': { from: 1206, to: 990, lane: 0.38, hop: 1070 },
  'h_actions>h_firebase': { v: 1300, ly: 0.76 }, 'h_hosting>h_firebase': { v: 1500 },
};
const label = (cx, cy, text, anchor = 'middle') => {
  const w = text.length * 5.1 + 10;
  const x0 = anchor === 'start' ? cx - 4 : cx - w / 2;
  return `<rect x="${r1(x0)}" y="${r1(cy - 8)}" width="${r1(w)}" height="13" fill="${PAPER}"/><text x="${r1(anchor === 'start' ? cx + 1 : cx)}" y="${r1(cy + 1.6)}" text-anchor="${anchor}" font-family="${MONO}" font-size="7.6" fill="${MUTED}" letter-spacing="0.7">${esc(text)}</text>`;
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
    const y = yA + ({ 'h_vercel>h_railway': 34, 'h_railway>h_vercel': 70 }[key] ?? 52);
    seamOut.push(`<path class="seam" data-a="${s.from}" data-b="${s.to}" d="M${r1(x1)} ${y} L${r1(x2)} ${y}" fill="none" stroke="${INK}" stroke-width="1.1" stroke-dasharray="2 3" marker-end="url(#ah-ink)"/>`);
    seamOut.push(label((x1 + x2) / 2, y - 12, s.label));
    continue;
  }
  const gm = seamGeom[key];
  const y1 = yA + HA, y2 = yB - 1;
  if (gm.v !== undefined) {
    const X = sx(gm.v);
    seamOut.push(`<path ${attrs} d="M${r1(X)} ${y1 + (two ? 1 : 0)} L${r1(X)} ${y2}"/>`);
    seamOut.push(label(X + 9, y1 + LANE * (gm.ly ?? 0.5), s.label, 'start'));
  } else {
    const X1 = sx(gm.from), X2 = sx(gm.to), yl = y1 + LANE * gm.lane, r = 8, d = X2 < X1 ? -1 : 1;
    let p = `M${r1(X1)} ${y1} L${r1(X1)} ${r1(yl - r)} Q${r1(X1)} ${r1(yl)} ${r1(X1 + d * r)} ${r1(yl)}`;
    if (gm.hop !== undefined) {
      const xh = sx(gm.hop);
      p += ` L${r1(xh - d * 6)} ${r1(yl)} A6 6 0 0 ${d < 0 ? 0 : 1} ${r1(xh + d * 6)} ${r1(yl)}`;
    }
    p += ` L${r1(X2 - d * r)} ${r1(yl)} Q${r1(X2)} ${r1(yl)} ${r1(X2)} ${r1(yl + r)} L${r1(X2)} ${y2}`;
    seamOut.push(`<path ${attrs} d="${p}"/>`);
    seamOut.push(label(X2 + 9, (yl + y2) / 2 + 4, s.label, 'start'));
  }
}
svg.push(seamOut.join(''));
for (const h of ov.deployment.hosts) {
  const b = hostBox[h.id];
  const fill = h.runtimes.length ? runtimeById.get(h.runtimes[0]).color : PAPER;
  const dashed = h.id === 'h_hub';
  const g = [`<g class="host" data-id="${h.id}" data-rt="${h.runtimes.join(' ')}" tabindex="0" role="button" aria-label="${esc(h.title + ' ' + h.name)}">`];
  g.push(`<rect x="${r1(b.x)}" y="${b.y}" width="${r1(b.w)}" height="${b.h}" rx="4" fill="${PAPER}"/>`);
  g.push(`<rect x="${r1(b.x)}" y="${b.y}" width="${r1(b.w)}" height="${b.h}" rx="4" fill="${fill}" stroke="${INK}" stroke-width="1"${dashed ? ' stroke-dasharray="4 3"' : ''}/>`);
  g.push(`<text x="${r1(b.x + 12)}" y="${b.y + 17}" font-family="${MONO}" font-size="8" fill="${MUTED}" letter-spacing="1">${esc(h.title.toUpperCase())}</text>`);
  g.push(`<text x="${r1(b.x + 12)}" y="${b.y + 34}" font-family="${SANS}" font-size="13" font-weight="700" fill="${INK}">${esc(h.name)}</text>`);
  h.lines.forEach((ln, k) =>
    g.push(`<text x="${r1(b.x + 12)}" y="${b.y + 50 + k * 11.5}" font-family="${SANS}" font-size="9.2" fill="${INK}">${esc(ln)}</text>`));
  g.push('</g>');
  svg.push(g.join(''));
}

// ------------------------------------------------------------- svg: legend
const legY = yB + HB + 40;
svg.push(`<line x1="${LEFT}" y1="${legY - 18}" x2="${W - LEFT}" y2="${legY - 18}" stroke="${RULE}" stroke-width="1"/>`);
let lx = LEFT + 8;
const leg = [];
const legText = (t, bold) => { leg.push(`<text x="${lx}" y="${legY + 4}" font-family="${SANS}" font-size="10" ${bold ? 'font-weight="700"' : ''} fill="${INK}">${esc(t)}</text>`); lx += t.length * 5.6 + 14; };
legText('AUTHOR / DELIVERER', true);
for (const a of v7.actors) {
  const k = actorKey(a.id);
  leg.push(`<rect x="${lx}" y="${legY - 6}" width="12" height="12" fill="${PAL[k]}"/>`); lx += 17;
  legText(k === 'llm' ? 'LLM' : a.title.charAt(0) + a.title.slice(1).toLowerCase());
}
lx += 10; legText('NODE', true);
leg.push(`<rect x="${lx}" y="${legY - 7}" width="22" height="14" rx="2" fill="${cols[1].color}" stroke="${INK}"/>`); lx += 28; legText('process or input');
leg.push(`<rect x="${lx}" y="${legY - 7}" width="22" height="14" rx="7" fill="#fff" stroke="${PAL.architect}" stroke-width="2"/>`); lx += 28; legText('output O1–O8');
leg.push(`<rect x="${lx}" y="${legY - 7}" width="22" height="14" rx="2" fill="${PAPER}" stroke="${INK}" stroke-dasharray="3 2"/>`); lx += 28; legText('declared, held empty');
leg.push(`<circle cx="${lx + 4}" cy="${legY}" r="3.2" fill="${PAL.user}" stroke="${INK}" stroke-width="0.6"/>`); lx += 14; legText('an actor acts here');
leg.push(`<circle cx="${lx + 7}" cy="${legY}" r="7" fill="${INK}"/><text x="${lx + 7}" y="${legY + 3.4}" text-anchor="middle" font-family="${SANS}" font-size="9" font-weight="700" fill="${PAPER}">Δ</text>`); lx += 20; legText('changed since v7, proposed');
svg.push(leg.join(''));
const H = legY + 30;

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
  `svg[data-mode="t-${c.id}"] .track-${c.id}{display:inline}svg[data-mode="t-${c.id}"] .node:not([data-tracks~="${c.id}"]){opacity:.2}`).join('\n');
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
<style>
  :root { --ink:${INK}; --paper:${PAPER}; --muted:${MUTED}; --rule:${RULE}; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--paper); color:var(--ink); font-family:${SANS}; font-size:15px; line-height:1.5; }
  header.bar { position:sticky; top:0; z-index:5; background:var(--paper); border-bottom:1px solid var(--rule); padding:10px 20px; display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
  header.bar span.lab { font-family:${MONO}; font-size:11px; letter-spacing:.08em; color:var(--muted); margin-right:6px; }
  header.bar button { font:inherit; font-size:13px; padding:5px 10px; border:1px solid var(--ink); background:transparent; color:var(--ink); border-radius:4px; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
  header.bar button i { width:9px; height:9px; display:inline-block; }
  header.bar button[aria-pressed="true"] { background:var(--ink); color:var(--paper); }
  header.bar button:focus-visible, .node:focus-visible, .host:focus-visible { outline:2px solid ${PAL.architect}; outline-offset:2px; }
  .stage { display:grid; grid-template-columns:minmax(0,1fr); gap:0; align-items:start; }
  body.has-panel .stage { grid-template-columns:minmax(0,1fr) 340px; }
  .canvas { overflow:auto; padding:8px 0 0; }
  .canvas svg { display:block; width:100%; height:auto; }
  body.zoom .canvas svg { width:${W}px; }
  aside { display:none; position:sticky; top:52px; max-height:calc(100vh - 52px); overflow:auto; border-left:1px solid var(--rule); padding:18px 20px 40px; }
  body.has-panel aside { display:block; }
  aside button.close { float:right; font:inherit; font-size:12px; border:1px solid var(--ink); background:transparent; color:var(--ink); border-radius:4px; padding:2px 8px; cursor:pointer; }
  header.bar .hint { font-size:12.5px; color:var(--muted); flex-basis:100%; }
  aside h2 { font-size:17px; margin:0 0 2px; letter-spacing:.02em; }
  aside .where { font-family:${MONO}; font-size:11px; color:var(--muted); letter-spacing:.05em; margin:0 0 12px; text-transform:uppercase; }
  aside h4 { font-family:${MONO}; font-size:11px; letter-spacing:.08em; color:var(--muted); margin:16px 0 6px; font-weight:400; text-transform:uppercase; }
  aside ul { margin:0; padding:0; list-style:none; }
  aside li { font-size:13.5px; padding:4px 0; border-top:1px solid var(--rule); }
  aside li .k { font-family:${MONO}; font-size:10px; color:var(--muted); margin-left:6px; text-transform:uppercase; }
  aside li .by { display:inline-block; width:8px; height:8px; margin-right:6px; }
  aside li.prop { border-left:3px solid var(--ink); padding-left:8px; }
  aside .src { font-family:${MONO}; font-size:11px; color:var(--muted); word-break:break-word; }
  aside p { font-size:13.5px; margin:6px 0; }
  main.notes { max-width:1100px; padding:28px 20px 80px; }
  main.notes h2 { font-size:20px; margin:28px 0 8px; }
  main.notes article { border-top:1px solid var(--rule); padding:14px 0; max-width:820px; }
  main.notes h3 { font-size:16px; margin:0 0 2px; }
  main.notes .pid { font-family:${MONO}; font-size:12px; background:var(--ink); color:var(--paper); padding:1px 6px; border-radius:3px; margin-right:6px; }
  main.notes .meta, main.notes .src { font-family:${MONO}; font-size:11.5px; color:var(--muted); }
  main.notes p { margin:6px 0; }
  main.notes ul { max-width:820px; padding-left:20px; }
  main.notes li { margin:5px 0; }
  .node, .host { cursor:pointer; }
  .edge { opacity:.36; transition:opacity .12s; }
  .track { display:none; }
  .f-rt { display:none; }
  .node.ghost { opacity:.9; }
  svg[data-mode="all"] .edge { opacity:.9; }
  svg[data-mode^="t-"] .edge { opacity:.07; }
  svg[data-mode="runs"] .f-rt { display:inline; }
  svg[data-mode="runs"] .f-law { display:none; }
  svg[data-mode="runs"] .edge { opacity:.08; }
  svg[data-mode="delta"] .node:not(.delta) { opacity:.2; }
  svg[data-mode="delta"] .edge { opacity:.05; }
  svg[data-mode="delta"] .edge.ghost { opacity:1; }
  ${trackCss}
  svg.focus .edge { opacity:.05; }
  svg.focus .edge.hl { opacity:1; stroke-width:2.2; }
  svg.focus .node:not(.hl) { opacity:.28; }
  svg.hostfocus .node:not(.hl) { opacity:.2; }
  svg.hostfocus .host:not(.hl) { opacity:.35; }
  svg.hostfocus .seam:not(.hl) { opacity:.15; }
  .node.sel .outline { stroke-width:2.6; }
  @media (max-width: 980px) { body.has-panel .stage { grid-template-columns:1fr; } aside { position:static; max-height:none; border-left:0; border-top:1px solid var(--rule); } .canvas svg { min-width:1100px; } }
  @media (prefers-reduced-motion: reduce) { .edge { transition:none; } }
</style>
</head>
<body>
<header class="bar"><span class="lab">ASPECT</span>${buttons}<button type="button" id="zoom" style="margin-left:auto">Full size</button><span class="hint">Point at a box to see only its own connections; select it for what it holds, what it receives and delivers, and where it runs.</span></header>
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
  <p>Columns are the four stages; rows are the six bands. The left stripe of a box is who authored it, and an arrow takes the colour of whoever delivers. The small line at the foot of each box says where that part physically runs; the two rows under the section show those places and how they connect. The buttons at the top switch aspect: one of the six tracks, all connections at once, where it runs, or what changed since v7.</p>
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
  s += '<h4>What it holds</h4><ul>' + n.items.map(i => '<li>' + h(i[0]) + '<span class="k">' + h(i[1]) + '</span></li>').join('') +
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
document.getElementById('zoom').addEventListener('click', ev => { const on = document.body.classList.toggle('zoom'); ev.currentTarget.textContent = on ? 'Fit to width' : 'Full size'; });
const m = new URLSearchParams(location.search).get('mode');
if (m) { const b = document.querySelector('header.bar button[data-mode="' + m + '"]'); if (b) b.click(); }
intro();
</script>
</body>
</html>
`;
fs.writeFileSync(outPath, html);
console.log(`wrote ${outPath}: ${nodes.length} nodes (${ghosts.length} proposed), ${flowEdges.length} drawn connections, ${W}x${H}`);
