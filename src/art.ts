import { s } from './dom';
import type { RoundId } from './shared/catalog';

/**
 * Each round is drawn as the surface its sport is played on, seen from above:
 * ice with its red and blue lines, hardwood with the arc and the key, turf
 * with yard lines and hash marks. No league or team marks are used.
 *
 * Colors come from the stylesheet (classes below), so the drawings carry no
 * inline styles and work under a strict content-security policy.
 */

const BOX = '0 0 200 100';

function frame(...children: SVGElement[]): SVGElement {
  return s(
    'svg',
    { class: 'art', viewBox: BOX, preserveAspectRatio: 'xMaxYMid slice', 'aria-hidden': 'true', focusable: 'false' },
    ...children,
  );
}

function rink(): SVGElement {
  return frame(
    s('line', { class: 'art-blue', x1: 88, y1: 0, x2: 88, y2: 100, 'stroke-width': 5 }),
    s('line', { class: 'art-red', x1: 150, y1: 0, x2: 150, y2: 100, 'stroke-width': 5 }),
    s('circle', { class: 'art-blue', cx: 150, cy: 50, r: 25, 'stroke-width': 2.5, fill: 'none' }),
    s('circle', { class: 'art-blue-fill', cx: 150, cy: 50, r: 3.5 }),
    s('circle', { class: 'art-red-fill', cx: 108, cy: 24, r: 4 }),
    s('circle', { class: 'art-red-fill', cx: 108, cy: 76, r: 4 }),
    s('circle', { class: 'art-red-fill', cx: 192, cy: 24, r: 4 }),
    s('circle', { class: 'art-red-fill', cx: 192, cy: 76, r: 4 }),
  );
}

function court(): SVGElement {
  return frame(
    // three-point line: straight in the corners, an arc around the hoop
    s('path', { class: 'art-line', d: 'M200,7 L164.7,7 A48,48 0 0 0 164.7,93 L200,93', 'stroke-width': 2.5, fill: 'none' }),
    // the key and the free-throw circle
    s('rect', { class: 'art-line art-key', x: 141, y: 31, width: 59, height: 38, 'stroke-width': 2.5 }),
    s('circle', { class: 'art-line', cx: 141, cy: 50, r: 19, 'stroke-width': 2.5, fill: 'none' }),
    // backboard and rim
    s('line', { class: 'art-line', x1: 192, y1: 41, x2: 192, y2: 59, 'stroke-width': 3 }),
    s('circle', { class: 'art-line', cx: 186.5, cy: 50, r: 4.5, 'stroke-width': 2, fill: 'none' }),
  );
}

function field(): SVGElement {
  const parts: SVGElement[] = [];
  const yardLines = [92, 114, 136, 158, 180];
  for (const x of yardLines) {
    parts.push(s('line', { class: 'art-line', x1: x, y1: 0, x2: x, y2: 100, 'stroke-width': 2 }));
  }
  // hash marks: one tick per yard, in two rows, plus the sideline ticks
  for (let x = 96.4; x < 200; x += 4.4) {
    if (yardLines.some((line) => Math.abs(line - x) < 1)) continue;
    for (const [y1, y2] of [
      [0, 4],
      [37, 42],
      [58, 63],
      [96, 100],
    ] as const) {
      parts.push(s('line', { class: 'art-line', x1: x, y1, x2: x, y2, 'stroke-width': 1 }));
    }
  }
  const numbers: Array<[number, string]> = [
    [114, '40'],
    [136, '50'],
    [158, '40'],
  ];
  for (const [x, label] of numbers) {
    parts.push(s('text', { class: 'art-number', x, y: 24, 'text-anchor': 'middle' }, label));
    parts.push(s('text', { class: 'art-number', x, y: 76, 'text-anchor': 'middle', transform: `rotate(180 ${x} 80.5)` }, label));
  }
  return frame(...parts);
}

function mixed(): SVGElement {
  return frame(
    // ice
    s('rect', { class: 'art-ice', x: 86, y: 0, width: 38, height: 100 }),
    s('line', { class: 'art-red', x1: 105, y1: 0, x2: 105, y2: 100, 'stroke-width': 4 }),
    s('circle', { class: 'art-blue', cx: 105, cy: 50, r: 13, 'stroke-width': 2.5, fill: 'none' }),
    // hardwood
    s('rect', { class: 'art-wood', x: 124, y: 0, width: 38, height: 100 }),
    s('path', { class: 'art-wood-line', d: 'M130,100 L130,62 A13,13 0 0 1 156,62 L156,100', 'stroke-width': 2.5, fill: 'none' }),
    s('circle', { class: 'art-wood-line', cx: 143, cy: 86, r: 4, 'stroke-width': 2, fill: 'none' }),
    // turf
    s('rect', { class: 'art-turf', x: 162, y: 0, width: 38, height: 100 }),
    s('line', { class: 'art-turf-line', x1: 172, y1: 0, x2: 172, y2: 100, 'stroke-width': 2 }),
    s('line', { class: 'art-turf-line', x1: 190, y1: 0, x2: 190, y2: 100, 'stroke-width': 2 }),
    ...[176.5, 181, 185.5].flatMap((x) => [
      s('line', { class: 'art-turf-line', x1: x, y1: 37, x2: x, y2: 42, 'stroke-width': 1 }),
      s('line', { class: 'art-turf-line', x1: x, y1: 58, x2: x, y2: 63, 'stroke-width': 1 }),
    ]),
  );
}

const DRAW: Record<RoundId, () => SVGElement> = { nhl: rink, nba: court, nfl: field, mixed };

export function surfaceArt(round: RoundId): SVGElement {
  return DRAW[round]();
}
