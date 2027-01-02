// Settings: environment variable → settings.json → default
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, newKey, tempDir, sleep } = require('./helpers');

const general = (s, admin) => s.get('/api/settings/general', admin.cookie).then(r => r.body);
const save = (s, admin, body, headers) => s.put('/api/settings/general', body, admin.cookie, headers);

test('Credentials and keys do not appear anywhere', async () => {
  const key = newKey(), old = newKey(), file = path.join(tempDir(), 'keyfile');
  fs.writeFileSync(file, key);
  const s = await startServer({ env: { SECRET_KEY: '', SECRET_KEY_FILE: file, SECRET_KEY_OLD: old, ADMIN_USER: 'first-boss', ADMIN_PASS: 'Boss-Password-99', REQUIRE_2FA: 'false' } });
  const { cookie } = await s.login('first-boss', 'Boss-Password-99');
  const everything = JSON.stringify(await Promise.all(['/api/settings/general', '/api/settings/oidc', '/api/settings/git', '/auth/config'].map(t => s.get(t, cookie).then(r => r.body))));
  for (const x of ['SECRET_KEY', 'ADMIN_USER', 'ADMIN_PASS', key, old, file, 'first-boss', 'Boss-Password-99']) assert.ok(!everything.includes(x), x);
  assert.ok(!s.log().includes('Boss-Password-99') && !s.log().includes(key));
});

test('A variable always wins, the value from the app is kept', async () => {
  const s = await startServer(), admin = await s.setupAdmin();
  assert.equal((await save(s, admin, { sessionDays: 7 })).body.values.sessionDays, 7);
  await s.stop();
  const later = await startServer({ dir: s.dir, env: { SECRET_KEY: s.key, SESSION_DAYS: '3' } });
  const v = await general(later, admin);
  assert.deepEqual([v.values.sessionDays, v.env], [3, ['sessionDays']]);
  assert.equal((await save(later, admin, { sessionDays: 9 })).status, 409);
  assert.equal(later.read('settings.json').sessionDays, 7);
  await later.stop();
  const again = await startServer({ dir: s.dir, env: { SECRET_KEY: s.key, SESSION_DAYS: ' ' } });
  assert.equal((await general(again, admin)).values.sessionDays, 7, 'an empty variable does not count');
});

test('PORT, HOST, NOTES_DIR and DATA_DIR can not be changed in the app', async () => {
  const s = await startServer(), admin = await s.setupAdmin();
  for (const k of ['port', 'host', 'notesDir', 'dataDir']) assert.equal((await save(s, admin, { [k]: 'x' })).status, 409, k);
  assert.deepEqual((await general(s, admin)).server.map(x => x.name), ['PORT', 'HOST', 'NOTES_DIR', 'DATA_DIR']);
  assert.ok(!fs.existsSync(path.join(s.data, 'settings.json')));
});

test('settings.json: folders entered by hand, errors prevent the start', async () => {
  const notes = path.join(tempDir(), 'my-notes');
  const s = await startServer({ env: { NOTES_DIR: '' }, files: { 'settings.json': { notesDir: notes } } });
  assert.ok(fs.existsSync(notes) && s.exitCode() === null);
  for (const [content, message] of [['{broken', /can’t be read/], [{ notesDir: 'relative' }, /full path/], [{ port: 99999 }, /valid port/]]) {
    const bad = await startServer({ mayFail: true, env: content.port ? { PORT: '' } : { NOTES_DIR: '' }, files: { 'settings.json': content } });
    assert.equal(bad.exitCode(), 1);
    assert.match(bad.log(), message);
  }
});

test('The app does not overwrite what someone writes into settings.json by hand', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), file = path.join(s.data, 'settings.json');
  fs.writeFileSync(file, '{"port":4000}');
  await save(s, admin, { sessionDays: 5 });
  assert.deepEqual(s.read('settings.json'), { port: 4000, sessionDays: 5 });
  fs.writeFileSync(file, '{broken');
  assert.equal((await save(s, admin, { sessionDays: 6 })).status, 409);
  assert.equal(fs.readFileSync(file, 'utf8'), '{broken');
});

test('The log only says who changed something – and only for real changes', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), before = s.log().length, { values } = await general(s, admin);
  await save(s, admin, values);
  await save(s, admin, { ...values, sessionDays: 14 });
  await sleep(100);
  assert.equal(s.log().slice(before).trim(), 'Settings changed by admin (server).');
  assert.deepEqual(s.read('settings.json'), { sessionDays: 14 });
});

test('Cookie “Never” is not possible over HTTPS and does not change the address', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), https = { 'X-Forwarded-Host': 'n.example.com', 'X-Forwarded-Proto': 'https' };
  assert.equal((await save(s, admin, { cookieSecure: 'false' }, { ...https, Origin: 'https://n.example.com' })).status, 400);
  assert.equal((await save(s, admin, { cookieSecure: 'true' }, { Origin: s.url })).status, 400, '“Always” only over HTTPS');
  assert.equal((await save(s, admin, { cookieSecure: 'false' }, { Origin: s.url })).status, 200);
  assert.equal((await s.get('/auth/config', undefined, https)).body.passkeys, true);
});

