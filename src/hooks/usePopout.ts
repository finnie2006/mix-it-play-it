import { useCallback, useEffect, useRef, useState } from 'react';

// style: the interface scale (root font size, see appearanceService)
const ROOT_ATTRIBUTES = ['class', 'lang', 'data-theme', 'data-color-scheme', 'data-accent', 'style'];

const setTitle = (popout: Window, title: string) => {
  popout.document.title = title;
};

/** Gives a window the look of this one: the same styles and colour scheme. */
const dress = (popout: Window) => {
  const { document: doc } = popout;
  for (const el of document.head.querySelectorAll<HTMLElement>('link[rel="stylesheet"], style')) {
    const copy = doc.importNode(el, true);
    if (el instanceof HTMLLinkElement) {
      // The new window has no address of its own: the link has to be complete
      copy.setAttribute('href', el.href);
      copy.removeAttribute('crossorigin');
    }
    doc.head.append(copy);
  }
};

const copyRootAttributes = (popout: Window) => {
  const root = popout.document.documentElement;
  for (const name of ROOT_ATTRIBUTES) {
    const value = document.documentElement.getAttribute(name);
    if (value === null) root.removeAttribute(name);
    else root.setAttribute(name, value);
  }
};

/**
 * A separate window that is part of this page: render into `popout.document.body` with a portal.
 * It closes on Escape, and together with the component that opened it. In the desktop app the
 * main process allows it by name (see setWindowOpenHandler in electron/main.js).
 */
export const usePopout = (name: string, title: string, features: string) => {
  const [popout, setPopout] = useState<Window | null>(null);
  const current = useRef<Window | null>(null);

  useEffect(() => {
    if (!popout) return;
    const done = () => {
      // A field that saves when it loses the focus still gets to do so
      (popout.document.activeElement as HTMLElement | null)?.blur();
      setPopout(null);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) popout.close();
    };
    const close = () => popout.close();
    const observer = new MutationObserver(() => copyRootAttributes(popout));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ROOT_ATTRIBUTES });
    popout.addEventListener('pagehide', done);
    popout.addEventListener('keydown', key);
    window.addEventListener('pagehide', close);
    return () => {
      observer.disconnect();
      popout.removeEventListener('pagehide', done);
      popout.removeEventListener('keydown', key);
      window.removeEventListener('pagehide', close);
      popout.close();
      if (current.current === popout) current.current = null;
    };
  }, [popout]);

  useEffect(() => {
    if (popout) setTitle(popout, title);
  }, [popout, title]);

  /** Opens the window, or brings it to the front. False: it was refused. */
  const open = useCallback(() => {
    if (current.current && !current.current.closed) {
      current.current.focus();
      return true;
    }
    const opened = window.open('about:blank', name, features);
    if (!opened) return false;
    dress(opened);
    copyRootAttributes(opened);
    current.current = opened;
    setPopout(opened);
    return true;
  }, [name, features]);

  return { popout, open };
};
