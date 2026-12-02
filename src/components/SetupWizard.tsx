import React, { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  History,
  Mic,
  Minus,
  Music,
  Plus,
  Radio,
  Speaker,
  Wand2,
} from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import {
  CHANNEL_COUNT,
  DEFAULT_PORTS,
  WizardSoftware,
  WizardState,
  applyWizard,
  clampName,
  defaultPlayerCommands,
  describeChanges,
  getBackupDate,
  loadInitialWizardState,
  markWizardDone,
  playoutDecks,
  restoreBackup,
  sendsCommands,
  validateWizard,
  writeNamesToMixer,
} from '@/services/setupWizardService';

interface SetupWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after settings were written, so the app can reload mappings and connection settings. */
  onApplied: (state: WizardState | null) => void;
  isConnected: boolean;
}

const STEPS = [
  { title: 'Welcome', icon: Wand2 },
  { title: 'Software', icon: Radio },
  { title: 'Microphones', icon: Mic },
  { title: 'Players', icon: Music },
  { title: 'Monitoring', icon: Speaker },
  { title: 'Review', icon: CheckCircle },
] as const;

const MAX_MICS = 8;
const MAX_PLAYERS = 8;
const MAX_PLAYOUT_PLAYERS = 3;

const SOFTWARE_OPTIONS: { value: WizardSoftware; label: string; hint: string }[] = [
  { value: 'playout', label: 'Built-in playout', hint: 'The players in the Playout tab, started by the mixer faders' },
  { value: 'mairlist', label: 'mAirList', hint: 'Players start/stop via the mAirList remote API' },
  { value: 'radiodj', label: 'RadioDJ', hint: 'Commands via the RadioDJ REST plugin' },
  { value: 'http', label: 'Custom HTTP', hint: 'Webhook set up in the Radio Software tab' },
  { value: 'none', label: 'None / other', hint: 'Only mic & monitoring setup, no player commands' },
];

const inputClass = 'bg-raise border-rule text-ink';
const selectClass = 'h-9 rounded-md border border-rule bg-raise px-2 text-sm text-ink';

/** Lowest channel not yet used by mics or players (stereo players use two). */
const nextFreeChannel = (state: WizardState, stereo: boolean) => {
  const used = new Set<number>();
  state.mics.forEach(m => used.add(m.channel));
  state.players.forEach(p => {
    used.add(p.channel);
    if (p.isStereo) used.add(p.channel + 1);
  });
  for (let ch = 1; ch <= CHANNEL_COUNT; ch++) {
    if (!used.has(ch) && (!stereo || (ch + 1 <= CHANNEL_COUNT && !used.has(ch + 1)))) return ch;
  }
  return CHANNEL_COUNT;
};

const ChannelSelect: React.FC<{ value: number; onChange: (ch: number) => void; id?: string }> = ({ value, onChange, id }) => (
  <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))} className={selectClass}>
    {Array.from({ length: CHANNEL_COUNT }, (_, i) => i + 1).map(ch => (
      <option key={ch} value={ch}>Ch {ch}</option>
    ))}
  </select>
);

const Counter: React.FC<{ label: string; value: number; max: number; onChange: (n: number) => void }> = ({ label, value, max, onChange }) => (
  <div className="flex items-center gap-3">
    <span className="text-ink">{label}</span>
    <Button size="sm" variant="outline" className="border-rule text-ink hover:bg-raise h-8 w-8 p-0"
      onClick={() => onChange(Math.max(0, value - 1))} disabled={value === 0} aria-label={`Fewer ${label}`}>
      <Minus size={14} />
    </Button>
    <span className="w-6 text-center text-lg font-semibold text-ink tabular-nums">{value}</span>
    <Button size="sm" variant="outline" className="border-rule text-ink hover:bg-raise h-8 w-8 p-0"
      onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`More ${label}`}>
      <Plus size={14} />
    </Button>
  </div>
);

