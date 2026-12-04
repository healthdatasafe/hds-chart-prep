# hds-chart-prep

Checks a picture of a 35-column, 6-row fertility chart on the device that took it, before anything is uploaded: finds the printed
lattice, turns and straightens the picture, says what is wrong with it. Plain TypeScript, no dependency, runs in a Web Worker, a
WebView and Node 24. Nothing it does leaves the device: it makes no request and writes no log.

Not affiliated with or endorsed by the authors or publishers of any charting method or form.

| Entry | For |
|---|---|
| `hds-chart-prep/client` | the page: `createClient`, `checkPicture`, `pointerOf`, `outcomeOf`, `LIB` (about 2 kB gzip, without the search) |
| `hds-chart-prep/browser` | the page: `rasterOf`, `finishReprocessed`, `sha256Of`, `decodeForCheck` |
| `hds-chart-prep/worker`, `hds-chart-prep/worker.min.js` | the Web Worker, as a module of a bundle or ready-made |
| `hds-chart-prep/messages` | texts in en, fr and pt-BR, plain data |
| `hds-chart-prep/testing` | synthetic pictures for a host's tests |
| `hds-chart-prep` | the pure API, for a server |

## In a Vite app

A static build is enough. The package is TypeScript source, which Vite compiles; the worker is found by its package name:

```ts
import { FILES, checkPicture, createClient, pointerOf } from 'hds-chart-prep/client';
import { finishReprocessed, rasterOf, sha256Of } from 'hds-chart-prep/browser';
import { messageFor } from 'hds-chart-prep/messages';

const client = createClient(() => new Worker(new URL('hds-chart-prep/worker', import.meta.url), { type: 'module' }));
```

Without a bundler for workers, use the prebuilt file: `import url from 'hds-chart-prep/worker.min.js?url'`, then
`new Worker(url, { type: 'module' })`, or serve a copy of it from your own site.

The whole way of one photo, from the canvas its upload is encoded from:

```ts
const original = await canvasToJpeg(canvas);                 // the host's own: the file that is uploaded, 'chart.jpg'
const sha256 = await sha256Of(original);

const checked = await checkPicture(client, canvas, { sha256, signal });
for (const m of checked.report.messages) show(messageFor(m.code, 'fr', m.params));

// step A: the original alone, as it was before there was a check, named FILES.original, with the pointer
await create([original], pointerOf(checked, { sentAnyway }));

// step B, after A, and only with a mesh: two more files; if it fails, the photo is there all the same
if (checked.mesh !== undefined) {
  const made = await client.reprocess(rasterOf(canvas, { sha256 }), checked.mesh, { signal });
  const { blob, json } = await finishReprocessed(made, { maxBytes: 4e6, signal });
  // the straightened picture (FILES.reprocessed) and its payload (FILES.payload), or the mesh alone; then the whole pointer again
  await add(blob === undefined ? [json] : [blob, json], pointerOf(checked, { sentAnyway, payload: true, reprocessed: blob !== undefined }));
}
```

- **The original is the picture checked.** `checkPicture` reads a canvas or image data itself; plain pixels (`rasterOf`, `decodeForCheck`) are
  taken away by the call they are given to. The sha256 of the original goes with the check, and must come with the reprocessing:
  a mesh that has one is refused without it. A host that has a file and no canvas uses `decodeForCheck(file, { fingerprint: true })`, and
  `outcomeOf(reportOfRefusal(e))` when it throws `DecodeRefused`.
- **No canvas scales to the work size.** A browser's scaler can move a chart's lines by a row, so `decodeForCheck` gives the worker the picture
  at its own size, or at twice the work size (`decodeSize`), and the worker shrinks it by area, as a server does.
- **One at a time.** Calls on one client wait their turn, so several photos can be given at once; none ends another, and each holds its
  pixels while it waits. A call's own signal ends it, waiting or running; `dispose` ends them all.
- **Time.** The check stops by itself after `budgetMs` (5000); 300 ms later at most the client ends the worker. `reprocess` has no
  limit of its own: give it a signal (`AbortSignal.timeout(6000)`), which ends the worker too. The next call makes a new one. The budget
  counts from the call's turn, a signal from when it was made.
- **The reprocessed picture, and its size.** Draw it from the canvas the original is encoded from. No column and no line of it has fewer
  pixels than in that canvas (`scale: 'max'`, the default; the long side is capped at 4000 px, and `capped` says when that bit), and
  `finishReprocessed` encodes it at quality 0.95: it is already one encode away from the original. From an original of 3000 px at q 0.88, expect
  about 1.7 times the original's bytes, 2 MB at most. Give `maxBytes: 4e6` (over it, once more at 0.85, then the mesh alone) and keep the three files under
  5 MB.
- **The sha256 of the final file.** `finishReprocessed` writes it in the payload before the payload becomes a file. A host that encodes
  the image itself must do so (`payload.picture.sha256`, of the bytes that are uploaded): without it a server refuses the payload.
