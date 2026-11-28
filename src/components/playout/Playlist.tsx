import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Clock, ListMusic, Mic, Plus, RotateCcw, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { DeckId, FixedMode, PlaylistItem, PlayoutSettings, PlayoutTrack, formatTime, formatTimeOfDay, parseTimeOfDay } from '@/lib/playout/model';
import { playoutService } from '@/services/playout/playoutService';
import type { DeckSnapshot } from '@/services/playout/playoutService';
import { planPlaylist, toTopOfHour } from '@/lib/playout/schedule';
import { dragHasAudio, droppedAudio, pickAudio } from '@/services/playout/pickAudio';
import { VoiceTrackRecorder } from './VoiceTrackRecorder';

interface PlaylistProps {
  settings: PlayoutSettings;
  /** Players in use. */
  deckIds: DeckId[];
  playingDecks: Set<DeckId>;
  decks: Record<DeckId, DeckSnapshot>;
  /** Paths that cannot be read. */
  missing: ReadonlySet<string>;
  onRefused: (message: string) => void;
  onEditMix: (track: PlayoutTrack) => void;
}

const ICON_BUTTON = 'flex h-8 w-8 items-center justify-center rounded text-muted hover:bg-raise-2 hover:text-ink disabled:pointer-events-none disabled:opacity-30';

