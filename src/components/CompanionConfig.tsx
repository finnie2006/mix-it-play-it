import React, { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { CompanionConfig as CompanionSettings, SettingsService } from '@/services/settingsService';
import { integrationStateService } from '@/services/integrationStateService';
import { useToast } from '@/hooks/use-toast';
import { Gamepad2, Settings } from 'lucide-react';

const DEFAULTS: CompanionSettings = { enabled: false, host: '127.0.0.1', port: 8000, prefix: 'xair_' };
const BRIDGE = 'http://127.0.0.1:8080';

const VARIABLES: Array<[string, string]> = [
  ['onair', '1 als een microfoon open staat (speaker mute trigger), anders 0'],
  ['speakers_muted', '1 als de speakers gemute zijn'],
  ['silence', '1 als het stilte-alarm afgaat'],
  ['mixer', '1 als de mixer verbonden is'],
  ['scene', 'naam van de huidige scene'],
  ['scene_number', 'nummer van de huidige scene (1-64)'],
];

const ENDPOINTS: Array<[string, string]> = [
  ['POST', '/api/scene/3/load'],
  ['POST', '/api/radio/command?command=PLAYER%201-1%20START'],
  ['GET', '/api/status'],
  ['GET', '/api/scenes'],
];

export const CompanionConfig: React.FC = () => {
  const [config, setConfig] = useState<CompanionSettings>(() => ({ ...DEFAULTS, ...SettingsService.loadSettings().companion }));
  const { toast } = useToast();
  const prefix = /^[A-Za-z0-9_-]+$/.test(config.prefix) ? config.prefix : DEFAULTS.prefix;

  const update = <K extends keyof CompanionSettings>(key: K, value: CompanionSettings[K]) =>
    setConfig(prev => ({ ...prev, [key]: value }));

  const handleSave = () => {
    const saved = { ...config, prefix, port: Number.isFinite(config.port) ? config.port : DEFAULTS.port };
    SettingsService.updateCompanion(saved);
    integrationStateService.sendCompanionConfig(saved);
    toast({ title: 'Companion opgeslagen', description: saved.enabled ? `Variabelen gaan naar ${saved.host}:${saved.port}` : 'Variabelen worden niet meer verstuurd' });
  };

  return (
    <Card className="bg-paper-2 border-rule">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-ink">
          <Gamepad2 className="text-muted" size={20} />
          Bitfocus Companion / Stream Deck
        </CardTitle>
        <CardDescription className="text-ink-2">
          Laat Stream Deck-knoppen scenes en playout-commando's starten, en toon on-air, stilte en scene op de knoppen.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-ink">1. Knoppen → deze app</h3>
          <p className="text-sm text-ink-2">
            Voeg in Companion de module <strong>Generic: HTTP Requests</strong> toe met base URL <code className="font-mono">{BRIDGE}</code>,
            en gebruik per knop een POST-actie:
          </p>
          <ul className="space-y-1 font-mono text-xs text-ink">
            {ENDPOINTS.map(([method, path]) => (
              <li key={path} className="rounded bg-raise px-2 py-1"><span className="text-muted">{method}</span> {path}</li>
            ))}
          </ul>
          <p className="text-xs text-muted">
            <code>/api/radio/command</code> stuurt het commando naar de playout-software uit het tabblad Radio Software.
            Draait Companion op een andere computer? Zet dan <strong>Advanced → Network Access</strong> aan, gebruik het IP-adres
            van deze computer in plaats van 127.0.0.1, en stuur het token mee in de header <code>X-Bridge-Token</code>.
          </p>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-ink">2. Deze app → knopkleuren</h3>
          <div className="flex items-center space-x-2">
            <Switch checked={config.enabled} onCheckedChange={checked => update('enabled', checked)} />
            <Label className="text-ink">Status naar Companion-variabelen sturen</Label>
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
            Maak deze <strong>custom variables</strong> eerst aan in Companion (tabblad Variables). Gebruik daarna op een knop
            de feedback <em>Internal: Variable: Check value</em>, bijvoorbeeld <code className="font-mono">$(custom:{prefix}onair)</code> = 1 → rood.
            Zet in Companion onder Settings de HTTP API aan als die uit staat.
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
