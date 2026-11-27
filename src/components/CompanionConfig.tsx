import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { CompanionConfig as CompanionSettings, SettingsService } from '@/services/settingsService';
import { integrationStateService } from '@/services/integrationStateService';
import { BridgeAccessStatus, bridgeAccessService } from '@/services/bridgeAccessService';
import { useToast } from '@/hooks/use-toast';
import { Gamepad2, Settings } from 'lucide-react';

const DEFAULTS: CompanionSettings = { enabled: false, host: '127.0.0.1', port: 8000, prefix: 'xair_' };

const VARIABLES: Array<[string, string]> = [
  ['onair', '1 while a microphone is open (speaker mute trigger channels), otherwise 0'],
  ['speakers_muted', '1 while the studio speakers are muted'],
  ['silence', '1 while the silence alarm is active'],
  ['mixer', '1 while the mixer is connected'],
  ['scene', 'name of the current scene'],
  ['scene_number', 'number of the current scene (1-64)'],
];

const ENDPOINTS: Array<[string, string, string]> = [
  ['POST', '/api/scene/3/load', 'Load mixer scene 3'],
  ['POST', '/api/radio/command?command=PLAYER%201-1%20START', 'Send a command to the playout software'],
  ['GET', '/api/status', 'Current state as JSON'],
  ['GET', '/api/scenes', 'Named scenes as JSON'],
];

const Code: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <code className="block rounded bg-raise px-2 py-1 font-mono text-xs text-ink break-all">{children}</code>
);

export const CompanionConfig: React.FC = () => {
  const [config, setConfig] = useState<CompanionSettings>(() => ({ ...DEFAULTS, ...SettingsService.loadSettings().companion }));
  const [access, setAccess] = useState<BridgeAccessStatus | null>(() => bridgeAccessService.getStatus());
  const { toast } = useToast();
  const prefix = /^[A-Za-z0-9_-]+$/.test(config.prefix) ? config.prefix : DEFAULTS.prefix;

  useEffect(() => bridgeAccessService.onStatus(setAccess), []);

  const port = access?.port ?? 8080;
  const remoteOpen = !!access?.allowRemote;
  const remoteAddress = access?.addresses[0] ?? '<this-computer-ip>';

  const update = <K extends keyof CompanionSettings>(key: K, value: CompanionSettings[K]) =>
    setConfig(prev => ({ ...prev, [key]: value }));

  const handleSave = () => {
    const saved = { ...config, prefix, port: Number.isFinite(config.port) ? config.port : DEFAULTS.port };
    SettingsService.updateCompanion(saved);
    integrationStateService.sendCompanionConfig(saved);
    toast({
      title: 'Companion settings saved',
      description: saved.enabled ? `Sending variables to ${saved.host}:${saved.port}` : 'Variables are no longer sent',
    });
  };

  return (
    <Card className="bg-paper-2 border-rule">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-ink">
          <Gamepad2 className="text-muted" size={20} />
          Bitfocus Companion / Stream Deck
        </CardTitle>
        <CardDescription className="text-ink-2">
          Let Stream Deck buttons load scenes and fire playout commands, and show on air, silence and the current scene on the buttons.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-ink">1. Buttons → this app</h3>
          <p className="text-sm text-ink-2">
            In Companion, add a connection of type <strong>Generic: HTTP Requests</strong>. Then give each button an
            HTTP action with one of these paths:
          </p>
          <ul className="space-y-1">
            {ENDPOINTS.map(([method, path, meaning]) => (
              <li key={path} className="grid gap-1 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-3">
                <code className="rounded bg-raise px-2 py-1 font-mono text-xs text-ink break-all">
                  <span className="text-muted">{method}</span> {path}
                </code>
                <span className="text-xs text-muted">{meaning}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">
            <code>/api/radio/command</code> forwards the command to the software set up in the Radio Software tab.
            Use POST for actions; GET only works for reading.
          </p>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-2 rounded border border-rule p-3">
              <p className="text-sm font-medium text-ink">Companion on this computer</p>
              <p className="text-xs text-ink-2">Base URL in the connection settings:</p>
              <Code>http://127.0.0.1:{port}</Code>
              <p className="text-xs text-muted">No token needed: the bridge always trusts this computer.</p>
            </div>

            <div className="space-y-2 rounded border border-rule p-3">
              <p className="text-sm font-medium text-ink">Companion on another computer</p>
              {!remoteOpen ? (
                <p className="text-xs text-warn">
                  First turn on <strong>Advanced → Network Access</strong> and save. It generates the access token.
                </p>
              ) : (
                <>
                  <p className="text-xs text-ink-2">Base URL in the connection settings:</p>
                  <Code>http://{remoteAddress}:{port}</Code>
                </>
              )}
              <p className="text-xs text-ink-2">
                Copy the token from <strong>Advanced → Network Access</strong> and add it to every action, in one of two ways:
              </p>
              <p className="text-xs text-muted">a) In the action's <em>header input</em> field (JSON):</p>
              <Code>{'{"X-Bridge-Token": "<token>"}'}</Code>
              <p className="text-xs text-muted">b) Or at the end of the URL:</p>
              <Code>/api/scene/3/load?token=&lt;token&gt;</Code>
              <p className="text-xs text-muted">
                Without a valid token the bridge answers <code>403 Forbidden</code>.
              </p>
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-ink">2. This app → button colours</h3>
          <div className="flex items-center space-x-2">
            <Switch checked={config.enabled} onCheckedChange={checked => update('enabled', checked)} />
            <Label className="text-ink">Send status to Companion variables</Label>
          </div>
          {config.enabled && (
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label className="text-ink">Companion host</Label>
                <Input value={config.host} onChange={e => update('host', e.target.value)} placeholder="127.0.0.1" className="bg-raise border-rule text-ink" />
              </div>
              <div className="space-y-2">
                <Label className="text-ink">Port</Label>
                <Input type="number" value={config.port} onChange={e => update('port', parseInt(e.target.value, 10))} placeholder="8000" className="bg-raise border-rule text-ink" />
              </div>
              <div className="space-y-2">
                <Label className="text-ink">Prefix</Label>
                <Input value={config.prefix} onChange={e => update('prefix', e.target.value)} placeholder="xair_" className="bg-raise border-rule text-ink font-mono" />
              </div>
            </div>
          )}
          <p className="text-sm text-ink-2">
            This direction talks to Companion's own HTTP API, so the bridge token is not involved. Enable the HTTP API in
            Companion's settings if it is off, and create these <strong>custom variables</strong> first (Variables tab).
            Then add a button feedback <em>Internal: Variable: Check value</em>, for example{' '}
            <code className="font-mono">$(custom:{prefix}onair)</code> = 1 → red.
          </p>
          <ul className="space-y-1 text-xs">
            {VARIABLES.map(([name, meaning]) => (
              <li key={name} className="flex gap-3">
                <code className="w-40 shrink-0 font-mono text-ink">{prefix}{name}</code>
                <span className="text-ink-2">{meaning}</span>
              </li>
            ))}
          </ul>
        </section>

        <Button onClick={handleSave} className="w-full bg-primary hover:bg-primary/85">
          <Settings size={16} className="mr-2" />
          Save Configuration
        </Button>
      </CardContent>
    </Card>
  );
};
