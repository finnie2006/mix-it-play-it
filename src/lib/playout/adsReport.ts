import { AdBlock, AdsData, AdsDay, Campaign, blockTime } from './ads';

/**
 * Reports for advertisers: what is planned for a campaign, and what was on air (proof of
 * broadcast, from the as-run log). A report is a table that becomes a CSV file or a page to
 * print or save as PDF. Everything here is pure; the texts come from the caller.
 */

export interface ReportTable {
  title: string;
  /** Lines under the title: advertiser, period, totals. */
  lines: string[];
  columns: string[];
  rows: Array<Array<string | number>>;
}

export interface PlannedSpot {
  at: number;
  date: string;
  block: string;
  title: string;
  seconds: number;
}

/** A campaign's commercials in the schedule, in order of time. */
export const plannedSpots = (campaign: Campaign, days: AdsDay[], data: AdsData): PlannedSpot[] => {
  const blocks = new Map<string, AdBlock>(data.blocks.map(b => [b.id, b]));
  const found: PlannedSpot[] = [];
  for (const day of days) {
    for (const block of day.blocks) {
      const definition = blocks.get(block.blockId);
      for (const item of block.items) {
        if (item.campaignId !== campaign.id) continue;
        const spot = campaign.spots[item.spot] ?? campaign.spots[0];
        found.push({
          at: definition ? blockTime(definition, day.date, block.hour) : new Date(`${day.date}T00:00`).getTime() + block.hour * 3600_000,
          date: day.date,
          block: definition?.name ?? block.blockId,
          title: spot?.title ?? '',
          seconds: spot ? Math.round(spot.duration + (spot.reminder?.duration ?? 0)) : 0,
        });
      }
    }
  }
  return found.sort((a, b) => a.at - b.at);
};

/** A commercial counts as broadcast when it played to its end, or (length unknown) was not stopped. */
export const airedWhole = (aired: Pick<AiredAd, 'ended' | 'played' | 'length'>) =>
  aired.ended === 'end' || aired.ended === 'handover' || (aired.length !== null && aired.played >= aired.length - 1);

export interface ProofSummary {
  campaignId: string;
  campaign: string;
  /** Spots and reminders on air. */
  aired: number;
  /** Of them, played whole. */
  whole: number;
  seconds: number;
}

/** Per campaign: how often on air and how often whole, jingles left out. */
export const proofSummary = (aired: AiredAd[]): ProofSummary[] => {
  const byCampaign = new Map<string, ProofSummary>();
  for (const line of aired) {
    if (line.kind === 'jingle') continue;
    const key = line.campaignId || line.campaign;
    const summary = byCampaign.get(key) ?? { campaignId: line.campaignId, campaign: line.campaign, aired: 0, whole: 0, seconds: 0 };
    summary.aired++;
    if (airedWhole(line)) summary.whole++;
    summary.seconds += line.played;
    byCampaign.set(key, summary);
  }
  return [...byCampaign.values()].sort((a, b) => a.campaign.localeCompare(b.campaign));
};

/** The lines of an advertiser or a campaign (by id, or by name for lines of a campaign that is gone). */
export const airedOf = (aired: AiredAd[], filter: { campaign?: Campaign; advertiser?: string }) =>
  aired.filter(line => line.kind !== 'jingle'
    && (!filter.campaign || line.campaignId === filter.campaign.id)
    && (!filter.advertiser || line.advertiser === filter.advertiser));

// ---------- as a file ----------

export const reportCsvRows = (table: ReportTable): Array<Array<string | number>> => [
  [table.title], ...table.lines.map(line => [line]), [], table.columns, ...table.rows,
];

const escape = (text: string | number) =>
  String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** A page to print or save as PDF; numbers right-aligned. */
export const reportHtml = (table: ReportTable, language: string): string => `<!DOCTYPE html>
<html lang="${escape(language)}"><head><meta charset="utf-8"><title>${escape(table.title)}</title>
<style>
  @page { margin: 16mm; }
  body { font: 10pt/1.4 system-ui, sans-serif; color: #000; }
  h1 { font-size: 15pt; margin: 0 0 4pt; }
  p { margin: 0; color: #333; }
  table { border-collapse: collapse; width: 100%; margin-top: 12pt; }
  th, td { padding: 3pt 6pt; border-bottom: 0.5pt solid #bbb; text-align: left; }
  th { border-bottom: 1pt solid #000; }
  td.n, th.n { text-align: right; font-variant-numeric: tabular-nums; }
  tr { break-inside: avoid; }
</style></head><body>
<h1>${escape(table.title)}</h1>
${table.lines.map(line => `<p>${escape(line)}</p>`).join('\n')}
<table><thead><tr>${table.columns.map((c, i) => `<th${typeof table.rows[0]?.[i] === 'number' ? ' class="n"' : ''}>${escape(c)}</th>`).join('')}</tr></thead>
<tbody>
${table.rows.map(row => `<tr>${row.map(cell => `<td${typeof cell === 'number' ? ' class="n"' : ''}>${escape(cell)}</td>`).join('')}</tr>`).join('\n')}
</tbody></table>
</body></html>`;
