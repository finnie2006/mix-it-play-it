import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw, Settings2, Upload } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { activeDecks, FaderDownAction, FaderStartLink, MAX_COLUMNS, MAX_ROWS, OutputAssignment, PlayoutSettings } from '@/lib/playout/model';
import { OutputDevice, listOutputDevices, outputs } from '@/services/playout/audioEngine';
import { playoutService } from '@/services/playout/playoutService';
import type { AnalysisProgress } from '@/services/playout/playoutService';
import type { ChannelNameMap } from '@/services/settingsService';
import { useToast } from '@/hooks/use-toast';
import { VoiceInputSelect } from './VoiceInputSelect';

const DEFAULT_DEVICE = 'default';
const FIELD = 'border-rule bg-raise text-ink';
const ITEM = 'text-ink hover:bg-raise-2';

type MultichannelSink = { name: string; description: string; channels: number };

/** Select values: "default", "dev:<deviceId>" or "pw:<offset>:<sink name>". */
const outputValue = (output: OutputAssignment) =>
  output.pipewire ? `pw:${output.pipewire.offset}:${output.pipewire.sink}` : output.deviceId ? `dev:${output.deviceId}` : DEFAULT_DEVICE;

const pairLabel = (description: string, offset: number) => `${description} · USB ${offset + 1}–${offset + 2}`;

const parseOutput = (value: string, sinks: MultichannelSink[], current: OutputAssignment): OutputAssignment => {
  if (value.startsWith('pw:')) {
    const [, offsetText, ...rest] = value.split(':');
    const sink = rest.join(':');
    const offset = Number(offsetText);
    const description = sinks.find(s => s.name === sink)?.description;
    const label = description ? pairLabel(description, offset) : current.pipewire?.label ?? sink;
    return { deviceId: '', channelOffset: 0, pipewire: { sink, offset, label } };
  }
  if (value.startsWith('dev:')) return { deviceId: value.slice(4), channelOffset: 0 };
  return { deviceId: '', channelOffset: 0 };
};

interface PlayoutSettingsDialogProps {
  settings: PlayoutSettings;
  maxChannels: number;
  channelNames: ChannelNameMap;
  analysis: AnalysisProgress;
}

const LOUDNESS_TARGETS: Array<[number, string]> = [
  [-23, '-23 LUFS (EBU R128 broadcast)'],
  [-20, '-20 LUFS'],
  [-18, '-18 LUFS (default)'],
  [-16, '-16 LUFS'],
  [-14, '-14 LUFS (streaming)'],
];

