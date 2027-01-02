// Interface in a real browser (Chromium). If a test fails, a picture of it is in test/browser/screenshots/.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { startServer, startIdp, until } = require('../helpers');

let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(() => browser?.close());

// Opens the app, already signed in if requested, with a virtual passkey device
async function open(server, cookie, locale = 'en-US') {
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

// Like test(), but also checks for script errors and takes a picture if it fails
const ui = (name, run) => test(name, async () => {
  const pages = [];
  try {
    await run(async (...args) => { const p = await open(...args); pages.push(p); return p; });
    assert.deepEqual(pages.flatMap(p => p.errors), [], 'script errors on the page');
  } catch (e) {
    for (const [i, p] of pages.entries()) await p.screenshot({ path: path.join(__dirname, 'screenshots', `${name.replace(/[^\p{L}\p{N}]+/gu, '-')}-${i + 1}.png`) }).catch(() => {});
    throw e;
  } finally { for (const p of pages) await p.context().close(); }
});

ui('Setup with a passkey, sign out, sign in with the passkey', async open => {
  const s = await startServer(), page = await open(s);
  await page.fill('#name', 'Anna Admin'); await page.fill('#username', 'anna');
  await page.fill('#password', 'anna-password-1'); await page.fill('#password2', 'anna-password-1');
  await page.click('#submit');
  await page.click('text=Set up a passkey instead');
  await page.click('#step2Btn');
  await page.check('[data-kept]');
  await page.click('#step2Btn');
  await page.waitForSelector('#dashboard h1');
  await menu(page, 'Sign out');
  await page.click('#pkBtn');
  await page.waitForSelector('#dashboard h1');
});

ui('Deleting the password: warning with a checkbox', async open => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob'), page = await open(s, bob.cookie);
  await menu(page, 'My account');
  await page.click('[data-pk-add]');
  await page.fill('#idPw', bob.password); await page.click('[data-ok]');
  await page.waitForSelector('#pkName'); await page.click('[data-ok]');
  await page.check('[data-kept]'); await page.click('[data-ok]');
  await menu(page, 'My account');
  await page.click('[data-pw-del]');
  await page.click('[data-ok]');
  await page.waitForSelector('.m-err:not([hidden])');
  assert.equal((await s.get('/api/me', bob.cookie)).body.user.hasPassword, true, 'nothing happens without the tick');
  await page.check('#pwGone'); await page.click('[data-ok]');
  await page.waitForSelector('.pk-only');
  assert.equal((await s.get('/api/me', bob.cookie)).body.user.hasPassword, false);
});

ui('Sign-in and server settings: locked values, warning about 2FA', async open => {
  const s = await startServer({ env: { SESSION_DAYS: '14' } }), admin = await s.setupAdmin(), page = await open(s, admin.cookie);
  await menu(page, 'Server');
  await page.waitForSelector('.sv-table');
  assert.match(await page.textContent('.sv-table'), /PORT.*HOST.*NOTES_DIR.*DATA_DIR/s);
  await page.keyboard.press('Escape');
  await menu(page, 'Sign-in');
  await page.waitForSelector('#lo-sessionDays');
  assert.equal(await page.isEditable('#lo-sessionDays'), false);
  await page.selectOption('#lo-require2fa', 'off');
  assert.ok(await page.isVisible('#lo-no2fa'));
  await page.click('[data-save]'); await page.click('#dialogCancel');
  assert.equal((await s.get('/api/settings/general', admin.cookie)).body.values.require2fa, 'admin');
});

ui('Confirmation after 10 minutes: the open form is kept', async open => {
  const first = await startServer(), admin = await first.setupAdmin();
  await first.stop();
  const sessions = first.read('sessions.json');
  for (const x of Object.values(sessions)) x.sudo = 0;
  const s = await startServer({ dir: first.dir, env: { SECRET_KEY: first.key }, files: { 'sessions.json': sessions } }), page = await open(s, admin.cookie);
  await menu(page, 'Sign-in');
  await page.fill('#lo-sessionDays', '21'); await page.click('[data-save]');
  await page.waitForSelector('.sudo');
  await page.keyboard.press('Escape');
  assert.equal(await page.inputValue('#lo-sessionDays'), '21');
  await page.click('[data-save]');
  // Start typing right away: the window must not take the cursor back to the password field afterwards
  await page.waitForSelector('#suCode');
  await page.evaluate(() => { const i = document.querySelector('#suCode'); i.focus(); });
  await page.waitForTimeout(60);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'suCode');
  await page.fill('#suPw', admin.password); await page.fill('#suCode', admin.recovery[0]);
  await page.click('.sudo [type=submit]');
  await page.waitForSelector('text=Saved');
  assert.equal((await s.get('/api/settings/general', admin.cookie)).body.values.sessionDays, 21);
});

ui('Notes: malicious code does not run, diagrams and formulas are drawn', async open => {
  const s = await startServer(), admin = await s.setupAdmin();
  const bad = 'window.attacked=1';
  await s.put('/api/file', { path: 'test.md', content: [
    '# Test', `<img src=x onerror="${bad}">`, `<script>${bad}</script>`, `[click](javascript:${bad})`, `<svg onload="${bad}"></svg>`, `<iframe srcdoc="<script>parent.${bad}</script>"></iframe>`,
    `[[a"><img src=x onerror=${bad}>]]`, '$E = mc^2$',
    '```mermaid', 'flowchart LR', `  A["<img src=x onerror=${bad}>"] --> B[End]`, `  click B href "javascript:${bad}"`, '```',
    '```mermaid', 'sequenceDiagram', '  Anna->>Bob: Hello', '```',
  ].join('\n\n').replace(/(```mermaid[\s\S]*?```)/g, m => m.replace(/\n\n/g, '\n')) }, admin.cookie);
  const page = await open(s, admin.cookie);
  await page.goto(s.url + '/#/test.md'); await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('#preview .mermaid-box svg').length === 2);
  await page.waitForSelector('#preview .katex');
  for (const a of await page.$$('#preview a')) await a.evaluate(x => x.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
  assert.equal(await page.evaluate(() => window.attacked), undefined);
  assert.equal(await page.locator('#preview script, #preview iframe, #preview [onerror], #preview [onload]').count(), 0);
});

// Stands in for the platforms: a player that tries everything a hijacked one could try
const PLAYER = `<!DOCTYPE html><body>player<script>
  const r = { url: location.href, referrer: document.referrer, blocked: [] };
  if (top !== self) for (const [name, run] of Object.entries({
    document: () => parent.document.title, cookie: () => parent.document.cookie, storage: () => parent.localStorage.length, app: () => parent.MDN_VIDEO.parse,
    navigate: () => { top.location.href = 'https://evil.example/'; },
  })) try { run(); } catch { r.blocked.push(name); }
  if (top !== self) console.log('PLAYER ' + JSON.stringify(r));
</script>`;
ui('Videos: nothing before the click, locked-in player outside the note, keeps playing while writing', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), ID = 'aqz-KE-bpKQ', bad = 'window.attacked=1';
  const SHORT = 'kkGMgK9ZtnKfYAgnEtQxbv';
  await s.put('/api/settings/general', { videoEmbeds: 'youtube,vimeo,video.example.org' }, admin.cookie);
  await s.put('/api/file', { path: 'secret-name.md', content: [
    'Start', `![My <b>film</b> "x" onx=1](https://youtu.be/${ID}?t=90)`, `![](https://vimeo.com/123456789)`, `![x"><img src=x onerror=${bad}>](https://youtu.be/${ID})`,
    `![Channel](https://youtube.com.evil.example/watch?v=${ID})`,
    `<a class="video-link" id="fake" href="https://evil.example/embed"><b>Fake</b></a>`, `<a class="video-link" href="javascript:${bad}">Script</a>`,
    `<iframe src="https://www.youtube-nocookie.com/embed/${ID}"></iframe>`, `<div id="videoBox" class="video-box">Imitation</div>`, `![Peer](https://video.example.org/w/${SHORT}?start=5)`, `![Foreign](https://tube.example.com/w/${SHORT})`, 'End',
  ].join('\n\n') }, admin.cookie);
  const page = await open(s, admin.cookie), asked = [], players = [];
  await page.context().route(u => u.origin !== s.url, r => {
    asked.push(r.request().url());
    return r.request().isNavigationRequest() ? r.fulfill({ contentType: 'text/html', body: PLAYER }) : r.abort();
  });
  page.on('console', m => { if (m.text().startsWith('PLAYER ')) players.push(JSON.parse(m.text().slice(7))); });
  await page.goto(s.url + '/#/secret-name.md'); await page.reload();
  await page.waitForSelector('#preview >> text=End');
  await page.waitForTimeout(300);
  assert.deepEqual([...new Set(asked)], [`https://youtube.com.evil.example/watch?v=${ID}`], 'only the ordinary image is requested, nothing from the platforms');
  assert.equal(await page.locator('#preview iframe, #preview [onerror], #videoBox').count(), 0);

  // Click → player
  const link = page.locator('#preview a.video-link').first();
  assert.equal(await link.textContent(), 'My <b>film</b> "x" onx=1');
  assert.match(await link.getAttribute('title'), /^YouTube · from 1:30/);
  await link.click();
  await until(() => players.length, 'player');
  assert.deepEqual(players[0], { url: `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1&rel=0&start=90`, referrer: s.url + '/', blocked: ['document', 'cookie', 'storage', 'app', 'navigate'] });
  assert.equal(page.url(), s.url + '/#/secret-name.md');
  assert.equal(await page.locator('#videoBox header b').textContent(), 'My <b>film</b> "x" onx=1');
  assert.equal(await page.evaluate(() => document.querySelector('#videoBox').parentNode === document.body), true);

  // It is not loaded again while the note is redrawn or another view is opened
  await page.click('#btnEdit'); await page.click('#viewSeg [data-view=live]');
  await page.click('#live >> text=Start'); await page.keyboard.type('More '); await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  assert.equal(players.length, 1);
  // Right-click: in the live view together with the menu of the paragraph
  await page.click('#live a.video-link >> nth=1', { button: 'right' });
  const entries = await page.locator('.ctx-item .ctx-lb').allTextContents();
  assert.deepEqual(entries.slice(0, 4), ['Open in the player', 'Open on Vimeo', 'Copy address', 'Edit']);
  await page.click('.ctx-item >> text=Open in the player');
  await until(() => players.length === 2, 'second player');
  assert.equal(players[1].url, 'https://player.vimeo.com/video/123456789?autoplay=1&dnt=1');
  assert.equal(await page.locator('#videoBox').count(), 1, 'only one at a time');

  await page.click('#live a.video-link >> text=Peer');
  await until(() => players.length === 3, 'PeerTube player');
  assert.equal(players[2].url, `https://video.example.org/videos/embed/${SHORT}?autoplay=1&p2p=0&warningTitle=0&start=5`);
  assert.deepEqual(players[2].blocked, players[0].blocked);
  assert.equal(await page.getAttribute('#live a:not(.video-link) >> text=Foreign', 'href'), `https://tube.example.com/w/${SHORT}`, 'other servers: only a link');

  // Windows of the app are above the player, and it is gone as soon as someone goes to a password field
  await menu(page, 'My account');
  const covered = () => page.evaluate(() => { const r = document.querySelector('#videoBox iframe').getBoundingClientRect(); return !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).closest('.overlay'); });
  await page.waitForSelector('#modal input[type=password]');
  assert.equal(await covered(), true);
  await page.locator('#modal input[type=password]').first().focus();
  assert.equal(await page.locator('#videoBox').count(), 0);
  await page.keyboard.press('Escape');

  // Imitations in the note don't open anything else, and the browser refuses other pages even if one got into the page
  const [tab] = await Promise.all([page.context().waitForEvent('page'), page.click('#live a.video-link >> text=Fake')]);
  await tab.close();
  await page.click('#live a.video-link >> text=Fake', { button: 'right' });
  assert.equal(await page.locator('.ctx-item').count(), 0, 'only the browser menu');
  assert.equal(await page.locator('#videoBox').count(), 0);
  const [direct] = await Promise.all([page.context().waitForEvent('page'), page.click('#live a.video-link >> nth=0', { button: 'right' }).then(() => page.click('.ctx-item >> text=Open on YouTube'))]);
  await until(() => asked.includes(`https://www.youtube.com/watch?v=${ID}&t=90s`), 'video page');
  await direct.waitForURL(/youtube/);
  assert.equal(await direct.evaluate(() => window.opener), null);
  await direct.close();
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('#live a.video-link')].some(a => a.protocol === 'javascript:')), false);
  const refused = await page.evaluate(async list => {
    const out = []; document.addEventListener('securitypolicyviolation', e => out.push(e.violatedDirective));
    for (const src of list) { const f = document.createElement('iframe'); f.src = src; document.body.append(f); await new Promise(r => setTimeout(r, 100)); f.remove(); }
    return out;
  }, ['https://evil.example/', 'https://www.youtube-nocookie.com/redirect?q=x', 'https://www.youtube.com/embed/x', 'https://vimeo.com/1', 'data:text/html,x', s.url + '/login', `https://tube.example.com/videos/embed/${SHORT}`, 'https://video.example.org/login', `http://video.example.org/x`]);
  assert.deepEqual(refused, Array(9).fill('frame-src'));
  assert.equal(await page.evaluate(() => window.attacked), undefined);
  assert.equal(page.url(), s.url + '/#/secret-name.md');
  assert.equal(players.length, 3);
});

