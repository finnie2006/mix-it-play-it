import { PlaylistItem, adTagFrom, isStreamUrl, newId, titleFromPath } from './model';

/** Playlist items as they are saved: without what only holds for this broadcast. */
export const toSavedItems = (playlist: PlaylistItem[]): Array<Partial<PlaylistItem>> =>
  playlist
    .filter(item => (item.path || item.streamUrl) && !item.hourly)
    .map(item => {
      const rest: Partial<PlaylistItem> = { ...item };
      for (const key of ['id', 'played', 'startedAt', 'endedAt', 'ended', 'blobUrl', 'fallback', 'planAt'] as const) delete rest[key];
      return rest;
    });

/** A stream without a planned length (from an M3U file) gets this one. */
const DEFAULT_STREAM_SECONDS = 3600;

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
const positive = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined);

/** Saved or imported items as new playlist items; anything that is not one is left out. */
export const fromSavedItems = (raw: unknown): PlaylistItem[] => {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((value: unknown): PlaylistItem[] => {
    if (!value || typeof value !== 'object') return [];
    const item = value as Record<string, unknown>;
    const stream = isStreamUrl(item.streamUrl) ? item.streamUrl.trim() : undefined;
    const path = stream ? undefined : text(item.path);
    if (!stream && !path) return [];
    const fixedTime = text(item.fixedTime);
    const result: PlaylistItem = {
      id: newId('trk'),
      title: text(item.title) ?? (stream ?? titleFromPath(path!)),
      artist: text(item.artist),
      path,
      duration: positive(item.duration) ?? (stream ? DEFAULT_STREAM_SECONDS : undefined),
      album: text(item.album),
      year: positive(item.year),
      genre: text(item.genre),
      bpm: positive(item.bpm),
    };
    if (stream) Object.assign(result, { kind: 'stream', streamUrl: stream, silenceTimeout: typeof item.silenceTimeout === 'number' ? item.silenceTimeout : undefined });
    else if (item.kind === 'voice' || item.kind === 'music') result.kind = item.kind;
    if (fixedTime) Object.assign(result, { fixedTime, fixedMode: item.fixedMode === 'soft' ? 'soft' : 'hard' });
    if (item.fill === true) result.fill = true;
    if (item.linkNext === true) result.linkNext = true;
    const ad = adTagFrom(item.ad);
    if (ad) result.ad = ad;
    return [result];
  });
};
