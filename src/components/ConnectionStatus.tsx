import React, { useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { WifiOff, Settings, AlertTriangle, Server } from 'lucide-react';
import { RefreshCw } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { OSCBridgeInfo } from '@/components/OSCBridgeInfo';
import { useT } from '@/i18n/useT';

interface ConnectionStatusProps {
  isConnected: boolean;
  mixerValidated?: boolean;
  mixerStatusMessage?: string;
  mixerIP: string;
  mixerModel: 'X-Air 16' | 'X-Air 18';
  onConnect: (connected: boolean) => void;
  onIPChange: (ip: string) => void;
  onModelChange: (model: 'X-Air 16' | 'X-Air 18') => void;
  onConnectMixer: () => Promise<boolean>;
  onDisconnectMixer: () => void;
  onValidateMixer?: () => void;
  onBridgeConfigured?: (config: { bridgeHost: string; bridgePort: number }) => void;
}

export const ConnectionStatus: React.FC<ConnectionStatusProps> = ({
  isConnected,
  mixerValidated = false,
  mixerStatusMessage = '',
  mixerIP,
  mixerModel,
  onConnect,
  onIPChange,
  onModelChange,
  onConnectMixer,
  onDisconnectMixer,
  onValidateMixer,
  onBridgeConfigured
}) => {
  const t = useT();
  const [isConnecting, setIsConnecting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showBridgeInfo, setShowBridgeInfo] = useState(false);
  const { toast } = useToast();

  const getConnectionStatus = () => {
    if (!isConnected) return { status: t('conn.disconnected'), color: 'red' };
    if (!mixerValidated) return { status: t('conn.bridgeOnly'), color: 'yellow' };
    return { status: t('conn.validated'), color: 'green' };
  };

  const connectionInfo = getConnectionStatus();

  const handleConnect = async () => {
    setIsConnecting(true);
    
    try {
      toast({
        title: t('conn.starting'),
        description: t('conn.startingHint'),
      });

      const success = await onConnectMixer();
      if (success) {
        onConnect(true);
        toast({
          title: t('conn.connectedTo', { model: mixerModel }),
          description: t('conn.bridgeConnectedTo', { ip: mixerIP }),
        });
      } else {
        throw new Error('Connection failed');
      }
    } catch (_error) {
      toast({
        title: t('conn.failed'),
        description: t('conn.failedHint'),
        variant: "destructive"
      });
      setShowBridgeInfo(true);
    } finally {
      setIsConnecting(false);
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    
    try {
      toast({
        title: t('conn.refreshing'),
        description: t('conn.reconnecting'),
      });

      // Disconnect and reconnect
      onDisconnectMixer();
      await new Promise(resolve => setTimeout(resolve, 1000)); // Small delay
      
      const success = await onConnectMixer();
      if (success) {
        onConnect(true);
        toast({
          title: t('conn.refreshed'),
          description: t('conn.refreshedHint', { model: mixerModel }),
        });
      } else {
        throw new Error('Refresh failed');
      }
    } catch (_error) {
      toast({
        title: t('conn.refreshFailed'),
        description: t('conn.refreshFailedHint'),
        variant: "destructive"
      });
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleValidateMixer = () => {
    if (onValidateMixer) {
      onValidateMixer();
      toast({
        title: t('conn.validating'),
        description: t('conn.validatingHint'),
      });
    }
  };

  const handleDisconnect = () => {
    onDisconnectMixer();
    onConnect(false);
    toast({
      title: t('conn.disconnected'),
      description: t('conn.disconnectedHint', { model: mixerModel }),
    });
  };

  return (
    <div className="space-y-6">
      <Card className="p-6 bg-paper-2 border-rule">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <div className={`p-3 rounded-full ${
              connectionInfo.color === 'green' ? 'bg-ok-soft text-ok' :
              connectionInfo.color === 'yellow' ? 'bg-warn-soft text-warn' :
              'bg-bad-soft text-bad'
            }`}>
              {isConnected ? <Server size={24} /> : <WifiOff size={24} />}
            </div>
            <div>
              <h3 className="text-lg font-semibold text-ink">
                {connectionInfo.status}
              </h3>
              <p className="text-muted">
                {isConnected 
                  ? t('conn.at', { model: mixerModel, ip: mixerIP, status: mixerStatusMessage || t('conn.checking') })
                  : t('conn.notConnectedTo', { model: mixerModel })
                }
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {!isConnected && (
              <>
                <div className="flex items-center gap-2">
                  <Label htmlFor="mixer-model" className="text-ink-2">{t('conn.model')}</Label>
                  <Select value={mixerModel} onValueChange={onModelChange}>
                    <SelectTrigger className="w-32 bg-raise border-rule text-ink">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-raise border-rule">
                      <SelectItem value="X-Air 16" className="text-ink hover:bg-raise-2">X-Air 16</SelectItem>
                      <SelectItem value="X-Air 18" className="text-ink hover:bg-raise-2">X-Air 18</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center gap-2">
                  <Label htmlFor="mixer-ip" className="text-ink-2">{t('conn.ip')}</Label>
                  <Input
                    id="mixer-ip"
                    value={mixerIP}
                    onChange={(e) => onIPChange(e.target.value)}
                    placeholder="192.168.1.100"
                    className="w-40 bg-raise border-rule text-ink font-mono"
                  />
                </div>
              </>
            )}
            
            {isConnected && !mixerValidated && onValidateMixer && (
              <Button
                onClick={handleValidateMixer}
                variant="outline"
                className="border-rule-2 text-ink hover:bg-raise hover:text-ink"
              >
                <Settings size={16} className="mr-2" />
                {t('conn.validate')}
              </Button>
            )}
            
            {isConnected && (
              <Button
                onClick={handleRefresh}
                disabled={isRefreshing}
                variant="outline"
                className="border-rule-2 text-ink hover:bg-raise hover:text-ink"
              >
                <RefreshCw size={16} className={`mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />
                {isRefreshing ? t('conn.refreshingShort') : t('conn.refresh')}
              </Button>
            )}
            
            <Button
              onClick={isConnected ? handleDisconnect : handleConnect}
              disabled={isConnecting}
              className={isConnected 
                ? 'border border-rule-2 bg-transparent text-bad hover:bg-bad-soft' 
                : 'bg-primary hover:bg-primary/85 text-on-fill'
              }
            >
              {isConnecting ? t('conn.connecting') : (isConnected ? t('conn.disconnect') : t('conn.connect'))}
            </Button>

            {!isConnected && (
              <Button
                onClick={() => setShowBridgeInfo(!showBridgeInfo)}
                variant="outline"
                className="border-rule-2 text-ink hover:bg-raise hover:text-ink"
              >
                <AlertTriangle size={16} className="mr-2" />
                {t('conn.help')}
              </Button>
            )}
          </div>
        </div>
      </Card>

      {showBridgeInfo && (
        <OSCBridgeInfo 
          mixerIP={mixerIP} 
          onBridgeConfigured={onBridgeConfigured}
        />
      )}
    </div>
  );
};
