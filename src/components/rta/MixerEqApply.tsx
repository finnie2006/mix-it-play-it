import React, { useState } from 'react';
import { RotateCcw, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/hooks/use-toast';
import { EqFilter } from '@/lib/rta/eq';
import { MIXER_EQ_TARGETS, MixerEqPlan, MixerEqState, MixerEqTarget, describeBand, planMixerEq } from '@/lib/rta/mixerEq';
import { formatFrequency } from '@/lib/rta/bands';
import { EqBackup, applyMixerEq, getEqBackup, readMixerEq, restoreMixerEq } from '@/services/mixerEqService';
import { useT } from '@/i18n/useT';

const TARGET_KEY = 'rta-eq-target';

const loadTarget = (): MixerEqTarget => {
  try {
    const saved = localStorage.getItem(TARGET_KEY);
    if (MIXER_EQ_TARGETS.some(t => t.id === saved)) return saved as MixerEqTarget;
  } catch { /* storage unavailable */ }
  return 'lr';
};

const labelOf = (target: MixerEqTarget) => MIXER_EQ_TARGETS.find(t => t.id === target)?.label ?? target;

const BandList: React.FC<{ state: MixerEqState }> = ({ state }) => {
  const t = useT();
  return (
  <ul className="font-mono text-xs tabular-nums">
    {state.on ? null : <li className="text-muted">{t('rtaEq.eqSwitchedOff')}</li>}
    {state.bands.map((band, i) => (
      <li key={i}>{i + 1}: {describeBand(band)}</li>
    ))}
  </ul>
);
};

/** Writes the suggested PEQ to Main LR or a bus, with confirmation and an exact undo. */
export const MixerEqApply: React.FC<{ filters: EqFilter[] }> = ({ filters }) => {
  const t = useT();
  const { toast } = useToast();
  const [target, setTarget] = useState<MixerEqTarget>(loadTarget);
  const [backup, setBackup] = useState<EqBackup | null>(() => getEqBackup(loadTarget()));
  const [pending, setPending] = useState<{ current: MixerEqState; plan: MixerEqPlan } | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [busy, setBusy] = useState(false);

  const changeTarget = (next: MixerEqTarget) => {
    setTarget(next);
    setBackup(getEqBackup(next));
    try { localStorage.setItem(TARGET_KEY, next); } catch { /* storage unavailable */ }
  };

  const fail = (title: string, error: unknown) =>
    toast({ title, description: error instanceof Error ? error.message : t('ui.unknownError'), variant: 'destructive' });

  const prepare = async () => {
    setBusy(true);
    try {
      const current = await readMixerEq(target);
      setPending({ current, plan: planMixerEq(filters, current) });
    } catch (error) {
      fail(t('rtaEq.couldNotReadTheMixer'), error);
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      setBackup(await applyMixerEq(target, pending.plan.state));
      setPending(null);
      toast({ title: t('rtaEq.eqAppliedTo', { value: labelOf(target) }), description: t('rtaEq.reMeasureToCheckThe') });
    } catch (error) {
      fail(t('rtaEq.applyingTheEqFailed'), error);
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    setBusy(true);
    try {
      await restoreMixerEq(target);
      setBackup(null);
      setConfirmRestore(false);
      toast({ title: t('rtaEq.previousEqRestoredOn', { value: labelOf(target) }) });
    } catch (error) {
      fail(t('rtaEq.restoringTheEqFailed'), error);
    } finally {
      setBusy(false);
    }
  };

  const peaks = filters.filter(f => f.type === 'peak');

  return (
    <div className="mt-4 space-y-2 border-t border-rule pt-3">
      <Label className="text-xs text-muted">{t('rtaEq.applyToMixer')}</Label>
      <div className="flex flex-wrap gap-2">
        <Select value={target} onValueChange={value => changeTarget(value as MixerEqTarget)} disabled={busy}>
          <SelectTrigger className="w-32 bg-paper-3 border-rule text-ink" aria-label={t('rtaEq.eqTarget')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="bg-paper-2 border-rule text-ink">
            {MIXER_EQ_TARGETS.map(t => (
              <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button onClick={prepare} disabled={busy || peaks.length === 0} className="bg-primary hover:bg-primary/85 text-on-fill">
          <Upload />
          {t('rtaEq.applyEq')}
        </Button>
        {backup && (
          <Button variant="outline" onClick={() => setConfirmRestore(true)} disabled={busy} className="bg-paper-2 border-rule text-ink hover:bg-raise hover:text-ink">
            <RotateCcw />
            {t('rtaEq.restorePrevious')}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">
        {t('rtaEq.addsTheCorrectionsToThe')}
        {target === 'lr' && t('rtaEq.mainLrAlsoFeedsRecordings')}
      </p>

      <ConfirmDialog
        open={pending !== null}
        title={t('rtaEq.replaceTheEqOn', { value: labelOf(target) })}
        confirmLabel={t('rtaEq.applyEq')}
        busy={busy}
        onCancel={() => setPending(null)}
        onConfirm={apply}
        description={pending && (
          <>
            <p>{t('rtaEq.theCorrectionsAreAddedTo')}{pending.current.on ? '' : t('rtaEq.theEqIsSwitchedOff')} {backup
              ? t('rtaEq.theOriginalEqFromBefore')
              : t('rtaEq.theCurrentEqIsSaved')}</p>
            <p className="font-medium text-ink">{t('rtaEq.nowOnTheMixer')}</p>
            <BandList state={pending.current} />
            <p className="font-medium text-ink">{t('rtaEq.new')}</p>
            <BandList state={pending.plan.state} />
            {pending.plan.skipped.length > 0 && (
              <p className="text-warn">
                {t('rtaEq.notApplied')}{' '}{pending.plan.skipped.map(f => `${formatFrequency(f.frequency)} ${f.gainDb > 0 ? '+' : ''}${f.gainDb.toFixed(1)} dB`).join(', ')}.{' '}
                {pending.plan.lowCutHz !== null && pending.plan.skipped.some(f => f.frequency <= pending.plan.lowCutHz!)
                  ? t('rtaEq.theseAreBelowTheLow', { hz: Math.round(pending.plan.lowCutHz) })
                  : t('rtaEq.thereIsNoFreeEq')}
              </p>
            )}
          </>
        )}
      />

      <ConfirmDialog
        open={confirmRestore}
        title={t('rtaEq.restoreThePreviousEqOn', { value: labelOf(target) })}
        confirmLabel={t('ui.restore')}
        busy={busy}
        onCancel={() => setConfirmRestore(false)}
        onConfirm={restore}
        description={backup && (
          <>
            <p>{t('rtaEq.putsBackTheEqSaved', { value: new Date(backup.savedAt).toLocaleString() })}</p>
            <BandList state={backup.state} />
          </>
        )}
      />
    </div>
  );
};
