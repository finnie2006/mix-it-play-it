import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript module of the Electron main process
import { compareVersions, missingUpdateFile, pickRelease } from '../../electron/updateFallback.js';

const release = (tag: string, files: string[], extra: Record<string, unknown> = {}) => ({
  tag_name: tag, draft: false, prerelease: false, assets: files.map(name => ({ name })), ...extra,
});

describe('compareVersions', () => {
  it('compares by number, not as text', () => {
    expect(compareVersions('2.10.0', '2.9.1')).toBe(1);
    expect(compareVersions('v2.9.1', '2.9.1')).toBe(0);
    expect(compareVersions('2.8.0', '2.9.0')).toBe(-1);
  });
  it('puts a pre-release before its release', () => {
    expect(compareVersions('2.9.1-beta.1', '2.9.1')).toBe(-1);
  });
});

describe('missingUpdateFile', () => {
  it('reads the file name from the updater error', () => {
    expect(missingUpdateFile('Cannot find latest-linux.yml in the latest release artifacts (https://…): HttpError: 404')).toBe('latest-linux.yml');
    expect(missingUpdateFile('net::ERR_INTERNET_DISCONNECTED')).toBeNull();
  });
});

describe('pickRelease', () => {
  const releases = [
    release('v2.9.1', []),
    release('v2.9.0', ['latest.yml', 'latest-linux.yml']),
    release('v2.8.0', ['latest.yml', 'latest-linux.yml']),
  ];
  it('offers the newest complete release when the newest is still being built', () => {
    expect(pickRelease(releases, 'latest-linux.yml', '2.8.0')).toEqual({ newest: '2.9.1', ready: { version: '2.9.0', tag: 'v2.9.0' } });
  });
  it('offers nothing when that one is not newer', () => {
    expect(pickRelease(releases, 'latest.yml', '2.9.0')).toEqual({ newest: '2.9.1', ready: null });
  });
  it('skips drafts and pre-releases', () => {
    const list = [release('v3.0.0', ['latest.yml'], { prerelease: true }), release('v2.9.2', ['latest.yml'], { draft: true }), ...releases];
    expect(pickRelease(list, 'latest.yml', '2.8.0')).toEqual({ newest: '2.9.1', ready: { version: '2.9.0', tag: 'v2.9.0' } });
  });
});
