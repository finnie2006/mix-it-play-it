
import React from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Terminal, Info, CheckCircle } from 'lucide-react';
import { localBridgePort } from '@/lib/bridgePort';
import { useT } from '@/i18n/useT';

interface OSCBridgeInfoProps {
  mixerIP: string;
  onBridgeConfigured?: (config: { bridgeHost: string; bridgePort: number }) => void;
}

export const OSCBridgeInfo: React.FC<OSCBridgeInfoProps> = ({ 
  mixerIP, 
  onBridgeConfigured 
}) => {
  const t = useT();
  const showInstructions = true;

  const handleConfigureBridge = () => {
    if (onBridgeConfigured) {
      onBridgeConfigured({
        bridgeHost: 'localhost',
        bridgePort: localBridgePort()
      });
    }
  };

  return (
    <div className="space-y-4">
      <Alert className="border-warn/20 bg-warn-soft">
        <Info className="h-4 w-4 text-warn" />
        <AlertDescription className="text-warn">
          <strong>{t('bridgeInfo.xAirBridgeRequired')}</strong>{' '}{t('bridgeInfo.xAirMixersUseUdp')}
        </AlertDescription>
      </Alert>

      <Card className="p-6 bg-paper-2 border-rule">
        <div className="flex items-center gap-3 mb-4">
          <Terminal className="text-muted" size={24} />
          <h3 className="text-xl font-semibold text-ink">{t('bridgeInfo.setupOscBridgeServer')}</h3>
        </div>

        {showInstructions && (
          <div className="space-y-4">
            <div className="p-4 bg-paper-3 rounded-lg">
              <h4 className="font-semibold text-ink mb-3 flex items-center gap-2">
                <Badge>{t('bridgeInfo.step1')}</Badge>
                {t('bridgeInfo.installDependencies')}
              </h4>
              <div className="space-y-2">
                <p className="text-sm text-ink-2">{t('bridgeInfo.navigateToTheBridgeServer')}</p>
                <code className="block p-2 bg-paper-3 rounded text-ok font-mono text-sm">
                  cd bridge-server
                </code>
                <code className="block p-2 bg-paper-3 rounded text-ok font-mono text-sm">
                  npm install
                </code>
              </div>
            </div>

            <div className="p-4 bg-paper-3 rounded-lg">
              <h4 className="font-semibold text-ink mb-3 flex items-center gap-2">
                <Badge>{t('bridgeInfo.step2')}</Badge>
                {t('bridgeInfo.startBridgeServer')}
              </h4>
              <div className="space-y-2">
                <p className="text-sm text-ink-2">{t('bridgeInfo.runWithYourMixerIp', { mixerIP })}</p>
                <code className="block p-2 bg-paper-3 rounded text-ok font-mono text-sm">
                  MIXER_IP={mixerIP} npm start
                </code>
                <p className="text-xs text-muted mt-1">
                  {t('bridgeInfo.theBridgeWillRunOn', { value: localBridgePort(), mixerIP })}
                </p>
              </div>
            </div>

            <div className="p-4 bg-paper-3 rounded-lg">
              <h4 className="font-semibold text-ink mb-3 flex items-center gap-2">
                <Badge>{t('bridgeInfo.step3')}</Badge>
                {t('bridgeInfo.configureWebApp')}
              </h4>
              <div className="space-y-2">
                <p className="text-sm text-ink-2">{t('bridgeInfo.onceTheBridgeIsRunning')}</p>
                <Button 
                  onClick={handleConfigureBridge}
                  className="bg-primary hover:bg-primary/85"
                  size="sm"
                >
                  <CheckCircle size={16} className="mr-2" />
                  {t('bridgeInfo.useBridgeLocalhost', { value: localBridgePort() })}
                </Button>
              </div>
            </div>

            <Alert className="border-info/20 bg-info-soft">
              <Terminal className="h-4 w-4 text-info" />
              <AlertDescription className="text-muted">
                <strong>{t('bridgeInfo.note')}</strong>{' '}{t('bridgeInfo.makeSureYourXAir', { mixerIP })}
              </AlertDescription>
            </Alert>
          </div>
        )}
      </Card>
    </div>
  );
};
