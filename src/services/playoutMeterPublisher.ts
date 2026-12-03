import { BridgeClient, bridgeClient } from './bridgeClient';
import { isPlayoutOnly } from './appModeService';
import { playoutService } from './playout/playoutService';
import { MicMeter, startMicMeter } from './playout/micMeter';
import { activeDecks } from '@/lib/playout/model';
import type { DashboardMic } from '@/lib/playout/model';

/** About as often as the mixer sends its meters. */
const SEND_INTERVAL_MS = 50;
/** A microphone that failed or went away is tried again after this long. */
const MIC_RETRY_MS = 10_000;
/** How fast the meters fall back, dB per second, as on the players in the app: raw peaks flicker. */
const FALL_DB_PER_S = 24;
/** Silence, in dB: what the dashboard shows as an empty meter. */
export const SILENT_DB = -90;

/** The live levels of the playout on the dashboard, in dB (peak, dBFS). */
export interface PlayoutLevels {
  decks: Record<string, [number, number]>;
  cartwall: [number, number];
  /** Null without a microphone, or while it cannot be heard. */
  mic: number | null;
  /** Why the microphone cannot be heard. */
  micProblem?: string;
}

export interface MeterSource {
  playoutOnly(): boolean;
  decks(): Record<string, [number, number]>;
  cartwall(): [number, number];
  mic(): DashboardMic | null;
}

const appSource: MeterSource = {
  playoutOnly: isPlayoutOnly,
  decks: () => Object.fromEntries(activeDecks(playoutService.getSettings()).map(id => [id, playoutService.deckLevels(id)])),
  cartwall: () => playoutService.cartwallLevels(),
  mic: () => playoutService.getSettings().dashboardMic,
};

/** 0..1 to dB, in half dB steps so a steady signal sends nothing new. */
export const toDb = (level: number) => (level > 0 ? Math.max(SILENT_DB, Math.round(40 * Math.log10(level)) / 2) : SILENT_DB);

/**
 * In playout-only mode there are no mixer meters: the dashboard shows the players, the
 * cartwall and a microphone from the app itself. Levels go out over the bridge only while
 * a dashboard watches, and only then is the microphone opened.
 */
export class PlayoutMeterPublisher {
  private viewers = 0;
  private last = '';
  private meter: MicMeter | null = null;
  private meterKey = '';
  /** The microphone start under way, by number; 0: none. */
  private starting = 0;
  private attempts = 0;
  private problem: string | undefined;
  private failedAt = 0;
  /** What each meter showed, to let it fall back slowly. */
  private shown = new Map<string, number>();
  private lastTick = 0;

  constructor(
    private readonly bridge: BridgeClient = bridgeClient,
    private readonly source: MeterSource = appSource,
    private readonly openMic: typeof startMicMeter = startMicMeter,
    private readonly now: () => number = Date.now,
  ) {}

  /** Publishes until the returned function is called. */
  start(): () => void {
    const unsubscribe = this.bridge.subscribe(message => {
      if (message.type === 'dashboard_viewers' && typeof message.count === 'number') {
        this.viewers = message.count;
        this.last = '';
      }
    });
    // A new connection: the bridge tells again who watches
    const unsubscribeOpen = this.bridge.onOpen(() => {
      this.viewers = 0;
      this.last = '';
    });
    const timer = setInterval(() => this.tick(), SEND_INTERVAL_MS);
    return () => {
      clearInterval(timer);
      unsubscribe();
      unsubscribeOpen();
      this.stopMic();
    };
  }

  tick(): void {
    const active = this.viewers > 0 && this.source.playoutOnly();
    this.updateMic(active ? this.source.mic() : null);
    if (!active) {
      this.shown.clear();
      this.lastTick = 0;
      return;
    }
    const now = this.now();
    const fall = this.lastTick ? (FALL_DB_PER_S * Math.min(1000, now - this.lastTick)) / 1000 : Infinity;
    this.lastTick = now;
    const meter = (key: string, level: number) => {
      const db = Math.max(toDb(level), Math.round(((this.shown.get(key) ?? SILENT_DB) - fall) * 2) / 2, SILENT_DB);
      this.shown.set(key, db);
      return db;
    };
    const pair = (key: string, [l, r]: [number, number]): [number, number] => [meter(`${key}L`, l), meter(`${key}R`, r)];
    const levels: PlayoutLevels = {
      decks: Object.fromEntries(Object.entries(this.source.decks()).map(([id, level]) => [id, pair(id, level)])),
      cartwall: pair('cartwall', this.source.cartwall()),
      mic: this.meter ? meter('mic', this.meter.level()) : null,
      ...(this.problem ? { micProblem: this.problem } : {}),
    };
    const text = JSON.stringify(levels);
    if (text === this.last) return;
    if (this.bridge.send({ type: 'playout_meters', levels })) this.last = text;
  }

  private updateMic(mic: DashboardMic | null) {
    const key = mic ? JSON.stringify(mic.input) : '';
    if (key !== this.meterKey) {
      this.stopMic();
      this.meterKey = key;
      this.problem = undefined;
      this.failedAt = 0;
    }
    if (!mic || this.meter || this.starting) return;
    if (this.failedAt && this.now() - this.failedAt < MIC_RETRY_MS) return;
    const attempt = ++this.attempts;
    this.starting = attempt;
    const failed = (reason: string) => {
      this.problem = reason;
      this.failedAt = this.now();
    };
    this.openMic(mic.input, reason => {
      if (this.meterKey !== key) return;
      // Stopped as well, so its listeners go away before the next try
      this.meter?.stop();
      this.meter = null;
      failed(reason);
    }).then(
      meter => {
        // Not wanted any more, or another microphone chosen meanwhile
        if (this.starting !== attempt || this.meterKey !== key) {
          meter.stop();
          return;
        }
        this.starting = 0;
        this.meter = meter;
        this.problem = undefined;
      },
      error => {
        if (this.starting !== attempt || this.meterKey !== key) return;
        this.starting = 0;
        failed(error instanceof Error ? error.message : String(error));
      },
    );
  }

  private stopMic() {
    this.meter?.stop();
    this.meter = null;
    this.meterKey = '';
    // A start under way is dropped when it finishes
    this.starting = 0;
  }
}

export const playoutMeterPublisher = new PlayoutMeterPublisher();
