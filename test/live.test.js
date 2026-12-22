// Editing together live: permissions, saving, files from elsewhere
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, connect, sleep, until } = require('./helpers');

const enc = encodeURIComponent;
const write = (s, user, path, content) => s.put('/api/file', { path, content, force: true }, user.cookie);
const read = async (s, user, path) => (await s.get('/api/file?path=' + enc(path), user.cookie)).body.content;

test('Editing together: everyone sees everything, viewers do not write', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), bob = await s.addUser(admin, 'bob'), vera = await s.addUser(admin, 'vera', 'viewer');
  await write(s, alice, 'team.md', 'TEXT');
  const [a, b, v] = await Promise.all([connect(s, alice, 'team.md'), connect(s, bob, 'team.md'), connect(s, vera, 'team.md')]);
  a.insert('A '); await until(() => b.text().includes('A '), 'change arrives');
  b.insert('B '); await until(() => a.text() === 'B A TEXT' && v.text() === 'B A TEXT', 'change arrives');
  v.insert('VERA ');
  await sleep(1200);
  assert.equal(await read(s, alice, 'team.md'), 'B A TEXT');
  for (const c of [a, b, v]) c.close();
});

test('Moved to “Private”: old connections can no longer write to it', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), bob = await s.addUser(admin, 'bob');
  await write(s, alice, 'team.md', 'TEXT');
  const b = await connect(s, bob, 'team.md');
  b.ignoreClose();
  assert.equal((await s.post('/api/rename', { from: 'team.md', to: `.private/${alice.id}/team.md` }, alice.cookie)).status, 200);
  await sleep(150);
  b.insert('BOB ', true);
  await sleep(1200);
  assert.equal(await read(s, alice, `.private/${alice.id}/team.md`), 'TEXT');
  b.close();
});

test('Files from Windows: line endings are kept, nothing ends up in the wrong place', async () => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob'), file = path.join(s.notes, 'win.md'), disk = () => fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, '\uFEFF# Title\r\n\r\n- [ ] one\r\n- [ ] two\r\n');
  assert.equal(await read(s, bob, 'win.md'), '# Title\n\n- [ ] one\n- [ ] two\n');
  const tasks = (await s.get('/api/dashboard', bob.cookie)).body.tasks.filter(t => t.path === 'win.md');
  assert.deepEqual(tasks.map(t => t.text), ['one', 'two']);
  assert.equal((await s.post('/api/task', { ...tasks[1], done: true }, bob.cookie)).status, 200);
  assert.equal(disk(), '# Title\r\n\r\n- [ ] one\r\n- [x] two\r\n');
  await write(s, bob, 'win.md', 'a\nb\n');
  assert.equal(disk(), 'a\r\nb\r\n');
  const live = await connect(s, bob, 'win.md');
  assert.equal(live.text(), 'a\nb\n');
  live.insert('new\n');
  await until(() => disk() === 'new\r\na\r\nb\r\n', 'live change saved');
  live.close();
  // Old encoding (Windows-1252): umlauts survive
  fs.writeFileSync(path.join(s.notes, 'old.md'), Buffer.from('Gr\xfc\xdfe', 'latin1'));
  assert.equal(await read(s, bob, 'old.md'), 'Grüße');
});

test('Deleted and restored: everyone keeps working on the same note', async () => {
  const s = await startServer({ env: { NODE_OPTIONS: '--require ' + JSON.stringify(path.join(__dirname, 'short-wait.js')) } });
  const admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), bob = await s.addUser(admin, 'bob');
  await write(s, alice, 'n.md', 'START');
  await connect(s, alice, 'n.md');
  const { id } = (await s.request('DELETE', '/api/file?path=n.md', { cookie: alice.cookie })).body;
  await s.post('/api/trash/restore', { id }, alice.cookie);
  const a = await connect(s, alice, 'n.md');
  await sleep(700);   // by now, the deleted note has been removed from memory
  const b = await connect(s, bob, 'n.md');
  a.insert('A '); await until(() => b.text() === 'A START', 'change arrives');
  b.insert('B '); await until(() => a.text() === 'B A START', 'change arrives');
  await until(async () => fs.readFileSync(path.join(s.notes, 'n.md'), 'utf8') === 'B A START', 'saved');
  a.close(); b.close();
});

test('Live editing: if saving fails, it is tried again until it works', async () => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob'), at = p => path.join(s.notes, p);
  await write(s, bob, 'dir/n.md', 'START');
  const live = await connect(s, bob, 'dir/n.md');
  fs.renameSync(at('dir'), at('away')); fs.writeFileSync(at('dir'), 'in the way');
  live.insert('IMPORTANT ');
  await until(() => /Live saving failed/.test(s.log()), 'error in the log');
  fs.unlinkSync(at('dir')); fs.renameSync(at('away'), at('dir'));
  await until(() => fs.readFileSync(at('dir/n.md'), 'utf8') === 'IMPORTANT START', 'saved after all');
  live.close();
});
