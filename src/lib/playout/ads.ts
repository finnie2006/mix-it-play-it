import { MAX_NAME, WeekHours, fullWeek, hourOn } from './catalog';
import { PlaylistItem, newId } from './model';
import { addDays, datesBetween } from './planCalendar';
import { PlanBreak, PlannedBreak, dateKey, dayStart } from './planner';

/**
 * Commercials: advertisers, campaigns and the blocks they are broadcast in. Campaigns are
 * planned ahead over their whole run into a schedule per date; the music planner then plans
 * around the blocks. Everything here is pure.
 */

// ---------- blocks ----------

/**
 * How a block takes its place: after the item before it (slide), on its time after the item on
 * air (soft), on its time cutting the item on air (hard), or ending on its time (fill).
 */
export const AD_BLOCK_MODES = ['slide', 'soft', 'hard', 'fill'] as const;
export type AdBlockMode = typeof AD_BLOCK_MODES[number];

/** A file with what is known of it when it was chosen. */
export interface AudioRef {
  path: string;
  title: string;
  /** Seconds. */
  duration: number;
}

export interface AdBlock {
  id: string;
  name: string;
  /**
   * Seconds past the hour. For a fill block, the time it ends: 3600 is the top of the next hour.
   * Half past is best 29 minutes, sliding: it comes about then without cutting a track.
   */
  offset: number;
  mode: AdBlockMode;
  /** The hours of the week it is on. */
  hours: WeekHours;
  /** Commercials at most; reminders and jingles are not counted. */
  maxItems: number;
  /** Seconds at most, everything in it counted (0: no limit). */
  maxSeconds: number;
  /** Only when there are commercials in it. */
  jingles: { start?: AudioRef; between?: AudioRef; end?: AudioRef };
}

// ---------- advertisers and campaigns ----------

export interface Advertiser {
  id: string;
  name: string;
  contact?: string;
  phone?: string;
  email?: string;
  notes?: string;
  /** Two at most. Competitors (and the advertiser's own campaigns) are kept out of one block. */
  sectors: string[];
}

/** Where in the block: anywhere, or always first / last (one per block), or towards the beginning, middle or end. */
export const AD_POSITIONS = ['none', 'first', 'begin', 'middle', 'end', 'last'] as const;
export type AdPosition = typeof AD_POSITIONS[number];

/**
 * How the commercials go over the run: evenly over all blocks it may be in, the same number every
 * day, in the emptiest blocks after the other campaigns (promos, charities), or by hand only.
 */
export const AD_PLACEMENTS = ['spread', 'daily', 'filler', 'manual'] as const;
export type AdPlacement = typeof AD_PLACEMENTS[number];

/** A commercial, with a reminder that comes later in the same block. */
export interface CampaignSpot extends AudioRef {
  reminder?: AudioRef;
}

export interface Campaign {
  id: string;
  name: string;
  advertiserId: string;
  agency?: string;
  /** Who speaks in it, two at most: not twice the same voice in one block. */
  voices: string[];
  position: AdPosition;
  placement: AdPlacement;
  /** First and last date, "2026-12-05". */
  from: string;
  until: string;
  /** Not before this hour on the first day (0-23). */
  fromHour?: number;
  /** Not from this hour on the last day (1-24). */
  untilHour?: number;
  /** Dates it is not on. */
  skip: string[];
  /** Commercials over the whole run. */
  total: number;
  hours: WeekHours;
  /** The blocks it may be in; empty: all of them. */
  blocks: string[];
  /** In turn, top to bottom. A spot listed twice comes twice as often. */
  spots: CampaignSpot[];
}

export interface AdSettings {
  /** Commercials in all blocks of one hour together. */
  maxPerHour: number;
  /** Two of one sector (or of one advertiser) in a block, instead of one. */
  sectorConflicts: boolean;
  /** Two with the same voice in a block, instead of one. */
  voiceConflicts: boolean;
}

export interface AdsData {
  version: 1;
  blocks: AdBlock[];
  advertisers: Advertiser[];
  campaigns: Campaign[];
  settings: AdSettings;
}

// ---------- the schedule ----------

export interface ScheduledSpot {
  campaignId: string;
  /** Which of the campaign's spots, from 0. */
  spot: number;
  /** Put there by hand: planning leaves it. */
  manual?: true;
}

export interface ScheduledBlock {
  blockId: string;
  hour: number;
  /** In the order they are broadcast. */
  items: ScheduledSpot[];
}

/** The commercials of one date. */
export interface AdsDay {
  version: 1;
  date: string;
  blocks: ScheduledBlock[];
}

