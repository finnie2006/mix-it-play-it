import { useCallback, useEffect, useState } from 'react';
import type { OutputAssignment } from '@/lib/playout/model';
import { OutputDevice, listOutputDevices } from '@/services/playout/audioEngine';

export type MultichannelSink = { name: string; description: string; channels: number };

export const DEFAULT_DEVICE = 'default';

/** Select values: "default", "dev:<deviceId>" or "pw:<offset>:<sink name>". */
export const outputValue = (output: OutputAssignment) =>
  output.pipewire ? `pw:${output.pipewire.offset}:${output.pipewire.sink}` : output.deviceId ? `dev:${output.deviceId}` : DEFAULT_DEVICE;

export const pairLabel = (description: string, offset: number) => `${description} · USB ${offset + 1}–${offset + 2}`;

export const parseOutput = (value: string, sinks: MultichannelSink[], current: OutputAssignment): OutputAssignment => {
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

const readDevices = () => Promise.all([
  listOutputDevices(true),
  window.electronAPI?.playout?.listMultichannelSinks().catch(() => []) ?? Promise.resolve([]),
]);

/** The audio outputs of this computer, read while `active`. */
export const useOutputDevices = (active: boolean) => {
  const [devices, setDevices] = useState<OutputDevice[]>([]);
  const [sinks, setSinks] = useState<MultichannelSink[]>([]);

  useEffect(() => {
    if (!active) return;
    let current = true;
    void readDevices().then(([deviceList, sinkList]) => {
      if (!current) return;
      setDevices(deviceList);
      setSinks(sinkList);
    });
    return () => {
      current = false;
    };
  }, [active]);

  const refresh = useCallback(async () => {
    const [deviceList, sinkList] = await readDevices();
    setDevices(deviceList);
    setSinks(sinkList);
  }, []);

  return { devices, sinks, refresh };
};
