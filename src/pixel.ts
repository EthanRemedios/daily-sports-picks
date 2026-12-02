import { s } from './dom';

/**
 * Pixel art without image files. A sprite is a few rows of characters; a
 * surface is a grid that shapes are rasterized onto. Both come out as an SVG
 * made of whole-pixel rectangles with crisp edges, so they stay sharp at any
 * size and need no network request.
 */

export type Palette = Record<string, string>;

/** Shared colors for sprites. Letters are the characters used in sprite rows. */
export const INK: Palette = {
  k: '#17132e',
  w: '#ffffff',
  g: '#aab4e8',
  d: '#4a5285',
  y: '#ffcf3f',
  Y: '#d99a1c',
  o: '#ff8a3c',
  r: '#e5334b',
  b: '#2f6fdd',
  c: '#3fd6ff',
  p: '#a77bff',
  P: '#6d48c9',
  m: '#ff5fa8',
  M: '#c23a80',
  G: '#3fdc7d',
  n: '#7a4319',
};

function rects(cellAt: (x: number, y: number) => string | null, width: number, height: number): SVGElement[] {
  const out: SVGElement[] = [];
  for (let y = 0; y < height; y += 1) {
    let x = 0;
    while (x < width) {
      const fill = cellAt(x, y);
      if (!fill) {
        x += 1;
        continue;
      }
      let run = 1;
      while (x + run < width && cellAt(x + run, y) === fill) run += 1;
      out.push(s('rect', { x, y, width: run, height: 1, fill }));
      x += run;
    }
  }
  return out;
}

export interface SpriteOptions {
  /** Screen pixels per sprite pixel. */
  scale?: number;
  className?: string;
}

/** Draw a sprite from rows of palette letters. "." is transparent. */
export function sprite(rows: readonly string[], palette: Palette = INK, options: SpriteOptions = {}): SVGElement {
  const height = rows.length;
  const width = Math.max(...rows.map((row) => row.length));
  const scale = options.scale ?? 3;
  const cellAt = (x: number, y: number): string | null => {
    const letter = rows[y]?.[x];
    return letter && letter !== '.' && letter !== ' ' ? (palette[letter] ?? null) : null;
  };
  return s(
    'svg',
    {
      class: options.className ? `sprite ${options.className}` : 'sprite',
      viewBox: `0 0 ${width} ${height}`,
      width: width * scale,
      height: height * scale,
      'shape-rendering': 'crispEdges',
      'aria-hidden': 'true',
      focusable: 'false',
    },
    ...rects(cellAt, width, height),
  );
}

/** A grid to rasterize lines, boxes and circles onto, one cell per pixel. */
export class PixelGrid {
  private readonly cells: Array<string | null>;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.cells = Array<string | null>(width * height).fill(null);
  }

  set(x: number, y: number, fill: string): this {
    const px = Math.round(x);
    const py = Math.round(y);
    if (px >= 0 && py >= 0 && px < this.width && py < this.height) this.cells[py * this.width + px] = fill;
    return this;
  }

  get(x: number, y: number): string | null {
    return x >= 0 && y >= 0 && x < this.width && y < this.height ? (this.cells[y * this.width + x] ?? null) : null;
  }

  fill(x: number, y: number, width: number, height: number, fill: string): this {
    for (let dy = 0; dy < height; dy += 1) for (let dx = 0; dx < width; dx += 1) this.set(x + dx, y + dy, fill);
    return this;
  }

  box(x: number, y: number, width: number, height: number, fill: string): this {
    this.fill(x, y, width, 1, fill).fill(x, y + height - 1, width, 1, fill);
    return this.fill(x, y, 1, height, fill).fill(x + width - 1, y, 1, height, fill);
  }

  /** A one-pixel ring. `keep` can drop part of it (to draw an arc). */
  ring(cx: number, cy: number, radius: number, fill: string, keep: (x: number, y: number) => boolean = () => true): this {
    const steps = Math.ceil(radius * 8);
    for (let i = 0; i < steps; i += 1) {
      const angle = (i / steps) * Math.PI * 2;
      const x = Math.round(cx + Math.cos(angle) * radius);
      const y = Math.round(cy + Math.sin(angle) * radius);
      if (keep(x, y)) this.set(x, y, fill);
    }
    return this;
  }

  /** Stamp rows of letters (a small bitmap) at a position, optionally turned upside down. */
  stamp(rows: readonly string[], x: number, y: number, fill: string, flipped = false): this {
    const source = flipped ? [...rows].reverse().map((row) => [...row].reverse().join('')) : rows;
    source.forEach((row, dy) => {
      [...row].forEach((letter, dx) => {
        if (letter !== '.') this.set(x + dx, y + dy, fill);
      });
    });
    return this;
  }

  toSvg(className: string): SVGElement {
    return s(
      'svg',
      {
        class: className,
        viewBox: `0 0 ${this.width} ${this.height}`,
        preserveAspectRatio: 'xMaxYMid slice',
        'shape-rendering': 'crispEdges',
        'aria-hidden': 'true',
        focusable: 'false',
      },
      ...rects((x, y) => this.get(x, y), this.width, this.height),
    );
  }
}

/** 3×5 digits, for yard numbers and scoreboards. */
export const DIGITS: Record<string, readonly string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '###', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '..#', '..#', '..#'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
};
