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

  it('adds the campaign and block of a commercial', () => {
    const start = new Date(2026, 10, 28, 14, 29, 0).getTime();
    const row = asRunLine({
      startedAt: start, endedAt: start + 25_000, duration: 25, source: 'player', player: 'B', artist: 'Bakkerij', title: 'Kerstbrood', path: '/ads/k.mp3', ended: 'end',
      ad: { kind: 'spot', block: 'Half', campaignId: 'c1', campaign: 'Kerst', advertiser: 'Bakkerij' },
    });
    expect(row.line).toBe('2026-11-28;14:29:00;14:29:25;25;25;player;B;Bakkerij;Kerstbrood;;;;/ads/k.mp3;end;c1;Kerst;Bakkerij;Half;spot');
    expect(asRunLine({ startedAt: start, endedAt: start, title: 'x', ad: { kind: 'nonsense' } }).line.split(';')).toHaveLength(14);
  });

  it('refuses entries without valid times', () => {
    expect(asRunLine({ startedAt: 10, endedAt: 5, title: 'x' })).toBeNull();
    expect(asRunLine(null)).toBeNull();
  });
});