export const Playlist: React.FC<PlaylistProps> = ({ settings, deckIds, playingDecks, decks, missing, onRefused, onEditMix }) => {
  const { playlist, deckItems } = settings;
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

  const plan = useMemo(
    () => planPlaylist(
      // Missing files are skipped on air, so they take no time
      playlist.filter(item => !(item.path && missing.has(item.path))),
      deckIds.map(id => ({ itemId: decks[id].item?.id ?? null, playing: decks[id].status === 'playing', position: decks[id].position })),
      item => playoutService.getCues(item),
      now,
    ),
    // decks changes ten times a second while playing; the plan only needs whole seconds
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [playlist, deckIds, missing, now],
  );
  const toHour = plan.end !== null && upcoming.length ? toTopOfHour(plan.end, now) : null;

  const addFiles = async () => playoutService.addToPlaylist(await pickAudio(true));

  const load = (deck: DeckId, itemId: string) => {
    if (!playoutService.loadItemIntoDeck(deck, itemId)) {
      onRefused(`Player ${deck} is playing. Stop it first, or load into the other player.`);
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
    <section aria-label="Playlist" className="flex h-full min-h-[20rem] flex-col rounded-lg border border-rule bg-paper-2">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-3">
        <div className="flex items-center gap-2">
          <ListMusic size={18} className="text-muted" />
          <h3 className="font-semibold text-ink">Playlist</h3>
          <span className="text-sm text-muted">
            {upcoming.length} to go · {formatTime(upcomingSeconds)}
          </span>
          {plan.end !== null && upcoming.length > 0 && (
            <span
              className="text-sm text-muted"
              title={plan.estimated ? 'Nothing is playing: times assume the next item starts now' : 'When the last item hands over'}
            >
              · ends <span className="font-mono tabular-nums text-ink-2">{clock(plan.end)}</span>
              {toHour !== null && Math.abs(toHour) < 3600 && (
                <span className={`ml-1 font-mono tabular-nums ${toHour < 0 ? 'text-warn' : 'text-ink-2'}`}>
                  ({toHour >= 0 ? `${formatTime(toHour)} before` : `${formatTime(-toHour)} past`} the hour)
                </span>
              )}
            </span>
          )}
          {missingCount > 0 && (
            <span className="flex items-center gap-1 text-sm font-medium text-bad">
              <AlertTriangle size={14} /> {missingCount} missing
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm text-ink-2" title="After a player stops, load the next item into it">
            <Switch checked={settings.autoLoadNext} onCheckedChange={checked => playoutService.setAutoLoadNext(checked)} />
            Auto-load next
          </label>
          <VoiceTrackRecorder onRecorded={onEditMix} />
          <button
            type="button"
            onClick={() => playoutService.clearPlayed()}
            className="rounded px-2 py-1 text-sm text-muted hover:bg-raise-2 hover:text-ink"
          >
            Clear played
          </button>
          <button
            type="button"
            onClick={() => playoutService.clearPlaylist()}
            className="rounded px-2 py-1 text-sm text-muted hover:bg-raise-2 hover:text-ink"
            disabled={playlist.length === 0}
          >
            Clear all
          </button>
          <button
            type="button"
            onClick={() => void addFiles()}
            className="flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-fill hover:opacity-90"
          >
            <Plus size={16} /> Add audio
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
            <span className="text-ink-2">The playlist is empty</span>
            <span className="text-sm">Drag tracks from the library, drop audio files here or use “Add audio”. The players load from the top, taking turns.</span>
          </li>
        )}
        {playlist.map((item, index) => {
          const deck = loadedIn(item.id);
          const deckPlaying = deck ? playingDecks.has(deck) : false;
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
                    ? `Fixed time ${item.fixedTime} (soft): follows the item on air from then on (automation)`
                    : `Fixed time ${item.fixedTime} (hard): starts exactly then, the item on air fades out (automation)`}
                >
                  <Clock size={11} className="shrink-0" />
                  {item.fixedTime}
                </span>
              ) : (
                <span
                  className={`font-mono text-xs tabular-nums ${deckPlaying ? 'font-bold text-ok' : plan.estimated ? 'text-muted' : 'text-ink-2'}`}
                  title={plan.starts.has(item.id) ? (plan.estimated ? 'Expected start, if the next item starts now' : 'Expected start') : undefined}
                >
                  {deckPlaying ? 'ON AIR' : plan.starts.has(item.id) ? clock(plan.starts.get(item.id)!) : ''}
                </span>
              )}
              <span className="flex min-w-0 items-center gap-1.5">
                {item.path && missing.has(item.path) && (
                  <AlertTriangle size={14} className="shrink-0 text-bad" aria-label="File not found">
                    <title>{`File not found or not readable: ${item.path}`}</title>
                  </AlertTriangle>
                )}
                {item.kind === 'voice' && (
                  <Mic size={14} className="shrink-0 text-info" aria-label="Voice track">
                    <title>Voice track: the other players duck while it plays</title>
                  </Mic>
                )}
                <span className={`block truncate ${item.played ? 'text-muted line-through' : 'text-ink'}`} title={item.path ?? item.title}>
                  {item.artist && <span className="text-ink-2">{item.artist} – </span>}
                  {item.title}
                </span>
                {item.fallback && (
                  <span className="shrink-0 rounded bg-raise-2 px-1 text-[10px] font-medium uppercase text-muted" title="Added from the fallback folder">
                    fallback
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
                    title={`Load into player ${id}`}
                    aria-label={`Load ${item.title} into player ${id}`}
                  >
                    {id}
                  </button>
                ))}
                <button type="button" className={ICON_BUTTON} onClick={() => onEditMix(item)} title="Mix editor">
                  <SlidersHorizontal size={14} />
                </button>
                <span className="relative">
                  <button
                    type="button"
                    className={`${ICON_BUTTON} ${item.fixedTime ? 'text-warn' : ''}`}
                    onClick={() => setTiming(t => (t === item.id ? null : item.id))}
                    disabled={item.played || deckPlaying}
                    title={item.fixedTime ? `Fixed time ${item.fixedTime}` : 'Fixed time'}
                    aria-expanded={timing === item.id}
                  >
                    <Clock size={14} />
                  </button>
                  {timing === item.id && <FixedTimeEditor item={item} onClose={() => setTiming(null)} />}
                </span>
                {item.played ? (
                  <button type="button" className={ICON_BUTTON} onClick={() => playoutService.setPlayed(item.id, false)} title="Mark as not played">
                    <RotateCcw size={14} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className={ICON_BUTTON}
                    onClick={() => playoutService.setPlayed(item.id, true)}
                    disabled={!!deck}
                    title="Skip (mark as played)"
                  >
                    <X size={14} />
                  </button>
                )}
                <button type="button" className={ICON_BUTTON} onClick={() => playoutService.movePlaylistItem(index, index - 1)} disabled={index === 0} title="Move up">
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  className={ICON_BUTTON}
                  onClick={() => playoutService.movePlaylistItem(index, index + 1)}
                  disabled={index === playlist.length - 1}
                  title="Move down"
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  className={ICON_BUTTON}
                  onClick={() => playoutService.removeFromPlaylist(item.id)}
                  disabled={deckPlaying}
                  title="Remove"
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
      className="absolute right-0 top-9 z-20 w-64 space-y-3 rounded-md border border-rule bg-paper-2 p-3 text-sm shadow-lg"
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
      <div className="font-semibold text-ink">Fixed time</div>
      {/* Plain text, not <input type="time">: that follows the system's 12/24-hour setting */}
      <input
        type="text"
        inputMode="numeric"
        value={time}
        autoFocus
        placeholder="HH:MM or HH:MM:SS"
        onChange={event => setTime(event.target.value)}
        onBlur={() => seconds !== null && setTime(formatTimeOfDay(seconds))}
        className={`w-full rounded border bg-raise px-2 py-1 font-mono text-ink ${time && !valid ? 'border-bad' : 'border-rule'}`}
        aria-label="Time of day (24-hour)"
        aria-invalid={!!time && !valid}
      />
      <p className="-mt-2 text-xs text-muted">24-hour clock, e.g. 14:00 or 1400</p>
      <div className="space-y-1" role="radiogroup" aria-label="How it starts">
        {([
          ['hard', 'Hard: on the second, the item on air fades out'],
          ['soft', 'Soft: after the item on air'],
        ] as Array<[FixedMode, string]>).map(([value, label]) => (
          <label key={value} className="flex items-start gap-2 text-ink-2">
            <input type="radio" name={`fixed-${item.id}`} checked={mode === value} onChange={() => setMode(value)} className="mt-1" />
            {label}
          </label>
        ))}
      </div>
      <p className="text-xs text-muted">Only while automation is on. The item is moved up and loaded 15 seconds before.</p>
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
          Clear
        </button>
        <div className="flex gap-2">
          <button type="button" className="rounded px-2 py-1 text-muted hover:bg-raise-2 hover:text-ink" onClick={onClose}>Cancel</button>
          <button type="button" className="rounded bg-primary px-3 py-1 font-medium text-on-fill disabled:opacity-40" disabled={!valid} onClick={save}>
            Set
          </button>
        </div>
      </div>
    </div>
  );
};

/** 14:03:21 */
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
