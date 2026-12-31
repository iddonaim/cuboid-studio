/**
 * The analysis report: seven A3 sheets, drawn first and written second.
 *
 *   1  what was run, and the five claims against the recomputed numbers
 *   2  where the operator's variation comes from
 *   3  where the cutter type's variation comes from
 *   4  operator against the lexicon entry of the first move named
 *   5  rotation
 *   6  confidence against repetition
 *   7  the definitions, in words, and the meme key
 *
 * Colour: ink and three greys carry the data. The vermilion accent means one
 * thing on every sheet — the figure the chat-made report gave.
 */

import {
  ACCENT, FIELD_BOTTOM, FIELD_TOP, HAIR, INK, SHEET, TEXT_2, TONE_LIGHT, TONE_MID, WASH,
  esc, line, paragraph, pt, rect, sheet, text, type SheetMeta,
} from '../lib/sheet.js';
import { CONFIDENCE_AXES, type AnalysisResult, type MemeMatrix, type SourceSplit } from './claims.js';

export interface ReportContext {
  batchId: string;
  exportSha256: string;
  exportSource: string;
  appCommit: string;
  generatedOn: string; // ISO date
}

const M = SHEET.margin;
const pct = (x: number, digits = 1) => `${(100 * x).toFixed(digits)}%`;
const two = (n: number) => String(n).padStart(2, '0');
/** AUC is undefined when there is nothing to tell apart. */
const aucText = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : 'n/a');
const aucAt = (v: number) => (Number.isFinite(v) ? v : 0.5);
const AXIS_LABEL: Record<string, string> = {
  rhetorical_clarity: 'rhetorical clarity',
  site_resonance: 'site resonance',
  affective_coherence: 'affective coherence',
  operational_specificity: 'operational specificity',
  mean_of_four: 'mean of the four',
};

/** A 0–100% scale carrying the chat's figure (accent tick) and the
 *  recomputed one (ink dot). */
function claimScale(x: number, y: number, w: number, chat: number | null, recomputed: number, o: { from?: number; to?: number; ticks?: number[]; format?: (v: number) => string; reference?: { at: number; label: string } } = {}): string {
  const from = o.from ?? 0, to = o.to ?? 1;
  const sx = (v: number) => x + ((v - from) / (to - from)) * w;
  const fmt = o.format ?? ((v: number) => `${Math.round(v * 100)}`);
  let s = line(x, y, x + w, y, INK, 0.25);
  for (const tick of o.ticks ?? [0, 0.25, 0.5, 0.75, 1]) {
    s += line(sx(tick), y, sx(tick), y + 1.2, INK, 0.25);
    s += text(sx(tick), y + 4, fmt(tick), { size: 6.5, anchor: 'middle', fill: TEXT_2 });
  }
  if (o.reference) {
    s += line(sx(o.reference.at), y - 4.5, sx(o.reference.at), y, TEXT_2, 0.4, 'stroke-dasharray="1.2 0.8"');
    s += text(sx(o.reference.at), y - 5.4, o.reference.label, { size: 6.5, anchor: 'middle', fill: TEXT_2 });
  }
  if (chat !== null) s += line(sx(chat), y - 5.6, sx(chat), y + 1.6, ACCENT, 0.9);
  s += `<circle cx="${sx(recomputed).toFixed(2)}" cy="${(y - 2).toFixed(2)}" r="1.25" fill="${INK}" stroke="#fff" stroke-width="0.5"/>`;
  return s;
}

function accentKey(x: number, y: number): string {
  return line(x, y - 3, x, y, ACCENT, 0.9) + text(x + 2, y - 0.4, 'the chat-made report\'s figure', { size: 7, fill: TEXT_2 })
    + `<circle cx="${x + 46}" cy="${y - 1.5}" r="1.25" fill="${INK}"/>` + text(x + 49, y - 0.4, 'recomputed from the records', { size: 7, fill: TEXT_2 });
}

// ---------------------------------------------------------------------------
// Sheet 1 — design and verdicts
// ---------------------------------------------------------------------------

