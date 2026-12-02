import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const MARGIN = 8;

/** A menu or small panel at a point on the screen, kept inside the window. Closes on Escape or a click elsewhere. */
export const Popup: React.FC<{ x: number; y: number; onClose: () => void; className?: string; label: string; children: React.ReactNode }> = ({ x, y, onClose, className = '', label, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    setPlace({
      left: Math.max(MARGIN, Math.min(x, window.innerWidth - box.width - MARGIN)),
      top: Math.max(MARGIN, Math.min(y, window.innerHeight - box.height - MARGIN)),
    });
  }, [x, y]);

  useEffect(() => {
    const down = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    // Before anything else hears it: Escape closes the menu only
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      style={place}
      className={`fixed z-50 max-h-[80vh] overflow-y-auto rounded-md border border-rule-2 bg-paper-2 p-1 text-sm text-ink ${className}`}
    >
      {children}
    </div>,
    document.body,
  );
};

export const MenuItem: React.FC<{ icon?: React.ReactNode; hint?: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }> = ({ icon, hint, disabled, onClick, children }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-ink-2 hover:bg-raise-2 hover:text-ink focus-visible:bg-raise-2 disabled:pointer-events-none disabled:opacity-40"
  >
    <span className="flex w-4 shrink-0 justify-center text-muted">{icon}</span>
    <span className="min-w-0 flex-1 truncate">{children}</span>
    {hint && <span className="pl-4 text-xs text-muted">{hint}</span>}
  </button>
);
