import { Bot } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DeckId, PlayoutTrack, singleAutomationDeck } from '@/lib/playout/model';
import { usePlayout } from '@/hooks/usePlayout';
import { playoutService } from '@/services/playout/playoutService';
import { droppedAudio } from '@/services/playout/pickAudio';
import type { ChannelNameMap } from '@/services/settingsService';
import { useToast } from '@/hooks/use-toast';
import { PlayerDeck } from './PlayerDeck';
import { Playlist } from './Playlist';
import { Cartwall } from './Cartwall';
import { Library } from './Library';
import { MixEditor } from './MixEditor';
import { VoiceTrackEditor } from './VoiceTrackEditor';
import { PlayoutSettingsDialog } from './PlayoutSettingsDialog';
import { BroadcastSettingsDialog } from './BroadcastSettingsDialog';
import { LayoutMenu } from './LayoutMenu';
import { DEFAULT_LAYOUT, PlayoutLayout, useMediaQuery, usePlayoutLayout } from './layout';
import { Splitter } from './Splitter';

interface PlayoutPanelProps {
  isConnected: boolean;
  mixerModel: 'X-Air 16' | 'X-Air 18';
  channelNames: ChannelNameMap;
  /** More buttons at the end of the toolbar (fullscreen puts its own controls here). */
  extraActions?: React.ReactNode;
}

/** Height (px) the playlist and library always keep: 20rem. */
const MIN_MIDDLE = 320;
/** A panel with the cartwall under it keeps at least 12rem. */
const MIN_PANEL = 192;
const MIN_CARTWALL = 110;

/** Space kept free below the panel when it fills the window. */
const BOTTOM_GAP = 24;

/**
 * Height from the panel's top to the bottom of the window, so the playlist and
 * library can take whatever the players and cartwall leave.
 */
const useFillHeight = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const el = ref.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      setHeight(Math.max(0, Math.round(window.innerHeight - top - BOTTOM_GAP)));
    };
    measure();
    window.addEventListener('resize', measure);
    // Content above can move without any resize event this panel sees (the header hides in
    // fullscreen while the page keeps its height), so check again now and then. Cheap: a
    // same-value setState does not re-render.
    const timer = setInterval(measure, 400);
    return () => {
      window.removeEventListener('resize', measure);
      clearInterval(timer);
    };
  }, []);
  return [ref, height] as const;
};

type CartwallPlace = PlayoutLayout['cartwall'];

/** Drop zones shown while the cartwall is dragged by its grip. */
const DROP_ZONES: Array<{ place: CartwallPlace; label: string; area: string }> = [
  { place: 'under-left', label: 'Under the left panel', area: 'left' },
  { place: 'under-right', label: 'Under the right panel', area: 'right' },
  { place: 'bottom', label: 'Full width along the bottom', area: 'full' },
  { place: 'right', label: 'Right side, full height', area: 'side' },
];

