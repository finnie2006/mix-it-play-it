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
import { useT } from '@/i18n/useT';
import type { MessageKey } from '@/i18n/i18n';

const DEFAULTS: CompanionSettings = { enabled: false, host: '127.0.0.1', port: 8000, prefix: 'xair_' };

const VARIABLES: Array<[string, MessageKey]> = [
  ['onair', 'companion.1WhileAMicrophoneIs'],
  ['speakers_muted', 'companion.1WhileTheStudioSpeakers'],
  ['silence', 'companion.1WhileTheSilenceAlarm'],
  ['mixer', 'companion.1WhileTheMixerIs'],
  ['scene', 'companion.nameOfTheCurrentScene'],
  ['scene_number', 'companion.numberOfTheCurrentScene'],
  ['mutegroup_1', 'companion.varMuteGroup'],
];

/** The built-in playout's variables; for players B and C and the other carts the same with their letter or number. */
const PLAYOUT_VARIABLES: Array<[string, MessageKey]> = [
  ['automation', 'companion.varAutomation'],
  ['next', 'companion.varNext'],
  ['deck_a_status', 'companion.varDeckStatus'],
  ['deck_a_title', 'companion.varDeckTitle'],
  ['deck_a_artist', 'companion.varDeckArtist'],
  ['deck_a_remaining', 'companion.varDeckRemaining'],
  ['cart_1', 'companion.varCart'],
  ['cart_1_title', 'companion.varCartTitle'],
  ['cart_1_remaining', 'companion.varCartRemaining'],
];

const ENDPOINTS: Array<[string, string, MessageKey]> = [
  ['POST', '/api/scene/3/load', 'companion.loadMixerScene3'],
  ['POST', '/api/mutegroup/1/toggle', 'companion.muteGroupToggle'],
  ['POST', '/api/radio/command?command=PLAYER%201-1%20START', 'companion.sendACommandToThe'],
  ['GET', '/api/status', 'companion.currentStateAsJson'],
  ['GET', '/api/scenes', 'companion.namedScenesAsJson'],
];

/** Buttons for the built-in playout (players a, b, c; carts by their number on the cartwall). */
const PLAYOUT_ENDPOINTS: Array<[string, string, MessageKey]> = [
  ['POST', '/api/playout/deck/a/toggle', 'companion.playoutDeck'],
  ['POST', '/api/playout/next', 'companion.playoutNext'],
  ['POST', '/api/playout/cart/1', 'companion.playoutCart'],
  ['POST', '/api/playout/carts/stop', 'companion.playoutStopCarts'],
  ['POST', '/api/playout/automation/toggle', 'companion.playoutAutomation'],
  ['GET', '/api/playout', 'companion.playoutState'],
];

const EndpointList: React.FC<{ endpoints: Array<[string, string, MessageKey]> }> = ({ endpoints }) => {
  const t = useT();
  return (
    <ul className="space-y-1">
      {endpoints.map(([method, path, meaning]) => (
        <li key={path} className="grid gap-1 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-3">
          <code className="rounded bg-raise px-2 py-1 font-mono text-xs text-ink break-all">
            <span className="text-muted">{method}</span> {path}
          </code>
          <span className="text-xs text-muted">{t(meaning)}</span>
        </li>
      ))}
    </ul>
  );
};

const Code: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <code className="block rounded bg-raise px-2 py-1 font-mono text-xs text-ink break-all">{children}</code>
);