function overviewSheet(r: AnalysisResult, meta: (title: string, subtitle: string, n: number) => SheetMeta): string {
  let s = '';
  const top = FIELD_TOP + 10;

  // -- the design, drawn: one meme → 10 readings → 10 translations each
  const x0 = M, memeX = x0 + 4, readX = x0 + 58, liveX = readX + 24, transX = x0 + 112;
  const rows = 10, rowH = 18.5, firstY = top + 22;
  s += text(x0, top, 'What was run', { size: 11, weight: 600 });
  s += text(x0, top + 5, `${r.records.memes} memes · one composition, one site · no target cube pinned`, { size: 8, fill: TEXT_2 });

  const memeY = firstY + ((rows - 1) * rowH) / 2;
  s += rect(memeX, memeY - 9, 18, 18, '#fff', `stroke="${INK}" stroke-width="0.6"`);
  s += text(memeX + 9, memeY + 1, 'one', { size: 8, anchor: 'middle' }) + text(memeX + 9, memeY + 4.6, 'meme', { size: 8, anchor: 'middle' });

  s += text(readX, firstY - 9, 'ten readings', { size: 8, weight: 600, anchor: 'middle' });
  s += text(readX, firstY - 5.4, 'Pass 1', { size: 7, fill: TEXT_2, anchor: 'middle' });
  s += text(liveX + 2.2, firstY - 9, 'its translation', { size: 8, weight: 600, anchor: 'middle' });
  s += text(liveX + 2.2, firstY - 5.4, 'Pass 2, same call', { size: 7, fill: TEXT_2, anchor: 'middle' });
  s += text(transX, firstY - 9, 'ten more translations of each reading, the reading frozen', { size: 8, weight: 600 });
  s += text(transX, firstY - 5.4, 'Pass 2 alone, the stored Pass 1 handed back word for word', { size: 7, fill: TEXT_2 });

  for (let i = 0; i < rows; i++) {
    const y = firstY + i * rowH;
    s += line(memeX + 18, memeY, readX - 4, y, HAIR, 0.25);
    s += `<circle cx="${readX}" cy="${y}" r="2.6" fill="#fff" stroke="${INK}" stroke-width="0.6"/>`;
    s += line(readX + 2.6, y, liveX, y, INK, 0.25);
    s += rect(liveX, y - 2.2, 4.4, 4.4, INK);
    s += line(liveX + 4.4, y, transX - 2, y, HAIR, 0.25, 'stroke-dasharray="0.8 0.8"');
    for (let k = 0; k < 10; k++) s += rect(transX + k * 6.6, y - 2.2, 4.4, 4.4, TONE_MID);
  }
  const footY = firstY + rows * rowH - 4;
  s += line(readX - 4, footY, liveX + 4.4, footY, INK, 0.25) + line(transX, footY, transX + 63.8, footY, INK, 0.25);
  s += text(readX - 4, footY + 4.5, 'cell (a)', { size: 8, weight: 600 });
  s += text(readX - 4, footY + 8.3, `${r.records.a.toLocaleString('en')} records`, { size: 8, fill: TEXT_2, mono: true });
  s += text(transX, footY + 4.5, 'cell (c)', { size: 8, weight: 600 });
  s += text(transX, footY + 8.3, `${r.records.c.toLocaleString('en')} records`, { size: 8, fill: TEXT_2, mono: true });
  s += text(x0, footY + 4.5, `× ${r.records.memes}`, { size: 14, weight: 600 });
  s += text(x0, footY + 8.3, `${r.records.total.toLocaleString('en')} records, none failed`, { size: 8, fill: TEXT_2, mono: true });

  const noteY = footY + 17;
  s += paragraph(x0, noteY, 'Reading and translation are the two steps the batch can tell apart: differences between rows are the reading\'s doing, differences inside a row are the translation\'s.', 170, { size: 8, fill: TEXT_2 }).svg;

  // -- the five claims
  const cx = 222, cw = SHEET.w - M - cx;
  s += line(cx - 12, FIELD_TOP + 6, cx - 12, FIELD_BOTTOM - 6, HAIR, 0.25);
  s += text(cx, top, 'Five claims from the chat-made report', { size: 11, weight: 600 });
  s += accentKey(cx, top + 6.5);

  const scaleX = cx + 60, scaleW = cw - 60 - 40;
  const claimRows: Array<{ label: string[]; chat: number | null; value: number; verdictIndex: number; auc?: boolean }> = [
    { label: ['Operator: share of its', 'variation from the reading'], chat: 0.85, value: r.operator.readingShare, verdictIndex: 0 },
    { label: ['Cutter type: share of its', 'variation from the translation'], chat: 0.74, value: r.cutter.translationShare, verdictIndex: 1 },
    { label: ['Operator equals the lexicon', 'entry of the first move'], chat: 0.85, value: r.lexicon.matchAll, verdictIndex: 2 },
    { label: ['Cuts rotated by', 'exactly 22°'], chat: 0.80, value: r.rotation.yExactly22, verdictIndex: 3 },
    { label: ['Confidence predicts', 'repetition (best score)'], chat: null, value: Math.max(0.5, ...CONFIDENCE_AXES.map((ax) => r.confidence.definitions[0].auc[ax]).filter((v) => Number.isFinite(v))), verdictIndex: 4, auc: true },
  ];
  claimRows.forEach((row, i) => {
    const y = top + 30 + i * 37;
    const v = r.verdicts[row.verdictIndex];
    s += text(cx, y - 4, row.label[0], { size: 9, weight: 600 }) + text(cx, y, row.label[1], { size: 9, weight: 600 });
    if (row.auc) {
      s += claimScale(scaleX, y, scaleW, null, row.value, { from: 0, to: 1, ticks: [0, 0.5, 1], format: (t) => t.toFixed(1), reference: { at: 0.5, label: 'chance' } });
      s += text(scaleX + scaleW, y - 6, 'perfect', { size: 6.5, anchor: 'end', fill: TEXT_2 });
      s += text(scaleX + scaleW + 5, y - 3.2, `AUC ${row.value.toFixed(2)}`, { size: 13, weight: 600 });
    } else {
      s += claimScale(scaleX, y, scaleW, row.chat, row.value, { format: (t) => `${Math.round(t * 100)}%` });
      s += text(scaleX + scaleW + 5, y - 3.2, pct(row.value), { size: 13, weight: 600 });
    }
    s += text(scaleX + scaleW + 5, y + 1.6, v.verdict, { size: 8, fill: v.verdict === 'does not hold' ? ACCENT : TEXT_2 });
    s += paragraph(cx, y + 9.5, v.note, cw, { size: 7.2, fill: TEXT_2, maxLines: 3 }).svg;
    if (i < claimRows.length - 1) s += line(cx, y + 22.5, SHEET.w - M, y + 22.5, HAIR, 0.25);
  });

  return sheet(meta('BASELINE-1, recomputed', 'The chat-made analysis of e2-base-001, regenerated from the export', 1), s);
}

// ---------------------------------------------------------------------------
// Sheets 2 and 3 — where the variation comes from
// ---------------------------------------------------------------------------

const RANK_FILL = [TONE_LIGHT, INK, TONE_MID];

function tile(x: number, y: number, size: number, rank: number): string {
  if (rank < 3) return rect(x, y, size, size, RANK_FILL[rank]);
  const inset = 0.13;
  return rect(x + inset, y + inset, size - 2 * inset, size - 2 * inset, '#fff', `stroke="${INK}" stroke-width="0.26"`);
}

