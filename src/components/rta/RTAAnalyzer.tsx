import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AudioLines,
  Crosshair,
  FileAudio,
  Mic,
  MicOff,
  Play,
  RotateCcw,
  Square,
  Trash2,
  Upload,
  Volume2,
  Waves,
  X,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { BAND_COUNT, dbToPower, powerToDb } from '@/lib/rta/bands';
import { analyzeMeasurement, assessLiveInput, midbandSnrDb } from '@/lib/rta/analysis';
import { MicCalibration, parseCalibrationFile } from '@/lib/rta/calibration';
import { TARGET_CURVES, TargetCurveId } from '@/lib/rta/targets';
import {
  AVERAGING_MODES,
  AveragingMode,
  InputChannel,
  listAudioDevices,
  listNativeSources,
  OutputRouting,
  RTAEngine,
} from '@/services/rtaService';
import { ChartView, RTAChart } from './RTAChart';
import { RTAFeedback } from './RTAFeedback';
import { LevelMeter } from './LevelMeter';
import { SEVERITY_STYLES } from './severity';

const NOISE_FLOOR_SECONDS = 3;
const POSITION_SECONDS = 6;
const UI_UPDATE_MS = 100;

interface Position {
  id: number;
  levelsDb: number[];
}

interface Session {
  noiseFloorDb: number[] | null;
  positions: Position[];
  targetId: TargetCurveId;
  averaging: AveragingMode;
  calibration: MicCalibration | null;
  noiseLevelDb: number;
  routing: OutputRouting;
}

// Survives tab switches (the tab content unmounts and stops all audio)
let savedSession: Session = {
  noiseFloorDb: null,
  positions: [],
  targetId: 'flat',
  averaging: 'slow',
  calibration: null,
  noiseLevelDb: -18,
  routing: 'both',
};

interface CaptureState {
  kind: 'noise' | 'position';
  start: number;
  seconds: number;
  sum: Float64Array;
  count: number;
}

const deviceLabel = (device: MediaDeviceInfo, index: number, kind: string) =>
  device.label || `${kind} ${index + 1}`;

// Before microphone permission is granted, browsers report devices with empty ids
const PLACEHOLDER_ID = /^(input|output)-\d+$/;
const deviceValue = (device: MediaDeviceInfo, index: number, kind: 'input' | 'output') => device.deviceId || `${kind}-${index}`;
const realDeviceId = (value: string) => (value && !PLACEHOLDER_ID.test(value) ? value : undefined);

// PipeWire sources (all channels of a multichannel interface) are listed as "native:<node name>"
const NATIVE_PREFIX = 'native:';
const nativeValue = (source: NativeAudioSource) => `${NATIVE_PREFIX}${source.name}`;
const nativeSourceName = (value: string) => (value.startsWith(NATIVE_PREFIX) ? value.slice(NATIVE_PREFIX.length) : null);

const averagePositions = (positions: Position[]): number[] =>
  Array.from({ length: BAND_COUNT }, (_, i) =>
    powerToDb(positions.reduce((sum, p) => sum + dbToPower(p.levelsDb[i]), 0) / positions.length),
  );

const SectionTitle: React.FC<{ icon: React.ElementType; title: string; step?: number; children?: React.ReactNode }> = ({
  icon: Icon,
  title,
  step,
  children,
}) => (
  <div className="mb-4 flex items-center justify-between gap-2">
    <div className="flex items-center gap-2.5">
      {step !== undefined ? (
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-700 text-xs font-semibold text-white">{step}</span>
      ) : (
        <Icon className="h-4 w-4 text-slate-400" />
      )}
      <h3 className="font-semibold text-white">{title}</h3>
    </div>
    {children}
  </div>
);

const fieldClass = 'bg-slate-900/60 border-slate-700 text-white';
const selectContentClass = 'bg-slate-800 border-slate-700 text-white';