ui('Videos turned off: only a link, the open page is reloaded', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), page = await open(s, admin.cookie), asked = [];
  await s.put('/api/file', { path: 'v.md', content: '![Film](https://youtu.be/aqz-KE-bpKQ)' }, admin.cookie);
  await page.context().route(u => u.origin !== s.url, r => { asked.push(r.request().url()); return r.abort(); });
  await page.goto(s.url + '/#/v.md'); await page.reload();
  await page.waitForSelector('#preview a.video-link');
  await menu(page, 'Server');
  await page.uncheck('[data-video=youtube]');
  await page.fill('#sv-videoEmbeds', 'video.example.org, nonsense');
  await page.click('[data-save]');
  await page.waitForSelector('.m-err:not([hidden]) >> text=nonsense');
  await page.fill('#sv-videoEmbeds', 'https://video.example.org/');
  await page.click('[data-save]');
  await page.waitForSelector('#preview a:not(.video-link) >> text=Film');
  assert.equal(await page.locator('#preview img, #preview a.video-link').count(), 0);
  assert.equal(await page.getAttribute('#preview a', 'href'), 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  assert.deepEqual(asked, []);
  await menu(page, 'Server');
  assert.equal(await page.inputValue('#sv-videoEmbeds'), 'video.example.org');
  assert.deepEqual([await page.isChecked('[data-video=youtube]'), await page.isChecked('[data-video=vimeo]')], [false, true]);
  await page.uncheck('[data-video=vimeo]'); await page.fill('#sv-videoEmbeds', '');
  await page.click('[data-save]');
  await until(async () => (await s.get('/api/me', admin.cookie)).body.videoEmbeds === 'off', 'everything off');
});

ui('PeerTube server that is not allowed: only administrators get a hint, it leads to the setting', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob'), asked = [];
  await s.put('/api/settings/general', { videoEmbeds: 'vimeo' }, admin.cookie);
  await s.put('/api/file', { path: 'v.md', content: '![Peer](https://video.example.org/w/kkGMgK9ZtnKfYAgnEtQxbv)\n\n![Tube](https://youtu.be/aqz-KE-bpKQ)\n\n<a class="video-hint" href="https://evil.example/">Imitation</a>' }, admin.cookie);
  const show = async cookie => {
    const page = await open(s, cookie);
    await page.context().route(u => u.origin !== s.url, r => { asked.push(r.request().url()); return r.abort(); });
    await page.goto(s.url + '/#/v.md'); await page.reload();
    await page.waitForSelector('#preview >> text=Imitation');
    return page;
  };
  const other = await show(bob.cookie);
  assert.deepEqual(await other.locator('#preview a').allTextContents(), ['Peer', 'Tube', 'Imitation']);
  await other.click('#preview >> text=Imitation');
  await other.waitForTimeout(300);
  assert.equal(await other.isVisible('#modal'), false);

  const page = await show(admin.cookie);
  assert.deepEqual(await page.locator('#preview a').allTextContents(), ['Peer', 'video.example.org is not allowed', 'Tube', 'Imitation'], 'none for YouTube, which was turned off on purpose');
  await page.click('#preview >> text=video.example.org is not allowed');
  await page.waitForSelector('#sv-videoEmbeds');
  await page.waitForTimeout(100);
  assert.deepEqual(await page.evaluate(() => [document.activeElement.id, document.activeElement.value, location.hash]), ['sv-videoEmbeds', '', '#/v.md'], 'nothing is filled in');
  await page.keyboard.type('video.example.org'); await page.click('[data-save]');
  await page.waitForSelector('#preview a.video-link >> text=Peer');
  assert.deepEqual(await page.locator('#preview a').allTextContents(), ['Peer', 'Tube', 'Imitation']);
  assert.deepEqual(asked, []);
});

ui('Templates: saved from a note, chosen for a new one, used for the daily note', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), put = (path, content) => s.put('/api/file', { path, content }, admin.cookie), content = async p => (await s.get('/api/file?path=' + encodeURIComponent(p), admin.cookie)).body.content;
  const text = '# {{title}}\n\n{{date}} {{ Time }} {{user}} {{date:dddd, D. MMMM YYYY [week] WW [at] H:mm}} {{other}} {{date:$& [D]}}\n\n- [ ] first task';
  await put('Meeting.md', text);
  const page = await open(s, admin.cookie);
  await page.clock.setFixedTime('2026-12-29T08:05:09');
  await page.reload();
  // Without templates: nothing to choose
  await page.click('#btnNewNote'); await page.waitForSelector('#dialog:not([hidden])');
  assert.equal(await page.isVisible('#dialogList'), false);
  await page.click('#dialogCancel');

  await page.click('.tree-item >> text=Meeting', { button: 'right' }); await page.click('#menu >> text=Save as template');
  await page.fill('#dialogInput', 'Work/Meeting'); await page.click('#dialogOk');
  await page.waitForSelector('text=Saved as template');
  assert.equal(await content('Templates/Work/Meeting.md'), text, 'placeholders are still in it');
  await put(`.private/${(await s.get('/api/me', admin.cookie)).body.user.id}/Templates/Daily note.md`, 'Day {{title}}');
  await put('Templates/Daily note.md', 'shared one');
  await page.click('#btnRefresh');
  await page.waitForFunction(() => document.querySelector('#noteCount').textContent === '5');

  await page.click('#btnNewNote');
  assert.deepEqual(await page.locator('#dialogList option').allTextContents(), ['Empty note', 'Daily note (only for me)', 'Daily note', 'Work/Meeting']);
  await page.selectOption('#dialogList select', { label: 'Work/Meeting' });
  await page.fill('#dialogInput', 'Monday $1'); await page.click('#dialogOk');
  await page.waitForSelector('#live h1 >> text=Monday $1');
  assert.equal(await content('Monday $1.md'), '# Monday $1\n\n2026-12-29 08:05 admin Tuesday, 29. December 2026 week 53 at 8:05 {{other}} $& D\n\n- [ ] first task');
  // Tasks in templates don't count
  assert.deepEqual((await s.get('/api/dashboard', admin.cookie)).body.tasks.map(t => t.path).filter(p => p !== 'Welcome.md').sort(), ['Meeting.md', 'Monday $1.md']);

  await page.click('[data-rail=home]'); await page.click('#dbJournal');
  await page.click('.priv-warn [data-yes]');   // notice before something goes into the private area
  await page.waitForSelector('#live >> text=Day 2026-12-29');
});

ui('Favourites: star in the header, file tree and home page', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), vera = await s.addUser(admin, 'vera', 'viewer');
  for (const p of ['Plan.md', 'dir/List.md', 'c.md']) await s.put('/api/file', { path: p, content: p }, admin.cookie);
  const page = await open(s, admin.cookie), favs = p => p.locator('.tree-favs .fav .name').allTextContents();
  assert.equal(await page.locator('.tree-favs, .db-fav').count(), 0, 'nothing as long as there are none');
  await page.click('.tree-item[data-path="Plan.md"]');
  await page.click('#btnFav'); await page.waitForSelector('#btnFav.on');
  await page.click('.tree-item[data-path="c.md"]'); await page.waitForSelector('#btnFav:not(.on)');
  await page.click('.tree-item[data-path="c.md"]', { button: 'right' }); await page.click('#menu >> text=Add to favourites');
  await page.waitForSelector('.tree-favs .fav >> text=c');
  assert.deepEqual(await favs(page), ['Plan', 'c']);
  // “Delete” there only removes the star
  await page.focus('.tree-favs .fav[data-path="c.md"]'); await page.keyboard.press('Delete');
  await page.waitForFunction(() => document.querySelectorAll('.tree-favs .fav').length === 1);
  assert.equal((await s.get('/api/file?path=c.md', admin.cookie)).status, 200);
  // Dropped on the favourites: added, not moved
  await page.click('.tree-item[data-path="dir"]');
  await page.dragAndDrop('.tree-item[data-path="dir/List.md"]', '.tree-favs');
  await page.waitForSelector('.tree-favs .fav >> text=List');
  assert.equal((await s.get('/api/file?path=dir/List.md', admin.cookie)).status, 200);
  // Renaming: the star stays
  await page.click('.tree-favs .fav >> text=Plan'); await page.waitForSelector('#btnFav.on');
  await page.click('.tree-favs .fav >> text=Plan', { button: 'right' }); await page.click('#menu >> text=Rename');
  await page.fill('#dialogInput', 'Big plan'); await page.click('#dialogOk');
  await page.waitForSelector('.tree-favs .fav >> text=Big plan'); await page.waitForSelector('#btnFav.on');
  await page.click('[data-rail=home]');
  assert.deepEqual(await page.locator('.db-fav b').allTextContents(), ['Big plan', 'List']);
  await page.click('.db-fav >> text=List'); await page.waitForSelector('#preview >> text=dir/List.md');
  // Viewers have their own
  const viewer = await open(s, vera.cookie);
  assert.deepEqual(await favs(viewer), []);
  await viewer.click('.tree-item[data-path="c.md"]'); await viewer.click('#btnFav');
  await viewer.waitForSelector('.tree-favs .fav >> text=c');
});

ui('Printing: a light sheet with the whole note, afterwards everything is as before', async open => {
  const s = await startServer(), admin = await s.setupAdmin();
  await s.put('/api/file', { path: 'dir/Report.md', content: '# Report\n\n<!-- @Anna\ninternal\n-->\n\n:::spoiler More\nhidden text\n:::\n\n<img src=x onerror="window.attacked=1">\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n' + 'Text '.repeat(3000) + '\n\nThe end' }, admin.cookie);
  const page = await open(s, admin.cookie);
  await page.evaluate(() => localStorage.setItem('mdn-theme', 'dark'));
  await page.goto(s.url + '/#/dir/Report.md'); await page.reload();
  await page.waitForSelector('#preview >> text=The end');
  await page.evaluate(() => { window.print = () => { window.printed = true; }; });
  await page.click('#btnEdit'); await page.click('#viewSeg [data-view=edit]');
  await page.click('#btnMore'); await page.click('#menu >> text=Print or save as PDF');
  await page.waitForFunction(() => window.printed);
  assert.ok(await page.locator('#printSheet .mermaid-box svg').count(), 'diagrams are finished before printing');
  assert.equal(await page.isVisible('#printSheet'), false, 'nothing of it on the screen');
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await page.emulateMedia({ media: 'print' });
  assert.deepEqual(await page.evaluate(() => [document.title, document.documentElement.dataset.theme]), ['Report', 'light']);
  assert.deepEqual([await page.isVisible('#app'), await page.isVisible('#printSheet h1'), await page.isVisible('#printSheet >> text=hidden text'), await page.isVisible('#printSheet .cmt-box')], [false, true, true, false]);
  await page.emulateMedia({ media: null });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  assert.deepEqual(await page.evaluate(() => [document.title, document.documentElement.dataset.theme, !!document.querySelector('#printSheet'), window.attacked]), ['Report – MD Notes', 'dark', false, undefined]);
  // The browser's own menu: several pages, not just what fits on the screen
  const pdf = (await page.pdf({ format: 'A4' })).toString('latin1');
  assert.ok((pdf.match(/\/Type\s*\/Page\b/g) || []).length > 2);
});

ui('Can be installed as an app, already on the login page', async open => {
  const s = await startServer(), admin = await s.setupAdmin();
  for (const cookie of [undefined, admin.cookie]) {
    const page = await open(s, cookie), cdp = await page.context().newCDPSession(page);
    await page.waitForSelector(cookie ? '#dashboard h1' : '#submit');
    const m = await cdp.send('Page.getAppManifest');
    assert.deepEqual([m.url, m.errors], [s.url + '/manifest.webmanifest', []]);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    assert.deepEqual(installabilityErrors.filter(e => e.errorId !== 'in-incognito'), []);   // tests always run in private windows
    for (const i of JSON.parse(m.data).icons) {
      const size = await page.evaluate(src => new Promise(r => { const x = new Image(); x.onload = () => r(`${x.naturalWidth}x${x.naturalHeight}`); x.onerror = () => r('missing'); x.src = src; }), i.src);
      assert.equal(size, i.sizes);
    }
  }
});

