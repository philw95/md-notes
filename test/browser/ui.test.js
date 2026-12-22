// Oberfläche im echten Browser (Chromium). Schlägt ein Test fehl, liegt ein Bild davon in test/browser/screenshots/.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { startServer } = require('../helpers');

let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(() => browser?.close());

// Öffnet die App, auf Wunsch schon angemeldet, mit einem virtuellen Passkey-Gerät
async function open(server, cookie, locale = 'de-DE') {
  const context = await browser.newContext({ viewport: { width: 1200, height: 1000 }, locale });
  if (cookie) await context.addCookies([{ name: 'mdn_session', value: decodeURIComponent(cookie.slice('mdn_session='.length)), url: server.url }]);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await page.goto(server.url);
  return page;
}
const menu = async (page, item) => { await page.click('#btnUser'); await page.click(`#menu >> text=${item}`); };

// Wie test(), prüft aber zusätzlich auf Skriptfehler und macht bei einem Fehlschlag ein Bild
const ui = (name, run) => test(name, async () => {
  const pages = [];
  try {
    await run(async (...args) => { const p = await open(...args); pages.push(p); return p; });
    assert.deepEqual(pages.flatMap(p => p.errors), [], 'Skriptfehler auf der Seite');
  } catch (e) {
    for (const [i, p] of pages.entries()) await p.screenshot({ path: path.join(__dirname, 'screenshots', `${name.replace(/[^\p{L}\p{N}]+/gu, '-')}-${i + 1}.png`) }).catch(() => {});
    throw e;
  } finally { for (const p of pages) await p.context().close(); }
});

ui('Einrichten mit Passkey, abmelden, mit Passkey anmelden', async open => {
  const s = await startServer(), page = await open(s);
  await page.fill('#name', 'Anna Admin'); await page.fill('#username', 'anna');
  await page.fill('#password', 'anna-passwort-1'); await page.fill('#password2', 'anna-passwort-1');
  await page.click('#submit');
  await page.click('text=Stattdessen einen Passkey einrichten');
  await page.click('#step2Btn');
  await page.check('[data-kept]');
  await page.click('#step2Btn');
  await page.waitForSelector('#dashboard h1');
  await menu(page, 'Abmelden');
  await page.click('#pkBtn');
  await page.waitForSelector('#dashboard h1');
});

ui('Passwort löschen: Warnung mit Häkchen', async open => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob'), page = await open(s, bob.cookie);
  await menu(page, 'Mein Konto');
  await page.click('[data-pk-add]');
  await page.fill('#idPw', bob.password); await page.click('[data-ok]');
  await page.waitForSelector('#pkName'); await page.click('[data-ok]');
  await page.check('[data-kept]'); await page.click('[data-ok]');
  await menu(page, 'Mein Konto');
  await page.click('[data-pw-del]');
  await page.click('[data-ok]');
  await page.waitForSelector('.m-err:not([hidden])');
  assert.equal((await s.get('/api/me', bob.cookie)).body.user.hasPassword, true, 'ohne Häkchen passiert nichts');
  await page.check('#pwGone'); await page.click('[data-ok]');
  await page.waitForSelector('.pk-only');
  assert.equal((await s.get('/api/me', bob.cookie)).body.user.hasPassword, false);
});

ui('Server-Einstellungen: gesperrte Werte, Warnung bei 2FA', async open => {
  const s = await startServer({ env: { SESSION_DAYS: '14' } }), admin = await s.setupAdmin(), page = await open(s, admin.cookie);
  await menu(page, 'Server-Einstellungen');
  await page.waitForSelector('#sv-sessionDays');
  assert.equal(await page.isEditable('#sv-sessionDays'), false);
  assert.match(await page.textContent('.sv-table'), /PORT.*HOST.*NOTES_DIR.*DATA_DIR/s);
  await page.selectOption('#sv-require2fa', 'off');
  assert.ok(await page.isVisible('#sv-no2fa'));
  await page.click('[data-save]'); await page.click('#dialogCancel');
  assert.equal((await s.get('/api/settings/general', admin.cookie)).body.values.require2fa, 'admin');
});

