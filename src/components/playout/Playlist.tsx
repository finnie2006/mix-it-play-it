import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowDownToLine, ArrowUp, Clock, Link2, ListMusic, Mic, Newspaper, Plus, Radio, RotateCcw, SlidersHorizontal, Trash2, Undo2, X } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { DeckId, FixedMode, PlaylistItem, PlayoutSettings, PlayoutTrack, formatTime, formatTimeOfDay, parseTimeOfDay } from '@/lib/playout/model';
import { playoutService } from '@/services/playout/playoutService';
import type { DeckSnapshot, NewsStatus } from '@/services/playout/playoutService';
import { planPlaylist, toTopOfHour } from '@/lib/playout/schedule';
import { dragHasAudio, droppedAudio, pickAudio } from '@/services/playout/pickAudio';
import { VoiceTrackRecorder } from './VoiceTrackRecorder';
import { PlaylistsDialog } from './PlaylistsDialog';
import { StreamDialog } from './StreamDialog';
import { useT } from '@/i18n/useT';
import { useCatalog } from '@/hooks/useCatalog';
import { trackColor } from '@/lib/playout/catalog';
import { locale } from '@/i18n/i18n';

interface PlaylistProps {
  settings: PlayoutSettings;
  /** Players in use. */
  deckIds: DeckId[];
  playingDecks: Set<DeckId>;
  decks: Record<DeckId, DeckSnapshot>;
  /** Paths that cannot be read. */
  missing: ReadonlySet<string>;
  /** News files, for their age next to the items that play them. */
  news: NewsStatus[];
  canUndo: boolean;
  onRefused: (message: string) => void;
  onEditMix: (track: PlayoutTrack) => void;
}

const ICON_BUTTON = 'flex h-8 w-8 items-center justify-center rounded text-muted hover:bg-raise-2 hover:text-ink disabled:pointer-events-none disabled:opacity-30';

