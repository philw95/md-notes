// Zwei Sprachen: Wörterbuch vollständig, richtige Sprache für jede Anfrage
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
const EN = i18n.DICT.en;
const SCRIPTS = [...fs.readdirSync(APP).filter(f => f.endsWith('.js') && f !== 'i18n.js'), 'public/app.js', 'public/login.js', 'public/totp-ui.js', 'public/passkey-ui.js'];

// Alle deutschen Texte aus tx('…'), tx`…`, txLog und txKey. Eingesetzte Werte werden zu {0}, {1} …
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
    keys.push(vm.runInNewContext(quote + text + quote));   // start sucht hinter dem Anfang weiter: findet auch Texte in den Werten
  }
  return keys;
}
function skipExpression(src, i) {   // liefert die Stelle der schließenden Klammer
  for (; src[i] !== '}'; i++) {
    if (src[i] === '{') i = skipExpression(src, i + 1);
    else if (src[i] === "'" || src[i] === '"') { const q = src[i++]; while (src[i] !== q) i += src[i] === '\\' ? 2 : 1; }
    else if (src[i] === '`') { for (i++; src[i] !== '`'; i++) { if (src[i] === '\\') i++; else if (src.startsWith('${', i)) i = skipExpression(src, i + 2); } }
  }
  return i;
}
const htmlTexts = page => [...read(page).replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/g, '').matchAll(/>([^<]+)(?=<)|\s(?:title|placeholder|aria-label|alt)="([^"]+)"/g)].map(m => (m[1] ?? m[2]).trim()).filter(x => /\p{L}{2}/u.test(x));
const SAME = new Set(['MD Notes', 'Navigation', 'Tags', 'Live', 'Text', 'Markdown', 'Code', 'GitHub', 'Extras', 'Aa', 'Enter', 'Esc', 'OK']);   // in beiden Sprachen gleich

test('Jeder Text hat eine englische Übersetzung, und keine ist übrig', () => {
  const used = new Set(SCRIPTS.flatMap(f => keysOf(read(f))));
  assert.ok(used.size > 900, `nur ${used.size} Texte gefunden`);
  for (const page of ['public/index.html', 'public/login.html']) for (const t of htmlTexts(page)) if (!SAME.has(t)) used.add(t);
  assert.deepEqual([...used].filter(k => !(k in EN)), [], 'fehlt in lang/en.json');
  assert.deepEqual(Object.keys(EN).filter(k => !used.has(k)), [], 'steht in lang/en.json, wird aber nicht benutzt');
});

test('Übersetzungen passen zum Original: Werte, HTML, keine Zeichen, die Attribute sprengen', () => {
  const values = s => [...new Set(s.match(/\{\d+\}/g))].sort().join(), tags = s => (s.match(/<\/?[a-z][^>]*>/g) || []).sort().join();
  for (const [de, en] of Object.entries(EN)) {
    assert.equal(values(en), values(de), de);
    assert.equal(tags(en), tags(de), de);
    if (!/"/.test(de)) assert.ok(!/"/.test(en), `gerade Anführungszeichen: ${en}`);
    assert.ok(!/[äöüÄÖÜß„]/.test(en), `noch deutsch: ${en}`);
  }
});

test('Im Code steht kein deutscher Text ohne tx', () => {
  const left = SCRIPTS.flatMap(f => read(f).split('\n').map((line, i) => {
    const code = line.replace(/^\s*(\/\/|\/?\*).*$/, '').replace(/\s\/\/ .*$/, '').replace(/\/\*.*?\*\//g, '');
    return /['"`>][^'"`]*[äöüÄÖÜß„“]/.test(code) && !/\btx/.test(code) && `${f}:${i + 1} ${code.trim().slice(0, 120)}`;
  }).filter(Boolean));
  // Kein Text zum Anzeigen: erlaubte Zeichen in Dateinamen, ein Ersatzzeichen, Fortsetzung eines mehrzeiligen tx`…`
  assert.deepEqual(left.filter(l => !/äöüÄÖÜß \(\)\]|'“'\)|:\d+ (Ändern kannst du sie|Bereits eingerichtete)/.test(l)), []);
});

