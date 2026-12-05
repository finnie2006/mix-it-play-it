import {
  AdBlock, AdSettings, AdsData, AdsDay, Advertiser, Campaign, CampaignReport, adsDayFrom, adsFrom, blockTime, campaignDates, defaultPlanOrder, emptyAds, freshBreak,
  planBreaks, planCampaigns,
} from '@/lib/playout/ads';
import { PlanBreak, PlannedBlock, dateKey, withBreaks } from '@/lib/playout/planner';

const SAVE_DELAY_MS = 300;

const adsApi = () => (typeof window === 'undefined' ? undefined : window.electronAPI?.ads);
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export interface AdsState {
  ads: AdsData;
  /** False until the stored data has been read: nothing can be edited before that. */
  ready: boolean;
  /** Campaigns are being planned. */
  planning: boolean;
  /** The last planning. */
  reports?: CampaignReport[];
  /** Why the data could not be read or saved. */
  error?: string;
}

/** What a backup holds: the data, and the schedule from today on (with what was put in by hand). */
export interface AdsBackup {
  ads: AdsData;
  days: AdsDay[];
}

const replace = <T extends { id: string }>(list: T[], item: T) =>
  (list.some(other => other.id === item.id) ? list.map(other => (other.id === item.id ? item : other)) : [...list, item]);

/** Advertisers, campaigns and blocks, and the schedule they are planned in. */
export class AdsService {
  private state: AdsState = { ads: emptyAds(), ready: false, planning: false };
  private listeners = new Set<() => void>();
  private loading: Promise<void> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  /** A backup was put back: nothing may overwrite it until the window reloads. */
  private frozen = false;