export const MAX_AD_BLOCKS = 12;
export const MAX_BLOCK_ITEMS = 30;
export const MAX_SPOTS = 10;
export const MAX_ADVERTISERS = 2000;
export const MAX_CAMPAIGNS = 2000;
/** A campaign runs a year at most. */
export const MAX_RUN_DAYS = 366;
const MAX_TOTAL = 100_000;
const MAX_SECONDS = 3600;

export const defaultAdSettings = (): AdSettings => ({ maxPerHour: 30, sectorConflicts: false, voiceConflicts: false });

export const emptyAds = (): AdsData => ({ version: 1, blocks: [], advertisers: [], campaigns: [], settings: defaultAdSettings() });

// ---------- reading stored data ----------

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, max = 300) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const whole = (value: unknown, min: number, max: number, fallback: number) =>
  (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback);
const isDate = (value: unknown): value is string => typeof value === 'string' && dayStart(value) !== null;

const ALL_HOURS = 0xffffff;
const weekFrom = (value: unknown): WeekHours =>
  (Array.isArray(value) && value.length === 7 && value.every(v => typeof v === 'number') ? value.map(v => (v as number) & ALL_HOURS) : fullWeek());

const audioFrom = (raw: unknown): AudioRef | undefined => {
  if (!isObject(raw) || typeof raw.path !== 'string' || !raw.path) return undefined;
  const duration = typeof raw.duration === 'number' && Number.isFinite(raw.duration) && raw.duration > 0 ? Math.min(MAX_SECONDS, raw.duration) : 0;
  return { path: raw.path, title: text(raw.title) || raw.path, duration };
};

const strings = (value: unknown, count: number, max = MAX_NAME) =>
  [...new Set((Array.isArray(value) ? value : []).map(v => text(v, max)).filter(Boolean))].slice(0, count);

const blockFrom = (raw: unknown): AdBlock | null => {
  if (!isObject(raw)) return null;
  const id = text(raw.id, MAX_NAME);
  if (!id) return null;
  const mode = AD_BLOCK_MODES.includes(raw.mode as AdBlockMode) ? raw.mode as AdBlockMode : 'slide';
  const jingles: AdBlock['jingles'] = {};
  if (isObject(raw.jingles)) {
    for (const key of ['start', 'between', 'end'] as const) {
      const jingle = audioFrom(raw.jingles[key]);
      if (jingle) jingles[key] = jingle;
    }
  }
  return {
    id,
    name: text(raw.name, MAX_NAME) || id,
    // Only a fill block can end at the top of the next hour
    offset: whole(raw.offset, 0, mode === 'fill' ? 3600 : 3599, 0),
    mode,
    hours: weekFrom(raw.hours),
    maxItems: whole(raw.maxItems, 1, MAX_BLOCK_ITEMS, 6),
    maxSeconds: whole(raw.maxSeconds, 0, MAX_SECONDS, 0),
    jingles,
  };
};

const advertiserFrom = (raw: unknown): Advertiser | null => {
  if (!isObject(raw)) return null;
  const id = text(raw.id, MAX_NAME);
  const name = text(raw.name, 120);
  if (!id || !name) return null;
  const advertiser: Advertiser = { id, name, sectors: strings(raw.sectors, 2) };
  for (const key of ['contact', 'phone', 'email'] as const) {
    const value = text(raw[key], 120);
    if (value) advertiser[key] = value;
  }
  const notes = text(raw.notes, 2000);
  if (notes) advertiser.notes = notes;
  return advertiser;
};

const spotFrom = (raw: unknown): CampaignSpot | null => {
  const spot = audioFrom(raw);
  if (!spot || !isObject(raw)) return null;
  const reminder = audioFrom(raw.reminder);
  return reminder ? { ...spot, reminder } : spot;
};

