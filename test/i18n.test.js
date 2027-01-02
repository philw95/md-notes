// Two languages: complete dictionary, the right language for every request
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const i18n = require('../i18n');
const { startServer, APP } = require('./helpers');

const read = f => fs.readFileSync(path.join(APP, f), 'utf8');
const DE = i18n.DICT.de;
const SCRIPTS = [...fs.readdirSync(APP).filter(f => f.endsWith('.js') && f !== 'i18n.js'), 'public/app.js', 'public/login.js', 'public/totp-ui.js', 'public/passkey-ui.js'];

// All texts from tx('…'), tx`…`, txLog and txKey. Inserted values become {0}, {1} …
function keysOf(src) {
  const keys = [], start = /\btx(?:Log|Key)?(\(?)(['"`])/g;
  for (let m; (m = start.exec(src));) {
    const quote = m[2];
    let i = start.lastIndex, text = '', n = 0;
    for (; src[i] !== quote; i++) {
      if (src[i] === '\\') { text += src[i] + src[++i]; continue; }
      if (quote === '`' && src.startsWith('${', i)) { i = skipExpression(src, i + 2); text += `{${n++}}`; continue; }
      text += src[i];
    }
    keys.push(vm.runInNewContext(quote + text + quote));   // start continues right after the beginning: this also finds texts inside the values
  }
  return keys;
}
function skipExpression(src, i) {   // returns the position of the closing bracket
  for (; src[i] !== '}'; i++) {
    if (src[i] === '{') i = skipExpression(src, i + 1);
    else if (src[i] === "'" || src[i] === '"') { const q = src[i++]; while (src[i] !== q) i += src[i] === '\\' ? 2 : 1; }
    else if (src[i] === '`') { for (i++; src[i] !== '`'; i++) { if (src[i] === '\\') i++; else if (src.startsWith('${', i)) i = skipExpression(src, i + 2); } }
  }
  return i;
}
const htmlTexts = page => [...read(page).replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/g, '').matchAll(/>([^<]+)(?=<)|\s(?:title|placeholder|aria-label|alt)="([^"]+)"/g)].map(m => (m[1] ?? m[2]).trim()).filter(x => /\p{L}{2}/u.test(x));
const SAME = new Set(['MD Notes', 'Navigation', 'Tags', 'Live', 'Text', 'Markdown', 'Code', 'GitHub', 'Extras', 'Aa', 'ab', 'Enter', 'Esc', 'OK']);   // the same in both languages

test('Every text has a German translation, and none is left over', () => {
  const used = new Set(SCRIPTS.flatMap(f => keysOf(read(f))));
  assert.ok(used.size > 900, `only found ${used.size} texts`);
  for (const page of ['public/index.html', 'public/login.html']) for (const t of htmlTexts(page)) if (!SAME.has(t)) used.add(t);
  assert.deepEqual([...used].filter(k => !(k in DE)), [], 'missing in lang/de.json');
  assert.deepEqual(Object.keys(DE).filter(k => !used.has(k)), [], 'in lang/de.json but not used');
});

test('Translations match the original: values, HTML, no characters that break attributes', () => {
  const values = s => [...new Set(s.match(/\{\d+\}/g))].sort().join(), tags = s => (s.match(/<\/?[a-z][^>]*>/g) || []).sort().join();
  for (const [en, de] of Object.entries(DE)) {
    assert.equal(values(de), values(en), en);
    assert.equal(tags(de), tags(en), en);
    if (!/"/.test(en)) assert.ok(!/"/.test(de), `straight quotation marks: ${de}`);
    assert.ok(!/[äöüÄÖÜß„]/.test(en), `German key: ${en}`);
  }
});

test('Code, comments and tests are in English', () => {
  const own = [...SCRIPTS, 'i18n.js', 'public/video.js', 'public/tasks.js', 'client/collab-client.js', 'public/app.css', 'public/designs.css', 'public/index.html', 'public/login.html', 'docker-entrypoint.sh', 'Dockerfile',
    'README.md', 'CHANGELOG.md', 'docker-compose.yml', 'package.json', 'welcome.md', 'public/mdhelp.js', 'docs/version-badge.js', '.gitignore', '.github/workflows/checks.yml', '.github/workflows/docker-image.yml',
    ...['auth', 'git', 'notes', 'passkeys', 'project', 'settings', 'sso', 'video', 'links', 'favorites'].map(x => `test/${x}.test.js`), 'test/helpers.js', 'test/docker.sh'];
  const left = own.flatMap(f => read(f).split('\n').map((line, i) => [`${f}:${i + 1}`, line]).filter(([, line]) => /[äöüÄÖÜß„]|\b(und|nicht|oder|wird|kein|keine|eine|einen)\b/.test(line)));
  // Allowed: characters in file names, the former marker line, the German message of the start script, German CSS texts
  assert.deepEqual(left.filter(([, line]) => !/äöüÄÖÜß \(\)\]|von MD Notes: private|Passe Besitzrechte|:lang\(de\)/.test(line)), []);
});

test('Help and welcome note are complete in both languages', () => {
  const load = f => { const window = {}; vm.runInNewContext(read(f), { window }); return window.MDN_HELP; };
  const en = load('public/mdhelp.js'), de = load('public/mdhelp.de.js');
  const shape = list => Array.from(list, x => [x.group, x.id, x.tips.length].join());
  assert.deepEqual(shape(en), shape(de));
  for (const x of en) assert.ok(x.title && x.desc && x.md && x.insert && !/[äöüß„]/.test(JSON.stringify(x)), x.id);
  const heads = f => read(f).split('\n').filter(l => /^#+ /.test(l)).map(l => l.match(/^#+/)[0]).join();
  assert.equal(heads('welcome.md'), heads('welcome.de.md'));
});

test('Language: choice → browser → English', () => {
  const pick = (accept, cookie, user) => i18n.pick({ headers: { 'accept-language': accept, cookie } }, user);
  for (const [accept, want] of [['de-DE,de;q=0.9,en;q=0.8', 'de'], ['de-AT', 'de'], ['en-US,en;q=0.9,de;q=0.8', 'en'], ['fr-FR,fr;q=0.9,de;q=0.5,en;q=0.4', 'de'], ['en;q=0.3, de;q=0.7', 'de'],
    ['fr', 'en'], ['*', 'en'], ['', 'en'], [undefined, 'en'], ['de;q=0, en', 'en'], [';;,=,q=x', 'en']]) assert.equal(pick(accept), want, String(accept));
  assert.equal(pick('de', 'a=1; mdn_lang=en'), 'en', 'login page: cookie');
  assert.equal(pick('de', 'mdn_lang=xx'), 'de');
  assert.equal(pick('de', 'mdn_lang=en', { prefs: {} }), 'de', 'when signed in, the account counts, not the cookie of someone else');
  assert.equal(pick('de', '', { prefs: { lang: 'en' } }), 'en');
});

test('A crafted language header does not slow down the server', () => {
  const start = process.hrtime.bigint();
  for (const text of ['a' + ' '.repeat(15000) + 'b', 'a,'.repeat(7500), 'a ;'.repeat(5000), 'de;q=' + '1'.repeat(15000)])
    for (let i = 0; i < 20; i++) i18n.pick({ headers: { 'accept-language': text, cookie: ';' + text } });
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  assert.ok(ms < 500, `${ms} ms`);   // before the fix it was about 250 ms per request
});

test('Pages, scripts and messages come in the language of the browser', async () => {
  const s = await startServer(), en = { 'Accept-Language': 'en-GB' }, de = { 'Accept-Language': 'de' };
  const page = async h => { const r = await s.get('/login', undefined, h); return [String(r.body), r.headers]; };
  const [enPage, enHead] = await page(en), [dePage] = await page(de);
  assert.match(enPage, /<html lang="en">[\s\S]*<title>Sign in – MD Notes[\s\S]*Welcome back\./);
  assert.match(dePage, /<html lang="de">[\s\S]*<title>Anmelden – MD Notes/);
  assert.match(enHead.get('vary'), /Accept-Language/);
  assert.match(enHead.get('content-security-policy'), /script-src 'self' 'sha256-/);
  assert.equal((await s.get('/login', undefined, { ...de, 'If-None-Match': enHead.get('etag') })).status, 200, 'another language is not an unchanged page');
  assert.match(String((await s.get('/lang.js', undefined, de)).body), /"Cancel":"Abbrechen"/);
  const wrong = h => s.post('/auth/setup', { username: 'a', password: 'x' }, undefined, h).then(r => r.body.error);
  assert.deepEqual(await Promise.all([wrong(en), wrong(de), wrong(en), wrong(de)]), [en, de, en, de].map(h => (h === en ? 'The password must have at least 8 characters.' : 'Das Passwort muss mindestens 8 Zeichen haben.')));
});

test('The choice in the account applies everywhere and can be undone', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), set = lang => s.post('/api/me', { prefs: { lang } }, admin.cookie);
  const message = async () => (await s.get('/api/file?path=missing.md', admin.cookie)).body.error;   // the browser reports English
  assert.equal(await message(), 'Not found');
  await set('de'); assert.equal(await message(), 'Nicht gefunden');
  await set('xx'); assert.equal(await message(), 'Nicht gefunden', 'unknown values change nothing');
  await set('auto'); assert.equal(await message(), 'Not found');
});

test('The welcome note is created in the language of whoever opens the app first', async () => {
  for (const [accept, file, title] of [['en-US', 'Welcome.md', '# Welcome to MD Notes'], ['de', 'Willkommen.md', '# Willkommen bei MD Notes']]) {
    const s = await startServer({ env: { GIT: 'auto' } });
    assert.deepEqual(fs.readdirSync(s.notes).filter(f => f.endsWith('.md')), []);
    const admin = await s.setupAdmin(), open = () => s.get('/api/tree', admin.cookie, { 'Accept-Language': accept });
    const trees = await Promise.all([open(), open(), open()]);
    for (const t of trees) assert.ok(JSON.stringify(t.body).includes(file), 'already in the first file tree');
    assert.deepEqual(fs.readdirSync(s.notes).filter(f => f.endsWith('.md')), [file]);
    assert.ok(fs.readFileSync(path.join(s.notes, file), 'utf8').includes(title));
  }
});

test('English is the default: log and automatic Git versions, independent of the browser', async () => {
  const s = await startServer({ env: { GIT: 'auto' } }), admin = await s.setupAdmin();
  await s.put('/api/file', { path: 'a.md', content: 'x' }, admin.cookie);
  await s.post('/api/git/commit', {}, admin.cookie);
  assert.match(execFileSync('git', ['-c', 'safe.directory=*', 'log', '--format=%s'], { cwd: s.notes, encoding: 'utf8' }), /^Automatic: /m);
  await s.put('/api/settings/general', { sessionDays: 9 }, admin.cookie);
  assert.match(s.log(), /MD Notes is running at[\s\S]*Settings changed by admin \(server\)\./);
  assert.ok(!/[äöüß]/.test(s.log()), s.log());
  await s.put('/api/settings/general', { serverLang: 'de' }, admin.cookie);
  assert.match(s.log(), /Einstellungen geändert durch admin \(Server\)\./, 'changing it in the app applies immediately');
});

test('SERVER_LANG=de switches the log and startup messages to German, unknown values stay English', async () => {
  const [de, other] = await Promise.all([startServer({ env: { SERVER_LANG: 'de' } }), startServer({ env: { SERVER_LANG: 'fr' } })]), admin = await de.setupAdmin();
  assert.match(de.log(), /MD Notes läuft auf/);
  assert.match(other.log(), /MD Notes is running at/);
  assert.equal((await de.put('/api/settings/general', { serverLang: 'en' }, admin.cookie)).status, 409);
});
