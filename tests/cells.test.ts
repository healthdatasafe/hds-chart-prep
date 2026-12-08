import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findGrid } from '../src/core/grid.ts';
import { cellMap, locate } from '../src/index.ts';
import { drawChart } from './helpers/draw-chart.ts';
import { fixture, FIXTURES, FLAT, gridOf, privateTest, stickerName, truthOf } from './helpers/decode.ts';

for (const name of FIXTURES) {
  privateTest(`stickers of the truth, at native size: ${name}`, () => {
    const g = findGrid(fixture(name));
    assert.ok(!('refused' in g));
    const map = cellMap(g);
    assert.deepEqual([map.advisory, map.prefill, map.cells.length], [true, 'on', 210]);
    const truth = new Map(truthOf(name).map((t) => [`${t.row}|${t.column - 1}`, stickerName(t.sticker)]));
    let notes = 0; let unsure = 0;
    for (const c of map.cells) {
      const said = truth.get(`${c.row}|${c.col}`); const want = said ?? 'none';
      const sure = c.sticker.colour !== 'unknown' && c.confidence >= 0.8;
      // a box the truth does not list is empty, but may hold a printed or drawn note: taken for a drawing at worst, never pre-filled
      if (said === undefined) { assert.ok(['none', 'unknown', 'white+baby'].includes(stickerName(c.sticker)), `${c.row} ${c.col}`); notes += sure && c.sticker.colour !== 'none' ? 1 : 0; } else if (stickerName(c.sticker) !== said) {
        // a sticker read otherwise is never a sure read
        assert.ok(!sure, `${c.row} ${c.col}: ${stickerName(c.sticker)} for ${said}, ${c.confidence}`); unsure++;
      }
      // a pre-fill is red or green, sure, and right
      const may = ['red', 'green', 'green+baby'].includes(want) && c.confidence >= 0.8;
      assert.equal(c.prefill === undefined ? 'none' : stickerName({ colour: c.prefill.colour, baby: c.prefill.babyHint }), may ? want : 'none');
    }
    assert.ok(notes <= 2, `${notes}`);
    // the stroke-free reader leaves a white whose figure is not like the printed one unsure (3 on the first picture)
    assert.ok(unsure <= 3, `unsure ${unsure}`);
  });
}

privateTest('no pre-fill on a small, a rotated or an unwanted page', () => {
  const g = gridOf(FLAT[0]);
  const pose = { preRotationDeg: 20, source: { width: 1700, height: 1200 }, rotated: { width: g.page.width, height: g.page.height } };
  for (const [options, why] of [[{ pxPerColumnWork: 29 }, 'off-low-resolution'], [{ pose }, 'off-rotated'], [{ prefill: false }, 'off-disabled'], [{ thresholds: { prefillPx: 99 } }, 'off-low-resolution']] as const) {
    const m = cellMap(g, options);
    assert.equal(m.prefill, why);
    assert.ok(m.cells.every((c) => c.prefill === undefined));
  }
});

test('a colour that is not sure is not pre-filled', () => {
  const { image, nodes, squares } = drawChart({ width: 1700 });
  const red = squares.filter((s) => s.colour === 'red').slice(0, 8);
  // part of each square painted over with paper
  for (const s of red) {
    const [x0, y0] = nodes[1 + 2 * s.row][s.col]; const [x1, y1] = nodes[2 + 2 * s.row][s.col + 1];
    for (let y = Math.round(y0 + 0.12 * (y1 - y0)); y < y0 + 0.36 * (y1 - y0); y++) for (let x = Math.round(x0 + 4); x < x1 - 4; x++) image.data.set([250, 249, 246], (y * image.width + x) * 4);
  }
  const g = locate(image);
  assert.ok(!('refused' in g));
  const cells = cellMap(g).cells; let unsure = 0;
  for (const s of red) {
    const c = cells.find((x) => x.row === s.row && x.col === s.col);
    assert.equal(c?.sticker.colour, 'red');
    if (c !== undefined && c.confidence < 0.8) { unsure++; assert.equal(c.prefill, undefined, `${c.confidence}`); }
  }
  assert.ok(unsure >= 4, `${unsure}`);
  assert.deepEqual(cells.find((c) => c.row === 5 && c.col === 1)?.prefill, { colour: 'red' });
});
