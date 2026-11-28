import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Circle, Mic, Square } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PlaylistItem, formatTime } from '@/lib/playout/model';
import { encodeWav } from '@/lib/playout/wav';
import { playoutService } from '@/services/playout/playoutService';
import { Capture, startCapture } from '@/services/playout/voiceCapture';
import { usePlayout } from '@/hooks/usePlayout';
import { useToast } from '@/hooks/use-toast';
import { VoiceInputSelect } from './VoiceInputSelect';

const FIELD = 'border-rule bg-raise text-ink';
const ITEM = 'text-ink hover:bg-raise-2';
/** A voice track longer than this is surely a forgotten recording. */
const MAX_SECONDS = 15 * 60;

interface Recording {
  wav: ArrayBuffer;
  url: string;
  seconds: number;
}

interface VoiceTrackRecorderProps {
  /** Called with the new playlist item, to open it in the voice track editor. */
  onRecorded?: (item: PlaylistItem) => void;
}

/**
 * Records a voice track from the chosen input as WAV (exact length from the first byte,
 * which the players need for their countdowns) and puts it in the playlist.
 */
export const VoiceTrackRecorder: React.FC<VoiceTrackRecorderProps> = ({ onRecorded }) => {
  const playout = usePlayout();
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<'next' | 'end'>('next');
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [result, setResult] = useState<Recording | null>(null);
  const [saving, setSaving] = useState(false);
  const capture = useRef<{ capture: Capture; startedAt: number } | null>(null);
  const { toast } = useToast();
  const desktop = !!window.electronAPI?.broadcast;

  const discard = useCallback(() => {
    setResult(previous => {
      if (previous) URL.revokeObjectURL(previous.url);
      return null;
    });
  }, []);

  const finish = useCallback(async () => {
    const current = capture.current;
    if (!current) return;
    capture.current = null;
    setRecording(false);
    setLevel(0);
    const { samples, sampleRate } = await current.capture.stop();
    if (samples.length < sampleRate / 2) {
      toast({ title: 'Too short', description: 'The recording was shorter than half a second.' });
      return;
    }
    const wav = encodeWav([samples], sampleRate);
    setResult({ wav, url: URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })), seconds: samples.length / sampleRate });
  }, [toast]);

  const start = async () => {
    discard();
    try {
      const started = await startCapture(playout.settings.voiceInput, reason => {
        toast({ title: 'Recording stopped', description: reason, variant: 'destructive' });
        void finish();
      });
      capture.current = { capture: started, startedAt: Date.now() };
      setElapsed(0);
      setRecording(true);
    } catch (error) {
      toast({ title: 'Cannot record', description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
    }
  };

  // Timer and input level while recording
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => {
      const current = capture.current;
      if (!current) return;
      const seconds = (Date.now() - current.startedAt) / 1000;
      setElapsed(seconds);
      setLevel(current.capture.level());
      if (seconds >= MAX_SECONDS) void finish();
    }, 100);
    return () => clearInterval(timer);
  }, [recording, finish]);

  // Closing the dialog stops a recording and forgets an unsaved one
  const handleOpenChange = (next: boolean) => {
    if (!next) {
      if (capture.current) void finish().then(discard);
      else discard();
    }
    setOpen(next);
  };

  // Never keep the input open after the playlist goes away
  useEffect(() => () => {
    const current = capture.current;
    capture.current = null;
    void current?.capture.stop();
  }, []);

  const save = async () => {
    const api = window.electronAPI?.broadcast;
    if (!result || !api) return;
    setSaving(true);
    try {
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
      const path = await api.saveVoiceTrack(result.wav, `voicetrack-${stamp}`);
      const index = place === 'next' ? playoutService.nextInsertIndex() : playoutService.getSettings().playlist.length;
      const item = playoutService.addVoiceTrack(path, result.seconds, index);
      discard();
      setOpen(false);
      // Straight on to placing it between the items around it
      onRecorded?.(item);
    } catch (error) {
      toast({ title: 'Not saved', description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const meter = Math.min(100, Math.round(Math.sqrt(level) * 100));

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <button
          type="button"
          disabled={!desktop}
          title={desktop ? 'Record a voice track' : 'Voice tracks need the desktop app'}
          className="flex items-center gap-1 rounded px-2 py-1 text-sm text-muted hover:bg-raise-2 hover:text-ink disabled:opacity-40"
        >
          <Mic size={15} /> Voice track
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-lg border-rule bg-paper-2 text-ink">
        <DialogHeader>
          <DialogTitle>Record a voice track</DialogTitle>
          <DialogDescription className="text-ink-2">
            Saved on this computer and added to the playlist; then the voice track editor opens to place it between the items
            around it.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5">
          <Label>Input</Label>
          <VoiceInputSelect value={playout.settings.voiceInput} onChange={input => playoutService.setVoiceInput(input)} disabled={recording} />
          <p className="text-xs text-muted">
            On Linux a multichannel interface (XR18) is listed per USB channel: pick the channel of your microphone.
          </p>
        </div>

        <div className="flex items-center gap-4 rounded-md border border-rule p-4">
          {recording ? (
            <Button onClick={() => void finish()} className="gap-2 bg-bad text-on-fill hover:opacity-90">
              <Square size={14} /> Stop
            </Button>
          ) : (
            <Button onClick={() => void start()} className="gap-2" disabled={saving}>
              <Circle size={14} className="fill-current text-bad" /> {result ? 'Record again' : 'Record'}
            </Button>
          )}
          <span className={`font-mono text-2xl tabular-nums ${recording ? 'text-bad' : 'text-ink-2'}`}>
            {formatTime(recording ? elapsed : result?.seconds ?? 0)}
          </span>
          <div className="h-2 flex-1 overflow-hidden rounded bg-raise" aria-hidden>
            <div
              className={`h-full transition-[width] duration-75 ${level > 0.9 ? 'bg-bad' : level > 0.5 ? 'bg-warn' : 'bg-ok'}`}
              style={{ width: `${recording ? meter : 0}%` }}
            />
          </div>
        </div>

        {result && (
          <div className="space-y-3">
            <audio src={result.url} controls className="w-full" />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Select value={place} onValueChange={v => setPlace(v as 'next' | 'end')}>
                <SelectTrigger className={`${FIELD} w-56`} aria-label="Where in the playlist">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-rule bg-paper-2">
                  <SelectItem value="next" className={ITEM}>As the next item</SelectItem>
                  <SelectItem value="end" className={ITEM}>At the end of the playlist</SelectItem>
                </SelectContent>
              </Select>
              <div className="flex gap-2">
                <Button variant="outline" className="border-rule bg-raise text-ink hover:bg-raise-2 hover:text-ink" onClick={discard}>
                  Discard
                </Button>
                <Button onClick={() => void save()} disabled={saving}>
                  {saving ? 'Saving…' : 'Add and edit'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