test('Hilfe und Start-Notiz gibt es vollständig in beiden Sprachen', () => {
  const load = f => { const window = {}; vm.runInNewContext(read(f), { window }); return window.MDN_HELP; };
  const en = load('public/mdhelp.js'), de = load('public/mdhelp.de.js');
  const shape = list => Array.from(list, x => [x.group, x.id, x.tips.length].join());
  assert.deepEqual(shape(en), shape(de));
  for (const x of en) assert.ok(x.title && x.desc && x.md && x.insert && !/[äöüß„]/.test(JSON.stringify(x)), x.id);
  const heads = f => read(f).split('\n').filter(l => /^#+ /.test(l)).map(l => l.match(/^#+/)[0]).join();
  assert.equal(heads('welcome.md'), heads('welcome.de.md'));
});

test('Sprache: Auswahl → Browser → Englisch', () => {
  const pick = (accept, cookie, user) => i18n.pick({ headers: { 'accept-language': accept, cookie } }, user);
  for (const [accept, want] of [['de-DE,de;q=0.9,en;q=0.8', 'de'], ['de-AT', 'de'], ['en-US,en;q=0.9,de;q=0.8', 'en'], ['fr-FR,fr;q=0.9,de;q=0.5,en;q=0.4', 'de'], ['en;q=0.3, de;q=0.7', 'de'],
    ['fr', 'en'], ['*', 'en'], ['', 'en'], [undefined, 'en'], ['de;q=0, en', 'en'], [';;,=,q=x', 'en']]) assert.equal(pick(accept), want, String(accept));
  assert.equal(pick('de', 'a=1; mdn_lang=en'), 'en', 'Login-Seite: Cookie');
  assert.equal(pick('de', 'mdn_lang=xx'), 'de');
  assert.equal(pick('de', 'mdn_lang=en', { prefs: {} }), 'de', 'angemeldet zählt das Konto, nicht der Cookie eines anderen');
  assert.equal(pick('de', '', { prefs: { lang: 'en' } }), 'en');
});

test('Seiten, Skripte und Meldungen kommen in der Sprache des Browsers', async () => {
  const s = await startServer(), en = { 'Accept-Language': 'en-GB' }, de = { 'Accept-Language': 'de' };
  const page = async h => { const r = await s.get('/login', undefined, h); return [String(r.body), r.headers]; };
  const [enPage, enHead] = await page(en), [dePage] = await page(de);
  assert.match(enPage, /<html lang="en">[\s\S]*<title>Sign in – MD Notes[\s\S]*Welcome back\./);
  assert.match(dePage, /<html lang="de">[\s\S]*<title>Anmelden – MD Notes/);
  assert.match(enHead.get('vary'), /Accept-Language/);
  assert.match(enHead.get('content-security-policy'), /script-src 'self' 'sha256-/);
  assert.equal((await s.get('/login', undefined, { ...de, 'If-None-Match': enHead.get('etag') })).status, 200, 'andere Sprache ist keine unveränderte Seite');
  assert.match(String((await s.get('/lang.js', undefined, en)).body), /"Abbrechen":"Cancel"/);
  const wrong = h => s.post('/auth/setup', { username: 'a', password: 'x' }, undefined, h).then(r => r.body.error);
  assert.deepEqual(await Promise.all([wrong(en), wrong(de), wrong(en), wrong(de)]), [en, de, en, de].map(h => (h === en ? 'The password must have at least 8 characters.' : 'Das Passwort muss mindestens 8 Zeichen haben.')));
});

test('Auswahl im Konto gilt überall und lässt sich zurücknehmen', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), set = lang => s.post('/api/me', { prefs: { lang } }, admin.cookie);
  const message = async () => (await s.get('/api/file?path=gibtsnicht.md', admin.cookie)).body.error;   // der Browser meldet Deutsch
  assert.equal(await message(), 'Nicht gefunden');
  await set('en'); assert.equal(await message(), 'Not found');
  await set('xx'); assert.equal(await message(), 'Not found', 'Unbekanntes ändert nichts');
  await set('auto'); assert.equal(await message(), 'Nicht gefunden');
});

test('Start-Notiz entsteht in der Sprache dessen, der die App zuerst öffnet', async () => {
  for (const [accept, file, title] of [['en-US', 'Welcome.md', '# Welcome to MD Notes'], ['de', 'Willkommen.md', '# Willkommen bei MD Notes']]) {
    const s = await startServer({ env: { GIT: 'auto' } });
    assert.deepEqual(fs.readdirSync(s.notes).filter(f => f.endsWith('.md')), []);
    const admin = await s.setupAdmin(), open = () => s.get('/api/tree', admin.cookie, { 'Accept-Language': accept });
    const trees = await Promise.all([open(), open(), open()]);
    for (const t of trees) assert.ok(JSON.stringify(t.body).includes(file), 'schon im ersten Dateibaum');
    assert.deepEqual(fs.readdirSync(s.notes).filter(f => f.endsWith('.md')), [file]);
    assert.ok(fs.readFileSync(path.join(s.notes, file), 'utf8').includes(title));
  }
});

test('Standard ist Englisch: Log und automatische Git-Versionen, unabhängig vom Browser', async () => {
  const s = await startServer({ env: { GIT: 'auto' } }), admin = await s.setupAdmin();
  await s.put('/api/file', { path: 'a.md', content: 'x' }, admin.cookie);
  await s.post('/api/git/commit', {}, admin.cookie);
  assert.match(execFileSync('git', ['-c', 'safe.directory=*', 'log', '--format=%s'], { cwd: s.notes, encoding: 'utf8' }), /^Automatic: /m);
  await s.put('/api/settings/general', { sessionDays: 9 }, admin.cookie);
  assert.match(s.log(), /MD Notes is running at[\s\S]*Settings changed by admin \(server\)\./);
  assert.ok(!/[äöüß]/.test(s.log()), s.log());
  await s.put('/api/settings/general', { serverLang: 'de' }, admin.cookie);
  assert.match(s.log(), /Einstellungen geändert durch admin \(Server\)\./, 'in der App umgestellt gilt sofort');
});

test('SERVER_LANG=de stellt Log und Startmeldungen auf Deutsch, Unbekanntes bleibt Englisch', async () => {
  const [de, other] = await Promise.all([startServer({ env: { SERVER_LANG: 'de' } }), startServer({ env: { SERVER_LANG: 'fr' } })]), admin = await de.setupAdmin();
  assert.match(de.log(), /MD Notes läuft auf/);
  assert.match(other.log(), /MD Notes is running at/);
  assert.equal((await de.put('/api/settings/general', { serverLang: 'en' }, admin.cookie)).status, 409);
});

test('Was man im Projekt zuerst sieht, ist Englisch', () => {
  for (const f of ['README.md', 'docker-compose.yml', 'package.json', 'welcome.md', 'public/mdhelp.js', 'test/docker.sh', 'docs/version-badge.js', '.github/workflows/checks.yml', '.github/workflows/docker-image.yml'])
    assert.deepEqual(read(f).split('\n').filter(l => /[äöüÄÖÜß„]|\b(und|nicht|oder|wird|für)\b/.test(l)), [], f);
});