export const CompanionConfig: React.FC = () => {
  const t = useT();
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
      title: t('companion.companionSettingsSaved'),
      description: saved.enabled ? t('companion.sendingVariablesTo', { host: saved.host, port: saved.port }) : t('companion.variablesAreNoLongerSent'),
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
          {t('companion.letStreamDeckButtonsLoad')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-ink">{t('companion.1ButtonsThisApp')}</h3>
          <p className="text-sm text-ink-2">
            {t('companion.inCompanionAddAConnection')}{' '}<strong>Generic: HTTP Requests</strong>{t('companion.thenGiveEachButtonAn')}
          </p>
          <EndpointList endpoints={ENDPOINTS} />
          <p className="text-xs text-muted">
            <code>/api/radio/command</code>{' '}{t('companion.forwardsTheCommandToThe')}
          </p>
          <h4 className="pt-1 text-sm font-medium text-ink">{t('companion.playoutButtons')}</h4>
          <EndpointList endpoints={PLAYOUT_ENDPOINTS} />
          <p className="text-xs text-muted">{t('companion.playoutButtonsHint')}</p>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-2 rounded border border-rule p-3">
              <p className="text-sm font-medium text-ink">{t('companion.companionOnThisComputer')}</p>
              <p className="text-xs text-ink-2">{t('companion.baseUrlInTheConnection')}</p>
              <Code>http://127.0.0.1:{port}</Code>
              <p className="text-xs text-muted">{t('companion.noTokenNeededTheBridge')}</p>
            </div>

            <div className="space-y-2 rounded border border-rule p-3">
              <p className="text-sm font-medium text-ink">{t('companion.companionOnAnotherComputer')}</p>
              {!remoteOpen ? (
                <p className="text-xs text-warn">
                  {t('companion.firstTurnOn')}{' '}<strong>{t('companion.advancedNetworkAccess')}</strong>{' '}{t('companion.andSaveItGeneratesThe')}
                </p>
              ) : (
                <>
                  <p className="text-xs text-ink-2">{t('companion.baseUrlInTheConnection')}</p>
                  <Code>http://{remoteAddress}:{port}</Code>
                </>
              )}
              <p className="text-xs text-ink-2">
                {t('companion.copyTheTokenFrom')}{' '}<strong>{t('companion.advancedNetworkAccess')}</strong>{' '}{t('companion.andAddItToEvery')}
              </p>
              <p className="text-xs text-muted">{t('companion.aInTheActions')}{' '}<em>{t('companion.headerInput')}</em>{' '}{t('companion.fieldJson')}</p>
              <Code>{'{"X-Bridge-Token": "<token>"}'}</Code>
              <p className="text-xs text-muted">{t('companion.bOrAtTheEnd')}</p>
              <Code>/api/scene/3/load?token=&lt;token&gt;</Code>
              <p className="text-xs text-muted">
                {t('companion.withoutAValidTokenThe')}{' '}<code>403 Forbidden</code>.
              </p>
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-ink">{t('companion.2ThisAppButtonColours')}</h3>
          <div className="flex items-center space-x-2">
            <Switch checked={config.enabled} onCheckedChange={checked => update('enabled', checked)} />
            <Label className="text-ink">{t('companion.sendStatusToCompanionVariables')}</Label>
          </div>
          {config.enabled && (
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label className="text-ink">{t('companion.companionHost')}</Label>
                <Input value={config.host} onChange={e => update('host', e.target.value)} placeholder="127.0.0.1" className="bg-raise border-rule text-ink" />
              </div>
              <div className="space-y-2">
                <Label className="text-ink">{t('ui.port')}</Label>
                <Input type="number" value={config.port} onChange={e => update('port', parseInt(e.target.value, 10))} placeholder="8000" className="bg-raise border-rule text-ink" />
              </div>
              <div className="space-y-2">
                <Label className="text-ink">{t('companion.prefix')}</Label>
                <Input value={config.prefix} onChange={e => update('prefix', e.target.value)} placeholder="xair_" className="bg-raise border-rule text-ink font-mono" />
              </div>
            </div>
          )}
          <p className="text-sm text-ink-2">
            {t('companion.thisDirectionTalksToCompanions')}{' '}<strong>{t('companion.customVariables')}</strong>{' '}{t('companion.firstVariablesTabThenAdd')}{' '}<em>Internal: Variable: Check value</em>{t('companion.forExample')}{' '}
            <code className="font-mono">$(custom:{prefix}onair)</code>{' '}{t('companion.1Red')}
          </p>
          <ul className="space-y-1 text-xs">
            {VARIABLES.map(([name, meaning]) => (
              <li key={name} className="flex gap-3">
                <code className="w-40 shrink-0 font-mono text-ink">{prefix}{name}</code>
                <span className="text-ink-2">{t(meaning)}</span>
              </li>
            ))}
          </ul>
          <h4 className="pt-1 text-sm font-medium text-ink">{t('companion.playoutVariables')}</h4>
          <ul className="space-y-1 text-xs">
            {PLAYOUT_VARIABLES.map(([name, meaning]) => (
              <li key={name} className="flex gap-3">
                <code className="w-40 shrink-0 font-mono text-ink">{prefix}{name}</code>
                <span className="text-ink-2">{t(meaning)}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">
            {t('companion.playoutVariablesHint')}{' '}
            <code className="font-mono">$(custom:{prefix}deck_a_status) == 'playing'</code>{' '}{t('companion.1Red')}
          </p>
        </section>

        <Button onClick={handleSave} className="w-full bg-primary hover:bg-primary/85">
          <Settings size={16} className="mr-2" />
          {t('ui.saveConfiguration')}
        </Button>
      </CardContent>
    </Card>
  );
};