export const Playlist: React.FC<PlaylistProps> = ({ settings, deckIds, playingDecks, decks, missing, news, canUndo, onRefused, onEditMix }) => {
  const t = useT();
  const { playlist, deckItems } = settings;
  const { catalog } = useCatalog();
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [timing, setTiming] = useState<string | null>(null);
  const loadedIn = (itemId: string) => deckIds.find(id => deckItems[id] === itemId);
  const upcoming = playlist.filter(item => !item.played);
  const upcomingSeconds = upcoming.reduce((sum, item) => sum + (item.duration ?? 0), 0);
  const missingCount = upcoming.filter(item => item.path && missing.has(item.path)).length;

  // Wall clock for the start times; a second is fine enough
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Fixed times, and fill blocks backtimed to them
  const timed = useMemo(
    () => playoutService.scheduled(now),
    // The schedule follows the playlist and the clock
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [playlist, now],
  );
  const plan = useMemo(
    () => planPlaylist(
      // Missing files are skipped on air, so they take no time
      playlist.filter(item => !(item.path && missing.has(item.path))),
      deckIds.map(id => ({ itemId: decks[id].item?.id ?? null, playing: decks[id].status === 'playing', position: decks[id].position })),
      item => playoutService.getCues(item),
      now,
      { starts: timed, softMaxLate: settings.broadcast.softMaxLate },
    ),
    // decks changes ten times a second while playing; the plan only needs whole seconds
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [playlist, deckIds, missing, now, timed, settings.broadcast.softMaxLate],
  );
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
  const toHour = plan.end !== null && upcoming.length ? toTopOfHour(plan.end, now) : null;

  const addFiles = async () => playoutService.addToPlaylist(await pickAudio(true));

  const load = (deck: DeckId, itemId: string) => {
    if (!playoutService.loadItemIntoDeck(deck, itemId)) {
      onRefused(t('playlist.refused', { id: deck }));
    }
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
    <section aria-label={t('playlist.title')} className="flex h-full min-h-[20rem] flex-col rounded-lg border border-rule bg-paper-2">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-3">
        <div className="flex items-center gap-2">
          <ListMusic size={18} className="text-muted" />
          <h3 className="font-semibold text-ink">{t('playlist.title')}</h3>
          <span className="text-sm text-muted">
            {t('playlist.toGo', { count: upcoming.length, time: formatTime(upcomingSeconds) })}
          </span>
          {plan.end !== null && upcoming.length > 0 && (
            <span
              className="text-sm text-muted"
              title={plan.estimated ? t('nowPlaying.estimated') : t('playlist.whenLast')}
            >
              {t('playlist.ends')} <span className="font-mono tabular-nums text-ink-2">{clock(plan.end)}</span>
              {toHour !== null && Math.abs(toHour) < 3600 && (
                <span className={`ml-1 font-mono tabular-nums ${toHour < 0 ? 'text-warn' : 'text-ink-2'}`}>
                  {toHour >= 0 ? t('playlist.beforeHour', { time: formatTime(toHour) }) : t('playlist.pastHour', { time: formatTime(-toHour) })}
                </span>
              )}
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
          <button
            type="button"
            onClick={() => playoutService.clearPlayed()}
            className="rounded px-2 py-1 text-sm text-muted hover:bg-raise-2 hover:text-ink"
          >
            {t('playlist.clearPlayed')}
          </button>
          <button
            type="button"
            onClick={() => playoutService.clearPlaylist()}
            className="rounded px-2 py-1 text-sm text-muted hover:bg-raise-2 hover:text-ink"
            disabled={playlist.length === 0}
          >
            {t('playlist.clearAll')}
          </button>
          <PlaylistsDialog playlist={playlist} className="flex items-center gap-1 rounded px-2 py-1 text-sm text-ink-2 hover:bg-raise-2 hover:text-ink" />
          <StreamDialog className="flex items-center gap-1 rounded px-2 py-1 text-sm text-ink-2 hover:bg-raise-2 hover:text-ink" />
          <button
            type="button"
            onClick={() => void addFiles()}
            className="flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-fill hover:opacity-90"
          >
            <Plus size={16} /> {t('playlist.addAudio')}
          </button>
        </div>
      </header>

      <ol
        className="min-h-0 flex-1 overflow-y-auto"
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
          return (
            <li
              key={item.id}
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
              className={`group grid cursor-grab grid-cols-[2rem_4.25rem_1fr_auto_auto] items-center gap-2 border-b border-rule/60 px-3 py-1.5 ${
                dropIndex === index ? 'border-t-2 border-t-focus' : ''
              } ${dropIndex === index + 1 && index === playlist.length - 1 ? 'border-b-2 border-b-focus' : ''} ${
                deckPlaying ? 'bg-ok-soft' : deck ? 'bg-raise' : ''
              } ${item.played ? 'opacity-45' : ''}`}
            >
              <span className="text-right font-mono text-xs text-muted">{index + 1}</span>
              {item.fixedTime && !deckPlaying && !item.played ? (
                <span
                  className={`flex items-center gap-0.5 font-mono text-xs font-semibold tabular-nums ${item.fixedMode === 'soft' ? 'text-info' : 'text-warn'}`}
                  title={item.fixedMode === 'soft'
                    ? t('playlist.fixedSoftTitle', { time: item.fixedTime })
                    : t('playlist.fixedHardTitle', { time: item.fixedTime })}
                >
                  <Clock size={11} className="shrink-0" />
                  {item.fixedTime}
                </span>
              ) : (
                <span
                  className={`flex items-center gap-0.5 font-mono text-xs tabular-nums ${
                    deckPlaying ? 'font-bold text-ok' : fillEnd !== undefined ? 'text-info' : plan.estimated ? 'text-muted' : 'text-ink-2'
                  }`}
                  title={fillEnd !== undefined && !deckPlaying
                    ? t('playlist.fillTitle', { time: clock(fillEnd) })
                    : plan.starts.has(item.id) ? (plan.estimated ? t('playlist.expectedIfNow') : t('playlist.expected')) : undefined}
                >
                  {fillEnd !== undefined && !deckPlaying && <ArrowDownToLine size={11} className="shrink-0" />}
                  {deckPlaying ? t('playlist.onAir') : plan.starts.has(item.id) ? clock(plan.starts.get(item.id)!) : ''}
                </span>
              )}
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
                  className={`block truncate ${item.played ? 'text-muted line-through' : 'text-ink'}`}
                  style={{ color: item.path && !item.played ? trackColor(catalog.tracks[item.path], catalog.columns) : undefined }}
                  title={item.path ?? item.streamUrl ?? item.title}
                >
                  {item.artist && <span className="opacity-85">{item.artist} – </span>}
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
              <span className="flex items-center gap-2">
                {deck && (
                  <span className={`rounded px-1.5 font-mono text-xs font-bold ${deckPlaying ? 'bg-ok text-on-fill' : 'bg-raise-2 text-ink'}`}>
                    {deck}
                  </span>
                )}
                <span className="w-12 text-right font-mono text-sm tabular-nums text-ink-2">{formatTime(item.duration)}</span>
              </span>
              <span className="flex items-center opacity-60 group-hover:opacity-100 group-focus-within:opacity-100">
                {deckIds.map(id => (
                  <button
                    key={id}
                    type="button"
                    className={`${ICON_BUTTON} font-mono text-xs font-bold`}
                    onClick={() => load(id, item.id)}
                    disabled={deck === id}
                    title={t('playlist.loadInto', { id })}
                    aria-label={t('playlist.loadIntoAria', { title: item.title, id })}
                  >
                    {id}
                  </button>
                ))}
                <button
                  type="button"
                  className={ICON_BUTTON}
                  onClick={() => onEditMix(item)}
                  disabled={item.kind === 'stream'}
                  title={item.kind === 'stream' ? t('playlist.noMixForStream') : t('deck.mixEditor')}
                >
                  <SlidersHorizontal size={14} />
                </button>
                <span className="relative">
                  <button
                    type="button"
                    className={`${ICON_BUTTON} ${item.fixedTime ? 'text-warn' : item.fill || item.linkNext ? 'text-info' : ''}`}
                    onClick={() => setTiming(current => (current === item.id ? null : item.id))}
                    disabled={item.played || deckPlaying}
                    title={item.fixedTime ? t('playlist.fixedTimeAt', { time: item.fixedTime }) : t('playlist.timing')}
                    aria-expanded={timing === item.id}
                  >
                    <Clock size={14} />
                  </button>
                  {timing === item.id && <FixedTimeEditor item={item} onClose={() => setTiming(null)} />}
                </span>
                {item.played ? (
                  <button type="button" className={ICON_BUTTON} onClick={() => playoutService.setPlayed(item.id, false)} title={t('playlist.markNotPlayed')}>
                    <RotateCcw size={14} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className={ICON_BUTTON}
                    onClick={() => playoutService.setPlayed(item.id, true)}
                    disabled={!!deck}
                    title={t('playlist.skip')}
                  >
                    <X size={14} />
                  </button>
                )}
                <button type="button" className={ICON_BUTTON} onClick={() => playoutService.movePlaylistItem(index, index - 1)} disabled={index === 0} title={t('playlist.moveUp')}>
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  className={ICON_BUTTON}
                  onClick={() => playoutService.movePlaylistItem(index, index + 1)}
                  disabled={index === playlist.length - 1}
                  title={t('playlist.moveDown')}
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  className={ICON_BUTTON}
                  onClick={() => playoutService.removeFromPlaylist(item.id)}
                  disabled={deckPlaying}
                  title={t('playlist.remove')}
                >
                  <Trash2 size={14} />
                </button>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
};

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
