// The rimraf 2 API that `temp` uses (rimraf(path, options, callback) and rimraf.sync), on Node's
// own fs.rm. The real rimraf 2 depends on a glob with a known vulnerability, and rimraf 4+ has
// another API. Wired in through "overrides" in package.json; only Squirrel.Windows builds use it.
'use strict';
const fs = require('fs');

const RM_OPTIONS = { recursive: true, force: true, maxRetries: 6 };

function rimraf(path, options, callback) {
  if (typeof options === 'function') callback = options;
  fs.rm(path, RM_OPTIONS, error => callback?.(error ?? null));
}

rimraf.sync = path => fs.rmSync(path, RM_OPTIONS);

module.exports = rimraf;
