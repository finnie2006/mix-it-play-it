import React, { useState } from 'react';
import { useUpdateState } from '@/hooks/useUpdateState';
import { Download, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { usePlayout } from '@/hooks/usePlayout';
import { useT } from '@/i18n/useT';

interface UpdateNoticeProps {
  className?: string;
}

/**
 * Header button that appears once an update is on offer: download it, then restart to
 * install. Installing restarts the app, so it asks first while the playout is on air.
 */
export const UpdateNotice: React.FC<UpdateNoticeProps> = ({ className = '' }) => {
  const t = useT();
  const state = useUpdateState();
  const playout = usePlayout();
  const [open, setOpen] = useState(false);
  const api = window.electronAPI?.updater;
  if (!api || !state || !['available', 'downloading', 'downloaded'].includes(state.status) && !(state.status === 'error' && state.version)) {
    return null;
  }

  const onAir = playout.anyPlaying;
  const label =
    state.status === 'downloading' ? t('update.downloadingShort', { progress: state.progress ?? 0 })
    : state.status === 'downloaded' ? t('update.restartFor', { version: state.version ?? '' })
    : t('update.button', { version: state.version ?? '' });

  return (
    <>
      <Button
        variant="outline"
        className={`${className} ${state.status === 'downloaded' ? 'border-ok text-ok' : 'border-info text-info'}`}
        onClick={() => setOpen(true)}
      >
        {state.status === 'downloaded' ? <RefreshCw size={16} /> : <Download size={16} />}
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg border-rule bg-paper-2 text-ink">
          <DialogHeader>
            <DialogTitle>{t('update.title', { version: state.version ?? '' })}</DialogTitle>
            <DialogDescription className="text-ink-2">
              {t('update.description', { current: state.current })}
            </DialogDescription>
          </DialogHeader>
          {state.notes && (
            <pre className="max-h-60 overflow-y-auto whitespace-pre-wrap rounded-md border border-rule bg-raise p-3 font-sans text-sm text-ink-2">
              {state.notes}
            </pre>
          )}
          {state.rollout && <p className="text-sm text-muted">{t('update.rollingOutNote', { version: state.version ?? '', rollout: state.rollout })}</p>}
          {state.status === 'error' && <p className="text-sm text-bad">{state.message}</p>}
          {state.status === 'downloaded' && onAir && (
            <p className="rounded-md border border-bad bg-bad-soft px-3 py-2 text-sm text-ink">
              {t('update.onAirWarning')}
            </p>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" className="border-rule bg-raise text-ink hover:bg-raise-2 hover:text-ink" onClick={() => setOpen(false)}>
              {t('update.later')}
            </Button>
            {state.status === 'downloaded' ? (
              <Button className={onAir ? 'bg-bad text-on-fill hover:opacity-90' : ''} onClick={() => void api.install()}>
                {onAir ? t('update.restartAnyway') : t('update.restartInstall')}
              </Button>
            ) : (
              <Button disabled={state.status === 'downloading'} onClick={() => void api.download()}>
                {state.status === 'downloading' ? t('update.downloading', { progress: state.progress ?? 0 }) : t('update.download')}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

/** "Check for updates" with the result, for the help/about screen. */
export const UpdateCheck: React.FC = () => {
  const t = useT();
  const state = useUpdateState();
  const api = window.electronAPI?.updater;
  if (!api) return <p><strong>{t('update.version')}</strong> {__APP_VERSION__} {t('update.browser')}</p>;
  const text = !state ? '' : {
    idle: '',
    unsupported: state.message ?? '',
    checking: t('update.checking'),
    none: state.rollout ? t('update.rollingOut', { version: state.rollout }) : t('update.none'),
    available: state.rollout
      ? t('update.availableRolling', { version: state.version ?? '', rollout: state.rollout })
      : t('update.available', { version: state.version ?? '' }),
    downloading: t('update.downloadingVersion', { version: state.version ?? '', progress: state.progress ?? 0 }),
    downloaded: t('update.ready', { version: state.version ?? '' }),
    error: t('update.error', { message: state.message ?? '' }),
  }[state.status];
  return (
    <div className="space-y-1">
      <p><strong>{t('update.version')}</strong> {state?.current ?? __APP_VERSION__}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 border-rule bg-raise text-ink hover:bg-raise-2 hover:text-ink"
          disabled={state?.status === 'checking' || state?.status === 'downloading' || state?.status === 'unsupported'}
          onClick={() => void api.check()}
        >
          <RefreshCw size={14} /> {t('update.check')}
        </Button>
        {text && <span className="text-sm text-muted">{text}</span>}
      </div>
    </div>
  );
};
