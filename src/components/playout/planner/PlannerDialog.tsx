import React, { useMemo, useState } from 'react';
import { CalendarClock, CalendarDays, Clock, Copy, ListChecks, Plus, Trash2, Wand2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { buildRows } from '@/lib/playout/catalog';
import { newId } from '@/lib/playout/model';
import { MAX_FORMATS } from '@/lib/playout/planner';
import { plannerService } from '@/services/playout/plannerService';
import { useCatalog } from '@/hooks/useCatalog';
import { usePlanner } from '@/hooks/usePlanner';
import { useT } from '@/i18n/useT';
import { FormatEditor } from './FormatEditor';
import { DaysTab } from './DaysTab';
import { PlanningTab } from './PlanningTab';
import { RulesTab } from './RulesTab';
import { formatColor } from './formatColor';

const OUTLINE = 'h-8 gap-1 border-rule bg-raise px-2 text-xs text-ink hover:bg-raise-2 hover:text-ink';

/** The format planner: hour formats, and the rules for choosing tracks. */
interface PlannerDialogProps {
  entries: LibraryEntry[];
  className?: string;
  /** Opened from elsewhere (a menu): no button of its own. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export const PlannerDialog: React.FC<PlannerDialogProps> = React.memo(({ entries, className, open: openFromOutside, onOpenChange }) => {
  const t = useT();
  const [openHere, setOpenHere] = useState(false);
  if (!window.electronAPI?.planner) return null;
  const controlled = openFromOutside !== undefined;
  const open = controlled ? openFromOutside : openHere;
  const setOpen = controlled ? (onOpenChange ?? (() => {})) : setOpenHere;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!controlled && (
      <DialogTrigger asChild>
        <button type="button" className={className} title={t('planner.buttonTitle')}>
          <CalendarClock size={16} /> {t('planner.button')}
        </button>
      </DialogTrigger>
      )}
      <DialogContent className="flex h-[92vh] max-w-[96rem] flex-col border-rule bg-paper-2 text-ink sm:w-[96vw]">
        <DialogHeader>
          <DialogTitle>{t('planner.title')}</DialogTitle>
          <DialogDescription className="text-ink-2">{t('planner.description')}</DialogDescription>
        </DialogHeader>
        {open && <PlannerBody entries={entries} onClose={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
});
PlannerDialog.displayName = 'PlannerDialog';

const PlannerBody: React.FC<{ entries: LibraryEntry[]; onClose: () => void }> = ({ entries, onClose }) => {
  const t = useT();
  const { planner, ready, error } = usePlanner();
  const { catalog, stats, ready: catalogReady, error: catalogError } = useCatalog();
  const rows = useMemo(() => buildRows(entries, catalog, stats), [entries, catalog, stats]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [tab, setTab] = useState('formats');
  const formats = useMemo(
    () => [...planner.formats].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })),
    [planner.formats],
  );
  const format = formats.find(f => f.id === chosen) ?? formats[0];
  const problem = error ?? catalogError;
  const full = formats.length >= MAX_FORMATS;

  const add = () => {
    const id = newId('fmt');
    plannerService.saveFormat({ id, name: t('planner.newFormat'), reserve: 0, lines: [{ id: newId('line'), type: 'criteria', marks: {} }] });
    setChosen(id);
  };
  const copy = () => {
    const id = newId('fmt');
    plannerService.saveFormat({ ...format, id, name: t('planner.copyName', { name: format.name }).slice(0, 60), lines: format.lines.map(line => ({ ...line, id: newId('line') })) });
    setChosen(id);
  };

  return (
    <>
      {problem && <p role="alert" className="rounded border border-bad bg-bad-soft px-3 py-2 text-sm">{t('planner.error', { message: problem })}</p>}
      {ready && catalogReady && (
        <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
          <TabsList className="shrink-0 justify-start bg-raise">
            <TabsTrigger value="formats" className="gap-2"><Clock size={14} /> {t('planner.tab.formats')}</TabsTrigger>
            <TabsTrigger value="days" className="gap-2"><CalendarDays size={14} /> {t('planner.tab.days')}</TabsTrigger>
            <TabsTrigger value="planning" className="gap-2"><Wand2 size={14} /> {t('planner.tab.planning')}</TabsTrigger>
            <TabsTrigger value="rules" className="gap-2"><ListChecks size={14} /> {t('planner.tab.rules')}</TabsTrigger>
          </TabsList>
          <TabsContent value="formats" className="min-h-0 flex-1 data-[state=active]:flex">
            <div className="flex w-48 shrink-0 flex-col gap-2 border-r border-rule pr-3">
              <ul className="min-h-0 flex-1 overflow-y-auto" aria-label={t('planner.tab.formats')}>
                {formats.map(f => (
                  <li key={f.id}>
                    <button
                      type="button"
                      aria-current={f.id === format?.id}
                      onClick={() => setChosen(f.id)}
                      className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm ${f.id === format?.id ? 'bg-raise-2 text-ink' : 'text-ink-2 hover:bg-raise'}`}
                    >
                      <span className="h-4 w-1 shrink-0 rounded-full" style={{ backgroundColor: formatColor(planner.formats, f.id) }} />
                      <span className="truncate">{f.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex gap-1">
                <Button type="button" variant="outline" className={OUTLINE} disabled={full} onClick={add}><Plus size={14} /> {t('planner.add')}</Button>
                <Button type="button" variant="outline" className={OUTLINE} disabled={!format || full} onClick={copy} title={t('planner.copy')} aria-label={t('planner.copy')}><Copy size={14} /></Button>
                <Button type="button" variant="outline" className={OUTLINE} disabled={!format} onClick={() => setRemoving(true)} title={t('planner.remove')} aria-label={t('planner.remove')}><Trash2 size={14} /></Button>
              </div>
            </div>
            {format
              ? <FormatEditor key={format.id} format={format} rows={rows} columns={catalog.columns} onPlanned={onClose} />
              : <p className="flex-1 p-8 text-center text-sm text-muted">{t('planner.empty')}</p>}
          </TabsContent>
          <TabsContent value="days" className="min-h-0 flex-1 data-[state=active]:flex">
            <DaysTab planner={planner} formats={formats} />
          </TabsContent>
          <TabsContent value="planning" className="min-h-0 flex-1 data-[state=active]:flex">
            <PlanningTab
              planner={planner}
              formats={planner.formats}
              onShowDays={() => setTab('days')}
              onShowFormat={id => {
                setChosen(id);
                setTab('formats');
              }}
            />
          </TabsContent>
          <TabsContent value="rules" className="min-h-0 flex-1 overflow-y-auto">
            <RulesTab settings={planner.settings} />
          </TabsContent>
        </Tabs>
      )}
      <ConfirmDialog
        open={removing && !!format}
        title={t('planner.removeTitle')}
        description={<p>{t('planner.removeText', { name: format?.name ?? '' })}</p>}
        confirmLabel={t('planner.remove')}
        onConfirm={() => {
          if (format) plannerService.removeFormat(format.id);
          setRemoving(false);
        }}
        onCancel={() => setRemoving(false)}
      />
    </>
  );
};