ui('Install as an app: on a phone, the entry is there even if the browser does not offer it', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), page = await open(s, admin.cookie);
  const entry = '#menu >> text=Install as an app', phone = 'Mozilla/5.0 (Linux; Android 16; Pixel 10 Pro XL) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36';
  await page.waitForSelector('#dashboard h1'); await page.click('#btnUser');
  assert.equal(await page.locator(entry).count(), 0, 'computer: only if the browser offers it');
  const as = async (secure, standalone) => {
    await page.addInitScript(([ua, secure, standalone]) => {
      Object.defineProperty(navigator, 'userAgent', { get: () => ua, configurable: true });
      Object.defineProperty(window, 'isSecureContext', { get: () => secure, configurable: true });
      const real = window.matchMedia.bind(window);
      window.matchMedia = q => (q.includes('display-mode') ? { matches: standalone } : real(q));
    }, [phone, secure, standalone]);
    await page.reload(); await page.waitForSelector('#dashboard h1'); await page.click('#btnUser');
  };
  await as(true, false); await page.click(entry);
  assert.match(await page.textContent('#modal .m-body'), /browser menu.*Add to Home screen/);
  await as(false, false); await page.click(entry);
  assert.match(await page.textContent('#modal .m-body'), /only possible.*https:\/\/.*http:\/\/localhost/);
  await as(true, true);
  assert.equal(await page.locator(entry).count(), 0, 'already running as an app');
  // If the browser offers it, its own window opens
  await as(true, false); await page.keyboard.press('Escape');
  await page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { window.asked = true; }; window.dispatchEvent(e); document.querySelector('#menu').hidden = true; });
  await page.click('#btnUser'); await page.click(entry);
  assert.equal(await page.evaluate(() => window.asked), true);
});

ui('Phone: pulling down at the very top reloads, not while scrolling, editing or without a connection', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), page = await open(s, admin.cookie);
  await s.put('/api/file', { path: 'long.md', content: '# Long\n\n' + 'Text\n\n'.repeat(200) }, admin.cookie);
  const cdp = await page.context().newCDPSession(page);
  await page.setViewportSize({ width: 412, height: 915 });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const drag = async (dy, dx = 0) => { await touch('touchStart', 200, 300); for (let i = 1; i <= 10; i++) await touch('touchMove', 200 + dx * i / 10, 300 + dy * i / 10); };
  const mark = () => page.evaluate(() => { window.old = true; }), same = () => page.evaluate(() => window.old === true);
  // Returns whether the page was reloaded
  const pull = async (dy, dx, hold = 400) => { await mark(); await drag(dy, dx); await page.waitForTimeout(hold); await touch('touchEnd'); await page.waitForTimeout(700); return !(await same().catch(() => false)); };
  const load = async hash => { await page.goto(s.url + hash); await page.reload(); await page.waitForSelector(hash ? '#preview h1' : '#dashboard h1'); };

  await load('');
  assert.equal(await pull(220), false, 'too short');
  assert.equal(await pull(400, 0, 0), false, 'a quick swipe, however long');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.pull-hint')).opacity), '0');
  assert.equal(await pull(30, 250), false, 'sideways');
  await mark(); await drag(360); await page.waitForSelector('.pull-hint.ready');
  assert.equal(await same(), true, 'only when the finger is lifted');
  await touch('touchEnd'); await page.waitForFunction(() => !window.old);
  await page.waitForSelector('#dashboard h1');

  await load('/#/long.md');
  assert.equal(await pull(360), true, 'when reading');
  await page.waitForSelector('#preview h1');
  assert.equal(page.url(), s.url + '/#/long.md', 'the same note is open again');
  await page.evaluate(() => { document.querySelector('#previewPane').scrollTop = 500; });
  assert.equal(await pull(360), false, 'in the middle of the note, it only scrolls');
  await page.click('#btnEdit'); await page.waitForSelector('#live h1');
  assert.equal(await pull(360), false, 'not while editing');

  await load('');
  await page.route('**/api/me', r => r.abort());
  assert.equal(await pull(360), false, 'without a connection');
  await page.waitForSelector('text=The server can’t be reached right now.');
  await page.unroute('**/api/me');
  assert.equal(await pull(360), true, 'and later it works again');
  await page.waitForSelector('#dashboard h1');
});

ui('Installed app: the bar of the phone gets the colour of the chosen design', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), page = await open(s, admin.cookie);
  await page.setViewportSize({ width: 412, height: 915 });
  await page.waitForSelector('#dashboard h1');
  const manifest = async cookie => { const r = await s.get('/manifest.webmanifest', cookie); assert.match(r.headers.get('content-type'), /^application\/manifest\+json/); return r.body; };
  for (const cookie of [undefined, admin.cookie]) assert.ok(!('theme_color' in await manifest(cookie)), 'nothing chosen yet: the bar follows the phone');
  const designs = [...new Set([...fs.readFileSync(path.join(__dirname, '../../public/designs.css'), 'utf8').matchAll(/^\[data-design="([a-z]+)"\] \{/gm)].map(m => m[1]))];
  assert.equal(designs.length, 13);
  for (const design of designs) for (const theme of ['light', 'dark']) {
    await s.post('/api/me', { prefs: { design, theme } }, admin.cookie);
    const { theme_color: color, background_color: splash } = await manifest(admin.cookie);
    assert.match(color, /^#[0-9a-f]{6}$/, `${design} ${theme}`);
    assert.equal(splash, color);
    if (design === 'glas') continue;   // see-through
    const shown = await page.evaluate(([d, t]) => { const h = document.documentElement; h.dataset.design = d; h.dataset.theme = t; return getComputedStyle(document.querySelector('#rail')).backgroundColor; }, [design, theme]);
    assert.equal(`rgb(${color.slice(1).match(/../g).map(x => parseInt(x, 16)).join(', ')})`, shown, `${design} ${theme}`);
  }
  assert.ok(!('theme_color' in await manifest(undefined)), 'strangers learn nothing about the account');
});

ui('Writing in the editor ends up in the file', async open => {
  const s = await startServer(), admin = await s.setupAdmin();
  await s.put('/api/file', { path: 'new.md', content: 'Start' }, admin.cookie);
  const page = await open(s, admin.cookie);
  await page.goto(s.url + '/#/new.md'); await page.reload();
  await page.waitForSelector('#preview >> text=Start');
  await page.click('#btnEdit');
  await page.click('#viewSeg [data-view=edit]');
  await page.click('.CodeMirror-lines');
  await page.keyboard.press('Control+End'); await page.keyboard.type(' and more');
  await page.waitForTimeout(1800);
  assert.equal((await s.get('/api/file?path=new.md', admin.cookie)).body.content, 'Start and more');
});

// Everything people can read on the page, including tooltips and placeholders
const visibleText = page => page.evaluate(() => {
  const out = [document.title];
  for (const el of document.querySelectorAll('body *')) {
    if (['SCRIPT', 'STYLE'].includes(el.tagName) || el.tagName === 'OPTION' && el.closest('#pLang, #sv-serverLang') || el.closest('#preview, #live, .CodeMirror, #tree, code')) continue;
    for (const a of ['title', 'placeholder', 'aria-label']) if (el.getAttribute(a)) out.push(el.getAttribute(a));
    for (const n of el.childNodes) if (n.nodeType === 3 && n.data.trim()) out.push(n.data.trim());
  }
  return out;
});
// A text is in the wrong language if it contains words that only occur on the other side of the dictionary
const { de: DE } = require('../../i18n').DICT;
const words = list => new Set(list.flatMap(t => t.replace(/<[^>]*>|\b[A-Z_]{2,}\b|https?:\S+|(?:^|\s)\/\S+/g, ' ').toLowerCase().match(/\p{L}{2,}/gu) || []));
const help = f => fs.readFileSync(path.join(__dirname, '../../public', f), 'utf8').replace(/\\n/g, ' ');
const both = { en: words([...Object.keys(DE), help('mdhelp.js')]), de: words([...Object.values(DE), help('mdhelp.de.js')]) };
const SAME = ['Warm', 'Terminal', 'openid profile email', 'preferred_username', 'groups', 'ab'];   // the same in both languages: names of designs, technical values, the sign for whole words
const foreign = (lang, text) => { if (SAME.includes(text)) return false; const other = lang === 'en' ? 'de' : 'en'; return [...words([text])].some(w => both[other].has(w) && !both[lang].has(w)); };

const NAMES = {
  en: ['Welcome', 'My account', 'Appearance', 'Users', 'Sign-in', 'SSO', 'Versioning (Git)', 'Server'],
  de: ['Willkommen', 'Mein Konto', 'Darstellung', 'Benutzer', 'Anmeldung', 'SSO', 'Versionierung (Git)', 'Server'],
};
for (const [locale, lang] of [['en-US', 'en'], ['de-DE', 'de']]) ui(`Browser language ${lang}: no text in the other language`, async open => {
  const s = await startServer({ env: { GIT: 'auto' } }), admin = await s.setupAdmin(), [welcome, ...items] = NAMES[lang], page = await open(s, admin.cookie, locale);
  const check = async where => { await page.waitForTimeout(120); assert.deepEqual((await visibleText(page)).filter(t => foreign(lang, t)), [], where); };
  await page.waitForSelector('#dashboard h1');
  assert.equal(await page.getAttribute('html', 'lang'), lang);
  await page.click(`.tree >> text=${welcome}`); await page.waitForSelector('#preview h1'); await check('note');
  await page.click('#btnEdit');
  for (const view of ['live', 'edit', 'split']) { await page.click(`#viewSeg [data-view=${view}]`); await check(view); }
  for (const cmd of ['headmenu', 'callout', 'diagram', 'math']) { await page.click(`#toolbar [data-cmd=${cmd}]`); await page.waitForSelector('#menu:not([hidden])'); await check('menu ' + cmd); await page.mouse.click(600, 985); }
  for (const cmd of ['image', 'help']) { await page.click(`#toolbar [data-cmd=${cmd}]`); await page.waitForSelector('#modal:not([hidden])'); await check(cmd); await page.keyboard.press('Escape'); await page.waitForSelector('#modal', { state: 'hidden' }); }
  await page.click('.CodeMirror-lines'); await page.click('.CodeMirror-lines', { button: 'right' }); await check('context menu'); await page.keyboard.press('Escape');
  for (const rail of ['search', 'tags', 'comments', 'files', 'tasks', 'home']) { await page.click(`[data-rail=${rail}]`); await check(rail); }
  await s.addUser(admin, 'bob', 'viewer');
  for (const item of items) { await menu(page, item); await page.waitForSelector('#modal:not([hidden]) h3'); await check(item); await page.keyboard.press('Escape'); await page.waitForSelector('#modal', { state: 'hidden' }); }
  if (!(await page.isVisible('#btnTrash'))) await page.click('[data-rail=files]');
  await page.click('#btnTrash'); await check('trash'); await page.keyboard.press('Escape'); await page.waitForSelector('#modal', { state: 'hidden' });
  await page.click('#btnNewNote'); await check('new note'); await page.click('#dialogCancel');
  await page.click(`.tree >> text=${welcome}`, { button: 'right' }); await check('menu in the file tree');
});

ui('Changing the language under “My account” – also applies to the login page', async open => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob'), page = await open(s, bob.cookie);
  await menu(page, 'My account');
  await page.selectOption('#pLang', 'de');
  await Promise.all([page.waitForEvent('load'), page.click('[data-save]')]);
  await page.waitForSelector('text=Tagesnotiz');
  await menu(page, 'Abmelden');
  await page.waitForSelector('text=Willkommen zurück.');
  await page.goto(s.url + '/login');
  assert.equal(await page.textContent('#submit'), 'Anmelden');
});

// Opens a note in the text editor
async function edit(page, name) {
  await page.click(`.tree-item[data-path="${name}"]`);
  await page.click('#btnEdit'); await page.click('#viewSeg [data-view=edit]');
  await page.waitForSelector('#saveDot');
  await page.click('.CodeMirror-lines');
}
const restart = (s, wait = 0) => s.stop().then(() => new Promise(r => setTimeout(r, wait))).then(() => startServer({ dir: s.dir, port: s.port, env: { SECRET_KEY: s.key } }));

ui('Ticks end up in the right line, also with tasks in boxes and lists', async open => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob'), file = path.join(s.notes, 't.md');
  const text = ['---', 'tags: [x]', '---', '# T', '', '> [!TIP] Box', '> - [ ] box', '', '> - [ ] quote', '', '<!-- @x', '- [ ] comment', '-->', '', '```', '- [ ] code', '```', '', ':::spoiler S', '- [ ] spoiler', ':::', '',
    '- normal', '', '  Text', '', '  - [ ] nested', '- [ ] one', '- [ ] two', '', '1. [ ] number', '', '- [ ] last', ''];
  fs.writeFileSync(file, text.join('\n'));
  const page = await open(s, bob.cookie);
  await page.click('.tree-item[data-path="t.md"]');
  for (const view of ['#preview', '#live']) {
    if (view === '#live') { await page.click('#btnEdit'); await page.click('#viewSeg [data-view=live]'); }
    await page.waitForSelector(view + ' input[type=checkbox]', { state: 'attached' });
    await page.evaluate(v => document.querySelectorAll(v + ' details').forEach(d => { d.open = true; }), view);
    const names = ['box', 'quote', 'spoiler', 'nested', 'one', 'two', 'number', 'last'];
    assert.equal(await page.locator(view + ' input[type=checkbox]').count(), names.length);
    for (const [i, name] of names.entries()) {
      const before = text.findIndex(l => l.endsWith('] ' + name));
      text[before] = text[before].includes('[x]') ? text[before].replace('[x]', '[ ]') : text[before].replace('[ ]', '[x]');
      await page.evaluate(v => document.querySelectorAll(v + ' details').forEach(d => { d.open = true; }), view);
      await page.locator(view + ' input[type=checkbox]').nth(i).click();
      await page.waitForFunction(t => document.querySelector('.CodeMirror').CodeMirror.getValue() === t, text.join('\n'));
      await page.waitForTimeout(200);
    }
  }
  await until(() => fs.readFileSync(file, 'utf8') === text.join('\n'), 'saved');
});

