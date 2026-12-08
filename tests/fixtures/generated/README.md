# Made-up chart pictures

Six pictures of a made-up chart, each with the boxes' places (`.truth.json`). Every value on them (codes, stickers,
dates) is invented from a seed by a chart generator; no person's chart or value is in them, and no printed form is copied: the row
labels read only `Row 1` to `Row 6`. The pictures are drawn to look like photographed and scanned charts (line contrast, week lines,
box and sticker sizes, paper grain, pen colours), with nothing printed left of column 1.

| File | What | Pixels |
|---|---|---|
| `chart-01-scan-whole.jpg` | scan, whole, 35 × 6 | 1700 × 1120 |
| `chart-02-photo-uneven-light.jpg` | photo, whole, uneven light | 1700 × 1275 |
| `chart-03-photo-cut-right.jpg` | photo cut on the right: 29 columns whole | 1700 × 1573 |
| `chart-04-photo-cut-left.jpg` | photo cut on the left | 1700 × 1564 |
| `chart-05-scan-stickers-red-ink.jpg` | scan, whole, stickers and red ink | 1700 × 1114 |
| `chart-06-photo-turned-90.jpg` | photo, whole, pixels turned 90° clockwise, no orientation tag | 975 × 1300 |

`.truth.json`: per box `row` (from 0), `column` (from 1), `bbox` (the box's x and y of its upper-left corner, then its size across and down, as percent of the picture), `inside` (the
share of the box inside the picture) and `sticker`.

The handwriting is drawn with fonts under the SIL Open Font License 1.1, from google/fonts at commit
`4662aa00aa3cbe69de11428b65ead922c2ab9683`: Caveat, Patrick Hand, Kalam and Indie Flower (`ofl/caveat`, `ofl/patrickhand`, `ofl/kalam`,
`ofl/indieflower`, each with its `OFL.txt`). No font file is in this repo: the pictures are rendered output. The printed numbers and
labels use the system sans-serif.

The files are pinned by their SHA-256 in `../MANIFEST.json`; they are not regenerated in CI (the encoder's bytes depend on the browser
that drew them).