  constructor() {
    // Edits made just before closing
    if (typeof window !== 'undefined') window.addEventListener('beforeunload', () => this.flush());
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = () => this.state;

  private set(change: Partial<AdsState>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach(listener => listener());
  }

  load(): Promise<void> {
    const api = adsApi();
    if (!api) return Promise.resolve();
    this.loading ??= api.load().then(
      raw => this.set({ ads: adsFrom(raw), ready: true, error: undefined }),
      error => {
        this.loading = null;
        this.set({ error: messageOf(error) });
      },
    );
    return this.loading;
  }

  private commit(change: Partial<AdsData>) {
    if (!this.state.ready || this.frozen) return;
    this.set({ ads: { ...this.state.ads, ...change } });
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
  }

  private flush() {
    if (this.saveTimer === undefined) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (this.frozen) return;
    void adsApi()?.save(this.state.ads).then(
      () => this.state.error && this.set({ error: undefined }),
      error => this.set({ error: messageOf(error) }),
    );
  }

  // ---------- editing ----------

  /** Adds a block, or replaces the one with the same id. */
  saveBlock(block: AdBlock) {
    this.commit({ blocks: replace(this.state.ads.blocks, block) });
  }

  /** Campaigns that were only allowed in it are then allowed in all blocks: check them. */
  removeBlock(id: string) {
    const { blocks, campaigns } = this.state.ads;
    this.commit({
      blocks: blocks.filter(block => block.id !== id),
      campaigns: campaigns.map(c => (c.blocks.includes(id) ? { ...c, blocks: c.blocks.filter(b => b !== id) } : c)),
    });
  }

  saveAdvertiser(advertiser: Advertiser) {
    this.commit({ advertisers: replace(this.state.ads.advertisers, advertiser) });
  }

  /** Only when no campaign is of it: those would lose their sectors. */
  removeAdvertiser(id: string): boolean {
    const { advertisers, campaigns } = this.state.ads;
    if (campaigns.some(c => c.advertiserId === id)) return false;
    this.commit({ advertisers: advertisers.filter(a => a.id !== id) });
    return true;
  }

  saveCampaign(campaign: Campaign) {
    this.commit({ campaigns: replace(this.state.ads.campaigns, campaign) });
  }

  /**
   * Removes a campaign and its commercials still to come, also those put in by hand. What came
   * before stays in the schedule (with its id), as it was broadcast.
   */
  async removeCampaign(id: string, after = Date.now()) {
    const campaign = this.state.ads.campaigns.find(c => c.id === id);
    if (!campaign) return;
    const blocks = new Map(this.state.ads.blocks.map(block => [block.id, block]));
    for (const date of campaignDates(campaign)) {
      if (date < dateKey(after)) continue;
      const day = await this.loadDay(date);
      if (!day) continue;
      let changed = false;
      for (const block of day.blocks) {
        const definition = blocks.get(block.blockId);
        if (definition && blockTime(definition, date, block.hour) <= after) continue;
        const kept = block.items.filter(item => item.campaignId !== id);
        changed ||= kept.length !== block.items.length;
        block.items = kept;
      }
      if (changed) await this.saveDay({ ...day, blocks: day.blocks.filter(block => block.items.length) });
    }
    this.commit({ campaigns: this.state.ads.campaigns.filter(c => c.id !== id) });
  }

  setSettings(settings: AdSettings) {
    this.commit({ settings });
  }

  // ---------- the schedule ----------

  async dates(): Promise<string[]> {
    return (await adsApi()?.days()) ?? [];
  }

  async loadDay(date: string): Promise<AdsDay | null> {
    const day = adsDayFrom(await adsApi()?.loadDay(date));
    return day?.date === date ? day : null;
  }

  /** Saves a day changed by hand; a day without commercials is removed. */
  async saveDay(day: AdsDay) {
    const api = adsApi();
    if (!api) return;
    if (day.blocks.some(block => block.items.length)) await api.saveDay(day.date, day);
    else await api.deleteDay(day.date);
  }

  /**
   * Plans campaigns (all that have not ended, when none are given), in the default order: the
   * one that ends first comes first. Blocks up to `after` stay as they are: give the moment up to
   * which the playlist was filled.
   */
  async plan(campaignIds?: string[], after = Date.now()): Promise<CampaignReport[]> {
    const api = adsApi();
    await this.load();
    if (!api || !this.state.ready) throw new Error(this.state.error ?? 'The commercials are not available');
    const data = this.state.ads;
    if (this.state.planning) throw new Error('Already planning');
    this.set({ planning: true });
    try {
      const today = dateKey(after);
      const wanted = campaignIds ? new Set(campaignIds) : null;
      const campaigns = defaultPlanOrder(data.campaigns.filter(c => (wanted ? wanted.has(c.id) : c.until >= today)));
      // Every day of their runs: what was planned before counts, and what others have in the blocks
      const dates = new Set(campaigns.flatMap(campaignDates));
      const days = new Map<string, AdsDay>();
      for (const date of [...dates].sort()) {
        const day = await this.loadDay(date);
        if (day) days.set(date, day);
      }
      const { reports, changed } = planCampaigns({ data, days, campaignIds: campaigns.map(c => c.id), after });
      for (const date of changed) await this.saveDay(days.get(date)!);
      this.set({ reports });
      return reports;
    } finally {
      this.set({ planning: false });
    }
  }

  // ---------- reports ----------

  /** The days of a campaign's run that have a schedule. */
  async daysOf(campaign: Campaign): Promise<AdsDay[]> {
    const days: AdsDay[] = [];
    const stored = new Set(await this.dates());
    for (const date of campaignDates(campaign)) {
      if (!stored.has(date)) continue;
      const day = await this.loadDay(date);
      if (day) days.push(day);
    }
    return days;
  }

  /** The commercials on air from one date to another, from the as-run log. */
  async aired(from: string, to: string): Promise<AiredAd[]> {
    return (await adsApi()?.aired(from, to)) ?? [];
  }

  // ---------- for the planner ----------

  /** The commercial blocks of a date, with what is booked in them; none when there are no commercials. */
  async breaksFor(date: string): Promise<PlanBreak[]> {
    await this.load();
    if (!this.state.ready || !this.state.ads.blocks.length) return [];
    return planBreaks(date, await this.loadDay(date), this.state.ads);
  }

  /** A planned block with its commercial blocks filled with what is booked now. */
  async freshen(block: PlannedBlock): Promise<PlannedBlock> {
    if (!block.breaks?.length) return block;
    await this.load();
    if (!this.state.ready) return block;
    const days = new Map<string, AdsDay | null>();
    for (const date of new Set(block.breaks.map(b => b.ref.date))) days.set(date, await this.loadDay(date));
    return withBreaks(block, planned => freshBreak(planned, days.get(planned.ref.date) ?? null, this.state.ads));
  }

  // ---------- backup ----------

  async backup(now = Date.now()): Promise<AdsBackup | null> {
    await this.load();
    if (!this.state.ready) return null;
    const today = dateKey(now);
    const days: AdsDay[] = [];
    for (const date of await this.dates()) {
      if (date < today) continue;
      const day = await this.loadDay(date);
      if (day) days.push(day);
    }
    return { ads: this.state.ads, days };
  }

  /** Puts a backup back. The window has to reload after this. */
  async restore(raw: object) {
    const api = adsApi();
    if (!api) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    const backup = raw as Partial<Record<keyof AdsBackup, unknown>>;
    await api.save(adsFrom(backup.ads));
    for (const value of Array.isArray(backup.days) ? backup.days : []) {
      const day = adsDayFrom(value);
      if (day) await api.saveDay(day.date, day);
    }
    this.frozen = true;
  }
}

export const adsService = new AdsService();
