// Das Projekt selbst: Syntax, Vollständigkeit von Dockerfile und README
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { APP } = require('./helpers');

const read = f => fs.readFileSync(path.join(APP, f), 'utf8');
const modules = fs.readdirSync(APP).filter(f => f.endsWith('.js'));

test('Alle eigenen Skripte sind gültiges JavaScript', () => {
  for (const f of [...modules, ...fs.readdirSync(path.join(APP, 'public')).filter(x => x.endsWith('.js')).map(x => 'public/' + x)])
    execFileSync(process.execPath, ['--check', path.join(APP, f)], { stdio: ['ignore', 'ignore', 'pipe'] });
});

test('Das Dockerfile kopiert jedes Server-Modul ins Image', () => {
  const copied = read('Dockerfile');
  for (const f of modules) assert.ok(copied.includes(` ${f}`), `${f} fehlt in der COPY-Zeile`);
});

test('Die Seiten verweisen nur auf vorhandene Dateien', () => {
  for (const page of ['index.html', 'login.html'])
    for (const [, src] of read('public/' + page).matchAll(/(?:src|href)="([\w/.-]+\.(?:js|css|svg))"/g))
      assert.ok(src.endsWith('lang.js') || fs.existsSync(path.join(APP, 'public', src)), `${page}: ${src}`);   // lang.js liefert der Server
});

for (const file of ['README.md', 'README.de.md']) test(`Jede Umgebungsvariable steht in ${file}`, () => {
  const readme = read(file), internal = new Set(['NODE_ENV', 'AUTH_USER', 'AUTH_PASS', 'OIDC_REDIRECT_URI']);
  const used = new Set(modules.flatMap(f => [...read(f).matchAll(/\benv\.([A-Z][A-Z0-9_]+)|: '((?:GIT|OIDC|BASE|SESSION|REQUIRE|TOTP|COOKIE|TRUST|SERVER)(?:_[A-Z0-9_]+)?)'|serverValue\('([A-Z_]+)'/g)].map(m => m[1] || m[2] || m[3])));
  assert.ok(used.size > 25, 'die Suche nach Variablen findet zu wenig');
  for (const v of used) if (!internal.has(v)) assert.ok(readme.includes('`' + v + '`') || readme.includes('`' + v), v);
});

for (const name of ['README.md', 'README.de.md']) test(`${name}: Versions-Badge passt zur package.json, Bilder und Verweise stimmen`, () => {
  const readme = read(name), { version } = JSON.parse(read('package.json'));
  assert.ok(readme.includes(`/badge/Version-${version.replace(/-/g, '--')}-`), 'Badge veraltet: node docs/version-badge.js ausführen');
  for (const [, file] of readme.matchAll(/(?:src|srcset|href)="([^":]+)"/g)) assert.ok(fs.existsSync(path.join(APP, file)), file);
  const anchors = new Set([...readme.matchAll(/^#{1,4} (.+)$/gm)].map(m => m[1].toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-')));
  for (const [, a] of readme.matchAll(/\]\(#([^)]+)\)/g)) assert.ok(anchors.has(a), '#' + a);
  const text = readme.replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]*`/g, '');   // Codebeispiele sind keine Verweise
  for (const [, f] of text.matchAll(/\]\(([\w-][\w./-]*)\)/g)) assert.ok(fs.existsSync(path.join(APP, f)), f);
  for (const [, f] of readme.matchAll(/actions\/workflows\/([\w-]+\.yml)/g)) assert.ok(fs.existsSync(path.join(APP, '.github/workflows', f)), f);
});
