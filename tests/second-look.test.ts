/** A near-miss `no-grid` gets one more look at a slightly larger copy before the picture is blocked (bench chart-v1-03, 0.3.1). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NEAR_GRID_QUALITY, SECOND_LOOK, secondLook } from '../src/check.ts';
import type { Grid, GridRefusal } from '../src/core/grid.ts';
import type { Raster } from '../src/core/raster.ts';

const raster = (width: number, height: number): Raster => ({ width, height, channels: 4, data: new Uint8Array(width * height * 4) });
const grid = { quality: 0.74 } as unknown as Grid;
const refused = (refusedAs: GridRefusal['refused'], quality?: number): GridRefusal => ({ refused: refusedAs, detail: 'x', ...(quality === undefined ? {} : { quality }) });

test('a near miss (0.70 to 0.72) is searched once more, at SECOND_LOOK times the work side, and its grid kept', () => {
  const seen: number[] = [];
  const got = secondLook(raster(2600, 1950), refused('no-grid', 0.72 - 0.0001), 1700, (r) => { seen.push(Math.max(r.width, r.height)); return grid; });
  assert.equal(got, grid);
  assert.deepEqual(seen, [Math.round(1700 * SECOND_LOOK)]);
  assert.equal(secondLook(raster(2600, 1950), refused('no-grid', NEAR_GRID_QUALITY), 1700, () => grid), grid, 'the bar itself is a near miss');
});

test('refused again: null, the first refusal stands', () => {
  assert.equal(secondLook(raster(2600, 1950), refused('no-grid', 0.71), 1700, () => refused('no-grid', 0.71)), null);
});

test('no second look: a far miss, no quality, a partial grid, a grid, a picture no larger than the work side, workSide 0', () => {
  let calls = 0;
  const search = (): Grid => { calls++; return grid; };
  assert.equal(secondLook(raster(2600, 1950), refused('no-grid', 0.5), 1700, search), null);
  assert.equal(secondLook(raster(2600, 1950), refused('no-grid'), 1700, search), null);
  assert.equal(secondLook(raster(2600, 1950), refused('partial-grid', 0.71), 1700, search), null);
  assert.equal(secondLook(raster(2600, 1950), grid, 1700, search), null);
  assert.equal(secondLook(raster(1700, 1200), refused('no-grid', 0.71), 1700, search), null);
  assert.equal(secondLook(raster(2600, 1950), refused('no-grid', 0.71), 0, search), null);
  assert.equal(calls, 0);
});
