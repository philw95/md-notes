// Versioning with Git and its settings
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { startServer, tempDir, sleep, until } = require('./helpers');

const git = (dir, ...args) => execFileSync('git', ['-c', 'safe.directory=*', '-c', 'init.defaultBranch=main', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const start = env => startServer({ env: { GIT: '', ...env } });
const settings = (s, admin, body) => s.put('/api/settings/git', body, admin.cookie);
const write = (s, user, p, content) => s.put('/api/file', { path: p, content, force: true }, user.cookie);
const commit = (s, user) => s.post('/api/git/commit', {}, user.cookie);

test('Versions carry the real author, private names never appear in the message', async () => {
  const s = await start(), bob = await s.addUser(await s.setupAdmin(), 'bob');
  await write(s, bob, 'open.md', 'x'); await commit(s, bob);
  assert.equal(git(s.notes, 'log', '-1', '--format=%an'), 'bob');
  await write(s, bob, `.private/${bob.id}/diary.md`, 'x'); await commit(s, bob);
  assert.ok(!git(s.notes, 'log', '--format=%B').includes('diary'));
});

test('The welcome note gets a version of its own', async () => {
  const s = await start(), admin = await s.setupAdmin();
  await write(s, admin, 'one.md', 'x'); await commit(s, admin);
  // On a slow computer, the server has already saved .gitignore on its own, one second after the start
  assert.match(git(s.notes, 'log', '--format=%an: %s'), /^admin: Automatic: one\nMD Notes: Automatic: (\.gitignore, Welcome|Welcome(\nMD Notes: Automatic: \.gitignore)?)$/);
});

test('Excluding private notes – the latest state no longer ends up in the history', async () => {
  const s = await start(), admin = await s.setupAdmin(), own = `.private/${(await s.get('/api/me', admin.cookie)).body.user.id}/p.md`;
  await write(s, admin, own, 'FIRST'); await commit(s, admin);
  await write(s, admin, own, 'SECOND');
  assert.equal((await settings(s, admin, { private: false })).body.privateVersioned, false);
  await commit(s, admin);
  assert.equal(git(s.notes, 'ls-files', '.private'), '');
  assert.equal(git(s.notes, 'log', '--all', '-S', 'SECOND', '--oneline'), '');
  assert.equal(fs.readFileSync(path.join(s.notes, own), 'utf8'), 'SECOND', 'the file itself stays');
});

test('Including private notes again – also with the former German line in .gitignore', async () => {
  const s = await start(), admin = await s.setupAdmin(), file = path.join(s.notes, '.gitignore');
  await settings(s, admin, { private: false });
  assert.match(fs.readFileSync(file, 'utf8'), /# added by MD Notes: do not version private notes\n\.private\/\n/);
  fs.writeFileSync(file, '.trash/\n# von MD Notes: private Notizen nicht versionieren\n.private/\n');
  assert.equal((await settings(s, admin, { private: true })).body.privateVersioned, true);
  assert.equal(fs.readFileSync(file, 'utf8'), '.trash/\n');
});

test('Push: only after turning it on, credentials stay secret', async () => {
  const s = await start(), admin = await s.setupAdmin(), remote = tempDir(), files = () => git(remote, 'ls-tree', '-r', '--name-only', 'main');
  git(remote, 'init', '-q', '--bare');
  await write(s, admin, 'one.md', 'x'); await commit(s, admin);
  git(s.notes, 'branch', '-M', 'main'); git(s.notes, 'remote', 'add', 'origin', remote); git(s.notes, 'push', '-q', '-u', 'origin', 'main');
  await write(s, admin, 'two.md', 'x'); await commit(s, admin); await sleep(300);
  assert.ok(!files().includes('two.md'));
  await settings(s, admin, { push: true });
  await until(() => files().includes('two.md'), 'push');
  git(s.notes, 'remote', 'set-url', 'origin', 'http://user:secret-token@127.0.0.1:9/x.git');
  await write(s, admin, 'three.md', 'x'); await commit(s, admin);
  const view = await until(async () => { const v = (await s.get('/api/settings/git', admin.cookie)).body; return v.pushError && v; }, 'error message');
  assert.ok(!JSON.stringify(view).includes('secret-token') && !s.log().includes('secret-token'));
});

test('Turning it off saves open changes, single variables lock single values', async () => {
  const s = await start({ GIT_PUSH: 'false' }), admin = await s.setupAdmin();
  assert.equal((await settings(s, admin, { push: true })).status, 409);
  assert.equal((await settings(s, admin, { delay: 2 })).status, 400);
  await write(s, admin, 'open.md', 'x');
  assert.equal((await settings(s, admin, { mode: 'off' })).body.enabled, false);
  assert.match(git(s.notes, 'log', '-1', '--format=%s'), /open/);
  assert.equal((await commit(s, admin)).status, 400);
});

test('Git can not save versions: visible in the settings, old lock files are removed', async () => {
  const s = await start(), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob'), lock = path.join(s.notes, '.git', 'index.lock');
  const error = async () => (await s.get('/api/settings/git', admin.cookie)).body.commitError;
  await write(s, bob, 'one.md', 'x');
  fs.writeFileSync(lock, '');   // someone else is using Git right now
  const r = await commit(s, admin);
  assert.equal(r.status, 503);
  assert.ok(!r.body.error.includes(s.notes), 'no server paths');
  assert.match(await error(), /index\.lock/);
  assert.ok(fs.existsSync(lock));
  const old = Date.now() / 1000 - 3600;
  fs.utimesSync(lock, old, old);   // left over from an interrupted process
  assert.equal((await commit(s, admin)).body.committed, true);
  assert.equal(await error(), '');
  assert.match(git(s.notes, 'ls-files'), /one\.md/);
});
