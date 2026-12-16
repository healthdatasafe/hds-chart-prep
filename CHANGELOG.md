# Changelog

## 0.5.3 (2026-12-16)

- **Core copy at `c7551ee`** (was `0bd707a`). The core's rounds 30 and 30b (`ReadOptions.notVisible`, `Draft.notVisible`,
  `notVisibleOf`, `cutSeen`, `HeldBy 'outside-picture'`, all behind an option that is off by default) are in the core's reading of a
  row, which this package does not copy: every copied declaration is token-identical at both commits (174). Only the lock and the
  `lib` of payloads move (`hds-chart-prep@0.5.3+core.c7551ee`); checks, reports and payloads are otherwise unchanged.

## 0.5.2 (2026-12-16)

- **Texture is refused sooner.** Core copy updated (was `2151541`, now `0bd707a`): a picture of coarser texture
  (cells of 8 to 12 px, or coarse blocks), blocked `no-grid` since 0.5.0, was also searched on a face-on guess, and fine texture
  in all four quarter turns: 0.7 to 1.7 s for the whole check on a desktop (`cells: 'none'`), over the on-device budget. A quarter
  turn refused for want of the lattice or the printed row pattern that holds no ruled line (no line on ink over 16 times the lines'
  spacing; every placed chart measured 20.5 or more) counts as texture; when the first two are, the picture is blocked `no-grid`
  at once, without the other two or the face-on search. Still `no-grid`, never a cut. On a desktop (load 5 to 6 from other work):
  texture 0.66 to 1.69 s before, 0.43 to 0.84 s now (the copied finder 0.13 to 0.34 s of it; the rest is the form triage and
  `chartLike`); a drawn chart 0.54 s, unchanged. `FindGridOptions.searched` (new, in the copied finder) tells each quarter turn
  searched, for tests that count them.
- **Texture is said to be no chart, without `chartLike`.** When the search stops at that texture exit (told by the quarter turns
  it searched: the first two of the picture, no face-on), the check no longer runs `chartLike` (0.1 to 0.25 s): a chart's lines run
  its height or its width, so a picture with no ruled line either way is reported as no chart (`not-a-chart`, still `block`).
  Texture was `no-grid` before (`chartLike` saw its short lines as `chart` or `doubt`); a blank page stays `not-a-chart`, and a
  refusal of a page with ruled lines still runs `chartLike`. The form triage still runs: the report tells the form. On a desktop
  (load 6.6 to 7.7): texture 0.45 to 0.90 s before, 0.32 to 0.65 s now; a drawn chart 0.57 to 0.64 s, unchanged.

## 0.5.1 (2026-12-15)

- **A grid found on a turned copy keeps the picture taken.** Core copy updated (was `017e73e`, now `2151541`):
  `Grid.picture` is the footprint the search was given (`geometry.ts` `footprintOf`), so that the core's `cutBox` says a box partly
  in the copy's white cut, as one past the picture's edge (on a tilted picture cut on a side, the last columns' upper or lower
  boxes). This package marks no box cut and sends no footprint: its payloads, reports and cell maps are unchanged. A server that
  reads the reprocessed picture can tell such boxes from the payload's `original` mesh (nodes outside 0..1).
- Development dependency only (Dependabot alert 1, GHSA-c6wh-w8c3-cv3g, `glob` 7.2.3, medium): `source-licenser`'s
  `sort-package-json` now gets `globby` 11, which needs no `glob` (an override, as in `model-cervical-fluid`); `glob` is no longer
  installed. Nothing shipped changes.

## 0.5.0 (2026-12-15)

