import React, { useState, useEffect } from 'react';
import { bridgeClient } from '@/services/bridgeClient';
import { Card } from '@/components/ui/card';
import { FaderChannel } from '@/components/FaderChannel';
import { DynamicsMeterStrip } from '@/components/DynamicsMeterStrip';
import { ChannelNameMap } from '@/services/settingsService';
import { useT } from '@/i18n/useT';

interface MixerDashboardProps {
  isConnected: boolean;
  faderValues?: Record<number, number>;
  muteStates?: Record<number, boolean>;
  faderStates?: Record<number, { isActive: boolean; commandExecuted: boolean }>;
  vuLevels?: Record<number, number>;
  mixerModel?: 'X-Air 16' | 'X-Air 18';
  onConfigureChannel?: (channel: number) => void;
  channelNames?: ChannelNameMap;
}

/**
 * Channel cards over the full width: more columns on wider screens, cards stay about as wide.
 * At 2560 px 16 channels fit in two rows of 8.
 */
const CHANNEL_GRID = 'grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 min-[1920px]:grid-cols-6 min-[2400px]:grid-cols-8';

export const MixerDashboard: React.FC<MixerDashboardProps> = ({ 
  isConnected, 
  faderValues = {},
  muteStates = {},
  faderStates = {},
  vuLevels = {},
  mixerModel,
  onConfigureChannel,
  channelNames
}) => {
  const t = useT();
  // Set channel count based on mixer model
  const maxChannels = mixerModel === 'X-Air 16' ? 12 : 16;
  
  // Dynamics meter state
  const [dynamicsData, setDynamicsData] = useState<{ gate: number; comp: number }[]>(() =>
    Array(16)
      .fill(null)
      .map(() => ({ gate: 0, comp: 0 }))
  );

  // Dynamics meters from the shared bridge connection (re-subscribed after reconnects)
  useEffect(() => {
    const stopMessages = bridgeClient.subscribe((data) => {
      if (data.type === 'dynamics_meters') {
        setDynamicsData(
          data.channels ||
            Array(16)
              .fill(null)
              .map(() => ({ gate: 0, comp: 0 }))
        );
      }
    });
    const stopOpen = bridgeClient.onOpen(() => bridgeClient.send({ type: 'subscribe_dynamics' }));
    bridgeClient.start();
    return () => {
      stopMessages();
      stopOpen();
    };
  }, []);

  if (!isConnected) {
    return (
      <Card className="p-8 bg-paper-2 border-rule text-center">
        <div className="text-muted">
          <h3 className="text-xl font-semibold mb-2">{t('ui.mixerNotConnected')}</h3>
          <p>{t('mixerDash.connectToYourMixerTo', { mixerModel: mixerModel ?? '' })}</p>
          <p className="text-sm mt-2">{t('mixerDash.makeSureYourMixerIs')}</p>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="mb-4">
        <h3 className="text-lg font-semibold text-ink mb-2">
          {t('mixerDash.channelsChannels', { mixerModel: mixerModel ?? '', maxChannels })}
        </h3>
        <p className="text-sm text-muted">
          {t('mixerDash.thePercentageBarsShowThe')}
        </p>
      </div>
      
      <div className={CHANNEL_GRID}>
        {Array.from({ length: maxChannels }, (_, i) => {
          const channel = i + 1;
          const value = faderValues[channel] || 0;
          const isMuted = muteStates[channel] || false;
          const faderState = faderStates[channel];
          const isActive = faderState?.isActive || value > 5;
          const commandExecuted = faderState?.commandExecuted || false;
          const vuLevel = vuLevels[channel] || -90;

          return (
            <FaderChannel
              key={channel}
              channel={channel}
              value={value}
              isActive={isActive}
              isMuted={isMuted}
              commandExecuted={commandExecuted}
              vuLevel={vuLevel}
              onConfigureClick={onConfigureChannel}
            />
          );
        })}
      </div>

      <div className="mt-8">
        <h3 className="text-lg font-semibold text-ink mb-4">
          {t('mixerDash.dynamicsMeters')}
        </h3>
        <p className="text-sm text-muted mb-4">
          {t('mixerDash.realTimeGateAndCompressor')}
        </p>
        <div className={CHANNEL_GRID}>
          {Array.from({ length: maxChannels }, (_, i) => {
            const channel = i + 1;
            return (
              <DynamicsMeterStrip
                key={channel}
                channelNumber={channel}
                channelName={channelNames?.[channel]}
                gateReduction={dynamicsData[channel - 1]?.gate || 0}
                compReduction={dynamicsData[channel - 1]?.comp || 0}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
};
