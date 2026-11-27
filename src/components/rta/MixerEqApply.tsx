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

const TARGET_KEY = 'rta-eq-target';

const loadTarget = (): MixerEqTarget => {
  try {
    const saved = localStorage.getItem(TARGET_KEY);
    if (MIXER_EQ_TARGETS.some(t => t.id === saved)) return saved as MixerEqTarget;
  } catch { /* storage unavailable */ }
  return 'lr';
};

const labelOf = (target: MixerEqTarget) => MIXER_EQ_TARGETS.find(t => t.id === target)?.label ?? target;

const BandList: React.FC<{ state: MixerEqState }> = ({ state }) => (
  <ul className="font-mono text-xs tabular-nums">
    {state.on ? null : <li className="text-muted">EQ switched off</li>}
    {state.bands.map((band, i) => (
      <li key={i}>{i + 1}: {describeBand(band)}</li>
    ))}
  </ul>
);

/** Writes the suggested PEQ to Main LR or a bus, with confirmation and an exact undo. */
export const MixerEqApply: React.FC<{ filters: EqFilter[] }> = ({ filters }) => {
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
    toast({ title, description: error instanceof Error ? error.message : 'Unknown error', variant: 'destructive' });

  const prepare = async () => {
    setBusy(true);
    try {
      const current = await readMixerEq(target);
      setPending({ current, plan: planMixerEq(filters, current) });
    } catch (error) {
      fail('Could not read the mixer EQ', error);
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
      toast({ title: `EQ applied to ${labelOf(target)}`, description: 'Re-measure to check the result. The previous EQ can be restored.' });
    } catch (error) {
      fail('Applying the EQ failed', error);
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
      toast({ title: `Previous EQ restored on ${labelOf(target)}` });
    } catch (error) {
      fail('Restoring the EQ failed', error);
    } finally {
      setBusy(false);
    }
  };

  const peaks = filters.filter(f => f.type === 'peak');

  return (
    <div className="mt-4 space-y-2 border-t border-rule pt-3">
      <Label className="text-xs text-muted">Apply to mixer</Label>
      <div className="flex flex-wrap gap-2">
        <Select value={target} onValueChange={value => changeTarget(value as MixerEqTarget)} disabled={busy}>
          <SelectTrigger className="w-32 bg-paper-3 border-rule text-ink" aria-label="EQ target">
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
          Apply EQ
        </Button>
        {backup && (
          <Button variant="outline" onClick={() => setConfirmRestore(true)} disabled={busy} className="bg-paper-2 border-rule text-ink hover:bg-raise hover:text-ink">
            <RotateCcw />
            Restore previous
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">
        Adds the corrections to the EQ that is on the selected output now (the measurement was made with it), so measuring and applying again refines it. Low and high cuts are never changed. The EQ that was there first is saved and can be restored.
        {target === 'lr' && ' Main LR also feeds recordings/streams taken from the Main mix.'}
      </p>

      <ConfirmDialog
        open={pending !== null}
        title={`Replace the EQ on ${labelOf(target)}?`}
        confirmLabel="Apply EQ"
        busy={busy}
        onCancel={() => setPending(null)}
        onConfirm={apply}
        description={pending && (
          <>
            <p>The corrections are added to the current EQ; low and high cuts stay as they are.{pending.current.on ? '' : ' The EQ is switched off now, so it was not part of the measurement: its bands are replaced and the EQ is switched on.'} {backup
              ? 'The original EQ from before the first change stays saved.'
              : 'The current EQ is saved first so you can restore it.'}</p>
            <p className="font-medium text-ink">Now on the mixer</p>
            <BandList state={pending.current} />
            <p className="font-medium text-ink">New</p>
            <BandList state={pending.plan.state} />
            {pending.plan.skipped.length > 0 && (
              <p className="text-warn">
                Not applied: {pending.plan.skipped.map(f => `${formatFrequency(f.frequency)} ${f.gainDb > 0 ? '+' : ''}${f.gainDb.toFixed(1)} dB`).join(', ')}.{' '}
                {pending.plan.lowCutHz !== null && pending.plan.skipped.some(f => f.frequency <= pending.plan.lowCutHz!)
                  ? `These are below the low cut at ${Math.round(pending.plan.lowCutHz)} Hz, so this output does not play them: correct them on the output that feeds the subs (or with the sub level).`
                  : 'There is no free EQ band left for these, or they are above the high cut.'}
              </p>
            )}
          </>
        )}
      />

      <ConfirmDialog
        open={confirmRestore}
        title={`Restore the previous EQ on ${labelOf(target)}?`}
        confirmLabel="Restore"
        busy={busy}
        onCancel={() => setConfirmRestore(false)}
        onConfirm={restore}
        description={backup && (
          <>
            <p>Puts back the EQ saved on {new Date(backup.savedAt).toLocaleString()}:</p>
            <BandList state={backup.state} />
          </>
        )}
      />
    </div>
  );
};
