/**
 * research:memes — the memes of a batch, as files beside it.
 *
 *   npm run research:memes -- --batch e2-base-001 [--out-dir <dir>]
 *
 * Reads the public `memes` collection through the harness's own corpus
 * loader, keeps the memes the batch used, checks that each one's content
 * hash still equals the hash stored on the batch's records (so the picture
 * shown beside a record is the meme that record was made from), and writes
 * to research-data/<batch>-memes/:
 *   <meme id>.<ext>   the image as stored (original bytes)
 *   memes-all.json    one entry per meme: number, file, hashes, language, text
 *
 * The folder sits BESIDE the batch folder, as the existing five-meme
 * selection (memes.json, left untouched) already does. Reads only: no model
 * call, nothing written to Firestore.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadCorpusFromFirestore } from './lib/corpus.js';
import { readBatchExport } from './lib/readBatchExport.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export interface MemeEntry {
  /** 1…N in meme-id order — the numbering every derived sheet uses. */
  number: number;
  id: string;
  image_file: string | null;
  image_sha256: string | null;
  image_bytes: number | null;
  language: string | null;
  /** The hash stored on the batch's records. */
  meme_content_hash: string | null;
  /** Does the document, read now, still hash to that value? null when the
   *  document could not be read (hidden or deleted since the run). */
  unchanged_since_run: boolean | null;
  text: Record<string, string>;
}

const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { batch: { type: 'string' }, 'data-dir': { type: 'string' }, 'out-dir': { type: 'string' } } });
  if (!values.batch) throw new Error('--batch <batch_id> is required');
  const batchId = values.batch;
  const dataDir = path.resolve(values['data-dir'] ?? path.join(REPO_ROOT, 'research-data'));
  const outDir = path.resolve(values['out-dir'] ?? path.join(REPO_ROOT, 'research-data', `${batchId}-memes`));
  fs.mkdirSync(outDir, { recursive: true });

  const exported = await readBatchExport(dataDir, batchId, REPO_ROOT);
  const used = new Map<string, { hash: string | null; language: string | null }>();
  for (const r of exported.records) if (!used.has(r.memeId)) used.set(r.memeId, { hash: r.memeContentHash, language: r.language });
  const ids = [...used.keys()].sort();

  const corpus = await loadCorpusFromFirestore();
  const byId = new Map(corpus.memes.map((m) => [m.id, m]));
  console.log(`${batchId}: ${ids.length} memes used; memes collection holds ${corpus.raw_collection_count} (${corpus.used_count} visible)`);

  const entries: MemeEntry[] = [];
  for (const [index, id] of ids.entries()) {
    const stored = used.get(id)!;
    const meme = byId.get(id);
    const entry: MemeEntry = {
      number: index + 1, id, image_file: null, image_sha256: null, image_bytes: null,
      language: stored.language, meme_content_hash: stored.hash,
      unchanged_since_run: meme ? meme.content_hash === stored.hash : null, text: {},
    };
    if (!meme) { console.log(`  ${id}: not readable now (hidden or removed since the run)`); entries.push(entry); continue; }
    for (const key of ['memeText', 'topText', 'bottomText', 'description']) {
      const value = meme.rawFields[key];
      if (typeof value === 'string' && value.trim()) entry.text[key] = value;
    }
    const url = typeof meme.rawFields.imageUrl === 'string' ? meme.rawFields.imageUrl : '';
    if (url) {
      const response = await fetch(url);
      if (response.ok) {
        const bytes = Buffer.from(await response.arrayBuffer());
        const type = (response.headers.get('content-type') ?? '').split(';')[0].trim();
        const file = `${id}.${EXTENSIONS[type] ?? 'jpg'}`;
        const target = path.join(outDir, file);
        // Never rewrite an image that is already there with the same bytes.
        if (!fs.existsSync(target) || !fs.readFileSync(target).equals(bytes)) fs.writeFileSync(target, bytes);
        entry.image_file = file;
        entry.image_sha256 = createHash('sha256').update(bytes).digest('hex');
        entry.image_bytes = bytes.length;
      } else {
        console.log(`  ${id}: image fetch failed (${response.status})`);
      }
    }
    if (entry.unchanged_since_run === false) console.log(`  ${id}: the stored document has CHANGED since the run`);
    entries.push(entry);
  }

  const changed = entries.filter((e) => e.unchanged_since_run === false).length;
  const missing = entries.filter((e) => e.unchanged_since_run === null).length;
  fs.writeFileSync(path.join(outDir, 'memes-all.json'), JSON.stringify({
    batch_id: batchId,
    purpose: 'every meme of the batch, for the derived sheets (cut atlas) and for showing a meme beside its records',
    source: corpus.source,
    export_sha256: exported.sha256,
    numbering: 'number = position in meme-id order, 1-based; the analysis report and the cut atlas use the same numbers',
    note: 'unchanged_since_run compares the document read now with meme_content_hash on the batch\'s records (same hash function). The earlier five-meme selection in memes.json is a separate file and is not touched.',
    memes: entries,
  }, null, 2) + '\n');
  console.log(`wrote ${entries.filter((e) => e.image_file).length} images and memes-all.json to ${path.relative(REPO_ROOT, outDir)}/`);
  console.log(`unchanged since the run: ${entries.length - changed - missing} of ${entries.length}` + (changed ? ` · changed: ${changed}` : '') + (missing ? ` · not readable: ${missing}` : ''));
}

main().then(() => process.exit(0), (error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