test('Another public address: only after asking back', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), body = { baseUrl: 'https://new.example.com' };
  assert.equal((await save(s, admin, body, { Origin: s.url })).status, 422);
  assert.equal((await save(s, admin, body, { Origin: 'https://new.example.com' })).status, 200);
  assert.equal((await s.get('/api/settings/oidc', admin.cookie)).body.redirectUri, 'https://new.example.com/auth/oidc/callback');
  assert.equal((await save(s, admin, { baseUrl: 'javascript:alert(1)' })).status, 400);
});

test('New SECRET_KEY: data is encrypted again, without the old one only recovery codes work', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), next = newKey();
  await s.stop();
  const lost = await startServer({ files: { 'users.json': s.read('users.json') }, env: { SECRET_KEY: next } });
  const token = async srv => (await srv.login(admin.username, admin.password)).body.token;
  assert.equal((await lost.post('/auth/2fa', { token: await token(lost), code: '123456' })).status, 503);
  assert.ok((await lost.post('/auth/2fa', { token: await token(lost), code: admin.recovery[0] })).cookie);
  const moved = await startServer({ files: { 'users.json': s.read('users.json') }, env: { SECRET_KEY: next, SECRET_KEY_OLD: s.key } });
  assert.match(moved.log(), /2FA keys of 1 user/);
});

test('Trash: emptied automatically only if it is turned on, after a confirmation, typos delete nothing', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob'), index = path.join(s.notes, '.trash/.index.json');
  const remove = async p => { await s.put('/api/file', { path: p, content: 'x', force: true }, bob.cookie); await s.request('DELETE', '/api/file?path=' + encodeURIComponent(p), { cookie: bob.cookie }); };
  const inTrash = async () => (await s.get('/api/trash', bob.cookie)).body.items.map(i => i.path).sort();
  const own = `.private/${bob.id}/old.md`;
  for (const p of ['old.md', own, 'new.md', 'dir/old2.md']) await remove(p);
  await s.request('DELETE', '/api/file?path=dir', { cookie: bob.cookie });
  // Deleted 40 days ago. Without an entry in the index, the time is read from the name
  const age = { 'old.md': 40, [own]: 40, 'dir/old2.md': 20 }, idx = JSON.parse(fs.readFileSync(index, 'utf8'));
  for (const e of Object.values(idx)) if (age[e.path]) e.time -= age[e.path] * 864e5;
  fs.writeFileSync(index, JSON.stringify(idx));
  fs.writeFileSync(path.join(s.notes, '.trash', '2020-01-01T10-00-00-000Z__ancient.md'), 'x'); fs.writeFileSync(path.join(s.notes, '.trash', 'by hand.md'), 'x');
  const all = ['ancient.md', 'by hand.md', 'dir', 'dir/old2.md', 'new.md', 'old.md', own].sort();
  assert.deepEqual([(await general(s, admin)).values.trashDays, await inTrash()], [0, all]);
  for (const wrong of [-1, 1.5, '30', 9999]) assert.equal((await save(s, admin, { trashDays: wrong })).status, 400, String(wrong));
  const ask = await save(s, admin, { trashDays: 30 });
  assert.equal(ask.status, 422); assert.match(ask.body.error, /30 days/);
  await sleep(200); assert.deepEqual(await inTrash(), all, 'nothing happens without the confirmation');
  assert.equal((await save(s, admin, { trashDays: 30, force: true })).status, 200);
  const rest = ['by hand.md', 'dir', 'dir/old2.md', 'new.md'];
  for (let i = 0; i < 50 && (await inTrash()).length > rest.length; i++) await sleep(50);
  assert.deepEqual(await inTrash(), rest);
  assert.equal(fs.readdirSync(path.join(s.notes, '.trash')).filter(f => f !== '.index.json').length, rest.length);
  assert.equal((await s.get('/api/trash', bob.cookie)).body.days, 30);
  assert.equal((await save(s, admin, { trashDays: 90 })).status, 200, 'a longer time needs no confirmation');
  await s.stop();
  // At startup, with the variable. A typo turns it off
  for (const [value, days, left] of [['10 days', 0, rest], ['-5', 0, rest], ['10', 10, ['by hand.md', 'dir', 'new.md']]]) {
    const again = await startServer({ dir: s.dir, env: { SECRET_KEY: s.key, TRASH_DAYS: value } });
    await sleep(200);
    assert.deepEqual([(await general(again, admin)).values.trashDays, (await again.get('/api/trash', bob.cookie)).body.items.map(i => i.path).sort()], [days, left], value);
    await again.stop();
  }
});
