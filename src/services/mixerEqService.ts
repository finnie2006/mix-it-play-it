/**
 * Applies a suggested room EQ to the mixer, with a backup of what was there.
 * The previous EQ is read from the mixer and stored before anything is written,
 * so "restore" puts back the exact values, also after an app restart.
 */
import { bridgeClient } from './bridgeClient';
import {
  MixerEqState,
  MixerEqTarget,
  eqAddresses,
  eqMessages,
  stateFromValues,
  statesMatch,
} from '@/lib/rta/mixerEq';

const BACKUP_KEY = 'rta-eq-backup';
const REPLY_TIMEOUT_MS = 1500;
const WRITE_GAP_MS = 10;

export interface EqBackup {
  target: MixerEqTarget;
  state: MixerEqState;
  savedAt: number;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function readValue(address: string): Promise<number> {
  const reply = await bridgeClient.request(
    { type: 'osc', address, args: [] },
    m => m.type === 'osc' && m.address === address,
    REPLY_TIMEOUT_MS,
  );
  const value = reply.args?.[0]?.value;
  if (typeof value !== 'number') throw new Error(`Unexpected reply for ${address}`);
  return value;
}

export async function readMixerEq(target: MixerEqTarget): Promise<MixerEqState> {
  const values: number[] = [];
  try {
    for (const address of eqAddresses(target)) values.push(await readValue(address));
  } catch {
    throw new Error('The mixer did not answer. Check that it is connected and try again.');
  }
  return stateFromValues(values);
}

async function writeAndVerify(target: MixerEqTarget, state: MixerEqState): Promise<void> {
  for (const message of eqMessages(target, state)) {
    if (!bridgeClient.send({ type: 'osc', ...message })) throw new Error('Lost the connection to the mixer.');
    await sleep(WRITE_GAP_MS);
  }
  const written = await readMixerEq(target);
  if (!statesMatch(written, state)) {
    throw new Error('The mixer reports different EQ values than were sent. Check the EQ on the mixer.');
  }
}

type BackupStore = Partial<Record<MixerEqTarget, EqBackup>>;

function loadBackups(): BackupStore {
  try {
    const store = JSON.parse(localStorage.getItem(BACKUP_KEY) || '{}');
    return store && typeof store === 'object' && !Array.isArray(store) ? store : {};
  } catch {
    return {};
  }
}

const saveBackups = (store: BackupStore) => localStorage.setItem(BACKUP_KEY, JSON.stringify(store));

/** The EQ that was on `target` before the app first changed it. */
export function getEqBackup(target: MixerEqTarget): EqBackup | null {
  const backup = loadBackups()[target];
  return backup?.state?.bands?.length ? backup : null;
}

/**
 * Writes `state` to `target`. The first time, the current EQ is read and saved
 * so it can be restored; nothing is written when it cannot be read. Applying
 * again keeps that original backup instead of saving the app's own EQ over it.
 */
export async function applyMixerEq(target: MixerEqTarget, state: MixerEqState): Promise<EqBackup> {
  let backup = getEqBackup(target);
  if (!backup) {
    backup = { target, state: await readMixerEq(target), savedAt: Date.now() };
    saveBackups({ ...loadBackups(), [target]: backup });
  }
  await writeAndVerify(target, state);
  return backup;
}

export async function restoreMixerEq(target: MixerEqTarget): Promise<EqBackup> {
  const backup = getEqBackup(target);
  if (!backup) throw new Error('There is no saved EQ to restore.');
  await writeAndVerify(target, backup.state);
  const store = loadBackups();
  delete store[target];
  saveBackups(store);
  return backup;
}
