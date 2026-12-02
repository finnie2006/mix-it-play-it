import React, { useState } from 'react';
import {
  Copy, FileDown, Group, Headphones, History as HistoryIcon, ListEnd, ListPlus, SlidersHorizontal, Tags, Trash2, User, WandSparkles,
} from 'lucide-react';
import { FIELD_IDS, FieldId, GROUP_FIELDS, LabelColumn, Preset } from '@/lib/playout/catalog';
import { useT } from '@/i18n/useT';
import { MenuItem, Popup } from './Popup';
import { fieldName } from './fields';

export interface Point { x: number; y: number }

const Line = () => <div className="my-1 border-t border-rule" />;

export interface RowActions {
  edit: () => void;
  prelisten: () => void;
  editMix: () => void;
  playNext: () => void;
  addEnd: () => void;
  history: () => void;
  showArtist: (() => void) | null;
  showSimilar: (() => void) | null;
  copy: () => void;
}

/** Right-click on one or more tracks. */
export const RowMenu: React.FC<{ at: Point; count: number; actions: RowActions; onClose: () => void }> = ({ at, count, actions, onClose }) => {
  const t = useT();
  const run = (action: () => void) => () => {
    onClose();
    action();
  };
  return (
    <Popup {...at} onClose={onClose} label={t('db.menu.track')} className="w-72">
      <MenuItem icon={<Tags size={14} />} hint="Ctrl+M" onClick={run(actions.edit)}>{count > 1 ? t('db.menu.editMany', { count }) : t('db.menu.edit')}</MenuItem>
      <MenuItem icon={<Copy size={14} />} hint="Ctrl+C" onClick={run(actions.copy)}>{t('db.menu.copy')}</MenuItem>
      <Line />
      <MenuItem icon={<ListPlus size={14} />} onClick={run(actions.playNext)}>{t('lib.playNext')}</MenuItem>
      <MenuItem icon={<ListEnd size={14} />} onClick={run(actions.addEnd)}>{t('lib.addEnd')}</MenuItem>
      <MenuItem icon={<Headphones size={14} />} disabled={count > 1} onClick={run(actions.prelisten)}>{t('db.menu.prelisten')}</MenuItem>
      <MenuItem icon={<SlidersHorizontal size={14} />} disabled={count > 1} onClick={run(actions.editMix)}>{t('deck.mixEditor')}</MenuItem>
      <MenuItem icon={<HistoryIcon size={14} />} disabled={count > 1} onClick={run(actions.history)}>{t('db.menu.history')}</MenuItem>
      <Line />
      <MenuItem icon={<User size={14} />} disabled={!actions.showArtist} onClick={run(() => actions.showArtist?.())}>{t('db.menu.showArtist')}</MenuItem>
      <MenuItem icon={<WandSparkles size={14} />} disabled={!actions.showSimilar} onClick={run(() => actions.showSimilar?.())}>{t('db.menu.showSimilar')}</MenuItem>
    </Popup>
  );
};

/** Right-click on a folder. */
export const FolderMenu: React.FC<{ at: Point; count: number; disabled: boolean; onEdit: () => void; onClose: () => void }> = ({ at, count, disabled, onEdit, onClose }) => {
  const t = useT();
  return (
    <Popup {...at} onClose={onClose} label={t('lib.folderNav')} className="w-72">
      <MenuItem
        icon={<Tags size={14} />}
        disabled={disabled || count === 0}
        onClick={() => {
          onClose();
          onEdit();
        }}
      >
        {count === 1 ? t('db.menu.edit') : t('db.menu.editMany', { count })}
      </MenuItem>
    </Popup>
  );
};

