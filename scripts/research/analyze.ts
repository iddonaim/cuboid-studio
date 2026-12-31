/**
 * research:analyze — regenerate a batch's analysis report from its export.
 *
 *   npm run research:analyze -- --batch e2-base-001
 *                               [--data-dir research-data] [--out-dir <dir>] [--no-pdf]
 *
 * Reads research-data/<batch>/<batch>.jsonl.gz (from the working copy, or
 * straight from the research-data branch when it is not checked out) and
 * writes, beside it:
 *   <batch>-analysis.pdf   seven sheets — the five claims of the chat-made
 *                          BASELINE-1 report, recomputed and drawn
 *   <batch>-analysis.json  every number on those sheets, with the definition
 *                          used for each
 *
 * No model call, no Firestore, nothing written to the records. The PDF step
 * needs Chromium (`npx playwright install chromium`, once).
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { analyze } from './analysis/claims.js';
import { buildReportSheets } from './analysis/report.js';
import { readBatchExport } from './lib/readBatchExport.js';
import { documentHtml, htmlToPdf } from './lib/sheet.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** The street-grain line of the site context the batch ran on, read from the
 *  composition pin file — context for the rotation sheet, not a computation. */
function siteDirectionality(compositionRef: string | null): string | null {
  if (!compositionRef) return null;
  const file = path.join(REPO_ROOT, 'scripts/research/examples/compositions', `${compositionRef}.json`);
  if (!fs.existsSync(file)) return null;
  try {
    const pin = JSON.parse(fs.readFileSync(file, 'utf8'));
    const value = pin?.site_context?.quantitative?.morphology?.dominant_directionality;
    return typeof value === 'string' && value ? value : null;
  } catch { return null; }
}

function gitCommit(): string {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT }).toString().trim(); } catch { return 'unknown'; }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      batch: { type: 'string' },
      'data-dir': { type: 'string' },
      'out-dir': { type: 'string' },
      'no-pdf': { type: 'boolean' },
      date: { type: 'string' },
    },
  });
  if (!values.batch) throw new Error('--batch <batch_id> is required (e.g. --batch e2-base-001)');
  const batchId = values.batch;
  const dataDir = path.resolve(values['data-dir'] ?? path.join(REPO_ROOT, 'research-data'));
  const outDir = path.resolve(values['out-dir'] ?? path.join(REPO_ROOT, 'research-data', batchId));
  fs.mkdirSync(outDir, { recursive: true });

  const exported = await readBatchExport(dataDir, batchId, REPO_ROOT);
  console.log(`${batchId}: ${exported.records.length} usable translation records of ${exported.totalLines} lines (${exported.file})`);
  for (const [reason, count] of Object.entries(exported.skipped)) console.log(`  skipped ${count}: ${reason}`);

  const result = analyze(batchId, exported.records, siteDirectionality(exported.records[0]?.compositionRef ?? null));
  const ctx = {
    batchId,
    exportSha256: exported.sha256,
    exportSource: exported.file,
    appCommit: gitCommit(),
    generatedOn: values.date ?? new Date().toISOString().slice(0, 10),
  };

  console.log('');
  for (const v of result.verdicts) {
    console.log(`${v.verdict.toUpperCase().padEnd(24)} chat: ${v.chat}  →  recomputed: ${v.recomputed}`);
    console.log(`  ${v.claim}`);
  }
  console.log('');

  const jsonFile = path.join(outDir, `${batchId}-analysis.json`);
  fs.writeFileSync(jsonFile, JSON.stringify({ generated: ctx, ...result }, null, 1) + '\n');
  console.log(`wrote ${path.relative(REPO_ROOT, jsonFile)}`);

  if (!values['no-pdf']) {
    const pdfFile = path.join(outDir, `${batchId}-analysis.pdf`);
    const html = documentHtml(REPO_ROOT, `${batchId} — analysis`, buildReportSheets(result, ctx));
    await htmlToPdf(html, pdfFile);
    console.log(`wrote ${path.relative(REPO_ROOT, pdfFile)}`);
  }
}

main().then(() => process.exit(0), (error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
