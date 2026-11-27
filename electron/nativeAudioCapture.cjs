// Multichannel audio capture for the RTA via PipeWire (Linux).
//
// Chromium's Linux audio backend only opens inputs as stereo, so in the app an
// XR18/X18 (18 USB inputs) only ever shows USB channels 1-2. pw-record can open
// the device with all of its channels; this module streams ONE selected channel
// (or the average of all) to the renderer, which feeds it into the analyser.
// Capture only: nothing is ever played back or sent to the mixer.
//
// Besides real inputs it also lists the playback side of multichannel outputs
// ("monitor"): what the computer sends to the mixer's USB returns. A mixer channel
// whose source is USB return 1/2 never comes back on USB input 1/2 (those carry
// the analog preamps by default), so this is how the RTA can still see it.

const { execFile, spawn } = require('child_process');

const BYTES_PER_SAMPLE = 4; // f32
const SEND_EVERY_SAMPLES = 1024; // ~21 ms at 48 kHz
const MAX_CHANNELS = 64;

function run(cmd, args, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 }, (error, stdout) => {
      if (error) reject(error);
      else resolve(stdout);
    });
  });
}

/**
 * Audio inputs and playback outputs PipeWire knows about, with their real channel count.
 * kind 'playback' means: record what is being played into that output. Empty when unavailable.
 */
async function listSources() {
  if (process.platform !== 'linux') return [];
  let dump;
  try {
    dump = JSON.parse(await run('pw-dump', []));
  } catch {
    return []; // PipeWire tools not installed or not running
  }
  return dump
    .map(obj => obj?.info?.props)
    .filter(props => props && (props['media.class'] === 'Audio/Source' || props['media.class'] === 'Audio/Sink') && props['node.name'])
    .map(props => ({
      name: String(props['node.name']),
      description: String(props['node.description'] || props['node.nick'] || props['node.name']),
      channels: Math.max(1, Math.min(MAX_CHANNELS, Number(props['audio.channels']) || 2)),
      kind: props['media.class'] === 'Audio/Sink' ? 'playback' : 'input',
    }));
}

class NativeCapture {
  constructor() {
    this.proc = null;
    this.channel = 0;
    this.channels = 0;
  }

  get active() {
    return this.proc !== null;
  }

  /**
   * Starts capturing `source` (a node name from listSources) at `rate` Hz.
   * onData receives mono Float32Array chunks; onEnd(reason) when capture stops by itself.
   */
  async start({ source, rate, channel }, onData, onEnd) {
    this.stop();
    const sources = await listSources();
    const info = sources.find(s => s.name === source);
    if (!info) throw new Error(`Audio source not found: ${source}`);
    const sampleRate = Number(rate);
    if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000) {
      throw new Error(`Invalid sample rate: ${rate}`);
    }

    this.channels = info.channels;
    this.setChannel(channel);

    const proc = spawn('pw-record', [
      '--target', info.name,
      '--channels', String(info.channels),
      '--rate', String(sampleRate),
      '--format', 'f32',
      '--latency', '20ms',
      '--media-category', 'Capture',
      '--media-role', 'Production',
      // Record the sink's monitor instead of playing into it
      ...(info.kind === 'playback' ? ['-P', '{ stream.capture.sink=true }'] : []),
      '-',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    this.proc = proc;

    const frameBytes = info.channels * BYTES_PER_SAMPLE;
    let leftover = Buffer.alloc(0);
    let pending = new Float32Array(SEND_EVERY_SAMPLES * 2);
    let pendingCount = 0;
    let stderr = '';

    proc.stdout.on('data', chunk => {
      const data = leftover.length ? Buffer.concat([leftover, chunk]) : chunk;
      const frames = Math.floor(data.length / frameBytes);
      leftover = data.subarray(frames * frameBytes);

      const channels = this.channels;
      const selected = this.channel;
      for (let f = 0; f < frames; f++) {
        const base = f * frameBytes;
        let sample;
        if (selected === 'mix') {
          sample = 0;
          for (let c = 0; c < channels; c++) sample += data.readFloatLE(base + c * BYTES_PER_SAMPLE);
          sample /= channels;
        } else {
          sample = data.readFloatLE(base + selected * BYTES_PER_SAMPLE);
        }
        if (pendingCount === pending.length) {
          const grown = new Float32Array(pending.length * 2);
          grown.set(pending);
          pending = grown;
        }
        pending[pendingCount++] = sample;
      }

      if (pendingCount >= SEND_EVERY_SAMPLES) {
        onData(pending.slice(0, pendingCount));
        pendingCount = 0;
      }
    });

    proc.stderr.on('data', chunk => {
      stderr = (stderr + chunk.toString()).slice(-2000);
    });

    const finished = reason => {
      if (this.proc !== proc) return; // replaced or stopped on purpose
      this.proc = null;
      onEnd(reason);
    };
    proc.on('error', error => finished(error.code === 'ENOENT' ? 'pw-record is not installed' : error.message));
    proc.on('exit', code => finished(code === 0 ? 'Capture ended' : `pw-record stopped (code ${code}) ${stderr.trim()}`.trim()));

    return { label: info.description, channelCount: info.channels, kind: info.kind };
  }

  /** Channel index (0-based) or 'mix'. Takes effect on the next chunk. */
  setChannel(channel) {
    if (channel === 'mix') {
      this.channel = 'mix';
    } else {
      const index = Number(channel);
      this.channel = Number.isInteger(index) && index >= 0 && index < this.channels ? index : 0;
    }
  }

  stop() {
    const proc = this.proc;
    this.proc = null;
    if (proc) proc.kill('SIGTERM');
  }
}

module.exports = { listSources, NativeCapture };