export const SetupWizard: React.FC<SetupWizardProps> = ({ open, onOpenChange, onApplied, isConnected }) => {
  const { toast } = useToast();
  const [step, setStep] = useState(0);
  const [state, setState] = useState<WizardState>(loadInitialWizardState);
  const [confirmApply, setConfirmApply] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [backupDate, setBackupDate] = useState(getBackupDate);

  // Start from the current configuration every time the wizard opens
  // (adjusting state during render, so the first frame already shows fresh values).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setState(loadInitialWizardState());
      setBackupDate(getBackupDate());
      setStep(0);
    }
  }

  const decks = playoutDecks(state.players);
  const errors = useMemo(() => validateWizard(state), [state]);
  const changes = useMemo(() => (step === STEPS.length - 1 ? describeChanges(state) : null), [state, step]);

  const update = (patch: Partial<WizardState>) => setState(prev => ({ ...prev, ...patch }));

  const handleOpenChange = (next: boolean) => {
    // Closing counts as "seen" so it doesn't pop up again on the next launch.
    if (!next) markWizardDone();
    onOpenChange(next);
  };

  const setSoftware = (software: WizardSoftware) => {
    setState(prev => {
      const port = software === 'none' || software === 'http' || software === 'playout' ? prev.port : DEFAULT_PORTS[software];
      // Refresh commands that still hold the previous software's defaults; keep custom ones.
      const players = prev.players.map((p, i) => {
        const oldDefaults = defaultPlayerCommands(prev.software, i + 1);
        const newDefaults = defaultPlayerCommands(software, i + 1);
        return {
          ...p,
          startCommand: !p.startCommand || p.startCommand === oldDefaults.start ? newDefaults.start : p.startCommand,
          stopCommand: !p.stopCommand || p.stopCommand === oldDefaults.stop ? newDefaults.stop : p.stopCommand,
        };
      });
      return { ...prev, software, port, players };
    });
  };

  const setMicCount = (count: number) => {
    setState(prev => {
      const mics = prev.mics.slice(0, count);
      let next = { ...prev, mics };
      while (next.mics.length < count) {
        const channel = nextFreeChannel(next, false);
        next = { ...next, mics: [...next.mics, { channel, name: `MIC ${next.mics.length + 1}` }] };
      }
      return next;
    });
  };

  const setPlayerCount = (count: number) => {
    setState(prev => {
      const players = prev.players.slice(0, count);
      let next = { ...prev, players };
      while (next.players.length < count) {
        const number = next.players.length + 1;
        const channel = nextFreeChannel(next, true);
        const commands = defaultPlayerCommands(next.software, number);
        next = {
          ...next,
          players: [...next.players, {
            channel,
            name: `PLAYER ${number}`,
            isStereo: true,
            startCommand: commands.start,
            stopCommand: commands.stop,
          }],
        };
        const deck = playoutDecks(next.players)[number - 1];
        if (next.software === 'playout' && deck) next.players[number - 1].name = `PLAYER ${deck}`;
      }
      return next;
    });
  };

  const updateMic = (index: number, patch: Partial<WizardState['mics'][number]>) =>
    setState(prev => ({ ...prev, mics: prev.mics.map((m, i) => (i === index ? { ...m, ...patch } : m)) }));

  const updatePlayer = (index: number, patch: Partial<WizardState['players'][number]>) =>
    setState(prev => ({ ...prev, players: prev.players.map((p, i) => (i === index ? { ...p, ...patch } : p)) }));

  const handleApply = async () => {
    setBusy(true);
    try {
      applyWizard(state);
      let namesNote = '';
      if (state.writeNamesToMixer && isConnected) {
        try {
          const count = await writeNamesToMixer(state);
          namesNote = ` ${count} channel names sent to the mixer.`;
        } catch (error) {
          namesNote = ` Channel names were NOT sent to the mixer (${error instanceof Error ? error.message : 'error'}).`;
        }
      }
      toast({ title: 'Setup complete', description: `Your configuration has been saved. A backup of the previous settings was kept.${namesNote}` });
      setConfirmApply(false);
      onApplied(state);
      onOpenChange(false);
    } catch (error) {
      toast({ title: 'Setup failed', description: error instanceof Error ? error.message : 'Unknown error', variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = () => {
    try {
      restoreBackup();
      toast({ title: 'Settings restored', description: 'The configuration from before the last wizard run is back.' });
      setConfirmRestore(false);
      onApplied(null);
      onOpenChange(false);
    } catch (error) {
      toast({ title: 'Restore failed', description: error instanceof Error ? error.message : 'Unknown error', variant: 'destructive' });
    }
  };

  const isLastStep = step === STEPS.length - 1;

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="bg-paper-2 border-rule text-ink max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-ink">
              <Wand2 className="text-muted" size={20} />
              Studio Setup Wizard
            </DialogTitle>
            <DialogDescription className="text-ink-2">
              Step {step + 1} of {STEPS.length}: {STEPS[step].title}
            </DialogDescription>
          </DialogHeader>

          {/* Step indicator */}
          <ol className="grid grid-cols-6 gap-1" aria-label="Wizard steps">
            {STEPS.map(({ title, icon: Icon }, i) => (
              <li key={title}>
                <button
                  type="button"
                  onClick={() => setStep(i)}
                  className={`flex w-full flex-col items-center gap-1 rounded-md px-1 py-2 text-xs transition-colors ${
                    i === step ? 'bg-raise text-ink ring-1 ring-rule-2'
                      : i < step ? 'text-ink-2 hover:bg-raise' : 'text-muted hover:bg-raise'
                  }`}
                  aria-current={i === step ? 'step' : undefined}
                >
                  <Icon size={16} />
                  <span className="hidden sm:block">{title}</span>
                </button>
              </li>
            ))}
          </ol>

          <div className="min-h-[300px] space-y-4 py-2">
            {step === 0 && (
              <div className="space-y-4 text-ink-2">
                <p>
                  This wizard sets up the app for your studio in a few steps: which radio software you use,
                  how many microphones and audio players you have, and how you monitor.
                </p>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  <li>Nothing is saved until you confirm on the last step.</li>
                  <li>Your current settings are backed up automatically before anything is changed.</li>
                  <li>The wizard never loads or saves mixer scenes.</li>
                  <li>Channel names are only sent to the mixer if you explicitly choose to.</li>
                </ul>
                {backupDate && (
                  <div className="flex flex-col gap-3 rounded-md border border-rule bg-paper-3 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="flex items-center gap-2 text-sm">
                      <History size={16} className="text-muted" />
                      Backup from before the last wizard run: {new Date(backupDate).toLocaleString()}
                    </p>
                    <Button size="sm" variant="outline" className="border-rule text-ink hover:bg-raise"
                      onClick={() => setConfirmRestore(true)}>
                      Restore backup
                    </Button>
                  </div>
                )}
              </div>
            )}

            {step === 1 && (
              <div className="space-y-4">
                <div className="grid gap-2 sm:grid-cols-2">
                  {SOFTWARE_OPTIONS.map(opt => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setSoftware(opt.value)}
                      aria-pressed={state.software === opt.value}
                      className={`rounded-lg border p-3 text-left transition-colors ${
                        state.software === opt.value
                          ? 'border-ink bg-raise'
                          : 'border-rule bg-raise hover:border-rule-2'
                      }`}
                    >
                      <div className="font-medium text-ink">{opt.label}</div>
                      <div className="mt-1 text-xs text-muted">{opt.hint}</div>
                    </button>
                  ))}
                </div>
                {state.software === 'playout' && (
                  <p className="text-sm text-ink-2">
                    Opening a player's fader starts it, closing it stops it. Choose the music folders and each player's audio output in
                    the Playout tab afterwards (Outputs & fader start). Custom HTTP, if you use it, stays on.
                  </p>
                )}
                {state.software === 'http' && (
                  <p className="text-sm text-ink-2">
                    The URL, method and headers come from Settings → Radio Software. The player commands below fill in <code>{'{command}'}</code>.
                  </p>
                )}
                {(state.software === 'mairlist' || state.software === 'radiodj') && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="wiz-host" className="text-ink">Host</Label>
                      <Input id="wiz-host" value={state.host} onChange={e => update({ host: e.target.value })} className={inputClass} placeholder="localhost" />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="wiz-port" className="text-ink">Port</Label>
                      <Input id="wiz-port" type="number" value={state.port} onChange={e => update({ port: Number(e.target.value) })} className={inputClass} />
                    </div>
                    {state.software === 'mairlist' && (
                      <div className="space-y-1">
                        <Label htmlFor="wiz-user" className="text-ink">Username (optional)</Label>
                        <Input id="wiz-user" value={state.username} onChange={e => update({ username: e.target.value })} className={inputClass} />
                      </div>
                    )}
                    <div className="space-y-1">
                      <Label htmlFor="wiz-pass" className="text-ink">
                        {state.software === 'radiodj' ? 'Auth key' : 'Password (optional)'}
                      </Label>
                      <Input id="wiz-pass" type="password" value={state.password} onChange={e => update({ password: e.target.value })} className={inputClass} />
                    </div>
                  </div>
                )}
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <Counter label="Microphones" value={state.mics.length} max={MAX_MICS} onChange={setMicCount} />
                {state.mics.length > 0 && (
                  <div className="space-y-2">
                    {state.mics.map((mic, i) => (
                      <div key={i} className="flex flex-wrap items-center gap-2 rounded-md bg-raise p-2">
                        <span className="w-14 text-sm text-muted">Mic {i + 1}</span>
                        <ChannelSelect value={mic.channel} onChange={channel => updateMic(i, { channel })} />
                        <Input value={mic.name} maxLength={12} onChange={e => updateMic(i, { name: clampName(e.target.value) })}
                          className={`${inputClass} h-9 w-40`} aria-label={`Mic ${i + 1} name`} />
                      </div>
                    ))}
                  </div>
                )}
                {state.mics.length > 0 && (
                  <div className="space-y-2 rounded-md border border-rule p-3">
                    <p className="text-sm font-medium text-ink">When a mic is open, mute the studio speakers via</p>
                    <div className="flex flex-wrap items-center gap-3">
                      <select value={state.speakerMuteType} onChange={e => update({ speakerMuteType: e.target.value as WizardState['speakerMuteType'] })} className={selectClass}>
                        <option value="bus">Bus</option>
                        <option value="muteGroup">Mute group</option>
                        <option value="none">Nothing (only show "on air" indicator)</option>
                      </select>
                      {state.speakerMuteType === 'bus' && (
                        <select value={state.speakerMuteBus} onChange={e => update({ speakerMuteBus: Number(e.target.value) })} className={selectClass} aria-label="Bus">
                          {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>Bus {n}</option>)}
                        </select>
                      )}
                      {state.speakerMuteType === 'muteGroup' && (
                        <select value={state.speakerMuteGroup} onChange={e => update({ speakerMuteGroup: Number(e.target.value) })} className={selectClass} aria-label="Mute group">
                          {[1, 2, 3, 4].map(n => <option key={n} value={n}>Mute group {n}</option>)}
                        </select>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <Counter label="Audio players" value={state.players.length} max={state.software === 'playout' ? MAX_PLAYOUT_PLAYERS : MAX_PLAYERS} onChange={setPlayerCount} />
                {state.software === 'none' && state.players.length > 0 && (
                  <p className="text-sm text-warn">No radio software selected: players get a channel name, but no start/stop commands.</p>
                )}
                {state.software === 'playout' && state.players.length > MAX_PLAYOUT_PLAYERS && (
                  <p className="text-sm text-warn">The built-in playout has at most {MAX_PLAYOUT_PLAYERS} players.</p>
                )}
                {state.players.map((p, i) => (
                  <div key={i} className="space-y-2 rounded-md bg-raise p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="w-16 text-sm text-muted">Player {(state.software === 'playout' && decks[i]) || i + 1}</span>
                      <ChannelSelect value={p.channel} onChange={channel => updatePlayer(i, { channel })} />
                      {p.isStereo && <span className="text-xs text-muted">+ Ch {p.channel + 1}</span>}
                      <Input value={p.name} maxLength={12} onChange={e => updatePlayer(i, { name: clampName(e.target.value) })}
                        className={`${inputClass} h-9 w-40`} aria-label={`Player ${i + 1} name`} />
                      <label className="flex items-center gap-2 text-sm text-ink-2">
                        <Switch checked={p.isStereo} onCheckedChange={isStereo => updatePlayer(i, { isStereo })} />
                        Stereo
                      </label>
                    </div>
                    {sendsCommands(state.software) && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label className="text-xs text-muted">Fader up → command</Label>
                          <Input value={p.startCommand} onChange={e => updatePlayer(i, { startCommand: e.target.value })} className={`${inputClass} h-9 font-mono text-sm`} />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted">Fader down → command (optional)</Label>
                          <Input value={p.stopCommand} onChange={e => updatePlayer(i, { stopCommand: e.target.value })} className={`${inputClass} h-9 font-mono text-sm`} />
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {step === 4 && (
              <div className="space-y-4">
                <div className="space-y-3 rounded-md border border-rule p-3">
                  <label className="flex items-center gap-3 text-ink">
                    <Switch checked={state.busMeterEnabled} onCheckedChange={busMeterEnabled => update({ busMeterEnabled })} />
                    Show a meter for my monitor bus (CRM / headphones)
                  </label>
                  {state.busMeterEnabled && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select value={state.busMeterBus} onChange={e => update({ busMeterBus: Number(e.target.value) })} className={selectClass} aria-label="Monitor bus">
                        {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>Bus {n}</option>)}
                      </select>
                      <Input value={state.busMeterLabel} onChange={e => update({ busMeterLabel: e.target.value })} className={`${inputClass} h-9 w-32`} aria-label="Bus label" />
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <Label htmlFor="wiz-main" className="text-ink">Main LR label</Label>
                    <Input id="wiz-main" value={state.mainLabel} onChange={e => update({ mainLabel: e.target.value })} className={`${inputClass} h-9 w-32`} />
                  </div>
                </div>
                <div className="space-y-3 rounded-md border border-rule p-3">
                  <label className="flex items-center gap-3 text-ink">
                    <Switch checked={state.autoConnect} onCheckedChange={autoConnect => update({ autoConnect })} />
                    Connect to the mixer automatically on startup
                  </label>
                  {state.autoConnect && (
                    <div className="space-y-1">
                      <Label htmlFor="wiz-ip" className="text-ink">Mixer IP address</Label>
                      <Input id="wiz-ip" value={state.mixerIP} onChange={e => update({ mixerIP: e.target.value })} className={`${inputClass} w-48`} placeholder="192.168.1.10" />
                    </div>
                  )}
                </div>
              </div>
            )}

            {isLastStep && changes && (
              <div className="space-y-4 text-sm">
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded-md bg-raise p-3">
                    <div className="text-muted">Software</div>
                    <div className="text-ink">
                      {SOFTWARE_OPTIONS.find(o => o.value === state.software)?.label}
                      {(state.software === 'mairlist' || state.software === 'radiodj') && ` @ ${state.host}:${state.port}`}
                    </div>
                  </div>
                  <div className="rounded-md bg-raise p-3">
                    <div className="text-muted">Microphones</div>
                    <div className="text-ink">
                      {state.mics.length === 0 ? 'None' : state.mics.map(m => `${m.name} (ch ${m.channel})`).join(', ')}
                    </div>
                    {state.mics.length > 0 && (
                      <div className="text-xs text-muted">
                        Speakers: {state.speakerMuteType === 'bus' ? `mute bus ${state.speakerMuteBus}` : state.speakerMuteType === 'muteGroup' ? `mute group ${state.speakerMuteGroup}` : 'indicator only'}
                      </div>
                    )}
                  </div>
                  <div className="rounded-md bg-raise p-3 sm:col-span-2">
                    <div className="text-muted">Players</div>
                    {state.players.length === 0 ? <div className="text-ink">None</div> : (
                      <ul className="text-ink">
                        {state.players.map((p, i) => (
                          <li key={i}>
                            {p.name} (ch {p.channel}{p.isStereo ? `/${p.channel + 1}` : ''})
                            {state.software === 'playout' && <span className="text-xs text-muted"> fader start of player {decks[i]}</span>}
                            {sendsCommands(state.software) && <span className="font-mono text-xs text-muted"> {p.startCommand}{p.stopCommand && ` / ${p.stopCommand}`}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {changes.existingMappingCount > 0 && (
                  <div className="space-y-2 rounded-md border border-warn/40 bg-warn-soft p-3">
                    <p className="font-medium text-warn">You already have {changes.existingMappingCount} fader mapping(s). What should happen to them?</p>
                    <label className="flex items-start gap-2 text-ink">
                      <input type="radio" name="mapping-mode" checked={state.mappingMode === 'merge'} onChange={() => update({ mappingMode: 'merge' })} className="mt-1 accent-ok" />
                      <span>Keep mappings on other channels; only replace those on the player channels above</span>
                    </label>
                    <label className="flex items-start gap-2 text-ink">
                      <input type="radio" name="mapping-mode" checked={state.mappingMode === 'replace'} onChange={() => update({ mappingMode: 'replace' })} className="mt-1 accent-bad" />
                      <span>Remove all existing mappings and use only the wizard's</span>
                    </label>
                    <p className="text-xs text-muted">
                      {changes.removedMappings.length} removed, {changes.keptMappingCount} kept, {changes.newMappingCount} added.
                      {changes.removedMappings.length > 0 && ` Removed: ${changes.removedMappings.map(m => `${m.description} (ch ${m.channel})`).join(', ')}.`}
                    </p>
                  </div>
                )}

                <label className={`flex items-start gap-2 ${isConnected ? 'text-ink' : 'text-muted'}`}>
                  <input
                    type="checkbox"
                    checked={state.writeNamesToMixer && isConnected}
                    disabled={!isConnected}
                    onChange={e => update({ writeNamesToMixer: e.target.checked })}
                    className="mt-1 accent-ok"
                  />
                  <span>
                    Also write these channel names to the mixer
                    <span className="block text-xs text-muted">
                      {isConnected
                        ? 'Changes the names in the live mixer state. Scenes on the mixer are not touched.'
                        : 'Connect to the mixer to enable this. Names are always saved in the app.'}
                    </span>
                  </span>
                </label>

                {errors.length > 0 && (
                  <div className="rounded-md border border-bad/50 bg-bad-soft p-3">
                    <p className="mb-1 flex items-center gap-2 font-medium text-bad">
                      <AlertTriangle size={16} /> Fix these before applying:
                    </p>
                    <ul className="list-disc pl-5 text-bad">
                      {errors.map(err => <li key={err}>{err}</li>)}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-rule pt-4">
            <Button variant="outline" className="border-rule text-ink-2 hover:bg-raise"
              onClick={() => (step === 0 ? handleOpenChange(false) : setStep(step - 1))}>
              {step === 0 ? 'Skip for now' : <><ArrowLeft size={16} className="mr-1" /> Back</>}
            </Button>
            {isLastStep ? (
              <Button onClick={() => setConfirmApply(true)} disabled={errors.length > 0 || busy}
                className="bg-primary hover:bg-primary/85 text-on-fill">
                <CheckCircle size={16} className="mr-1" /> Apply setup
              </Button>
            ) : (
              <Button onClick={() => setStep(step + 1)} className="bg-primary hover:bg-primary/85 text-on-fill">
                Next <ArrowRight size={16} className="ml-1" />
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmApply}
        title="Apply setup?"
        description={
          <>
            <p>This replaces your radio software, player fader start, speaker mute, monitoring and auto-connect settings with the wizard's choices.</p>
            <p>A backup of the current settings is saved first; you can restore it from the wizard's first step.</p>
          </>
        }
        confirmLabel="Apply setup"
        onConfirm={handleApply}
        onCancel={() => setConfirmApply(false)}
        busy={busy}
      />

      <ConfirmDialog
        open={confirmRestore}
        title="Restore backup?"
        description={<p>Your current app settings will be replaced by the backup from {backupDate ? new Date(backupDate).toLocaleString() : ''}.</p>}
        confirmLabel="Restore"
        onConfirm={handleRestore}
        onCancel={() => setConfirmRestore(false)}
      />
    </>
  );
};