const campaignFrom = (raw: unknown, blockIds: Set<string>): Campaign | null => {
  if (!isObject(raw)) return null;
  const id = text(raw.id, MAX_NAME);
  const name = text(raw.name, 120);
  if (!id || !name || !isDate(raw.from) || !isDate(raw.until) || raw.until < raw.from) return null;
  const from = raw.from;
  // A year at most
  const until = raw.until > addDays(from, MAX_RUN_DAYS - 1) ? addDays(from, MAX_RUN_DAYS - 1) : raw.until;
  const campaign: Campaign = {
    id,
    name,
    advertiserId: text(raw.advertiserId, MAX_NAME),
    voices: strings(raw.voices, 2),
    position: AD_POSITIONS.includes(raw.position as AdPosition) ? raw.position as AdPosition : 'none',
    placement: AD_PLACEMENTS.includes(raw.placement as AdPlacement) ? raw.placement as AdPlacement : 'spread',
    from,
    until,
    skip: [...new Set((Array.isArray(raw.skip) ? raw.skip : []).filter(isDate))].filter(date => date >= from && date <= until).sort(),
    total: whole(raw.total, 0, MAX_TOTAL, 0),
    hours: weekFrom(raw.hours),
    blocks: strings(raw.blocks, MAX_AD_BLOCKS).filter(block => blockIds.has(block)),
    spots: (Array.isArray(raw.spots) ? raw.spots : []).slice(0, MAX_SPOTS).flatMap(spot => spotFrom(spot) ?? []),
  };
  const agency = text(raw.agency, 120);
  if (agency) campaign.agency = agency;
  if (typeof raw.fromHour === 'number') campaign.fromHour = whole(raw.fromHour, 0, 23, 0);
  if (typeof raw.untilHour === 'number') campaign.untilHour = whole(raw.untilHour, 1, 24, 24);
  return campaign;
};

const unique = <T extends { id: string }>(items: T[]) => {
  const seen = new Set<string>();
  return items.filter(item => !seen.has(item.id) && !!seen.add(item.id));
};

/** The stored commercials; anything malformed is left out. */
export const adsFrom = (raw: unknown): AdsData => {
  if (!isObject(raw)) return emptyAds();
  const blocks = unique((Array.isArray(raw.blocks) ? raw.blocks : []).flatMap(block => blockFrom(block) ?? [])).slice(0, MAX_AD_BLOCKS);
  const blockIds = new Set(blocks.map(block => block.id));
  const advertisers = unique((Array.isArray(raw.advertisers) ? raw.advertisers : []).flatMap(a => advertiserFrom(a) ?? [])).slice(0, MAX_ADVERTISERS);
  const campaigns = unique((Array.isArray(raw.campaigns) ? raw.campaigns : []).flatMap(c => campaignFrom(c, blockIds) ?? [])).slice(0, MAX_CAMPAIGNS);
  const settings = isObject(raw.settings) ? raw.settings : {};
  const base = defaultAdSettings();
  return {
    version: 1,
    blocks,
    advertisers,
    campaigns,
    settings: {
      maxPerHour: whole(settings.maxPerHour, 1, MAX_AD_BLOCKS * MAX_BLOCK_ITEMS, base.maxPerHour),
      sectorConflicts: settings.sectorConflicts === true,
      voiceConflicts: settings.voiceConflicts === true,
    },
  };
};

/** A stored day; null when it is not one. Commercials of campaigns that are gone stay: they were planned. */
export const adsDayFrom = (raw: unknown): AdsDay | null => {
  if (!isObject(raw) || !isDate(raw.date) || !Array.isArray(raw.blocks)) return null;
  const seen = new Set<string>();
  const blocks = raw.blocks.filter(isObject).flatMap((block): ScheduledBlock[] => {
    const blockId = text(block.blockId, MAX_NAME);
    const hour = Number.isInteger(block.hour) ? block.hour as number : -1;
    if (!blockId || hour < 0 || hour > 23 || seen.has(`${blockId}@${hour}`)) return [];
    seen.add(`${blockId}@${hour}`);
    const items = (Array.isArray(block.items) ? block.items : []).filter(isObject).slice(0, MAX_BLOCK_ITEMS).flatMap((item): ScheduledSpot[] => {
      const campaignId = text(item.campaignId, MAX_NAME);
      if (!campaignId) return [];
      return [{ campaignId, spot: whole(item.spot, 0, MAX_SPOTS - 1, 0), ...(item.manual === true ? { manual: true as const } : {}) }];
    });
    return items.length ? [{ blockId, hour, items }] : [];
  });
  return { version: 1, date: raw.date, blocks: blocks.sort((a, b) => a.hour - b.hour) };
};

export const emptyAdsDay = (date: string): AdsDay => ({ version: 1, date, blocks: [] });

// ---------- times ----------

/** When a block is due on a date: its start, or for a fill block its end. By the clock, also on a day it changes. */
export const blockTime = (block: Pick<AdBlock, 'offset'>, date: string, hour: number): number => {
  const midnight = dayStart(date) ?? 0;
  return new Date(midnight).setHours(hour, 0, block.offset, 0);
};

const weekday = (date: string) => (new Date(dayStart(date) ?? 0).getDay() + 6) % 7;

/** Whether a block is on at an hour of a date. */
export const blockOn = (block: AdBlock, date: string, hour: number) => hourOn(block.hours, weekday(date), hour);

