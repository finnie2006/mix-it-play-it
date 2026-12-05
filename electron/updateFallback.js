// When the newest release is still being built (published, but its update files not uploaded
// yet), the updater finds nothing to install. This picks the newest release that is complete.

/** Compares versions such as 2.9.1 (a pre-release such as 2.9.1-beta.1 sorts before 2.9.1). */
export function compareVersions(a, b) {
  const parse = version => {
    const [main, pre = ''] = String(version).replace(/^v/, '').split('-', 2);
    return { parts: main.split('.').map(n => Number.parseInt(n, 10) || 0), pre };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.parts.length, y.parts.length); i++) {
    const diff = (x.parts[i] ?? 0) - (y.parts[i] ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : 1;
}

/** The update file the updater looked for, from its error: "Cannot find latest-linux.yml in …". */
export function missingUpdateFile(message) {
  const match = /Cannot find (\S+\.yml)\b/.exec(String(message ?? ''));
  return match ? match[1] : null;
}

/**
 * From GitHub's list of releases (newest first): the newest published one, and the newest one
 * that has `file` and is newer than `current`. Drafts and pre-releases do not count.
 */
export function pickRelease(releases, file, current) {
  const published = (Array.isArray(releases) ? releases : []).filter(r => r && !r.draft && !r.prerelease && r.tag_name);
  const newest = published[0] ?? null;
  const ready = published.find(r => Array.isArray(r.assets) && r.assets.some(a => a?.name === file)) ?? null;
  return {
    newest: newest ? newest.tag_name.replace(/^v/, '') : null,
    ready: ready && compareVersions(ready.tag_name, current) > 0 ? { version: ready.tag_name.replace(/^v/, ''), tag: ready.tag_name } : null,
  };
}
