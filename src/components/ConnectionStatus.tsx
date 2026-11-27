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
  const [isConnecting, setIsConnecting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showBridgeInfo, setShowBridgeInfo] = useState(false);
  const { toast } = useToast();

  const getConnectionStatus = () => {
    if (!isConnected) return { status: 'Disconnected', color: 'red' };
    if (!mixerValidated) return { status: 'Bridge Connected (Mixer Unvalidated)', color: 'yellow' };
    return { status: 'Connected & Validated', color: 'green' };
  };

  const connectionInfo = getConnectionStatus();

  const handleConnect = async () => {
    setIsConnecting(true);
    
    try {
      toast({
        title: "Starting Connection",
        description: "Starting integrated OSC bridge and connecting to mixer...",
      });

      const success = await onConnectMixer();
      if (success) {
        onConnect(true);
        toast({
          title: `Connected to ${mixerModel}`,
          description: `Bridge connected to ${mixerIP}. Validating mixer...`,
        });
      } else {
        throw new Error('Connection failed');
      }
    } catch (_error) {
      toast({
        title: "Connection Failed",
        description: "Failed to start integrated bridge. Check mixer network connection.",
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
        title: "Refreshing Connection",
        description: "Reconnecting to mixer...",
      });

      // Disconnect and reconnect
      onDisconnectMixer();
      await new Promise(resolve => setTimeout(resolve, 1000)); // Small delay
      
      const success = await onConnectMixer();
      if (success) {
        onConnect(true);
        toast({
          title: "Connection Refreshed",
          description: `Successfully reconnected to ${mixerModel}`,
        });
      } else {
        throw new Error('Refresh failed');
      }
    } catch (_error) {
      toast({
        title: "Refresh Failed",
        description: "Failed to refresh connection. Try disconnecting and reconnecting manually.",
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
        title: "Validating Mixer",
        description: "Sending validation request to mixer...",
      });
    }
  };

  const handleDisconnect = () => {
    onDisconnectMixer();
    onConnect(false);
    toast({
      title: "Disconnected",
      description: `Disconnected from ${mixerModel} mixer and stopped OSC bridge`,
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
                  ? `${mixerModel} at ${mixerIP} - ${mixerStatusMessage || 'Checking mixer status...'}`
                  : `Not connected to ${mixerModel} mixer`
                }
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {!isConnected && (
              <>
                <div className="flex items-center gap-2">
                  <Label htmlFor="mixer-model" className="text-ink-2">Model:</Label>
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
                  <Label htmlFor="mixer-ip" className="text-ink-2">IP Address:</Label>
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
                Validate Mixer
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
                {isRefreshing ? 'Refreshing...' : 'Refresh'}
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
              {isConnecting ? 'Connecting...' : (isConnected ? 'Disconnect' : 'Connect')}
            </Button>

            {!isConnected && (
              <Button
                onClick={() => setShowBridgeInfo(!showBridgeInfo)}
                variant="outline"
                className="border-rule-2 text-ink hover:bg-raise hover:text-ink"
              >
                <AlertTriangle size={16} className="mr-2" />
                Help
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