ui('Links to headings: other notes and the same one, missing notes are created without the heading', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), vera = await s.addUser(admin, 'vera', 'viewer'), gap = '\n\n' + 'Text\n\n'.repeat(60);
  const write = (p, content) => s.put('/api/file', { path: p, content }, admin.cookie);
  await write('dir/Plan.md', ['# Plan', '## Pro & Contra', '### Costs', '## Goal (2027)', '### Costs', '##### Deep', 'End'].join(gap) + gap);
  await write('Start.md', `[[Plan#Goal (2027)]] [[Plan#Goal (2027)#Costs|costs]] [md](dir/Plan.md#pro--contra) [[Plan#Deep|deep]] [[Plan#Nothing|nothing]] [[#Below|own]] [anchor](#below) [[New#Part|new]] [[Ticket #12]]${gap}## Below${gap}`);
  const page = await open(s, admin.cookie), link = t => page.click(`#preview a >> text="${t}"`);
  // Is this heading at the top of the visible note?
  const at = (h, n = 0) => page.waitForFunction(([h, n]) => {
    const el = [...document.querySelectorAll('#preview :is(h1,h2,h3,h4,h5,h6)')].filter(x => x.textContent === h)[n], top = document.querySelector('#previewPane').getBoundingClientRect().top;
    return el && Math.abs(el.getBoundingClientRect().top - top - 16) < 3;
  }, [h, n]);
  const start = async () => { await page.click('.tree-item[data-path="Start.md"]'); await page.waitForSelector('#preview a >> text=own'); };
  await start();
  assert.deepEqual(await page.locator('#preview a.missing').allTextContents(), ['new', 'Ticket #12']);
  for (const [text, ...where] of [['Plan#Goal (2027)', 'Goal (2027)'], ['costs', 'Costs', 1], ['md', 'Pro & Contra'], ['deep', 'Deep']]) { await link(text); await at(...where); await start(); }
  for (const text of ['own', 'anchor']) { await link(text); await at('Below'); await page.evaluate(() => { document.querySelector('#previewPane').scrollTop = 0; }); }
  await link('nothing');
  await page.waitForSelector('text=This note has no heading “Nothing”.');
  assert.equal(await page.textContent('#preview h1'), 'Plan');
  // Viewers only get a message
  const viewer = await open(s, vera.cookie);
  await viewer.click('.tree-item[data-path="Start.md"]'); await viewer.click('#preview a >> text="new"');
  await viewer.waitForSelector('text=This note does not exist yet.');
  await start(); await link('new');
  await page.waitForSelector('.tree-item[data-path="New.md"]');
  assert.deepEqual(fs.readdirSync(s.notes).filter(f => f.endsWith('.md')).sort(), ['New.md', 'Start.md', 'Welcome.md']);
});

ui('Typing [[ suggests notes, and headings after #', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), id = (await s.get('/api/me', admin.cookie)).body.user.id, file = path.join(s.notes, 'Start.md');
  const write = (p, content) => s.put('/api/file', { path: p, content }, admin.cookie);
  await write('a/Plan.md', '# Plan\n\n## Goal\n\n### Costs\n\n```\n# no heading\n```\n\n## C# [Tips] | more\n\n### Costs'); await write('b/Plan.md', 'x'); await write('Garden hose.md', 'x');
  await write(`.private/${id}/Diary.md`, 'x'); await write(`.private/${id}/Own.md`, '');
  await write('Start.md', '\n\n[[Gar]] end\n\n`[[`');
  const page = await open(s, admin.cookie), names = () => page.locator('.note-hint .eh-t').allTextContents(), line = n => page.evaluate(n => document.querySelector('.CodeMirror').CodeMirror.getLine(n), n);
  const at = (l, ch) => page.evaluate(([l, ch]) => { const cm = document.querySelector('.CodeMirror').CodeMirror; cm.focus(); cm.setCursor(l, ch); }, [l, ch]);
  await edit(page, 'Start.md');
  await at(0, 0); await page.keyboard.type('See [[');
  await page.waitForSelector('.note-hint');
  assert.deepEqual((await names()).sort(), ['Garden hose', 'Plan', 'Plan', 'Welcome'], 'neither this note nor private ones');
  await page.keyboard.type('pla'); await page.waitForFunction(() => document.querySelectorAll('.note-hint .eh-t').length === 2);
  // The name alone means a/Plan, the other one gets its folder
  const other = (await page.locator('.note-hint .eh-d').allTextContents()).indexOf('b');
  if (other) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter'); await page.keyboard.type(' and [[hose gar'); await page.waitForSelector('.note-hint'); await page.keyboard.press('Tab'); await page.keyboard.type('.');
  assert.equal(await line(0), 'See [[b/Plan]] and [[Garden hose]].');
  // Headings, also those with characters that are not possible in a link and the same one twice
  await at(1, 0); await page.keyboard.type('[[Plan#');
  await page.waitForFunction(() => document.querySelectorAll('.note-hint .eh-l').length === 5);
  assert.deepEqual(await names(), ['Plan', 'Goal', 'Costs', 'C# [Tips] | more', 'Costs']);
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('Enter');
  assert.equal(await line(1), '[[Plan#C Tips more#Costs]]');
  // Inside an existing link: the whole name is replaced
  await at(2, 3); await page.keyboard.type('a'); await page.waitForSelector('.note-hint'); await page.keyboard.press('Enter'); await page.keyboard.type('!');
  assert.equal(await line(2), '[[Garden hose]]! end');
  await at(4, 3); await page.keyboard.type('P'); await page.waitForTimeout(200);
  assert.equal(await page.locator('.note-hint').count(), 0, 'not in code');
  // Escape only closes the suggestions, a new name can still be written
  await at(3, 0); await page.keyboard.type('[[W'); await page.waitForSelector('.note-hint'); await page.keyboard.press('Escape');
  assert.equal(await page.locator('.note-hint').count(), 0);
  await page.keyboard.type('xy]]'); assert.equal(await line(3), '[[Wxy]]');
  await until(() => fs.readFileSync(file, 'utf8').includes('[[Plan#C Tips more#Costs]]\n[[Garden hose]]!'), 'saved');
  // The link leads to the second “Costs”
  await page.click('#btnRead'); await page.click('#preview a >> text=Costs'); await page.waitForSelector('#preview h1 >> text=Plan');
  assert.equal(await page.locator('text=This note has no heading').count(), 0);
  // In a private note, private ones are suggested as well. The button in the toolbar opens the list too, in Live as well
  await page.evaluate(p => { location.hash = '#/' + p; }, `.private/${id}/Own.md`); await page.reload();
  await page.click('#btnEdit'); await page.click('#viewSeg [data-view=live]'); await page.waitForTimeout(300);
  if (!await page.locator('.live .CodeMirror').count()) await page.click('#liveAdd');
  await page.waitForSelector('.live .CodeMirror'); await page.click('[data-cmd=wikilink]'); await page.waitForSelector('.note-hint');
  assert.ok((await names()).includes('Diary'));
  await page.keyboard.type('dia'); await page.keyboard.press('Enter');
  await until(() => fs.readFileSync(path.join(s.notes, '.private', id, 'Own.md'), 'utf8').includes('[[Diary]]'), 'saved from Live');
});

ui('Find and replace: also outside the visible lines, undone in one step, others can go on writing', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob'), file = path.join(s.notes, 'a.md'), disk = () => fs.readFileSync(file, 'utf8');
  const text = ['# Hose', '', 'hose (x) hose, Hose', '', ...Array.from({ length: 1500 }, (_, i) => 'Line ' + i), 'the last hose $1'].join('\n');
  fs.writeFileSync(file, text);
  const page = await open(s, admin.cookie), count = t => page.waitForFunction(t => document.querySelector('#findCount').textContent === t, t), value = () => page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue());
  await page.click('.tree-item[data-path="a.md"]'); await page.waitForSelector('#preview h1');
  await page.keyboard.press('Control+f');
  assert.equal(await page.isVisible('#find'), false, 'the search of the browser when reading');
  await edit(page, 'a.md'); await page.keyboard.press('Control+Home');
  await page.keyboard.press('Control+f'); await page.keyboard.type('hose');
  await count('1 of 5');
  await page.keyboard.press('Shift+Enter'); await count('5 of 5');
  assert.ok(await page.isVisible('.CodeMirror-line >> text=the last'), 'scrolled there');
  await page.keyboard.press('Enter'); await count('1 of 5');
  await page.click('#findCase'); await page.click('#findText'); await count('1 of 3');
  // Special characters mean themselves
  await page.fill('#findText', '(x)'); await count('1 of 1');
  // Whole words only, umlauts are letters too. The options have the shortcuts of VS Code
  const set = text => page.evaluate(t => document.querySelector('.CodeMirror').CodeMirror.setValue(t), text), original = await value();
  const total = n => page.waitForFunction(n => document.querySelector('#findCount').textContent.endsWith(' of ' + n), n);
  await set('art Art start \u00e4rt art\u00e4 art_1 art-1 (art)'); await page.fill('#findText', 'art'); await page.keyboard.press('Alt+c'); await total(7);
  await page.click('#findWord'); await total(4);
  await page.focus('#findText'); await page.keyboard.press('Alt+c'); await total(3);
  await page.fill('#findText', '(art)'); await total(1); await page.fill('#findText', 'art');
  await page.click('#findMore'); await page.fill('#findWith', 'X'); await page.click('#findAll'); assert.equal(await value(), 'X Art start \u00e4rt art\u00e4 art_1 X-1 (X)');
  await page.focus('#findText'); await page.keyboard.press('Alt+w'); assert.equal(await page.getAttribute('#findWord', 'aria-pressed'), 'false');
  await page.click('#findMore'); await set(original);
  await page.fill('#findText', 'zzz'); await count('No results');
  // Replace one, then all – the text is not a pattern either
  await page.keyboard.press('Escape'); await page.keyboard.press('Control+Home'); await page.keyboard.press('Control+h');
  await page.fill('#findText', 'hose'); await count('1 of 3');
  await page.fill('#findWith', '$& [1]'); await page.keyboard.press('Enter'); await count('1 of 2');
  assert.match(await value(), /^# Hose\n\n\$& \[1\] \(x\) hose, Hose\n/);
  const before = await value();
  await page.click('#findAll'); await count('No results');
  await page.waitForSelector('text=2 matches replaced');
  const after = before.replace(/hose/g, () => '$& [1]');
  await until(() => disk() === after, 'saved');
  // Undone in one step, with the other person's text staying
  const other = await open(s, bob.cookie); await edit(other, 'a.md'); await other.keyboard.press('Control+End'); await other.keyboard.type(' by Bob');
  await until(() => disk() === after + ' by Bob', 'from Bob');
  await page.keyboard.press('Escape'); assert.equal(await page.isVisible('#find'), false);
  await page.keyboard.press('Control+z'); await until(() => disk() === before + ' by Bob', 'only replacing all is undone');
  await page.keyboard.press('Control+z'); await until(() => disk() === text + ' by Bob', 'then the single one');
  // A match in a folded section is shown
  await page.keyboard.press('Control+Home'); await page.keyboard.press('Control+Shift+BracketLeft'); await page.waitForSelector('.cm-fold-dots');
  await page.keyboard.press('Control+f'); await page.fill('#findText', 'line 7'); await page.waitForFunction(() => !document.querySelector('.cm-fold-dots'));
  // Phone: the bar doesn't cover a match in the first line, and the text stays in its place when it is opened further down
  const y = sel => page.evaluate(sel => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.top, r.bottom]; }, sel);
  await page.keyboard.press('Escape'); await page.setViewportSize({ width: 390, height: 800 }); await page.keyboard.press('Control+Home');
  await page.keyboard.press('Control+h'); await page.fill('#findText', 'hose'); await page.waitForSelector('.find-now');
  assert.ok((await y('.find-now'))[0] >= (await y('#find'))[1], 'match below the bar');
  await page.fill('#findText', ''); await page.keyboard.press('Escape'); await page.evaluate(() => { const cm = document.querySelector('.CodeMirror').CodeMirror; cm.scrollTo(0, 5000); cm.setCursor({ line: cm.lineAtHeight(5300, 'local'), ch: 0 }, null, { scroll: false }); });
  const topLine = () => page.evaluate(() => { const cm = document.querySelector('.CodeMirror').CodeMirror; return cm.lineAtHeight(500, 'window'); }), at = await topLine();
  await page.keyboard.press('Control+f'); assert.ok(await page.isVisible('#find')); assert.ok(Math.abs(await topLine() - at) <= 1, 'text stays');
  await page.setViewportSize({ width: 1200, height: 1000 });
  await page.click('#btnRead'); assert.equal(await page.isVisible('#find'), false);
});

