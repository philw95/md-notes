// The project itself: syntax, completeness of Dockerfile and README
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { APP } = require('./helpers');

const read = f => fs.readFileSync(path.join(APP, f), 'utf8');
const modules = fs.readdirSync(APP).filter(f => f.endsWith('.js'));

test('All own scripts are valid JavaScript', () => {
  for (const f of [...modules, ...fs.readdirSync(path.join(APP, 'public')).filter(x => x.endsWith('.js')).map(x => 'public/' + x)])
    execFileSync(process.execPath, ['--check', path.join(APP, f)], { stdio: ['ignore', 'ignore', 'pipe'] });
});

test('The Dockerfile copies every server module into the image', () => {
  const copied = read('Dockerfile');
  for (const f of modules) assert.ok(copied.includes(` ${f}`), `${f} is missing in the COPY line`);
});

test('The pages only refer to existing files', () => {
  for (const page of ['index.html', 'login.html'])
    for (const [, src] of read('public/' + page).matchAll(/(?:src|href)="([\w/.-]+\.(?:js|css|svg|png|webmanifest))"/g))
      assert.ok(src.endsWith('lang.js') || fs.existsSync(path.join(APP, 'public', src)), `${page}: ${src}`);   // the server provides lang.js
});

for (const file of ['README.md', 'README.de.md']) test(`${file} contains every environment variable`, () => {
  const readme = read(file), internal = new Set(['NODE_ENV', 'AUTH_USER', 'AUTH_PASS', 'OIDC_REDIRECT_URI']);
  const used = new Set(modules.flatMap(f => [...read(f).matchAll(/\benv\.([A-Z][A-Z0-9_]+)|: '((?:GIT|OIDC|BASE|SESSION|REQUIRE|TOTP|COOKIE|TRUST|TRASH|SERVER|VIDEO)(?:_[A-Z0-9_]+)?)'|serverValue\('([A-Z_]+)'/g)].map(m => m[1] || m[2] || m[3])));
  assert.ok(used.size > 25, 'the search for variables finds too little');
  for (const v of used) if (!internal.has(v)) assert.ok(readme.includes('`' + v + '`') || readme.includes('`' + v), v);
});

for (const name of ['README.md', 'README.de.md']) test(`${name}: version badge matches package.json, images and links are right`, () => {
  const readme = read(name), { version } = JSON.parse(read('package.json'));
  assert.ok(readme.includes(`/badge/Version-${version.replace(/-/g, '--')}-`), 'badge is outdated: run node docs/version-badge.js');
  for (const [, file] of readme.matchAll(/(?:src|srcset|href)="([^":]+)"/g)) assert.ok(fs.existsSync(path.join(APP, file)), file);
  const anchors = new Set([...readme.matchAll(/^#{1,4} (.+)$/gm)].map(m => m[1].toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-')));
  for (const [, a] of readme.matchAll(/\]\(#([^)]+)\)/g)) assert.ok(anchors.has(a), '#' + a);
  const text = readme.replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]*`/g, '');   // code examples are not links
  for (const [, f] of text.matchAll(/\]\(([\w-][\w./-]*)\)/g)) assert.ok(fs.existsSync(path.join(APP, f)), f);
  for (const [, f] of readme.matchAll(/actions\/workflows\/([\w-]+\.yml)/g)) assert.ok(fs.existsSync(path.join(APP, '.github/workflows', f)), f);
});
