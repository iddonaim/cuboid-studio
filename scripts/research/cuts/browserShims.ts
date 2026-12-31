/**
 * The four browser facilities the app's cube loader needs, supplied in Node so
 * that `getVariationGeometryAsync` (src/lib/cube/csgUtils.ts) runs UNCHANGED
 * outside a browser — same GLTFLoader, same bundled Draco decoder
 * (public/draco/), same merge / auto-scale / move-to-origin steps. The point
 * is to cut the cubes the app cuts, not a re-derivation of them.
 *
 *   1. root-relative URLs ("/models/v-00.glb", "/draco/…") → files in public/
 *   2. fetch() of those file: URLs
 *   3. ProgressEvent (three's FileLoader constructs one while streaming)
 *   4. Worker — DRACOLoader decodes in a web worker built from a Blob. Here
 *      the same worker source runs on the calling thread, with messages
 *      structured-cloned in both directions as a real worker would.
 *
 * Nothing here touches geometry. If a shim is wrong the load fails or — the
 * trap the app's own loader comment warns about — silently falls back to
 * runtime CSG cubes. `loadCubes` (cubes.ts) checks for that fallback and
 * refuses to continue.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import * as THREE from 'three';

let installed = false;

export function installBrowserShims(repoRoot: string): void {
  if (installed) return;
  installed = true;
  const publicDir = path.join(repoRoot, 'public');
  const g = globalThis as Record<string, any>;

  // 1 + 2 — public/ files
  THREE.DefaultLoadingManager.setURLModifier((url) =>
    url.startsWith('/') ? 'file://' + path.join(publicDir, url) : url);
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any, init?: any) => {
    const url: string = typeof input === 'string' ? input : input.url;
    if (url.startsWith('file://')) return new Response(await readFile(new URL(url)), { status: 200 });
    return realFetch(input, init);
  }) as typeof fetch;

  // 3
  if (typeof g.ProgressEvent === 'undefined') {
    g.ProgressEvent = class extends Event {
      constructor(type: string, init?: Record<string, unknown>) { super(type); Object.assign(this, init); }
    };
  }

  // 4 — Blob-URL worker, run in place
  const blobs = new Map<string, Blob>();
  let blobCount = 0;
  (URL as any).createObjectURL = (blob: Blob) => {
    const id = `blob:research-cuts/${blobCount++}`;
    blobs.set(id, blob);
    return id;
  };
  (URL as any).revokeObjectURL = (id: string) => { blobs.delete(id); };

  g.Worker = class InlineWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    private handler: ((event: { data: unknown }) => void) | null = null;
    private ready: Promise<void>;

    constructor(url: string) {
      const blob = blobs.get(url);
      if (!blob) throw new Error(`InlineWorker: unknown worker source ${url}`);
      this.ready = blob.text().then((source) => {
        // The worker reads typed-array constructors off `self`.
        const self: Record<string, any> = Object.create(globalThis);
        self.self = self;
        self.postMessage = (data: unknown) => {
          const copy = structuredClone(data);
          queueMicrotask(() => this.onmessage?.({ data: copy }));
        };
        // Node's module globals are shadowed so the decoder takes the same
        // branch it takes in a browser worker (no require(), no fs).
        const run = new Function('self', 'process', 'require', 'module', 'exports',
          `var onmessage;\n${source}\n;return onmessage;`);
        this.handler = run(self, undefined, undefined, undefined, undefined);
      });
    }

    postMessage(data: unknown): void {
      const copy = structuredClone(data);
      void this.ready.then(() => this.handler?.({ data: copy }));
    }

    terminate(): void { /* nothing to stop */ }
  };
}