export const PlayoutPanel: React.FC<PlayoutPanelProps> = ({ isConnected, mixerModel, channelNames, extraActions }) => {
  const playout = usePlayout();
  const { toast } = useToast();
  const [editing, setEditing] = useState<PlayoutTrack | null>(null);
  const [fillRef, fillHeight] = useFillHeight();
  const middleRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const cartRef = useRef<HTMLDivElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const [moving, setMoving] = useState(false);
  const [dropTarget, setDropTarget] = useState<CartwallPlace | null>(null);
  const { layout, update, reset } = usePlayoutLayout();
  const wide = useMediaQuery('(min-width: 80rem)');
  const deckIds = playout.deckIds;
  const maxChannels = mixerModel === 'X-Air 16' ? 12 : 16;

  useEffect(() => playoutService.warmUp(), []);

  const channelLabel = (channel: number) => (channelNames[channel] ? `Ch ${channel} ${channelNames[channel]}` : `Ch ${channel}`);

  const playingDecks = useMemo(
    () => new Set<DeckId>(deckIds.filter(id => playout.decks[id].status === 'playing')),
    [playout.decks, deckIds],
  );

  const refuse = (message: string) => toast({ title: 'Not loaded', description: message, variant: 'destructive' });

  const dropIntoDeck = (deck: DeckId, itemId: string) => {
    if (!playoutService.loadItemIntoDeck(deck, itemId)) refuse(`Player ${deck} is playing. Stop it first.`);
  };

  const dropFilesIntoDeck = (deck: DeckId, event: React.DragEvent) => {
    const tracks = droppedAudio(event);
    if (tracks.length === 0) return;
    // A track dropped on a player goes into the playlist as "next", then into that player
    playoutService.addToPlaylist(tracks, playoutService.nextInsertIndex());
    dropIntoDeck(deck, tracks[0].id);
  };

  const anyFaderStart =
    deckIds.some(id => playout.settings.decks[id].faderStart.enabled) || playout.settings.cartwall.faderStart.enabled;

  const decks = (
    <div className={`grid shrink-0 gap-4 md:grid-cols-2 ${deckIds.length === 3 ? 'xl:grid-cols-3' : ''}`}>
      {deckIds.map(id => (
        <PlayerDeck
          key={id}
          deck={playout.decks[id]}
          channelLabel={channelLabel}
          onDropItem={itemId => dropIntoDeck(id, itemId)}
          onDropFiles={event => dropFilesIntoDeck(id, event)}
          onEditMix={() => {
            const item = playout.decks[id].item;
            if (item) setEditing(item);
          }}
        />
      ))}
    </div>
  );

  const playlist = (
    <Playlist settings={playout.settings} deckIds={deckIds} playingDecks={playingDecks} decks={playout.decks} missing={playout.missing} onRefused={refuse} onEditMix={setEditing} />
  );
  const library = (
    <Library library={playout.library} folders={playout.settings.libraryFolders} preview={playout.preview} analysis={playout.analysis} onEditMix={setEditing} />
  );
  const [first, second] = layout.libraryFirst ? [library, playlist] : [playlist, library];

  const cartwall = (fill: boolean) => (
    <Cartwall
      carts={playout.carts}
      columns={playout.settings.cartwall.columns}
      fill={fill}
      faderChannel={playout.cartwallFaderChannel}
      faderOpen={playout.cartwallFaderOpen}
      channelLabel={channelLabel}
      onEditMix={setEditing}
      onMoveStart={wide ? () => setMoving(true) : undefined}
      onMoveEnd={() => {
        setMoving(false);
        setDropTarget(null);
      }}
    />
  );

  /** A panel with the cartwall under it, in the same column; the splitter sets the cartwall's height. */
  const withCartwall = (panel: React.ReactNode) => (
    <div ref={columnRef} className="flex h-full min-h-0 flex-col">
      <div className="min-h-[12rem] flex-1 basis-0">{panel}</div>
      <Splitter
        direction="vertical"
        containerRef={columnRef}
        label="Cartwall height"
        onDrag={(pos, size) => update({ cartwallSize: Math.round(Math.min(size - MIN_PANEL, Math.max(MIN_CARTWALL, size - pos))) })}
        onReset={() => update({ cartwallSize: DEFAULT_LAYOUT.cartwallSize })}
      />
      <div className="flex flex-col" style={{ flex: `0 1 ${layout.cartwallSize ?? 300}px`, minHeight: MIN_CARTWALL }}>
        {cartwall(true)}
      </div>
    </div>
  );

  // Playlist and library side by side; the splitter sets the share of the left one
  const middle = (
    <div ref={middleRef} className="flex min-h-[20rem] flex-1 basis-0">
      <div className="min-w-0" style={{ flex: `0 0 calc(${layout.split * 100}% - 0.5rem)` }}>
        {layout.cartwall === 'under-left' ? withCartwall(first) : first}
      </div>
      <Splitter
        direction="horizontal"
        containerRef={middleRef}
        label={layout.libraryFirst ? 'Library width' : 'Playlist width'}
        onDrag={(pos, size) => update({ split: Math.min(0.8, Math.max(0.2, pos / size)) })}
        onReset={() => update({ split: DEFAULT_LAYOUT.split })}
      />
      <div className="min-w-0 flex-1">{layout.cartwall === 'under-right' ? withCartwall(second) : second}</div>
    </div>
  );

  // While the cartwall is dragged by its grip: where it can go
  const dropOverlay = moving && (
    <div
      className="absolute inset-0 z-30 grid gap-3 rounded-lg bg-paper/90 p-3"
      style={{
        gridTemplateColumns: `calc(${layout.split * 100}% - 7.5rem) 1fr 15rem`,
        gridTemplateRows: '1fr 1fr 7rem',
        gridTemplateAreas: '". . side" "left right side" "full full side"',
      }}
    >
      {DROP_ZONES.map(zone => (
        <div
          key={zone.place}
          style={{ gridArea: zone.area }}
          onDragOver={event => {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            setDropTarget(zone.place);
          }}
          onDragLeave={() => setDropTarget(t => (t === zone.place ? null : t))}
          onDrop={event => {
            event.preventDefault();
            update({ cartwall: zone.place, cartwallSize: null });
            setMoving(false);
            setDropTarget(null);
          }}
          className={`flex items-center justify-center rounded-lg border-2 border-dashed p-3 text-center text-base font-medium transition-colors ${
            dropTarget === zone.place ? 'border-focus bg-info-soft text-ink' : 'border-rule-2 bg-paper-2 text-ink-2'
          } ${layout.cartwall === zone.place ? 'opacity-50' : ''}`}
        >
          {zone.label}
          {layout.cartwall === zone.place ? ' (now)' : ''}
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-ink">Playout</h2>
          <p className="text-sm text-muted">
            {playout.settings.automation && singleAutomationDeck(playout.settings)
              ? `Automation runs through player ${singleAutomationDeck(playout.settings)}: the next item is preloaded and takes over at start next, or when the item ends. The other players are free.`
              : playout.settings.automation
              ? 'Automation is on: the next item starts at the start-next point of the one on air, or when it ends.'
              : anyFaderStart
              ? isConnected
                ? 'Fader start is live: open a linked fader to start, close it to stop.'
                : 'Fader start works once the mixer is connected. Until then, use the buttons.'
              : 'Link players and the cartwall to mixer faders under “Outputs & fader start”.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => playoutService.setAutomation(!playout.settings.automation)}
            aria-pressed={playout.settings.automation}
            title={playout.settings.automation ? 'Switch automation off: items only start by hand or fader' : 'Start the next item automatically at start next'}
            className={`flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-semibold transition-colors ${
              playout.settings.automation
                ? 'border-ok bg-ok text-on-fill hover:opacity-90'
                : 'border-rule bg-paper-2 text-ink hover:bg-raise'
            }`}
          >
            <Bot size={16} /> {playout.settings.automation ? 'Automation on' : 'Automation'}
          </button>
          <Select
            value={singleAutomationDeck(playout.settings) ?? 'all'}
            onValueChange={value => playoutService.setAutomationDeck(value === 'all' ? null : (value as DeckId))}
          >
            <SelectTrigger className="h-9 w-auto gap-2 border-rule bg-paper-2 text-ink" aria-label="Automation runs through" title="Which players automation uses">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="border-rule bg-paper-2">
              <SelectItem value="all" className="text-ink hover:bg-raise-2">All players</SelectItem>
              {deckIds.map(id => (
                <SelectItem key={id} value={id} className="text-ink hover:bg-raise-2">Player {id} only</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <LayoutMenu layout={layout} onChange={update} onReset={reset} />
          <BroadcastSettingsDialog settings={playout.settings.broadcast} status={playout.broadcast} automation={playout.settings.automation} />
          <PlayoutSettingsDialog settings={playout.settings} maxChannels={maxChannels} channelNames={channelNames} analysis={playout.analysis} />
          {extraActions}
        </div>
      </div>

      {wide ? (
        // Wide screens fill the window; the user arranges the panels (see LayoutMenu)
        <div
          ref={fillRef}
          className="relative flex h-[var(--fill)] flex-col"
          style={{ '--fill': fillHeight ? `${fillHeight}px` : 'auto' } as React.CSSProperties}
        >
          {layout.cartwall === 'right' ? (
            <div ref={rowRef} className="flex min-h-[38rem] flex-1 basis-0">
              <div className="flex min-w-0 flex-1 flex-col gap-4">
                {decks}
                {middle}
              </div>
              <Splitter
                direction="horizontal"
                containerRef={rowRef}
                label="Cartwall width"
                onDrag={(pos, size) => update({ cartwallSize: Math.round(Math.min(size * 0.6, Math.max(220, size - pos))) })}
                onReset={() => update({ cartwallSize: DEFAULT_LAYOUT.cartwallSize })}
              />
              <div className="flex shrink-0 flex-col" style={{ width: layout.cartwallSize ?? 480 }}>
                {cartwall(true)}
              </div>
            </div>
          ) : (
            <>
              <div className="mb-4">{decks}</div>
              {middle}
              {layout.cartwall === 'bottom' && (
                <>
                  <Splitter
                    direction="vertical"
                    containerRef={fillRef}
                    label="Cartwall height"
                    onDrag={(pos, size) => {
                      // Grow only as far as the playlist and library can give (they keep 20rem)
                      const cart = cartRef.current?.getBoundingClientRect().height ?? 0;
                      const middleRoom = (middleRef.current?.getBoundingClientRect().height ?? 0) - MIN_MIDDLE;
                      const max = Math.max(MIN_CARTWALL, cart + middleRoom);
                      update({ cartwallSize: Math.round(Math.min(max, Math.max(MIN_CARTWALL, size - pos))) });
                    }}
                    onReset={() => update({ cartwallSize: DEFAULT_LAYOUT.cartwallSize })}
                  />
                  <div
                    ref={cartRef}
                    className={`flex flex-col ${layout.cartwallSize ? '' : 'shrink-0'}`}
                    // A set height gives way first when the window gets smaller (playlist and library keep 20rem)
                    style={layout.cartwallSize ? { flex: `0 1 ${layout.cartwallSize}px`, minHeight: MIN_CARTWALL } : undefined}
                  >
                    {cartwall(layout.cartwallSize !== null)}
                  </div>
                </>
              )}
            </>
          )}
          {dropOverlay}
        </div>
      ) : (
        <div className="space-y-4">
          {decks}
          <div className="h-[34rem]">{playlist}</div>
          <div className="h-[34rem]">{library}</div>
          {layout.cartwall !== 'hidden' && cartwall(false)}
        </div>
      )}

      {/* Voice tracks get their own editor: placed between the items around them */}
      <MixEditor track={editing?.kind === 'voice' ? null : editing} onClose={() => setEditing(null)} />
      <VoiceTrackEditor
        item={editing?.kind === 'voice' ? playout.settings.playlist.find(p => p.id === editing.id) ?? null : null}
        onClose={() => setEditing(null)}
      />
    </div>
  );
};
