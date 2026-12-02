import React from 'react';
import { ArrowRight, ClipboardCopy, SlidersHorizontal } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/hooks/use-toast';
import { AnalysisResult, Finding, FlatnessRating } from '@/lib/rta/analysis';
import { BANDS, formatFrequency } from '@/lib/rta/bands';
import { cn } from '@/lib/utils';
import { SEVERITY_STYLES } from './severity';
import { MixerEqApply } from './MixerEqApply';
import { useT } from '@/i18n/useT';
import { t as tr } from '@/i18n/i18n';

const RATING_LABEL: Record<FlatnessRating, string> = {
  get excellent() { return tr('rta.excellent'); },
  get good() { return tr('rta.good'); },
  get fair() { return tr('rta.fair'); },
  get poor() { return tr('rta.poor'); },
};

const signed = (db: number, digits = 1) => `${db > 0 ? '+' : ''}${db.toFixed(digits)}`;

const Metric: React.FC<{ label: string; value: string; hint?: string }> = ({ label, value, hint }) => (
  <div className="rounded-lg border border-rule bg-paper-3 px-3 py-2">
    <div className="text-[11px] font-medium uppercase tracking-wider text-muted">{label}</div>
    <div className="mt-0.5 font-mono text-lg font-semibold text-ink tabular-nums">{value}</div>
    {hint && <div className="text-xs text-muted">{hint}</div>}
  </div>
);

