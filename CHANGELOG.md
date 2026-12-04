# Changelog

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
