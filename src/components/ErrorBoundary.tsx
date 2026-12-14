import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useT } from '@/i18n/useT';
import { playoutService } from '@/services/playout/playoutService';
import { isOnAir } from '@/services/onAirReporter';

/** Reloads remembered across reloads, so an error on start does not reload forever. */
const RELOADS_KEY = 'interface-error-reloads';
const RELOAD_WINDOW_MS = 60_000;
const MAX_RELOADS = 3;
const RELOAD_DELAY_MS = 2000;

const recentReloads = (now = Date.now()): number[] => {
  try {
    const list: unknown = JSON.parse(sessionStorage.getItem(RELOADS_KEY) || '[]');
    return Array.isArray(list) ? list.filter((t): t is number => typeof t === 'number' && now - t < RELOAD_WINDOW_MS) : [];
  } catch {
    return [];
  }
};

const reload = () => {
  try {
    sessionStorage.setItem(RELOADS_KEY, JSON.stringify([...recentReloads(), Date.now()]));
  } catch {
    // Without storage the limit does not hold; reloading still beats an empty window
  }
  playoutService.reloadAfterError();
};

type Mode = 'reloading' | 'onAir' | 'tooOften';

/**
 * An error while drawing the interface would otherwise leave an empty window: the process lives,
 * so the desktop app's crash recovery does not step in. The playout runs outside React and keeps
 * playing. The window reloads by itself when that keeps what is on air (carry on after a crash is
 * on, or nothing plays); otherwise the presenter decides when.
 */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { mode: Mode | null }> {
  state: { mode: Mode | null } = { mode: null };
  private timer: ReturnType<typeof setTimeout> | undefined;

  static getDerivedStateFromError(): { mode: Mode } {
    let keepsAir = true;
    try {
      keepsAir = playoutService.getSettings().broadcast.resumeAfterCrash || !isOnAir(playoutService.getSnapshot());
    } catch {
      // The playout itself failed: reloading is the way out
    }
    if (recentReloads().length >= MAX_RELOADS) return { mode: 'tooOften' };
    return { mode: keepsAir ? 'reloading' : 'onAir' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // "Uncaught" puts it in the desktop app's crash log, for after the broadcast
    console.error(`Uncaught interface error: ${error?.stack ?? error}\n${info.componentStack ?? ''}`);
    if (this.state.mode === 'reloading' && this.timer === undefined) this.timer = setTimeout(reload, RELOAD_DELAY_MS);
  }

  componentWillUnmount() {
    clearTimeout(this.timer);
  }

  render() {
    return this.state.mode ? <FailureScreen mode={this.state.mode} /> : this.props.children;
  }
}

const FailureScreen: React.FC<{ mode: Mode }> = ({ mode }) => {
  const t = useT();
  return (
    <div role="alert" className="absolute inset-0 z-50 flex items-center justify-center bg-paper p-6">
      <div className="flex max-w-md flex-col items-center gap-4 text-center">
        <AlertTriangle className="text-ink" size={32} aria-hidden />
        <h1 className="text-lg font-semibold text-ink">{t('failure.title')}</h1>
        <p className="text-sm text-ink">{t(mode === 'reloading' ? 'failure.reloading' : mode === 'onAir' ? 'failure.onAir' : 'failure.tooOften')}</p>
        {mode !== 'reloading' && (
          <button
            type="button"
            onClick={reload}
            className="flex h-9 items-center rounded-md border border-rule bg-paper-2 px-4 text-sm font-medium text-ink hover:bg-raise"
          >
            {t('failure.reload')}
          </button>
        )}
      </div>
    </div>
  );
};
