// Notes: private areas, permissions, paths, uploads and simultaneous requests
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { startServer } = require('./helpers');

const enc = encodeURIComponent;
const write = (s, user, path, content) => s.put('/api/file', { path, content, force: true }, user.cookie);
const read = async (s, user, path) => (await s.get('/api/file?path=' + enc(path), user.cookie)).body.content;

test('Only the owner sees private notes – not even an administrator does', async () => {
  const s = await startServer({ env: { GIT: 'auto' } }), admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), bob = await s.addUser(admin, 'bob');
  const own = `.private/${alice.id}/secret.md`;
  await write(s, alice, own, 'TOP SECRET #secrettag');
  await s.post('/api/git/commit', {}, alice.cookie);
  assert.equal(await read(s, alice, own), 'TOP SECRET #secrettag');
  for (const who of [bob, admin]) {
    for (const p of [own, './' + own, 'x/../' + own, own.replace(/\//g, '\\'), own.toUpperCase(), '.private//' + alice.id + '/secret.md'])
      for (const target of ['/api/file?path=' + enc(p), '/api/history?path=' + enc(p), '/api/version?rev=HEAD&path=' + enc(p), '/api/zip?path=' + enc(p), '/files/' + p.split('/').map(enc).join('/')])
        assert.ok(!JSON.stringify((await s.get(target, who.cookie)).body).includes('SECRET #'), target);
    for (const target of ['/api/tree', '/api/search?q=SECRET', '/api/dashboard', '/api/tags', '/api/trash', '/api/backlinks?path=secret'])
      assert.ok(!JSON.stringify((await s.get(target, who.cookie)).body).toLowerCase().includes('secret'), target);
  }
});

test('Viewers can not change anything, paths stay inside the notes folder', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), vera = await s.addUser(admin, 'vera', 'viewer'), bob = await s.addUser(admin, 'bob');
  await write(s, bob, 'a.md', 'Text');
  assert.equal((await write(s, vera, 'a.md', 'x')).status, 403);
  assert.equal((await s.request('DELETE', '/api/file?path=a.md', { cookie: vera.cookie })).status, 403);
  for (const p of ['../a.md', 'x/../../a.md', '.git/config.md', '/etc/../../a.md', '.trash/a.md']) assert.ok((await write(s, bob, p, 'x')).status >= 400, p);
  for (const p of ['%2e%2e/data/users.json', '..%2fdata%2fusers.json', '.git/config']) assert.ok((await s.get('/files/' + p, bob.cookie)).status >= 400, p);
});

test('Uploads: only text and images, scripts in SVG never run', async () => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob');
  const upload = (name, raw) => s.request('POST', '/api/upload?dir=&name=' + enc(name), { cookie: bob.cookie, raw });
  for (const name of ['a.html', 'a.js', 'a.exe']) assert.equal((await upload(name, 'x')).status, 415, name);
  assert.equal((await upload('wrong.png', 'not an image')).status, 415);
  assert.equal((await upload('image.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')).status, 201);
  assert.match((await s.get('/files/image.svg', bob.cookie)).headers.get('content-security-policy'), /default-src 'none'.*sandbox/);
});

test('Shared note: others do not see the private history', async () => {
  const s = await startServer({ env: { GIT: 'auto' } }), admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), bob = await s.addUser(admin, 'bob');
  const own = `.private/${alice.id}/plan.md`, commit = () => s.post('/api/git/commit', {}, alice.cookie);
  await write(s, alice, own, 'OLD CONFIDENTIAL STATE'); await commit();
  await write(s, alice, own, 'finished'); await commit();
  await s.post('/api/rename', { from: own, to: 'plan.md' }, alice.cookie); await commit();
  const versions = async u => (await s.get('/api/history?path=plan.md', u.cookie)).body.versions;
  const all = await versions(alice);
  assert.equal(all.length, 3);
  assert.equal((await versions(bob)).length, 1);
  for (const v of all) assert.ok(!JSON.stringify((await s.get(`/api/version?rev=${v.hash}&path=plan.md`, bob.cookie)).body).includes('CONFIDENTIAL'));
});

