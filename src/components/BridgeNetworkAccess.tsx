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

interface BridgeNetworkAccessProps {
  value: BridgeAccessConfig;
  onChange: (value: BridgeAccessConfig) => void;
}

/** Advanced Settings section: may other computers reach this computer's bridge? */
export const BridgeNetworkAccess: React.FC<BridgeNetworkAccessProps> = ({ value, onChange }) => {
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
      toast({ title: 'Copied', description: 'Copied to the clipboard.' });
    } catch {
      toast({ title: 'Copy failed', description: 'Select the text and copy it by hand.', variant: 'destructive' });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="space-y-1">
          <Label className="text-sm font-medium flex items-center gap-2 text-ink">
            <Network size={16} />
            Network Access
          </Label>
          <p className="text-xs text-muted">
            Allow other computers (a second studio PC, Companion) to connect to this computer's bridge
          </p>
        </div>
        <Switch checked={value.allowRemote} onCheckedChange={toggle} disabled={pinned} />
      </div>

      {pinned && (
        <p className="text-xs text-warn bg-warn-soft p-3 rounded border border-rule">
          Network access is set by <code>BRIDGE_HOST</code>/<code>BRIDGE_TOKEN</code> or <code>bridge-settings.json</code>{' '}
          ({status?.allowRemote ? `open on ${status.host}` : 'this computer only'}). Change it there.
        </p>
      )}

      {value.allowRemote && !pinned && (
        <div className="space-y-3 pl-6 border-l-2 border-rule">
          <div className="space-y-2">
            <Label htmlFor="bridge-token" className="text-sm text-ink">Access token</Label>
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
                onClick={() => onChange({ ...value, token: generateBridgeToken() })} title="Generate a new token">
                <RefreshCw size={14} />
              </Button>
              <Button type="button" variant="outline" size="sm" className="border-rule bg-raise hover:bg-raise-2 text-ink"
                onClick={() => copy(value.token)} title="Copy token" disabled={!value.token}>
                <Copy size={14} />
              </Button>
            </div>
            {error ? (
              <p className="text-xs text-bad">{error}</p>
            ) : (
              <p className="text-xs text-muted">
                Other computers must send this token. A new token takes effect on save and disconnects everyone using the old one.
              </p>
            )}
          </div>

          {status?.allowRemote && status.addresses.length > 0 && (
            <div className="text-xs text-muted bg-raise p-3 rounded border border-rule space-y-1">
              <p className="font-medium text-ink-2">Reachable at:</p>
              {status.addresses.map(address => (
                <p key={address} className="font-mono text-ink break-all">
                  ws://{address}:{status.port}/?token=…
                  <span className="text-muted"> · </span>
                  http://{address}:{status.port}/api/
                </p>
              ))}
              <p>For the HTTP API, send the token in the <code>X-Bridge-Token</code> header.</p>
              <p className="font-medium text-ink-2 pt-2">Broadcasting dashboard (view only, any browser):</p>
              {status.addresses.map(address => (
                <div key={address} className="flex items-center gap-2">
                  <p className="font-mono text-ink break-all">http://{address}:{status.port}/dashboard?token=…</p>
                  <Button type="button" variant="outline" size="sm" className="h-6 px-2 border-rule bg-paper-2 hover:bg-raise-2 text-ink"
                    onClick={() => copy(`http://${address}:${status.port}/dashboard?token=${encodeURIComponent(value.token)}`)}
                    title="Copy the dashboard address with the token" disabled={!value.token}>
                    <Copy size={12} />
                  </Button>
                </div>
              ))}
              <p>On this computer: <span className="font-mono text-ink">http://localhost:{status.port}/dashboard</span> (no token needed).</p>
            </div>
          )}

          <p className="text-xs text-muted">
            Only enable this on a trusted studio network: anyone with the token can control the mixer.
          </p>
        </div>
      )}

      {!value.allowRemote && status?.allowRemote && !pinned && (
        <p className="text-xs text-muted">Other computers are still connected until you save.</p>
      )}
    </div>
  );
};
