# System section — code check and where-it-runs aspect (2026-12-27)

The POETIKS system section (section data **v7**, 2026-09-05) is the closest thing there is to one
diagram of the whole system: four stages by six bands, 41 nodes, 78 connections, six tracks.
Its data file is the source every split of the section is drawn from, and it lives in Drive, not
in this repo (`src/research/ontology.ts` records where).

This folder holds two things that sit beside that file without changing it:

- **`overlay.v8-candidate.json`** — the result of checking v7 against the code as it is today, the
  three things that changed since, and one new aspect: where each node physically runs.
- **`../../scripts/system-section/build.mjs`** — draws v7 plus the overlay as one interactive
  page.

Nothing here is ruled. The overlay renames, removes and re-bands nothing in v7; what it proposes
waits for Iddo.

## What the check found

v7 states it was verified against cuboid-studio `5a99300` (2026-08-31). Checked against
cuboid-studio `975c045`, map-context `529e161`, archthesis `28d67a9` and poetiks `f2fa618`:

**All 41 nodes and 78 connections still describe the code.** Three things changed since. None
contradicts the sheet; two ask for a ruling.

| | Changed | Effect on the sheet | Ruling needed |
|---|---|---|---|
| **P1** | Translation falls back to Anthropic direct when OpenRouter is out of credit (`0cada89`, 2026-12-21). Claude models only; announced in the app. | `llm_weights` already says "Anthropic direct or OpenRouter"; the fallback rule is not on it. Proposed: one added item, no node or connection change. | No |
| **P2** | The Evolve panel gained "Export frozen state (research)" (`e644824`, 2026-08-31). It also reads meme documents straight from Firestore, from the browser. | Encode and Decode each have an export node; Evolution has none. Either add `evolve_export`, or rule it out of scope as research instrumentation. Drawn as a dashed ghost. | **Yes** |
| **P3** | A research harness runs translation and the evolve step outside the app, from GitHub Actions, and writes to the shared database (2026-09-04 → 2026-10-11). | None: it observes the system, it is not a stage of it. Proposed: off the section, shown only on the where-it-runs aspect. | **Yes** (confirm) |

Sources for each, line by line, are in the overlay under `audit.changes_since_v7`.

Checked and unchanged: the two seams between the apps (iframe + `postMessage`; the shared
Firestore), the map-context basemap swap (v7 names no basemap), the `api/fetch-memes.ts`
refactor, and 30 constants quoted in v7's node items.

**Not checked:** whether the deployed sites run these commits; environment variables as actually
set in Vercel and Railway; v7's board-side record (149 components, 276 board edges); the Hebrew
titles. Files v7 cites that no later commit touched were not re-read line by line — the check
rests on v7's own verification for those.

## The where-it-runs aspect

Not in v7. For every node, the overlay records where it runs or lives — the browser, a Vercel
function, a file shipped with the build, Railway, the Firebase project, a model provider, a
public data service, the user's own machine — with the file and line it was read from. The page
draws it as a tag on each node and as two rows under the section: the five places that run this
project's code, and the four things they rely on, with the connections between them.

Three facts it makes visible that no earlier diagram showed:

- The security rules for the whole shared database, including Cuboid's own projects and the
  research collections, are kept in the **archthesis** repo.
- Model keys never reach the browser: both model calls go through Vercel functions. Encode goes
  to Anthropic directly; translation goes to OpenRouter first.
- The poetiks hub (the public site) links to the apps and shares no data with them.

`docs/SYSTEM-STRUCTURE.md` Layer 0 (2026-08-30) drew the same three apps without OpenRouter, the
poetiks hub, or the research harness. It is left as it was; this aspect is the later record.

## Regenerate

```bash
# 1. Download the section data from Drive (see src/research/ontology.ts for the folder).
# 2. Draw it:
node scripts/system-section/build.mjs \
  path/to/poetiks_system_section_data_v7.json \
  docs/system-section/overlay.v8-candidate.json \
  out/poetiks-system-section.html
```

The page is one self-contained file, with no network requests. The rendered page is not committed
here: it carries the section's node texts, and the section data is kept in Drive.

When a new section data version lands, the overlay's `node_runtime` keys must still match its
node ids; the builder draws any node without an entry untagged.