ui('Bestätigung nach 10 Minuten: das offene Formular bleibt erhalten', async open => {
  const first = await startServer(), admin = await first.setupAdmin();
  await first.stop();
  const sessions = first.read('sessions.json');
  for (const x of Object.values(sessions)) x.sudo = 0;
  const s = await startServer({ dir: first.dir, env: { SECRET_KEY: first.key }, files: { 'sessions.json': sessions } }), page = await open(s, admin.cookie);
  await menu(page, 'Server-Einstellungen');
  await page.fill('#sv-sessionDays', '21'); await page.click('[data-save]');
  await page.waitForSelector('.sudo');
  await page.keyboard.press('Escape');
  assert.equal(await page.inputValue('#sv-sessionDays'), '21');
  await page.click('[data-save]');
  // Sofort lostippen: Das Fenster darf den Cursor nicht nachträglich zurück ins Passwortfeld holen
  await page.waitForSelector('#suCode');
  await page.evaluate(() => { const i = document.querySelector('#suCode'); i.focus(); });
  await page.waitForTimeout(60);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'suCode');
  await page.fill('#suPw', admin.password); await page.fill('#suCode', admin.recovery[0]);
  await page.click('.sudo [type=submit]');
  await page.waitForSelector('text=Gespeichert');
  assert.equal((await s.get('/api/settings/general', admin.cookie)).body.values.sessionDays, 21);
});

ui('Notizen: Schadcode läuft nicht, Diagramme und Formeln werden gezeichnet', async open => {
  const s = await startServer(), admin = await s.setupAdmin();
  const bad = 'window.angriff=1';
  await s.put('/api/file', { path: 'test.md', content: [
    '# Test', `<img src=x onerror="${bad}">`, `<script>${bad}</script>`, `[klick](javascript:${bad})`, `<svg onload="${bad}"></svg>`, `<iframe srcdoc="<script>parent.${bad}</script>"></iframe>`,
    `[[a"><img src=x onerror=${bad}>]]`, '$E = mc^2$',
    '```mermaid', 'flowchart LR', `  A["<img src=x onerror=${bad}>"] --> B[Ende]`, `  click B href "javascript:${bad}"`, '```',
    '```mermaid', 'sequenceDiagram', '  Anna->>Bob: Hallo', '```',
  ].join('\n\n').replace(/(```mermaid[\s\S]*?```)/g, m => m.replace(/\n\n/g, '\n')) }, admin.cookie);
  const page = await open(s, admin.cookie);
  await page.goto(s.url + '/#/test.md'); await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('#preview .mermaid-box svg').length === 2);
  await page.waitForSelector('#preview .katex');
  for (const a of await page.$$('#preview a')) await a.evaluate(x => x.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
  assert.equal(await page.evaluate(() => window.angriff), undefined);
  assert.equal(await page.locator('#preview script, #preview iframe, #preview [onerror], #preview [onload]').count(), 0);
});

ui('Schreiben im Editor landet in der Datei', async open => {
  const s = await startServer(), admin = await s.setupAdmin();
  await s.put('/api/file', { path: 'neu.md', content: 'Anfang' }, admin.cookie);
  const page = await open(s, admin.cookie);
  await page.goto(s.url + '/#/neu.md'); await page.reload();
  await page.waitForSelector('#preview >> text=Anfang');
  await page.click('#btnEdit');
  await page.click('#viewSeg [data-view=edit]');
  await page.click('.CodeMirror-lines');
  await page.keyboard.press('Control+End'); await page.keyboard.type(' und mehr');
  await page.waitForTimeout(1800);
  assert.equal((await s.get('/api/file?path=neu.md', admin.cookie)).body.content, 'Anfang und mehr');
});

