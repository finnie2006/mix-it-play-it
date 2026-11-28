import React, { useEffect, useState } from 'react';
import { AlertTriangle, GripVertical, LayoutGrid, Pencil, Repeat, SlidersHorizontal, Square } from 'lucide-react';
import { CART_COLORS, CartColor, CartSlot, formatTime } from '@/lib/playout/model';
import type { CartSnapshot } from '@/services/playout/playoutService';
import { playoutService } from '@/services/playout/playoutService';
import { dragHasAudio, droppedAudio, pickAudio } from '@/services/playout/pickAudio';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { FaderBadge } from './FaderBadge';

/** Keyboard keys for the carts, in grid order. */
const HOTKEYS = '1234567890QWERTYUIOPASDFGHJKLZXCVBNM';

const HUES: Record<CartColor, number | null> = {
  grey: null, red: 25, orange: 55, yellow: 90, green: 150, teal: 190, blue: 250, purple: 305,
};

/** Cart colours are user labels, not status: same lightness for every hue so none shouts louder. */
const cartColors = (color: CartColor) => {
  const hue = HUES[color];
  if (hue === null) return { ground: 'oklch(25% 0.01 250)', accent: 'oklch(80% 0.01 250)' };
  return { ground: `oklch(27% 0.05 ${hue})`, accent: `oklch(78% 0.13 ${hue})` };
};

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

interface CartwallProps {
  onEditMix: (track: NonNullable<CartSlot['track']>) => void;
  carts: CartSnapshot[];
  columns: number;
  /** Stretch the carts to fill the cartwall's height (when the layout gives it a size). */
  fill?: boolean;
  /** Dragging the grip moves the cartwall to another spot in the layout. */
  onMoveStart?: () => void;
  onMoveEnd?: () => void;
  faderChannel: number | null;
  faderOpen: boolean;
  channelLabel: (channel: number) => string;
}