/** Whether a campaign may be broadcast at an hour of a date (not yet: in which block). */
export const campaignOn = (campaign: Campaign, date: string, hour: number) => {
  if (date < campaign.from || date > campaign.until || campaign.skip.includes(date)) return false;
  if (date === campaign.from && campaign.fromHour !== undefined && hour < campaign.fromHour) return false;
  if (date === campaign.until && campaign.untilHour !== undefined && hour >= campaign.untilHour) return false;
  return hourOn(campaign.hours, weekday(date), hour);
};

export const campaignDates = (campaign: Campaign) => {
  const skip = new Set(campaign.skip);
  return datesBetween(campaign.from, campaign.until).filter(date => !skip.has(date));
};

export interface Slot {
  date: string;
  hour: number;
  blockId: string;
  /** See blockTime. */
  at: number;
}

const slotKey = (date: string, blockId: string, hour: number) => `${date}|${blockId}@${hour}`;

/** Every block of a date that is on, in order of time. */
export const dateSlots = (blocks: AdBlock[], date: string): Slot[] => {
  const day = weekday(date);
  const slots: Slot[] = [];
  for (let hour = 0; hour < 24; hour++) {
    for (const block of blocks) {
      if (hourOn(block.hours, day, hour)) slots.push({ date, hour, blockId: block.id, at: blockTime(block, date, hour) });
    }
  }
  return slots.sort((a, b) => a.at - b.at);
};

/** The blocks a campaign may be in, in order of time; only those after a moment. */
export const campaignSlots = (campaign: Campaign, blocks: AdBlock[], after = -Infinity, slotsOf = (date: string) => dateSlots(blocks, date)): Slot[] => {
  const allowed = new Set(blocks.filter(block => !campaign.blocks.length || campaign.blocks.includes(block.id)).map(block => block.id));
  const slots: Slot[] = [];
  for (const date of campaignDates(campaign)) {
    const day = weekday(date);
    for (const slot of slotsOf(date)) {
      if (slot.at <= after || !allowed.has(slot.blockId)) continue;
      if (date === campaign.from && campaign.fromHour !== undefined && slot.hour < campaign.fromHour) continue;
      if (date === campaign.until && campaign.untilHour !== undefined && slot.hour >= campaign.untilHour) continue;
      if (hourOn(campaign.hours, day, slot.hour)) slots.push(slot);
    }
  }
  return slots;
};

/** Spreads a number over a number of places as evenly as can be: 100 over 12 gives 8s and 9s. */
export const spreadCount = (count: number, places: number): number[] => {
  if (places <= 0) return [];
  const base = Math.floor(count / places);
  const extra = count - base * places;
  // The extra ones evenly too, not all at the start
  return Array.from({ length: places }, (_, i) => base + (Math.floor(((i + 1) * extra) / places) - Math.floor((i * extra) / places)));
};

/** Per day, the commercials a campaign has in total on that day (placement daily). */
export const dailyCounts = (campaign: Campaign): Map<string, number> => {
  const dates = campaignDates(campaign);
  const counts = spreadCount(campaign.total, dates.length);
  return new Map(dates.map((date, i) => [date, counts[i]]));
};

// ---------- what fits in a block ----------

export type Conflict = 'campaign' | 'full' | 'length' | 'hour' | 'sector' | 'voice' | 'position';

const spotLength = (spot: CampaignSpot | undefined) => (spot ? spot.duration + (spot.reminder?.duration ?? 0) : 0);
/** The longest spot with its reminder: a block has to have room for that. */
export const longestSpot = (campaign: Campaign) => Math.max(0, ...campaign.spots.map(spotLength));
const longestIndex = (campaign: Campaign) => campaign.spots.reduce((best, spot, i) => (spotLength(spot) > spotLength(campaign.spots[best]) ? i : best), 0);

/** The schedule of a range of dates, for planning. Days are changed in place. */
export class AdSchedule {
  private blocks = new Map<string, ScheduledBlock>();
  private hours = new Map<string, number>();
  private campaignMap: Map<string, Campaign>;
  private advertiserMap: Map<string, Advertiser>;
  private blockMap: Map<string, AdBlock>;
  readonly changed = new Set<string>();

  constructor(
    readonly days: Map<string, AdsDay>,
    private data: AdsData,
  ) {
    this.campaignMap = new Map(data.campaigns.map(c => [c.id, c]));
    this.advertiserMap = new Map(data.advertisers.map(a => [a.id, a]));
    this.blockMap = new Map(data.blocks.map(b => [b.id, b]));
    for (const day of days.values()) {
      for (const block of day.blocks) {
        this.blocks.set(slotKey(day.date, block.blockId, block.hour), block);
        this.addHour(day.date, block.hour, block.items.length);
      }
    }
  }

