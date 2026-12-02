import React from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { moveItem } from '@/lib/playout/model';
import { MAX_RULE_MINUTES, PlannerSettings, RULE_MODES, RuleMode } from '@/lib/playout/planner';
import { plannerService } from '@/services/playout/plannerService';
import { useT } from '@/i18n/useT';
import type { MessageKey } from '@/i18n/i18n';

const FIELD = 'h-8 rounded border border-rule bg-raise px-2 text-sm text-ink';
const SMALL = 'flex h-8 w-8 items-center justify-center rounded text-muted hover:bg-raise-2 hover:text-ink disabled:pointer-events-none disabled:opacity-30';
const TIMES: Array<['titleMinutes' | 'artistMinutes' | 'yesterdayMinutes', MessageKey, number]> = [
  ['titleMinutes', 'planner.titleMinutes', MAX_RULE_MINUTES],
  ['artistMinutes', 'planner.artistMinutes', MAX_RULE_MINUTES],
  ['yesterdayMinutes', 'planner.yesterdayMinutes', 720],
];

/** How strict each rule is, and in which order the soft ones give way. */
export const RulesTab: React.FC<{ settings: PlannerSettings }> = ({ settings }) => {
  const t = useT();
  const update = (change: Partial<PlannerSettings>) => plannerService.setSettings({ ...settings, ...change });
  return (
    <div className="max-w-3xl space-y-6 py-2 text-sm">
      <div>
        <p className="mb-2 text-ink-2">{t('planner.rulesHelp')}</p>
        <ol className="divide-y divide-rule rounded border border-rule">
          {settings.rules.map((rule, i) => (
            <li key={rule.id} className="flex items-center gap-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="font-medium">{t(`planner.rule.${rule.id}`)}</div>
                <div className="text-xs text-muted">{t(`planner.ruleHelp.${rule.id}`)}</div>
              </div>
              <select
                className={FIELD}
                value={rule.mode}
                aria-label={t(`planner.rule.${rule.id}`)}
                onChange={event => update({ rules: settings.rules.map(r => (r.id === rule.id ? { ...r, mode: event.target.value as RuleMode } : r)) })}
              >
                {RULE_MODES.map(mode => <option key={mode} value={mode}>{t(`planner.ruleMode.${mode}`)}</option>)}
              </select>
              <button type="button" className={SMALL} disabled={i === 0} onClick={() => update({ rules: moveItem(settings.rules, i, i - 1) })} title={t('planner.moreImportant')} aria-label={t('planner.moreImportant')}><ArrowUp size={14} /></button>
              <button type="button" className={SMALL} disabled={i === settings.rules.length - 1} onClick={() => update({ rules: moveItem(settings.rules, i, i + 1) })} title={t('planner.lessImportant')} aria-label={t('planner.lessImportant')}><ArrowDown size={14} /></button>
            </li>
          ))}
        </ol>
      </div>
      <div className="space-y-2">
        {TIMES.map(([key, label, max]) => (
          <label key={key} className="grid grid-cols-[20rem_auto_1fr] items-center gap-2">
            <span className="text-ink-2">{t(label)}</span>
            <input type="number" min={0} max={max} className={`${FIELD} w-24`} value={settings[key]} onChange={event => update({ [key]: Math.min(max, Math.max(0, Math.round(Number(event.target.value)) || 0)) })} />
            <span className="text-muted">{t('planner.minutesUnit')}</span>
          </label>
        ))}
      </div>
      <p className="text-muted">{t('planner.rulesTip')}</p>
    </div>
  );
};