/** Which columns the list shows. */
export const ColumnMenu: React.FC<{
  at: Point;
  columns: LabelColumn[];
  shown: FieldId[];
  automatic: boolean;
  onChange: (fields: FieldId[] | null) => void;
  onGroup: ((field: FieldId) => void) | null;
  /** The column that was clicked. */
  field: FieldId | null;
  onClose: () => void;
}> = ({ at, columns, shown, automatic, onChange, onGroup, field, onClose }) => {
  const t = useT();
  return (
    <Popup {...at} onClose={onClose} label={t('db.columns')} className="w-60">
      {field && onGroup && GROUP_FIELDS.includes(field) && (
        <>
          <MenuItem icon={<Group size={14} />} onClick={() => { onClose(); onGroup(field); }}>{t('db.menu.groupBy', { field: fieldName(field, columns, t) })}</MenuItem>
          <Line />
        </>
      )}
      <MenuItem disabled={automatic} onClick={() => onChange(null)}>{t('db.columnsAuto')}</MenuItem>
      <Line />
      {FIELD_IDS.map(id => (
        <label key={id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-ink-2 hover:bg-raise-2 hover:text-ink">
          <input
            type="checkbox"
            checked={shown.includes(id)}
            disabled={id === 'title'}
            onChange={() => onChange(FIELD_IDS.filter(f => (f === id ? !shown.includes(f) : shown.includes(f))))}
          />
          <span className="truncate">{fieldName(id, columns, t)}</span>
        </label>
      ))}
    </Popup>
  );
};

/** Saved views: filter, columns, grouping and sorting under a name. */
export const PresetMenu: React.FC<{
  at: Point;
  presets: Preset[];
  onUse: (preset: Preset) => void;
  onSave: (name: string) => void;
  onRemove: (preset: Preset) => void;
  onClose: () => void;
}> = ({ at, presets, onUse, onSave, onRemove, onClose }) => {
  const t = useT();
  const [name, setName] = useState('');
  const trimmed = name.trim();
  return (
    <Popup {...at} onClose={onClose} label={t('db.presets')} className="w-72">
      {presets.length === 0 && <p className="px-2 py-2 text-muted">{t('db.presetsEmpty')}</p>}
      {presets.map(preset => (
        <div key={preset.id} className="flex items-center">
          <div className="min-w-0 flex-1"><MenuItem onClick={() => { onClose(); onUse(preset); }}>{preset.name}</MenuItem></div>
          <button
            type="button"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-muted hover:bg-raise-2 hover:text-ink"
            onClick={() => window.confirm(t('db.presetDeleteConfirm', { name: preset.name })) && onRemove(preset)}
            title={t('db.presetDelete', { name: preset.name })}
            aria-label={t('db.presetDelete', { name: preset.name })}
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <Line />
      <form
        className="flex gap-1 p-1"
        onSubmit={event => {
          event.preventDefault();
          if (!trimmed) return;
          onSave(trimmed);
          onClose();
        }}
      >
        <input
          value={name}
          maxLength={60}
          onChange={event => setName(event.target.value)}
          placeholder={t('db.presetName')}
          aria-label={t('db.presetName')}
          className="h-8 min-w-0 flex-1 rounded border border-rule bg-raise px-2 text-ink placeholder:text-muted"
        />
        <button type="submit" disabled={!trimmed} className="rounded bg-primary px-3 text-on-fill disabled:opacity-40">{t('db.save')}</button>
      </form>
    </Popup>
  );
};

/** Less used things: labels, filling in from tags, export. */
export const ToolsMenu: React.FC<{ at: Point; onLabels: () => void; onFill: () => void; onExport: () => void; onColumns: () => void; onClose: () => void }> = ({ at, onLabels, onFill, onExport, onColumns, onClose }) => {
  const t = useT();
  const run = (action: () => void) => () => {
    onClose();
    action();
  };
  return (
    <Popup {...at} onClose={onClose} label={t('db.tools')} className="w-72">
      <MenuItem icon={<Tags size={14} />} onClick={run(onLabels)}>{t('db.labels.title')}</MenuItem>
      <MenuItem icon={<WandSparkles size={14} />} onClick={run(onFill)}>{t('db.fill')}</MenuItem>
      <MenuItem icon={<SlidersHorizontal size={14} />} onClick={run(onColumns)}>{t('db.columns')}</MenuItem>
      <MenuItem icon={<FileDown size={14} />} onClick={run(onExport)}>{t('db.export')}</MenuItem>
    </Popup>
  );
};
