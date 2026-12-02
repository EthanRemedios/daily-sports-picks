import { DIGITS, PixelGrid } from './pixel';
import type { RoundId } from './shared/catalog';

/**
 * Each round is drawn as the surface its sport is played on, seen from above
 * and rasterized onto a 48×24 pixel grid: ice with its red and blue lines,
 * hardwood with the arc and the key, turf with yard lines and numbers.
 * No league or team marks are used.
 */

const W = 48;
const H = 24;

const RED = '#e5334b';
const BLUE = '#2f6fdd';
const WOOD_LINE = '#7a4319';
const WOOD_SHADE = '#dba24f';
const CHALK = '#ffffff';
const ICE = '#dff3ff';
const WOOD = '#f0b866';
const TURF = '#2fae58';

function rink(): PixelGrid {
  const grid = new PixelGrid(W, H);
  grid.fill(25, 0, 2, H, BLUE); // blue line
  grid.ring(38.5, 11.5, 6, BLUE); // centre-ice circle
  grid.fill(38, 0, 2, H, RED); // red line
  grid.fill(38, 11, 2, 2, BLUE); // centre dot
  for (const [x, y] of [
    [30, 4],
    [30, 18],
    [46, 4],
    [46, 18],
  ] as const) {
    grid.fill(x, y, 2, 2, RED); // face-off dots
  }
  return grid;
}

function court(): PixelGrid {
  const grid = new PixelGrid(W, H);
  // three-point line: an arc around the hoop, straight along the sidelines
  grid.ring(44.5, 11.5, 10.5, WOOD_LINE, (x) => x <= 40);
  grid.fill(40, 1, 8, 1, WOOD_LINE).fill(40, 22, 8, 1, WOOD_LINE);
  // the key, shaded, with the free-throw circle
  grid.fill(35, 8, 13, 8, WOOD_SHADE);
  grid.box(35, 7, 13, 10, WOOD_LINE);
  grid.ring(35, 11.5, 4, WOOD_LINE, (x) => x <= 35);
  // backboard and rim
  grid.fill(46, 9, 1, 6, WOOD_LINE);
  grid.box(43, 10, 3, 4, WOOD_LINE);
  return grid;
}

function field(): PixelGrid {
  const grid = new PixelGrid(W, H);
  const lines = [27, 32, 37, 42, 47];
  for (const x of lines) grid.fill(x, 0, 1, H, CHALK);
  // sideline ticks at every yard, one pair of hash marks between each pair of lines
  for (let x = 28; x < W; x += 1) if (!lines.includes(x)) grid.set(x, H - 1, CHALK);
  for (const x of [29, 34, 39, 44]) grid.fill(x, 11, 2, 1, CHALK).fill(x, 16, 2, 1, CHALK);
  // the 50, straddling its line
  grid.stamp(DIGITS['5']!, 33, 3, CHALK).stamp(DIGITS['0']!, 39, 3, CHALK);
  return grid;
}

function mixed(): PixelGrid {
  const grid = new PixelGrid(W, H);
  // ice
  grid.fill(30, 0, 6, H, ICE);
  grid.ring(32.5, 11.5, 2.5, BLUE);
  grid.fill(32, 0, 2, H, RED);
  // hardwood
  grid.fill(36, 0, 6, H, WOOD);
  grid.fill(37, 13, 4, 11, WOOD_SHADE);
  grid.fill(37, 13, 1, 11, WOOD_LINE).fill(40, 13, 1, 11, WOOD_LINE).fill(37, 13, 4, 1, WOOD_LINE);
  grid.fill(38, 10, 2, 1, WOOD_LINE).set(37, 11, WOOD_LINE).set(40, 11, WOOD_LINE).set(37, 12, WOOD_LINE).set(40, 12, WOOD_LINE);
  // turf
  grid.fill(42, 0, 6, H, TURF);
  grid.fill(44, 0, 1, H, CHALK).fill(47, 0, 1, H, CHALK);
  grid.fill(45, 8, 1, 2, CHALK).fill(46, 14, 1, 2, CHALK);
  return grid;
}

const DRAW: Record<RoundId, () => PixelGrid> = { nhl: rink, nba: court, nfl: field, mixed };

export function surfaceArt(round: RoundId): SVGElement {
  return DRAW[round]().toSvg('art');
}