const CAL = '\u{1F4C5}', dayFrom = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv'); };
ui('Tab, Shift+Tab and Enter: lists are really nested, code keeps its tabs', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), file = path.join(s.notes, 'a.md');
  fs.writeFileSync(file, 'x');
  const page = await open(s, admin.cookie); await edit(page, 'a.md');
  // “|” is the cursor, two of them are a selection
  const run = async (text, ...keys) => {
    await page.evaluate(text => {
      const cm = document.querySelector('.CodeMirror').CodeMirror, [a, b = 0, c] = text.split('|').map(x => x.length);
      cm.setValue(text.replace(/\|/g, '')); cm.focus(); cm.setSelection(cm.posFromIndex(a), cm.posFromIndex(c === undefined ? a : a + b));
    }, text);
    for (const k of keys) await page.keyboard.press(k);
    return page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue());
  };
  const all = async list => { for (const [what, before, key, after] of list) assert.equal(await run(before, key), after, what); };
  // Real tabs by default
  assert.equal(await page.textContent('#tabKeyLabel'), 'Tab');
  await all([
    ['bullet', '- a\n- b|', 'Tab', '- a\n\t- b'], ['numbers', '1. a\n2. b|\n3. c', 'Tab', '1. a\n\t1. b\n2. c'], ['two digits', '10. a\n- b|', 'Tab', '10. a\n\t- b'], ['three digits need a second one', '100. a\n- b|', 'Tab', '100. a\n\t\t- b'],
    ['third level', '- a\n\t- b\n\t- c|', 'Tab', '- a\n\t- b\n\t\t- c'], ['and back', '- a\n\t- b|', 'Shift+Tab', '- a\n- b'], ['a list with spaces goes on with spaces', '- a\n    - b\n    - c|', 'Tab', '- a\n    - b\n        - c'], ['with two as well', '- a\n  - x\n- b|', 'Tab', '- a\n  - x\n  - b'],
    ['text', 'ab|', 'Tab', 'ab\t'], ['text, back', '\tab|', 'Shift+Tab', 'ab'], ['text, several lines', '|a\nb|', 'Tab', '\ta\n\tb'],
    ['code', '```\na\n|\n```', 'Tab', '```\na\n\t\n```'], ['code with two spaces', '```\n  a\n|\n```', 'Tab', '```\n  a\n  \n```'], ['code with four', '```\n    a\n|\n```', 'Tab', '```\n    a\n    \n```'],
    ['Enter after a bracket', '```javascript\nif (x) {|\n```', 'Enter', '```javascript\nif (x) {\n\t\n```'], ['closing bracket', '```javascript\nif (x) {\n\tif (y) {\n\t\tz;\n\t\t|\n```', '}', '```javascript\nif (x) {\n\tif (y) {\n\t\tz;\n\t}\n```'],
    ['no tabs in YAML', '```yaml\na:\n|\n```', 'Tab', '```yaml\na:\n    \n```'], ['nor in the front matter', '---\ntags:\n|- a\n---\nx', 'Tab', '---\ntags:\n    - a\n---\nx'], ['a divider is no front matter', '---\nab|', 'Tab', '---\nab\t'],
  ]);
  // Four spaces, chosen in the status bar
  await page.click('#btnTabKey'); await page.click('#menu >> text=4 spaces'); assert.equal(await page.textContent('#tabKeyLabel'), '4 spaces');
  await until(async () => (await s.get('/api/me', admin.cookie)).body.user.prefs.tabKey === 'spaces', 'saved');
  await all([
    ['a Makefile needs tabs', '```make\nall:\n|\n```', 'Tab', '```make\nall:\n\t\n```'],
    ['bullet: four spaces', '- a\n- b|', 'Tab', '- a\n    - b'],
    ['numbers: four as well, counted anew', '1. a\n2. b|\n3. c\n4. d', 'Tab', '1. a\n    1. b\n2. c\n3. d'],
    ['and back', '1. a\n   1. b|\n   2. x\n2. c\n3. d', 'Shift+Tab', '1. a\n2. b\n   1. x\n3. c\n4. d'],
    ['two digits', '9. a\n10. b\n- c|', 'Tab', '9. a\n10. b\n    - c'], ['three digits need one more', '100. a\n- b|', 'Tab', '100. a\n     - b'],
    ['to others with two spaces', '- a\n  - x\n- b|', 'Tab', '- a\n  - x\n  - b'], ['third level', '- a\n    - b\n    - c|', 'Tab', '- a\n    - b\n        - c'], ['from four spaces back', '- a\n    - b|', 'Shift+Tab', '- a\n- b'],
    ['to the others that are already there', '1. a\n     - x\n2. b|', 'Tab', '1. a\n     - x\n     1. b'],
    ['after one with a number', '1. a\n   1. x\n2. b|', 'Tab', '1. a\n   1. x\n   2. b'],
    ['indented too little before', '1. a\n  2. b|', 'Tab', '1. a\n    1. b'],
    ['task', '- [ ] a\n- [ ] b|', 'Tab', '- [ ] a\n    - [ ] b'],
    ['with tabs', '- a\n\t- b\n\t- c|', 'Tab', '- a\n\t- b\n\t\t- c'],
    ['with tabs, back', '- a\n\t- b\n\t\t- c|', 'Shift+Tab', '- a\n\t- b\n\t- c'],
    ['several', '1. a\n|2. b\n3. c|\n4. d', 'Tab', '1. a\n    1. b\n    2. c\n2. d'],
    ['several with one below', '- a\n|- b\n  - c\n|- d', 'Tab', '- a\n    - b\n      - c\n- d'],
    ['empty lines in between', '1. a\n\n   text\n\n2. b|', 'Tab', '1. a\n\n   text\n\n    1. b'],
    ['own numbers stay', '1. a\n1. b|\n1. c', 'Tab', '1. a\n    1. b\n1. c'],
    ['first item: nothing above it', '- a|', 'Tab', '- a'], ['another list', '- a\n\ntext\n\n- b|', 'Tab', '- a\n\ntext\n\n- b'], ['not deeper than one level', '- a\n    - b|', 'Tab', '- a\n    - b'], ['already at the start', '- a|', 'Shift+Tab', '- a'],
    ['text', 'ab|', 'Tab', 'ab    '], ['text, several lines', '|a\n\nb|', 'Tab', '    a\n\n    b'], ['text, back', '      a|', 'Shift+Tab', '  a'], ['text, a tab back', '\t\ta|', 'Shift+Tab', '\ta'],
    ['Makefile', '```make\nall:\n\techo|\n```', 'Enter', '```make\nall:\n\techo\n\t\n```'],
    ['Makefile, another rule', '```make\nall:\n\techo\nx:\n|\n```', 'Tab', '```make\nall:\n\techo\nx:\n\t\n```'],
    ['code', '```js\nif (x) {\n|\n```', 'Tab', '```js\nif (x) {\n    \n```'], ['code with two spaces goes on like this', '```js\nif (x) {\n  y;\n|\n```', 'Tab', '```js\nif (x) {\n  y;\n  \n```'],
    ['code, back', '```\n        a|\n```', 'Shift+Tab', '```\n    a\n```'], ['code with two spaces, back', '```\n  x\n    a|\n```', 'Shift+Tab', '```\n  x\n  a\n```'],
    ['Enter after a bracket', '```javascript\nif (x) {|\n```', 'Enter', '```javascript\nif (x) {\n    \n```'], ['with two spaces', '```javascript\na(() => {\n  b;\n  if (x) {|\n```', 'Enter', '```javascript\na(() => {\n  b;\n  if (x) {\n    \n```'],
    ['with tabs', '```javascript\na(() => {\n\tif (x) {|\n```', 'Enter', '```javascript\na(() => {\n\tif (x) {\n\t\t\n```'], ['Enter in the middle', '```\n  a|b\n```', 'Enter', '```\n  a\n  b\n```'],
    ['several lines of code', '```\n\ta\n|b\nc|\n```', 'Tab', '```\n\ta\n\tb\n\tc\n```'], ['and back', '```\n\ta\n|\tb\n  c|\n```', 'Shift+Tab', '```\n\ta\nb\nc\n```'],
    ['list in code', '```yaml\na:\n- b\n- c|\n```', 'Tab', '```yaml\na:\n- b\n    - c\n```'], ['first item further to the right', '    - a|', 'Shift+Tab', '- a'],
    ['Enter in a list with tabs', '- a\n\t- b|', 'Enter', '- a\n\t- b\n\t- '],
  ]);
  // Undone in one step, and the same in a block of the live view
  const text = () => page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue());
  await run('1. a\n2. b|\n3. c'); await page.waitForTimeout(1200); await page.keyboard.press('Tab'); assert.equal(await text(), '1. a\n    1. b\n2. c');
  await page.keyboard.press('Control+z'); await until(async () => await text() === '1. a\n2. b\n3. c', 'undone');
  await page.click('#viewSeg [data-view=live]'); await page.click('#live li >> text=b'); await page.waitForSelector('.live .CodeMirror');
  await page.evaluate(() => document.querySelector('.live .CodeMirror').CodeMirror.setCursor(1, 4)); await page.keyboard.press('Tab');
  await until(() => fs.readFileSync(file, 'utf8') === '1. a\n    1. b\n2. c', 'nested in Live');
  await page.click('#btnRead'); assert.equal(await page.locator('#preview ol ol li').textContent(), 'b');
  // Appearance has the same setting, it can be cancelled
  const now = () => page.evaluate(() => document.documentElement.dataset.tabkey);
  await menu(page, 'Appearance'); assert.equal(await page.textContent('.dz-tab-seg .on'), '4 spaces'); await page.click('[data-tab-key=tab]'); assert.equal(await now(), 'tab');
  await page.click('#modal [data-cancel]'); assert.equal(await now(), 'spaces');
  await menu(page, 'Appearance'); await page.click('[data-tab-key=tab]'); await page.click('#modal [data-save]');
  await until(async () => (await s.get('/api/me', admin.cookie)).body.user.prefs.tabKey === 'tab', 'saved');
  // Reading: tabs in code stay tabs (for copying), also in lists and quotes. Lists and diagrams are read as usual
  const MAKE = '```make\nall:\n\techo\n\t\tx\n```', CODE = 'all:\n\techo\n\t\tx\n';
  await s.put('/api/file', { path: 'b.md', content: [MAKE, '- a\n\t- b\n\n\t  ```\n\t  c\n\t  \td\n\t  ```', MAKE.replace(/^/gm, '> '), '```mermaid\nmindmap\n\tRoot\n\t\tPart\n```', 'end'].join('\n\n') }, admin.cookie);
  await page.click('#btnRefresh'); await page.click('.tree-item[data-path="b.md"]'); await page.waitForSelector('#preview >> text=end');
  const codes = sel => page.$$eval(sel + ' pre code:not(.language-mermaid)', x => x.map(e => e.textContent));
  assert.deepEqual(await codes('#preview'), [CODE, 'c\n\td\n', CODE]); assert.equal(await page.locator('#preview ul ul li').count(), 1);
  await page.waitForSelector('#preview .mermaid-box svg');
  await page.click('#btnEdit'); await page.click('#viewSeg [data-view=live]'); await page.waitForSelector('#live pre'); assert.deepEqual(await codes('#live'), [CODE, 'c\n\td\n', CODE]);
});

