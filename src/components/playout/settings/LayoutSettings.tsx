import React from 'react';
import { ArrowLeftRight, RotateCcw } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import type { PlayoutLayout } from '../layout';
import { useT } from '@/i18n/useT';
import type { MessageKey } from '@/i18n/i18n';

const CARTWALL_PLACES: Array<[PlayoutLayout['cartwall'], MessageKey]> = [
  ['bottom', 'layout.fullWidth'],
  ['under-left', 'layout.underLeft'],
  ['under-right', 'layout.underRight'],
  ['right', 'layout.rightSide'],
  ['hidden', 'layout.hidden'],
];

/** Arrange the playout tab: cartwall position, panels shown and their order. Sizes are set by dragging the dividers. */
export const LayoutSettings: React.FC<{
  layout: PlayoutLayout;
  onChange: (change: Partial<PlayoutLayout>) => void;
  onReset: () => void;
}> = ({ layout, onChange, onReset }) => {
  const t = useT();
  return (
    <div className="max-w-md space-y-4">
      <div className="space-y-2">
        <div className="text-sm font-semibold">{t('cart.title')}</div>
        <div className="grid grid-cols-2 gap-0.5 rounded-md border border-rule bg-raise p-0.5" role="radiogroup" aria-label={t('layout.cartwallPosition')}>
          {CARTWALL_PLACES.map(([place, label]) => (
            <button
              key={place}
              type="button"
              role="radio"
              aria-checked={layout.cartwall === place}
              onClick={() => onChange({ cartwall: place, cartwallSize: null })}
              className={`rounded px-2 py-1 text-sm ${place === 'hidden' ? 'col-span-2' : ''} ${layout.cartwall === place ? 'bg-primary text-on-fill' : 'text-ink-2 hover:text-ink'}`}
            >
              {t(label)}
            </button>
          ))}
        </div>
        {layout.cartwall === 'hidden' && (
          <p className="text-xs text-muted">{t('layout.hiddenNote')}</p>
        )}
      </div>

      <div className="space-y-2">
        <div className="text-sm font-semibold">{t('layout.panels')}</div>
        <Toggle
          label={t('layout.showLibrary')}
          help={t('layout.showLibraryHelp')}
          checked={layout.library}
          onChange={library => onChange({ library })}
        />
        <Toggle
          label={t('layout.compactDecks')}
          help={t('layout.compactDecksHelp')}
          checked={layout.compactDecks}
          onChange={compactDecks => onChange({ compactDecks })}
        />
      </div>

      <div className="space-y-2">
        <div className="text-sm font-semibold">{t('layout.windows')}</div>
        <Toggle
          label={t('notes.title')}
          help={t('layout.notesWindowHelp')}
          checked={layout.notesWindow}
          onChange={notesWindow => onChange({ notesWindow })}
        />
        <Toggle
          label={t('log.title')}
          help={t('layout.logWindowHelp')}
          checked={layout.logWindow}
          onChange={logWindow => onChange({ logWindow })}
        />
      </div>

      {layout.library && (
        <button
          type="button"
          onClick={() => onChange({ libraryFirst: !layout.libraryFirst, split: 1 - layout.split })}
          className="flex w-full items-center gap-2 rounded-md border border-rule bg-raise px-3 py-2 text-sm hover:bg-raise-2"
        >
          <ArrowLeftRight size={14} />
          {layout.libraryFirst ? t('layout.playlistLeft') : t('layout.libraryLeft')}
        </button>
      )}

      <p className="text-xs text-muted">
        {t('layout.help')}
      </p>

      <button type="button" onClick={onReset} className="flex items-center gap-1.5 text-sm text-muted hover:text-ink">
        <RotateCcw size={13} /> {t('layout.reset')}
      </button>
    </div>
  );
};

const Toggle: React.FC<{ label: string; help: string; checked: boolean; onChange: (checked: boolean) => void }> = ({ label, help, checked, onChange }) => (
  <label className="flex cursor-pointer items-start gap-3 rounded-md border border-rule bg-raise px-3 py-2">
    <span className="min-w-0 flex-1">
      <span className="block text-sm">{label}</span>
      <span className="block text-xs text-muted">{help}</span>
    </span>
    <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
  </label>
);
