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
  FolderPlus,
  History,
  Mic,
  Minus,
  Music,
  Plus,
  Radio,
  Search,
  Speaker,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { OutputSelect } from '@/components/playout/OutputSelect';
import { useOutputDevices, type MultichannelSink } from '@/hooks/useOutputDevices';
import { useT } from '@/i18n/useT';
import { locale } from '@/i18n/i18n';
import { DECK_IDS, type OutputAssignment } from '@/lib/playout/model';
import type { OutputDevice } from '@/services/playout/audioEngine';
import { isOnAir } from '@/services/onAirReporter';
import { playTestTone } from '@/services/playout/audioEngine';
import { playoutService } from '@/services/playout/playoutService';
import {
  CHANNEL_COUNT,
  DEFAULT_PORTS,
  WizardSoftware,
  WizardState,
  applyWizard,
  clampName,
  defaultPlayerCommands,
  describeChanges,
  findMixers,
  getBackupDates,
  type FoundMixer,
  loadInitialWizardState,
  markWizardDone,
  playoutDecks,
  restoreBackup,
  sendsCommands,
  validateWizard,
  writeNamesToMixer,
} from '@/services/setupWizardService';
import { t as tr } from '@/i18n/i18n';

interface SetupWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after settings were written, so the app can reload mappings and connection settings. */
  onApplied: (state: WizardState | null) => void;
  isConnected: boolean;
}

const STEPS = [
  { get title() { return tr('wizard.welcome'); }, icon: Wand2 },
  { get title() { return tr('wizard.software'); }, icon: Radio },
  { get title() { return tr('wizard.microphones'); }, icon: Mic },
  { get title() { return tr('ui.players'); }, icon: Music },
  { get title() { return tr('wizard.monitoring'); }, icon: Speaker },
  { get title() { return tr('wizard.review'); }, icon: CheckCircle },
] as const;

/** Which steps each mode has, as indexes into STEPS. */
const STUDIO_PAGES = [0, 1, 2, 3, 4, 5];
const PLAYOUT_PAGES = [0, 1, 3, 5];

const MAX_MICS = 8;
const MAX_PLAYERS = 8;
const MAX_PLAYOUT_PLAYERS = 3;

