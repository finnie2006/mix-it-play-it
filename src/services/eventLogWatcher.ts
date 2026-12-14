import { diffWatch, SeenItems, WatchState } from '@/lib/eventLog';
import { displayTitle } from '@/lib/playout/model';
import { eventLog } from './eventLogService';
import { playoutService, PlayoutSnapshot } from './playout/playoutService';
import { silenceDetectionService } from './silenceDetectionService';

/** Often enough to catch a cart of a second, light enough to run all day. */
const WATCH_MS = 500;

export const watchState = (snapshot: PlayoutSnapshot): WatchState => ({
  decks: snapshot.deckIds.map(id => {
    const deck = snapshot.decks[id];
    return {
      id,
      item: deck.item?.id ?? null,
      title: deck.item ? displayTitle(deck.item) : '',
      playing: deck.status === 'playing',
      error: deck.error ?? null,
    };
  }),
  carts: snapshot.carts.map((cart, index) => ({
    id: cart.slot.id,
    label: cart.slot.label || (cart.slot.track ? displayTitle(cart.slot.track) : `#${index + 1}`),
    playing: cart.playing,
  })),
  automation: snapshot.settings.automation,
  outputsLost: [...snapshot.outputsLost],
  newsStale: snapshot.news.filter(n => n.stale).map(n => n.name),
  lastAction: snapshot.broadcast.lastAction,
});

/**
 * Fills the log from the playout and the silence alarm, until the returned function is
 * called. Runs in the main window only (the windows of the page share its services).
 */
export function startEventLog(): () => void {
  const seen = new SeenItems();
  let prev = watchState(playoutService.getSnapshot());
  // What already plays at the start is not news, but must not be logged as new later on either
  for (const deck of prev.decks) if (deck.playing && deck.item) seen.first(deck.item);
  eventLog.add({ kind: 'system', level: 'info', key: 'log.started' });

  const timer = setInterval(() => {
    const next = watchState(playoutService.getSnapshot());
    for (const entry of diffWatch(prev, next, seen)) eventLog.add(entry);
    prev = next;
  }, WATCH_MS);

  // Called at once with the current state, and again on stop and acknowledge: log changes only
  let silent = silenceDetectionService.getAlarmState().isActive;
  const stopSilence = silenceDetectionService.onAlarmChange(state => {
    if (state.isActive === silent) return;
    silent = state.isActive;
    eventLog.add(state.isActive
      ? { kind: 'alert', level: 'bad', key: 'log.silence' }
      : { kind: 'alert', level: 'ok', key: 'log.silenceOver' });
  });

  return () => {
    clearInterval(timer);
    stopSilence();
  };
}
