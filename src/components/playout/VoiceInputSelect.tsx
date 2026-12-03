import React, { useEffect, useState } from 'react';
import { NativeSelect } from '@/components/ui/native-select';
import type { VoiceInput } from '@/lib/playout/model';
import { useT } from '@/i18n/useT';

const DEFAULT = 'default';
const NONE = 'none';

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
  /** Null: no input (only offered with noneLabel). */
  value: VoiceInput | null;
  onChange: (input: VoiceInput | null) => void;
  /** Offers a choice for no input at all, under this name. */
  noneLabel?: string;
  disabled?: boolean;
  className?: string;
  /** Read out instead of the voice track label. */
  label?: string;
}

/** Where voice tracks are recorded from, chosen like the players' outputs. */
export const VoiceInputSelect: React.FC<VoiceInputSelectProps> = ({ value, onChange, disabled, className = '', label, noneLabel }) => {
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

  const selected = value ? inputValue(value) : NONE;
  const known = selected === NONE || selected === DEFAULT
    || devices.some(d => `dev:${d.deviceId}` === selected)
    || sources.some(s => selected.startsWith('pw:') && selected.endsWith(`:${s.name}`));

  const change = (next: string) => {
    if (next === NONE) {
      if (noneLabel !== undefined) onChange(null);
    } else if (next.startsWith('pw:')) {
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
    <NativeSelect value={selected} onChange={event => change(event.target.value)} disabled={disabled} className={className} aria-label={label ?? t('ui.voiceTrackInput')}>
        {noneLabel !== undefined && <option value={NONE}>{noneLabel}</option>}
        <option value={DEFAULT}>{t('voiceInput.systemDefaultInput')}</option>
        {!known && (
          <option value={selected}>
            {value?.pipewire?.label ?? t('voiceInput.savedInput')}{' '}{t('voiceInput.notFound')}
          </option>
        )}
        {devices.length > 0 && (
          <optgroup label={t('voiceInput.inputs')}>
            {devices.map((device, i) => (
              <option key={device.deviceId} value={`dev:${device.deviceId}`}>
                {device.label || t('voiceInput.input', { i: i + 1 })}
              </option>
            ))}
          </optgroup>
        )}
        {sources.map(source => (
          <optgroup key={source.name} label={t('voiceInput.perChannel', { description: source.description })}>
            {Array.from({ length: source.channels }, (_, channel) => (
              <option key={channel} value={`pw:${channel}:${source.name}`}>
                {channelLabel(source.description, channel)}
              </option>
            ))}
          </optgroup>
        ))}
    </NativeSelect>
  );
};
