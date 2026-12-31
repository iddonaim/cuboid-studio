/**
 * Fixed-canvas sheets for research outputs: A3 landscape, authored in mm and
 * pt, printed to PDF by Chromium. Shared by the analysis report and the cut
 * atlas so the two read as one set.
 *
 * Visual language follows the app's drafting theme (src/index.css): ink on
 * paper, hairline rules, one vermilion accent. The accent has one meaning per
 * document and each document says what it is.
 */

import fs from 'node:fs';
import path from 'node:path';

export const SHEET = { w: 420, h: 297, margin: 12 } as const;

export const INK = '#24231e';
export const TEXT_2 = '#66635c';      // secondary text — 5.9:1 on white
export const HAIR = '#d6d2c9';        // hairline colour — never used for text
export const TONE_LIGHT = '#d9d4ca';
export const TONE_MID = '#918d84';
export const WASH = '#f3f1ec';
export const ACCENT = '#bd421f';

/** Points → mm (SVG user units are mm on every sheet). */
export const pt = (points: number) => points * 0.3528;

export const esc = (s: unknown) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface TextOptions {
  size?: number;            // pt
  weight?: number;
  fill?: string;
  anchor?: 'start' | 'middle' | 'end';
  mono?: boolean;
  rotate?: number;
  opacity?: number;
}

export function text(x: number, y: number, content: string | number, o: TextOptions = {}): string {
  const size = pt(o.size ?? 8);
  const attrs = [
    `x="${x.toFixed(2)}" y="${y.toFixed(2)}"`,
    `font-size="${size.toFixed(3)}"`,
    `fill="${o.fill ?? INK}"`,
    o.weight ? `font-weight="${o.weight}"` : '',
    o.anchor && o.anchor !== 'start' ? `text-anchor="${o.anchor}"` : '',
    o.mono ? `font-family="'Geist Mono Variable', monospace"` : '',
    o.rotate ? `transform="rotate(${o.rotate} ${x.toFixed(2)} ${y.toFixed(2)})"` : '',
    o.opacity !== undefined ? `opacity="${o.opacity}"` : '',
  ].filter(Boolean).join(' ');
  return `<text ${attrs}>${esc(content)}</text>`;
}

/** Greedy line breaking by an average glyph width — good enough for short
 *  labels on a fixed sheet; every wrapped block is proofed on the raster. */
export function wrap(content: string, widthMm: number, sizePt: number, mono = false): string[] {
  const perChar = pt(sizePt) * (mono ? 0.6 : 0.5);
  const max = Math.max(8, Math.floor(widthMm / perChar));
  const lines: string[] = [];
  let line = '';
  for (const word of content.split(/\s+/)) {
    if (line && (line + ' ' + word).length > max) { lines.push(line); line = word; }
    else line = line ? line + ' ' + word : word;
  }
  if (line) lines.push(line);
  return lines;
}

export function paragraph(x: number, y: number, content: string, widthMm: number, o: TextOptions & { leading?: number; maxLines?: number } = {}): { svg: string; height: number } {
  const size = o.size ?? 8;
  const leading = pt(size) * (o.leading ?? 1.35);
  let lines = wrap(content, widthMm, size, o.mono);
  if (o.maxLines && lines.length > o.maxLines) {
    lines = lines.slice(0, o.maxLines);
    lines[lines.length - 1] = lines[lines.length - 1].replace(/.{0,2}$/, '…');
  }
  return {
    svg: lines.map((line, i) => text(x, y + i * leading, line, o)).join(''),
    height: lines.length * leading,
  };
}

export const line = (x1: number, y1: number, x2: number, y2: number, stroke = HAIR, width = 0.25, extra = '') =>
  `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="${stroke}" stroke-width="${width}" ${extra}/>`;

export const rect = (x: number, y: number, w: number, h: number, fill: string, extra = '') =>
  `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${Math.max(0, w).toFixed(2)}" height="${Math.max(0, h).toFixed(2)}" fill="${fill}" ${extra}/>`;

export interface SheetMeta {
  /** Top-left, large. */
  title: string;
  /** One line under the title. */
  subtitle?: string;
  /** Mono lines top-right: what this was computed from. */
  provenance: string[];
  /** e.g. "2 / 7". */
  folio: string;
  /** Bottom-left running label. */
  running: string;
}

/** One A3 sheet: title block, field (the caller's SVG), folio. */
export function sheet(meta: SheetMeta, body: string): string {
  const m = SHEET.margin;
  const provenance = meta.provenance.map((p, i) =>
    text(SHEET.w - m, m + 3 + i * pt(6.5) * 1.45, p, { size: 6.5, mono: true, anchor: 'end', fill: TEXT_2 })).join('');
  return `<section class="sheet"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SHEET.w} ${SHEET.h}" width="${SHEET.w}mm" height="${SHEET.h}mm">
${text(m, m + 6.2, meta.title, { size: 22, weight: 600 })}
${meta.subtitle ? text(m, m + 12.6, meta.subtitle, { size: 9.5, fill: TEXT_2 }) : ''}
${provenance}
${line(m, m + 17, SHEET.w - m, m + 17, INK, 0.5)}
${body}
${line(m, SHEET.h - m - 4.5, SHEET.w - m, SHEET.h - m - 4.5, HAIR, 0.25)}
${text(m, SHEET.h - m, meta.running, { size: 6.5, fill: TEXT_2 })}
${text(SHEET.w - m, SHEET.h - m, meta.folio, { size: 6.5, mono: true, anchor: 'end', fill: TEXT_2 })}
</svg></section>`;
}

