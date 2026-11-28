import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, LayoutDashboard, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { PlayoutLayout } from './layout';

const CARTWALL_PLACES: Array<[PlayoutLayout['cartwall'], string]> = [
  ['bottom', 'Full width'],
  ['under-left', 'Under left'],
  ['under-right', 'Under right'],
  ['right', 'Right side'],
  ['hidden', 'Hidden'],
];

/** Arrange the playout tab: cartwall position, panel order. Sizes are set by dragging the dividers. */
export const LayoutMenu: React.FC<{
  layout: PlayoutLayout;
  onChange: (change: Partial<PlayoutLayout>) => void;
  onReset: () => void;
}> = ({ layout, onChange, onReset }) => {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  // Close on a click elsewhere or Escape
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <Button
        variant="outline"
        className="gap-2 border-rule bg-paper-2 text-ink hover:bg-raise hover:text-ink"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <LayoutDashboard size={16} /> Layout
      </Button>
      {open && (
        <div
          role="dialog"
          aria-label="Layout"
          className="absolute right-0 top-full z-50 mt-2 w-72 space-y-4 rounded-lg border border-rule bg-paper-2 p-4 text-ink shadow-xl"
        >
          <div className="space-y-2">
            <div className="text-sm font-semibold">Cartwall</div>
            <div className="grid grid-cols-2 gap-0.5 rounded-md border border-rule bg-raise p-0.5" role="radiogroup" aria-label="Cartwall position">
              {CARTWALL_PLACES.map(([place, label]) => (
                <button
                  key={place}
                  type="button"
                  role="radio"
                  aria-checked={layout.cartwall === place}
                  onClick={() => onChange({ cartwall: place, cartwallSize: null })}
                  className={`rounded px-2 py-1 text-sm ${place === 'hidden' ? 'col-span-2' : ''} ${layout.cartwall === place ? 'bg-primary text-on-fill' : 'text-ink-2 hover:text-ink'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {layout.cartwall === 'hidden' && (
              <p className="text-xs text-muted">Carts keep working: hotkeys stay off while the cartwall is hidden, fader stop still works.</p>
            )}
          </div>

          <button
            type="button"
            onClick={() => onChange({ libraryFirst: !layout.libraryFirst, split: 1 - layout.split })}
            className="flex w-full items-center gap-2 rounded-md border border-rule bg-raise px-3 py-2 text-sm hover:bg-raise-2"
          >
            <ArrowLeftRight size={14} />
            {layout.libraryFirst ? 'Playlist left, library right' : 'Library left, playlist right'}
          </button>

          <p className="text-xs text-muted">
            Drag the dividers between the panels to resize them; double-click a divider to reset it. You can also drag the
            cartwall by the grip next to its title to another spot. Remembered on this computer.
          </p>

          <button type="button" onClick={onReset} className="flex items-center gap-1.5 text-sm text-muted hover:text-ink">
            <RotateCcw size={13} /> Reset layout
          </button>
        </div>
      )}
    </div>
  );
};
