/**
 * What the broadcast dashboard shows besides the meters. Set in the playout settings
 * (Dashboard); the browser dashboard receives it in the snapshot.
 */
export interface BoardOptions {
  clock: 'analog' | 'digital' | 'hidden';
  /** The bar with what plays and what comes next. */
  nowPlaying: boolean;
  /** The bar at the bottom: mixer, scene, silence detection. */
  statusBar: boolean;
  /** The pinned note and this hour's presenter notes. */
  notes: boolean;
}

export const DEFAULT_BOARD: BoardOptions = { clock: 'analog', nowPlaying: true, statusBar: true, notes: false };

export const BOARD_KEY = 'dashboard-board';

export function readBoard(raw: unknown): BoardOptions {
  const stored = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const flag = (name: 'nowPlaying' | 'statusBar' | 'notes') => (typeof stored[name] === 'boolean' ? stored[name] as boolean : DEFAULT_BOARD[name]);
  return {
    clock: stored.clock === 'digital' || stored.clock === 'hidden' ? stored.clock : 'analog',
    nowPlaying: flag('nowPlaying'),
    statusBar: flag('statusBar'),
    notes: flag('notes'),
  };
}

export function loadBoard(): BoardOptions {
  try {
    return readBoard(JSON.parse(localStorage.getItem(BOARD_KEY) || 'null'));
  } catch {
    return DEFAULT_BOARD;
  }
}

export function saveBoard(options: BoardOptions) {
  try {
    // The dashboards read it each time they are drawn (and published, see dashboardPublisher)
    localStorage.setItem(BOARD_KEY, JSON.stringify(options));
  } catch (error) {
    console.error('Dashboard options not saved:', error);
  }
}
