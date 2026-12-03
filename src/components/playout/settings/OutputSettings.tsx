import React, { useState } from 'react';
import { Download, RefreshCw, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { NativeSelect } from '@/components/ui/native-select';
import { activeDecks, FaderDownAction, FaderStartLink, MAX_COLUMNS, MAX_ROWS, OutputAssignment, PlayoutSettings } from '@/lib/playout/model';
import type { OutputDevice } from '@/services/playout/audioEngine';
import { MultichannelSink, useOutputDevices } from '@/hooks/useOutputDevices';
import { playoutService } from '@/services/playout/playoutService';
import type { AnalysisProgress } from '@/services/playout/playoutService';
import type { ChannelNameMap } from '@/services/settingsService';
import { OutputSelect } from '../OutputSelect';
import { VoiceInputSelect } from '../VoiceInputSelect';
import type { Notify } from './notice';
import { useT } from '@/i18n/useT';
import { usePlayoutOnly } from '@/services/appModeService';
import type { MessageKey } from '@/i18n/i18n';

const FIELD = 'border-rule bg-raise text-ink';

interface OutputSettingsProps {
  settings: PlayoutSettings;
  maxChannels: number;
  channelNames: ChannelNameMap;
  notify: Notify;
}

const LOUDNESS_TARGETS = [-23, -20, -18, -16, -14];
/** Targets with something to say about them. */
const LOUDNESS_LABELS: Partial<Record<number, MessageKey>> = {
  [-23]: 'outputs.23LufsEbuR128Broadcast',
  [-18]: 'outputs.18LufsDefault',
  [-14]: 'outputs.14LufsStreaming',
};

/** Where every player, the cartwall and the pre-listen play, and the faders that start them. */
export const OutputSettings: React.FC<OutputSettingsProps> = ({ settings, maxChannels, channelNames, notify }) => {
  const t = useT();
  const playoutOnly = usePlayoutOnly();
  const { devices, sinks, refresh } = useOutputDevices(true);

  const guard = (action: () => void) => {
    try {
      action();
    } catch (error) {
      notify({ title: t('outputs.notChanged'), description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
    }
  };

  const common = { devices, sinks, maxChannels, channelNames };

  return (
    <>
      <p className="text-sm text-ink-2">{t(playoutOnly ? 'outputs.outputsOnlyHelp' : 'outputs.sendEachPlayerToIts')}</p>

      {sinks.length > 0 && (
        <p className="rounded-md border border-rule bg-info-soft px-3 py-2 text-sm text-ink-2">
          {t('outputs.multichannelInterfacesAreListedPer')}{sinks.map(s => t('outputs.sinkChannels', { name: s.description, count: s.channels })).join('; ')}{t('outputs.pickForExampleUsb9')}
        </p>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void refresh()}
          className="flex items-center gap-1 text-sm text-muted hover:text-ink"
        >
          <RefreshCw size={14} />{' '}{t('outputs.refreshOutputDevices')}
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-rule p-3">
        <div>
          <div className="font-semibold">{t('ui.players')}</div>
          <p className="text-sm text-muted">{t('outputs.aThirdPlayerHelpsWith')}</p>
        </div>
        <div className="flex rounded-md border border-rule bg-raise p-0.5" role="radiogroup" aria-label={t('outputs.numberOfPlayers')}>
          {([2, 3] as const).map(count => (
            <button
              key={count}
              type="button"
              role="radio"
              aria-checked={settings.deckCount === count}
              onClick={() => guard(() => playoutService.setDeckCount(count))}
              className={`rounded px-3 py-1 text-sm ${settings.deckCount === count ? 'bg-primary text-on-fill' : 'text-ink-2 hover:text-ink'}`}
            >
              {count === 2 ? 'A + B' : 'A + B + C'}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-4">
        {activeDecks(settings).map(id => (
          <SourceSettings
            key={id}
            {...common}
            title={t('outputs.player', { id })}
            output={settings.decks[id].output}
            link={playoutOnly ? undefined : settings.decks[id].faderStart}
            downActions={[
              ['stop', t('outputs.stopAndLoadTheNext')],
              ['pause', t('outputs.pause')],
              ['none', t('outputs.keepPlaying')],
            ]}
            onOutput={output => guard(() => playoutService.updateDeckSettings(id, { output }))}
            onLink={faderStart => guard(() => playoutService.updateDeckSettings(id, { faderStart }))}
          />
        ))}

        <SourceSettings
          {...common}
          title="Cartwall"
          output={settings.cartwall.output}
          link={playoutOnly ? undefined : settings.cartwall.faderStart}
          startHint={t('outputs.cartsAreFiredByHand')}
          downActions={[
            ['stop', t('outputs.stopAllCarts')],
            ['none', t('outputs.keepPlaying')],
          ]}
          onOutput={output => guard(() => playoutService.updateCartwallSettings({ output }))}
          onLink={faderStart => guard(() => playoutService.updateCartwallSettings({ faderStart }))}
        >
          <div className="grid grid-cols-2 gap-3 sm:max-w-xs">
            <NumberField
              label={t('outputs.rows')}
              value={settings.cartwall.rows}
              min={1}
              max={MAX_ROWS}
              onChange={rows => playoutService.updateCartwallSettings({ rows })}
            />
            <NumberField
              label={t('outputs.columns')}
              value={settings.cartwall.columns}
              min={1}
              max={MAX_COLUMNS}
              onChange={columns => playoutService.updateCartwallSettings({ columns })}
            />
          </div>
        </SourceSettings>

        <SourceSettings
          {...common}
          title={t('outputs.previewPfl')}
          description={t('outputs.preListeningInTheLibrary')}
          output={settings.preview}
          onOutput={output => guard(() => playoutService.updatePreviewOutput(output))}
        />

        <fieldset className="space-y-3 rounded-lg border border-rule p-4">
          <legend className="px-1 font-semibold">{t('ui.voiceTrackInput')}</legend>
          <p className="-mt-2 text-xs text-muted">
            {t('outputs.whereVoiceTracksAreRecorded')}
          </p>
          <VoiceInputSelect value={settings.voiceInput} onChange={input => input && playoutService.setVoiceInput(input)} />
        </fieldset>
      </div>
    </>
  );
};

/** How tracks sound and follow each other: fade, loudness and mix points. */
export const SoundSettings: React.FC<{ settings: PlayoutSettings; analysis: AnalysisProgress; notify: Notify }> = ({ settings, analysis, notify }) => {
  const t = useT();
  return (
    <>
      <div className="flex items-center justify-between gap-3 rounded-md border border-rule p-3">
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{t('outputs.fadeOut')}</div>
          <p className="text-sm text-muted">{t('outputs.howLongTheFadeButton')}</p>
        </div>
        <NativeSelect value={String(settings.fadeOutSeconds)} onChange={({ target: { value } }) => playoutService.setFadeOutSeconds(Number(value))} className="w-28" aria-label={t('outputs.fadeOutTime')}>
          {[...new Set([1, 2, 3, 5, 8, 10, settings.fadeOutSeconds])].sort((a, b) => a - b).map(seconds => (
            <option key={seconds} value={String(seconds)}>{seconds} s</option>
          ))}
        </NativeSelect>
      </div>

      <div className="space-y-3 rounded-md border border-rule p-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{t('outputs.evenLoudness')}</div>
            <p className="text-sm text-muted">
              {t('outputs.everyTrackIsMeasuredEbu')}
            </p>
          </div>
          <Switch
            checked={settings.normalize.enabled}
            onCheckedChange={enabled => playoutService.setNormalize({ enabled })}
            aria-label={t('outputs.evenLoudness')}
          />
        </div>
        {settings.normalize.enabled && (
          <div className="flex items-center gap-3">
            <Label className="text-sm text-ink-2">{t('outputs.target')}</Label>
            <NativeSelect value={String(settings.normalize.target)} onChange={({ target: { value } }) => playoutService.setNormalize({ target: Number(value) })} className="w-64">
              {[...new Set([...LOUDNESS_TARGETS, settings.normalize.target])].map(target => (
                <option key={target} value={String(target)}>
                  {LOUDNESS_LABELS[target] ? t(LOUDNESS_LABELS[target]) : `${target} LUFS`}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
      </div>

      <div className="space-y-3 rounded-md border border-rule p-3">
        <div>
          <div className="font-semibold">{t('outputs.mixPoints')}</div>
          <p className="text-sm text-muted">
            {t('outputs.tracksAreAnalysedInThe')}
          </p>
        </div>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="auto-cues" className="text-sm text-ink">{t('outputs.useAutomaticMixPoints')}</Label>
          <Switch id="auto-cues" checked={settings.autoCues} onCheckedChange={enabled => playoutService.setAutoCues(enabled)} />
        </div>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="analyze-library" className="text-sm text-ink">{t('outputs.analyseTheWholeLibraryNot')}</Label>
          <Switch id="analyze-library" checked={settings.analyzeLibrary} onCheckedChange={enabled => playoutService.setAnalyzeLibrary(enabled)} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-muted">
            {analysis.running && analysis.total > 0
              ? t('outputs.analysingOf', { done: analysis.done, total: analysis.total })
              : t('outputs.tracksAnalysed', { analysed: analysis.analysed })}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 border-rule bg-raise text-ink hover:bg-raise-2 hover:text-ink"
              disabled={!window.electronAPI?.playout}
              onClick={async () => {
                try {
                  if (await playoutService.exportData()) notify({ title: t('outputs.mixPointsExported') });
                } catch (error) {
                  notify({ title: t('outputs.exportFailed'), description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
                }
              }}
            >
              <Download size={14} />{' '}{t('outputs.export')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 border-rule bg-raise text-ink hover:bg-raise-2 hover:text-ink"
              disabled={!window.electronAPI?.playout}
              onClick={async () => {
                try {
                  const count = await playoutService.importData();
                  if (count !== null) notify({ title: t('outputs.mixPointsImported'), description: t('outputs.tracksWithMixPoints', { count }) });
                } catch (error) {
                  notify({ title: t('outputs.importFailed'), description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
                }
              }}
            >
              <Upload size={14} />{' '}{t('outputs.import')}
            </Button>
          </div>
        </div>
      </div>
    </>
  );
};

interface SourceSettingsProps {
  title: string;
  description?: string;
  output: OutputAssignment;
  link?: FaderStartLink;
  devices: OutputDevice[];
  sinks: MultichannelSink[];
  maxChannels: number;
  channelNames: ChannelNameMap;
  downActions?: Array<[FaderDownAction, string]>;
  startHint?: string;
  onOutput: (output: OutputAssignment) => void;
  onLink?: (link: Partial<FaderStartLink>) => void;
  children?: React.ReactNode;
}

const SourceSettings: React.FC<SourceSettingsProps> = ({
  title, description, output, link, devices, sinks, maxChannels, channelNames, downActions = [], startHint, onOutput, onLink, children,
}) => {
  const t = useT();
  const channelLabel = (channel: number) => (channelNames[channel] ? t('outputs.ch', { channel, value: channelNames[channel] }) : `Ch ${channel}`);

  return (
    <fieldset className="space-y-4 rounded-lg border border-rule p-4">
      <legend className="px-1 font-semibold">{title}</legend>
      {description && <p className="-mt-2 text-xs text-muted">{description}</p>}

      <OutputSelect output={output} devices={devices} sinks={sinks} onOutput={onOutput} />

      {link && onLink && (
        <div className="space-y-3 border-t border-rule pt-3">
          <label className="flex items-center gap-2 text-sm font-medium">
            <Switch checked={link.enabled} onCheckedChange={enabled => onLink({ enabled })} />
            {t('outputs.faderStart')}
          </label>
          {startHint && <p className="text-xs text-muted">{startHint}</p>}

          {link.enabled && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>{t('outputs.mixerChannel')}</Label>
                <NativeSelect value={String(link.channel)} onChange={({ target: { value: v } }) => onLink({ channel: Number(v), channelName: channelNames[Number(v)] })}>
                  {Array.from({ length: maxChannels }, (_, i) => i + 1).map(channel => (
                    <option key={channel} value={String(channel)}>{channelLabel(channel)}</option>
                  ))}
                </NativeSelect>
                <label className="flex items-center gap-2 text-xs text-ink-2">
                  <Switch
                    checked={link.followChannelName}
                    onCheckedChange={followChannelName => onLink({ followChannelName, channelName: channelNames[link.channel] })}
                    disabled={!channelNames[link.channel]}
                  />
                  {t('outputs.followTheName')}{link.followChannelName && link.channelName ? ` “${link.channelName}”` : ''}{' '}{t('outputs.whenChannelsMove')}
                </label>
              </div>
              <div className="space-y-1.5">
                <Label>{t('outputs.whenTheFaderCloses')}</Label>
                <NativeSelect value={link.onFaderDown} onChange={({ target: { value: v } }) => onLink({ onFaderDown: v as FaderDownAction })}>
                  {downActions.map(([action, text]) => (
                    <option key={action} value={action}>{text}</option>
                  ))}
                </NativeSelect>
              </div>
              <NumberField
                label={t('outputs.openAtFader')}
                value={link.startThreshold}
                min={1}
                max={100}
                onChange={startThreshold => onLink({ startThreshold, stopThreshold: Math.min(link.stopThreshold, startThreshold) })}
              />
              <NumberField
                label={t('outputs.closedBelowFader')}
                value={link.stopThreshold}
                min={0}
                max={link.startThreshold}
                onChange={stopThreshold => onLink({ stopThreshold })}
              />
              <label className="flex items-center gap-2 text-xs text-ink-2 sm:col-span-2">
                <Switch checked={link.listenToMute} onCheckedChange={listenToMute => onLink({ listenToMute })} />
                {t('outputs.muteButtonWorksAsStart')}
              </label>
            </div>
          )}
        </div>
      )}

      {children}
    </fieldset>
  );
};

const NumberField: React.FC<{ label: string; value: number; min: number; max: number; onChange: (value: number) => void }> = ({
  label, value, min, max, onChange,
}) => {
  const [text, setText] = useState(String(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setText(String(value));
  }
  const commit = () => {
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) {
      setText(String(value));
      return;
    }
    const clamped = Math.min(max, Math.max(min, Math.round(parsed)));
    setText(String(clamped));
    if (clamped !== value) onChange(clamped);
  };
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={text}
        onChange={e => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={e => e.key === 'Enter' && commit()}
        className={`${FIELD} font-mono`}
      />
    </div>
  );
};
