import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowDownToLine, ArrowUp, Clock, Crosshair, Eraser, Link2, ListMusic, Mic, MoreHorizontal, Newspaper, Play, Plus, Radio, RotateCcw, SlidersHorizontal, Trash2, Undo2, X } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { DeckId, FixedMode, PlaylistItem, PlayoutSettings, PlayoutTrack, formatTime, formatTimeOfDay, parseTimeOfDay } from '@/lib/playout/model';
import { playoutService } from '@/services/playout/playoutService';
import type { NewsStatus } from '@/services/playout/playoutService';
import { dragHasAudio, droppedAudio, pickAudio } from '@/services/playout/pickAudio';
import { VoiceTrackRecorder } from './VoiceTrackRecorder';
import { PlaylistsDialog } from './PlaylistsDialog';
import { StreamDialog } from './StreamDialog';
import type { PlaylistTiming } from './usePlaylistTiming';
import { useT } from '@/i18n/useT';
import { useCatalog } from '@/hooks/useCatalog';
import { trackColor } from '@/lib/playout/catalog';
import { locale } from '@/i18n/i18n';

interface PlaylistProps {
  settings: PlayoutSettings;
  /** Players in use. */
  deckIds: DeckId[];
  playingDecks: Set<DeckId>;
  /** Paths that cannot be read. */
  missing: ReadonlySet<string>;
  /** News files, for their age next to the items that play them. */
  news: NewsStatus[];
  /** Expected start times (shared with the clock bar). */
  timing: PlaylistTiming;
  canUndo: boolean;
  onRefused: (message: string) => void;
  onEditMix: (track: PlayoutTrack) => void;
}

const ICON_BUTTON = 'flex h-8 w-8 items-center justify-center rounded text-muted hover:bg-raise-2 hover:text-ink disabled:pointer-events-none disabled:opacity-30';

/** Start, artist, title, intro, length, player, actions: the header and every row share these. */
const COLUMNS = 'grid grid-cols-[5.25rem_minmax(0,0.8fr)_minmax(0,1fr)_3rem_3.5rem_2rem_2rem] items-center gap-x-3';

