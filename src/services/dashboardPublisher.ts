import { BridgeClient, bridgeClient } from './bridgeClient';
import { playoutService } from './playout/playoutService';
import { serverPlayoutSync } from './serverPlayoutSync';
import { buildDashboardSnapshot, DashboardSnapshot } from '@/lib/dashboardSnapshot';
import { buildNowPlaying } from '@/lib/playout/nowPlaying';

/** Often enough for the on-air bar and the playout countdowns, light enough to be free. */
const PUBLISH_INTERVAL_MS = 250;

const defaultBuild = (mixerConnected: boolean): DashboardSnapshot =>
  buildDashboardSnapshot({
    mixerConnected,
    nowPlaying: buildNowPlaying(playoutService.getSnapshot(), item => playoutService.getCues(item), Date.now())
      ?? serverPlayoutSync.followed()?.nowPlaying ?? null,
  });

/**
 * Sends the dashboard state to the bridge, which hands it to the browser dashboard
 * at http://<this computer>:8080/dashboard. Only changes are sent; after a
 * reconnect the current state goes out again.
 */
export class DashboardPublisher {
  private last = '';

  constructor(
    private readonly bridge: BridgeClient = bridgeClient,
    private readonly build: (mixerConnected: boolean) => DashboardSnapshot = defaultBuild,
  ) {}

  /** Publishes until the returned function is called. */
  start(isMixerConnected: () => boolean): () => void {
    const unsubscribeOpen = this.bridge.onOpen(() => {
      this.last = '';
      this.publish(isMixerConnected());
    });
    const timer = setInterval(() => this.publish(isMixerConnected()), PUBLISH_INTERVAL_MS);
    return () => {
      clearInterval(timer);
      unsubscribeOpen();
    };
  }

  publish(mixerConnected: boolean): void {
    let text: string;
    try {
      text = JSON.stringify(this.build(mixerConnected));
    } catch (error) {
      console.error('📺 Could not build the dashboard state:', error);
      return;
    }
    if (text === this.last) return;
    if (this.bridge.send({ type: 'dashboard_state', state: JSON.parse(text) })) this.last = text;
  }
}

export const dashboardPublisher = new DashboardPublisher();
