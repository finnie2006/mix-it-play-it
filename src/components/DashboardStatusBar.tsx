import React from 'react';
import { AlertTriangle, Film, Info, ShieldCheck, ShieldOff } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useT } from '@/i18n/useT';

interface DashboardStatusBarProps {
  mixerConnected: boolean;
  sceneName: string | null;
  silence: { enabled: boolean; active: boolean };
  /** Engineer details, shown on hover instead of taking up the bar. */
  technical: Array<[string, string]>;
  size?: 'normal' | 'large';
}

/** What a presenter needs at a glance: mixer link, current scene, silence detection. */
export const DashboardStatusBar: React.FC<DashboardStatusBarProps> = ({ mixerConnected, sceneName, silence, technical, size = 'normal' }) => {
  const t = useT();
  const large = size === 'large';

  return (
    <div className={`flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-rule bg-paper-2 ${large ? 'px-6 py-3 text-base' : 'px-4 py-3 text-sm'}`}>
      <div className="flex items-center gap-2">
        <span className={`h-2.5 w-2.5 rounded-full ${mixerConnected ? 'bg-ok' : 'bg-bad animate-pulse'}`} />
        <span className={mixerConnected ? 'text-ink-2' : 'text-bad font-medium'}>
          {mixerConnected ? t('status.mixerConnected') : t('status.mixerOffline')}
        </span>
      </div>

      <div className="flex items-center gap-2 min-w-0">
        <Film size={large ? 18 : 14} className="text-muted shrink-0" />
        <span className="text-muted">{t('status.scene')}</span>
        <span className="text-ink font-medium truncate">{sceneName || '—'}</span>
      </div>

      <div className="flex items-center gap-2">
        {!silence.enabled ? (
          <>
            <ShieldOff size={large ? 18 : 14} className="text-muted" />
            <span className="text-muted">{t('status.silenceOff')}</span>
          </>
        ) : silence.active ? (
          <>
            <AlertTriangle size={large ? 18 : 14} className="text-bad" />
            <span className="text-bad font-semibold">{t('status.silenceDetected')}</span>
          </>
        ) : (
          <>
            <ShieldCheck size={large ? 18 : 14} className="text-ok" />
            <span className="text-ink-2">{t('status.silenceArmed')}</span>
          </>
        )}
      </div>

      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" className="ml-auto flex items-center gap-1.5 text-muted hover:text-ink transition-colors" aria-label={t('status.technicalDetails')}>
            <Info size={large ? 18 : 14} />
            <span className="text-xs">{t('status.details')}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" align="end" className="bg-raise border-rule text-ink">
          <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1 text-xs">
            {technical.map(([name, value]) => (
              <React.Fragment key={name}>
                <dt className="text-muted">{name}</dt>
                <dd className="font-mono">{value}</dd>
              </React.Fragment>
            ))}
          </dl>
        </TooltipContent>
      </Tooltip>
    </div>
  );
};
