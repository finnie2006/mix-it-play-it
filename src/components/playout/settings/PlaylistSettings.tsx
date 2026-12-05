import React from 'react';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { NativeSelect } from '@/components/ui/native-select';
import type { PlayoutSettings } from '@/lib/playout/model';
import { playoutService } from '@/services/playout/playoutService';
import { useT } from '@/i18n/useT';

const KEEP_CHOICES = [0, 5, 10, 20, 50];

/** How the playlist keeps played items and follows the item on air. */
export const PlaylistSettings: React.FC<{ settings: PlayoutSettings }> = ({ settings }) => {
  const t = useT();
  const { keepPlayed } = settings;
  const choices = [...new Set([...KEEP_CHOICES, ...(keepPlayed === null ? [] : [keepPlayed])])].sort((a, b) => a - b);
  return (
    <>
      <div className="flex items-center justify-between gap-3 rounded-md border border-rule p-3">
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{t('playlistSettings.keepPlayed')}</div>
          <p className="text-sm text-muted">{t('playlistSettings.keepPlayedHelp')}</p>
        </div>
        <NativeSelect
          value={keepPlayed === null ? 'all' : String(keepPlayed)}
          onChange={({ target: { value } }) => playoutService.setKeepPlayed(value === 'all' ? null : Number(value))}
          className="w-36"
          aria-label={t('playlistSettings.keepPlayed')}
        >
          <option value="all">{t('playlistSettings.keepAll')}</option>
          {choices.map(count => (
            <option key={count} value={String(count)}>
              {count === 0 ? t('playlistSettings.keepNone') : t('playlistSettings.keepLast', { count })}
            </option>
          ))}
        </NativeSelect>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-md border border-rule p-3">
        <div className="min-w-0 flex-1">
          <Label htmlFor="follow-on-air" className="font-semibold">{t('playlistSettings.followOnAir')}</Label>
          <p className="text-sm text-muted">{t('playlistSettings.followOnAirHelp')}</p>
        </div>
        <Switch id="follow-on-air" checked={settings.followOnAir} onCheckedChange={enabled => playoutService.setFollowOnAir(enabled)} />
      </div>
    </>
  );
};