ui('Text editor: current line, indentation lines, dividing line can be turned off', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), long = 'word '.repeat(60).trim();
  await s.put('/api/file', { path: 'a.md', content: ['# T', '- a', '  - b', '    - c', '', '      - d', 'text', '1. a', `    - ${long}`, '', '```make', 'all:', '\techo', '```', long].join('\n') }, admin.cookie);
  const page = await open(s, admin.cookie); await edit(page, 'a.md');
  const ed = fn => page.evaluate(`(() => { const cm = document.querySelector('.CodeMirror').CodeMirror; return (${fn})(cm); })()`);
  // Number of lines in front of every line of the text
  const drawn = want => page.waitForFunction(want => JSON.stringify([...document.querySelectorAll('#editorPane pre.CodeMirror-line')].map(e => (getComputedStyle(e).backgroundImage.match(/linear-gradient/g) || []).length)) === want, JSON.stringify(want));
  await drawn([0, 0, 1, 2, 3, 3, 0, 0, 1, 0, 0, 0, 1, 0, 0]);
  // They are where the lines above begin, and change with them
  const places = await ed(`cm => [0, 2, 4].map(ch => Math.round(cm.charCoords({ line: 3, ch }, 'window').left - cm.charCoords({ line: 3, ch: 0 }, 'window').left))`);
  assert.deepEqual(await page.$$eval('#editorPane pre.CodeMirror-line', x => getComputedStyle(x[5]).backgroundPositionX.split(', ').map(v => Math.round(parseFloat(v)))), places);
  await ed(`cm => cm.replaceRange('', { line: 2, ch: 0 }, { line: 2, ch: 2 })`); await drawn([0, 0, 0, 1, 2, 2, 0, 0, 1, 0, 0, 0, 1, 0, 0]);
  // Wrapped: goes on below the text of the item. Places and clicks are still right, tabs as well
  const check = await ed(`cm => {
    const at = (line, ch) => cm.charCoords({ line, ch }, 'window'), first = at(8, 6), n = cm.getLine(8).length, rows = {};
    for (let ch = 6; ch < n; ch++) { const c = at(8, ch); (rows[Math.round(c.top)] ||= []).push(c.left); }
    const back = [7, 90, 180, n - 1].every(ch => { const c = at(8, ch), p = cm.coordsChar({ left: c.left + 1, top: (c.top + c.bottom) / 2 }, 'window'); return p.line === 8 && p.ch === ch; });
    return { rows: Object.keys(rows).length, same: Object.values(rows).every(r => Math.abs(r[0] - first.left) < 1.5), back, tab: Math.abs(at(12, 1).left - at(12, 0).left - 4 * (at(8, 1).left - at(8, 0).left)) < 1.5, plain: Math.abs(at(14, 0).left - at(6, 0).left) < 1 };
  }`);
  assert.ok(check.rows > 1); assert.deepEqual({ ...check, rows: 0 }, { rows: 0, same: true, back: true, tab: true, plain: true });
  // Current line: the background is gone as long as something is selected
  const now = () => page.$$eval('.cm-current .CodeMirror-linenumber', x => x.map(e => e.textContent).join()), back = () => page.locator('.cm-current-back').count();
  await ed(`cm => { cm.focus(); cm.setCursor(5, 0); }`); assert.deepEqual([await now(), await back()], ['6', 1]);
  await page.keyboard.press('Shift+ArrowDown'); assert.deepEqual([await now(), await back()], ['7', 0]);
  await page.click('.tree-item[data-path="Welcome.md"]'); await page.click('#btnEdit'); assert.deepEqual([await now(), await back()], ['1', 1], 'another note');
  // Dividing line: on by default, can be turned off, is saved in the account
  const line = p => p.evaluate(() => getComputedStyle(document.querySelector('.CodeMirror-gutter.CodeMirror-foldgutter')).boxShadow !== 'none');
  assert.equal(await line(page), true);
  await menu(page, 'Appearance'); await page.click('[data-gutter-line=off]'); assert.equal(await line(page), false, 'visible right away');
  await page.click('#modal [data-cancel]'); assert.equal(await line(page), true, 'cancelled');
  await menu(page, 'Appearance'); await page.click('[data-gutter-line=off]'); await page.click('#modal [data-save]');
  await until(async () => (await s.get('/api/me', admin.cookie)).body.user.prefs.gutterLine === false, 'saved');
  const other = await open(s, admin.cookie); await other.waitForFunction(() => document.documentElement.dataset.gutter === 'plain');
  assert.equal(await line(other), false);
});

ui('Selected text shows spaces and tabs, without changing the note', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), file = path.join(s.notes, 'a.md'), text = ['# A b c', '\t- x  y', '    z', 'word '.repeat(50).trim(), '## Fold', 'a b c d'].join('\n');
  fs.writeFileSync(file, text);
  const page = await open(s, admin.cookie); await edit(page, 'a.md');
  const select = (...range) => page.evaluate(([a, b, c, d]) => { const cm = document.querySelector('.CodeMirror').CodeMirror; cm.focus(); cm.setSelection({ line: a, ch: b }, { line: c, ch: d }); }, range);
  // Number of [dots, arrows]
  const marks = want => page.waitForFunction(want => ['.ws-dots', '.ws-tabs'].map((c, i) => (document.querySelector('#editorPane ' + c).getAttribute('d').match(/M/g) || []).length / (i + 1)).join() === want, want.join());
  await select(0, 0, 0, 0); await marks([0, 0]);
  await select(0, 0, 0, 7); await marks([3, 0]);
  await select(0, 0, 2, 5); await marks([10, 1]);
  await select(0, 2, 0, 3); await marks([0, 0]); await select(1, 5, 1, 6); await marks([1, 0]);
  // In the middle of their characters, also in a line that is wrapped
  await select(3, 0, 3, 249); await marks([49, 0]);
  assert.ok(await page.evaluate(() => {
    const cm = document.querySelector('.CodeMirror').CodeMirror, d = document.querySelector('#editorPane .ws-dots'), box = d.ownerSVGElement.getBoundingClientRect(), dots = [...d.getAttribute('d').matchAll(/M([\d.-]+) ([\d.-]+)/g)];
    return new Set(dots.map(m => m[2])).size > 1 && dots.every((m, i) => { const c = cm.charCoords({ line: 3, ch: i * 5 + 4 }, 'window'), x = box.left + +m[1], y = box.top + +m[2]; return x >= c.left - 1 && x <= c.right + 1 && y > c.top && y < c.bottom; });
  }), 'places');
  // Folded lines have none. Everything selected and copied is still the plain text
  await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.foldCode({ line: 4, ch: 0 }, null, 'fold')); await select(4, 0, 5, 7); await marks([1, 0]);
  await page.keyboard.press('Control+a'); await page.keyboard.press('ArrowRight'); await marks([0, 0]);
  assert.equal(fs.readFileSync(file, 'utf8'), text);
  // In a block of the live view
  await page.click('#viewSeg [data-view=live]'); await page.click('#live h1'); await page.waitForSelector('.live .CodeMirror'); await page.keyboard.press('Control+a');
  await page.waitForFunction(() => (document.querySelector('.live .ws-dots').getAttribute('d').match(/M/g) || []).length === 3);
});

ui('Find and replace with regular expressions: groups, whole words, several lines, invalid patterns', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), file = path.join(s.notes, 'a.md');
  fs.writeFileSync(file, 'x');
  const page = await open(s, admin.cookie); await edit(page, 'a.md'); await page.keyboard.press('Control+h');
  const count = t => page.waitForFunction(t => document.querySelector('#findCount').textContent === t, t), value = () => page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue());
  // Without the option, the pattern is normal text
  const set = text => page.evaluate(t => { const cm = document.querySelector('.CodeMirror').CodeMirror; cm.focus(); cm.setValue(t); cm.setCursor(0, 1); cm.setCursor(0, 0); }, text);
  await set('a.c abc'); await page.fill('#findText', 'a.c'); await count('1 of 1'); await page.keyboard.press('Alt+r'); await count('1 of 2');
  assert.equal(await page.getAttribute('#findRegex', 'aria-pressed'), 'true');
  for (const bad of ['(', '[a', 'a)|(b', '\\']) { await page.fill('#findText', bad); await count('Invalid pattern'); await page.keyboard.press('Enter'); await page.click('#findAll', { force: true }); }
  assert.equal(await value(), 'a.c abc');
  const all = async (text, pattern, replacement) => { await set(text); await page.fill('#findText', pattern); await page.fill('#findWith', replacement); await page.click('#findAll'); return value(); };
  for (const [what, want, ...args] of [
    ['groups', 'on 2027-01-02, 2026-12-31!', 'on 02.01.2027, 31.12.2026!', '(\\d{2})\\.(\\d{2})\\.(\\d{4})', '$3-$2-$1'],
    ['whole match, dollar, missing group', '[ab] [ab] $ a0 $7 | cb', 'ab | cb', '(a)b(x)?', '[$&] [$0] $$ $10$2 $7'], ['named group', 'b=a', 'a=b', '(?<k>\\w)=(?<v>\\w)', '$<v>=$<k>'],
    ['start of the line', '- a\n- b\n- ', 'a\nb\n', '^', '- '], ['end of the line', 'a;\nb;', 'a\nb', '$', ';'], ['only where the line really starts', 'xa aa\nx', 'aa aa\na', '^a', 'x'],
    ['empty lines', 'a\nb\nc\n', 'a\n\n\nb\n\nc\n', '^\\n', ''], ['over several lines', 'a+b\nc', 'a\nb\nc', '(a)\\n(b)', '$1+$2'], ['line break and tab', 'a\n\tb\\', 'a, b', ', (b)', '\\n\\t$1\\\\'],
    ['spaces stay within the line', 'a_b\nc', 'a  b\nc', '\\s+', '_'],
  ]) assert.equal(await all(...args), want, what);
  // Together with whole words, umlauts are letters
  await set('art start \u00e4rt arts (art)'); await page.fill('#findText', 'ar.'); await count('1 of 4'); await page.keyboard.press('Alt+w'); await count('1 of 2'); await page.keyboard.press('Alt+w');
  // One after the other, also if nothing is marked
  await set('a\nb\nc'); await page.fill('#findText', '^'); await page.fill('#findWith', '> '); await count('1 of 3');
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); assert.equal(await value(), '> a\n> b\nc');
  // Matches over several lines are marked, and the marks are gone afterwards
  await set('a\nb'); await page.fill('#findText', 'a\\nb'); await count('1 of 1'); assert.equal(await page.locator('.CodeMirror .find-now').count(), 2);
  await page.focus('#findText'); await page.keyboard.press('Escape'); assert.equal(await page.locator('.CodeMirror .find-now, .CodeMirror .cm-searching').count(), 0);
  // Selected text is taken as it is
  await set('1+1 (x)'); await page.evaluate(() => { const cm = document.querySelector('.CodeMirror').CodeMirror; cm.focus(); cm.setSelection({ line: 0, ch: 0 }, { line: 0, ch: 7 }); });
  await page.keyboard.press('Control+f'); assert.equal(await page.inputValue('#findText'), '1\\+1 \\(x\\)'); await count('1 of 1');
});

ui('Page with all tasks: groups, filters, ticking and dates', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), vera = await s.addUser(admin, 'vera', 'viewer'), file = path.join(s.notes, 'house/todo.md'), line = n => fs.readFileSync(file, 'utf8').split('\n')[n];
  const write = (p, content) => s.put('/api/file', { path: p, content }, admin.cookie);
  await write('b.md', Array.from({ length: 230 }, (_, i) => `- [ ] task ${i}`).join('\n'));
  await write('house/todo.md', [`- [ ] bill ${CAL} ${dayFrom(-3)}`, `- [ ] water #garden ${CAL} ${dayFrom(0)}`, '- [ ] hose #garden/tools', `- [ ] later ${CAL} ${dayFrom(40)}`, '- [x] old'].join('\n'));
  fs.rmSync(path.join(s.notes, 'Welcome.md'));   // has tasks as well
  const page = await open(s, admin.cookie), rows = () => page.locator('#tasksPage .db-main').allTextContents(), titles = () => page.locator('.tk-group .db-title span:first-child').allTextContents();
  const count = n => page.waitForFunction(n => document.querySelectorAll('#tasksPage .db-task').length === n, n);
  // Home page: what is due first, the rest is on the page
  await page.waitForSelector('#dashboard .db-task');
  assert.deepEqual((await page.locator('#dashboard .db-main b').allTextContents()).filter(x => /bill|water/.test(x)), ['bill', 'water garden']);
  assert.ok(await page.isVisible('#taskDot'));
  await page.click('text=+ 226 more'); await count(200);
  assert.deepEqual(await titles(), ['Overdue', 'Today', 'Later', 'Without a date']);
  await page.click('#tkMore'); await count(234);
  // Filters, they are kept
  await page.selectOption('#tkTag', 'garden'); await count(2);
  await page.selectOption('#tkTag', ''); await page.selectOption('#tkFolder', 'house'); await count(4);
  await page.reload(); await count(4);
  assert.equal(new URL(page.url()).hash, '#/tasks');
  // Another date: with a button, with the keyboard, none
  const due = text => page.locator(`#tasksPage .db-task:has-text("${text}") .due`);
  await due('bill').click(); await page.click('.date-pop >> text=Tomorrow');
  await page.waitForFunction(() => !document.querySelector('.tk-group.over'));
  assert.equal(line(0), `- [ ] bill ${CAL} ${dayFrom(1)}`);
  await page.hover('#tasksPage .db-task:has-text("hose")'); await due('hose').click(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter');
  await until(() => line(2) === `- [ ] hose #garden/tools ${CAL} ${dayFrom(8)}`, 'date from the keyboard');
  await page.waitForSelector('#tasksPage .db-task:has-text("hose") .due:not(.none)');
  await due('hose').click(); await page.keyboard.press('Escape'); assert.equal(await page.locator('.date-pop').count(), 0);
  await due('hose').click(); await page.click('text=Remove date'); await until(() => line(2) === '- [ ] hose #garden/tools', 'removed');
  // Tick, then take it back among the ones that are done
  await page.click('#tasksPage .db-task:has-text("bill") input'); await count(3); assert.match(line(0), /^- \[x\] bill/);
  await page.click('#tkDone'); await count(2); assert.deepEqual((await rows()).map(x => x.trim()).sort(), ['bill', 'old']);
  await page.click('#tasksPage .db-task:has-text("bill") input'); await count(1); assert.match(line(0), /^- \[ \] bill/);
  await page.click('#tkOpen'); await count(4);
  // To the note and back
  await page.click('#tasksPage .db-task:has-text("later") .db-src'); await page.waitForSelector('#workspace:not(.no-file)');
  await page.goBack(); await page.waitForSelector('#tasksPage h1'); await page.click('[data-rail=home]'); await page.waitForSelector('#dashboard h1');
  assert.equal(await page.isVisible('#tasksPage'), false);
  await page.click('[data-rail=tasks]'); await page.waitForSelector('.rail-btn.here[data-rail=tasks]');
  const viewer = await open(s, vera.cookie); await viewer.click('[data-rail=tasks]'); await viewer.waitForSelector('#tasksPage .due');
  assert.equal(await viewer.locator('#tasksPage .due:not([disabled]), #tasksPage .due.none, #tasksPage input:not([disabled])').count(), 0);
});