  private addHour(date: string, hour: number, count: number) {
    const key = `${date}|${hour}`;
    this.hours.set(key, (this.hours.get(key) ?? 0) + count);
  }

  campaign(id: string) {
    return this.campaignMap.get(id);
  }

  block(slot: Pick<Slot, 'date' | 'blockId' | 'hour'>): ScheduledBlock | undefined {
    return this.blocks.get(slotKey(slot.date, slot.blockId, slot.hour));
  }

  private day(date: string) {
    let day = this.days.get(date);
    if (!day) {
      day = emptyAdsDay(date);
      this.days.set(date, day);
    }
    return day;
  }

  /** Seconds of everything in a block, jingles included; with a campaign added, its longest spot. */
  seconds(slot: Pick<Slot, 'date' | 'blockId' | 'hour'>, extra?: Campaign): number {
    const items = [...(this.block(slot)?.items ?? [])];
    if (extra) items.push({ campaignId: extra.id, spot: longestIndex(extra) });
    return breakSeconds({ blockId: slot.blockId, hour: slot.hour, items }, this.blockMap.get(slot.blockId), this.campaignMap);
  }

  private sectorCache = new Map<string, string[]>();
  private sectorsOf(campaign: Campaign | undefined): string[] {
    if (!campaign) return [];
    let sectors = this.sectorCache.get(campaign.id);
    if (!sectors) {
      const advertiser = this.advertiserMap.get(campaign.advertiserId);
      // The advertiser counts as a sector of its own: its campaigns are kept apart too
      sectors = [...(campaign.advertiserId ? [`@${campaign.advertiserId}`] : []), ...(advertiser?.sectors ?? []).map(s => s.toLowerCase())];
      this.sectorCache.set(campaign.id, sectors);
    }
    return sectors;
  }

  /** Why a campaign cannot go into a block, or null when it can. */
  conflict(campaign: Campaign, slot: Pick<Slot, 'date' | 'blockId' | 'hour'>): Conflict | null {
    const definition = this.blockMap.get(slot.blockId);
    const items = this.block(slot)?.items ?? [];
    if (items.some(item => item.campaignId === campaign.id)) return 'campaign';
    if (definition && items.length >= definition.maxItems) return 'full';
    if (definition?.maxSeconds && this.seconds(slot, campaign) > definition.maxSeconds) return 'length';
    if ((this.hours.get(`${slot.date}|${slot.hour}`) ?? 0) >= this.data.settings.maxPerHour) return 'hour';
    const others = items.map(item => this.campaignMap.get(item.campaignId));
    if (campaign.position === 'first' || campaign.position === 'last') {
      if (others.some(other => other?.position === campaign.position)) return 'position';
    }
    const allowed = (conflicts: boolean) => (conflicts ? 2 : 1);
    const sectors = this.sectorsOf(campaign);
    for (const sector of sectors) {
      const count = others.filter(other => this.sectorsOf(other).includes(sector)).length;
      if (count + 1 > allowed(this.data.settings.sectorConflicts)) return 'sector';
    }
    for (const voice of campaign.voices.map(v => v.toLowerCase())) {
      const count = others.filter(other => other?.voices.some(v => v.toLowerCase() === voice)).length;
      if (count + 1 > allowed(this.data.settings.voiceConflicts)) return 'voice';
    }
    return null;
  }

  /** Puts a campaign in a block (at the end; order() sorts it). */
  add(slot: Pick<Slot, 'date' | 'blockId' | 'hour'>, item: ScheduledSpot) {
    let block = this.block(slot);
    if (!block) {
      block = { blockId: slot.blockId, hour: slot.hour, items: [] };
      const day = this.day(slot.date);
      day.blocks.push(block);
      day.blocks.sort((a, b) => a.hour - b.hour);
      this.blocks.set(slotKey(slot.date, slot.blockId, slot.hour), block);
    }
    block.items.push(item);
    this.addHour(slot.date, slot.hour, 1);
    this.changed.add(slot.date);
  }

  /** Takes a campaign's commercials out of the blocks after a moment; those put there by hand stay. */
  clear(campaignId: string, after: number) {
    for (const day of this.days.values()) {
      for (const block of day.blocks) {
        const definition = this.blockMap.get(block.blockId);
        if (!definition || blockTime(definition, day.date, block.hour) <= after) continue;
        const kept = block.items.filter(item => item.campaignId !== campaignId || item.manual);
        if (kept.length === block.items.length) continue;
        this.addHour(day.date, block.hour, kept.length - block.items.length);
        block.items = kept;
        this.changed.add(day.date);
      }
      day.blocks = day.blocks.filter(block => block.items.length);
    }
    for (const [key, block] of this.blocks) if (!block.items.length) this.blocks.delete(key);
  }

