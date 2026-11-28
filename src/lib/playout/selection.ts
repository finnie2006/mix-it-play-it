/**
 * Multi-select for a list (the library): click selects one row, Ctrl/Cmd+click adds or
 * removes a row, Shift+click selects the range from the last clicked row.
 */
export interface ListSelection {
  keys: ReadonlySet<string>;
  /** The row a Shift+click range starts from. */
  anchor: string | null;
}

export const EMPTY_SELECTION: ListSelection = { keys: new Set(), anchor: null };

export function clickSelection(
  current: ListSelection,
  key: string,
  order: readonly string[],
  modifiers: { toggle: boolean; range: boolean },
): ListSelection {
  if (modifiers.range && current.anchor !== null) {
    const from = order.indexOf(current.anchor);
    const to = order.indexOf(key);
    if (from >= 0 && to >= 0) {
      const range = order.slice(Math.min(from, to), Math.max(from, to) + 1);
      // Ctrl+Shift adds the range to what was selected; Shift alone replaces it
      const keys = new Set(modifiers.toggle ? [...current.keys, ...range] : range);
      return { keys, anchor: current.anchor };
    }
  }
  if (modifiers.toggle) {
    const keys = new Set(current.keys);
    if (keys.has(key)) keys.delete(key);
    else keys.add(key);
    return { keys, anchor: key };
  }
  return { keys: new Set([key]), anchor: key };
}

/**
 * What a drag starting on a row carries: the whole selection (in list order) when the row
 * is part of it, otherwise just that row.
 */
export function dragKeys(selection: ListSelection, key: string, order: readonly string[]): string[] {
  if (!selection.keys.has(key) || selection.keys.size < 2) return [key];
  return order.filter(k => selection.keys.has(k));
}
