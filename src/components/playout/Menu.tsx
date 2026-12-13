import React, { useEffect, useRef } from 'react';
import type { MenuPlace } from './menuPlace';

/** A row's actions: opens from the ⋯ button or a right click; arrow keys move, Escape closes. */
export const RowMenu: React.FC<{ place: MenuPlace; label: string; onClose: () => void; children: React.ReactNode }> = ({ place, label, onClose, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const items = () => Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
    items()[0]?.focus();
    const outside = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      // A menu button toggles on its own click
      if (!ref.current?.contains(target) && !target.closest?.('[aria-haspopup="menu"]')) onClose();
    };
    // It stays where it opened: scrolling or resizing would leave it beside its row
    const away = (event: Event) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    // On the next tick, so the click that opened the menu does not close it
    const timer = setTimeout(() => document.addEventListener('pointerdown', outside));
    window.addEventListener('scroll', away, true);
    window.addEventListener('resize', onClose);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('scroll', away, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      className="fixed z-50 w-60 rounded-md border border-rule-2 bg-paper-2 py-1 text-sm shadow-lg"
      style={place}
      // Not a drag handle for the playlist row
      draggable
      onDragStart={event => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onKeyDown={event => {
        const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
        const at = items.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === 'Escape' || event.key === 'Tab') onClose();
        else if (event.key === 'ArrowDown') items[(at + 1) % items.length]?.focus();
        else if (event.key === 'ArrowUp') items[(at - 1 + items.length) % items.length]?.focus();
        else return;
        event.preventDefault();
      }}
      onClick={event => {
        event.stopPropagation();
        // A choice closes the menu
        if ((event.target as HTMLElement).closest('[role="menuitem"]')) onClose();
      }}
    >
      {children}
    </div>
  );
};

export const MenuItem: React.FC<{ icon: React.ReactNode; disabled?: boolean; danger?: boolean; onSelect: () => void; children: React.ReactNode }> = ({
  icon, disabled, danger, onSelect, children,
}) => (
  <button
    type="button"
    role="menuitem"
    disabled={disabled}
    onClick={onSelect}
    className={`flex min-h-9 w-full items-center gap-2 px-3 text-left hover:bg-raise-2 focus-visible:bg-raise-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40 ${danger ? 'text-bad' : 'text-ink'}`}
  >
    <span className="shrink-0 text-muted">{icon}</span>
    <span className="truncate">{children}</span>
  </button>
);