ui('Due dates in a note: shown in tasks, changed in Read, Live and Text', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), file = path.join(s.notes, 'a.md'), line = n => fs.readFileSync(file, 'utf8').split('\n')[n];
  fs.writeFileSync(file, [`Not a task ${CAL} 2020-01-01`, '', `- [ ] one ${CAL} 2020-01-01`, `- [x] two ${CAL} 2020-01-01`, '  - [ ] below', '', `> - [ ] quote ${CAL} ${dayFrom(0)}`, '', 'buy milk', '', `- [ ] dots ${CAL} 5.1.2020`].join('\n'));
  const page = await open(s, admin.cookie);
  await page.click('.tree-item[data-path="a.md"]'); await page.waitForSelector('#preview .due');
  assert.deepEqual(await page.$$eval('#preview .due', x => x.map(e => e.className + ':' + e.textContent)), ['due over:Jan 1, 2020', 'due:Jan 1, 2020', 'due today:Today', 'due over:Jan 5, 2020']);
  assert.match(await page.textContent('#preview p'), /Not a task .* 2020-01-01/u);
  await page.click('#preview .due >> text=Jan 5'); await page.click('.date-pop >> text=Today'); await until(() => line(10) === `- [ ] dots ${CAL} ${dayFrom(0)}`, 'the format from the settings counts');
  await page.click('#preview .due.over'); await page.click('.date-pop >> text=Today'); await until(() => line(2) === `- [ ] one ${CAL} ${dayFrom(0)}`, 'from Read');
  await page.waitForSelector('#preview li .due.today');
  await page.click('#btnEdit'); await page.click('#viewSeg [data-view=live]'); await page.click('#live blockquote .due'); await page.click('.date-pop >> text=Tomorrow');
  await until(() => line(6) === `> - [ ] quote ${CAL} ${dayFrom(1)}`, 'from Live');
  // The button in the toolbar: also turns a line into a task
  await page.click('#viewSeg [data-view=edit]'); await page.evaluate(() => { const cm = document.querySelector('.CodeMirror').CodeMirror; cm.focus(); cm.setCursor(8, 3); });
  await page.click('[data-cmd=due]'); await page.click('.date-pop >> text=Today'); await page.keyboard.type(' !');
  await until(() => line(8) === `- [ ] buy milk ${CAL} ${dayFrom(0)} !`, 'from Text');
  // In a block of the live view, which stays open
  await page.click('#viewSeg [data-view=live]'); await page.click('#live li >> text=below'); await page.waitForSelector('.live .CodeMirror');
  await page.evaluate(() => { const ed = document.querySelector('.live .CodeMirror').CodeMirror; ed.setCursor(2, 5); });
  await page.click('[data-cmd=due]'); await page.click('.date-pop >> text=Today'); assert.equal(await page.locator('.live .CodeMirror').count(), 1);
  await until(() => line(4) === `  - [ ] below ${CAL} ${dayFrom(0)}`, 'from a live block');
  // Another format: in the note and on the page with all tasks, saved in the account
  await menu(page, 'Appearance'); assert.deepEqual(await page.locator('[data-due-format]').allTextContents(), ['2027-01-31', '31.01.2027', '31.01.27']);
  await page.click('[data-due-format=dots]'); await page.click('#modal [data-cancel]');
  await menu(page, 'Appearance'); assert.equal(await page.textContent('.dz-due-seg .on'), '2027-01-31', 'cancelled'); await page.click('[data-due-format=dots]'); await page.click('#modal [data-save]');
  await until(async () => (await s.get('/api/me', admin.cookie)).body.user.prefs.dueFormat === 'dots', 'saved');
  const dots = n => dayFrom(n).split('-').reverse().join('.');
  await page.click('#btnRead'); await page.click('#preview blockquote .due'); await page.click('.date-pop >> text=Today'); await until(() => line(6) === `> - [ ] quote ${CAL} ${dots(0)}`, 'in the note');
  const other = await open(s, admin.cookie); await other.click('[data-rail=tasks]'); await other.click('#tasksPage .db-task:has-text("below") .due'); await other.click('.date-pop >> text=Tomorrow');
  await until(() => line(4) === `  - [ ] below ${CAL} ${dots(1)}`, 'on the page with all tasks, in another browser');
  await other.waitForSelector('#tasksPage .db-task:has-text("below") .due >> text=Tomorrow');
});

ui('Search: words in any order, all of them are marked', async open => {
  const s = await startServer(), admin = await s.setupAdmin();
  await s.put('/api/file', { path: 'Garden hose.md', content: 'x' }, admin.cookie);
  await s.put('/api/file', { path: 'b.md', content: 'Water for <b> the\n\ntomatoes\n\n#house' }, admin.cookie);
  const page = await open(s, admin.cookie), marks = sel => page.locator(sel + ' mark').allTextContents();
  // Searching right after the start: the hits appear as soon as the list of notes is there
  await page.route(/api\/tree/, async r => { await new Promise(x => setTimeout(x, 1000)); await r.continue(); }); await page.reload();
  await page.keyboard.press('Control+k'); await page.fill('#paletteInput', 'hose garden');
  await page.waitForSelector('.p-item mark');
  assert.deepEqual(await marks('.p-item'), ['Garden', 'hose']);
  await page.reload(); await page.keyboard.press('Control+k'); await page.fill('#paletteInput', '#house');
  await page.waitForSelector('.p-item >> text=b');
  await page.fill('#paletteInput', 'tomatoes water');
  await page.waitForSelector('.p-sub mark');
  assert.deepEqual(await marks('.p-sub'), ['Water', 'tomatoes']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+f'); await page.fill('#panelSearch', 'the < water');
  await page.waitForSelector('.pn-hit mark');
  assert.deepEqual(await marks('.pn-hit'), ['Water', '<', 'the']);
  assert.equal(await page.locator('.pn-hit b').count(), 0);
});

ui('Loading: nothing flashes up before the app has started', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), page = await open(s, admin.cookie);
  await page.waitForSelector('#dashboard h1');
  // The page without app.js is what can be seen until the app has started
  await page.route(/\/app\.js/, r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  const look = async (hash, panel) => {
    await page.evaluate(p => localStorage.setItem('mdn-panel', JSON.stringify(p)), panel); await page.goto(s.url + hash); await page.reload(); await page.waitForSelector('#rail');
    return page.evaluate(() => {
      const shown = e => e.checkVisibility({ visibilityProperty: true });
      return { panels: [...document.querySelectorAll('.pn')].filter(shown).map(e => e.dataset.pn), rest: [...document.querySelectorAll('#editor, .topbar, .toolbar, .statusbar, .pane, .find, .outline, .overlay, #userAvatar')].filter(shown).map(e => e.id || e.className), rail: [...document.querySelectorAll('.rail-btn:is(.on, .here)')].map(e => e.dataset.rail) };
    });
  };
  assert.deepEqual(await look('/#/', 'files'), { panels: ['files'], rest: [], rail: ['home', 'files'] });
  assert.deepEqual(await look('/#/tasks', 'tags'), { panels: ['tags'], rest: [], rail: ['tasks', 'tags'] });
  assert.deepEqual(await look('/#/a.md', null), { panels: [], rest: [], rail: [] });
  assert.match(await page.textContent('#btnVersion'), /^v\d/); assert.ok(await page.isVisible('#btnVersion'));
  assert.deepEqual(await look('/#/a.md', 'unknown'), { panels: ['files'], rest: [], rail: ['files'] });
  await page.setViewportSize({ width: 390, height: 700 }); assert.deepEqual(await look('/#/', 'files'), { panels: [], rest: [], rail: ['home'] });
  // With the app, it goes on from there
  await page.unroute(/\/app\.js/); await page.setViewportSize({ width: 1200, height: 900 }); await page.evaluate(() => localStorage.setItem('mdn-panel', '"tags"')); await page.goto(s.url + '/#/'); await page.reload(); await page.waitForSelector('#dashboard h1');
  assert.ok(await page.isVisible('.pn[data-pn=tags]'));
});

ui('The page itself can not be moved, so the bar at the top is never cut off', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), page = await open(s, admin.cookie);
  await s.put('/api/file', { path: 'long.md', content: '# Long\n\n' + 'Text\n\n'.repeat(200) }, admin.cookie);
  // Tries to move it, like a browser that wants to show something or restores the position after reloading
  const check = async where => assert.deepEqual(await page.evaluate(() => {
    const all = [document.documentElement, document.body];
    for (const e of all) { e.scrollTop = 50; e.scrollLeft = 50; } window.scrollTo(50, 50);
    const r = document.querySelector('#app').getBoundingClientRect();
    return [r.top, r.left, r.height - innerHeight, document.documentElement.scrollHeight - innerHeight];
  }), [0, 0, 0, 0], where);
  for (const size of [{ width: 1200, height: 1000 }, { width: 1200, height: 450 }, { width: 390, height: 700 }]) {
    await page.setViewportSize(size); await page.goto(s.url + '/#/'); await page.reload(); await page.waitForSelector('#dashboard h1'); await check('home ' + size.width);
    await page.goto(s.url + '/#/long.md'); await page.reload(); await page.waitForSelector('#preview h1'); await check('note ' + size.width);
    await page.click('#btnEdit');
    for (const view of ['live', 'edit']) { await page.click(`#viewSeg [data-view=${view}]`); await check(view + ' ' + size.width); }
  }
});

ui('Two notes clicked quickly: the last one is opened', async open => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob');
  for (const n of ['a', 'b']) fs.writeFileSync(path.join(s.notes, n + '.md'), '# Note ' + n);
  const page = await open(s, bob.cookie);
  await page.route(/api\/file\?path=a\.md/, async r => { await new Promise(x => setTimeout(x, 800)); await r.continue(); });
  await page.click('.tree-item[data-path="a.md"]'); await page.click('.tree-item[data-path="b.md"]');
  await page.waitForTimeout(1300);
  assert.equal(await page.textContent('#preview h1'), 'Note b');
});

ui('Server restart: what several people wrote in the meantime is merged', async open => {
  let s = await startServer();
  const admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob'), file = path.join(s.notes, 'a.md'), disk = () => fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, '# A\n\nMiddle\n\nEnd\n');
  const [a, b] = await Promise.all([open(s, admin.cookie), open(s, bob.cookie)]);
  await edit(a, 'a.md'); await edit(b, 'a.md');
  await a.keyboard.press('Control+End'); await b.keyboard.press('Control+Home'); await b.keyboard.press('End');
  // Alice types without a pause, before, during and after the restart
  const typing = a.keyboard.type('written without a pause while the server restarts', { delay: 60 });
  await a.waitForTimeout(500);
  const again = restart(s, 700);
  await b.waitForTimeout(400); await b.keyboard.type(' by Bob');
  s = await again; await typing;
  await until(() => disk() === '# A by Bob\n\nMiddle\n\nEnd\nwritten without a pause while the server restarts', 'both changes saved: ' + JSON.stringify(disk()));
});

ui('Offline changes are not lost when another note is opened', async open => {
  let s = await startServer();
  const bob = await s.addUser(await s.setupAdmin(), 'bob');
  for (const n of ['a', 'b']) fs.writeFileSync(path.join(s.notes, n + '.md'), '# Note ' + n + '\n');
  const page = await open(s, bob.cookie);
  await edit(page, 'a.md');
  await s.stop();
  await page.waitForSelector('#saveDot.error');
  await page.keyboard.press('Control+End'); await page.keyboard.type('WRITTEN OFFLINE');
  s = await startServer({ dir: s.dir, port: s.port, env: { SECRET_KEY: s.key } });
  await page.click('.tree-item[data-path="b.md"]');
  await until(() => fs.readFileSync(path.join(s.notes, 'a.md'), 'utf8') === '# Note a\nWRITTEN OFFLINE', 'saved afterwards');
  await page.waitForFunction(() => document.querySelector('#preview h1')?.textContent === 'Note b');
  assert.equal(fs.readFileSync(path.join(s.notes, 'b.md'), 'utf8'), '# Note b\n');
});