test('Versions: the hash of a private folder does not lead to the notes in it', async () => {
  const s = await startServer({ env: { GIT: 'auto' } }), admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), bob = await s.addUser(admin, 'bob');
  await write(s, alice, `.private/${alice.id}/plan.md`, 'CONFIDENTIAL'); await write(s, alice, 'open.md', 'for everyone');
  await s.post('/api/git/commit', {}, alice.cookie);
  const hash = what => execFileSync('git', ['-c', 'safe.directory=*', 'rev-parse', what], { cwd: s.notes, encoding: 'utf8' }).trim();
  const version = (rev, p) => s.get(`/api/version?rev=${rev}&path=${enc(p)}`, bob.cookie);
  const folder = hash(`HEAD:.private/${alice.id}`), all = hash('HEAD:.private'), commit = hash('HEAD');
  for (const [rev, p] of [[folder, 'plan.md'], [folder, ''], [all, `${alice.id}/plan.md`], [all, '']])
    for (const [r, status] of [[rev, 404], [rev.slice(0, 7), 400]]) assert.equal((await version(r, p)).status, status, `${r}:${p}`);
  assert.equal((await version(commit, 'open.md')).body.content, 'for everyone');
  assert.equal((await version(commit.slice(0, 7), 'open.md')).status, 400, 'only complete hashes');
});

test('Search: all words have to be in the note, no matter where', async () => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob');
  await write(s, bob, 'a/Garden.md', '# Garden\n\nThe tomatoes need water.\n\nBuy a new hose.\n\nTomatoes again.');
  await write(s, bob, 'b.md', 'new\nhose'); await write(s, bob, 'c.md', 'only tomatoes'); await write(s, bob, 'z.md', 'x\na New Hose (50 %)\nnew'); await write(s, bob, 'Hose new.md', 'nothing');
  const search = async q => (await s.get('/api/search?q=' + enc(q), bob.cookie)).body.results, names = async q => (await search(q)).map(r => r.path);
  assert.deepEqual(await names('WATER tomatoes'), ['a/Garden.md']);
  assert.deepEqual((await search('hose water'))[0].hits, [{ line: 3, text: 'The tomatoes need water.' }, { line: 5, text: 'Buy a new hose.' }]);
  assert.deepEqual((await search('tomatoes'))[0].hits.map(h => h.line), [3, 7]);
  assert.deepEqual(await names('garden hose'), ['a/Garden.md'], 'one word in the name, one in the text');
  // In the name first, then the words next to each other, then anywhere
  assert.deepEqual(await names('new hose'), ['Hose new.md', 'a/Garden.md', 'z.md', 'b.md']);
  assert.deepEqual((await search('new hose')).find(r => r.path === 'z.md').hits.map(h => h.line), [2], 'single words are not shown if the whole text is there');
  for (const q of ['"new hose"', '\u201enew hose\u201c']) assert.deepEqual(await names(q), ['a/Garden.md', 'z.md'], q);
  assert.deepEqual(await names('(50 %)'), ['z.md'], 'special characters');
  for (const q of ['tomatoes missing', '" "', ' ']) assert.deepEqual(await names(q), [], q);
});

