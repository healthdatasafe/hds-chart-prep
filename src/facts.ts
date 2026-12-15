/** What a report says of a located grid. Apart from report.ts, so that a page that only shows reports does not load the geometry. */
import type { Grid } from './core/grid.ts';
import { pictureSide, pitchOf, searchedSize, skewOf } from './geometry.ts';
import type { Pose, Size } from './geometry.ts';
import type { GridFacts } from './report.ts';

export function gridFacts (grid: Grid, picture: Size, pose?: Pose): GridFacts {
  const work = pitchOf(grid).col; const size = pose?.source ?? searchedSize(grid);
  return {
    turns: grid.turns,
    cols: grid.cols,
    rows: grid.rows,
    ...(grid.covered === undefined ? {} : { covered: grid.covered }),
    quality: grid.quality,
    pxPerColumn: work * Math.max(picture.width, picture.height) / Math.max(size.width, size.height),
    pxPerColumnWork: work,
    tiltDeg: skewOf(grid).tilt - (pose?.preRotationDeg ?? 0),
    right: pictureSide(grid, 'right', pose),
    bottom: pictureSide(grid, 'bottom', pose),
    ...(pose === undefined ? {} : { preRotationDeg: pose.preRotationDeg })
  };
}
