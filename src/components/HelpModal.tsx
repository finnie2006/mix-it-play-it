import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { HelpCircle, Radio, Volume2, Activity, Settings } from 'lucide-react';
import { UpdateCheck } from '@/components/UpdateNotice';
import { localBridgePort } from '@/lib/bridgePort';
import { useT } from '@/i18n/useT';
import { usePlayoutOnly } from '@/services/appModeService';

export const HelpModal = ({ triggerClassName = 'gap-2' }: { triggerClassName?: string }) => {
  const t = useT();
  const playoutOnly = usePlayoutOnly();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className={triggerClassName}>
          <HelpCircle size={16} />
          {t('help.help')}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto bg-paper-3 border-rule">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-ink">
            <Radio className="text-ok" size={24} />
            {t('help.xAirRadioControlHelp')}
          </DialogTitle>
          <DialogDescription className="text-muted">
            {t(playoutOnly ? 'header.subtitlePlayout' : 'help.professionalXAirMixerControl')}
          </DialogDescription>
        </DialogHeader>
        
        <div className="space-y-6">
          <div>
            <h3 className="text-lg font-semibold mb-2 text-ink">{t('help.gettingStarted')}</h3>
            <ol className="list-decimal list-inside space-y-1 text-sm text-ink-2">
              {playoutOnly ? (
                <>
                  <li>{t('help.playoutFolders')}</li>
                  <li>{t('help.playoutOutputs')}</li>
                  <li>{t('help.playoutAutomation')}</li>
                  <li>{t('help.playoutBack')}</li>
                </>
              ) : (
                <>
                  <li>{t('help.connectYourXAir16')}</li>
                  <li>{t('help.enterYourMixersIpAddress')}</li>
                  <li>{t('help.clickConnectToMixerTo')}</li>
                  <li>{t('help.configureYourFaderMappingsIn')}</li>
                  <li>{t('help.startUsingTheMixerControls')}</li>
                </>
              )}
            </ol>
          </div>

          {!playoutOnly && <>
          <div>
            <h3 className="text-lg font-semibold mb-2 flex items-center gap-2 text-ink">
              <Volume2 size={18} />
              {t('help.mixerDashboard')}
            </h3>
            <p className="text-sm text-ink-2">
              {t('help.controlYourMixerChannelsWith')}
            </p>
          </div>

          <div>
            <h3 className="text-lg font-semibold mb-2 flex items-center gap-2 text-ink">
              <Activity size={18} />
              {t('help.vuMetersClock')}
            </h3>
            <p className="text-sm text-ink-2">
              {t('help.monitorAudioLevelsInReal')}
            </p>
          </div>

          <div>
            <h3 className="text-lg font-semibold mb-2 flex items-center gap-2 text-ink">
              <Settings size={18} />
              {t('ui.configuration')}
            </h3>
            <p className="text-sm text-ink-2">
              {t('help.setUpFaderMappingsFor')}
            </p>
          </div>
          </>}

          <div>
            <h3 className="text-lg font-semibold mb-2 text-ink">{t('help.technicalInformation')}</h3>
            <div className="text-sm space-y-1 text-ink-2">
              {!playoutOnly && <p><strong>{t('help.oscPort')}</strong>{' '}{t('help.10024MixerCommunication')}</p>}
              <p><strong>{t('help.websocketPort')}</strong> {t('help.apiServer', { value: localBridgePort() })}</p>
              {!playoutOnly && <p><strong>{t('help.localOscPort')}</strong>{' '}{t('help.10023Bridge')}</p>}
              <UpdateCheck />
            </div>
          </div>

          <div className="pt-4 border-t border-rule">
            <p className="text-xs text-muted text-center">
              {t('help.xAirRadioControlAll', { value: new Date().getFullYear() })}
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
