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

const RATING_LABEL: Record<FlatnessRating, string> = {
  excellent: 'Excellent',
  good: 'Good',
  fair: 'Fair',
  poor: 'Poor',
};

const signed = (db: number, digits = 1) => `${db > 0 ? '+' : ''}${db.toFixed(digits)}`;

const Metric: React.FC<{ label: string; value: string; hint?: string }> = ({ label, value, hint }) => (
  <div className="rounded-lg border border-slate-700 bg-slate-900/40 px-3 py-2">
    <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">{label}</div>
    <div className="mt-0.5 font-mono text-lg font-semibold text-white tabular-nums">{value}</div>
    {hint && <div className="text-xs text-slate-500">{hint}</div>}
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
          <div className="font-medium text-white">{finding.title}</div>
          <p className="text-sm text-slate-300">{finding.detail}</p>
          {finding.actions.length > 0 && (
            <ul className="space-y-1 pt-0.5">
              {finding.actions.map(action => (
                <li key={action} className="flex items-start gap-2 text-sm text-slate-200">
                  <ArrowRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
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
  const lines = ['Parametric EQ (bus/main feeding the speakers):'];
  if (analysis.highPassHz) lines.push(`  Low cut: ${analysis.highPassHz} Hz`);
  analysis.peq.forEach((f, i) =>
    lines.push(`  Band ${i + 1}: PEQ ${formatFrequency(f.frequency)}  ${signed(f.gainDb)} dB  Q ${f.q.toFixed(1)}`),
  );
  if (analysis.peq.length === 0) lines.push('  No corrections needed');
  lines.push('', '31-band GEQ:');
  analysis.geq.forEach((gain, i) => {
    if (gain !== 0) lines.push(`  ${formatFrequency(BANDS[i].nominal)}: ${signed(gain)} dB`);
  });
  return lines.join('\n');
}

export const RTAFeedback: React.FC<{ analysis: AnalysisResult }> = ({ analysis }) => {
  const { toast } = useToast();
  const summaryStyle = SEVERITY_STYLES[analysis.summary.severity];
  const SummaryIcon = summaryStyle.icon;
  const hasAnalysis = analysis.bandsAnalysed > 0;

  const copyEq = async () => {
    try {
      await navigator.clipboard.writeText(eqAsText(analysis));
      toast({ title: 'EQ settings copied', description: 'Paste them into your notes or show log.' });
    } catch {
      toast({ title: 'Copy failed', description: 'Clipboard access is not available.', variant: 'destructive' });
    }
  };

  return (
    <div className="grid gap-4 xl:grid-cols-5">
      <div className="space-y-4 xl:col-span-3">
        <Card className={cn('border p-4', summaryStyle.border, 'bg-slate-800/50')}>
          <div className="flex items-start gap-3">
            <div className={cn('rounded-lg p-2', summaryStyle.bg)}>
              <SummaryIcon className={cn('h-5 w-5', summaryStyle.text)} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-semibold text-white">{analysis.summary.title}</h3>
                {hasAnalysis && (
                  <span className={cn('rounded-full border px-2 py-0.5 text-xs font-medium', summaryStyle.border, summaryStyle.text)}>
                    {RATING_LABEL[analysis.rating]}
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-slate-300">{analysis.summary.detail}</p>
              {analysis.summary.actions.map(action => (
                <p key={action} className="mt-1 flex items-center gap-2 text-sm text-slate-200">
                  <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                  {action}
                </p>
              ))}
            </div>
          </div>
          {hasAnalysis && (
            <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
              <Metric label="RMS deviation" value={`${analysis.rmsDeviationDb.toFixed(1)} dB`} />
              <Metric label="Within ±3 dB" value={`${analysis.bandsWithinTolerance}/${analysis.bandsAnalysed}`} hint="bands" />
              <Metric
                label="Usable range"
                value={`${formatFrequency(analysis.lowCutoffHz).replace(' ', '')}–${formatFrequency(analysis.highCutoffHz).replace(' ', '')}`}
                hint="−6 dB points"
              />
              <Metric label="Tilt" value={`${signed(analysis.tiltDbPerOctave)} dB`} hint="per octave" />
            </div>
          )}
        </Card>

        {analysis.findings.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400">What to do</h3>
            {analysis.findings.map(finding => (
              <FindingCard key={finding.id} finding={finding} />
            ))}
          </div>
        )}
      </div>

      {hasAnalysis && (
        <Card className="h-fit bg-slate-800/50 border-slate-700 p-4 xl:col-span-2">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-slate-400" />
              <h3 className="font-semibold text-white">Suggested EQ</h3>
            </div>
            <Button variant="outline" size="sm" onClick={copyEq} className="bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700 hover:text-white">
              <ClipboardCopy />
              Copy
            </Button>
          </div>
          <p className="mb-3 text-xs text-slate-400">
            Apply on the bus or Main LR that feeds these speakers — not on the mic channels. Re-measure after every change.
          </p>

          <Tabs defaultValue="peq">
            <TabsList className="grid w-full grid-cols-2 bg-slate-900/60">
              <TabsTrigger value="peq" className="data-[state=active]:bg-(--scheme-bg-tertiary) data-[state=active]:text-(--scheme-text)">Parametric (6-band)</TabsTrigger>
              <TabsTrigger value="geq" className="data-[state=active]:bg-(--scheme-bg-tertiary) data-[state=active]:text-(--scheme-text)">31-band GEQ</TabsTrigger>
            </TabsList>

            <TabsContent value="peq" className="mt-3">
              {analysis.peq.length === 0 && !analysis.highPassHz ? (
                <p className="py-6 text-center text-sm text-slate-400">No EQ corrections needed.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wider text-slate-400">
                      <th className="pb-2 font-medium">Band</th>
                      <th className="pb-2 font-medium">Freq</th>
                      <th className="pb-2 text-right font-medium">Gain</th>
                      <th className="pb-2 text-right font-medium">Q</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono tabular-nums">
                    {analysis.highPassHz && (
                      <tr className="border-t border-slate-700/60">
                        <td className="py-1.5 font-sans text-slate-300">Low cut</td>
                        <td className="py-1.5 text-white">{analysis.highPassHz} Hz</td>
                        <td className="py-1.5 text-right text-slate-400">—</td>
                        <td className="py-1.5 text-right text-slate-400">—</td>
                      </tr>
                    )}
                    {analysis.peq.map((filter, i) => (
                      <tr key={`${filter.frequency}-${i}`} className="border-t border-slate-700/60">
                        <td className="py-1.5 font-sans text-slate-300">PEQ {i + 1}</td>
                        <td className="py-1.5 text-white">{formatFrequency(filter.frequency)}</td>
                        <td className={cn('py-1.5 text-right', filter.gainDb < 0 ? 'text-sky-300' : 'text-amber-300')}>
                          {signed(filter.gainDb)} dB
                        </td>
                        <td className="py-1.5 text-right text-white">{filter.q.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </TabsContent>

            <TabsContent value="geq" className="mt-3">
              <div className="flex h-36 items-stretch gap-px" aria-label="31-band GEQ suggestion">
                {analysis.geq.map((gain, i) => {
                  const height = `${(Math.abs(gain) / 12) * 50}%`;
                  return (
                    <div
                      key={BANDS[i].nominal}
                      className="relative flex-1 rounded-sm bg-slate-900/50"
                      title={`${formatFrequency(BANDS[i].nominal)}: ${signed(gain)} dB`}
                    >
                      <div className="absolute inset-x-0 top-1/2 h-px bg-slate-600" />
                      {gain !== 0 && (
                        <div
                          className={cn('absolute inset-x-0', gain < 0 ? 'top-1/2 bg-sky-400/80' : 'bottom-1/2 bg-amber-400/80')}
                          style={{ height }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-500">
                <span>20</span>
                <span>200</span>
                <span>2k</span>
                <span>20k</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {analysis.geq.map((gain, i) =>
                  gain === 0 ? null : (
                    <span key={BANDS[i].nominal} className="rounded border border-slate-700 bg-slate-900/50 px-1.5 py-0.5 font-mono text-xs text-slate-200">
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
