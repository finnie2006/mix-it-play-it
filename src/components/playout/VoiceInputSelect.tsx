import React, { useEffect, useState } from 'react';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { VoiceInput } from '@/lib/playout/model';
import { useT } from '@/i18n/useT';

const ITEM = 'text-ink hover:bg-raise-2';
const DEFAULT = 'default';

type MultichannelSource = { name: string; description: string; channels: number };

/** Select values: "default", "dev:<deviceId>" or "pw:<channel>:<source name>". */
const inputValue = (input: VoiceInput) =>
  input.pipewire ? `pw:${input.pipewire.channel}:${input.pipewire.source}` : input.deviceId ? `dev:${input.deviceId}` : DEFAULT;

const channelLabel = (description: string, channel: number) => `${description} · USB ${channel + 1}`;

/** Input devices plus every channel of multichannel PipeWire inputs. Names need a one-time permission. */
const listInputs = async (): Promise<{ devices: MediaDeviceInfo[]; sources: MultichannelSource[] }> => {
  let devices: MediaDeviceInfo[] = [];
  if (navigator.mediaDevices?.enumerateDevices) {
    devices = await navigator.mediaDevices.enumerateDevices();
    if (devices.some(d => d.kind === 'audioinput' && !d.label)) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach(t => t.stop());
        devices = await navigator.mediaDevices.enumerateDevices();
      } catch {
        // Listed without names
      }
    }
  }
  const native = await window.electronAPI?.nativeAudio?.listSources().catch(() => []) ?? [];
  return {
    devices: devices.filter(d => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications'),
    // Stereo inputs are in the device list already; a multichannel interface is listed per channel
    sources: native.filter(s => s.kind === 'input' && s.channels > 2),
  };
};

interface VoiceInputSelectProps {
  value: VoiceInput;
  onChange: (input: VoiceInput) => void;
  disabled?: boolean;
  className?: string;
}

/** Where voice tracks are recorded from, chosen like the players' outputs. */
export const VoiceInputSelect: React.FC<VoiceInputSelectProps> = ({ value, onChange, disabled, className = '' }) => {
  const t = useT();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [sources, setSources] = useState<MultichannelSource[]>([]);

  useEffect(() => {
    let current = true;
    void listInputs().then(list => {
      if (!current) return;
      setDevices(list.devices);
      setSources(list.sources);
    });
    return () => {
      current = false;
    };
  }, []);

  const selected = inputValue(value);
  const known = selected === DEFAULT
    || devices.some(d => `dev:${d.deviceId}` === selected)
    || sources.some(s => selected.startsWith('pw:') && selected.endsWith(`:${s.name}`));

  const change = (next: string) => {
    if (next.startsWith('pw:')) {
      const [, channelText, ...rest] = next.split(':');
      const source = rest.join(':');
      const channel = Number(channelText);
      const description = sources.find(s => s.name === source)?.description ?? source;
      onChange({ deviceId: '', pipewire: { source, channel, label: channelLabel(description, channel) } });
    } else if (next.startsWith('dev:')) {
      onChange({ deviceId: next.slice(4) });
    } else {
      onChange({ deviceId: '' });
    }
  };

  return (
    <Select value={selected} onValueChange={change} disabled={disabled}>
      <SelectTrigger className={`border-rule bg-raise text-ink ${className}`} aria-label={t('ui.voiceTrackInput')}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-80 border-rule bg-paper-2">
        <SelectItem value={DEFAULT} className={ITEM}>{t('voiceInput.systemDefaultInput')}</SelectItem>
        {!known && (
          <SelectItem value={selected} className={ITEM}>
            {value.pipewire?.label ?? t('voiceInput.savedInput')}{' '}{t('voiceInput.notFound')}
          </SelectItem>
        )}
        {devices.length > 0 && (
          <SelectGroup>
            <SelectLabel className="text-muted">{t('voiceInput.inputs')}</SelectLabel>
            {devices.map((device, i) => (
              <SelectItem key={device.deviceId} value={`dev:${device.deviceId}`} className={ITEM}>
                {device.label || t('voiceInput.input', { i: i + 1 })}
              </SelectItem>
            ))}
          </SelectGroup>
        )}
        {sources.map(source => (
          <SelectGroup key={source.name}>
            <SelectLabel className="text-muted">{t('voiceInput.perChannel', { description: source.description })}</SelectLabel>
            {Array.from({ length: source.channels }, (_, channel) => (
              <SelectItem key={channel} value={`pw:${channel}:${source.name}`} className={ITEM}>
                {channelLabel(source.description, channel)}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
};
