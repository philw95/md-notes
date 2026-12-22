// Writes the version from package.json into the badge of both README files. Runs automatically with “npm version …” (see package.json).
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
for (const name of ['README.md', 'README.de.md']) {
  const file = path.join(root, name), before = fs.readFileSync(file, 'utf8');
  // shields.io separates with “-”, so a hyphen in the text is doubled (1.2.0-beta.1 → 1.2.0--beta.1)
  const after = before.replace(/(img\.shields\.io\/badge\/Version-)(?:[^-\s?)]|--)+(-)/, (_, a, b) => a + version.replace(/-/g, '--') + b);
  if (!after.includes(`/badge/Version-${version.replace(/-/g, '--')}-`)) throw new Error('The version badge is missing in ' + name);
  if (after !== before) fs.writeFileSync(file, after);
}
console.log(`README files show version ${version}`);