- **No answer is not a block.** `checkPicture` always resolves, but for the host's own abort. `not-run` comes with `why`: `unsupported` (no
  worker here), `failed` (a canvas that cannot be read too), `timeout`; it never has a mesh. On a slow device it is also what a picture gets that is not level and was refused as it is,
  when there is no time to search a level copy. Say so and let it be sent.

| Report's `verdict` | `status` | The host |
|---|---|---|
| `ok` | `ok` | sends |
| `warn` | `advice` | shows the message; "take another" and "send" side by side |
| `block` | `blocked` | asks for another photo (soft block, below) |
| `unchecked`, or no answer | `not-run` | sends, with a small note |

**Soft block.** Ask for another photo first. When a second, different photo in a row is blocked, the host decides whether to offer "send
anyway", and records that it was (`sentAnyway`). Where a person reads the photo too, offer it for every block, `too-small` included. Where
only a machine reads it, a host may keep the blocks nothing can be read from: those with `basis: 'certain'`, and `too-small`. Only a picture
the host cannot encode is never sent: there is nothing to send.

**Codes.** `codes` are the findings, kebab-case, the blocking ones first, 8 at most: the checks at `block` or `warn`. Not findings: `ok`,
`retake`, `send`, `send-anyway` (texts for buttons), `not-checked` (that is `not-run`), and `chart-cut-side` (the text of `chart-cut` when a
side is known). `tilted` and `uneven-light` are measures, `too-dark` is one on a chart that was found. A side that is named is a hint, not a
measure: when several sides are cut it may be another of them.

**Texts.** `MESSAGES`, or `en`, `fr`, `ptBR` alone: `{ texts, sides }`, plain data, one line of 90 characters at most once `{side}` is filled.

**Tests of the host.** `pictureOf(state)` of `hds-chart-prep/testing` gives a picture the library judges so, `STATES[state]` what it says: `ok`,
`blurred`, `columns-missing`, `chart-cut`, `too-small`, `no-grid`, `not-a-chart`, `too-tilted`. All drawn, none from a photograph.

## On a server

Every helper takes payloads as received: a malformed one is a `mismatch`, or a `MeshMismatch` thrown, never a crash.

**Validators and codes.** `validMesh(p)` and `validLattice(p)` say whether a received object is a well-formed payload of a version this
library reads (types, counts, ranges; nothing allocated by what it claims); the helpers below call them first. `CHECK_CODES` (a report's
`checks`, in their order), `MESSAGE_CODES` (its `messages`, and the keys of the texts) and `PAYLOAD_KINDS` (`hds-chart-mesh`,
`hds-chart-reprocessed`) are the same codes as frozen lists, to check a received value against at run time.

**Versions.** A payload's `v` says its shape, and the shape of a version never changes: version 1 is closed, with its fields and no other (a
field that is not of it is a `mismatch`). A new field is a new `v`. A reader refuses a `v` it does not know, and reads the original; a
later release of this library goes on reading the versions before it. `lib` (`name@version`) says who wrote it, and changes nothing of
the shape: a newer `lib` with a `v` that is known is read. A server may ask for a minimum version of it.

1. **The files.** `checkMesh(payload.original, original, { sha256 })` and `checkLattice(payload, page, { sha256 })`, each with the sha256
   of the bytes received. `checkMesh` without one on either side goes by the size alone: give it. `checkLattice` refuses a payload without one, and a call without one: the print alone lets a picture of
   another chart pass, once it is resized, and some that are upside down. `ok`: the payload is well formed, the size and the file
   are its own, and print lies under the lattice. It cannot see a grid placed a column or a week off: the picture was drawn from it.
2. **The placement is the server's own.** Search the original (`locate`), and compare with `payload.original`:
   `meshAgrees(meshJson(found, size), payload.original)`: 95 nodes in 100 within 0.25 column and all within 0.5 (`THRESHOLDS.meshP95`,
   `meshMax`; `meshDistance` gives the numbers). Take the lattice when they agree. Otherwise, or when the search refuses, use the original and the server's own mesh.
3. Then `gridFromLattice(payload, page)`; for the original, `gridFromMesh`.
4. **Back to the original.** What is read on the reprocessed picture is said on the original: `cellBoxInOriginal(payload, row, col)` for a day,
   `boxToOriginal(payload, box)` for any box (percent, left, top, width, height), `toOriginal(payload)` for points (0..1). A box off the
   original is null.

## Tests

`npm test`, `npm run lint`, `npm run typecheck`, `npm run check:size`. Tests that need private files are skipped, and say so, until
`npm run fixtures -- <folder> [<folder>]` fills `tests/private` (ignored by git); the others draw their own chart.
`UPDATE_GOLDEN=1 node --test tests/conformance.test.ts` rewrites the golden meshes, then `npm run manifest` the list of the tracked one.
`src/core` is copied code, see its README.

`npm run smoke` serves a page on 127.0.0.1 that runs everything in a browser and prints `SMOKE_OK`; `scripts/serve.mjs` says how
to open it from a phone, which needs HTTPS.


## License

[BSD-3-Clause](LICENSE)