const CAL = '\u{1F4C5}';
test('Due dates: found, set, changed and removed in the same way everywhere', () => {
  const { dueOf, withDue, isDay } = require('../public/tasks');
  for (const [text, due] of [[`a ${CAL} 2027-01-10`, '2027-01-10'], [`${CAL}\uFE0F2027-01-10 a`, '2027-01-10'], ['a \u{1F5D3} 2027-01-10 b', '2027-01-10'], [`a ${CAL} 2027-02-30`, ''], [`a ${CAL} 2027-01-100`, ''], ['a 2027-01-10', '']]) assert.equal(dueOf(text), due, text);
  // Other ways to write it. 1/2/2027 is not clear, and a time or an amount is no year
  for (const [date, due] of [['27.01.2027', '2027-01-27'], ['5.1.2027', '2027-01-05'], ['5. 1. 2027', '2027-01-05'], ['27.01.27', '2027-01-27'], ['2027/1/5', '2027-01-05'], ['2027.01.05', '2027-01-05'], ['2027-1-5', '2027-01-05'], ['27.01.2027.', '2027-01-27'],
    ['30.02.2027', ''], ['27.13.2027', ''], ['1/2/2027', ''], ['27.01.', ''], ['27.01. 12 Uhr', ''], ['27.01. 1200 Euro', ''], ['27.01.20271', '']]) assert.equal(dueOf(`a ${CAL} ${date} b`), due, date);
  // How a new date is written does not depend on the old one, and every way is understood again
  for (const [format, date] of [[undefined, '2027-02-01'], ['iso', '2027-02-01'], ['dots', '01.02.2027'], ['short', '01.02.27'], ['x', '2027-02-01']]) {
    for (const old of ['a b', `a ${CAL} 5.1.2027`, `a ${CAL} 2027-01-05`]) assert.match(withDue(old, '2027-02-01', format), new RegExp(` ${CAL} ${date}$`, 'u'), format);
    assert.equal(dueOf(withDue('a', '2027-02-01', format)), '2027-02-01');
  }
  assert.equal(dueOf(withDue('a', '2127-02-01', 'short')), '2127-02-01', 'two digits are only enough for this century');
  assert.equal(withDue(`a ${CAL} 2027/1/5`, '2027-02-01'), `a ${CAL} 2027-02-01`);
  assert.equal(withDue(`a ${CAL} 27.01.2027 #tag`, ''), 'a #tag');
  assert.equal(withDue(`a ${CAL} 27.1.27`, '2027-01-27'), `a ${CAL} 27.1.27`, 'the same day stays as it was written');
  assert.equal(withDue('a  ', '2027-01-10'), `a ${CAL} 2027-01-10  `, 'two spaces at the end are a line break');
  assert.equal(withDue(`a ${CAL} 2027-01-10 #tag`, '2027-02-01'), `a ${CAL} 2027-02-01 #tag`);
  assert.equal(withDue(`a ${CAL} 2027-01-10 #tag`, ''), 'a #tag');
  assert.equal(withDue('a', ''), 'a');
  assert.equal(withDue('a \u{1F5D3}2027-01-10', '2027-01-10'), 'a \u{1F5D3}2027-01-10', 'nothing to change');
  assert.equal(withDue(`a ${CAL} 2027-02-30`, '2027-02-28'), `a ${CAL} 2027-02-28`, 'a day that does not exist is replaced');
  for (const x of ['2027-1-1', '2027-13-01', '', null, '2027-01-01T00:00']) assert.equal(isDay(x), false, String(x));
  const start = Date.now();
  withDue(' '.repeat(300000) + `x ${CAL} 2027-01-10`, ''); dueOf(`${CAL} `.repeat(100000));
  assert.ok(Date.now() - start < 1000);
});

test('Tasks: all open and done ones with date and tags, without templates and other people’s private notes', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), bob = await s.addUser(admin, 'bob'), vera = await s.addUser(admin, 'vera', 'viewer');
  fs.rmSync(path.join(s.notes, 'Welcome.md'));   // has tasks as well
  await write(s, alice, `.private/${alice.id}/p.md`, '- [ ] secret');
  await write(s, alice, 'Templates/t.md', '- [ ] template');
  await write(s, alice, 'dir/a.md', ['---', 'tags: [home]', '---', `- [ ] late ${CAL} 2027-01-01 #garden/beds`, '- [x] finished', '```', '- [ ] code', '```', '<!-- @x', '- [ ] comment', '-->', '1. [ ] number', `> - [ ] quote`].join('\n'));
  await write(s, alice, 'b.md', `- [ ] soon ${CAL} 2027-01-05\n- [ ] now ${CAL} 2027-01-03\n` + Array.from({ length: 120 }, (_, i) => `- [ ] task ${i}`).join('\n'));
  const list = async (u, done) => (await s.get('/api/tasks?done=' + done, u.cookie)).body.tasks;
  const open = await list(bob, 0);
  assert.equal(open.length, 124);
  await write(s, bob, 'dots.md', `- [ ] dots ${CAL} 2.1.2027`);
  assert.equal((await list(bob, 0)).find(t => t.text.startsWith('dots')).due, '2027-01-02');
  fs.rmSync(path.join(s.notes, 'dots.md'));
  assert.deepEqual(open.filter(t => t.path === 'dir/a.md').map(t => [t.line, t.due, t.tags]), [[3, '2027-01-01', ['home', 'garden/beds']], [11, '', ['home']]]);
  assert.deepEqual((await list(bob, 1)).map(t => t.text), ['finished']);
  assert.ok((await list(alice, 0)).some(t => t.text === 'secret'));
  // Home page: everything is counted, what is due comes first
  const home = async day => (await s.get('/api/dashboard?today=' + day, bob.cookie)).body;
  const o = await home('2027-01-03');
  assert.deepEqual([o.taskCount, o.dueCount, o.tasks.length], [124, 2, 8]);
  assert.deepEqual(o.tasks.slice(0, 3).map(t => t.text.split(' ')[0]), ['late', 'now', 'soon']);
  assert.equal((await home('2026-12-31')).dueCount, 0);
  // Changing the date
  const change = (u, body) => s.post('/api/task', { path: 'dir/a.md', line: 11, text: 'number', ...body }, u.cookie);
  assert.equal((await change(vera, { due: '2027-03-01' })).status, 403);
  for (const due of ['2027-02-30', 'x', null, 5]) assert.equal((await change(bob, { due })).status, 400, String(due));
  assert.equal((await change(bob, { due: '2027-03-01' })).status, 200);
  assert.equal((await read(s, bob, 'dir/a.md')).split('\n')[11], `1. [ ] number ${CAL} 2027-03-01`);
  assert.equal((await change(bob, { due: '' })).status, 409, 'the text is a different one now');
  for (const [format, date] of [['dots', '02.03.2027'], ['short', '03.03.27'], ['<x>', '2027-03-01']]) {
    const text = (await read(s, bob, 'dir/a.md')).split('\n')[11].slice('1. [ ] '.length), due = date.includes('-') ? date : '2027-03-0' + date[1];
    assert.equal((await change(bob, { text, due, format })).status, 200); assert.equal((await read(s, bob, 'dir/a.md')).split('\n')[11], `1. [ ] number ${CAL} ${date}`);
  }
  // Both at once: a tick is not lost if the date is sent along
  assert.equal((await change(bob, { text: `number ${CAL} 2027-03-01`, due: '2027-03-01', done: true })).status, 200);
  assert.equal((await read(s, bob, 'dir/a.md')).split('\n')[11], `1. [x] number ${CAL} 2027-03-01`);
  assert.equal((await change(bob, { text: `number ${CAL} 2027-03-01`, done: false })).status, 200);
  assert.equal((await change(bob, { text: `number ${CAL} 2027-03-01`, due: '' })).status, 200);
  assert.equal((await read(s, bob, 'dir/a.md')).split('\n')[11], '1. [ ] number');
});

