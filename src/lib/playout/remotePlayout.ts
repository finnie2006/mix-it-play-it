import { CartColor, DeckId, displayTitle, PlaylistItem, TrackCues } from '@/lib/playout/model';
import { buildNowPlaying, END_WARNING_SECONDS, NowPlayingView } from '@/lib/playout/nowPlaying';
import type { DeckStatus, PlayoutSnapshot } from '@/services/playout/playoutService';

/** Playlist items sent to clients; a long playlist is cut here. */
export const MAX_REMOTE_PLAYLIST = 100;

export interface RemoteDeck {
  id: DeckId;
  status: DeckStatus;
  title: string | null;
  artist?: string;
  position: number;
  /** Play window with cues applied (seconds). */
  start: number;
  end?: number;
  fading: boolean;
}

export interface RemoteCart {
  id: string;
  /** Empty carts have no title. */
  title: string | null;
  color: CartColor;
  loop: boolean;
  playing: boolean;
  position: number;
  start: number;
  end?: number;
}

export interface RemotePlaylistItem {
  id: string;
  title: string;
  duration?: number;
  played: boolean;
  missing: boolean;
  /** The player it is loaded in, if any. */
  deck?: DeckId;
  playing: boolean;
  fixedTime?: string;
  voice: boolean;
  /** An internet stream (missing from older servers). */
  stream?: boolean;
  /** Starts the next item by itself (missing from older servers). */
  linked?: boolean;
  /** Part of the block that ends on the next fixed time (missing from older servers). */
  fill?: boolean;
}

/**
 * The playout of the sync server as plain data: what a client shows in
 * "Server playout". Read-only, built a few times a second on the server.
 */
export interface RemotePlayoutState {
  automation: boolean;
  decks: RemoteDeck[];
  playlist: RemotePlaylistItem[];
  /** Items in the playlist in total (the list above can be cut). */
  playlistTotal: number;
  nowPlaying: NowPlayingView | null;
  carts: RemoteCart[];
  cartColumns: number;
  /** The server lets clients operate its playout (Studio Sync setting on the server). */
  controllable?: boolean;
  /** Players with their fader-start channel, for the dashboard labels (missing from older servers). */
  dashboardPlayers?: Array<{ id: DeckId; channel: number; threshold: number }>;
}

export function buildRemotePlayout(
  snapshot: Pick<PlayoutSnapshot, 'settings' | 'deckIds' | 'decks' | 'missing'> & Partial<Pick<PlayoutSnapshot, 'carts'>>,
  getCues: (item: PlaylistItem) => TrackCues,
  now: number,
): RemotePlayoutState {
  const { settings, deckIds, decks, missing, carts = [] } = snapshot;
  const deckOf = new Map(deckIds.flatMap(id => (decks[id].item ? [[decks[id].item!.id, id] as const] : [])));
  return {
    automation: !!settings.automation,
    decks: deckIds.map(id => {
      const deck = decks[id];
      return {
        id,
        status: deck.status,
        title: deck.item?.title ?? null,
        artist: deck.item?.artist || undefined,
        position: deck.position,
        start: deck.start,
        end: deck.end,
        fading: deck.fading,
      };
    }),
    playlist: settings.playlist.slice(0, MAX_REMOTE_PLAYLIST).map(item => {
      const deck = deckOf.get(item.id);
      return {
        id: item.id,
        title: displayTitle(item),
        duration: item.duration,
        played: !!item.played,
        missing: !!item.path && missing.has(item.path),
        deck,
        playing: !!deck && decks[deck].status === 'playing',
        fixedTime: item.fixedTime,
        voice: item.kind === 'voice',
        stream: item.kind === 'stream' || undefined,
        linked: item.linkNext || undefined,
        fill: item.fill || undefined,
      };
    }),
    playlistTotal: settings.playlist.length,
    nowPlaying: buildNowPlaying(snapshot, getCues, now),
    carts: carts.map(cart => ({
      id: cart.slot.id,
      title: cart.slot.track ? cart.slot.label || cart.slot.track.title : null,
      color: cart.slot.color,
      loop: cart.slot.loop,
      playing: cart.playing,
      position: cart.position,
      start: cart.start,
      end: cart.end,
    })),
    cartColumns: settings.cartwall.columns,
  };
}

/**
 * Moves the countdowns and positions on by the time since the state was
 * received, so the client's view keeps running smoothly between polls.
 * Elapsed time is measured on the client's own clock (no clock skew).
 */
export function advanceRemotePlayout(state: RemotePlayoutState, elapsedSeconds: number): RemotePlayoutState {
  const dt = Math.max(0, elapsedSeconds);
  if (dt === 0) return state;
  const anyPlaying = state.decks.some(deck => deck.status === 'playing');
  const anyCart = state.carts?.some(cart => cart.playing);
  const less = (value: number | undefined) => (value === undefined ? undefined : Math.max(0, value - dt));
  const view = state.nowPlaying;
  let nowPlaying = view;
  if (view && view.onAir) {
    const left = less(view.left);
    const introLeft = less(view.introLeft);
    nowPlaying = {
      ...view,
      left,
      introLeft: introLeft === 0 ? undefined : introLeft,
      ending: left !== undefined && left <= END_WARNING_SECONDS,
      playlistLeft: less(view.playlistLeft),
    };
  }
  return {
    ...state,
    nowPlaying,
    decks: anyPlaying
      ? state.decks.map(deck => {
          if (deck.status !== 'playing') return deck;
          const position = deck.position + dt;
          return { ...deck, position: deck.end !== undefined ? Math.min(deck.end, position) : position };
        })
      : state.decks,
    carts: anyCart
      ? state.carts.map(cart => (cart.playing
          ? { ...cart, position: cart.end !== undefined ? Math.min(cart.end, cart.position + dt) : cart.position + dt }
          : cart))
      : state.carts,
  };
}
