// Versionierung mit Git und ihre Einstellungen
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

test('Versionen tragen den echten Autor, private Namen stehen nie in der Nachricht', async () => {
  const s = await start(), bob = await s.addUser(await s.setupAdmin(), 'bob');
  await write(s, bob, 'offen.md', 'x'); await commit(s, bob);
  assert.equal(git(s.notes, 'log', '-1', '--format=%an'), 'bob');
  await write(s, bob, `.private/${bob.id}/tagebuch.md`, 'x'); await commit(s, bob);
  assert.ok(!git(s.notes, 'log', '--format=%B').includes('tagebuch'));
});

test('Private Notizen ausschließen – der letzte Stand landet nicht mehr im Verlauf', async () => {
  const s = await start(), admin = await s.setupAdmin(), own = `.private/${(await s.get('/api/me', admin.cookie)).body.user.id}/p.md`;
  await write(s, admin, own, 'ERSTER'); await commit(s, admin);
  await write(s, admin, own, 'ZWEITER');
  assert.equal((await settings(s, admin, { private: false })).body.privateVersioned, false);
  await commit(s, admin);
  assert.equal(git(s.notes, 'ls-files', '.private'), '');
  assert.equal(git(s.notes, 'log', '--all', '-S', 'ZWEITER', '--oneline'), '');
  assert.equal(fs.readFileSync(path.join(s.notes, own), 'utf8'), 'ZWEITER', 'die Datei selbst bleibt');
});

test('Private Notizen wieder einschließen – auch mit der früheren deutschen Zeile in der .gitignore', async () => {
  const s = await start(), admin = await s.setupAdmin(), file = path.join(s.notes, '.gitignore');
  await settings(s, admin, { private: false });
  assert.match(fs.readFileSync(file, 'utf8'), /# added by MD Notes: do not version private notes\n\.private\/\n/);
  fs.writeFileSync(file, '.trash/\n# von MD Notes: private Notizen nicht versionieren\n.private/\n');
  assert.equal((await settings(s, admin, { private: true })).body.privateVersioned, true);
  assert.equal(fs.readFileSync(file, 'utf8'), '.trash/\n');
});

test('Übertragung: erst nach dem Einschalten, Zugangsdaten bleiben geheim', async () => {
  const s = await start(), admin = await s.setupAdmin(), remote = tempDir(), files = () => git(remote, 'ls-tree', '-r', '--name-only', 'main');
  git(remote, 'init', '-q', '--bare');
  await write(s, admin, 'eins.md', 'x'); await commit(s, admin);
  git(s.notes, 'branch', '-M', 'main'); git(s.notes, 'remote', 'add', 'origin', remote); git(s.notes, 'push', '-q', '-u', 'origin', 'main');
  await write(s, admin, 'zwei.md', 'x'); await commit(s, admin); await sleep(300);
  assert.ok(!files().includes('zwei.md'));
  await settings(s, admin, { push: true });
  await until(() => files().includes('zwei.md'), 'Übertragung');
  git(s.notes, 'remote', 'set-url', 'origin', 'http://nutzer:geheimes-token@127.0.0.1:9/x.git');
  await write(s, admin, 'drei.md', 'x'); await commit(s, admin);
  const view = await until(async () => { const v = (await s.get('/api/settings/git', admin.cookie)).body; return v.pushError && v; }, 'Fehlermeldung');
  assert.ok(!JSON.stringify(view).includes('geheimes-token') && !s.log().includes('geheimes-token'));
});

test('Ausschalten sichert Offenes, einzelne Variablen sperren einzelne Werte', async () => {
  const s = await start({ GIT_PUSH: 'false' }), admin = await s.setupAdmin();
  assert.equal((await settings(s, admin, { push: true })).status, 409);
  assert.equal((await settings(s, admin, { delay: 2 })).status, 400);
  await write(s, admin, 'offen.md', 'x');
  assert.equal((await settings(s, admin, { mode: 'off' })).body.enabled, false);
  assert.match(git(s.notes, 'log', '-1', '--format=%s'), /offen/);
  assert.equal((await commit(s, admin)).status, 400);
});