function memeMatrix(x: number, y: number, m: MemeMatrix): string {
  const size = 2.2, gap = 0.32, step = size + gap, liveGap = 1.4;
  const rank = new Map(m.ranked.map((entry, i) => [entry.category, i]));
  let s = text(x, y - 1.4, two(m.number), { size: 7.5, weight: 600, mono: true });
  s += text(x + size + liveGap + 10 * step - gap, y - 1.4,
    m.readingShare === null ? 'never varies' : `reading ${Math.round(100 * m.readingShare)}%`, { size: 6.5, anchor: 'end', fill: TEXT_2 });
  m.cells.forEach((row, i) => {
    const ty = y + i * step;
    if (m.live[i]) s += tile(x, ty, size, rank.get(m.live[i]) ?? 3);
    row.forEach((value, k) => { s += tile(x + size + liveGap + k * step, ty, size, rank.get(value) ?? 3); });
  });
  m.ranked.slice(0, 2).forEach((entry, i) => {
    const ky = y + 10 * step + 1 + i * 3.3;
    s += tile(x, ky, 2.1, i);
    const more = i === 1 && m.ranked.length > 2 ? ` +${m.ranked.length - 2} more` : '';
    s += text(x + 3.4, ky + 1.9, entry.category + more, { size: 6.5, fill: TEXT_2 });
  });
  return s;
}

function splitBar(x: number, y: number, w: number, parts: Array<{ share: number; fill: string; label: string; outline?: boolean }>, h = 5): string {
  let s = '';
  let cursor = x;
  const gap = 0.6;
  parts.forEach((part, i) => {
    const pw = Math.max(0, part.share * w - (i < parts.length - 1 ? gap : 0));
    s += rect(cursor, y, pw, h, part.fill, part.outline ? `stroke="${INK}" stroke-width="0.25"` : '');
    cursor += part.share * w;
  });
  return s;
}

function sourceSheet(split: SourceSplit, chat: number, chatSide: 'reading' | 'translation', n: number, meta: (title: string, subtitle: string, n: number) => SheetMeta): string {
  let s = '';
  // -- field: 45 matrices, 9 × 5
  const gridX = M, gridY = FIELD_TOP + 13, colW = 30.6, rowH = 47;
  s += text(gridX, FIELD_TOP + 5.5, `Each block is one meme. Rows: its ten readings. First column: the live translation; the ten after it: translations of the same reading, frozen.`, { size: 8, fill: TEXT_2 });
  split.matrices.forEach((m, i) => {
    s += memeMatrix(gridX + (i % 9) * colW, gridY + Math.floor(i / 9) * rowH + 4, m);
  });

  // -- apparatus
  const ax = 300, aw = SHEET.w - M - ax;
  s += line(ax - 8, FIELD_TOP + 6, ax - 8, FIELD_BOTTOM - 6, HAIR, 0.25);
  let y = FIELD_TOP + 13;
  const headline = chatSide === 'reading' ? split.readingShare : split.translationShare;
  s += text(ax, y, pct(headline), { size: 30, weight: 600 });
  s += text(ax, y + 6, `of the ${split.outcome}'s variation inside a meme`, { size: 8.5 });
  s += text(ax, y + 10, `comes from the ${chatSide}`, { size: 8.5 });
  y += 22;
  const bar = (label: string, reading: number, yy: number, mark: number | null) => {
    let b = text(ax, yy - 1.6, label, { size: 7.2, fill: TEXT_2 });
    b += splitBar(ax, yy, aw, [{ share: reading, fill: INK, label: 'reading' }, { share: 1 - reading, fill: TONE_LIGHT, label: 'translation' }], 4.2);
    b += text(ax + 1.2, yy + 3.2, `${Math.round(reading * 100)}`, { size: 7, fill: '#fff', weight: 600 });
    b += text(ax + aw - 1.2, yy + 3.2, `${Math.round((1 - reading) * 100)}`, { size: 7, anchor: 'end', weight: 600 });
    if (mark !== null) b += line(ax + mark * aw, yy - 1.2, ax + mark * aw, yy + 5.4, ACCENT, 0.9);
    return b;
  };
  const chatMark = chatSide === 'reading' ? chat : 1 - chat;
  s += text(ax, y - 5.6, 'reading', { size: 7.2, weight: 600 }) + text(ax + aw, y - 5.6, 'translation', { size: 7.2, weight: 600, anchor: 'end' });
  s += bar('as defined (variance components)', split.readingShare, y, chatMark); y += 12.5;
  s += bar('before the small-sample adjustment', split.readingShareUnadjusted, y, chatMark); y += 12.5;
  s += bar('counting the live translation as an eleventh', split.readingShareWithLive, y, chatMark); y += 12.5;
  s += bar('entropy instead of pairwise difference', split.readingShareEntropy, y, chatMark); y += 10;
  s += line(ax, y - 2.5, ax, y + 0.5, ACCENT, 0.9) + text(ax + 2, y, `the chat-made report: about ${Math.round(chat * 100)}% from the ${chatSide}`, { size: 7, fill: TEXT_2 });

  y += 12;
  s += line(ax, y - 5, ax + aw, y - 5, HAIR, 0.25);
  s += text(ax, y, 'All variation in the batch, three ways', { size: 8.5, weight: 600 });
  y += 4;
  const t = split.threeLevel;
  s += splitBar(ax, y, aw, [
    { share: t.meme, fill: '#fff', label: 'meme', outline: true },
    { share: t.reading, fill: INK, label: 'reading' },
    { share: t.translation, fill: TONE_LIGHT, label: 'translation' },
  ], 4.2);
  y += 8;
  s += text(ax, y, `which meme ${pct(t.meme, 0)}`, { size: 7.2, fill: TEXT_2 });
  s += text(ax + aw / 2, y, `which reading ${pct(t.reading, 0)}`, { size: 7.2, fill: TEXT_2, anchor: 'middle' });
  s += text(ax + aw, y, `which translation ${pct(t.translation, 0)}`, { size: 7.2, fill: TEXT_2, anchor: 'end' });
  y += 4;
  s += paragraph(ax, y, `The ${split.outcome} varies inside ${split.memesThatVary} of ${split.memes} memes. The share above is of that inside-a-meme variation only.`, aw, { size: 7.2, fill: TEXT_2 }).svg;

  y += 17;
  s += line(ax, y - 5, ax + aw, y - 5, HAIR, 0.25);
  s += text(ax, y, 'Does it repeat?', { size: 8.5, weight: 600 });
  const meter = (label: string[], value: number, yy: number) => {
    let b = '';
    label.forEach((l, i) => { b += text(ax, yy + i * 3.2, l, { size: 7.2, fill: TEXT_2 }); });
    const my = yy + label.length * 3.2 - 1.6;
    b += rect(ax, my, aw - 16, 2.2, TONE_LIGHT) + rect(ax, my, (aw - 16) * value, 2.2, INK);
    b += text(ax + aw, my + 2.2, pct(value), { size: 8.5, weight: 600, anchor: 'end' });
    return b;
  };
  y += 5;
  s += meter(['a frozen-reading translation equals the most', 'common of the other nine'], split.repeatsWithinReading, y); y += 13;
  s += meter(['the live translation equals the most common', 'of its ten frozen re-runs'], split.liveMatchesFrozen, y); y += 15;

  s += line(ax, y - 4, ax + aw, y - 4, HAIR, 0.25);
  s += text(ax, y + 1, 'Tones, within each meme', { size: 8.5, weight: 600 });
  y += 5;
  ['most common value in this meme', 'second most common', 'third', 'any other'].forEach((label, i) => {
    s += tile(ax, y + i * 4.4, 2.6, i) + text(ax + 4.5, y + i * 4.4 + 2.2, label, { size: 7.2, fill: TEXT_2 });
  });
  y += 19;
  s += paragraph(ax, y, 'Whole rows of one tone: the reading decides. Speckle inside a row: the translation does. The two most common values are named under each block; the first column is the live translation.', aw, { size: 7.2, fill: TEXT_2 }).svg;

  const title = split.outcome === 'operator' ? 'Operator: reading or translation?' : 'Cutter type: reading or translation?';
  return sheet(meta(title, `Claim ${n - 1}: “variation in the ${split.outcome} comes mostly from the ${chatSide} step (about ${Math.round(chat * 100)}%)” — ${n === 2 ? 'holds, with a condition' : 'holds'}`, n), s);
}