export const Cartwall: React.FC<CartwallProps> = ({ carts, columns, fill = false, onMoveStart, onMoveEnd, faderChannel, faderOpen, channelLabel, onEditMix }) => {
  const [editMode, setEditMode] = useState(false);
  const [editing, setEditing] = useState<CartSlot | null>(null);
  const [dragFrom, setDragFrom] = useState<string | null>(null);
  const anyPlaying = carts.some(c => c.playing);

  // Hotkeys fire carts while this view is on screen
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      const index = HOTKEYS.indexOf(event.key.toUpperCase());
      const cart = index >= 0 ? carts[index] : undefined;
      if (cart?.slot.track) {
        event.preventDefault();
        void playoutService.triggerCart(cart.slot.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [carts]);

  const press = (cart: CartSnapshot) => {
    if (editMode || !cart.slot.track) {
      setEditing(cart.slot);
      return;
    }
    void playoutService.triggerCart(cart.slot.id);
  };

  return (
    <section aria-label="Cartwall" className="flex h-full flex-col rounded-lg border border-rule bg-paper-2">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 pt-2.5">
        <div className="flex items-center gap-2">
          {onMoveStart ? (
            <span
              draggable
              onDragStart={event => {
                event.dataTransfer.setData('application/x-playout-cartwall', '1');
                event.dataTransfer.effectAllowed = 'move';
                // Let the drag image be taken before the drop zones cover the screen
                requestAnimationFrame(() => onMoveStart());
              }}
              onDragEnd={() => onMoveEnd?.()}
              className="-ml-1.5 flex h-6 w-5 cursor-grab items-center justify-center rounded text-muted hover:bg-raise-2 hover:text-ink active:cursor-grabbing"
              title="Drag to move the cartwall"
              aria-label="Move the cartwall"
              role="button"
            >
              <GripVertical size={14} />
            </span>
          ) : null}
          <LayoutGrid size={18} className="text-muted" />
          <h3 className="font-semibold text-ink">Cartwall</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FaderBadge channel={faderChannel} open={faderOpen} label={channelLabel} />
          <button
            type="button"
            onClick={() => playoutService.stopAllCarts()}
            disabled={!anyPlaying}
            className="flex items-center gap-1 rounded px-2 py-1 text-sm text-ink-2 hover:bg-raise-2 hover:text-ink disabled:opacity-40"
          >
            <Square size={14} /> Stop all
          </button>
          <button
            type="button"
            onClick={() => setEditMode(m => !m)}
            aria-pressed={editMode}
            className={`flex items-center gap-1 rounded px-2 py-1 text-sm ${editMode ? 'bg-primary text-on-fill' : 'text-ink-2 hover:bg-raise-2 hover:text-ink'}`}
          >
            <Pencil size={14} /> {editMode ? 'Done' : 'Edit'}
          </button>
        </div>
      </header>

      {faderChannel !== null && !faderOpen && anyPlaying && (
        <div className="flex items-center gap-2 border-b border-rule bg-warn-soft px-4 py-2 text-sm text-warn">
          <AlertTriangle size={14} /> A cart is playing while the cartwall fader is closed
        </div>
      )}

      <div
        className={`grid gap-2 px-3 pb-3 pt-2 ${fill ? 'min-h-0 flex-1 overflow-y-auto' : ''}`}
        style={{
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          gridTemplateRows: fill ? `repeat(${Math.ceil(carts.length / columns)}, minmax(2.75rem, 1fr))` : undefined,
        }}
      >
        {carts.map((cart, index) => {
          const { slot, playing, position, start, end } = cart;
          const colors = cartColors(slot.color);
          const length = end !== undefined ? end - start : undefined;
          const remaining = end !== undefined ? Math.max(0, end - position) : undefined;
          const progress = playing && length ? (position - start) / length : 0;
          const hotkey = HOTKEYS[index];
          return (
            <button
              key={slot.id}
              type="button"
              draggable={editMode && !!slot.track}
              onDragStart={() => setDragFrom(slot.id)}
              onDragEnd={() => setDragFrom(null)}
              onDragOver={event => event.preventDefault()}
              onDrop={event => {
                event.preventDefault();
                if (dragFrom) {
                  playoutService.swapCarts(dragFrom, slot.id);
                  setDragFrom(null);
                } else if (dragHasAudio(event)) {
                  const [track] = droppedAudio(event);
                  if (track) playoutService.assignCart(slot.id, track);
                }
              }}
              onClick={() => press(cart)}
              className={`relative flex ${fill ? 'h-full min-h-11' : 'h-[3.75rem]'} flex-col justify-between overflow-hidden rounded-md border p-2 text-left transition-[transform,border-color] active:scale-[0.98] ${
                playing ? 'border-ok' : editMode ? 'border-dashed border-rule-2' : slot.track ? 'border-transparent' : 'border-dashed border-rule'
              } ${slot.track ? '' : 'bg-paper-3/60 hover:border-rule-2'}`}
              style={{ backgroundColor: slot.track ? colors.ground : undefined }}
              aria-label={slot.track ? `${playing ? 'Stop' : 'Play'} ${slot.label || slot.track.title}` : `Empty cart ${index + 1}, click to assign`}
            >
              {playing && (
                <span className="absolute inset-y-0 left-0 bg-ok/25" style={{ width: `${progress * 100}%` }} aria-hidden />
              )}
              <span className="relative flex items-start justify-between gap-1">
                <span
                  className={`line-clamp-2 text-sm font-semibold leading-tight ${slot.track ? 'text-ink' : 'text-muted'}`}
                  style={slot.track && !playing ? { color: colors.accent } : undefined}
                >
                  {slot.track ? slot.label || slot.track.title : editMode ? 'Assign…' : ''}
                </span>
                {hotkey && <kbd className="rounded bg-paper-3/70 px-1 font-mono text-[0.65rem] text-muted">{hotkey}</kbd>}
              </span>
              <span className="relative flex items-end justify-between font-mono text-sm tabular-nums">
                <span className={playing ? 'font-bold text-ok' : 'text-ink-2'}>
                  {slot.track ? (playing ? `-${formatTime(remaining, true)}` : formatTime(length)) : ''}
                </span>
                <span className="flex items-center gap-1 text-muted">
                  {cart.error && <AlertTriangle size={12} className="text-warn" />}
                  {slot.loop && <Repeat size={12} />}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <CartEditor
        cart={editing}
        onClose={() => setEditing(null)}
        onEditMix={track => {
          setEditing(null);
          onEditMix(track);
        }}
      />
    </section>
  );
};

const CartEditor: React.FC<{ cart: CartSlot | null; onClose: () => void; onEditMix: (track: NonNullable<CartSlot['track']>) => void }> = ({ cart, onClose, onEditMix }) => {
  const [label, setLabel] = useState('');
  const [color, setColor] = useState<CartColor>('grey');
  const [loop, setLoop] = useState(false);
  const [track, setTrack] = useState<CartSlot['track']>(null);
  const [cartId, setCartId] = useState<string | null>(null);

  // Reset the form when another cart opens (adjust-state-during-render)
  if (cart && cart.id !== cartId) {
    setCartId(cart.id);
    setLabel(cart.label ?? '');
    setColor(cart.color);
    setLoop(cart.loop);
    setTrack(cart.track);
  }

  const choose = async () => {
    const [picked] = await pickAudio(false);
    if (picked) setTrack(picked);
  };

  const save = () => {
    if (!cart) return;
    if (track && track.id !== cart.track?.id) playoutService.assignCart(cart.id, track);
    else if (!track && cart.track) playoutService.clearCart(cart.id);
    playoutService.updateCart(cart.id, { label: label.trim() || undefined, color, loop });
    close();
  };

  const close = () => {
    setCartId(null);
    onClose();
  };

  return (
    <Dialog open={!!cart} onOpenChange={open => !open && close()}>
      <DialogContent className="border-rule bg-paper-2 text-ink">
        <DialogHeader>
          <DialogTitle>Cart</DialogTitle>
          <DialogDescription className="text-ink-2">Pick a jingle, bed or effect for this cart. You can also drop a file straight onto a cart.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Audio</Label>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1 truncate rounded-md border border-rule bg-raise px-3 py-2 text-sm" title={track?.path}>
                {track ? track.title : <span className="text-muted">No file</span>}
              </div>
              <Button variant="outline" className="border-rule bg-raise text-ink hover:bg-raise-2" onClick={() => void choose()}>
                Choose…
              </Button>
              {track && (
                <Button variant="ghost" className="text-muted hover:bg-raise-2 hover:text-ink" onClick={() => setTrack(null)}>
                  Clear
                </Button>
              )}
            </div>
            <div>
              <Button
                variant="ghost"
                className="h-8 px-2 text-sm text-ink-2 hover:bg-raise-2 hover:text-ink"
                disabled={!track || track.id !== cart?.track?.id}
                onClick={() => track && onEditMix(track)}
                title={track && track.id !== cart?.track?.id ? 'Save the cart first' : undefined}
              >
                <SlidersHorizontal size={14} /> Mix editor (cue in/out, fades)
              </Button>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="cart-label">Label</Label>
            <Input
              id="cart-label"
              value={label}
              onChange={e => setLabel(e.target.value)}
              placeholder={track?.title ?? 'Uses the file name'}
              className="border-rule bg-raise text-ink"
            />
          </div>
          <div className="space-y-2">
            <Label>Colour</Label>
            <div className="flex flex-wrap gap-2">
              {CART_COLORS.map(c => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={c}
                  aria-pressed={color === c}
                  className={`h-8 w-8 rounded-md border-2 ${color === c ? 'border-ink' : 'border-transparent'}`}
                  style={{ backgroundColor: cartColors(c).accent }}
                />
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={loop} onCheckedChange={setLoop} />
            Loop (for beds): keeps playing until you press it again
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" className="text-ink-2 hover:bg-raise-2 hover:text-ink" onClick={close}>Cancel</Button>
          <Button onClick={save} className="bg-primary text-on-fill hover:opacity-90">Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