export const Playlist: React.FC<PlaylistProps> = ({ settings, deckIds, playingDecks, missing, news, timing: { plan, timed }, canUndo, onRefused, onEditMix }) => {
  const t = useT();
  const { playlist, deckItems } = settings;
  const { catalog } = useCatalog();
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [timing, setTiming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; place: MenuPlace } | null>(null);
  const [moreMenu, setMoreMenu] = useState<MenuPlace | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [onAirInView, setOnAirInView] = useState(true);
  const list = useRef<HTMLOListElement>(null);
  /** When the user last scrolled or clicked in the list themselves. */
  const userActive = useRef(0);
  const loadedIn = (itemId: string) => deckIds.find(id => deckItems[id] === itemId);
  // The row picked for the keyboard (Delete, arrows), while it is still there
  const selected = chosen !== null && playlist.some(item => item.id === chosen) ? chosen : null;
  // The newest item on air (during a crossfade two are)
  const onAirId = playlist.filter(item => {
    const deck = loadedIn(item.id);
    return deck !== undefined && playingDecks.has(deck);
  }).at(-1)?.id ?? null;
  const upcoming = playlist.filter(item => !item.played);
  const upcomingSeconds = upcoming.reduce((sum, item) => sum + (item.duration ?? 0), 0);
  const missingCount = upcoming.filter(item => item.path && missing.has(item.path)).length;

  /** Fill items: the fixed time their block ends on. */
  const fillEnds = useMemo(() => {
    const ends = new Map<string, number>();
    for (const start of timed) {
      if (start.itemId !== start.anchorId) continue;
      for (const id of start.blockIds) if (id !== start.anchorId) ends.set(id, start.at);
    }
    return ends;
  }, [timed]);
  const newsByPath = useMemo(() => new Map(news.filter(n => n.path).map(n => [n.path, n])), [news]);

  const rowOf = (itemId: string) => list.current?.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(itemId)}"]`) ?? null;

  /** Scrolls the item on air to the top of the list, with one row above it. */
  const scrollToOnAir = (behavior: ScrollBehavior) => {
    const box = list.current;
    const row = onAirId ? rowOf(onAirId) : null;
    if (!box || !row) return;
    const offset = row.getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollTo({ top: box.scrollTop + offset - row.offsetHeight, behavior });
  };

  // Follows the next item on air, unless the user is busy in the list
  useEffect(() => {
    if (!onAirId || !settings.followOnAir || Date.now() - userActive.current < FOLLOW_PAUSE_MS) return;
    scrollToOnAir('smooth');
    // Only when another item goes on air
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onAirId, settings.followOnAir]);

  // Whether the item on air is in view, for the "To on air" button
  useEffect(() => {
    const row = onAirId ? rowOf(onAirId) : null;
    if (!row || !list.current) {
      setOnAirInView(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setOnAirInView(entry.isIntersecting), { root: list.current, threshold: 0.5 });
    observer.observe(row);
    return () => observer.disconnect();
  }, [onAirId, playlist.length]);

  /** Delete removes the chosen row (Undo brings it back); the arrows choose another, Escape none. */
  const onListKey = (event: React.KeyboardEvent) => {
    // Not while typing, or in a menu or dialog of a row
    if ((event.target as HTMLElement).closest('input, textarea, select, [role="menu"], [role="dialog"]')) return;
    const index = selected ? playlist.findIndex(item => item.id === selected) : -1;
    const choose = (item: PlaylistItem | undefined) => {
      if (!item) return;
      setChosen(item.id);
      rowOf(item.id)?.scrollIntoView({ block: 'nearest' });
    };
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (index < 0) return;
      const deck = loadedIn(playlist[index].id);
      if (deck && playingDecks.has(deck)) return;
      playoutService.removeFromPlaylist(playlist[index].id);
      setChosen(playlist[index + 1]?.id ?? playlist[index - 1]?.id ?? null);
    } else if (event.key === 'ArrowDown') {
      choose(playlist[Math.min(playlist.length - 1, index + 1)]);
    } else if (event.key === 'ArrowUp') {
      choose(playlist[Math.max(0, index - 1)]);
    } else if (event.key === 'Escape' && selected) {
      setChosen(null);
    } else {
      return;
    }
    userActive.current = Date.now();
    event.preventDefault();
  };

  const addFiles = async () => playoutService.addToPlaylist(await pickAudio(true));

  const load = (deck: DeckId, itemId: string) => {
    if (!playoutService.loadItemIntoDeck(deck, itemId)) {
      onRefused(t('playlist.refused', { id: deck }));
    }
  };

  /**
   * Opens a row's menu under its ⋯ button (above it when there is no room below). Fixed to
   * the window, so the list's scroll box does not cut it off.
   */
  const openMenu = (itemId: string, row: HTMLElement) => {
    setTiming(null);
    setMenu({ id: itemId, place: placeBelow(row.querySelector<HTMLElement>('[aria-haspopup="menu"]') ?? row) });
  };

  const handleDrop = (event: React.DragEvent, index: number) => {
    event.preventDefault();
    setDropIndex(null);
    const from = event.dataTransfer.getData('application/x-playlist-index');
    if (from !== '') {
      const fromIndex = Number(from);
      playoutService.movePlaylistItem(fromIndex, fromIndex < index ? index - 1 : index);
    } else if (dragHasAudio(event)) {
      playoutService.addToPlaylist(droppedAudio(event), index);
    }
  };

  return (
    <section aria-label={t('playlist.title')} className="relative flex h-full min-h-[20rem] flex-col rounded-lg border border-rule bg-paper-2">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-3">
        <div className="flex items-center gap-2">
          <ListMusic size={18} className="text-muted" />
          <h3 className="font-semibold text-ink">{t('playlist.title')}</h3>
          <span className="text-sm tabular-nums text-muted">
            {t('playlist.toGo', { count: upcoming.length, time: formatTime(upcomingSeconds) })}
          </span>
          {plan.end !== null && upcoming.length > 0 && (
            <span
              className="text-sm text-muted"
              title={plan.estimated ? t('nowPlaying.estimated') : t('playlist.whenLast')}
            >
              {t('playlist.ends')} <span className="tabular-nums text-ink-2">{clock(plan.end)}</span>
            </span>
          )}
          {missingCount > 0 && (
            <span className="flex items-center gap-1 text-sm font-medium text-bad">
              <AlertTriangle size={14} /> {t('playlist.missing', { count: missingCount })}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm text-ink-2" title={t('playlist.autoLoadTitle')}>
            <Switch checked={settings.autoLoadNext} onCheckedChange={checked => playoutService.setAutoLoadNext(checked)} />
            {t('playlist.autoLoad')}
          </label>
          <VoiceTrackRecorder onRecorded={onEditMix} />
          <button
            type="button"
            onClick={() => playoutService.undoPlaylist()}
            className={ICON_BUTTON}
            disabled={!canUndo}
            title={t('playlist.undo')}
            aria-label={t('playlist.undo')}
          >
            <Undo2 size={16} />
          </button>
          <PlaylistsDialog playlist={playlist} className="flex items-center gap-1 rounded px-2 py-1 text-sm text-ink-2 hover:bg-raise-2 hover:text-ink" />
          <StreamDialog className="flex items-center gap-1 rounded px-2 py-1 text-sm text-ink-2 hover:bg-raise-2 hover:text-ink" />
          <button
            type="button"
            className={ICON_BUTTON}
            onClick={event => setMoreMenu(current => (current ? null : placeBelow(event.currentTarget)))}
            aria-haspopup="menu"
            aria-expanded={!!moreMenu}
            aria-label={t('playlist.more')}
            title={t('playlist.more')}
          >
            <MoreHorizontal size={16} />
          </button>
          {moreMenu && (
            <RowMenu place={moreMenu} label={t('playlist.more')} onClose={() => setMoreMenu(null)}>
              <MenuItem icon={<Eraser size={14} />} disabled={!playlist.some(item => item.played)} onSelect={() => playoutService.clearPlayed()}>
                {t('playlist.clearPlayed')}
              </MenuItem>
              <MenuItem icon={<Trash2 size={14} />} danger disabled={playlist.length === 0} onSelect={() => playoutService.clearPlaylist()}>
                {t('playlist.clearAll')}
              </MenuItem>
            </RowMenu>
          )}
          <button
            type="button"
            onClick={() => void addFiles()}
            className="flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-fill hover:opacity-90"
          >
            <Plus size={16} /> {t('playlist.addAudio')}
          </button>
        </div>
      </header>

      {playlist.length > 0 && (
        <div aria-hidden="true" className={`${COLUMNS} border-b border-rule px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted`}>
          <span>{t('playlist.colStart')}</span>
          <span>{t('playlist.colArtist')}</span>
          <span>{t('playlist.colTitle')}</span>
          <span className="text-right">{t('playlist.colIntro')}</span>
          <span className="text-right">{t('playlist.colLength')}</span>
          <span className="text-center">{t('playlist.colPlayer')}</span>
          <span />
        </div>
      )}

      <ol
        ref={list}
        tabIndex={0}
        aria-label={t('playlist.listAria')}
        className="min-h-0 flex-1 overflow-y-auto focus:outline-none"
        onKeyDown={onListKey}
        onWheel={() => { userActive.current = Date.now(); }}
        onTouchMove={() => { userActive.current = Date.now(); }}
        onPointerDown={() => { userActive.current = Date.now(); }}
        onDragOver={event => {
          event.preventDefault();
          if (playlist.length === 0) setDropIndex(0);
        }}
        onDragLeave={() => setDropIndex(null)}
        onDrop={event => handleDrop(event, dropIndex ?? playlist.length)}
      >
        {playlist.length === 0 && (
          <li className="flex h-full min-h-[16rem] flex-col items-center justify-center gap-1 px-6 text-center text-muted">
            <span className="text-ink-2">{t('playlist.empty')}</span>
            <span className="text-sm">{t('playlist.emptyHint')}</span>
          </li>
        )}
        {playlist.map((item, index) => {
          const deck = loadedIn(item.id);
          const deckPlaying = deck ? playingDecks.has(deck) : false;
          const fillEnd = item.fill && !item.played ? fillEnds.get(item.id) : undefined;
          const newsFile = item.path ? newsByPath.get(item.path) : undefined;
          const cues = item.kind === 'stream' ? null : playoutService.getCues(item);
          const intro = cues?.introEnd !== undefined ? cues.introEnd - (cues.cueIn ?? 0) : undefined;
          const color = item.path && !item.played ? trackColor(catalog.tracks[item.path], catalog.columns) : undefined;
          const textTone = item.played ? 'text-muted line-through' : 'text-ink';
          // A played item shows when it went on air
          const started = item.played ? item.startedAt : undefined;
          return (
            <li
              key={item.id}
              data-item-id={item.id}
              aria-selected={selected === item.id}
              onClick={() => setChosen(item.id)}
              draggable
              onDragStart={event => {
                event.dataTransfer.setData('application/x-playlist-index', String(index));
                event.dataTransfer.setData('application/x-playlist-item', item.id);
                event.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={event => {
                event.preventDefault();
                event.stopPropagation();
                const rect = event.currentTarget.getBoundingClientRect();
                setDropIndex(event.clientY - rect.top < rect.height / 2 ? index : index + 1);
              }}
              onDrop={event => {
                event.stopPropagation();
                handleDrop(event, dropIndex ?? index);
              }}
              onContextMenu={event => {
                event.preventDefault();
                openMenu(item.id, event.currentTarget);
              }}
              className={`${COLUMNS} min-h-11 cursor-grab border-b border-rule/60 px-4 py-1.5 ${
                dropIndex === index ? 'border-t-2 border-t-focus' : ''
              } ${dropIndex === index + 1 && index === playlist.length - 1 ? 'border-b-2 border-b-focus' : ''} ${
                deckPlaying ? 'bg-ok-soft' : deck ? 'bg-raise' : ''
              } ${selected === item.id ? 'ring-1 ring-inset ring-focus' : ''
                // Dims the cells, not the row: opacity on the row would trap its menu in the row's
                // stacking context, faded and under the rows after it, which then take its clicks
              } ${item.played ? '[&>*:not(:last-child)]:opacity-45' : ''}`}
            >
              {item.fixedTime && !deckPlaying && !item.played ? (
                <span
                  className={`flex items-center gap-1 text-sm font-semibold tabular-nums ${item.fixedMode === 'soft' ? 'text-info' : 'text-warn'}`}
                  title={item.fixedMode === 'soft'
                    ? t('playlist.fixedSoftTitle', { time: item.fixedTime })
                    : t('playlist.fixedHardTitle', { time: item.fixedTime })}
                >
                  <Clock size={12} className="shrink-0" />
                  {item.fixedTime}
                </span>
              ) : (
                <span
                  className={`flex items-center gap-1 text-sm tabular-nums ${
                    deckPlaying ? 'text-xs font-bold tracking-wider text-ok' : fillEnd !== undefined ? 'text-info' : plan.estimated ? 'text-muted' : deck ? 'font-semibold text-ink' : 'text-ink-2'
                  }`}
                  title={fillEnd !== undefined && !deckPlaying
                    ? t('playlist.fillTitle', { time: clock(fillEnd) })
                    : started !== undefined ? playedTitle(item, t)
                    : plan.starts.has(item.id) ? (plan.estimated ? t('playlist.expectedIfNow') : t('playlist.expected')) : undefined}
                >
                  {fillEnd !== undefined && !deckPlaying && <ArrowDownToLine size={12} className="shrink-0" />}
                  {deckPlaying ? t('playlist.onAir') : started !== undefined ? clock(started) : plan.starts.has(item.id) ? clock(plan.starts.get(item.id)!) : ''}
                </span>
              )}
              <span className={`truncate ${textTone} ${deckPlaying ? 'font-semibold' : ''}`} style={{ color }} title={item.artist}>
                {item.artist || ' '}
              </span>
              <span className="flex min-w-0 items-center gap-1.5">
                {item.path && missing.has(item.path) && (
                  <AlertTriangle size={14} className="shrink-0 text-bad" aria-label={t('playlist.fileNotFound')}>
                    <title>{t('playlist.fileNotFoundTitle', { path: item.path })}</title>
                  </AlertTriangle>
                )}
                {item.kind === 'voice' && (
                  <Mic size={14} className="shrink-0 text-info" aria-label={t('playlist.voiceTrack')}>
                    <title>{t('playlist.voiceTrackTitle')}</title>
                  </Mic>
                )}
                {item.kind === 'stream' && (
                  <Radio size={14} className="shrink-0 text-info" aria-label={t('playlist.stream')}>
                    <title>{`${t('playlist.stream')}: ${item.streamUrl ?? ''}`}</title>
                  </Radio>
                )}
                <span
                  className={`block truncate ${textTone} ${deckPlaying ? 'font-semibold' : ''}`}
                  style={{ color }}
                  title={item.path ?? item.streamUrl ?? item.title}
                >
                  {item.title}
                </span>
                {newsFile && !item.played && (
                  <span
                    className={`flex shrink-0 items-center gap-1 rounded px-1 text-[10px] font-medium ${newsFile.stale ? 'bg-bad text-on-fill' : 'bg-raise-2 text-muted'}`}
                  >
                    <Newspaper size={10} />
                    {newsFile.ageMinutes === null
                      ? t('playlist.newsBadgeMissing', { name: newsFile.name })
                      : t('playlist.newsBadge', { name: newsFile.name, minutes: newsFile.ageMinutes })}
                  </span>
                )}
                {item.linkNext && (
                  <Link2 size={14} className="shrink-0 text-info" aria-label={t('playlist.linkedTitle')}>
                    <title>{t('playlist.linkedTitle')}</title>
                  </Link2>
                )}
                {item.fallback && (
                  <span className="shrink-0 rounded bg-raise-2 px-1 text-[10px] font-medium uppercase text-muted" title={t('playlist.fallbackTitle')}>
                    {t('playlist.fallback')}
                  </span>
                )}
              </span>
              <span className="text-right text-sm tabular-nums text-warn" title={intro !== undefined ? t('deck.intro', { time: formatTime(intro) }) : undefined}>
                {intro !== undefined && !item.played ? formatTime(intro) : ''}
              </span>
              <span className="text-right text-sm tabular-nums text-ink-2">{formatTime(item.duration)}</span>
              <span className="flex justify-center">
                {deck && (
                  <span className={`w-6 rounded py-0.5 text-center text-xs font-bold ${deckPlaying ? 'bg-ok text-on-fill' : 'bg-raise-2 text-ink'}`}>
                    {deck}
                  </span>
                )}
              </span>
              <span className="relative flex justify-end">
                <button
                  type="button"
                  className={`${ICON_BUTTON} ${item.fixedTime ? 'text-warn' : item.fill || item.linkNext ? 'text-info' : ''}`}
                  onClick={event => {
                    const row = event.currentTarget.closest('li');
                    if (menu?.id === item.id) setMenu(null);
                    else if (row) openMenu(item.id, row);
                  }}
                  aria-haspopup="menu"
                  aria-expanded={menu?.id === item.id}
                  aria-label={t('playlist.actions', { title: item.title })}
                  title={t('playlist.actionsTitle')}
                >
                  <MoreHorizontal size={16} />
                </button>
                {menu?.id === item.id && (
                  <RowMenu place={menu.place} label={t('playlist.actions', { title: item.title })} onClose={() => setMenu(null)}>
                    {deckIds.map(id => (
                      <MenuItem key={id} icon={<Play size={14} />} disabled={deck === id} onSelect={() => load(id, item.id)}>
                        {t('playlist.loadInto', { id })}
                      </MenuItem>
                    ))}
                    <MenuItem icon={<SlidersHorizontal size={14} />} disabled={item.kind === 'stream'} onSelect={() => onEditMix(item)}>
                      {item.kind === 'stream' ? t('playlist.noMixForStream') : t('deck.mixEditor')}
                    </MenuItem>
                    <MenuItem icon={<Clock size={14} />} disabled={item.played || deckPlaying} onSelect={() => setTiming(item.id)}>
                      {item.fixedTime ? t('playlist.fixedTimeAt', { time: item.fixedTime }) : t('playlist.timing')}
                    </MenuItem>
                    {item.played ? (
                      <MenuItem icon={<RotateCcw size={14} />} onSelect={() => playoutService.setPlayed(item.id, false)}>
                        {t('playlist.markNotPlayed')}
                      </MenuItem>
                    ) : (
                      <MenuItem icon={<X size={14} />} disabled={!!deck} onSelect={() => playoutService.setPlayed(item.id, true)}>
                        {t('playlist.skip')}
                      </MenuItem>
                    )}
                    <MenuItem icon={<ArrowUp size={14} />} disabled={index === 0} onSelect={() => playoutService.movePlaylistItem(index, index - 1)}>
                      {t('playlist.moveUp')}
                    </MenuItem>
                    <MenuItem icon={<ArrowDown size={14} />} disabled={index === playlist.length - 1} onSelect={() => playoutService.movePlaylistItem(index, index + 1)}>
                      {t('playlist.moveDown')}
                    </MenuItem>
                    <MenuItem icon={<Trash2 size={14} />} danger disabled={deckPlaying} onSelect={() => playoutService.removeFromPlaylist(item.id)}>
                      {t('playlist.remove')}
                    </MenuItem>
                  </RowMenu>
                )}
                {timing === item.id && <FixedTimeEditor item={item} onClose={() => setTiming(null)} />}
              </span>
            </li>
          );
        })}
      </ol>
      {onAirId && !onAirInView && (
        <button
          type="button"
          onClick={() => scrollToOnAir('smooth')}
          className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-rule-2 bg-paper-2 px-3 py-1.5 text-sm font-medium text-ok shadow-lg hover:bg-raise-2"
        >
          <Crosshair size={14} /> {t('playlist.toOnAir')}
        </button>
      )}
    </section>
  );
};

/** After the user scrolled or clicked in the list, it does not follow the item on air for this long. */
const FOLLOW_PAUSE_MS = 20_000;

/** A played item's start time, explained: when it went off air, and whether it played in full. */
const playedTitle = (item: PlaylistItem, t: ReturnType<typeof useT>) => {
  if (item.startedAt === undefined || item.endedAt === undefined) return t('playlist.started');
  const start = clock(item.startedAt);
  const end = clock(item.endedAt);
  const played = (item.endedAt - item.startedAt) / 1000;
  // Taken over by the next item at its start-next point: the outro is left, that counts as whole
  const whole = item.ended === 'end' || (item.ended === 'handover' && (item.duration === undefined || item.duration - played <= HANDOVER_OUTRO_SECONDS));
  return whole
    ? t('playlist.playedWhole', { start, end })
    : t('playlist.playedCut', { start, end, played: formatTime(played), length: formatTime(item.duration) });
};

/** The most an outro can be that the next item plays over, for the item to count as played whole. */
const HANDOVER_OUTRO_SECONDS = 30;

/** Room a row's menu needs below its button, px. */
const MENU_HEIGHT = 300;

type MenuPlace = { right: number; top?: number; bottom?: number };

/** Under an element, right edges lined up; above it when there is no room below. */
const placeBelow = (element: HTMLElement): MenuPlace => {
  const anchor = element.getBoundingClientRect();
  const right = Math.max(8, window.innerWidth - anchor.right);
  return window.innerHeight - anchor.bottom < MENU_HEIGHT
    ? { right, bottom: window.innerHeight - anchor.top + 4 }
    : { right, top: anchor.bottom + 4 };
};

/** A row's actions: opens from the ⋯ button or a right click; arrow keys move, Escape closes. */
const RowMenu: React.FC<{ place: MenuPlace; label: string; onClose: () => void; children: React.ReactNode }> = ({ place, label, onClose, children }) => {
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

const MenuItem: React.FC<{ icon: React.ReactNode; disabled?: boolean; danger?: boolean; onSelect: () => void; children: React.ReactNode }> = ({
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

/** Sets the time of day at which automation starts an item. */
const FixedTimeEditor: React.FC<{ item: PlaylistItem; onClose: () => void }> = ({ item, onClose }) => {
  const t = useT();
  const [time, setTime] = useState(item.fixedTime ?? '');
  const [mode, setMode] = useState<FixedMode>(item.fixedMode ?? 'hard');
  const seconds = parseTimeOfDay(time);
  const valid = seconds !== null;
  const save = () => {
    if (seconds === null) return;
    // Always stored as 24-hour HH:MM[:SS]
    playoutService.setFixedTime(item.id, formatTimeOfDay(seconds), mode);
    onClose();
  };
  return (
    <div
      className="absolute right-0 top-9 z-20 w-80 space-y-3 rounded-md border border-rule bg-paper-2 p-3 text-sm shadow-lg"
      onKeyDown={event => {
        if (event.key === 'Escape') onClose();
        if (event.key === 'Enter') save();
      }}
      // Not a drag handle for the playlist row
      draggable
      onDragStart={event => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <label className="flex items-start gap-2 text-ink">
        <Switch checked={!!item.linkNext} onCheckedChange={checked => playoutService.setLinkNext(item.id, checked)} className="mt-0.5 shrink-0" />
        <span>
          <span className="font-medium">{t('timing.link')}</span>
          <span className="block text-xs text-muted">{t('timing.linkHelp')}</span>
        </span>
      </label>
      {!item.fixedTime && (
        <label className="flex items-start gap-2 text-ink">
          <Switch checked={!!item.fill} onCheckedChange={checked => playoutService.setFill(item.id, checked)} className="mt-0.5 shrink-0" />
          <span>
            <span className="font-medium">{t('timing.fill')}</span>
            <span className="block text-xs text-muted">{t('timing.fillHelp')}</span>
          </span>
        </label>
      )}
      <div className="border-t border-rule pt-3 font-semibold text-ink">{t('playlist.fixedTime')}</div>
      {/* Plain text, not <input type="time">: that follows the system's 12/24-hour setting */}
      <input
        type="text"
        inputMode="numeric"
        value={time}
        placeholder={t('fixed.placeholder')}
        onChange={event => setTime(event.target.value)}
        onBlur={() => seconds !== null && setTime(formatTimeOfDay(seconds))}
        className={`w-full rounded border bg-raise px-2 py-1 font-mono text-ink ${time && !valid ? 'border-bad' : 'border-rule'}`}
        aria-label={t('fixed.aria')}
        aria-invalid={!!time && !valid}
      />
      <p className="-mt-2 text-xs text-muted">{t('fixed.help')}</p>
      <div className="space-y-1" role="radiogroup" aria-label={t('fixed.howStarts')}>
        {([
          ['hard', t('fixed.hard')],
          ['soft', t('fixed.soft')],
        ] as Array<[FixedMode, string]>).map(([value, label]) => (
          <label key={value} className="flex items-start gap-2 text-ink-2">
            <input type="radio" name={`fixed-${item.id}`} checked={mode === value} onChange={() => setMode(value)} className="mt-1" />
            {label}
          </label>
        ))}
      </div>
      <p className="text-xs text-muted">{t('fixed.note')}</p>
      <div className="flex justify-between gap-2">
        <button
          type="button"
          className="rounded px-2 py-1 text-muted hover:bg-raise-2 hover:text-ink disabled:opacity-40"
          disabled={!item.fixedTime}
          onClick={() => {
            playoutService.setFixedTime(item.id, null);
            onClose();
          }}
        >
          {t('fixed.clear')}
        </button>
        <div className="flex gap-2">
          <button type="button" className="rounded px-2 py-1 text-muted hover:bg-raise-2 hover:text-ink" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="rounded bg-primary px-3 py-1 font-medium text-on-fill disabled:opacity-40" disabled={!valid} onClick={save}>
            {t('fixed.set')}
          </button>
        </div>
      </div>
    </div>
  );
};

/** 14:03:21 */
const clock = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