// Alles, was man auf der Seite lesen kann, auch Tooltips und Platzhalter
const visibleText = page => page.evaluate(() => {
  const out = [document.title];
  for (const el of document.querySelectorAll('body *')) {
    if (['SCRIPT', 'STYLE', 'OPTION'].includes(el.tagName) && el.closest('#pLang, #sv-serverLang') || ['SCRIPT', 'STYLE'].includes(el.tagName)) continue;
    for (const a of ['title', 'placeholder', 'aria-label']) if (el.getAttribute(a)) out.push(el.getAttribute(a));
    for (const n of el.childNodes) if (n.nodeType === 3 && n.data.trim()) out.push(n.data.trim());
  }
  return out;
});
// Deutsch ist, was Umlaute enthält oder im Wörterbuch nur auf der deutschen Seite vorkommt
const { en: EN } = require('../../i18n').DICT;
const words = list => list.flatMap(t => t.replace(/<[^>]*>/g, ' ').toLowerCase().match(/\p{L}{2,}/gu) || []);
const english = new Set(words([...Object.values(EN), fs.readFileSync(path.join(__dirname, '../../welcome.md'), 'utf8')])), german = new Set(words(Object.keys(EN)).filter(w => !english.has(w)));
const isGerman = text => /[äöüÄÖÜß„]/.test(text) || words([text.replace(/\b[A-Z_]{2,}\b/g, ' ')]).some(w => german.has(w));   // ohne Namen wie NOTES_DIR und „AM“

ui('Englischer Browser: nirgends bleibt deutscher Text stehen', async open => {
  const s = await startServer({ env: { GIT: 'auto', TRUST_PROXY: 'false' } }), admin = await s.setupAdmin(), page = await open(s, admin.cookie, 'en-US');
  await s.addUser(admin, 'bob', 'viewer');
  const check = async where => assert.deepEqual((await visibleText(page)).filter(isGerman), [], where);
  await page.waitForSelector('#dashboard h1');
  assert.equal(await page.getAttribute('html', 'lang'), 'en');
  await page.click('.tree >> text=Welcome'); await page.waitForSelector('#preview h1'); await check('Notiz');
  await page.click('#btnEdit');
  for (const view of ['live', 'edit', 'split']) { await page.click(`#viewSeg [data-view=${view}]`); await page.waitForTimeout(150); await check(view); }
  await page.click('.CodeMirror-lines'); await page.keyboard.type('x'); await page.click('.CodeMirror-lines', { button: 'right' }); await page.waitForTimeout(100); await check('Kontextmenü');
  await page.keyboard.press('Escape'); await page.mouse.click(5, 990);
  for (const rail of ['search', 'tags', 'comments', 'files', 'home']) { await page.click(`[data-rail=${rail}]`); await page.waitForTimeout(150); await check(rail); }
  const close = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(120); if (await page.isVisible('#modal')) await page.locator('#modal [data-cancel], #modal [data-close], #modal .m-close').first().click(); };
  for (const item of ['My account', 'Choose design', 'User management', 'Sign-in and SSO', 'Versioning (Git)', 'Server settings']) { await menu(page, item); await page.waitForSelector('#modal:not([hidden]) h3'); await page.waitForTimeout(150); await check(item); await close(); }
  if (!(await page.isVisible('#btnTrash'))) await page.click('[data-rail=files]');
  await page.click('#btnTrash'); await page.waitForTimeout(200); await check('Papierkorb'); await close();
  await page.click('#btnNewNote'); await page.waitForTimeout(100); await check('Neue Notiz'); await page.click('#dialogCancel');
  await page.click('.tree >> text=Welcome', { button: 'right' }); await page.waitForTimeout(100); await check('Menü im Dateibaum');
});

ui('Sprache unter „Mein Konto“ umstellen – gilt danach auch auf der Login-Seite', async open => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob'), page = await open(s, bob.cookie);
  await menu(page, 'Mein Konto');
  await page.selectOption('#pLang', 'en');
  await Promise.all([page.waitForEvent('load'), page.click('[data-save]')]);
  await page.waitForSelector('text=Daily note');
  await menu(page, 'Sign out');
  await page.waitForSelector('text=Welcome back.');
  await page.goto(s.url + '/login');
  assert.equal(await page.textContent('#submit'), 'Sign in');
});