/** Top of the field, below the title block rule. */
export const FIELD_TOP = SHEET.margin + 17;
/** Bottom of the field, above the folio rule. */
export const FIELD_BOTTOM = SHEET.h - SHEET.margin - 4.5;

function fontFace(repoRoot: string, family: string, file: string): string {
  const full = path.join(repoRoot, 'node_modules', file);
  const b64 = fs.readFileSync(full).toString('base64');
  return `@font-face{font-family:'${family}';font-weight:100 900;font-style:normal;font-display:block;src:url(data:font/woff2;base64,${b64}) format('woff2')}`;
}

/** A self-contained HTML document of sheets (fonts embedded). */
export function documentHtml(repoRoot: string, title: string, sheets: string[], extraCss = ''): string {
  const fonts = [
    fontFace(repoRoot, 'Geist Variable', '@fontsource-variable/geist/files/geist-latin-wght-normal.woff2'),
    fontFace(repoRoot, 'Geist Variable', '@fontsource-variable/geist/files/geist-latin-ext-wght-normal.woff2'),
    fontFace(repoRoot, 'Geist Mono Variable', '@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2'),
  ].join('\n');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
${fonts}
@page { size: ${SHEET.w}mm ${SHEET.h}mm; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; }
body { font-family: 'Geist Variable', system-ui, sans-serif; color: ${INK}; }
.sheet { width: ${SHEET.w}mm; height: ${SHEET.h}mm; overflow: hidden; page-break-after: always; break-after: page; position: relative; }
.sheet svg { display: block; font-family: 'Geist Variable', system-ui, sans-serif; }
svg text { font-variant-numeric: tabular-nums; font-variant-ligatures: none; font-feature-settings: 'liga' 0, 'calt' 0; }
${extraCss}
</style></head><body>
${sheets.join('\n')}
</body></html>`;
}

/**
 * Chromium through Playwright (already a dev dependency for the e2e suite).
 * Tries the project's own browser first, then a system one named by
 * RESEARCH_CHROMIUM, then the usual pre-installed location.
 */
async function withBrowser<T>(use: (browser: import('@playwright/test').Browser) => Promise<T>): Promise<T> {
  const { chromium } = await import('@playwright/test');
  const candidates: Array<string | undefined> = [undefined, process.env.RESEARCH_CHROMIUM, '/opt/pw-browsers/chromium'];
  let lastError: unknown = null;
  for (const executablePath of candidates) {
    if (executablePath !== undefined && (!executablePath || !fs.existsSync(executablePath))) continue;
    let browser;
    try {
      browser = await chromium.launch(executablePath ? { executablePath } : {});
    } catch (error) { lastError = error; continue; }
    try { return await use(browser); } finally { await browser.close(); }
  }
  throw new Error(
    'Could not start Chromium. Install it once with `npx playwright install chromium`, ' +
    `or point RESEARCH_CHROMIUM at a Chromium/Chrome binary. (${lastError instanceof Error ? lastError.message.split('\n')[0] : 'no browser found'})`,
  );
}

/** HTML → PDF, one PDF page per sheet. */
export async function htmlToPdf(html: string, outFile: string): Promise<void> {
  await withBrowser(async (browser) => {
    const page = await browser.newPage();
    const tmp = outFile.replace(/\.pdf$/, '') + '.print.html';
    fs.writeFileSync(tmp, html);
    try {
      await page.goto('file://' + path.resolve(tmp), { waitUntil: 'load', timeout: 0 });
      await page.evaluate(() => (document as any).fonts.ready);
      await page.waitForTimeout(300);
      await page.pdf({ path: outFile, width: `${SHEET.w}mm`, height: `${SHEET.h}mm`, printBackground: true, preferCSSPageSize: true, timeout: 0 });
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  });
}

/**
 * Photographs scaled down for print (longest side `maxPx`), as JPEG data
 * URLs with their pixel size. Done by the browser so no image library is
 * needed; a full-size meme image is several hundred KB and a sheet shows it
 * at a few centimetres.
 */
export async function downscaleImages(files: string[], maxPx: number): Promise<Array<{ dataUrl: string; width: number; height: number } | null>> {
  if (files.length === 0) return [];
  return withBrowser(async (browser) => {
    const page = await browser.newPage();
    const out: Array<{ dataUrl: string; width: number; height: number } | null> = [];
    for (const file of files) {
      if (!file || !fs.existsSync(file)) { out.push(null); continue; }
      const ext = path.extname(file).slice(1).toLowerCase();
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
      const source = `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
      out.push(await page.evaluate(async ({ src, max }) => {
        const image = new Image();
        image.src = src;
        try { await image.decode(); } catch { return null; }
        const scale = Math.min(1, max / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d')!;
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return { dataUrl: canvas.toDataURL('image/jpeg', 0.82), width: canvas.width, height: canvas.height };
      }, { src: source, max: maxPx }));
    }
    return out;
  });
}