- **The paper a turn adds is never a sheet.** Core copy updated (was `488c11b`, now `017e73e`; a regression of the covered-rows
  check): a tilted picture is turned upright on a copy with white corners, and that white was taken for a sheet over the
  chart. A drawn chart tilted 20 to 30 degrees and cut on the right lost its last 1 or 2 rows as `rows-covered`; cut at the bottom,
  1 to 3 rows were said covered. The search is now told where the picture is on the copy (`geometry.ts` `footprintOf`, the core's
  `FindGridOptions.picture`): cut on the right, every row is located again; cut at the bottom, the rows the picture holds whole are
  located and the others are `rows-missing`, never `rows-covered` (some of these pictures were blocked before: a line of the mesh
  off the page's lines, the rows in the white). A sheet laid inside the picture is still `rows-covered`.
- **Texture is no grid, quickly; rows under a sheet are said apart.** Core copy updated (was `d18ca2f`, now `488c11b`, taking in
  `59be044` and `488c11b`):
  - A picture of texture (fine or coarse cells, no ruling) is blocked `no-grid`: a quarter turn whose blocks of 7 columns hold more
    horizontal lines than a printed block, or that holds the printed row pattern in fewer than two blocks, is no lattice; no row
    model is fitted on such a block, and a picture that is texture every way round gets no face-on search. Such pictures took
    seconds to tens of seconds, or were blocked `chart-cut` naming a side, once with a negative count in the log text. On a
    desktop, the whole check (`cells: 'none'`): fine texture 2.6 to 3.6 s before, about 1.1 s now; coarse texture, blocked
    `chart-cut` in 0.4 to 0.75 s before, now `no-grid` in 0.7 to 1.7 s (the face-on search runs on it); a drawn chart 0.56 s, as
    before.
  - A chart cut on the right, at a strong left or right slant, whose cut was seen with the page upside down, is now said cut on
    the right (`right columns missing`), never on the left; the picture's side is unchanged.
  - The last rows hidden under a sheet laid inside the picture (box halves with no line on any side and no ink) are no longer
    located as blank rows: `Grid.covered` counts them, and the report has a new check, `rows-covered` (`warn`, region: the rows),
    with its own message in en, fr and pt-BR. `rows-missing` keeps the rows past the picture's edge.
  - The line support of a segment looks only at its points that can meet the picture: the same share, without walking far outside
    it (a mesh guessed on texture put nodes far out).
- New check code `rows-covered` (listed after `rows-missing` in `CHECK_CODES` and `MESSAGE_CODES`): a host with its own texts for the
  codes needs one for it.
- The worker's size budget goes from 27 to 28 kB gzip: it now carries the texture and covered-rows checks (about 27.1 kB).
- **Never a chart seen from the top or the bottom with its lower rows off.** Core copy updated (was `bed779c`, now `d18ca2f`). At a slant
  seen from the top or the bottom (far side 0.85 to 0.65 of the near side), the finder placed a drawn chart with its lower rows up to
  5 columns off, or counted a row past the picture's bottom edge. A placed mesh must now lie on the page's horizontal lines, each of
  its lines inside the picture 0.15 or more; else the placement is not proven and the face-on search runs. Drawn charts from the top
  and the bottom, 0.95 to 0.6, whole or cut at the bottom: now placed within 0.14 column, or blocked.
- CI (security scan): the actions are pinned to their commit SHA (`actions/checkout`
  v7.0.1, `actions/setup-node` v7.2.0), the workflow's token is read-only (`contents: read`), the checkout keeps no
  credentials.
- Smoke page and server only (nothing published changes). The server's redirect from `/<token>/`, `/smoke` and `/smoke/` keeps
  the query string, so `?auto&send` is no longer dropped on the way to the page; it prints a ready `?auto&send` link, every
  request it does not serve (`unrouted <method> <path>`, never a body), and a report over its size limit (now 2 million
  characters). The page ticks its "send" box for `?send` and says "report sent (<status>)" or why not; a run started by its
  button reports its error too.
- **A chart shot at a strong slant is located.** Core copy updated (was `1a9f89b`, now `bed779c`: `LIB` says it) to the core's
  perspective fallback: after a `no-grid` or a placement not proven (never after a placement or a cut), `findGrid` warps the picture to a face-on guess and runs
  the same search, with every check, on it (new `src/core/perspective.ts`). The grid is kept only with all 35 columns, the header's
  numbers showing day 1 first, every node of its rows inside the picture, the picture's own lines under it, its stamps over its
  descriptions and its frame closed on both sides; its mesh is in the picture's pixels, so the payload, the cell
  map and the reprocessing are unchanged. A drawn chart whose far side is 0.8, 0.75 or 0.7 of its near side was blocked; it now
  passes, every node within 0.1 column. A picture located before is located the same; one refused costs about one more search.
- The worker's size budget goes from 26 to 27 kB gzip: it now carries the perspective fallback (about 26.1 kB).

## 0.4.0 (2026-12-11)

- **QualityReport v2 (breaking for a consumer that checks `v`).** `v` is now 2. New field `form` (`{ id, basis, margin }`): the
  printed form the page was told to be before any grid search. New check `form-not-supported` (default level `block`), listed
  right after `not-a-chart`. `template` is `none` when the form has no layout here. Hosts that pin 0.3.x are unaffected until
  they re-pin.
- **The form is told first.** `runCheck` (and so `assess`) runs the copied triage on the work raster before the grid search.
  - A page of the other form the engine recognises (Marquette-like: a coloured band over four lines, per group of rows, under
    about forty columns) is blocked `form-not-supported`, with no search, no grid and no mesh. The message names the form, in
    English, French and Portuguese (`{form}` in the texts).
  - Every other page is checked as before. On the private regression sets, every verdict, check level, message and mesh is
    identical to 0.3.1; the report gains `form` and the new check row (`pass`).
  - When the time budget allows the search but not the triage too, the search runs alone and the report has no `form`. So a slow
    device gets no new `not-checked`; the server tells the form again.
- `locate` tells the form first and may return a `FormRefusal` (`{ refused: 'form-not-supported', form, margin }`, test it with
  `isFormRefusal`). `runCheck`'s `located` accepts one, and still tells the form of a grid or a grid refusal it is given.
- Stage `form` (between `cheap` and `grid`) and `ms.form` in the report.
- The worker's size budget goes from 24 to 26 kB gzip: it now carries the triage (about 24.6 kB).
- Core copy updated (was `73cdaeb`, now `1a9f89b`). The line tools, the lattice span, the page cues and the triage are copied as
  their own files (`src/core/ruling.ts`, `span.ts`, `marks.ts`, `triage.ts`). The grid code's results are unchanged; the cell
  crops use faster pixel code with the same bytes.

## 0.3.1 (2026-12-10)

- **A near-miss `no-grid` gets a second look before the picture is blocked.** When the search refuses `no-grid` with a lattice
  quality from 0.70 up to the core's bar (0.72), it searches once more on a copy shrunk to 1.06 times the work side, within the
  time budget, and keeps that grid if it is found. Bench set v1 chart-v1-03, which the Reader reads whole, sat on the bar: 0.720
  from libjpeg-turbo's decode (Chrome, and so the trainer), blocked; 0.729 from jpeg-js. It now passes at 0.723 with both. Not a
  0.3.0 regression: the grid code and the bar are unchanged since `ed5c265`; the result depended on the decoder. The rest of set
  v1 is unchanged with both decoders (11 and 12 still `chart-cut`, 19 still `rows-missing`). The core copy is unchanged.
- Exports `secondLook`, `NEAR_GRID_QUALITY` and `SECOND_LOOK` from the check module; tests of when the second look runs.

## 0.3.0 (2026-12-08)

- Each box's `sticker` and `confidence` (`cells: 'stickers'`) now come from a second classifier, copied from the engine: it votes
  only on the pixels outside pen strokes, so writing over a sticker no longer pulls its colour, and a white box is white with the
  figure only if the dark marks in it are shaped and placed as the printed figure is. On a picture under 30 px a column, a yellow's
  figure comes from the former classifier. `drawn` is unchanged. A green whose figure is told only by its lightness is never
  pre-filled. On photographed charts, boxes keyed by eye: sure reads right 171 of 178 (before: 99 of 127, 27 of the wrong ones a
  figure claimed on an empty box), pre-fills right 76 of 77 (before: 43 of 44). The check with `cells` takes about 15 % longer.
- Core copy updated (was `c964878`, now `73cdaeb`; the grid code the lib copies is unchanged since `ed5c265`): when the right edge of the chart is missing from the picture and its printed
  label column shows whole on the left, the check now reports `chart-cut` naming the right side, if the orientation is proven; it
  named the left one, so the retake hint pointed at the wrong edge. No change on the private regression set.
- Tests: six made-up chart pictures (`tests/fixtures/generated/`), drawn to look like photographed and scanned charts, with their
  boxes' places and stickers. The whole ones pass with the mesh on every box; the one missing its right edge passes with a warning
  naming that side; the one missing its left edge is blocked naming that side; every sure sticker and every pre-fill on them is the
  drawn one.
- The worker's size budget (`npm run check:size`) is raised from 21.5 to 24 kB gzip: the second sticker classifier brings the
  worker to 23,063 B gzip.

## 0.2.0 (2026-12-04)

- The reprocessed picture no longer has fewer pixels than the original anywhere on the grid. A column's width in it was the median of
  the chart's columns, so on a picture taken at an angle the columns nearer the camera were shrunk; it is now the widest column, and
  each line's height the tallest of that line (`scale: 'max'`, the default of `reprocess` and `rectify`). `scale: 'median'` gives the
  former picture, a number from 0 to 1 that quantile (0.95: the 95th percentile). The 4000 px cap stays: `reprocess` returns `capped`,
  the factor it applied (1 when none). The strip around the grid is three columns of the output, as before.
- `finishReprocessed` encodes at quality 0.95 by default: the picture is already one encode away from the original. Over
  `maxBytes` it is encoded once more at 0.85, as before.
- The pure entry exports `validMesh` and `validLattice`, and the codes as frozen lists: `CHECK_CODES`, `MESSAGE_CODES`,
  `PAYLOAD_KINDS`; the `MessageCode` and `Scale` types.

## 0.1.1 (2026-12-04)

- `decodeForCheck` no longer lets the canvas scale a picture to the work size: one browser's scaler put a chart's lines a row off, and a
  good picture was blocked. The picture goes to the worker at its own size (13 megapixels at most, `NATIVE_PIXELS`), or with a long side
  of twice the work size, and the worker shrinks it by area, as a server does. `decodeSize` says which; `nativePixels` sets the limit.
  `workSide` is now the size of the check, not of the pixels returned: give the check the same.

## 0.1.0 (2026-12-04)

First version.

- On the device, before an upload: decoding (orientation tag applied), a check of the picture with its findings and texts in en, fr and
  pt-BR, quarter turns and any other angle, a straightened copy at full resolution and the payload that goes with it.
- A Web Worker, a client with a time limit and a queue, a prebuilt worker for hosts without a bundler.
- `checkPicture`, `outcomeOf`, `pointerOf`: a check in four words (`ok`, `advice`, `blocked`, `not-run`), its codes, and what is recorded
  of it.
- `rasterOf`, `finishReprocessed`, `sha256Of` for a page; `hds-chart-prep/testing`: a drawn chart, and a synthetic picture for each state.
- On a server: payload validators (version 1 is closed), `checkLattice` and `checkMesh` with the files' sha256, `meshAgrees`, and
  `toOriginal`, `boxToOriginal`, `cellBoxInOriginal` from the straightened picture back to the original.
