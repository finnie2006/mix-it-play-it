/** Room a row's menu needs below its button, px. */
const MENU_HEIGHT = 300;

export type MenuPlace = { right: number; top?: number; bottom?: number };

/** Under an element, right edges lined up; above it when there is no room below. */
export const placeBelow = (element: HTMLElement): MenuPlace => {
  const anchor = element.getBoundingClientRect();
  const right = Math.max(8, window.innerWidth - anchor.right);
  return window.innerHeight - anchor.bottom < MENU_HEIGHT
    ? { right, bottom: window.innerHeight - anchor.top + 4 }
    : { right, top: anchor.bottom + 4 };
};