  /** The commercials of every campaign, in order of time. */
  itemsByCampaign(): Map<string, Array<{ slot: Slot; item: ScheduledSpot }>> {
    const found = new Map<string, Array<{ slot: Slot; item: ScheduledSpot }>>();
    for (const day of [...this.days.values()].sort((a, b) => (a.date < b.date ? -1 : 1))) {
      const slots = day.blocks.map(block => {
        const definition = this.blockMap.get(block.blockId);
        const at = definition ? blockTime(definition, day.date, block.hour) : dayStart(day.date)! + block.hour * 3600_000;
        return { block, slot: { date: day.date, hour: block.hour, blockId: block.blockId, at } };
      }).sort((a, b) => a.slot.at - b.slot.at);
      for (const { block, slot } of slots) {
        for (const item of block.items) {
          const list = found.get(item.campaignId);
          if (list) list.push({ slot, item });
          else found.set(item.campaignId, [{ slot, item }]);
        }
      }
    }
    return found;
  }
}

// ---------- order within a block ----------

const RANK: Record<AdPosition, number> = { first: 0, begin: 1, none: 2, middle: 2, end: 3, last: 4 };

/**
 * Puts the commercials of a block in order of their position. Those without one go anywhere
 * between begin and end; with a reminder, towards the beginning, for room before it.
 */
export const orderBlock = (items: ScheduledSpot[], campaigns: Map<string, Campaign>, random: () => number): ScheduledSpot[] => {
  const ranked = items.map(item => {
    const campaign = campaigns.get(item.campaignId);
    const position = campaign?.position ?? 'none';
    const reminder = !!campaign?.spots[item.spot]?.reminder;
    let rank = RANK[position];
    if (position === 'none') rank = reminder ? 1 + random() * 0.5 : 1 + random() * 2;
    return { item, rank };
  });
  return ranked.sort((a, b) => a.rank - b.rank).map(({ item }) => item);
};

// ---------- planning ----------

export interface CampaignReport {
  campaignId: string;
  /** Commercials it should have from the moment of planning on. */
  wanted: number;
  planned: number;
  /** Blocks it could not go in, by why. */
  conflicts: Partial<Record<Conflict, number>>;
  /** Nothing to plan: no spots, or no blocks to go in. */
  problem?: 'spots' | 'blocks';
}

export interface AdPlanInput {
  data: AdsData;
  /** The stored days the campaigns run over (missing ones are empty); changed in place. */
  days: Map<string, AdsDay>;
  /** Which campaigns, in this order; filler campaigns come after the others whatever the order. */
  campaignIds: string[];
  /** Blocks up to this moment stay as they are (passed, or already in the playlist). */
  after: number;
  random?: () => number;
}

export interface AdPlanResult {
  reports: CampaignReport[];
  /** The dates that changed. */
  changed: string[];
}

const groupBy = <T>(items: T[], key: (item: T) => string) => {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
};

/** The order planning goes in: the given one, but every filler campaign after the others. */
export const planOrder = (campaigns: Campaign[]) =>
  [...campaigns.filter(c => c.placement !== 'filler'), ...campaigns.filter(c => c.placement === 'filler')];

/** The default order: the campaign that ends first comes first. */
export const defaultPlanOrder = (campaigns: Campaign[]) =>
  planOrder([...campaigns].sort((a, b) => (a.until < b.until ? -1 : a.until > b.until ? 1 : 0)));

/** Picks `count` slots as evenly spread as can be, each the nearest free one to where it should be. */
const spreadOver = (schedule: AdSchedule, campaign: Campaign, slots: Slot[], count: number, report: CampaignReport): Slot[] => {
  if (count <= 0 || !slots.length) return [];
  const used = new Set<number>();
  const picked: Slot[] = [];
  const step = slots.length / count;
  for (let n = 0; n < count; n++) {
    const target = Math.min(slots.length - 1, Math.floor(step * n + step / 2));
    // The nearest one that fits, looking both ways
    let found = -1;
    for (let distance = 0; distance < slots.length && found < 0; distance++) {
      for (const i of distance ? [target + distance, target - distance] : [target]) {
        if (i < 0 || i >= slots.length || used.has(i)) continue;
        const conflict = schedule.conflict(campaign, slots[i]);
        if (conflict) {
          if (distance === 0) report.conflicts[conflict] = (report.conflicts[conflict] ?? 0) + 1;
          continue;
        }
        found = i;
        break;
      }
    }
    if (found < 0) break;
    used.add(found);
    picked.push(slots[found]);
    schedule.add(slots[found], { campaignId: campaign.id, spot: 0 });
  }
  return picked;
};

