import { AlertTriangle, Bot, CalendarClock, ChevronDown, Info, Megaphone, NotebookPen, ScrollText, Settings2 } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DeckId, PlayoutTrack, singleAutomationDeck } from '@/lib/playout/model';
import { usePlayout } from '@/hooks/usePlayout';
import { usePopout } from '@/hooks/usePopout';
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
import { SettingsWindow } from './settings/SettingsWindow';
import { LogWindow } from './LogWindow';
import { NotesWindow } from './NotesWindow';
import { PlannerDialog } from './planner/PlannerDialog';
import { AdsDialog } from './ads/AdsDialog';
import { DEFAULT_LAYOUT, PlayoutLayout, useMediaQuery, usePlayoutLayout } from './layout';
import { Splitter } from './Splitter';
import { MenuItem, RowMenu } from './Menu';
import { MenuPlace, placeBelow } from './menuPlace';
import { StationClock } from './StationClock';
import { useTalkTime } from './useTalkTime';
import { usePlaylistTiming } from './usePlaylistTiming';
import { useT } from '@/i18n/useT';
import { usePlayoutOnly } from '@/services/appModeService';
import type { MessageKey } from '@/i18n/i18n';
import { locale } from '@/i18n/i18n';

interface PlayoutPanelProps {
  isConnected: boolean;
  mixerModel: 'X-Air 16' | 'X-Air 18';
  channelNames: ChannelNameMap;
  /** More buttons at the end of the toolbar (fullscreen puts its own controls here). */
  extraActions?: React.ReactNode;
}

/** Height (px) the playlist and library always keep: 20rem. */
const MIN_MIDDLE = 320;
/** A panel with the cartwall under it keeps 20rem too: the playlist and library never get smaller. */
const MIN_PANEL = MIN_MIDDLE;
const MIN_CARTWALL = 110;
/** Height of a vertical splitter (h-4). */
const SPLITTER = 16;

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
const DROP_ZONES: Array<{ place: CartwallPlace; label: MessageKey; area: string }> = [
  { place: 'under-left', label: 'panel.dropUnderLeft', area: 'left' },
  { place: 'under-right', label: 'panel.dropUnderRight', area: 'right' },
  { place: 'bottom', label: 'panel.dropBottom', area: 'full' },
  { place: 'right', label: 'panel.dropRight', area: 'side' },
];

