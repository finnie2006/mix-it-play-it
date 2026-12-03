import React, { useCallback, useEffect, useState } from 'react';
import { MonitorUp, MonitorX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import type { DashboardMic } from '@/lib/playout/model';
import { localBridgePort } from '@/lib/bridgePort';
import { playoutService } from '@/services/playout/playoutService';
import { useT } from '@/i18n/useT';
import { VoiceInputSelect } from '../VoiceInputSelect';

const api = typeof window !== 'undefined' ? window.electronAPI?.dashboardWindow : undefined;
const FIELD = 'h-9 w-full rounded-md border border-rule bg-raise px-3 text-sm text-ink';
const MAX_NAME = 40;

/** The broadcasting dashboard in playout-only mode: its window and the microphone it shows. */
export const DashboardSettings: React.FC<{ mic: DashboardMic | null }> = ({ mic }) => {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [displays, setDisplays] = useState<DashboardDisplay[]>([]);
  // Saved when the field is left, not at every key
  const [name, setName] = useState(mic?.name ?? '');
  const [shownMic, setShownMic] = useState(mic);
  if (mic !== shownMic) {
    setShownMic(mic);
    setName(mic?.name ?? '');
  }

  const refresh = useCallback(() => {
    void api?.getState().then(state => {
      setOpen(state.open);
      setDisplays(state.displays);
    });
  }, []);

  useEffect(() => {
    if (!api) return;
    refresh();
    return api.onChanged(refresh);
  }, [refresh]);

  const current = displays.find(display => display.current);
  const screenName = (display: DashboardDisplay, index: number) =>
    `${display.label || t('dashboardWindow.screen', { number: index + 1 })} (${display.width}×${display.height})${display.primary ? ` · ${t('dashboardWindow.primary')}` : ''}`;
  const saveName = () => {
    if (mic && name.trim() !== mic.name) playoutService.setDashboardMic({ ...mic, name: name.trim() });
  };

  return (
    <>
      <p className="text-sm text-ink-2">{t('dashboardSettings.intro')}</p>

      {api && (
        <section className="space-y-2">
          <h3 className="font-medium">{t('dashboardSettings.window')}</h3>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" className="gap-2 border-rule bg-raise text-ink hover:bg-raise-2" aria-pressed={open} onClick={() => void (open ? api.close() : api.open())}>
              {open ? <MonitorX size={16} /> : <MonitorUp size={16} />}
              {open ? t('dashboardWindow.close') : t('dashboardWindow.open')}
            </Button>
            {open && displays.length > 1 && (
              <NativeSelect
                value={current ? String(current.id) : ''}
                onChange={event => void api.open(Number(event.target.value))}
                aria-label={t('dashboardWindow.chooseScreen')}
                className="w-auto"
              >
                {!current && <option value="" disabled>{t('dashboardWindow.chooseScreen')}</option>}
                {displays.map((display, index) => (
                  <option key={display.id} value={String(display.id)}>{screenName(display, index)}</option>
                ))}
              </NativeSelect>
            )}
          </div>
          <p className="text-xs text-muted">{t('dashboardWindow.hint')}</p>
        </section>
      )}

      <section className="space-y-2">
        <h3 className="font-medium">{t('dashboardSettings.mic')}</h3>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <VoiceInputSelect
            value={mic?.input ?? null}
            noneLabel={t('dashboardSettings.noMic')}
            label={t('dashboardSettings.mic')}
            onChange={input => playoutService.setDashboardMic(input ? { input, name: mic?.name ?? '' } : null)}
          />
          <input
            className={FIELD}
            value={name}
            maxLength={MAX_NAME}
            disabled={!mic}
            placeholder="MIC"
            aria-label={t('dashboardSettings.micName')}
            onChange={event => setName(event.target.value)}
            onBlur={saveName}
            onKeyDown={event => event.key === 'Enter' && saveName()}
          />
        </div>
        <p className="text-xs text-muted">{t('dashboardSettings.micHelp')}</p>
      </section>

      <section className="space-y-1">
        <h3 className="font-medium">{t('dashboardSettings.browser')}</h3>
        <p className="font-mono text-sm text-ink">http://localhost:{localBridgePort()}/dashboard</p>
        <p className="text-xs text-muted">{t('dashboardSettings.browserHelp')}</p>
      </section>
    </>
  );
};
