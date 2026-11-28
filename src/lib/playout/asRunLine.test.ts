import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: {}, BrowserWindow: {}, dialog: {}, ipcMain: {}, shell: {}, protocol: {} }));
vi.mock('music-metadata', () => ({}));

// @ts-expect-error plain JS module of the Electron main process
const { asRunLine } = await import('../../../electron/broadcastMain.js');

describe('as-run log line', () => {
  it('writes date, times, lengths and quotes fields with separators', () => {
    const start = new Date(2026, 10, 28, 14, 3, 21).getTime();
    const row = asRunLine({
      startedAt: start, endedAt: start + 185_400, duration: 190.2, source: 'player', player: 'A',
      artist: 'Band; The', title: 'Say "hi"', path: '/m/a.mp3', ended: 'end',
    });
    expect(row.date).toBe('2026-11-28');
    expect(row.line).toBe('2026-11-28;14:03:21;14:06:26;185;190;player;A;"Band; The";"Say ""hi""";;;;/m/a.mp3;end');
  });

  it('refuses entries without valid times', () => {
    expect(asRunLine({ startedAt: 10, endedAt: 5, title: 'x' })).toBeNull();
    expect(asRunLine(null)).toBeNull();
  });
});
