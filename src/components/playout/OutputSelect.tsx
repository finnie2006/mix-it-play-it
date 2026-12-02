import React, { useMemo } from 'react';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DEFAULT_DEVICE, MultichannelSink, outputValue, pairLabel, parseOutput } from '@/hooks/useOutputDevices';
import type { OutputAssignment } from '@/lib/playout/model';
import { OutputDevice, outputs } from '@/services/playout/audioEngine';
import { useT } from '@/i18n/useT';

const FIELD = 'border-rule bg-raise text-ink';
const ITEM = 'text-ink hover:bg-raise-2';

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
        <Select value={value} onValueChange={v => onOutput(parseOutput(v, sinks, output))}>
          <SelectTrigger className={FIELD}><SelectValue /></SelectTrigger>
          <SelectContent className="max-h-80 border-rule bg-raise">
            <SelectItem value={DEFAULT_DEVICE} className={ITEM}>{t('output.systemDefault')}</SelectItem>
            {!knownDevice && <SelectItem value={value} className={ITEM}>{t('output.savedDeviceNotConnected')}</SelectItem>}
            {output.pipewire && !knownPair && (
              <SelectItem value={value} className={ITEM}>{t('output.notConnected', { label: output.pipewire.label })}</SelectItem>
            )}
            {sinks.map(sink => (
              <SelectGroup key={sink.name}>
                <SelectLabel className="text-xs text-muted">{t('output.perChannelPair', { description: sink.description })}</SelectLabel>
                {Array.from({ length: Math.floor(sink.channels / 2) }, (_, i) => i * 2).map(offset => (
                  <SelectItem key={offset} value={`pw:${offset}:${sink.name}`} className={ITEM}>
                    {pairLabel(sink.description, offset)}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
            <SelectGroup>
              {sinks.length > 0 && <SelectLabel className="text-xs text-muted">{t('output.wholeDevices')}</SelectLabel>}
              {devices.map(d => (
                <SelectItem key={d.deviceId} value={`dev:${d.deviceId}`} className={ITEM}>{d.label}</SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      {pairs.length > 1 && (
        <div className="space-y-1.5">
          <Label>{t('output.channels')}</Label>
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
  );
};
