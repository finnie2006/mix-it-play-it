import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { AD_BLOCK_MODES, AdBlock, AdsData, MAX_AD_BLOCKS, MAX_BLOCK_ITEMS } from '@/lib/playout/ads';
import { MAX_NAME, fullWeek } from '@/lib/playout/catalog';
import { newId } from '@/lib/playout/model';
import { adsService } from '@/services/playout/adsService';
import { useT } from '@/i18n/useT';
import { WeekMatrix } from '../databank/WeekMatrix';
import { AudioPicker } from './shared';
import { FIELD, LIST_ITEM, OUTLINE, offsetText, parseOffset, whole } from './format';

/** The commercial blocks: when they come, how, how long they may be, and their jingles. */
export const BlocksTab: React.FC<{ ads: AdsData; entries: LibraryEntry[] }> = ({ ads, entries }) => {
  const t = useT();
  const blocks = [...ads.blocks].sort((a, b) => a.offset - b.offset);
  const [chosen, setChosen] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const block = blocks.find(b => b.id === chosen) ?? blocks[0];

  const add = () => {
    const id = newId('blk');
    const free = [29 * 60, 0, 15 * 60, 45 * 60, 3600].find(offset => !ads.blocks.some(b => b.offset === offset)) ?? 29 * 60;
    adsService.saveBlock({
      id, name: t('ads.block.newName', { time: offsetText(free) }), offset: free, mode: free === 3600 ? 'fill' : 'slide',
      hours: fullWeek(), maxItems: 6, maxSeconds: 0, jingles: {},
    });
    setChosen(id);
  };

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-52 shrink-0 flex-col gap-2 border-r border-rule pr-3">
        <ul className="min-h-0 flex-1 overflow-y-auto" aria-label={t('ads.tab.blocks')}>
          {blocks.map(b => (
            <li key={b.id}>
              <button type="button" aria-current={b.id === block?.id} onClick={() => setChosen(b.id)} className={LIST_ITEM(b.id === block?.id)}>
                <span className="w-12 shrink-0 font-mono text-xs text-muted">:{offsetText(b.offset)}</span>
                <span className="truncate">{b.name}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex gap-1">
          <Button type="button" variant="outline" className={OUTLINE} disabled={ads.blocks.length >= MAX_AD_BLOCKS} onClick={add}><Plus size={14} /> {t('ads.add')}</Button>
          <Button type="button" variant="outline" className={OUTLINE} disabled={!block} onClick={() => setRemoving(true)} title={t('ads.remove')} aria-label={t('ads.remove')}><Trash2 size={14} /></Button>
        </div>
      </div>
      {block
        ? <BlockEditor key={block.id} block={block} entries={entries} />
        : <p className="flex-1 p-8 text-center text-sm text-muted">{t('ads.block.empty')}</p>}
      <ConfirmDialog
        open={removing && !!block}
        title={t('ads.block.removeTitle')}
        description={<p>{t('ads.block.removeText', { name: block?.name ?? '' })}</p>}
        confirmLabel={t('ads.remove')}
        onConfirm={() => {
          if (block) adsService.removeBlock(block.id);
          setRemoving(false);
        }}
        onCancel={() => setRemoving(false)}
      />
    </div>
  );
};

const BlockEditor: React.FC<{ block: AdBlock; entries: LibraryEntry[] }> = ({ block, entries }) => {
  const t = useT();
  const [name, setName] = useState(block.name);
  const [time, setTime] = useState(offsetText(block.offset));
  const update = (change: Partial<AdBlock>) => adsService.saveBlock({ ...block, ...change });
  const offset = parseOffset(time);
  // Only a fill block can end on the top of the next hour
  const valid = offset !== null && (offset < 3600 || block.mode === 'fill');

  return (
    <div className="min-w-0 flex-1 space-y-4 overflow-y-auto pl-4 text-sm">
      <div className="flex flex-wrap items-end gap-4">
        <label className="grid gap-1">{t('ads.name')}
          <Input value={name} maxLength={MAX_NAME} onChange={event => setName(event.target.value)} onBlur={() => (name.trim() ? update({ name: name.trim() }) : setName(block.name))} className="h-8 w-56 border-rule bg-raise text-ink" />
        </label>
        <label className="grid gap-1" title={t('ads.block.timeHelp')}>{block.mode === 'fill' ? t('ads.block.endsAt') : t('ads.block.time')}
          <input
            className={`${FIELD} w-24 font-mono ${valid ? '' : 'border-bad'}`}
            value={time}
            placeholder="29:00"
            aria-invalid={!valid}
            onChange={event => setTime(event.target.value)}
            onBlur={() => (valid ? update({ offset: offset! }) : setTime(offsetText(block.offset)))}
          />
        </label>
        <label className="grid gap-1">{t('ads.block.mode')}
          <select
            className={FIELD}
            value={block.mode}
            onChange={event => {
              const mode = event.target.value as AdBlock['mode'];
              const kept = mode === 'fill' || block.offset < 3600 ? block.offset : 3599;
              setTime(offsetText(kept));
              update({ mode, offset: kept });
            }}
          >
            {AD_BLOCK_MODES.map(mode => <option key={mode} value={mode}>{t(`ads.mode.${mode}`)}</option>)}
          </select>
        </label>
        <label className="grid gap-1">{t('ads.block.maxItems')}
          <input type="number" min={1} max={MAX_BLOCK_ITEMS} className={`${FIELD} w-20`} value={block.maxItems} onChange={event => update({ maxItems: whole(event.target.value, 1, MAX_BLOCK_ITEMS) })} />
        </label>
        <label className="grid gap-1" title={t('ads.block.maxSecondsHelp')}>{t('ads.block.maxSeconds')}
          <input type="number" min={0} max={3600} className={`${FIELD} w-24`} value={block.maxSeconds} onChange={event => update({ maxSeconds: whole(event.target.value, 0, 3600) })} />
        </label>
      </div>
      <p className="max-w-3xl text-xs text-muted">{t(`ads.modeHelp.${block.mode}`)}</p>
      <div>
        <h4 className="mb-1 font-medium">{t('ads.block.hours')}</h4>
        <div className="max-w-4xl"><WeekMatrix week={block.hours} onChange={hours => update({ hours })} /></div>
      </div>
      <div>
        <h4 className="mb-1 font-medium">{t('ads.block.jingles')}</h4>
        <p className="mb-2 text-xs text-muted">{t('ads.block.jinglesHelp')}</p>
        <div className="grid max-w-4xl gap-3 md:grid-cols-3">
          {(['start', 'between', 'end'] as const).map(key => (
            <AudioPicker
              key={key}
              entries={entries}
              label={t(`ads.jingle.${key}`)}
              value={block.jingles[key]}
              onChange={value => {
                const jingles = { ...block.jingles };
                if (value) jingles[key] = value;
                else delete jingles[key];
                update({ jingles });
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