const SOFTWARE_OPTIONS: { value: WizardSoftware; label: string; hint: string }[] = [
  { value: 'playout', get label() { return tr('wizard.builtInPlayout'); }, get hint() { return tr('wizard.thePlayersInThePlayout'); } },
  { value: 'mairlist', label: 'mAirList', get hint() { return tr('wizard.playersStartStopViaThe'); } },
  { value: 'radiodj', label: 'RadioDJ', get hint() { return tr('wizard.commandsViaTheRadiodjRest'); } },
  { value: 'http', get label() { return tr('ui.customHttp'); }, get hint() { return tr('wizard.webhookSetUpInThe'); } },
  { value: 'none', get label() { return tr('wizard.noneOther'); }, get hint() { return tr('wizard.onlyMicMonitoringSetupNo'); } },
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

const Counter: React.FC<{ label: string; value: number; max: number; onChange: (n: number) => void }> = ({ label, value, max, onChange }) => {
  const t = useT();
  return (
  <div className="flex items-center gap-3">
    <span className="text-ink">{label}</span>
    <Button size="sm" variant="outline" className="border-rule text-ink hover:bg-raise h-8 w-8 p-0"
      onClick={() => onChange(Math.max(0, value - 1))} disabled={value === 0} aria-label={t('wizard.fewer', { label })}>
      <Minus size={14} />
    </Button>
    <span className="w-6 text-center text-lg font-semibold text-ink tabular-nums">{value}</span>
    <Button size="sm" variant="outline" className="border-rule text-ink hover:bg-raise h-8 w-8 p-0"
      onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={t('wizard.more', { label })}>
      <Plus size={14} />
    </Button>
  </div>
);
};

/** One output with its test tone button. */
const OutputRow: React.FC<{
  title: string;
  output: OutputAssignment;
  devices: OutputDevice[];
  sinks: MultichannelSink[];
  testing: boolean;
  onOutput: (output: OutputAssignment) => void;
  onTest: () => void;
}> = ({ title, output, devices, sinks, testing, onOutput, onTest }) => {
  const t = useT();
  return (
    <div className="space-y-2 rounded-md bg-raise p-3">
      <span className="text-sm font-medium text-ink">{title}</span>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-64 flex-1">
          <OutputSelect output={output} devices={devices} sinks={sinks} onOutput={onOutput} />
        </div>
        <Button variant="outline" className="border-rule text-ink hover:bg-raise" disabled={testing} title={t('wizard.testTitle')} onClick={onTest}>
          <Volume2 size={16} className="mr-1" /> {t('wizard.test')}
        </Button>
      </div>
    </div>
  );
};

export const SetupWizard: React.FC<SetupWizardProps> = ({ open, onOpenChange, onApplied, isConnected }) => {
  const { toast } = useToast();
  const [step, setStep] = useState(0);
  const [state, setState] = useState<WizardState>(loadInitialWizardState);
  const [confirmApply, setConfirmApply] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restoreDate, setRestoreDate] = useState('');
  const [found, setFound] = useState<FoundMixer[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [testing, setTesting] = useState<number | null>(null);
  const t = useT();
  const playoutOnly = state.mode === 'playout';
  // Only the playout: no microphones, monitoring or mixer
  const pages = playoutOnly ? PLAYOUT_PAGES : STUDIO_PAGES;
  const page = pages[step];
  const usesPlayout = playoutOnly || state.software === 'playout';
  const { devices, sinks } = useOutputDevices(open && usesPlayout && page === 3);
  const [backupDates, setBackupDates] = useState(getBackupDates);

  // Start from the current configuration every time the wizard opens
  // (adjusting state during render, so the first frame already shows fresh values).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setState(loadInitialWizardState());
      setBackupDates(getBackupDates());
      setFound(null);
      setStep(0);
    }
  }

  const decks = playoutDecks(state.players);
  const errors = useMemo(() => validateWizard(state), [state]);
  const changes = useMemo(() => (page === 5 ? describeChanges(state) : null), [state, page]);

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
      if (!playoutOnly && state.writeNamesToMixer && isConnected) {
        try {
          const count = await writeNamesToMixer(state);
          namesNote = t('wizard.channelNamesSentToThe', { count });
        } catch (error) {
          namesNote = t('wizard.channelNamesWereNotSent', { value: error instanceof Error ? error.message : 'error' });
        }
      }
      toast({ title: t('wizard.setupComplete'), description: t('wizard.yourConfigurationHasBeenSaved', { namesNote }) });
      setConfirmApply(false);
      onApplied(state);
      onOpenChange(false);
    } catch (error) {
      toast({ title: t('wizard.setupFailed'), description: error instanceof Error ? error.message : t('ui.unknownError'), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = () => {
    try {
      restoreBackup(restoreDate || undefined);
      toast({ title: t('wizard.settingsRestored'), description: t('wizard.theConfigurationFromBeforeThe') });
      setConfirmRestore(false);
      onApplied(null);
      onOpenChange(false);
    } catch (error) {
      toast({ title: t('ui.restoreFailed'), description: error instanceof Error ? error.message : t('ui.unknownError'), variant: 'destructive' });
    }
  };

  const search = async () => {
    setSearching(true);
    try {
      const mixers = await findMixers();
      setFound(mixers);
      // Just one: that must be it
      if (mixers.length === 1) update({ mixerIP: mixers[0].ip });
    } catch (error) {
      toast({ title: t('wizard.searchFailed'), description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
    } finally {
      setSearching(false);
    }
  };

  const testOutput = async (index: number, output: OutputAssignment) => {
    setTesting(index);
    try {
      // The tone comes out on the mixer: never over a programme
      if (isOnAir(playoutService.getSnapshot())) throw new Error(t('wizard.testOnAir'));
      await playTestTone(output);
    } catch (error) {
      toast({ title: t('wizard.testFailed'), description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
    } finally {
      setTesting(null);
    }
  };

  const addFolder = async () => {
    const folder = await window.electronAPI?.playout?.pickFolder();
    if (folder) setState(prev => (prev.libraryFolders.includes(folder) ? prev : { ...prev, libraryFolders: [...prev.libraryFolders, folder] }));
  };

  const titleOf = (p: number) => (playoutOnly && p === 1 ? t('wizard.folders') : STEPS[p].title);

  /** Where a wizard player plays: chosen here, or what its player has now. */
  const outputOf = (player: WizardState['players'][number], index: number): OutputAssignment | null => {
    const deck = decks[index];
    return player.output ?? (deck ? playoutService.getSettings().decks[deck].output : null);
  };

  const isLastStep = step === pages.length - 1;

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="bg-paper-2 border-rule text-ink max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-ink">
              <Wand2 className="text-muted" size={20} />
              {t('wizard.studioSetupWizard')}
            </DialogTitle>
            <DialogDescription className="text-ink-2">
              {t('wizard.stepOf', { step: step + 1, length: pages.length, title: titleOf(page) })}
            </DialogDescription>
          </DialogHeader>

          {/* Step indicator */}
          <ol className={`grid gap-1 ${playoutOnly ? 'grid-cols-4' : 'grid-cols-6'}`} aria-label={t('wizard.wizardSteps')}>
            {pages.map((p, i) => ({ title: titleOf(p), icon: STEPS[p].icon, i })).map(({ title, icon: Icon, i }) => (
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
            {page === 0 && (
              <div className="space-y-4 text-ink-2">
                <p>
                  {t('wizard.thisWizardSetsUpThe')}
                </p>
                <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t('wizard.mode')}>
                  {(['studio', 'playout'] as const).map(mode => (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={state.mode === mode}
                      onClick={() => update({ mode })}
                      className={`rounded-lg border bg-raise p-3 text-left transition-colors ${state.mode === mode ? 'border-ink' : 'border-rule hover:border-rule-2'}`}
                    >
                      <div className="font-medium text-ink">{t(mode === 'studio' ? 'wizard.modeStudio' : 'wizard.modePlayout')}</div>
                      <div className="mt-1 text-xs text-muted">{t(mode === 'studio' ? 'wizard.modeStudioHint' : 'wizard.modePlayoutHint')}</div>
                    </button>
                  ))}
                </div>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  <li>{t('wizard.nothingIsSavedUntilYou')}</li>
                  <li>{t('wizard.yourCurrentSettingsAreBacked')}</li>
                  {!playoutOnly && <li>{t('wizard.theWizardNeverLoadsOr')}</li>}
                  {!playoutOnly && <li>{t('wizard.channelNamesAreOnlySent')}</li>}
                </ul>
                {backupDates.length > 0 && (
                  <div className="flex flex-col gap-3 rounded-md border border-rule bg-paper-3 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="flex items-center gap-2 text-sm">
                      <History size={16} className="text-muted" />
                      {t('wizard.backups')}
                    </p>
                    <select value={restoreDate || backupDates[0]} onChange={e => setRestoreDate(e.target.value)} className={selectClass} aria-label={t('wizard.backups')}>
                      {backupDates.map(date => <option key={date} value={date}>{new Date(date).toLocaleString(locale())}</option>)}
                    </select>
                    <Button size="sm" variant="outline" className="border-rule text-ink hover:bg-raise"
                      onClick={() => setConfirmRestore(true)}>
                      {t('wizard.restoreBackup')}
                    </Button>
                  </div>
                )}
              </div>
            )}

            {page === 1 && (
              <div className="space-y-4">
                <div className={`grid gap-2 sm:grid-cols-2 ${playoutOnly ? 'hidden' : ''}`}>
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
                {usesPlayout && (
                  <p className="text-sm text-ink-2">
                    {t(playoutOnly ? 'wizard.playoutOnlyHelp' : 'wizard.playoutHelp')}
                  </p>
                )}
                {usesPlayout && window.electronAPI?.playout && (
                  <div className="space-y-2 rounded-md border border-rule p-3">
                    <p className="text-sm font-medium text-ink">{t('wizard.folders')}</p>
                    {state.libraryFolders.map(folder => (
                      <div key={folder} className="flex items-center gap-2 rounded-md bg-raise px-3 py-1.5 text-sm text-ink">
                        <span className="min-w-0 flex-1 truncate font-mono" title={folder}>{folder}</span>
                        <button type="button" className="text-muted hover:text-ink" aria-label={t('wizard.removeFolder', { folder })}
                          onClick={() => update({ libraryFolders: state.libraryFolders.filter(f => f !== folder) })}>
                          <X size={16} />
                        </button>
                      </div>
                    ))}
                    <Button size="sm" variant="outline" className="border-rule text-ink hover:bg-raise" onClick={() => void addFolder()}>
                      <FolderPlus size={16} className="mr-1" /> {t('wizard.addFolder')}
                    </Button>
                  </div>
                )}
                {!playoutOnly && state.software === 'http' && (
                  <p className="text-sm text-ink-2">
                    {t('wizard.theUrlMethodAndHeaders')}{' '}<code>{'{command}'}</code>.
                  </p>
                )}
                {!playoutOnly && (state.software === 'mairlist' || state.software === 'radiodj') && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="wiz-host" className="text-ink">{t('ui.host')}</Label>
                      <Input id="wiz-host" value={state.host} onChange={e => update({ host: e.target.value })} className={inputClass} placeholder="localhost" />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="wiz-port" className="text-ink">{t('ui.port')}</Label>
                      <Input id="wiz-port" type="number" value={state.port} onChange={e => update({ port: Number(e.target.value) })} className={inputClass} />
                    </div>
                    {state.software === 'mairlist' && (
                      <div className="space-y-1">
                        <Label htmlFor="wiz-user" className="text-ink">{t('wizard.usernameOptional')}</Label>
                        <Input id="wiz-user" value={state.username} onChange={e => update({ username: e.target.value })} className={inputClass} />
                      </div>
                    )}
                    <div className="space-y-1">
                      <Label htmlFor="wiz-pass" className="text-ink">
                        {state.software === 'radiodj' ? t('wizard.authKey') : t('wizard.passwordOptional')}
                      </Label>
                      <Input id="wiz-pass" type="password" value={state.password} onChange={e => update({ password: e.target.value })} className={inputClass} />
                    </div>
                  </div>
                )}
              </div>
            )}

            {page === 2 && (
              <div className="space-y-4">
                <Counter label={t('wizard.microphones')} value={state.mics.length} max={MAX_MICS} onChange={setMicCount} />
                {state.mics.length > 0 && (
                  <div className="space-y-2">
                    {state.mics.map((mic, i) => (
                      <div key={i} className="flex flex-wrap items-center gap-2 rounded-md bg-raise p-2">
                        <span className="w-14 text-sm text-muted">{t('wizard.mic', { i: i + 1 })}</span>
                        <ChannelSelect value={mic.channel} onChange={channel => updateMic(i, { channel })} />
                        <Input value={mic.name} maxLength={12} onChange={e => updateMic(i, { name: clampName(e.target.value) })}
                          className={`${inputClass} h-9 w-40`} aria-label={t('wizard.micName', { i: i + 1 })} />
                      </div>
                    ))}
                  </div>
                )}
                {state.mics.length > 0 && (
                  <div className="space-y-2 rounded-md border border-rule p-3">
                    <p className="text-sm font-medium text-ink">{t('wizard.whenAMicIsOpen')}</p>
                    <div className="flex flex-wrap items-center gap-3">
                      <select value={state.speakerMuteType} onChange={e => update({ speakerMuteType: e.target.value as WizardState['speakerMuteType'] })} className={selectClass}>
                        <option value="bus">{t('wizard.bus')}</option>
                        <option value="muteGroup">{t('wizard.muteGroup')}</option>
                        <option value="none">{t('wizard.nothingOnlyShowOnAir')}</option>
                      </select>
                      {state.speakerMuteType === 'bus' && (
                        <select value={state.speakerMuteBus} onChange={e => update({ speakerMuteBus: Number(e.target.value) })} className={selectClass} aria-label={t('wizard.bus')}>
                          {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{t('wizard.bus2', { n })}</option>)}
                        </select>
                      )}
                      {state.speakerMuteType === 'muteGroup' && (
                        <select value={state.speakerMuteGroup} onChange={e => update({ speakerMuteGroup: Number(e.target.value) })} className={selectClass} aria-label={t('wizard.muteGroup')}>
                          {[1, 2, 3, 4].map(n => <option key={n} value={n}>{t('wizard.muteGroup2', { n })}</option>)}
                        </select>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {page === 3 && playoutOnly && (
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <span className="text-ink">{t('outputs.numberOfPlayers')}</span>
                  <select value={state.deckCount} onChange={e => update({ deckCount: e.target.value === '3' ? 3 : 2 })} className={selectClass} aria-label={t('outputs.numberOfPlayers')}>
                    <option value={2}>A + B</option>
                    <option value={3}>A + B + C</option>
                  </select>
                </div>
                {DECK_IDS.slice(0, state.deckCount).map((id, i) => (
                  <OutputRow key={id} title={t('wizard.playerN', { id })} output={state.deckOutputs[id]} devices={devices} sinks={sinks} testing={testing !== null}
                    onOutput={output => update({ deckOutputs: { ...state.deckOutputs, [id]: output } })} onTest={() => void testOutput(i, state.deckOutputs[id])} />
                ))}
                <OutputRow title={t('panel.outputCartwall')} output={state.cartOutput} devices={devices} sinks={sinks} testing={testing !== null}
                  onOutput={cartOutput => update({ cartOutput })} onTest={() => void testOutput(DECK_IDS.length, state.cartOutput)} />
              </div>
            )}

            {page === 3 && !playoutOnly && (
              <div className="space-y-4">
                <Counter label={t('wizard.audioPlayers')} value={state.players.length} max={state.software === 'playout' ? MAX_PLAYOUT_PLAYERS : MAX_PLAYERS} onChange={setPlayerCount} />
                {state.software === 'none' && state.players.length > 0 && (
                  <p className="text-sm text-warn">{t('wizard.noRadioSoftwareSelectedPlayers')}</p>
                )}
                {state.software === 'playout' && state.players.length > MAX_PLAYOUT_PLAYERS && (
                  <p className="text-sm text-warn">{t('wizard.theBuiltInPlayoutHas', { MAX_PLAYOUT_PLAYERS })}</p>
                )}
                {state.players.map((p, i) => (
                  <div key={i} className="space-y-2 rounded-md bg-raise p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="w-16 text-sm text-muted">{t('wizard.player')}{' '}{(state.software === 'playout' && decks[i]) || i + 1}</span>
                      <ChannelSelect value={p.channel} onChange={channel => updatePlayer(i, { channel })} />
                      {p.isStereo && <span className="text-xs text-muted">{t('wizard.ch', { value: p.channel + 1 })}</span>}
                      <Input value={p.name} maxLength={12} onChange={e => updatePlayer(i, { name: clampName(e.target.value) })}
                        className={`${inputClass} h-9 w-40`} aria-label={t('wizard.playerName', { i: i + 1 })} />
                      <label className="flex items-center gap-2 text-sm text-ink-2">
                        <Switch checked={p.isStereo} onCheckedChange={isStereo => updatePlayer(i, { isStereo })} />
                        Stereo
                      </label>
                    </div>
                    {state.software === 'playout' && outputOf(p, i) && (
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="min-w-64 flex-1">
                          <OutputSelect output={outputOf(p, i)!} devices={devices} sinks={sinks} onOutput={output => updatePlayer(i, { output })} />
                        </div>
                        <Button variant="outline" className="border-rule text-ink hover:bg-raise" disabled={testing !== null}
                          title={t('wizard.testTitle')} onClick={() => void testOutput(i, outputOf(p, i)!)}>
                          <Volume2 size={16} className="mr-1" /> {t('wizard.test')}
                        </Button>
                      </div>
                    )}
                    {sendsCommands(state.software) && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label className="text-xs text-muted">{t('wizard.faderUpCommand')}</Label>
                          <Input value={p.startCommand} onChange={e => updatePlayer(i, { startCommand: e.target.value })} className={`${inputClass} h-9 font-mono text-sm`} />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted">{t('wizard.faderDownCommandOptional')}</Label>
                          <Input value={p.stopCommand} onChange={e => updatePlayer(i, { stopCommand: e.target.value })} className={`${inputClass} h-9 font-mono text-sm`} />
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {page === 4 && (
              <div className="space-y-4">
                <div className="space-y-3 rounded-md border border-rule p-3">
                  <label className="flex items-center gap-3 text-ink">
                    <Switch checked={state.busMeterEnabled} onCheckedChange={busMeterEnabled => update({ busMeterEnabled })} />
                    {t('wizard.showAMeterForMy')}
                  </label>
                  {state.busMeterEnabled && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select value={state.busMeterBus} onChange={e => update({ busMeterBus: Number(e.target.value) })} className={selectClass} aria-label={t('wizard.monitorBus')}>
                        {[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{t('wizard.bus2', { n })}</option>)}
                      </select>
                      <Input value={state.busMeterLabel} onChange={e => update({ busMeterLabel: e.target.value })} className={`${inputClass} h-9 w-32`} aria-label={t('wizard.busLabel')} />
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <Label htmlFor="wiz-main" className="text-ink">{t('wizard.mainLrLabel')}</Label>
                    <Input id="wiz-main" value={state.mainLabel} onChange={e => update({ mainLabel: e.target.value })} className={`${inputClass} h-9 w-32`} />
                  </div>
                </div>
                <div className="space-y-3 rounded-md border border-rule p-3">
                  <label className="flex items-center gap-3 text-ink">
                    <Switch checked={state.autoConnect} onCheckedChange={autoConnect => update({ autoConnect })} />
                    {t('wizard.connectToTheMixerAutomatically')}
                  </label>
                  {state.autoConnect && (
                    <div className="space-y-1">
                      <Label htmlFor="wiz-ip" className="text-ink">{t('wizard.mixerIpAddress')}</Label>
                      <div className="flex flex-wrap gap-2">
                        <Input id="wiz-ip" value={state.mixerIP} onChange={e => update({ mixerIP: e.target.value })} className={`${inputClass} w-48`} placeholder="192.168.1.10" />
                        <Button variant="outline" className="border-rule text-ink hover:bg-raise" disabled={searching} onClick={() => void search()}>
                          <Search size={16} className="mr-1" /> {searching ? t('wizard.searching') : t('wizard.search')}
                        </Button>
                      </div>
                      {found?.length === 0 && <p className="text-sm text-warn">{t('wizard.noneFound')}</p>}
                      {found?.map(mixer => (
                        <button key={mixer.ip} type="button" onClick={() => update({ mixerIP: mixer.ip })} aria-pressed={state.mixerIP === mixer.ip}
                          className={`flex w-full items-center gap-3 rounded-md border px-3 py-2 text-left text-sm ${state.mixerIP === mixer.ip ? 'border-ink bg-raise' : 'border-rule hover:bg-raise'}`}>
                          <span className="font-medium text-ink">{mixer.name || mixer.model}</span>
                          <span className="text-muted">{mixer.model}</span>
                          <span className="ml-auto font-mono text-ink-2">{mixer.ip}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {isLastStep && playoutOnly && (
              <div className="space-y-3 text-sm">
                <div className="rounded-md bg-raise p-3">
                  <div className="text-muted">{t('wizard.mode')}</div>
                  <div className="text-ink">{t('wizard.modePlayout')}</div>
                </div>
                <div className="rounded-md bg-raise p-3">
                  <div className="text-muted">{t('wizard.folders')}</div>
                  <div className="break-all text-ink">{state.libraryFolders.join(', ') || t('ui.none')}</div>
                </div>
                <div className="rounded-md bg-raise p-3">
                  <div className="text-muted">{t('ui.players')}</div>
                  <div className="text-ink">{DECK_IDS.slice(0, state.deckCount).join(' + ')}</div>
                </div>
                <p className="text-ink-2">{t('wizard.modePlayoutKeeps')}</p>
              </div>
            )}

            {isLastStep && !playoutOnly && changes && (
              <div className="space-y-4 text-sm">
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded-md bg-raise p-3">
                    <div className="text-muted">{t('wizard.software')}</div>
                    <div className="text-ink">
                      {SOFTWARE_OPTIONS.find(o => o.value === state.software)?.label}
                      {(state.software === 'mairlist' || state.software === 'radiodj') && ` @ ${state.host}:${state.port}`}
                    </div>
                  </div>
                  <div className="rounded-md bg-raise p-3">
                    <div className="text-muted">{t('wizard.microphones')}</div>
                    <div className="text-ink">
                      {state.mics.length === 0 ? t('ui.none') : state.mics.map(m => `${m.name} (ch ${m.channel})`).join(', ')}
                    </div>
                    {state.mics.length > 0 && (
                      <div className="text-xs text-muted">
                        {t('wizard.speakers')}{' '}{state.speakerMuteType === 'bus' ? t('wizard.muteBus', { speakerMuteBus: state.speakerMuteBus }) : state.speakerMuteType === 'muteGroup' ? t('wizard.muteGroup3', { speakerMuteGroup: state.speakerMuteGroup }) : t('wizard.indicatorOnly')}
                      </div>
                    )}
                  </div>
                  <div className="rounded-md bg-raise p-3 sm:col-span-2">
                    <div className="text-muted">{t('ui.players')}</div>
                    {state.players.length === 0 ? <div className="text-ink">{t('ui.none')}</div> : (
                      <ul className="text-ink">
                        {state.players.map((p, i) => (
                          <li key={i}>
                            {p.name} (ch {p.channel}{p.isStereo ? `/${p.channel + 1}` : ''})
                            {state.software === 'playout' && <span className="text-xs text-muted"> {t('wizard.faderStartOf', { id: decks[i] ?? '' })}</span>}
                            {sendsCommands(state.software) && <span className="font-mono text-xs text-muted"> {p.startCommand}{p.stopCommand && ` / ${p.stopCommand}`}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {changes.existingMappingCount > 0 && (
                  <div className="space-y-2 rounded-md border border-warn/40 bg-warn-soft p-3">
                    <p className="font-medium text-warn">{t('wizard.youAlreadyHaveFaderMapping', { existingMappingCount: changes.existingMappingCount })}</p>
                    <label className="flex items-start gap-2 text-ink">
                      <input type="radio" name="mapping-mode" checked={state.mappingMode === 'merge'} onChange={() => update({ mappingMode: 'merge' })} className="mt-1 accent-ok" />
                      <span>{t('wizard.keepMappingsOnOtherChannels')}</span>
                    </label>
                    <label className="flex items-start gap-2 text-ink">
                      <input type="radio" name="mapping-mode" checked={state.mappingMode === 'replace'} onChange={() => update({ mappingMode: 'replace' })} className="mt-1 accent-bad" />
                      <span>{t('wizard.removeAllExistingMappingsAnd')}</span>
                    </label>
                    <p className="text-xs text-muted">
                      {t('wizard.removedKeptAdded', { length: changes.removedMappings.length, keptMappingCount: changes.keptMappingCount, newMappingCount: changes.newMappingCount })}
                      {changes.removedMappings.length > 0 && t('wizard.removed', { value: changes.removedMappings.map(m => `${m.description} (ch ${m.channel})`).join(', ') })}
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
                    {t('wizard.alsoWriteTheseChannelNames')}
                    <span className="block text-xs text-muted">
                      {isConnected
                        ? t('wizard.changesTheNamesInThe')
                        : t('wizard.connectToTheMixerTo')}
                    </span>
                  </span>
                </label>

                {errors.length > 0 && (
                  <div className="rounded-md border border-bad/50 bg-bad-soft p-3">
                    <p className="mb-1 flex items-center gap-2 font-medium text-bad">
                      <AlertTriangle size={16} />{' '}{t('wizard.fixTheseBeforeApplying')}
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
              {step === 0 ? t('wizard.skipForNow') : <><ArrowLeft size={16} className="mr-1" />{' '}{t('wizard.back')}</>}
            </Button>
            {isLastStep ? (
              <Button onClick={() => setConfirmApply(true)} disabled={errors.length > 0 || busy}
                className="bg-primary hover:bg-primary/85 text-on-fill">
                <CheckCircle size={16} className="mr-1" />{' '}{t('wizard.applySetup')}
              </Button>
            ) : (
              <Button onClick={() => setStep(step + 1)} className="bg-primary hover:bg-primary/85 text-on-fill">
                {t('wizard.next')}{' '}<ArrowRight size={16} className="ml-1" />
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmApply}
        title={t('wizard.applySetup2')}
        description={
          <>
            <p>{t(playoutOnly ? 'wizard.applyPlayoutOnly' : 'wizard.thisReplacesYourRadioSoftware')}</p>
            <p>{t('wizard.aBackupOfTheCurrent')}</p>
          </>
        }
        confirmLabel={t('wizard.applySetup')}
        onConfirm={handleApply}
        onCancel={() => setConfirmApply(false)}
        busy={busy}
      />

      <ConfirmDialog
        open={confirmRestore}
        title={t('wizard.restoreBackup2')}
        description={<p>{t('wizard.restoreText', { date: backupDates.length ? new Date(restoreDate || backupDates[0]).toLocaleString(locale()) : '' })}</p>}
        confirmLabel={t('ui.restore')}
        onConfirm={handleRestore}
        onCancel={() => setConfirmRestore(false)}
      />
    </>
  );
};