export const RTAAnalyzer: React.FC = () => {
  const { toast } = useToast();
  const [engine] = useState(() => new RTAEngine());

  // Devices
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [nativeSources, setNativeSources] = useState<NativeAudioSource[]>([]);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [inputDeviceId, setInputDeviceId] = useState('');
  const [outputDeviceId, setOutputDeviceId] = useState('default');

  // Input
  const [inputActive, setInputActive] = useState(false);
  const [inputChannelCount, setInputChannelCount] = useState(0);
  const selectedNative = nativeSources.find(source => nativeValue(source) === inputDeviceId);
  const isPlayback = selectedNative?.kind === 'playback';
  const [inputChannel, setInputChannel] = useState<InputChannel>(0);
  const [level, setLevel] = useState({ rmsDbfs: -Infinity, peakDbfs: -Infinity, snrDb: null as number | null });

  // Output
  const [noiseActive, setNoiseActive] = useState(false);
  const [noiseLevelDb, setNoiseLevelDb] = useState(savedSession.noiseLevelDb);
  const [routing, setRouting] = useState<OutputRouting>(savedSession.routing);

  // Measurement
  const [averaging, setAveraging] = useState<AveragingMode>(savedSession.averaging);
  const [targetId, setTargetId] = useState<TargetCurveId>(savedSession.targetId);
  const [calibration, setCalibration] = useState<MicCalibration | null>(savedSession.calibration);
  const [noiseFloorDb, setNoiseFloorDb] = useState<number[] | null>(savedSession.noiseFloorDb);
  const [positions, setPositions] = useState<Position[]>(savedSession.positions);
  const [capture, setCapture] = useState<{ kind: CaptureState['kind']; progress: number } | null>(null);
  const [view, setView] = useState<ChartView>('spectrum');

  const liveLevelsRef = useRef<number[] | null>(null);
  const captureRef = useRef<CaptureState | null>(null);
  const noiseFloorRef = useRef(noiseFloorDb);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    noiseFloorRef.current = noiseFloorDb;
    savedSession = { noiseFloorDb, positions, targetId, averaging, calibration, noiseLevelDb, routing };
  }, [noiseFloorDb, positions, targetId, averaging, calibration, noiseLevelDb, routing]);

  // ---- Device handling -------------------------------------------------------

  const refreshDevices = useCallback(
    () =>
      Promise.all([listAudioDevices(), listNativeSources()])
        .then(([devices, native]) => {
          // Only multichannel sources add something over the browser's own (stereo) inputs
          const multichannel = native
            .filter(source => source.channels > 2)
            .sort((a, b) => Number(a.kind === 'playback') - Number(b.kind === 'playback'));
          setInputs(devices.inputs);
          setNativeSources(multichannel);
          setOutputs(devices.outputs);
          setInputDeviceId(current => {
            if (current && !PLACEHOLDER_ID.test(current)) return current;
            // Prefer the input with the most channels, so every mixer input is reachable
            const widest = multichannel.filter(source => source.kind === 'input').sort((a, b) => b.channels - a.channels)[0];
            if (widest) return nativeValue(widest);
            return devices.inputs[0] ? deviceValue(devices.inputs[0], 0, 'input') : '';
          });
        })
        .catch(error => console.warn('Could not enumerate audio devices:', error)),
    [],
  );

  useEffect(() => {
    refreshDevices();
    navigator.mediaDevices?.addEventListener('devicechange', refreshDevices);
    return () => navigator.mediaDevices?.removeEventListener('devicechange', refreshDevices);
  }, [refreshDevices]);

  useEffect(() => {
    engine.setNoiseLevel(noiseLevelDb);
  }, [engine, noiseLevelDb]);

  useEffect(() => {
    engine.setOutputRouting(routing);
  }, [engine, routing]);

  useEffect(() => {
    engine.setAveraging(averaging);
  }, [engine, averaging]);

  // Stop all audio when leaving the RTA tab
  useEffect(() => () => void engine.dispose(), [engine]);

  // A PipeWire capture can stop on its own (interface unplugged, PipeWire restarted)
  useEffect(
    () =>
      engine.onNativeEnded(reason => {
      captureRef.current = null;
      liveLevelsRef.current = null;
      setCapture(null);
      setInputActive(false);
      setLevel({ rmsDbfs: -Infinity, peakDbfs: -Infinity, snrDb: null });
      toast({ title: 'Measurement input stopped', description: reason, variant: 'destructive' });
      }),
    [engine, toast],
  );

  // ---- Measurement loop --------------------------------------------------------

  useEffect(() => {
    if (!inputActive) return;
    let frameId = 0;
    let lastUiUpdate = 0;
    let peakHold = -Infinity;
    let peakHoldTime = 0;

    const finishCapture = (state: CaptureState) => {
      const levelsDb = Array.from(state.sum, power => powerToDb(power / Math.max(1, state.count)));
      captureRef.current = null;
      setCapture(null);
      if (state.kind === 'noise') {
        setNoiseFloorDb(levelsDb);
        toast({ title: 'Noise floor captured', description: 'Now start the pink noise and measure your positions.' });
      } else {
        setPositions(prev => [...prev, { id: Date.now(), levelsDb }]);
        setView('deviation');
      }
    };

    const loop = (now: number) => {
      const frame = engine.readFrame();
      if (frame) {
        liveLevelsRef.current = frame.bandLevelsDb;

        // Hold peaks for a second so short transients stay readable
        if (frame.peakDbfs >= peakHold || now - peakHoldTime > 1000) {
          peakHold = frame.peakDbfs;
          peakHoldTime = now;
        }

        const state = captureRef.current;
        if (state) {
          for (let i = 0; i < BAND_COUNT; i++) state.sum[i] += frame.bandPowers[i];
          state.count++;
          if (now - state.start >= state.seconds * 1000) finishCapture(state);
        }

        if (now - lastUiUpdate >= UI_UPDATE_MS) {
          lastUiUpdate = now;
          const floor = noiseFloorRef.current;
          setLevel({
            rmsDbfs: frame.rmsDbfs,
            peakDbfs: peakHold,
            snrDb: floor ? midbandSnrDb(frame.bandLevelsDb, floor) : null,
          });
          const current = captureRef.current;
          if (current) {
            setCapture({ kind: current.kind, progress: Math.min(100, ((now - current.start) / (current.seconds * 1000)) * 100) });
          }
        }
      }
      frameId = requestAnimationFrame(loop);
    };

    frameId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frameId);
  }, [engine, inputActive, toast]);

  // ---- Actions -------------------------------------------------------------------

  const startInput = async (deviceId = inputDeviceId) => {
    try {
      const native = nativeSourceName(deviceId);
      const info = native ? await engine.startNativeInput(native) : await engine.startInput(realDeviceId(deviceId));
      setInputChannelCount(info.channelCount);
      setInputChannel(current => (typeof current === 'number' && current >= info.channelCount ? 0 : current));
      engine.setInputChannel(typeof inputChannel === 'number' && inputChannel >= info.channelCount ? 0 : inputChannel);
      setInputActive(true);
      // Labels only become available after microphone permission is granted
      refreshDevices();
    } catch (error) {
      console.error('Failed to start measurement input:', error);
      setInputActive(false);
      toast({
        title: 'Could not open the measurement mic',
        description: error instanceof Error && error.name === 'NotAllowedError'
          ? 'Microphone access was denied. Allow it in your system privacy settings.'
          : nativeSourceName(deviceId) && error instanceof Error
            ? error.message
            : 'Check that the device is connected and not in use by another application.',
        variant: 'destructive',
      });
    }
  };

  const stopInput = () => {
    engine.stopInput();
    captureRef.current = null;
    liveLevelsRef.current = null;
    setCapture(null);
    setInputActive(false);
    setLevel({ rmsDbfs: -Infinity, peakDbfs: -Infinity, snrDb: null });
  };

  const handleInputDeviceChange = (deviceId: string) => {
    setInputDeviceId(deviceId);
    if (inputActive) startInput(deviceId);
  };

  const handleInputChannelChange = (value: string) => {
    const channel: InputChannel = value === 'mix' ? 'mix' : Number(value);
    setInputChannel(channel);
    engine.setInputChannel(channel);
  };

  const toggleNoise = async () => {
    if (noiseActive) {
      engine.stopNoise();
      setNoiseActive(false);
      return;
    }
    try {
      await engine.startNoise();
      setNoiseActive(true);
    } catch (error) {
      console.error('Failed to start pink noise:', error);
      toast({ title: 'Could not start pink noise', description: 'The audio output is not available.', variant: 'destructive' });
    }
  };

  const handleOutputDeviceChange = async (deviceId: string) => {
    try {
      await engine.setOutputDevice(realDeviceId(deviceId) ?? 'default');
      setOutputDeviceId(deviceId);
    } catch (error) {
      toast({
        title: 'Could not switch output',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    }
  };

  const startCapture = (kind: CaptureState['kind']) => {
    engine.resetAveraging();
    captureRef.current = {
      kind,
      start: performance.now(),
      seconds: kind === 'noise' ? NOISE_FLOOR_SECONDS : POSITION_SECONDS,
      sum: new Float64Array(BAND_COUNT),
      count: 0,
    };
    setCapture({ kind, progress: 0 });
  };

  const handleCalibrationFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const parsed = parseCalibrationFile(file.name, await file.text());
      setCalibration(parsed);
      toast({ title: 'Calibration loaded', description: `${parsed.name} (${parsed.points.length} points)` });
    } catch (error) {
      toast({
        title: 'Invalid calibration file',
        description: error instanceof Error ? error.message : 'Could not read the file.',
        variant: 'destructive',
      });
    }
  };

  const clearMeasurements = () => {
    setPositions([]);
    setNoiseFloorDb(null);
    setView('spectrum');
  };

  // ---- Derived -------------------------------------------------------------------

  const target = TARGET_CURVES[targetId];
  const measurementDb = useMemo(() => (positions.length ? averagePositions(positions) : null), [positions]);
  const analysis = useMemo(
    () =>
      measurementDb
        ? analyzeMeasurement({
            bandLevelsDb: measurementDb,
            noiseFloorDb,
            positionsDb: positions.map(p => p.levelsDb),
            target,
            calibration,
          })
        : null,
    [measurementDb, noiseFloorDb, positions, target, calibration],
  );

  const liveStatus = assessLiveInput({
    inputActive,
    noiseActive,
    rmsDbfs: level.rmsDbfs,
    peakDbfs: level.peakDbfs,
    snrDb: level.snrDb,
  });
  const statusStyle = SEVERITY_STYLES[liveStatus.severity];
  const StatusIcon = statusStyle.icon;
  const noiseOutputDbfs = engine.noiseOutputDbfs;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold text-white">
            <AudioLines className="h-5 w-5 text-slate-400" />
            Room &amp; Speaker Analyzer
          </h2>
          <p className="text-sm text-slate-400">
            1/3-octave real-time analyzer with pink noise, measurement-mic calibration and EQ guidance.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <StatusPill active={inputActive} icon={Mic} label="Mic" />
          <StatusPill active={noiseActive} icon={Waves} label="Pink noise" />
          <StatusPill active={positions.length > 0} icon={Crosshair} label={`${positions.length} position${positions.length === 1 ? '' : 's'}`} />
        </div>
      </div>

      {/* Live coaching */}
      <div className={cn('flex items-start gap-3 rounded-lg border px-4 py-3', statusStyle.border, statusStyle.bg)} role="status" aria-live="polite">
        <StatusIcon className={cn('mt-0.5 h-5 w-5 shrink-0', statusStyle.text)} />
        <div>
          <div className="font-medium text-white">{liveStatus.title}</div>
          <div className="text-sm text-slate-300">{liveStatus.detail}</div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(300px,360px)_1fr]">
        {/* Controls */}
        <div className="space-y-4">
          <Card className="bg-slate-800/50 border-slate-700 p-4">
            <SectionTitle icon={Mic} title="Measurement mic" step={1} />
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-slate-400">Input device</Label>
                <Select value={inputDeviceId} onValueChange={handleInputDeviceChange} disabled={inputs.length === 0 && nativeSources.length === 0}>
                  <SelectTrigger className={fieldClass}>
                    <SelectValue placeholder="No input devices found" />
                  </SelectTrigger>
                  <SelectContent className={selectContentClass}>
                    {nativeSources.map(source => (
                      <SelectItem key={nativeValue(source)} value={nativeValue(source)}>
                        {source.kind === 'playback'
                          ? `${source.description}: playback to device (all ${source.channels} USB returns)`
                          : `${source.description} (all ${source.channels} channels)`}
                      </SelectItem>
                    ))}
                    {inputs.map((device, i) => (
                      <SelectItem key={deviceValue(device, i, 'input')} value={deviceValue(device, i, 'input')}>
                        {deviceLabel(device, i, 'Input')}{nativeSources.length > 0 ? ' (2 channels)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {nativeSources.length > 0 && !nativeSourceName(inputDeviceId) && (
                  <p className="text-xs text-amber-300">
                    This route only delivers USB channels 1–2. Pick an "all channels" input to measure on any other channel.
                  </p>
                )}
                {selectedNative?.kind === 'playback' && (
                  <p className="text-xs text-slate-400">
                    Measures what the computer sends to the mixer (e.g. a channel with source USB 1/2), before the mixer's EQ and dynamics.
                  </p>
                )}
              </div>

              {inputActive && inputChannelCount > 1 && (
                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-400">{isPlayback ? 'USB return' : 'Mic channel'} ({inputChannelCount} available)</Label>
                  <Select value={String(inputChannel)} onValueChange={handleInputChannelChange}>
                    <SelectTrigger className={fieldClass}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className={selectContentClass}>
                      {Array.from({ length: inputChannelCount }, (_, i) => (
                        <SelectItem key={i} value={String(i)}>
                          {isPlayback ? 'USB return' : 'Channel'} {i + 1}
                        </SelectItem>
                      ))}
                      <SelectItem value="mix">All channels (average)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}

              <Button
                onClick={() => (inputActive ? stopInput() : startInput())}
                className={cn('w-full', inputActive ? 'bg-slate-700 hover:bg-slate-600 text-white' : 'bg-green-600 hover:bg-green-700 text-white')}
              >
                {inputActive ? <MicOff /> : <Mic />}
                {inputActive ? 'Stop mic input' : 'Start mic input'}
              </Button>

              <LevelMeter rmsDbfs={level.rmsDbfs} peakDbfs={level.peakDbfs} active={inputActive} />

              <div className="flex items-center justify-between gap-2 rounded-md border border-slate-700 bg-slate-900/40 px-3 py-2">
                <div className="flex min-w-0 items-center gap-2 text-sm">
                  <FileAudio className="h-4 w-4 shrink-0 text-slate-400" />
                  <span className={cn('truncate', calibration ? 'text-white' : 'text-slate-400')}>
                    {calibration ? calibration.name : 'No calibration file'}
                  </span>
                </div>
                {calibration ? (
                  <Button variant="ghost" size="icon" className="h-7 w-7 text-slate-400 hover:text-white hover:bg-slate-700" onClick={() => setCalibration(null)} aria-label="Remove calibration">
                    <X />
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" className="h-7 text-slate-300 hover:text-white hover:bg-slate-700" onClick={() => fileInputRef.current?.click()}>
                    <Upload />
                    Load
                  </Button>
                )}
                <input ref={fileInputRef} type="file" accept=".txt,.cal,.frd,.csv" className="hidden" onChange={handleCalibrationFile} />
              </div>
            </div>
          </Card>

          <Card className="bg-slate-800/50 border-slate-700 p-4">
            <SectionTitle icon={Waves} title="Test signal" step={2} />
            <div className="space-y-4">
              <Button
                onClick={toggleNoise}
                className={cn('w-full text-white', noiseActive ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700')}
              >
                {noiseActive ? <Square /> : <Play />}
                {noiseActive ? 'Stop pink noise' : 'Start pink noise'}
              </Button>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="flex items-center gap-1.5 text-xs text-slate-400">
                    <Volume2 className="h-3.5 w-3.5" />
                    Output level
                  </Label>
                  <span className="font-mono text-xs tabular-nums text-white">
                    {noiseLevelDb} dB{noiseOutputDbfs !== null && <span className="text-slate-400"> · {noiseOutputDbfs.toFixed(0)} dBFS RMS</span>}
                  </span>
                </div>
                <Slider value={[noiseLevelDb]} onValueChange={([value]) => setNoiseLevelDb(value)} min={-60} max={0} step={1} />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs text-slate-400">Speaker</Label>
                <div className="grid grid-cols-3 gap-1 rounded-md border border-slate-700 bg-slate-900/40 p-1" role="radiogroup" aria-label="Pink noise routing">
                  {(['left', 'both', 'right'] as const).map(option => (
                    <button
                      key={option}
                      role="radio"
                      aria-checked={routing === option}
                      onClick={() => setRouting(option)}
                      className={cn(
                        'rounded px-2 py-1.5 text-xs font-medium capitalize transition-colors',
                        routing === option ? 'bg-slate-600 text-white shadow-xs' : 'text-slate-400 hover:text-white',
                      )}
                    >
                      {option === 'both' ? 'L + R' : option}
                    </button>
                  ))}
                </div>
              </div>

              {outputs.length > 0 && (
                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-400">Output device</Label>
                  <Select value={outputDeviceId} onValueChange={handleOutputDeviceChange}>
                    <SelectTrigger className={fieldClass}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className={selectContentClass}>
                      {outputs.map((device, i) => (
                        <SelectItem key={deviceValue(device, i, 'output')} value={deviceValue(device, i, 'output')}>
                          {deviceLabel(device, i, 'Output')}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          </Card>

          <Card className="bg-slate-800/50 border-slate-700 p-4">
            <SectionTitle icon={Activity} title="Analysis settings" />
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-slate-400">Target curve</Label>
                <Select value={targetId} onValueChange={value => setTargetId(value as TargetCurveId)}>
                  <SelectTrigger className={fieldClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className={selectContentClass}>
                    {Object.values(TARGET_CURVES).map(curve => (
                      <SelectItem key={curve.id} value={curve.id}>
                        {curve.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-slate-500">{target.description}</p>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-slate-400">Live averaging</Label>
                <Select value={averaging} onValueChange={value => setAveraging(value as AveragingMode)}>
                  <SelectTrigger className={fieldClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className={selectContentClass}>
                    {Object.entries(AVERAGING_MODES).map(([id, mode]) => (
                      <SelectItem key={id} value={id}>
                        {mode.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </Card>
        </div>

        {/* Chart + workflow */}
        <div className="min-w-0 space-y-4">
          <Card className="bg-slate-800/50 border-slate-700 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-md border border-slate-700 bg-slate-900/40 p-1" role="tablist">
                {(
                  [
                    ['spectrum', 'Spectrum'],
                    ['deviation', 'Deviation from target'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    role="tab"
                    aria-selected={view === id}
                    disabled={id === 'deviation' && !analysis}
                    onClick={() => setView(id)}
                    className={cn(
                      'rounded px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                      view === id ? 'bg-slate-600 text-white shadow-xs' : 'text-slate-400 hover:text-white',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <ChartLegend view={view} hasMeasurement={!!measurementDb} hasNoiseFloor={!!noiseFloorDb} />
            </div>

            <RTAChart
              view={analysis ? view : 'spectrum'}
              liveLevelsRef={liveLevelsRef}
              measurementDb={measurementDb}
              noiseFloorDb={noiseFloorDb}
              targetDb={analysis?.alignedTargetDb}
              deviations={analysis?.deviations}
              correctedDeviations={analysis?.peq.length ? analysis.correctedDeviations : null}
              className="h-[300px] overflow-hidden rounded-md border border-slate-700 md:h-[380px]"
            />
            <p className="mt-2 text-xs text-slate-500">
              {view === 'spectrum' || !analysis
                ? 'Band levels in dBFS. Pink noise through a perfect system shows as a flat line.'
                : 'Bars show deviation from the target; the dashed line predicts the response with the suggested EQ.'}
            </p>
          </Card>

          <Card className="bg-slate-800/50 border-slate-700 p-4">
            <SectionTitle icon={Crosshair} title="Measure" step={3}>
              {(positions.length > 0 || noiseFloorDb) && (
                <Button variant="ghost" size="sm" onClick={clearMeasurements} className="h-8 text-slate-400 hover:text-white hover:bg-slate-700">
                  <RotateCcw />
                  Reset
                </Button>
              )}
            </SectionTitle>

            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-lg border border-slate-700 bg-slate-900/40 p-3">
                <div className="mb-1 text-sm font-medium text-white">Noise floor <span className="font-normal text-slate-500">(optional)</span></div>
                <p className="mb-3 text-xs text-slate-400">
                  With pink noise off, measure the room's background noise so noisy bands are ignored.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700 hover:text-white"
                  disabled={!inputActive || noiseActive || capture !== null}
                  onClick={() => startCapture('noise')}
                >
                  {noiseFloorDb ? 'Re-capture noise floor' : `Capture noise floor (${NOISE_FLOOR_SECONDS} s)`}
                </Button>
                {noiseActive && inputActive && <p className="mt-2 text-xs text-amber-400/90">Stop the pink noise first.</p>}
                {capture?.kind === 'noise' && <Progress value={capture.progress} className="mt-3 h-1.5" />}
              </div>

              <div className="rounded-lg border border-slate-700 bg-slate-900/40 p-3">
                <div className="mb-1 text-sm font-medium text-white">Listening positions</div>
                <p className="mb-3 text-xs text-slate-400">
                  Capture 3–5 positions around the listening spot. Results are power-averaged.
                </p>
                <Button
                  size="sm"
                  className="w-full bg-green-600 text-white hover:bg-green-700"
                  disabled={!liveStatus.readyToMeasure || capture !== null}
                  onClick={() => startCapture('position')}
                >
                  <Crosshair />
                  {capture?.kind === 'position' ? 'Measuring…' : `Capture position ${positions.length + 1} (${POSITION_SECONDS} s)`}
                </Button>
                {capture?.kind === 'position' && <Progress value={capture.progress} className="mt-3 h-1.5" />}
                {positions.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {positions.map((position, i) => (
                      <span key={position.id} className="inline-flex items-center gap-1 rounded-full border border-slate-600 bg-slate-800 py-0.5 pl-2.5 pr-1 text-xs text-slate-200">
                        P{i + 1}
                        <button
                          onClick={() => setPositions(prev => prev.filter(p => p.id !== position.id))}
                          className="rounded-full p-0.5 text-slate-400 hover:bg-slate-700 hover:text-white"
                          aria-label={`Remove position ${i + 1}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </Card>
        </div>
      </div>

      {analysis ? (
        <RTAFeedback analysis={analysis} />
      ) : (
        <Card className="bg-slate-800/50 border-slate-700 p-6">
          <h3 className="mb-3 font-semibold text-white">How to measure</h3>
          <ol className="grid gap-3 text-sm text-slate-300 md:grid-cols-2 xl:grid-cols-4">
            {[
              ['Set up the mic', 'Measurement mic on a stand at ear height at the listening position, pointing at the speakers. Load its calibration file.'],
              ['Check the noise floor', 'With everything quiet and pink noise off, capture the noise floor.'],
              ['Play pink noise', 'Raise the level until the status bar is green: −35 to −15 dBFS on the mic, at least 15 dB above the room noise.'],
              ['Capture positions', 'Capture 3–5 positions 30–50 cm apart. You get a verdict, causes and EQ suggestions below.'],
            ].map(([title, text], i) => (
              <li key={title} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-700 text-xs font-semibold text-white">{i + 1}</span>
                <div>
                  <div className="font-medium text-white">{title}</div>
                  <div className="text-slate-400">{text}</div>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
};

const StatusPill: React.FC<{ active: boolean; icon: React.ElementType; label: string }> = ({ active, icon: Icon, label }) => (
  <span
    className={cn(
      'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium',
      active ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-slate-700 bg-slate-800/60 text-slate-400',
    )}
  >
    <Icon className="h-3.5 w-3.5" />
    {label}
  </span>
);

const ChartLegend: React.FC<{ view: ChartView; hasMeasurement: boolean; hasNoiseFloor: boolean }> = ({ view, hasMeasurement, hasNoiseFloor }) => {
  const items: Array<[string, string]> =
    view === 'spectrum' || !hasMeasurement
      ? [
          ['bg-blue-500', 'Live'],
          ...(hasMeasurement ? ([['bg-amber-400', 'Measured avg'], ['bg-emerald-500', 'Target ±3 dB']] as Array<[string, string]>) : []),
          ...(hasNoiseFloor ? ([['bg-slate-500', 'Noise floor']] as Array<[string, string]>) : []),
        ]
      : [
          ['bg-emerald-500', '≤ 3 dB'],
          ['bg-amber-400', '3–6 dB'],
          ['bg-red-500', '> 6 dB'],
          ['bg-blue-500', 'After EQ'],
        ];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
      {items.map(([color, label]) => (
        <span key={label} className="inline-flex items-center gap-1.5">
          <span className={cn('h-2 w-2 rounded-full', color)} />
          {label}
        </span>
      ))}
    </div>
  );
};