export const PlayoutSettingsDialog: React.FC<PlayoutSettingsDialogProps> = ({ settings, maxChannels, channelNames, analysis }) => {
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<OutputDevice[]>([]);
  const [sinks, setSinks] = useState<MultichannelSink[]>([]);
  const { toast } = useToast();

  const refresh = useCallback(async () => {
    const [deviceList, sinkList] = await Promise.all([
      listOutputDevices(true),
      window.electronAPI?.playout?.listMultichannelSinks().catch(() => []) ?? Promise.resolve([]),
    ]);
    return { deviceList, sinkList };
  }, []);

  useEffect(() => {
    if (!open) return;
    let current = true;
    refresh().then(({ deviceList, sinkList }) => {
      if (!current) return;
      setDevices(deviceList);
      setSinks(sinkList);
    });
    return () => {
      current = false;
    };
  }, [open, refresh]);

  const guard = (action: () => void) => {
    try {
      action();
    } catch (error) {
      toast({ title: 'Not changed', description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
    }
  };

  const common = { devices, sinks, maxChannels, channelNames };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="gap-2 border-rule bg-paper-2 text-ink hover:bg-raise hover:text-ink">
          <Settings2 size={16} /> Outputs & fader start
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto border-rule bg-paper-2 text-ink">
        <DialogHeader>
          <DialogTitle>Outputs & fader start</DialogTitle>
          <DialogDescription className="text-ink-2">
            Send each player to its own mixer channel (for example a USB return pair of the X-Air), then link that channel’s
            fader: opening it starts the player, closing it stops it.
          </DialogDescription>
        </DialogHeader>

        {sinks.length > 0 && (
          <p className="rounded-md border border-rule bg-info-soft px-3 py-2 text-sm text-ink-2">
            Multichannel interfaces are listed per channel pair ({sinks.map(s => `${s.description}, ${s.channels} channels`).join('; ')}).
            Pick for example “USB 9–10” and set that mixer channel’s source to USB 9/10.
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void refresh().then(({ deviceList, sinkList }) => { setDevices(deviceList); setSinks(sinkList); })}
            className="flex items-center gap-1 text-sm text-muted hover:text-ink"
          >
            <RefreshCw size={14} /> Refresh output devices
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-rule p-3">
          <div>
            <div className="font-semibold">Players</div>
            <p className="text-sm text-muted">A third player helps with back-to-back items, or a separate news/ID player.</p>
          </div>
          <div className="flex rounded-md border border-rule bg-raise p-0.5" role="radiogroup" aria-label="Number of players">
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

        <div className="flex items-center justify-between gap-3 rounded-md border border-rule p-3">
          <div className="min-w-0 flex-1">
            <div className="font-semibold">Fade out</div>
            <p className="text-sm text-muted">How long the Fade button on the players takes before the player stops.</p>
          </div>
          <Select value={String(settings.fadeOutSeconds)} onValueChange={value => playoutService.setFadeOutSeconds(Number(value))}>
            <SelectTrigger className={`${FIELD} w-28`} aria-label="Fade out time">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="border-rule bg-paper-2">
              {[...new Set([1, 2, 3, 5, 8, 10, settings.fadeOutSeconds])].sort((a, b) => a - b).map(seconds => (
                <SelectItem key={seconds} value={String(seconds)} className={ITEM}>{seconds} s</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-3 rounded-md border border-rule p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">Even loudness</div>
              <p className="text-sm text-muted">
                Every track is measured (EBU R128) and played at the same loudness. Quiet tracks are raised at most 6 dB and
                never past -1 dBFS peak.
              </p>
            </div>
            <Switch
              checked={settings.normalize.enabled}
              onCheckedChange={enabled => playoutService.setNormalize({ enabled })}
              aria-label="Even loudness"
            />
          </div>
          {settings.normalize.enabled && (
            <div className="flex items-center gap-3">
              <Label className="text-sm text-ink-2">Target</Label>
              <Select value={String(settings.normalize.target)} onValueChange={value => playoutService.setNormalize({ target: Number(value) })}>
                <SelectTrigger className={`${FIELD} w-64`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-rule bg-paper-2">
                  {(LOUDNESS_TARGETS.some(([t]) => t === settings.normalize.target)
                    ? LOUDNESS_TARGETS
                    : [...LOUDNESS_TARGETS, [settings.normalize.target, `${settings.normalize.target} LUFS`] as [number, string]]
                  ).map(([target, label]) => (
                    <SelectItem key={target} value={String(target)} className={ITEM}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        <div className="space-y-3 rounded-md border border-rule p-3">
          <div>
            <div className="font-semibold">Mix points</div>
            <p className="text-sm text-muted">
              Tracks are analysed in the background for cue in, intro, start next and cue out. Points you set in the mix
              editor always win. Stored in a file on this computer.
            </p>
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="auto-cues" className="text-sm text-ink">Use automatic mix points</Label>
            <Switch id="auto-cues" checked={settings.autoCues} onCheckedChange={enabled => playoutService.setAutoCues(enabled)} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="analyze-library" className="text-sm text-ink">Analyse the whole library (not only the playlist and carts)</Label>
            <Switch id="analyze-library" checked={settings.analyzeLibrary} onCheckedChange={enabled => playoutService.setAnalyzeLibrary(enabled)} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm text-muted">
              {analysis.running && analysis.total > 0
                ? `Analysing ${analysis.done} of ${analysis.total}…`
                : `${analysis.analysed} tracks analysed`}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 border-rule bg-raise text-ink hover:bg-raise-2 hover:text-ink"
                disabled={!window.electronAPI?.playout}
                onClick={async () => {
                  try {
                    if (await playoutService.exportData()) toast({ title: 'Mix points exported' });
                  } catch (error) {
                    toast({ title: 'Export failed', description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
                  }
                }}
              >
                <Download size={14} /> Export…
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 border-rule bg-raise text-ink hover:bg-raise-2 hover:text-ink"
                disabled={!window.electronAPI?.playout}
                onClick={async () => {
                  try {
                    const count = await playoutService.importData();
                    if (count !== null) toast({ title: 'Mix points imported', description: `${count} tracks with mix points.` });
                  } catch (error) {
                    toast({ title: 'Import failed', description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
                  }
                }}
              >
                <Upload size={14} /> Import…
              </Button>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          {activeDecks(settings).map(id => (
            <SourceSettings
              key={id}
              {...common}
              title={`Player ${id}`}
              output={settings.decks[id].output}
              link={settings.decks[id].faderStart}
              downActions={[
                ['stop', 'Stop (and load the next item)'],
                ['pause', 'Pause'],
                ['none', 'Keep playing'],
              ]}
              onOutput={output => guard(() => playoutService.updateDeckSettings(id, { output }))}
              onLink={faderStart => guard(() => playoutService.updateDeckSettings(id, { faderStart }))}
            />
          ))}

          <SourceSettings
            {...common}
            title="Cartwall"
            output={settings.cartwall.output}
            link={settings.cartwall.faderStart}
            startHint="Carts are fired by hand; the fader only stops them."
            downActions={[
              ['stop', 'Stop all carts'],
              ['none', 'Keep playing'],
            ]}
            onOutput={output => guard(() => playoutService.updateCartwallSettings({ output }))}
            onLink={faderStart => guard(() => playoutService.updateCartwallSettings({ faderStart }))}
          >
            <div className="grid grid-cols-2 gap-3 sm:max-w-xs">
              <NumberField
                label="Rows"
                value={settings.cartwall.rows}
                min={1}
                max={MAX_ROWS}
                onChange={rows => playoutService.updateCartwallSettings({ rows })}
              />
              <NumberField
                label="Columns"
                value={settings.cartwall.columns}
                min={1}
                max={MAX_COLUMNS}
                onChange={columns => playoutService.updateCartwallSettings({ columns })}
              />
            </div>
          </SourceSettings>

          <SourceSettings
            {...common}
            title="Preview (PFL)"
            description="Pre-listening in the library and the mix editor. Use headphones or a channel that is not on air."
            output={settings.preview}
            onOutput={output => guard(() => playoutService.updatePreviewOutput(output))}
          />

          <fieldset className="space-y-3 rounded-lg border border-rule p-4">
            <legend className="px-1 font-semibold">Voice track input</legend>
            <p className="-mt-2 text-xs text-muted">
              Where voice tracks are recorded from. A multichannel interface (XR18 on Linux) is listed per USB channel: pick the
              channel your microphone comes in on.
            </p>
            <VoiceInputSelect value={settings.voiceInput} onChange={input => playoutService.setVoiceInput(input)} />
          </fieldset>
        </div>
      </DialogContent>
    </Dialog>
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
  // Opening the device tells how many channels the browser can address on it
  // (more than two on Windows/macOS multichannel drivers; on Linux pairs come from PipeWire instead)
  const channelCount = useMemo(() => {
    if (output.pipewire) return 2;
    try {
      return outputs.channelCount(output.deviceId);
    } catch {
      return 2;
    }
  }, [output.deviceId, output.pipewire]);

  const pairs = Array.from({ length: Math.floor(channelCount / 2) }, (_, i) => i * 2);
  const value = outputValue(output);
  const knownDevice = !output.deviceId || devices.some(d => d.deviceId === output.deviceId);
  const knownPair = !output.pipewire || sinks.some(s => s.name === output.pipewire!.sink);
  const channelLabel = (channel: number) => (channelNames[channel] ? `Ch ${channel} · ${channelNames[channel]}` : `Ch ${channel}`);

  return (
    <fieldset className="space-y-4 rounded-lg border border-rule p-4">
      <legend className="px-1 font-semibold">{title}</legend>
      {description && <p className="-mt-2 text-xs text-muted">{description}</p>}

      <div className={`grid gap-3 ${pairs.length > 1 ? 'sm:grid-cols-[1fr_12rem]' : ''}`}>
        <div className="space-y-1.5">
          <Label>Output</Label>
          <Select value={value} onValueChange={v => onOutput(parseOutput(v, sinks, output))}>
            <SelectTrigger className={FIELD}><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-80 border-rule bg-raise">
              <SelectItem value={DEFAULT_DEVICE} className={ITEM}>System default</SelectItem>
              {!knownDevice && <SelectItem value={value} className={ITEM}>Saved device (not connected)</SelectItem>}
              {output.pipewire && !knownPair && (
                <SelectItem value={value} className={ITEM}>{output.pipewire.label} (not connected)</SelectItem>
              )}
              {sinks.map(sink => (
                <SelectGroup key={sink.name}>
                  <SelectLabel className="text-xs text-muted">{sink.description} · per channel pair</SelectLabel>
                  {Array.from({ length: Math.floor(sink.channels / 2) }, (_, i) => i * 2).map(offset => (
                    <SelectItem key={offset} value={`pw:${offset}:${sink.name}`} className={ITEM}>
                      {pairLabel(sink.description, offset)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
              <SelectGroup>
                {sinks.length > 0 && <SelectLabel className="text-xs text-muted">Whole devices</SelectLabel>}
                {devices.map(d => (
                  <SelectItem key={d.deviceId} value={`dev:${d.deviceId}`} className={ITEM}>{d.label}</SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        {pairs.length > 1 && (
          <div className="space-y-1.5">
            <Label>Channels</Label>
            <Select
              value={String(Math.min(output.channelOffset, pairs[pairs.length - 1] ?? 0))}
              onValueChange={v => onOutput({ ...output, channelOffset: Number(v) })}
            >
              <SelectTrigger className={FIELD}><SelectValue /></SelectTrigger>
              <SelectContent className="border-rule bg-raise">
                {pairs.map(offset => (
                  <SelectItem key={offset} value={String(offset)} className={ITEM}>{`${offset + 1}–${offset + 2}`}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {link && onLink && (
        <div className="space-y-3 border-t border-rule pt-3">
          <label className="flex items-center gap-2 text-sm font-medium">
            <Switch checked={link.enabled} onCheckedChange={enabled => onLink({ enabled })} />
            Fader start
          </label>
          {startHint && <p className="text-xs text-muted">{startHint}</p>}

          {link.enabled && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Mixer channel</Label>
                <Select value={String(link.channel)} onValueChange={v => onLink({ channel: Number(v), channelName: channelNames[Number(v)] })}>
                  <SelectTrigger className={FIELD}><SelectValue /></SelectTrigger>
                  <SelectContent className="border-rule bg-raise">
                    {Array.from({ length: maxChannels }, (_, i) => i + 1).map(channel => (
                      <SelectItem key={channel} value={String(channel)} className={ITEM}>{channelLabel(channel)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <label className="flex items-center gap-2 text-xs text-ink-2">
                  <Switch
                    checked={link.followChannelName}
                    onCheckedChange={followChannelName => onLink({ followChannelName, channelName: channelNames[link.channel] })}
                    disabled={!channelNames[link.channel]}
                  />
                  Follow the name{link.followChannelName && link.channelName ? ` “${link.channelName}”` : ''} when channels move
                </label>
              </div>
              <div className="space-y-1.5">
                <Label>When the fader closes</Label>
                <Select value={link.onFaderDown} onValueChange={(v: FaderDownAction) => onLink({ onFaderDown: v })}>
                  <SelectTrigger className={FIELD}><SelectValue /></SelectTrigger>
                  <SelectContent className="border-rule bg-raise">
                    {downActions.map(([action, text]) => (
                      <SelectItem key={action} value={action} className={ITEM}>{text}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <NumberField
                label="Open at (fader %)"
                value={link.startThreshold}
                min={1}
                max={100}
                onChange={startThreshold => onLink({ startThreshold, stopThreshold: Math.min(link.stopThreshold, startThreshold) })}
              />
              <NumberField
                label="Closed below (fader %)"
                value={link.stopThreshold}
                min={0}
                max={link.startThreshold}
                onChange={stopThreshold => onLink({ stopThreshold })}
              />
              <label className="flex items-center gap-2 text-xs text-ink-2 sm:col-span-2">
                <Switch checked={link.listenToMute} onCheckedChange={listenToMute => onLink({ listenToMute })} />
                Mute button works as start/stop (channel on = start while the fader is open, mute = the action above;
                e.g. START/STOP in the Mixing Station layout). A muted channel counts as closed.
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
