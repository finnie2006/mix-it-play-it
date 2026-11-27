/**
 * End-user lock password. Only a salted PBKDF2-SHA256 hash is stored in
 * localStorage ('advancedSettings'); older versions stored the plain password,
 * which is converted on startup (migrateLegacyPassword).
 */

const STORAGE_KEY = 'advancedSettings';
const ITERATIONS = 210_000;
const HASH_BITS = 256;

interface StoredLock {
  passwordProtectionEnabled?: boolean;
  passwordHash?: string;
  passwordSalt?: string;
  /** Legacy plain-text password, removed by migrateLegacyPassword() */
  password?: string;
  [key: string]: unknown;
}

const toHex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex: string) => new Uint8Array((hex.match(/.{2}/g) ?? []).map(h => parseInt(h, 16)));

function readStored(): StoredLock {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') as StoredLock;
  } catch {
    return {};
  }
}

function writeStored(settings: StoredLock) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

async function derive(password: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: ITERATIONS },
    key,
    HASH_BITS,
  );
  return toHex(new Uint8Array(bits));
}

/** Constant-time comparison of two hex strings. */
function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function hashPassword(password: string): Promise<{ passwordHash: string; passwordSalt: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { passwordHash: await derive(password, salt), passwordSalt: toHex(salt) };
}

/** True when the lock is on and a password (hashed or legacy) is set. */
export function isPasswordProtectionEnabled(): boolean {
  const s = readStored();
  return !!s.passwordProtectionEnabled && (!!s.passwordHash || !!s.password?.trim());
}

export function hasStoredPassword(): boolean {
  const s = readStored();
  return !!s.passwordHash || !!s.password?.trim();
}

export async function verifyPassword(entered: string): Promise<boolean> {
  const s = readStored();
  if (s.passwordHash && s.passwordSalt) {
    return sameHex(await derive(entered, fromHex(s.passwordSalt)), s.passwordHash);
  }
  if (s.password) {
    const ok = entered === s.password;
    if (ok) await migrateLegacyPassword();
    return ok;
  }
  return false;
}

/**
 * Updates the lock. `newPassword` undefined keeps the current password;
 * turning protection off removes the stored hash.
 */
export async function setPasswordProtection(enabled: boolean, newPassword?: string): Promise<void> {
  const s = readStored();
  delete s.password;
  if (!enabled) {
    delete s.passwordHash;
    delete s.passwordSalt;
  } else if (newPassword !== undefined) {
    Object.assign(s, await hashPassword(newPassword));
  }
  s.passwordProtectionEnabled = enabled;
  writeStored(s);
}

/** Replaces a plain-text password left by an older version with its hash. */
export async function migrateLegacyPassword(): Promise<void> {
  const s = readStored();
  if (typeof s.password !== 'string') return;
  if (s.password.trim() && !s.passwordHash) {
    Object.assign(s, await hashPassword(s.password));
  }
  delete s.password;
  writeStored(s);
}