ui('Code blocks: line numbers that are not copied, long lines can be wrapped', async open => {
  const s = await startServer(), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob');
  const code = `/* two\nlines */\n\nconst long = '${'x '.repeat(200)}';\n  last();\n`;
  fs.writeFileSync(path.join(s.notes, 'c.md'), 'Text\n\n```js\n' + code + '```\n\n```\none line\n```\n');
  const page = await open(s, bob.cookie);
  await page.click('.tree-item[data-path="c.md"]');
  const block = view => page.evaluate(v => {
    const c = document.querySelector(v + ' pre code'), sel = getSelection();
    sel.selectAllChildren(c);
    const selected = sel.toString(); sel.removeAllRanges();
    const tops = [...c.querySelectorAll('.cl')].map(l => l.getClientRects()[0].top);
    return { lines: c.querySelectorAll('.cl').length, text: c.textContent, selected, comment: c.querySelectorAll('.hljs-comment').length, sorted: tops.every((t, i) => !i || t > tops[i - 1]),
      scrolls: c.scrollWidth > c.clientWidth, others: document.querySelectorAll(v + ' pre code')[1].querySelectorAll('.cl').length };
  }, view);
  const expected = { lines: 5, text: code, selected: code, comment: 2, sorted: true, others: 1 };
  const same = async (view, scrolls) => { const b = await block(view); assert.deepEqual({ ...b, selected: b.selected.replace(/\n+$/, '') }, { ...expected, selected: code.replace(/\n+$/, ''), scrolls }, view); };
  await page.waitForSelector('#preview .cl'); await same('#preview', true);
  await page.click('#btnEdit'); await page.click('#viewSeg [data-view=live]'); await page.waitForSelector('#live .cl'); await same('#live', true);
  // Switching leaves a paragraph that is being edited open
  await page.click('#live p'); await page.waitForSelector('.lv-block.editing');
  await page.click('#btnCodeWrap');
  assert.equal(await page.locator('.lv-block.editing').count(), 1);
  assert.equal(await page.getAttribute('#btnCodeWrap', 'aria-pressed'), 'true');
  await same('#live', false);
  await page.click('#viewSeg [data-view=edit]'); assert.equal(await page.isVisible('#btnCodeWrap'), false, 'nothing to switch in the text view');
  await page.click('#btnRead'); await page.waitForSelector('#preview .cl'); await same('#preview', false);
  // It is saved in the account, not only in this browser
  await until(async () => (await s.get('/api/me', bob.cookie)).body.user.prefs.codeWrap === true, 'saved');
  const other = await open(s, bob.cookie);
  await other.waitForFunction(() => document.documentElement.dataset.codewrap === 'on');
  // Viewers never see the status bar: they switch in the menu, for their own account
  const vera = await s.addUser(admin, 'vera', 'viewer'), viewer = await open(s, vera.cookie), entry = async text => { await viewer.click('#btnMore'); await viewer.click(`#menu >> text=${text}`); };
  await viewer.click('.tree-item[data-path="c.md"]'); await viewer.waitForSelector('#preview .cl');
  const wraps = on => viewer.waitForFunction(on => { const c = document.querySelector('#preview pre code'); return (c.scrollWidth <= c.clientWidth) === on; }, on);
  await wraps(false); await entry('Wrap long lines'); await wraps(true);
  await until(async () => (await s.get('/api/me', vera.cookie)).body.user.prefs.codeWrap === true, 'saved');
  await viewer.reload(); await viewer.waitForSelector('#preview .cl'); await wraps(true);
  await entry('Don’t wrap long lines'); await wraps(false);
});

ui('Version number in the icon bar, “About MD Notes” with links, can be hidden', async open => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob'), page = await open(s, bob.cookie), { version } = require('../../package.json');
  const shown = async (on, p = page) => p.waitForSelector('#btnVersion', { state: on ? 'visible' : 'hidden' });
  await shown(true);
  assert.equal(await page.textContent('#btnVersion'), 'v' + version);
  await page.click('#btnVersion');
  assert.match(await page.textContent('.ab-head'), new RegExp('Version ' + version.replace(/\./g, '\\.')));
  assert.deepEqual(await page.$$eval('#modalBox a', l => l.map(a => [a.href, a.target])), ['', `/releases/tag/v${version}`].map(x => ['https://github.com/philw95/md-notes' + x, '_blank']));
  await page.keyboard.press('Escape');
  // Hiding: visible right away, “Cancel” takes it back, “Apply” saves it in the account
  for (const [button, on] of [['[data-cancel]', true], ['[data-save]', false]]) {
    await menu(page, 'Appearance');
    await page.click('[data-version="off"]'); await shown(false);
    await page.click('#modalBox ' + button); await shown(on);
  }
  await until(async () => (await s.get('/api/me', bob.cookie)).body.user.prefs.showVersion === false, 'saved');
  // The other switches in this window still do their own job
  await menu(page, 'Appearance');
  await page.click('[data-toc="collapsed"]'); await page.waitForSelector('[data-toc="collapsed"].on');
  await page.click('[data-width-id="voll"]');
  assert.deepEqual(await page.$$eval('#modalBox .dz-toc.locked', l => l.map(x => !!x.querySelector('[data-toc]'))), [true], 'only the table of contents is locked');
  await page.click('#modalBox [data-save]');
  await until(async () => (await s.get('/api/me', bob.cookie)).body.user.prefs.toc === 'collapsed', 'saved');
  const other = await open(s, bob.cookie);
  await other.waitForSelector('#dashboard h1'); await shown(false, other);
  await menu(other, 'About MD Notes');   // still there without the number
  await other.waitForSelector('.ab-head');
});

ui('Passkeys only: set up the first one with the password, then choose the ways to sign in', async open => {
  let s = await startServer();
  const admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob');
  await s.stop();
  s = await startServer({ dir: s.dir, port: s.port, env: { SECRET_KEY: s.key, LOGIN_METHODS: 'passkey' } });
  const page = await open(s);
  await page.waitForSelector('#pkBtn');
  assert.equal(await page.isVisible('#form'), false, 'no password field at first');
  await page.click('#startBtn');
  await page.fill('#username', 'admin'); await page.fill('#password', admin.password); await page.click('#submit');
  await page.click('text=Use a recovery code'); await page.fill('#code', admin.recovery[0]); await page.click('#step2Btn');
  await page.waitForFunction(() => document.querySelector('#title').textContent === 'Set up a passkey');
  assert.equal(await page.locator('#step2Alt button').count(), 0, 'no other way offered');
  await page.click('#step2Btn');
  await page.waitForSelector('#dashboard h1');
  await menu(page, 'My account'); await page.waitForSelector('[data-pk-add]');
  assert.equal(await page.locator('#pCur, [data-pw-set], [data-pw-del], [data-2fa-new]').count(), 0, 'nothing about passwords');
  await page.keyboard.press('Escape');
  await menu(page, 'Sign-in'); await page.waitForSelector('[data-way]');
  assert.equal(await page.locator('[data-way]:not([disabled])').count(), 0, 'locked by the variable');
  // Without the variable: choose it in the app
  await s.stop();
  s = await startServer({ dir: s.dir, port: s.port, env: { SECRET_KEY: s.key } });
  await page.goto(s.url); await page.waitForSelector('#dashboard h1');
  await menu(page, 'Sign-in'); await page.waitForSelector('[data-way]');
  assert.equal(await page.isDisabled('[data-way=passkey]'), true, 'the way you are signed in with stays');
  await page.uncheck('[data-way=password]');
  await page.waitForSelector('#lo-nopw:not([hidden])');
  assert.equal(await page.isVisible('#lo-require2fa'), false, '2FA only matters for passwords');
  await page.click('[data-save]'); await page.click('#dialogOk');
  await until(async () => (await s.get('/auth/config')).body.password === false, 'passwords are turned off');
  assert.equal(s.read('settings.json').loginMethods, 'passkey,sso');
  assert.equal((await s.login('bob', bob.password)).body.step, 'passkey');
  // Sign out and in again with the passkey
  await page.keyboard.press('Escape'); await menu(page, 'Sign out');
  await page.click('#pkBtn'); await page.waitForSelector('#dashboard h1');
});

ui('Settings windows: nothing entered gets lost', async open => {
  const s = await startServer(), idp = await startIdp(), admin = await s.setupAdmin(), page = await open(s, admin.cookie), closed = () => page.waitForSelector('#modal', { state: 'hidden' });
  const me = async () => (await s.get('/api/me', admin.cookie)).body.user, login = async () => (await s.get('/api/settings/login', admin.cookie)).body;
  // “Sign-in”: one button saves the ways and everything else
  await menu(page, 'Sign-in'); await page.uncheck('[data-way=passkey]'); await page.fill('#lo-sessionDays', '9');
  await page.click('[data-save]'); await page.click('#dialogOk'); await closed();
  assert.deepEqual([(await login()).methods, (await login()).values.sessionDays], [['password', 'sso'], 9]);
  // Closing with changes asks first – without changes and with “Cancel” it doesn't
  await menu(page, 'Sign-in'); await page.waitForSelector('#lo-sessionDays'); await page.waitForTimeout(50);
  await page.keyboard.press('Escape'); await closed();
  await menu(page, 'Sign-in'); await page.fill('#lo-sessionDays', '10');
  for (const leave of [() => page.keyboard.press('Escape'), () => page.click('#modalBox [data-close]'), () => page.mouse.click(5, 5)]) {
    await leave(); await page.waitForSelector('#dialog:not([hidden])'); await page.click('#dialogCancel');
    assert.equal(await page.inputValue('#lo-sessionDays'), '10');
  }
  await page.keyboard.press('Escape'); await page.click('#dialogOk'); await closed();
  await menu(page, 'Sign-in'); await page.fill('#lo-sessionDays', '10'); await page.click('.m-foot [data-cancel]'); await closed();
  assert.equal((await login()).values.sessionDays, 9);
  // “My account”: buttons that open another window save first
  await menu(page, 'My account'); await page.fill('#pName', 'Anna'); await page.uncheck('#pPrivWarn');
  await page.click('[data-2fa-codes]'); await page.click('#dialogCancel');
  assert.equal(await page.inputValue('#pName'), 'Anna');
  await page.click('[data-2fa-codes]'); await page.click('#dialogOk'); await page.waitForSelector('#idCode');
  assert.deepEqual([(await me()).name, (await me()).prefs.privateWarn], ['Anna', false]);
  await page.keyboard.press('Escape'); await closed();
  // SSO: saving is enough, the only switch is in “Sign-in”
  await menu(page, 'Sign-in'); await page.click('[data-tosso]'); await page.waitForSelector('#so-issuer');
  await page.fill('#so-issuer', idp.url); await page.fill('#so-clientId', idp.clientId); await page.fill('#so-secret', idp.secret);
  await page.click('[data-save]'); await closed();
  assert.ok((await s.sso()).cookie);
  await menu(page, 'SSO'); await page.click('[data-tologin]'); await page.waitForSelector('[data-way=sso]');
  await page.uncheck('[data-way=sso]'); await page.click('[data-save]'); await page.click('#dialogOk'); await closed();
  assert.equal((await s.sso()).cookie, undefined);
  await menu(page, 'SSO'); await page.waitForSelector('text=Allow it under “Sign-in”');
});

ui('Appearance: also contains the wrapping of code blocks, Cancel takes everything back', async open => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob'), page = await open(s, bob.cookie), root = k => page.evaluate(k => document.documentElement.dataset[k], k);
  await menu(page, 'Appearance');
  await page.click('[data-wrap=on]'); await page.click('.dz-card[data-id=nord]');
  assert.deepEqual([await root('codewrap'), await root('design')], ['on', 'nord']);
  await page.click('.m-foot [data-cancel]');
  assert.deepEqual([await root('codewrap'), await root('design')], ['off', 'standard']);
  await menu(page, 'Appearance'); await page.click('[data-wrap=on]'); await page.click('.m-foot [data-save]');
  await until(async () => (await s.get('/api/me', bob.cookie)).body.user.prefs.codeWrap === true, 'saved');
});

ui('One-time link: create a user without a password, the person gets the account via SSO', async open => {
  const [s, idp] = await Promise.all([startServer(), startIdp()]), admin = await s.setupAdmin();
  const sso = more => s.put('/api/settings/oidc', { issuer: idp.url, clientId: idp.clientId, clientSecret: idp.secret, name: 'Company', ...more }, admin.cookie);
  await sso();
  const page = await open(s, admin.cookie);
  await menu(page, 'Users');
  await page.click('[data-add]');
  await page.fill('#uUser', 'bob'); await page.fill('#uName', 'Bob');
  await page.click('[data-save]');
  const url = await page.inputValue('#ulUrl');
  await page.click('[data-ok]');
  await page.waitForSelector('.u-badges >> text=Link pending');

  const other = await open(s);
  await sso({ autoRedirect: true });   // skips the login page, but not with a link
  await other.goto(url);
  await other.waitForSelector('text=Link your account');
  assert.match(await other.textContent('#sub'), /“bob”/);
  await other.click('#ssoBtn');
  await other.waitForSelector('#dashboard h1');
  assert.equal(await other.evaluate(async () => (await (await fetch('/api/me')).json()).user.username), 'bob');

  await other.goto(url);   // used up: says so and shows the normal page
  await other.waitForSelector('#err >> text=no longer valid');
  await other.waitForSelector('#form:not([hidden])');
});
