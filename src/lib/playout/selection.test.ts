import { describe, expect, it } from 'vitest';
import { clickSelection, dragKeys, EMPTY_SELECTION } from './selection';

const order = ['a', 'b', 'c', 'd', 'e'];
const plain = { toggle: false, range: false };
const ctrl = { toggle: true, range: false };
const shift = { toggle: false, range: true };

describe('library selection', () => {
  it('click selects one, Ctrl+click adds and removes', () => {
    let s = clickSelection(EMPTY_SELECTION, 'b', order, plain);
    s = clickSelection(s, 'd', order, ctrl);
    expect([...s.keys]).toEqual(['b', 'd']);
    s = clickSelection(s, 'b', order, ctrl);
    expect([...s.keys]).toEqual(['d']);
    expect([...clickSelection(s, 'a', order, plain).keys]).toEqual(['a']);
  });

  it('Shift+click selects the range from the last click, either way', () => {
    const s = clickSelection(EMPTY_SELECTION, 'd', order, plain);
    expect([...clickSelection(s, 'b', order, shift).keys]).toEqual(['b', 'c', 'd']);
    const withCtrl = clickSelection(clickSelection(s, 'a', order, ctrl), 'b', order, { toggle: true, range: true });
    expect([...withCtrl.keys].sort()).toEqual(['a', 'b', 'd']);
  });

  it('drags the selection in list order, or only the row outside it', () => {
    const s = clickSelection(clickSelection(EMPTY_SELECTION, 'd', order, plain), 'a', order, ctrl);
    expect(dragKeys(s, 'd', order)).toEqual(['a', 'd']);
    expect(dragKeys(s, 'c', order)).toEqual(['c']);
  });
});
