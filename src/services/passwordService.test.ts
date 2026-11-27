import { describe, expect, it } from 'vitest';
import {
  isPasswordProtectionEnabled,
  migrateLegacyPassword,
  setPasswordProtection,
  verifyPassword,
} from './passwordService';

const stored = () => JSON.parse(localStorage.getItem('advancedSettings') || '{}');

describe('passwordService', () => {
  it('stores only a salted hash, never the password', async () => {
    await setPasswordProtection(true, 'studio-geheim');
    const s = stored();
    expect(JSON.stringify(s)).not.toContain('studio-geheim');
    expect(s.passwordHash).toMatch(/^[0-9a-f]{64}$/);
    expect(s.passwordSalt).toMatch(/^[0-9a-f]{32}$/);
    expect(isPasswordProtectionEnabled()).toBe(true);
  });

  it('verifies the right password and rejects others', async () => {
    await setPasswordProtection(true, 'studio-geheim');
    expect(await verifyPassword('studio-geheim')).toBe(true);
    expect(await verifyPassword('studio-geheim ')).toBe(false);
    expect(await verifyPassword('')).toBe(false);
  });

  it('uses a different salt each time', async () => {
    await setPasswordProtection(true, 'same');
    const first = stored().passwordHash;
    await setPasswordProtection(true, 'same');
    expect(stored().passwordHash).not.toBe(first);
  });

  it('keeps the current password when no new one is given', async () => {
    await setPasswordProtection(true, 'first');
    await setPasswordProtection(true);
    expect(await verifyPassword('first')).toBe(true);
  });

  it('removes the hash when protection is turned off', async () => {
    await setPasswordProtection(true, 'first');
    await setPasswordProtection(false);
    expect(stored().passwordHash).toBeUndefined();
    expect(isPasswordProtectionEnabled()).toBe(false);
    expect(await verifyPassword('first')).toBe(false);
  });

  it('keeps unrelated advanced settings', async () => {
    localStorage.setItem('advancedSettings', JSON.stringify({ autoConnectEnabled: true, autoConnectIP: '192.168.1.10' }));
    await setPasswordProtection(true, 'x1234');
    expect(stored()).toMatchObject({ autoConnectEnabled: true, autoConnectIP: '192.168.1.10' });
  });

  it('converts a plain-text password from an older version', async () => {
    localStorage.setItem('advancedSettings', JSON.stringify({ passwordProtectionEnabled: true, password: 'oud1234' }));
    expect(isPasswordProtectionEnabled()).toBe(true);
    await migrateLegacyPassword();
    expect(stored().password).toBeUndefined();
    expect(await verifyPassword('oud1234')).toBe(true);
  });
});
