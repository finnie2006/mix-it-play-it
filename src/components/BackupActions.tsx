import React, { useRef } from 'react';
import { Download, FolderOpen, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { createBackup, restoreBackup } from '@/services/backupService';
import { isOnAir } from '@/services/onAirReporter';
import { playoutService } from '@/services/playout/playoutService';
import { useT } from '@/i18n/useT';

interface BackupActionsProps {
  /** Shows a message, like a toast. */
  notify: (message: { title: string; description?: string; variant?: 'destructive' }) => void;
  /** Called after a backup was put back, just before the window reloads. */
  onRestored?: () => void;
  className?: string;
}

/** Make a backup of everything, put one back, or open the folder of the daily ones. */
export const BackupActions: React.FC<BackupActionsProps> = ({ notify, onRestored, className = 'flex items-center gap-2' }) => {
  const t = useT();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const backup = async () => {
    const blob = new Blob([JSON.stringify(await createBackup(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `xair-complete-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  };

  const restore = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const json = await file.text();
      // Restoring reloads the window, which would stop the playout
      if (isOnAir(playoutService.getSnapshot())) throw new Error(t('backup.onAir'));
      await restoreBackup(json);
      notify({ title: t('backup.restored'), description: t('backup.reloading') });
      setTimeout(() => {
        onRestored?.();
        window.location.reload();
      }, 1000);
    } catch (error) {
      notify({ title: t('backup.failed'), description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
    }
    // The same file can be chosen again
    input.value = '';
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" className={className} onClick={() => void backup()} title={t('config.downloadCompleteBackupAllSettings')}>
        <Download size={16} />
        {t('config.backupAllSettings')}
      </Button>
      <Button variant="outline" className={className} onClick={() => fileInputRef.current?.click()} title={t('config.importSettingsBackupSupportsBoth')}>
        <Upload size={16} />
        {t('config.importBackup')}
      </Button>
      {window.electronAPI?.backup && (
        <Button variant="outline" className={className} onClick={() => void window.electronAPI?.backup?.openFolder()} title={t('backup.openFolderTitle')}>
          <FolderOpen size={16} />
          {t('backup.openFolder')}
        </Button>
      )}
      <input type="file" accept="application/json" ref={fileInputRef} onChange={event => void restore(event)} className="hidden" />
    </div>
  );
};
