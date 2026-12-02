import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Copy, Network, RefreshCw } from 'lucide-react';
import {
  BridgeAccessConfig,
  BridgeAccessStatus,
  bridgeAccessService,
  generateBridgeToken,
  validateBridgeAccess,
} from '@/services/bridgeAccessService';
import { useToast } from '@/hooks/use-toast';
import { useT } from '@/i18n/useT';

interface BridgeNetworkAccessProps {
  value: BridgeAccessConfig;
  onChange: (value: BridgeAccessConfig) => void;
}

/** Advanced Settings section: may other computers reach this computer's bridge? */
export const BridgeNetworkAccess: React.FC<BridgeNetworkAccessProps> = ({ value, onChange }) => {
  const t = useT();
  const [status, setStatus] = useState<BridgeAccessStatus | null>(() => bridgeAccessService.getStatus());
  const { toast } = useToast();

  useEffect(() => bridgeAccessService.onStatus(setStatus), []);

  const error = validateBridgeAccess(value);
  const pinned = status?.pinned ?? false;

  const toggle = (allowRemote: boolean) => {
    // Turning it on without a token would only lock everyone out, so make one
    onChange({ allowRemote, token: allowRemote && !value.token ? generateBridgeToken() : value.token });
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: t('network.copied'), description: t('network.copiedToTheClipboard') });
    } catch {
      toast({ title: t('ui.copyFailed'), description: t('network.selectTheTextAndCopy'), variant: 'destructive' });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="space-y-1">
          <Label className="text-sm font-medium flex items-center gap-2 text-ink">
            <Network size={16} />
            {t('network.networkAccess')}
          </Label>
          <p className="text-xs text-muted">
            {t('network.allowOtherComputersASecond')}
          </p>
        </div>
        <Switch checked={value.allowRemote} onCheckedChange={toggle} disabled={pinned} />
      </div>

      {pinned && (
        <p className="text-xs text-warn bg-warn-soft p-3 rounded border border-rule">
          {t('network.networkAccessIsSetBy')}{' '}<code>BRIDGE_HOST</code>/<code>BRIDGE_TOKEN</code>{' '}{t('network.or')}{' '}<code>bridge-settings.json</code>{' '}
          ({status?.allowRemote ? t('network.openOn', { host: status.host }) : t('network.thisComputerOnly')}{t('network.changeItThere')}
        </p>
      )}

      {value.allowRemote && !pinned && (
        <div className="space-y-3 pl-6 border-l-2 border-rule">
          <div className="space-y-2">
            <Label htmlFor="bridge-token" className="text-sm text-ink">{t('network.accessToken')}</Label>
            <div className="flex gap-2">
              <Input
                id="bridge-token"
                value={value.token}
                onChange={e => onChange({ ...value, token: e.target.value })}
                className="bg-raise border-rule text-ink font-mono text-xs"
                autoComplete="off"
                spellCheck={false}
              />
              <Button type="button" variant="outline" size="sm" className="border-rule bg-raise hover:bg-raise-2 text-ink"
                onClick={() => onChange({ ...value, token: generateBridgeToken() })} title={t('network.generateANewToken')}>
                <RefreshCw size={14} />
              </Button>
              <Button type="button" variant="outline" size="sm" className="border-rule bg-raise hover:bg-raise-2 text-ink"
                onClick={() => copy(value.token)} title={t('network.copyToken')} disabled={!value.token}>
                <Copy size={14} />
              </Button>
            </div>
            {error ? (
              <p className="text-xs text-bad">{error}</p>
            ) : (
              <p className="text-xs text-muted">
                {t('network.otherComputersMustSendThis')}
              </p>
            )}
          </div>

          {status?.allowRemote && status.addresses.length > 0 && (
            <div className="text-xs text-muted bg-raise p-3 rounded border border-rule space-y-1">
              <p className="font-medium text-ink-2">{t('network.reachableAt')}</p>
              {status.addresses.map(address => (
                <p key={address} className="font-mono text-ink break-all">
                  ws://{address}:{status.port}/?token=…
                  <span className="text-muted"> · </span>
                  http://{address}:{status.port}/api/
                </p>
              ))}
              <p>{t('network.forTheHttpApiSend')}{' '}<code>X-Bridge-Token</code>{' '}{t('network.header')}</p>
              <p className="font-medium text-ink-2 pt-2">{t('network.broadcastingDashboardViewOnlyAny')}</p>
              {status.addresses.map(address => (
                <div key={address} className="flex items-center gap-2">
                  <p className="font-mono text-ink break-all">http://{address}:{status.port}/dashboard?token=…</p>
                  <Button type="button" variant="outline" size="sm" className="h-6 px-2 border-rule bg-paper-2 hover:bg-raise-2 text-ink"
                    onClick={() => copy(`http://${address}:${status.port}/dashboard?token=${encodeURIComponent(value.token)}`)}
                    title={t('network.copyTheDashboardAddressWith')} disabled={!value.token}>
                    <Copy size={12} />
                  </Button>
                </div>
              ))}
              <p>{t('network.onThisComputer')}{' '}<span className="font-mono text-ink">http://localhost:{status.port}/dashboard</span>{' '}{t('network.noTokenNeeded')}</p>
            </div>
          )}

          <p className="text-xs text-muted">
            {t('network.onlyEnableThisOnA')}
          </p>
        </div>
      )}

      {!value.allowRemote && status?.allowRemote && !pinned && (
        <p className="text-xs text-muted">{t('network.otherComputersAreStillConnected')}</p>
      )}
    </div>
  );
};