// ---------------------------------------------------------------------------
// Sheet 4 — lexicon
// ---------------------------------------------------------------------------

function lexiconSheet(r: AnalysisResult, meta: (title: string, subtitle: string, n: number) => SheetMeta): string {
  const L = r.lexicon;
  let s = '';
  const x0 = M + 62, y0 = FIELD_TOP + 34, cw = 19.5, ch = 18;
  const rowTotals = L.matrix.map((row) => row.reduce((a, b) => a + b, 0));

  s += text(M, FIELD_TOP + 8, 'First move named in the reading', { size: 8.5, weight: 600 });
  s += text(M, FIELD_TOP + 12, 'and the operator the lexicon gives it', { size: 7.2, fill: TEXT_2 });
  s += text(x0, FIELD_TOP + 8, 'Operator the translation chose', { size: 8.5, weight: 600 });
  s += text(x0, FIELD_TOP + 12, 'records · the outlined cell is the lexicon\'s entry for that move', { size: 7.2, fill: TEXT_2 });
  L.operators.forEach((op, j) => {
    s += text(x0 + j * cw + cw / 2, y0 - 3, op, { size: 7.2, anchor: 'middle' });
  });
  const matchX = x0 + L.operators.length * cw + 8, matchW = 58;
  s += text(matchX, y0 - 7, 'matches the lexicon', { size: 7.2, weight: 600 });
  s += text(matchX, y0 - 3, 'share of that row', { size: 7.2, fill: TEXT_2 });

  L.moves.forEach((move, i) => {
    const y = y0 + i * ch;
    s += text(x0 - 4, y + ch / 2 - 0.4, move.move, { size: 8, anchor: 'end', weight: 600 });
    s += text(x0 - 4, y + ch / 2 + 3, move.lexiconOperator ? `lexicon: ${move.lexiconOperator}` : 'not in the lexicon', { size: 6.8, anchor: 'end', fill: TEXT_2 });
    s += text(M, y + ch / 2 + 1, rowTotals[i].toLocaleString('en'), { size: 7, mono: true, fill: TEXT_2 });
    L.matrix[i].forEach((count, j) => {
      const share = rowTotals[i] ? count / rowTotals[i] : 0;
      const cx = x0 + j * cw, isEntry = move.lexiconOperator === L.operators[j];
      s += rect(cx + 0.3, y + 0.3, cw - 0.6, ch - 0.6, count ? INK : WASH, count ? `fill-opacity="${(0.08 + 0.84 * share).toFixed(3)}"` : '');
      if (isEntry) s += rect(cx + 0.75, y + 0.75, cw - 1.5, ch - 1.5, 'none', `stroke="${INK}" stroke-width="0.9"`);
      if (count) s += text(cx + cw / 2, y + ch / 2 + 1.1, count.toLocaleString('en'), { size: 7.5, anchor: 'middle', mono: true, fill: share > 0.5 ? '#fff' : INK, weight: isEntry ? 600 : 400 });
    });
    const entryIndex = L.operators.indexOf(move.lexiconOperator ?? '');
    const match = entryIndex >= 0 && rowTotals[i] ? L.matrix[i][entryIndex] / rowTotals[i] : 0;
    s += rect(matchX, y + ch / 2 - 1.3, matchW, 2.6, TONE_LIGHT) + rect(matchX, y + ch / 2 - 1.3, matchW * match, 2.6, INK);
    s += text(matchX + matchW + 3, y + ch / 2 + 1, move.lexiconOperator ? pct(match, 0) : '—', { size: 8, mono: true });
  });
  s += text(M, y0 - 3, 'records', { size: 7, fill: TEXT_2 });

  // headline + meters, right of the matrix
  const ax = matchX + matchW + 22, aw = SHEET.w - M - ax;
  s += line(ax - 8, FIELD_TOP + 6, ax - 8, FIELD_BOTTOM - 6, HAIR, 0.25);
  let y = FIELD_TOP + 22;
  s += text(ax, y, pct(L.matchAll), { size: 30, weight: 600 });
  s += paragraph(ax, y + 6, 'of records: operator equals the lexicon\'s entry for the first move named', aw, { size: 8.5 }).svg;
  y += 24;
  s += claimScale(ax, y + 4, aw, 0.85, L.matchAll, { format: (t) => `${Math.round(t * 100)}%` });
  y += 22;
  const meter = (label: string[], value: number) => {
    let b = '';
    label.forEach((l, i) => { b += text(ax, y + i * 3.3, l, { size: 7.2, fill: TEXT_2 }); });
    const my = y + label.length * 3.3 - 1.4;
    b += rect(ax, my, aw - 15, 2.2, TONE_LIGHT) + rect(ax, my, (aw - 15) * value, 2.2, INK);
    b += text(ax + aw, my + 2.2, pct(value), { size: 8.5, weight: 600, anchor: 'end' });
    y += label.length * 3.3 + 7.5;
    return b;
  };
  s += line(ax, y - 6, ax + aw, y - 6, HAIR, 0.25);
  s += meter(['when the first move is one the', 'lexicon lists'], L.matchWhereListed);
  s += meter(['counted per reading (450), not', 'per record'], L.matchPerReading);
  s += meter(['operator equals the entry of some', 'named move, first or not'], L.anyNamedMoveMatches);
  s += meter(['first move is not in the lexicon'], L.firstMoveUnlisted);
  s += line(ax, y - 3, ax + aw, y - 3, HAIR, 0.25);
  const unlisted = Object.entries(L.unlistedMoves).sort((p, q) => q[1] - p[1]).map(([m, c]) => `“${m}” (${c})`).join(', ');
  s += paragraph(ax, y + 2, `Moves the readings name that the lexicon does not list, with how often they appear at any position: ${unlisted || 'none'}.`, aw, { size: 7.2, fill: TEXT_2 }).svg;

  return sheet(meta('Operator against the lexicon', 'Claim 3: “the operator matches the lexicon\'s entry for the first move named about 85% of the time” — holds', 4), s);
}