const FindingCard: React.FC<{ finding: Finding }> = ({ finding }) => {
  const style = SEVERITY_STYLES[finding.severity];
  const Icon = style.icon;
  return (
    <div className={cn('rounded-lg border p-3', style.border, style.bg)}>
      <div className="flex items-start gap-3">
        <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', style.text)} />
        <div className="min-w-0 space-y-1.5">
          <div className="font-medium text-ink">{finding.title}</div>
          <p className="text-sm text-ink-2">{finding.detail}</p>
          {finding.actions.length > 0 && (
            <ul className="space-y-1 pt-0.5">
              {finding.actions.map(action => (
                <li key={action} className="flex items-start gap-2 text-sm text-ink">
                  <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
                  <span>{action}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};

function eqAsText(analysis: AnalysisResult): string {
  const lines = [tr('rta.parametricEqBusMainFeeding')];
  if (analysis.highPassHz) lines.push(tr('rta.lowCutHz', { highPassHz: analysis.highPassHz }));
  analysis.peq.forEach((f, i) =>
    lines.push(`  Band ${i + 1}: PEQ ${formatFrequency(f.frequency)}  ${signed(f.gainDb)} dB  Q ${f.q.toFixed(1)}`),
  );
  if (analysis.peq.length === 0) lines.push(tr('rta.noCorrectionsNeeded'));
  lines.push('', tr('rta.31BandGeq'));
  analysis.geq.forEach((gain, i) => {
    if (gain !== 0) lines.push(`  ${formatFrequency(BANDS[i].nominal)}: ${signed(gain)} dB`);
  });
  return lines.join('\n');
}

export const RTAFeedback: React.FC<{ analysis: AnalysisResult }> = ({ analysis }) => {
  const t = useT();
  const { toast } = useToast();
  const summaryStyle = SEVERITY_STYLES[analysis.summary.severity];
  const SummaryIcon = summaryStyle.icon;
  const hasAnalysis = analysis.bandsAnalysed > 0;

  const copyEq = async () => {
    try {
      await navigator.clipboard.writeText(eqAsText(analysis));
      toast({ title: t('rta.eqSettingsCopied'), description: t('rta.pasteThemIntoYourNotes') });
    } catch {
      toast({ title: t('ui.copyFailed'), description: t('rta.clipboardAccessIsNotAvailable'), variant: 'destructive' });
    }
  };

  return (
    <div className="grid gap-4 xl:grid-cols-5">
      <div className="space-y-4 xl:col-span-3">
        <Card className={cn('border p-4', summaryStyle.border, 'bg-paper-2')}>
          <div className="flex items-start gap-3">
            <div className={cn('rounded-lg p-2', summaryStyle.bg)}>
              <SummaryIcon className={cn('h-5 w-5', summaryStyle.text)} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-semibold text-ink">{analysis.summary.title}</h3>
                {hasAnalysis && (
                  <span className={cn('rounded-full border px-2 py-0.5 text-xs font-medium', summaryStyle.border, summaryStyle.text)}>
                    {RATING_LABEL[analysis.rating]}
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-ink-2">{analysis.summary.detail}</p>
              {analysis.summary.actions.map(action => (
                <p key={action} className="mt-1 flex items-center gap-2 text-sm text-ink">
                  <ArrowRight className="h-3.5 w-3.5 text-muted" />
                  {action}
                </p>
              ))}
            </div>
          </div>
          {hasAnalysis && (
            <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
              <Metric label={t('rta.rmsDeviation')} value={`${analysis.rmsDeviationDb.toFixed(1)} dB`} />
              <Metric label={t('rta.within3Db')} value={`${analysis.bandsWithinTolerance}/${analysis.bandsAnalysed}`} hint="bands" />
              <Metric
                label={t('rta.usableRange')}
                value={`${formatFrequency(analysis.lowCutoffHz).replace(' ', '')}–${formatFrequency(analysis.highCutoffHz).replace(' ', '')}`}
                hint={t('rta.6DbPoints')}
              />
              <Metric label={t('rta.tilt')} value={`${signed(analysis.tiltDbPerOctave)} dB`} hint={t('rta.perOctave')} />
            </div>
          )}
        </Card>

        {analysis.findings.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted">{t('rta.whatToDo')}</h3>
            {analysis.findings.map(finding => (
              <FindingCard key={finding.id} finding={finding} />
            ))}
          </div>
        )}
      </div>

      {hasAnalysis && (
        <Card className="h-fit bg-paper-2 border-rule p-4 xl:col-span-2">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-muted" />
              <h3 className="font-semibold text-ink">{t('rta.suggestedEq')}</h3>
            </div>
            <Button variant="outline" size="sm" onClick={copyEq} className="bg-paper-2 border-rule text-ink hover:bg-raise hover:text-ink">
              <ClipboardCopy />
              {t('ui.copy')}
            </Button>
          </div>
          <p className="mb-3 text-xs text-muted">
            {t('rta.applyOnTheBusOr')}
          </p>

          <Tabs defaultValue="peq">
            <TabsList className="grid w-full grid-cols-2 bg-paper-3">
              <TabsTrigger value="peq" className="data-[state=active]:bg-raise data-[state=active]:text-ink">{t('rta.parametric6Band')}</TabsTrigger>
              <TabsTrigger value="geq" className="data-[state=active]:bg-raise data-[state=active]:text-ink">{t('rta.31BandGeq2')}</TabsTrigger>
            </TabsList>

            <TabsContent value="peq" className="mt-3">
              {analysis.peq.length === 0 && !analysis.highPassHz ? (
                <p className="py-6 text-center text-sm text-muted">{t('rta.noEqCorrectionsNeeded')}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wider text-muted">
                      <th className="pb-2 font-medium">Band</th>
                      <th className="pb-2 font-medium">{t('rta.freq')}</th>
                      <th className="pb-2 text-right font-medium">Gain</th>
                      <th className="pb-2 text-right font-medium">Q</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono tabular-nums">
                    {analysis.highPassHz && (
                      <tr className="border-t border-rule">
                        <td className="py-1.5 font-sans text-ink-2">{t('rta.lowCut')}</td>
                        <td className="py-1.5 text-ink">{analysis.highPassHz} Hz</td>
                        <td className="py-1.5 text-right text-muted">—</td>
                        <td className="py-1.5 text-right text-muted">—</td>
                      </tr>
                    )}
                    {analysis.peq.map((filter, i) => (
                      <tr key={`${filter.frequency}-${i}`} className="border-t border-rule">
                        <td className="py-1.5 font-sans text-ink-2">PEQ {i + 1}</td>
                        <td className="py-1.5 text-ink">{formatFrequency(filter.frequency)}</td>
                        <td className={cn('py-1.5 text-right', filter.gainDb < 0 ? 'text-info' : 'text-warn')}>
                          {signed(filter.gainDb)} dB
                        </td>
                        <td className="py-1.5 text-right text-ink">{filter.q.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {analysis.peq.length > 0 && <MixerEqApply filters={analysis.peq} />}
            </TabsContent>

            <TabsContent value="geq" className="mt-3">
              <div className="flex h-36 items-stretch gap-px" aria-label={t('rta.31BandGeqSuggestion')}>
                {analysis.geq.map((gain, i) => {
                  const height = `${(Math.abs(gain) / 12) * 50}%`;
                  return (
                    <div
                      key={BANDS[i].nominal}
                      className="relative flex-1 rounded-sm bg-paper-3"
                      title={`${formatFrequency(BANDS[i].nominal)}: ${signed(gain)} dB`}
                    >
                      <div className="absolute inset-x-0 top-1/2 h-px bg-raise-2" />
                      {gain !== 0 && (
                        <div
                          className={cn('absolute inset-x-0', gain < 0 ? 'top-1/2 bg-primary/80' : 'bottom-1/2 bg-warn/80')}
                          style={{ height }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="mt-1 flex justify-between font-mono text-[10px] text-muted">
                <span>20</span>
                <span>200</span>
                <span>2k</span>
                <span>20k</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {analysis.geq.map((gain, i) =>
                  gain === 0 ? null : (
                    <span key={BANDS[i].nominal} className="rounded border border-rule bg-paper-3 px-1.5 py-0.5 font-mono text-xs text-ink">
                      {formatFrequency(BANDS[i].nominal).replace(' ', '')} {signed(gain)}
                    </span>
                  ),
                )}
              </div>
            </TabsContent>
          </Tabs>
        </Card>
      )}
    </div>
  );
};
