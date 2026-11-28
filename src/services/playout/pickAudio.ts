import { newId, type PlayoutTrack } from '@/lib/playout/model';
import { tracksFromFiles, tracksFromPaths } from './playoutService';

/**
 * Lets the user choose audio files. In the desktop app the files are remembered
 * by path; in a plain browser they only last for this session.
 */
export const pickAudio = async (multiple = true): Promise<PlayoutTrack[]> => {
  const api = window.electronAPI?.playout;
  if (api) return tracksFromPaths(await api.pickFiles(multiple));

  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'audio/*';
    input.multiple = multiple;
    input.addEventListener('change', () => resolve(tracksFromFiles(Array.from(input.files ?? []))), { once: true });
    input.addEventListener('cancel', () => resolve([]), { once: true });
    input.click();
  });
};

export const TRACK_DRAG_TYPE = 'application/x-playout-track';

/** Lets a library row be dragged onto the playlist, a player or a cart. */
export const startTrackDrag = (event: React.DragEvent, tracks: PlayoutTrack[]) => {
  event.dataTransfer.setData(TRACK_DRAG_TYPE, JSON.stringify(tracks));
  event.dataTransfer.effectAllowed = 'copy';
};

/** Tracks from a drop: library rows or audio files (empty when the drag carried neither). */
export const droppedAudio = (event: React.DragEvent): PlayoutTrack[] => {
  const dragged = event.dataTransfer.getData(TRACK_DRAG_TYPE);
  if (dragged) {
    try {
      // Fresh ids: the same library row can be dropped more than once
      return (JSON.parse(dragged) as PlayoutTrack[]).map(track => ({ ...track, id: newId('trk') }));
    } catch {
      return [];
    }
  }
  return tracksFromFiles(Array.from(event.dataTransfer.files ?? []));
};

export const dragHasAudio = (event: React.DragEvent) => {
  const types = Array.from(event.dataTransfer.types);
  return types.includes('Files') || types.includes(TRACK_DRAG_TYPE);
};
