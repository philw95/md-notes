// Trägt die Version aus der package.json in das Badge beider README-Dateien ein. Läuft automatisch bei „npm version …“ (siehe package.json).
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
for (const name of ['README.md', 'README.en.md']) {
  const file = path.join(root, name), before = fs.readFileSync(file, 'utf8');
  // shields.io trennt mit „-“, ein Bindestrich im Text wird darum verdoppelt (1.2.0-beta.1 → 1.2.0--beta.1)
  const after = before.replace(/(img\.shields\.io\/badge\/Version-)(?:[^-\s?)]|--)+(-)/, (_, a, b) => a + version.replace(/-/g, '--') + b);
  if (!after.includes(`/badge/Version-${version.replace(/-/g, '--')}-`)) throw new Error('Das Versions-Badge steht nicht mehr in ' + name);
  if (after !== before) fs.writeFileSync(file, after);
}
console.log(`README zeigt Version ${version}`);