// ---------------------------------------------------------------------------
// Sheet 5 — rotation
// ---------------------------------------------------------------------------

function rotationSheet(r: AnalysisResult, meta: (title: string, subtitle: string, n: number) => SheetMeta): string {
  const R = r.rotation;
  let s = '';
  const fieldW = 262;

  // -- all records in five groups
  let y = FIELD_TOP + 9;
  s += text(M, y, `All ${r.records.total.toLocaleString('en')} recorded cutter rotations`, { size: 8.5, weight: 600 });
  y += 4;
  const fills = [INK, TONE_MID, TONE_LIGHT, '#fff', '#fff'];
  let cursor = M;
  R.groups.forEach((g, i) => {
    const w = g.share * fieldW;
    s += rect(cursor, y, Math.max(0, w - 0.6), 9, fills[i], i >= 3 ? `stroke="${INK}" stroke-width="0.25"${i === 4 ? ' stroke-dasharray="0.8 0.6"' : ''}` : '');
    if (w > 16) s += text(cursor + 2, y + 5.9, pct(g.share), { size: 9, weight: 600, fill: i === 0 || i === 1 ? '#fff' : INK });
    cursor += w;
  });
  y += 13.5;
  R.groups.forEach((g, i) => {
    const kx = M + (i % 3) * 88, ky = y + Math.floor(i / 3) * 4.6;
    s += rect(kx, ky - 2.4, 2.8, 2.8, fills[i], i >= 3 ? `stroke="${INK}" stroke-width="0.25"${i === 4 ? ' stroke-dasharray="0.8 0.6"' : ''}` : '');
    s += text(kx + 4.5, ky, `${g.label} — ${g.count.toLocaleString('en')}`, { size: 7.2, fill: TEXT_2 });
  });
  y += 9;
  // bracket: y = 22 exactly
  const yShare = R.groups[0].share + R.groups[1].share;
  s += line(M, FIELD_TOP + 11.2, M + yShare * fieldW - 0.6, FIELD_TOP + 11.2, INK, 0.5);
  s += text(M + yShare * fieldW - 0.6, FIELD_TOP + 9, `y exactly 22°: ${pct(R.yExactly22)}`, { size: 8.5, weight: 600, anchor: 'end' });

  // -- per axis, every angle used
  const plotX = M + 12, plotW = fieldW - 14, plotH = 48;
  const angles = R.perAxis.flatMap((ax) => ax.values.map((v) => v.angle));
  const amin = Math.min(-45, ...angles), amax = Math.max(90, ...angles);
  const sx = (a: number) => plotX + ((a - amin) / (amax - amin)) * plotW;
  const maxCount = Math.max(...R.perAxis.flatMap((ax) => ax.values.map((v) => v.count)));
  y += 8;
  s += text(M, y, 'Every angle used, per axis', { size: 8.5, weight: 600 });
  s += text(M + 44, y, 'height = records carrying that angle on that axis · the scale is shared', { size: 7.2, fill: TEXT_2 });
  y += 5;
  R.perAxis.forEach((axis, i) => {
    const base = y + (i + 1) * (plotH + 9) - 9;
    s += text(M, base - plotH / 2, axis.axis, { size: 13, weight: 600 });
    s += line(plotX, base, plotX + plotW, base, INK, 0.25);
    for (const tick of [-180, -135, -90, -45, -22, 0, 22, 45, 90, 135, 180, 270, 360]) {
      if (tick < amin || tick > amax) continue;
      s += line(sx(tick), base, sx(tick), base + 1.2, INK, 0.25);
      s += text(sx(tick), base + 4, `${tick}°`, { size: 6.5, anchor: 'middle', fill: TEXT_2 });
    }
    for (const v of axis.values) {
      const h = Math.max(0.35, (v.count / maxCount) * plotH);
      const is22 = Math.abs(v.angle) === 22;
      s += rect(sx(v.angle) - 0.8, base - h, 1.6, h, is22 ? INK : TONE_MID);
      if (v.count / maxCount > 0.1) s += text(sx(v.angle) + 2.2, base - h + 2.6, v.count.toLocaleString('en'), { size: 7.2, mono: true });
    }
  });

  // -- apparatus: plan diagram + by cutter
  const ax = 300, aw = SHEET.w - M - ax;
  s += line(ax - 8, FIELD_TOP + 6, ax - 8, FIELD_BOTTOM - 6, HAIR, 0.25);
  let ay = FIELD_TOP + 22;
  s += text(ax, ay, pct(R.yExactly22), { size: 30, weight: 600 });
  s += text(ax, ay + 6, 'of cuts carry y = 22° exactly', { size: 8.5 });
  ay += 16;
  s += claimScale(ax, ay + 4, aw, 0.80, R.yExactly22, { format: (t) => `${Math.round(t * 100)}%` });
  ay += 20;
  s += line(ax, ay - 5, ax + aw, ay - 5, HAIR, 0.25);
  s += text(ax, ay, 'Seen from above', { size: 8.5, weight: 600 });
  // plan: 42 mm cube at 1:1, cutter rotated 22° about the vertical (y) axis
  const pcx = ax + aw / 2, pcy = ay + 34, half = 21;
  s += rect(pcx - half, pcy - half, 42, 42, '#fff', `stroke="${INK}" stroke-width="0.6"`);
  s += `<g transform="rotate(-22 ${pcx} ${pcy})">${rect(pcx - 11.5, pcy - 8, 23, 16, INK, 'fill-opacity="0.14" stroke="' + INK + '" stroke-width="0.4"')}${line(pcx, pcy, pcx + 31, pcy, INK, 0.25)}</g>`;
  s += line(pcx, pcy, pcx + 31, pcy, HAIR, 0.25);
  s += `<path d="M ${pcx + 26} ${pcy} A 26 26 0 0 0 ${(pcx + 26 * Math.cos((22 * Math.PI) / 180)).toFixed(2)} ${(pcy - 26 * Math.sin((22 * Math.PI) / 180)).toFixed(2)}" fill="none" stroke="${INK}" stroke-width="0.25"/>`;
  s += text(pcx + 28.5, pcy - 4.2, '22°', { size: 8, weight: 600 });
  s += text(pcx, pcy + half + 4.2, 'the cube, 42 mm, at full size · a cutter turned 22° about y, the vertical axis', { size: 6.8, anchor: 'middle', fill: TEXT_2 });
  ay += 66;
  if (R.siteDirectionality) {
    s += paragraph(ax, ay, `The site context every prompt carried says: “${R.siteDirectionality}”. The 22 is the site's, the same for every meme.`, aw, { size: 7.2, fill: TEXT_2 }).svg;
    ay += 13;
  }
  s += line(ax, ay - 3, ax + aw, ay - 3, HAIR, 0.25);
  s += text(ax, ay + 2, 'y = 22° by cutter type', { size: 8.5, weight: 600 });
  ay += 8;
  for (const row of [...R.byCutter].sort((p, q) => q.count - p.count)) {
    s += text(ax, ay, row.cutter, { size: 7.5 }) + text(ax + 34, ay, row.count.toLocaleString('en'), { size: 7, mono: true, anchor: 'end', fill: TEXT_2 });
    s += rect(ax + 37, ay - 2.2, aw - 52, 2.2, TONE_LIGHT) + rect(ax + 37, ay - 2.2, (aw - 52) * row.yExactly22, 2.2, INK);
    s += text(ax + aw, ay, pct(row.yExactly22, 0), { size: 7.5, mono: true, anchor: 'end' });
    ay += 5.2;
  }
  ay += 2;
  s += paragraph(ax, ay, `Spheres are ${pct(R.sphereShare)} of cuts and a sphere has no orientation. Leaving them aside, ${pct(R.nonSphereAnyAxis22)} of cutters carry ±22° on some axis.`, aw, { size: 7.2, fill: TEXT_2 }).svg;

  return sheet(meta('Rotation', 'Claim 4: “about 80% of cuts are rotated by exactly 22 degrees” — holds', 5), s);
}