export const PlayoutPanel: React.FC<PlayoutPanelProps> = ({ isConnected, mixerModel, channelNames, extraActions }) => {
  const t = useT();
  const playout = usePlayout();
  const { toast } = useToast();
  const [editing, setEditingTrack] = useState<PlayoutTrack | null>(null);
  // A stream has no file to edit
  const setEditing = (track: PlayoutTrack | null) => setEditingTrack(track?.kind === 'stream' ? null : track);
  const [fillRef, fillHeight] = useFillHeight();
  const middleRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const cartRef = useRef<HTMLDivElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const [moving, setMoving] = useState(false);
  const [manageMenu, setManageMenu] = useState<MenuPlace | null>(null);
  const [openDialog, setOpenDialog] = useState<'planner' | 'ads' | null>(null);
  const [dropTarget, setDropTarget] = useState<CartwallPlace | null>(null);
  const { layout, update, reset } = usePlayoutLayout();
  const wide = useMediaQuery('(min-width: 80rem)');
  const { popout, open: openPopout } = usePopout('playout-settings', t('settings.windowTitle'), 'popup,width=980,height=780');
  const logWindow = usePopout('playout-log', t('log.title'), 'popup,width=760,height=720');
  const notesWindow = usePopout('playout-notes', t('notes.title'), 'popup,width=900,height=760');
  const deckIds = playout.deckIds;
  const playoutOnly = usePlayoutOnly();
  const maxChannels = mixerModel === 'X-Air 16' ? 12 : 16;

  useEffect(() => playoutService.warmUp(), []);

  const channelLabel = (channel: number) => (channelNames[channel] ? t('panel.channelNamed', { channel, name: channelNames[channel] }) : t('panel.channel', { channel }));

  const playingDecks = useMemo(
    () => new Set<DeckId>(deckIds.filter(id => playout.decks[id].status === 'playing')),
    [playout.decks, deckIds],
  );

  const timing = usePlaylistTiming(playout.settings, deckIds, playout.decks, playout.missing);
  const talk = useTalkTime(playingDecks.size > 0, timing.now);

  /** Cued players with a known start; the earliest is the one automation starts next. */
  const deckStarts = useMemo(() => {
    const starts = new Map<DeckId, number>();
    if (timing.plan.estimated) return starts;
    for (const id of deckIds) {
      const deck = playout.decks[id];
      const at = deck.status === 'ready' && deck.item ? timing.plan.starts.get(deck.item.id) : undefined;
      if (at !== undefined) starts.set(id, at);
    }
    return starts;
  }, [timing.plan, deckIds, playout.decks]);
  const nextDeck = [...deckStarts.entries()].sort((a, b) => a[1] - b[1])[0]?.[0];

  const refuse = (message: string) => toast({ title: t('panel.notLoaded'), description: message, variant: 'destructive' });

  const openWindow = (open: () => boolean, blocked: MessageKey = 'panel.windowBlocked') => {
    if (!open()) toast({ title: t(blocked), variant: 'destructive' });
  };
  const openSettings = () => openWindow(openPopout, 'settings.blocked');

  const dropIntoDeck = (deck: DeckId, itemId: string) => {
    if (!playoutService.loadItemIntoDeck(deck, itemId)) refuse(t('panel.playerPlaying', { id: deck }));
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
  /** Fader start is set up but the mixer is not there: the one hint worth showing all the time. */
  const faderWaiting = !playoutOnly && anyFaderStart && !isConnected;
  const automationDeck = singleAutomationDeck(playout.settings);
  const hint = playout.settings.automation && automationDeck
    ? t('panel.autoSingle', { id: automationDeck })
    : playout.settings.automation
    ? t('panel.autoOn')
    : playoutOnly
    ? t('panel.playoutOnlyHint')
    : anyFaderStart
    ? isConnected
      ? t('panel.faderLive')
      : t('panel.faderWaiting')
    : t('panel.faderHint');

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
          isNext={id === nextDeck}
          startsAt={deckStarts.get(id)}
          now={timing.now}
          compact={layout.compactDecks}
        />
      ))}
    </div>
  );

  const playlist = (
    <Playlist settings={playout.settings} deckIds={deckIds} playingDecks={playingDecks} missing={playout.missing} news={playout.news} timing={timing} canUndo={playout.canUndoPlaylist} onRefused={refuse} onEditMix={setEditing} />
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
      <div className="flex-1 basis-0" style={{ minHeight: MIN_PANEL }}>{panel}</div>
      <Splitter
        direction="vertical"
        containerRef={columnRef}
        label={t('panel.cartwallHeight')}
        onDrag={(pos, size) => update({ cartwallSize: Math.round(Math.min(size - MIN_PANEL, Math.max(MIN_CARTWALL, size - pos))) })}
        onReset={() => update({ cartwallSize: DEFAULT_LAYOUT.cartwallSize })}
      />
      <div className="flex flex-col" style={{ flex: `0 1 ${layout.cartwallSize ?? 300}px`, minHeight: MIN_CARTWALL }}>
        {cartwall(true)}
      </div>
    </div>
  );

  const cartwallUnder = layout.cartwall === 'under-left' || layout.cartwall === 'under-right';

  // Playlist and library side by side; the splitter sets the share of the left one.
  // Without the library the playlist has the whole width (and the cartwall, when under a panel).
  const middle = !layout.library ? (
    <div
      ref={middleRef}
      className="flex flex-1 basis-0"
      style={{ minHeight: cartwallUnder ? MIN_PANEL + SPLITTER + MIN_CARTWALL : MIN_MIDDLE }}
    >
      <div className="min-w-0 flex-1">{cartwallUnder ? withCartwall(playlist) : playlist}</div>
    </div>
  ) : (
    <div
      ref={middleRef}
      className="flex flex-1 basis-0"
      // With the cartwall under the playlist or library, that column needs room for both;
      // otherwise the playlist (20rem at least) runs over the cartwall's header.
      style={{ minHeight: cartwallUnder ? MIN_PANEL + SPLITTER + MIN_CARTWALL : MIN_MIDDLE }}
    >
      <div className="min-w-0" style={{ flex: `0 0 calc(${layout.split * 100}% - 0.5rem)` }}>
        {layout.cartwall === 'under-left' ? withCartwall(first) : first}
      </div>
      <Splitter
        direction="horizontal"
        containerRef={middleRef}
        label={layout.libraryFirst ? t('panel.libraryWidth') : t('panel.playlistWidth')}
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
          onDragLeave={() => setDropTarget(target => (target === zone.place ? null : target))}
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
          {t(zone.label)}
          {layout.cartwall === zone.place ? t('panel.now') : ''}
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h2 className="sr-only">{t('panel.title')}</h2>
          <StationClock timing={timing} playlist={playout.settings.playlist} talk={talk} />
          {/* How it works now: on hover, not in the way while on air */}
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-raise hover:text-ink" aria-label={hint}>
                <Info size={16} />
              </button>
            </TooltipTrigger>
            <TooltipContent className="max-w-sm border-rule bg-paper-3 text-ink">{hint}</TooltipContent>
          </Tooltip>
          {faderWaiting && (
            <span role="status" className="flex items-center gap-1.5 rounded-md bg-warn-soft px-2.5 py-1 text-sm text-warn">
              <AlertTriangle size={14} /> {t('panel.faderWaiting')}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => playoutService.setAutomation(!playout.settings.automation)}
            aria-pressed={playout.settings.automation}
            title={playout.settings.automation ? t('panel.autoOffTitle') : t('panel.autoOnTitle')}
            className={`flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-bold uppercase tracking-wider transition-colors ${
              playout.settings.automation
                ? 'border-ok bg-ok text-on-fill hover:opacity-90'
                : 'border-rule bg-paper-2 text-ink hover:bg-raise'
            }`}
          >
            <Bot size={16} /> {playout.settings.automation ? t('panel.automationOn') : t('panel.automation')}
          </button>
          <Select
            value={singleAutomationDeck(playout.settings) ?? 'all'}
            onValueChange={value => playoutService.setAutomationDeck(value === 'all' ? null : (value as DeckId))}
          >
            <SelectTrigger className="h-9 w-auto gap-2 border-rule bg-paper-2 text-ink" aria-label={t('panel.automationThrough')} title={t('panel.automationWhich')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="border-rule bg-paper-2">
              <SelectItem value="all" className="text-ink hover:bg-raise-2">{t('panel.allPlayers')}</SelectItem>
              {deckIds.map(id => (
                <SelectItem key={id} value={id} className="text-ink hover:bg-raise-2">{t('panel.playerOnly', { id })}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* Preparation, not needed while on air: one menu instead of three buttons */}
          <button
            type="button"
            onClick={event => {
              // Measure now: React clears currentTarget after the click, and the updater may run later
              const place = placeBelow(event.currentTarget);
              setManageMenu(current => (current ? null : place));
            }}
            aria-haspopup="menu"
            aria-expanded={!!manageMenu}
            className="flex h-9 items-center gap-2 rounded-md border border-rule bg-paper-2 px-3 text-sm font-medium text-ink hover:bg-raise"
            title={t('panel.manageTitle')}
          >
            {t('panel.manage')} <ChevronDown size={14} className="text-muted" />
          </button>
          {manageMenu && (
            <RowMenu place={manageMenu} label={t('panel.manageTitle')} onClose={() => setManageMenu(null)}>
              {window.electronAPI?.planner && (
                <MenuItem icon={<CalendarClock size={14} />} onSelect={() => setOpenDialog('planner')}>{t('planner.button')}</MenuItem>
              )}
              {window.electronAPI?.ads && (
                <MenuItem icon={<Megaphone size={14} />} onSelect={() => setOpenDialog('ads')}>{t('ads.button')}</MenuItem>
              )}
              {layout.notesWindow && (
                <MenuItem icon={<NotebookPen size={14} />} onSelect={() => openWindow(notesWindow.open)}>{t('notes.button')}</MenuItem>
              )}
              {layout.logWindow && (
                <MenuItem icon={<ScrollText size={14} />} onSelect={() => openWindow(logWindow.open)}>{t('log.button')}</MenuItem>
              )}
              <MenuItem icon={<Settings2 size={14} />} onSelect={openSettings}>{t('settings.button')}</MenuItem>
            </RowMenu>
          )}
          <PlannerDialog entries={playout.library.entries} open={openDialog === 'planner'} onOpenChange={open => setOpenDialog(open ? 'planner' : null)} />
          <AdsDialog entries={playout.library.entries} open={openDialog === 'ads'} onOpenChange={open => setOpenDialog(open ? 'ads' : null)} />
          {extraActions}
        </div>
      </div>

      {playout.outputsLost.length > 0 && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-bad bg-bad-soft px-4 py-2 text-sm text-ink">
          <AlertTriangle size={16} className="shrink-0 text-bad" />
          {t('panel.outputsLost', {
            names: playout.outputsLost.map(id => (id === 'cartwall' ? t('panel.outputCartwall') : t('deck.player', { id }))).join(', '),
          })}
        </div>
      )}

      {playout.news.filter(n => n.stale && n.dueAt !== null).map(n => (
        <div key={n.id} role="alert" className="flex items-center gap-2 rounded-lg border border-bad bg-bad-soft px-4 py-2 text-sm text-ink">
          <AlertTriangle size={16} className="shrink-0 text-bad" />
          {t('panel.newsStale', {
            name: n.name,
            time: new Date(n.dueAt!).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: false }),
            age: n.ageMinutes === null ? t('panel.newsMissing') : t('panel.newsAge', { minutes: n.ageMinutes }),
          })}
        </div>
      ))}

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
                label={t('panel.cartwallWidth')}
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
                    label={t('panel.cartwallHeight')}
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
          {layout.library && <div className="h-[34rem]">{library}</div>}
          {layout.cartwall !== 'hidden' && cartwall(false)}
        </div>
      )}

      {logWindow.popout && <LogWindow popout={logWindow.popout} />}
      {notesWindow.popout && <NotesWindow popout={notesWindow.popout} />}
      {popout && (
        <SettingsWindow
          popout={popout}
          playout={playout}
          maxChannels={maxChannels}
          channelNames={channelNames}
          layout={layout}
          onLayout={update}
          onLayoutReset={reset}
        />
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
