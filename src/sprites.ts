import { h } from './dom';
import { INK, sprite, type SpriteOptions } from './pixel';

/**
 * Every sprite in the game, drawn here by hand as rows of palette letters
 * (see INK in pixel.ts). No image files, no outside artwork.
 */

const SPRITES = {
  check: [
    '.......kk',
    '......kkk',
    'kk...kkk.',
    'kkk.kkk..',
    '.kkkkk...',
    '..kkk....',
    '...k.....',
  ],
  cross: [
    'kk...kk',
    'kkk.kkk',
    '.kkkkk.',
    '..kkk..',
    '.kkkkk.',
    'kkk.kkk',
    'kk...kk',
  ],
  up: [
    '...k...',
    '..kkk..',
    '.kkkkk.',
    'kkkkkkk',
    '..kkk..',
    '..kkk..',
    '..kkk..',
  ],
  down: [
    '..kkk..',
    '..kkk..',
    '..kkk..',
    'kkkkkkk',
    '.kkkkk.',
    '..kkk..',
    '...k...',
  ],
  back: [
    '...kk',
    '..kk.',
    '.kk..',
    'kk...',
    '.kk..',
    '..kk.',
    '...kk',
  ],
  flame: [
    '.....oo.....',
    '....ooo.....',
    '....oooo....',
    '...ooooo.o..',
    '..oooyoooo..',
    '..ooyyyooo..',
    '.oooyyyyooo.',
    '.ooyyyyyyoo.',
    '.ooyywwyyoo.',
    '.ooyywwyyoo.',
    '..ooywwyoo..',
    '...oooooo...',
  ],
  flameB: [
    '......o.....',
    '.....ooo....',
    '..o.oooo....',
    '..ooooooo...',
    '..ooooyooo..',
    '.oooyyyooo..',
    '.ooyyyyyooo.',
    '.ooyyyyyyoo.',
    '.ooyywwyyoo.',
    '.ooyywwyyoo.',
    '..ooywwyoo..',
    '...oooooo...',
  ],
  clock: [
    '....kkkk....',
    '.....kk.....',
    '...kkkkkk...',
    '..kccccccck.',
    '.kccckccccck',
    '.kccckccccck',
    '.kccckccccck',
    '.kccckkkccck',
    '.kcccccccck.',
    '.kcccccccck.',
    '..kccccccck.',
    '...kkkkkkk..',
  ],
  mystery: [
    '..kkkkkkkk..',
    '.kppppppppk.',
    '.kppwwwwppk.',
    '.kpwwppwwpk.',
    '.kppppwwppk.',
    '.kpppwwpppk.',
    '.kpppwwpppk.',
    '.kppppppppk.',
    '.kpppwwpppk.',
    '.kpppwwpppk.',
    '.kppppppppk.',
    '..kkkkkkkk..',
  ],
  mask: [
    '..............',
    '..kkkk..kkkk..',
    '.kmmmmkkmmmmk.',
    'kmmmmmmmmmmmmk',
    'kmmwwwmmwwwmmk',
    'kmmwkwmmwkwmmk',
    'kmmwwwmmwwwmmk',
    '.kmmmmmmmmmmk.',
    '..kmmmkkmmmk..',
    '...kkk..kkk...',
  ],
  trophy: [
    '..kkkkkkkk..',
    'kkkyyyyyykkk',
    'k.kyyyyyyk.k',
    'k.kyywyyyk.k',
    'kkkyywyyykkk',
    '..kyyyyyyk..',
    '...kyyyyk...',
    '....kyyk....',
    '....kyyk....',
    '...kkyykk...',
    '..kyyyyyyk..',
    '..kkkkkkkk..',
  ],
  star: [
    '....k....',
    '...kyk...',
    '...kyk...',
    'kkkkyykkk',
    '.kyyyyyk.',
    '..kyyyk..',
    '.kyykyyk.',
    '.kyk.kyk.',
    '.kk...kk.',
  ],
  lock: [
    '..kkkk..',
    '.kk..kk.',
    '.k....k.',
    'kkkkkkkk',
    'kyyyyyyk',
    'kyykkyyk',
    'kyykkyyk',
    'kyyyyyyk',
    'kkkkkkkk',
  ],
} as const;

export type SpriteName = keyof typeof SPRITES;

export function icon(name: SpriteName, options: SpriteOptions = {}): SVGElement {
  return sprite(SPRITES[name], INK, { scale: 2, ...options, className: `icon icon--${name}${options.className ? ` ${options.className}` : ''}` });
}

/** A marker that takes the color of the text around it (check, cross, arrows). */
export function mark(name: 'check' | 'cross' | 'up' | 'down' | 'back', scale = 2): SVGElement {
  return sprite(SPRITES[name], { k: 'currentColor' }, { scale, className: `icon icon--${name}` });
}

/** Two frames that swap on a slow beat. The stylesheet stops the swap when motion is reduced. */
export function flicker(scale = 3): HTMLElement {
  return h(
    'span',
    { class: 'frames', 'aria-hidden': 'true' },
    sprite(SPRITES.flame, INK, { scale, className: 'frame frame--a' }),
    sprite(SPRITES.flameB, INK, { scale, className: 'frame frame--b' }),
  );
}

export const SPRITE_NAMES = Object.keys(SPRITES) as SpriteName[];