/** Fills the emptiest blocks first: all empty ones that fit, then those with one, and so on. */
const fillEmptiest = (schedule: AdSchedule, campaign: Campaign, slots: Slot[], count: number, random: () => number, report: CampaignReport): Slot[] => {
  const picked: Slot[] = [];
  // In random order, so it does not always end up in the first hours
  const order = slots.map(slot => ({ slot, tie: random() })).sort((a, b) => a.tie - b.tie).map(({ slot }) => slot);
  for (let load = 0; load < MAX_BLOCK_ITEMS && picked.length < count; load++) {
    for (const slot of order) {
      if (picked.length >= count) break;
      if ((schedule.block(slot)?.items.length ?? 0) !== load || schedule.conflict(campaign, slot)) continue;
      picked.push(slot);
      schedule.add(slot, { campaignId: campaign.id, spot: 0 });
    }
  }
  if (picked.length < count) report.conflicts.full = (report.conflicts.full ?? 0) + count - picked.length;
  return picked;
};

/**
 * Plans campaigns over their run. First the commercials they have after `after` go (except those
 * placed by hand), then they are planned again one by one, and last every block that changed is
 * put in order and the spots are taken in turn.
 */
export const planCampaigns = ({ data, days, campaignIds, after, random = Math.random }: AdPlanInput): AdPlanResult => {
  const schedule = new AdSchedule(days, data);
  const byId = new Map(data.campaigns.map(c => [c.id, c]));
  const campaigns = planOrder(campaignIds.flatMap(id => byId.get(id) ?? []));
  const touched = new Set<string>();
  const reports: CampaignReport[] = [];

  for (const campaign of campaigns) schedule.clear(campaign.id, after);
  const before = schedule.itemsByCampaign();
  const slotCache = new Map<string, Slot[]>();
  const slotsOf = (date: string) => {
    let slots = slotCache.get(date);
    if (!slots) slotCache.set(date, slots = dateSlots(data.blocks, date));
    return slots;
  };

  for (const campaign of campaigns) {
    const report: CampaignReport = { campaignId: campaign.id, wanted: 0, planned: 0, conflicts: {} };
    reports.push(report);
    if (campaign.placement === 'manual') continue;
    const existing = before.get(campaign.id) ?? [];
    const slots = campaignSlots(campaign, data.blocks, after, slotsOf);
    if (campaign.placement === 'daily') {
      const byDate = groupBy(slots, slot => slot.date);
      const had = groupBy(existing, e => e.slot.date);
      for (const [date, count] of dailyCounts(campaign)) {
        const own = byDate.get(date);
        if (!own) continue;
        const want = Math.max(0, count - (had.get(date)?.length ?? 0));
        report.wanted += want;
        report.planned += spreadOver(schedule, campaign, own, want, report).length;
      }
    } else {
      report.wanted = Math.max(0, campaign.total - existing.length);
      const picked = campaign.placement === 'filler'
        ? fillEmptiest(schedule, campaign, slots, report.wanted, random, report)
        : spreadOver(schedule, campaign, slots, report.wanted, report);
      report.planned = picked.length;
    }
    if (!campaign.spots.length && report.wanted) report.problem = 'spots';
    else if (!slots.length && report.wanted) report.problem = 'blocks';
    touched.add(campaign.id);
  }

  // The spots in turn, on from those that stay
  const planned = schedule.itemsByCampaign();
  for (const id of touched) {
    const campaign = byId.get(id)!;
    const items = planned.get(id) ?? [];
    const kept = items.filter(({ slot, item }) => slot.at <= after || item.manual).length;
    let turn = kept;
    for (const { slot, item } of items) {
      if (slot.at <= after || item.manual) continue;
      item.spot = campaign.spots.length ? turn++ % campaign.spots.length : 0;
    }
  }
  for (const date of schedule.changed) {
    const day = days.get(date)!;
    for (const block of day.blocks) {
      const definition = data.blocks.find(b => b.id === block.blockId);
      if (definition && blockTime(definition, date, block.hour) <= after) continue;
      block.items = orderBlock(block.items, byId, random);
    }
  }
  return { reports, changed: [...schedule.changed].sort() };
};

/** The dates planning needs: from the first to the last day of the campaigns, not before today. */
export const planDates = (campaigns: Campaign[], now: number): string[] => {
  const today = dateKey(now);
  const dates = new Set<string>();
  for (const campaign of campaigns) {
    for (const date of campaignDates(campaign)) if (date >= today) dates.add(date);
  }
  return [...dates].sort();
};

