import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Catalog, ColumnId, LABEL_COLORS, Label, LabelColor, LabelColumn, MAX_LABELS, MAX_NAME, labelColor, labelsOf } from '@/lib/playout/catalog';
import { moveItem, newId } from '@/lib/playout/model';
import { catalogService } from '@/services/playout/catalogService';
import { useT } from '@/i18n/useT';

const SMALL_BUTTON = 'flex h-8 w-8 shrink-0 items-center justify-center rounded text-muted hover:bg-raise-2 hover:text-ink disabled:pointer-events-none disabled:opacity-30';

/** The label columns: their names, labels and colours. */
export const LabelsDialog: React.FC<{ open: boolean; catalog: Catalog; onClose: () => void }> = ({ open, catalog, onClose }) => {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={value => !value && onClose()}>
      <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col border-rule bg-paper-2 text-ink">
        <DialogHeader>
          <DialogTitle>{t('db.labels.title')}</DialogTitle>
          <DialogDescription className="text-ink-2">{t('db.labels.description')}</DialogDescription>
        </DialogHeader>
        {open && <LabelsBody catalog={catalog} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
};

const LabelsBody: React.FC<{ catalog: Catalog; onClose: () => void }> = ({ catalog, onClose }) => {
  const t = useT();
  const [columns, setColumns] = useState<LabelColumn[]>(catalog.columns);
  const [active, setActive] = useState<ColumnId>('kind');
  const column = columns.find(c => c.id === active)!;
  const update = (change: Partial<LabelColumn>) => setColumns(list => list.map(c => (c.id === active ? { ...c, ...change } : c)));
  const updateLabel = (id: string, change: Partial<Label>) => update({ labels: column.labels.map(label => (label.id === id ? { ...label, ...change } : label)) });
  const used = (id: string) => Object.values(catalog.tracks).filter(meta => labelsOf(meta, active).includes(id)).length;

  const remove = (label: Label) => {
    const count = used(label.id);
    if (count && !window.confirm(t('db.labels.confirmDelete', { name: label.name, count }))) return;
    update({ labels: column.labels.filter(l => l.id !== label.id) });
  };

  const save = () => {
    catalogService.setColumns(columns.map(c => ({
      ...c,
      name: c.name.trim() || catalog.columns.find(old => old.id === c.id)!.name,
      labels: c.labels.map(label => ({ ...label, name: label.name.trim() })).filter(label => label.name),
    })));
    onClose();
  };

  return (
    <>
      <div className="flex flex-wrap gap-1" role="tablist" aria-label={t('db.labels.title')}>
        {columns.map(c => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={c.id === active}
            onClick={() => setActive(c.id)}
            className={`rounded px-2 py-1 text-sm ${c.id === active ? 'bg-raise-2 text-ink' : 'text-muted hover:text-ink'}`}
          >
            {c.name || '…'}
          </button>
        ))}
      </div>
      <label className="grid grid-cols-[8rem_1fr] items-center gap-2 text-sm">
        <span className="text-ink-2">{t('db.labels.columnName')}</span>
        <Input value={column.name} maxLength={MAX_NAME} onChange={e => update({ name: e.target.value })} className="border-rule bg-raise text-ink" />
      </label>
      <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto">
        {column.labels.map((label, i) => (
          <li key={label.id} className="flex items-center gap-1">
            <Input
              value={label.name}
              maxLength={MAX_NAME}
              aria-label={t('db.labels.name')}
              onChange={e => updateLabel(label.id, { name: e.target.value })}
              className="h-8 border-rule bg-raise text-ink"
              style={{ color: active === 'kind' ? labelColor(label.color) : undefined }}
            />
            {active === 'kind' && (
              <select
                value={label.color ?? ''}
                aria-label={t('db.labels.color')}
                onChange={e => updateLabel(label.id, { color: (e.target.value || undefined) as LabelColor | undefined })}
                className="h-8 shrink-0 rounded border border-rule bg-raise px-1 text-sm text-ink"
              >
                <option value="">{t('db.color.none')}</option>
                {LABEL_COLORS.map(color => <option key={color} value={color} style={{ color: labelColor(color) }}>{t(`db.color.${color}`)}</option>)}
              </select>
            )}
            <button type="button" className={SMALL_BUTTON} disabled={i === 0} onClick={() => update({ labels: moveItem(column.labels, i, i - 1) })} title={t('db.labels.up')} aria-label={t('db.labels.up')}><ArrowUp size={14} /></button>
            <button type="button" className={SMALL_BUTTON} disabled={i === column.labels.length - 1} onClick={() => update({ labels: moveItem(column.labels, i, i + 1) })} title={t('db.labels.down')} aria-label={t('db.labels.down')}><ArrowDown size={14} /></button>
            <button type="button" className={SMALL_BUTTON} onClick={() => remove(label)} title={t('db.labels.delete', { name: label.name })} aria-label={t('db.labels.delete', { name: label.name })}><Trash2 size={14} /></button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2 border-t border-rule pt-3">
        <Button
          type="button"
          variant="outline"
          className="h-9 gap-1 border-rule bg-raise text-ink hover:bg-raise-2"
          disabled={column.labels.length >= MAX_LABELS}
          onClick={() => update({ labels: [...column.labels, { id: newId('lbl'), name: t('db.labels.new') }] })}
        >
          <Plus size={14} /> {t('db.labels.add')}
        </Button>
        <div className="ml-auto flex gap-2">
          <Button type="button" variant="outline" className="h-9 border-rule bg-raise text-ink hover:bg-raise-2" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="button" className="h-9" onClick={save}>{t('db.save')}</Button>
        </div>
      </div>
    </>
  );
};
