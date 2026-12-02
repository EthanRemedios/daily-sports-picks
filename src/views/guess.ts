import { h } from '../dom';
import { searchNames } from '../modes/mystery';
import { showName } from './round';

export interface GuessBoxOptions {
  /** Unique on the page; the input gets this id. */
  id: string;
  label: string;
  /** Every name that can be chosen. The index of a name is what `pick` receives. */
  names: readonly string[];
  /** Names that can no longer be chosen. */
  taken?: (name: string) => boolean;
  pick(index: number, name: string): void;
  /** Shown when nothing matches what was typed. */
  none?: string;
}

/**
 * A name field with a short list of matches under it. Nothing is chosen by
 * typing alone: a name has to be tapped, or Enter pressed when one is left.
 */
export function guessBox(options: GuessBoxOptions): HTMLElement {
  const entries = options.names.map((name, index) => ({ name, index }));
  const listId = `${options.id}-suggestions`;
  const list = h('ul', { class: 'suggest', id: listId });
  const input = h('input', {
    class: 'guess__input',
    type: 'text',
    id: options.id,
    'data-guess': true,
    autocomplete: 'off',
    autocapitalize: 'words',
    autocorrect: 'off',
    spellcheck: 'false',
    enterkeyhint: 'search',
    placeholder: 'Type a name',
    'aria-controls': listId,
  });
  const fill = (): void => {
    const matches = searchNames(entries, input.value);
    list.replaceChildren(
      ...matches.map((entry) =>
        h(
          'li',
          {},
          h(
            'button',
            { class: 'suggest__name', type: 'button', 'data-suggest': entry.index, ...(options.taken?.(entry.name) ? { disabled: true } : {}), onclick: () => options.pick(entry.index, entry.name) },
            showName(entry.name),
          ),
        ),
      ),
    );
    list.classList.toggle('is-empty', matches.length === 0 && input.value.trim().length >= 2);
  };
  input.addEventListener('input', fill);
  input.addEventListener('keydown', (event) => {
    const open = [...list.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const first = open[0];
    if (!first || (event.key !== 'Enter' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    // An answer cannot be taken back, so Enter only answers when one name is left. With several, it moves to the list.
    if (event.key === 'Enter' && open.length === 1) first.click();
    else first.focus();
  });
  return h('div', { class: 'guess' }, h('label', { class: 'guess__label', for: options.id }, options.label), input, list, h('p', { class: 'guess__none' }, options.none ?? 'No player by that name in this game.'));
}