/** Blocks and days a campaign can still be in, as the campaign screen shows it. */
export const availability = (campaign: Campaign, blocks: AdBlock[], after = -Infinity) => {
  const slots = campaignSlots(campaign, blocks, after);
  return { blocks: slots.length, days: new Set(slots.map(slot => slot.date)).size };
};

// ---------- a block as it goes on air ----------

export type BreakItemKind = 'jingle' | 'spot' | 'reminder';

export interface BreakItem extends AudioRef {
  kind: BreakItemKind;
  campaignId?: string;
}

/**
 * Everything of a block in the order it plays: start jingle, the commercials with a jingle
 * between them, the reminders, end jingle. Commercials of campaigns that are gone, or without
 * spots, are left out; without commercials the block is empty.
 */
export const breakItems = (block: ScheduledBlock, definition: AdBlock | undefined, campaigns: Map<string, Campaign>): BreakItem[] => {
  const spots: BreakItem[] = [];
  const reminders: BreakItem[] = [];
  for (const item of block.items) {
    const campaign = campaigns.get(item.campaignId);
    const spot = campaign?.spots[item.spot] ?? campaign?.spots[0];
    if (!campaign || !spot) continue;
    const { path, title, duration } = spot;
    spots.push({ kind: 'spot', path, title, duration, campaignId: campaign.id });
    if (spot.reminder) reminders.push({ kind: 'reminder', ...spot.reminder, campaignId: campaign.id });
  }
  const all = [...spots, ...reminders];
  if (!all.length) return [];
  const { start, between, end } = definition?.jingles ?? {};
  const jingle = (ref: AudioRef): BreakItem => ({ kind: 'jingle', ...ref });
  const result: BreakItem[] = start ? [jingle(start)] : [];
  all.forEach((item, i) => {
    if (i && between) result.push(jingle(between));
    result.push(item);
  });
  if (end) result.push(jingle(end));
  return result;
};

/** Seconds a scheduled block lasts on air. */
export const breakSeconds = (block: ScheduledBlock, definition: AdBlock | undefined, campaigns: Map<string, Campaign>) =>
  breakItems(block, definition, campaigns).reduce((sum, item) => sum + item.duration, 0);

// ---------- for the planner and the playlist ----------

/** The items of a scheduled block as playlist items, tagged for the playlist and the as-run log. */
export const breakPlaylistItems = (block: ScheduledBlock | undefined, definition: AdBlock, data: AdsData): PlaylistItem[] => {
  if (!block) return [];
  const campaigns = new Map(data.campaigns.map(c => [c.id, c]));
  const advertisers = new Map(data.advertisers.map(a => [a.id, a]));
  return breakItems(block, definition, campaigns).map(({ kind, path, title, duration, campaignId }) => {
    const campaign = campaignId ? campaigns.get(campaignId) : undefined;
    const advertiser = campaign ? advertisers.get(campaign.advertiserId)?.name : undefined;
    return {
      id: newId('ad'),
      title,
      ...(advertiser && kind !== 'jingle' ? { artist: advertiser } : {}),
      path,
      ...(duration ? { duration } : {}),
      ad: {
        kind,
        block: definition.name,
        ...(campaign ? { campaignId: campaign.id, campaign: campaign.name } : {}),
        ...(advertiser ? { advertiser } : {}),
      },
    };
  });
};

/** The commercial blocks of a date for the planner, also the empty ones: what is booked later still finds its place. */
export const planBreaks = (date: string, day: AdsDay | null, data: AdsData): PlanBreak[] => {
  const blocks = new Map(data.blocks.map(b => [b.id, b]));
  return dateSlots(data.blocks, date).map(slot => {
    const definition = blocks.get(slot.blockId)!;
    const scheduled = day?.blocks.find(b => b.blockId === slot.blockId && b.hour === slot.hour);
    return {
      ref: { date, blockId: slot.blockId, hour: slot.hour },
      name: definition.name,
      mode: definition.mode,
      at: slot.at,
      items: breakPlaylistItems(scheduled, definition, data),
    };
  });
};

/** What a planned commercial block holds now; undefined when its block no longer exists (it then stays as planned). */
export const freshBreak = (planned: PlannedBreak, day: AdsDay | null, data: AdsData): PlaylistItem[] | undefined => {
  const definition = data.blocks.find(b => b.id === planned.ref.blockId);
  if (!definition) return undefined;
  return breakPlaylistItems(day?.blocks.find(b => b.blockId === planned.ref.blockId && b.hour === planned.ref.hour), definition, data);
};
