import React, { useMemo } from 'react';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { DEFAULT_DEVICE, MultichannelSink, outputValue, pairLabel, parseOutput } from '@/hooks/useOutputDevices';
import type { OutputAssignment } from '@/lib/playout/model';
import { OutputDevice, outputs } from '@/services/playout/audioEngine';
import { useT } from '@/i18n/useT';

interface OutputSelectProps {
  output: OutputAssignment;
  devices: OutputDevice[];
  sinks: MultichannelSink[];
  onOutput: (output: OutputAssignment) => void;
}

/** Where a player plays: a device, and on a multichannel one the channel pair. */
export const OutputSelect: React.FC<OutputSelectProps> = ({ output, devices, sinks, onOutput }) => {
  const t = useT();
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

  return (
    <div className={`grid gap-3 ${pairs.length > 1 ? 'sm:grid-cols-[1fr_12rem]' : ''}`}>
      <div className="space-y-1.5">
        <Label>{t('ui.output')}</Label>
        <NativeSelect value={value} onChange={({ target: { value: v } }) => onOutput(parseOutput(v, sinks, output))}>
          <option value={DEFAULT_DEVICE}>{t('output.systemDefault')}</option>
          {!knownDevice && <option value={value}>{t('output.savedDeviceNotConnected')}</option>}
          {output.pipewire && !knownPair && (
            <option value={value}>{t('output.notConnected', { label: output.pipewire.label })}</option>
          )}
          {sinks.map(sink => (
            <optgroup key={sink.name} label={t('output.perChannelPair', { description: sink.description })}>
              {Array.from({ length: Math.floor(sink.channels / 2) }, (_, i) => i * 2).map(offset => (
                <option key={offset} value={`pw:${offset}:${sink.name}`}>
                  {pairLabel(sink.description, offset)}
                </option>
              ))}
            </optgroup>
          ))}
          <optgroup label={t('output.wholeDevices')}>
            {devices.map(d => (
              <option key={d.deviceId} value={`dev:${d.deviceId}`}>{d.label}</option>
            ))}
          </optgroup>
        </NativeSelect>
      </div>
      {pairs.length > 1 && (
        <div className="space-y-1.5">
          <Label>{t('output.channels')}</Label>
          <NativeSelect
            value={String(Math.min(output.channelOffset, pairs[pairs.length - 1] ?? 0))}
            onChange={({ target: { value: v } }) => onOutput({ ...output, channelOffset: Number(v) })}
          >
            {pairs.map(offset => (
              <option key={offset} value={String(offset)}>{`${offset + 1}–${offset + 2}`}</option>
            ))}
          </NativeSelect>
        </div>
      )}
    </div>
  );
};