// ---------------------------------------------------------------------------
// Sheet 6 — confidence
// ---------------------------------------------------------------------------

function confidenceSheet(r: AnalysisResult, meta: (title: string, subtitle: string, n: number) => SheetMeta): string {
  const C = r.confidence;
  const primary = C.definitions[0];
  let s = '';
  const top = FIELD_TOP + 9;
  s += text(M, top, 'Does a higher score go with repeating?', { size: 8.5, weight: 600 });
  s += text(M + 66, top, `one dot per distinct score · area = translations carrying it · “repeats” = ${primary.label} as the most common of the other nine`, { size: 7.2, fill: TEXT_2 });

  const panelW = 58, panelH = 84, gap = 8, px0 = M + 9, py0 = top + 14;
  const maxN = Math.max(...C.curves.flatMap((c) => c.points.map((p) => p.n)));
  C.curves.forEach((curve, i) => {
    const px = px0 + i * (panelW + gap), py = py0;
    const sx = (v: number) => px + ((v - 0.2) / 0.8) * panelW;
    const sy = (v: number) => py + panelH - v * panelH;
    s += text(px, py - 3, AXIS_LABEL[curve.axis], { size: 8, weight: 600 });
    s += text(px + panelW, py - 3, `AUC ${aucText(primary.auc[curve.axis])}`, { size: 8, mono: true, anchor: 'end' });
    for (const g of [0, 0.25, 0.5, 0.75, 1]) {
      s += line(px, sy(g), px + panelW, sy(g), HAIR, 0.25);
      if (i === 0) s += text(px - 2, sy(g) + 0.9, `${g * 100}%`, { size: 6.5, anchor: 'end', fill: TEXT_2 });
    }
    for (const g of [0.2, 0.4, 0.6, 0.8, 1]) s += text(sx(g), py + panelH + 4, g.toFixed(1), { size: 6.5, anchor: 'middle', fill: TEXT_2 });
    s += line(px, sy(primary.repeatRate), px + panelW, sy(primary.repeatRate), TEXT_2, 0.4, 'stroke-dasharray="1.6 1.1"');
    for (const p of curve.points) {
      const radius = Math.max(0.45, 3.4 * Math.sqrt(p.n / maxN));
      s += `<circle cx="${sx(p.score).toFixed(2)}" cy="${sy(p.repeatRate).toFixed(2)}" r="${radius.toFixed(2)}" fill="${INK}" fill-opacity="0.78" stroke="#fff" stroke-width="0.35"/>`;
    }
  });
  s += text(px0, py0 + panelH + 9, 'confidence score', { size: 7, fill: TEXT_2 });
  s += text(px0 + 4 * (panelW + gap) - gap, py0 + panelH + 9, `dashed: the overall repeat rate, ${pct(primary.repeatRate)}`, { size: 7, fill: TEXT_2, anchor: 'end' });
  s += text(M, py0 - 8, 'share that repeats', { size: 7, fill: TEXT_2 });

  // -- AUC dot plot: 5 scores × 3 meanings
  const dy0 = py0 + panelH + 24;
  s += line(M, dy0 - 8, 292 - 8, dy0 - 8, HAIR, 0.25);
  s += text(M, dy0, 'How well each score sorts repeating from not', { size: 8.5, weight: 600 });
  s += text(M + 72, dy0, 'AUC: 0.5 = the score says nothing, 1.0 = it sorts them perfectly', { size: 7.2, fill: TEXT_2 });
  const colX = M + 48, colW = 66, colGap = 10;
  const rowsScores = [...CONFIDENCE_AXES as string[], 'mean_of_four'];
  C.definitions.forEach((def, j) => {
    const cx = colX + j * (colW + colGap);
    const sx = (v: number) => cx + ((v - 0.3) / 0.4) * colW;
    const labelLines = [`“repeats” = ${def.label}`];
    s += paragraph(cx, dy0 + 8, labelLines[0], colW + 6, { size: 7.2, weight: 600 }).svg;
    s += text(cx, dy0 + 15.5, `${pct(def.repeatRate)} repeat`, { size: 7, fill: TEXT_2, mono: true });
    const ay = dy0 + 20;
    s += line(sx(0.5), ay, sx(0.5), ay + rowsScores.length * 7 + 1, TEXT_2, 0.4, 'stroke-dasharray="1.6 1.1"');
    for (const tick of [0.3, 0.4, 0.5, 0.6, 0.7]) s += text(sx(tick), ay + rowsScores.length * 7 + 5, tick.toFixed(1), { size: 6.5, anchor: 'middle', fill: TEXT_2 });
    s += line(cx, ay + rowsScores.length * 7 + 1, cx + colW, ay + rowsScores.length * 7 + 1, INK, 0.25);
    rowsScores.forEach((name, i) => {
      const ry = ay + i * 7 + 4;
      if (j === 0) s += text(colX - 4, ry + 1, AXIS_LABEL[name], { size: 7.5, anchor: 'end', weight: name === 'mean_of_four' ? 600 : 400 });
      s += line(cx, ry, cx + colW, ry, HAIR, 0.25);
      const v = aucAt(def.auc[name]);
      if (Number.isFinite(def.auc[name])) s += `<circle cx="${sx(Math.min(0.7, Math.max(0.3, v))).toFixed(2)}" cy="${ry.toFixed(2)}" r="1.4" fill="${INK}" stroke="#fff" stroke-width="0.5"/>`;
      s += text(sx(Math.min(0.7, Math.max(0.3, v))) + (v >= 0.5 ? 2.6 : -2.6), ry + 1, aucText(def.auc[name]), { size: 7, mono: true, anchor: v >= 0.5 ? 'start' : 'end' });
    });
  });

  // -- apparatus
  const ax = 300, aw = SHEET.w - M - ax;
  s += line(ax - 8, FIELD_TOP + 6, ax - 8, FIELD_BOTTOM - 6, HAIR, 0.25);
  let y = FIELD_TOP + 22;
  const values = CONFIDENCE_AXES.map((axis) => primary.auc[axis]).filter((v) => Number.isFinite(v));
  s += text(ax, y, values.length ? `${Math.min(...values).toFixed(2)}–${Math.max(...values).toFixed(2)}` : 'n/a', { size: 30, weight: 600 });
  s += paragraph(ax, y + 6, 'AUC of the four scores for telling a repeating translation from one that does not. Chance is 0.50.', aw, { size: 8.5 }).svg;
  y += 26;
  s += line(ax, y - 5, ax + aw, y - 5, HAIR, 0.25);
  s += text(ax, y, 'Per reading', { size: 8.5, weight: 600 });
  s += paragraph(ax, y + 4, 'rank correlation between a reading\'s mean score and how often its ten translations agree (−1 to 1, 0 = none)', aw, { size: 7.2, fill: TEXT_2 }).svg;
  y += 16;
  for (const name of rowsScores) {
    const rho = Number.isFinite(primary.readingLevelRho[name]) ? primary.readingLevelRho[name] : 0;
    s += text(ax, y, AXIS_LABEL[name], { size: 7.5 });
    const zx = ax + 58, half = (aw - 58 - 14) / 2;
    s += line(zx + half, y - 3, zx + half, y + 0.6, INK, 0.25);
    s += rect(rho >= 0 ? zx + half : zx + half + rho * half, y - 2.2, Math.abs(rho) * half, 2.2, INK);
    s += text(ax + aw, y, (rho >= 0 ? '+' : '−') + Math.abs(rho).toFixed(2), { size: 7.5, mono: true, anchor: 'end' });
    y += 5.4;
  }
  y += 5;
  s += line(ax, y - 5, ax + aw, y - 5, HAIR, 0.25);
  s += text(ax, y, 'How many values a score takes', { size: 8.5, weight: 600 });
  y += 6;
  for (const axis of CONFIDENCE_AXES) {
    s += text(ax, y, AXIS_LABEL[axis], { size: 7.5 }) + text(ax + aw, y, `${C.distinctScores[axis]} distinct`, { size: 7.5, mono: true, anchor: 'end' });
    y += 5;
  }
  y += 3;
  s += paragraph(ax, y, `Across ${r.records.total.toLocaleString('en')} records. The scores cluster on a handful of round figures, which by itself limits what they can tell apart.`, aw, { size: 7.2, fill: TEXT_2 }).svg;

  return sheet(meta('Confidence against repetition', 'Claim 5: “the model\'s confidence scores barely predict whether it repeats itself” — holds', 6), s);
}

