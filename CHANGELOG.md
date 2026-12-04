# Changelog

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