test('Simultaneous requests do not overwrite each other', async () => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob'), all = fn => Promise.all(Array.from({ length: 12 }, (_, i) => fn(i)));
  // The file tree stays complete while notes are being saved
  await write(s, bob, 'x/a.md', '1');
  let busy = true;
  const saving = (async () => { while (busy) await write(s, bob, 'x/a.md', 'text'); })();
  for (let i = 0; i < 100; i++) {
    const r = await s.get('/api/tree', bob.cookie);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.tree.find(n => n.name === 'x').children.map(n => n.name), ['a.md']);
  }
  busy = false; await saving;
  // Trash: every entry keeps its origin
  await all(i => write(s, bob, `del/n__${i}.md`, 'x'));
  await all(i => s.request('DELETE', '/api/file?path=' + enc(`del/n__${i}.md`), { cookie: bob.cookie }));
  const items = (await s.get('/api/trash', bob.cookie)).body.items;
  assert.equal(items.filter(i => /^del\/n__\d+\.md$/.test(i.path) && i.by === 'bob').length, 12);
  assert.ok((await all(i => s.post('/api/trash/restore', { id: items[i].id }, bob.cookie))).every(r => r.status === 200));
  assert.equal(fs.readdirSync(path.join(s.notes, 'del')).length, 12);
  // Create and upload: nothing is lost if the name is the same
  assert.equal((await all(i => s.post('/api/file', { path: 'new.md', content: 'x' + i }, bob.cookie))).filter(r => r.status === 201).length, 1);
  await all(i => s.request('POST', '/api/upload?dir=up&name=a.md', { cookie: bob.cookie, raw: 'text ' + i }));
  assert.equal(new Set(fs.readdirSync(path.join(s.notes, 'up')).map(f => fs.readFileSync(path.join(s.notes, 'up', f), 'utf8'))).size, 12);
  // Tasks: every tick counts
  await write(s, bob, 'todo.md', Array.from({ length: 12 }, (_, i) => `- [ ] task ${i}`).join('\n'));
  await all(i => s.post('/api/task', { path: 'todo.md', line: i, text: `task ${i}`, done: true }, bob.cookie));
  assert.equal((await read(s, bob, 'todo.md')).match(/\[x\]/g).length, 12);
});

test('Monitoring tools may use HEAD', async () => {
  const s = await startServer();
  for (const p of ['/login', '/app.css', '/lang.js']) assert.equal((await fetch(s.url + p, { method: 'HEAD' })).status, 200, p);
});