// ---------------------------------------------------------------------------
// Sheet 7 — definitions and meme key (the written sheet)
// ---------------------------------------------------------------------------

function definitionsSheet(r: AnalysisResult, ctx: ReportContext, meta: (title: string, subtitle: string, n: number) => SheetMeta): string {
  let s = '';
  const colW = 124;
  let y = FIELD_TOP + 9;
  s += text(M, y, 'The definitions used', { size: 11, weight: 600 });
  y += 7;
  for (const d of r.definitions) {
    s += text(M, y, d.claim, { size: 8.5, weight: 600 });
    const p = paragraph(M, y + 4.2, d.definition, colW, { size: 7.6, fill: INK, leading: 1.38 });
    s += p.svg;
    y += p.height + 9;
  }
  s += line(M, y - 3, M + colW, y - 3, HAIR, 0.25);
  const prov = [
    `Computed by scripts/research/analyze.ts (npm run research:analyze -- --batch ${ctx.batchId})`,
    `from ${ctx.exportSource}`,
    `export sha256 ${ctx.exportSha256}`,
    `code ${ctx.appCommit} · ${ctx.generatedOn}`,
    'No model call, no write: the export is read and nothing else.',
  ];
  prov.forEach((p, i) => { s += text(M, y + 2 + i * 3.4, p, { size: 6.5, mono: true, fill: TEXT_2 }); });

  // meme key: 45 rows in one column pair
  const kx = M + colW + 14, kw = SHEET.w - M - kx;
  s += line(kx - 7, FIELD_TOP + 6, kx - 7, FIELD_BOTTOM - 6, HAIR, 0.25);
  s += text(kx, FIELD_TOP + 9, 'Meme key', { size: 11, weight: 600 });
  s += text(kx + 24, FIELD_TOP + 9, 'the numbers on sheets 2 and 3, and in the cut atlas · the line is the first live reading\'s own summary, cut short', { size: 7.2, fill: TEXT_2 });
  const half = Math.ceil(r.memeKey.length / 2), kcol = (kw - 8) / 2, rowH = 9.6;
  r.memeKey.forEach((m, i) => {
    const x = kx + (i >= half ? kcol + 8 : 0);
    const ry = FIELD_TOP + 18 + (i % half) * rowH;
    s += text(x, ry, two(m.number), { size: 8, weight: 600, mono: true });
    s += text(x + 6, ry, m.memeId, { size: 6.5, mono: true, fill: TEXT_2 });
    s += paragraph(x + 6, ry + 3.3, m.summary, kcol - 7, { size: 6.8, maxLines: 1 }).svg;
  });
  return sheet(meta('Definitions and key', 'What each figure counts, in words', 7), s);
}

// ---------------------------------------------------------------------------

export function buildReportSheets(r: AnalysisResult, ctx: ReportContext): string[] {
  const total = 7;
  const meta = (title: string, subtitle: string, n: number): SheetMeta => ({
    title,
    subtitle,
    provenance: [
      `${ctx.batchId} · BASELINE-1 · ${r.records.total.toLocaleString('en')} records`,
      `export sha256 ${ctx.exportSha256.slice(0, 16)}…`,
      `code ${ctx.appCommit.slice(0, 10)} · ${ctx.generatedOn}`,
    ],
    folio: `${n} / ${total}`,
    running: `${ctx.batchId} analysis · recomputed from the records by npm run research:analyze · definitions on sheet 7`,
  });
  return [
    overviewSheet(r, meta),
    sourceSheet(r.operator, 0.85, 'reading', 2, meta),
    sourceSheet(r.cutter, 0.74, 'translation', 3, meta),
    lexiconSheet(r, meta),
    rotationSheet(r, meta),
    confidenceSheet(r, meta),
    definitionsSheet(r, ctx, meta),
  ];
}

export { esc, pt };
