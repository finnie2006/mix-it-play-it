import React, { useState, useEffect } from 'react';
import { silenceDetectionService, SilenceAlarmState } from '@/services/silenceDetectionService';
import { AlertTriangle, Volume2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n/useT';

export const SilenceAlarm: React.FC = () => {
  const t = useT();
  const [alarmState, setAlarmState] = useState<SilenceAlarmState>(() => ({
    isActive: false,
    silenceDuration: 0,
    lastAudioTime: Date.now(),
  }));
  const [isDismissed, setIsDismissed] = useState(false);

  useEffect(() => {
    const unsubscribe = silenceDetectionService.onAlarmChange((state) => {
      setAlarmState(state);
      // Reset dismissed state when alarm clears
      if (!state.isActive) {
        setIsDismissed(false);
      }
    });

    return unsubscribe;
  }, []);

  const handleAcknowledge = () => {
    silenceDetectionService.acknowledgeAlarm();
    setIsDismissed(true);
  };

  // Don't show if not active or if dismissed
  if (!alarmState.isActive || isDismissed) {
    return null;
  }

  const silenceDurationSeconds = Math.floor(alarmState.silenceDuration / 1000);

  return (
    <div className="fixed top-4 left-1/2 transform -translate-x-1/2 z-50 animate-in fade-in slide-in-from-top-2 duration-300">
      <div className="bg-bad text-on-fill border border-bad rounded-lg px-6 py-4 min-w-[400px] animate-pulse">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <AlertTriangle className="text-on-fill" size={28} />
            <div>
              <h3 className="text-on-fill font-semibold text-lg">{t('silence.title')}</h3>
              <p className="text-on-fill/80 text-sm">
                {t('silence.noAudio', { count: silenceDurationSeconds })}
              </p>
            </div>
          </div>
          
          <div className="flex gap-2">
            <Button
              onClick={handleAcknowledge}
              size="sm"
              variant="outline"
              className="bg-transparent border-on-fill/50 text-on-fill hover:bg-on-fill/15 hover:text-on-fill"
            >
              <Volume2 size={16} className="mr-2" />
              {t('silence.acknowledge')}
            </Button>
            <Button
              onClick={handleAcknowledge}
              size="sm"
              variant="ghost"
              className="text-on-fill hover:bg-on-fill/15 hover:text-on-fill"
              aria-label={t('common.close')}
            >
              <X size={16} />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
