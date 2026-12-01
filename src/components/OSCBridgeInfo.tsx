
import React from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Terminal, Info, CheckCircle } from 'lucide-react';
import { localBridgePort } from '@/lib/bridgePort';

interface OSCBridgeInfoProps {
  mixerIP: string;
  onBridgeConfigured?: (config: { bridgeHost: string; bridgePort: number }) => void;
}

export const OSCBridgeInfo: React.FC<OSCBridgeInfoProps> = ({ 
  mixerIP, 
  onBridgeConfigured 
}) => {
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
          <strong>X-Air Bridge Required:</strong> X-Air mixers use UDP OSC protocol. Web browsers need a bridge server to communicate with the mixer.
        </AlertDescription>
      </Alert>

      <Card className="p-6 bg-paper-2 border-rule">
        <div className="flex items-center gap-3 mb-4">
          <Terminal className="text-muted" size={24} />
          <h3 className="text-xl font-semibold text-ink">Setup OSC Bridge Server</h3>
        </div>

        {showInstructions && (
          <div className="space-y-4">
            <div className="p-4 bg-paper-3 rounded-lg">
              <h4 className="font-semibold text-ink mb-3 flex items-center gap-2">
                <Badge>Step 1</Badge>
                Install Dependencies
              </h4>
              <div className="space-y-2">
                <p className="text-sm text-ink-2">Navigate to the bridge server directory:</p>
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
                <Badge>Step 2</Badge>
                Start Bridge Server
              </h4>
              <div className="space-y-2">
                <p className="text-sm text-ink-2">Run with your mixer IP ({mixerIP}):</p>
                <code className="block p-2 bg-paper-3 rounded text-ok font-mono text-sm">
                  MIXER_IP={mixerIP} npm start
                </code>
                <p className="text-xs text-muted mt-1">
                  The bridge will run on localhost:{localBridgePort()} and connect to your mixer at {mixerIP}:10024
                </p>
              </div>
            </div>

            <div className="p-4 bg-paper-3 rounded-lg">
              <h4 className="font-semibold text-ink mb-3 flex items-center gap-2">
                <Badge>Step 3</Badge>
                Configure Web App
              </h4>
              <div className="space-y-2">
                <p className="text-sm text-ink-2">Once the bridge is running, configure this app:</p>
                <Button 
                  onClick={handleConfigureBridge}
                  className="bg-primary hover:bg-primary/85"
                  size="sm"
                >
                  <CheckCircle size={16} className="mr-2" />
                  Use Bridge (localhost:{localBridgePort()})
                </Button>
              </div>
            </div>

            <Alert className="border-info/20 bg-info-soft">
              <Terminal className="h-4 w-4 text-info" />
              <AlertDescription className="text-muted">
                <strong>Note:</strong> Make sure your X-Air mixer and computer are on the same network. 
                The mixer should be accessible at {mixerIP} and have OSC enabled (default).
              </AlertDescription>
            </Alert>
          </div>
        )}
      </Card>
    </div>
  );
};
