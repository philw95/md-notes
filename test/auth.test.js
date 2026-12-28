// Sign-in: initial setup, password, two-factor authentication, locks, permissions and confirmation
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, sleep } = require('./helpers');
const totp = require('../totp');

test('TOTP follows RFC 6238', () => {
  const secret = totp.base32(Buffer.from('12345678901234567890'));
  assert.equal(totp.codeAt(secret, 1), '287082');            // time 59 s
  assert.equal(totp.codeAt(secret, 37037036), '081804');     // time 1111111109 s
});

test('Initial setup requires 2FA and is closed afterwards', async () => {
  const s = await startServer();
  assert.equal((await s.get('/auth/config')).body.setup, true);
  const admin = await s.setupAdmin();
  assert.equal(admin.recovery.length, 10);
  const me = await s.get('/api/me', admin.cookie);
  assert.deepEqual([me.body.user.role, me.body.version], ['admin', require('../package.json').version]);
  assert.equal((await s.post('/auth/setup', { username: 'x', password: 'password-123' })).status, 403);
  assert.ok(!fs.readFileSync(path.join(s.data, 'users.json'), 'utf8').includes(admin.secret), 'the 2FA key must not be stored in plain text');
});

test('App codes and recovery codes only work once', async () => {
  const s = await startServer(), admin = await s.setupAdmin();
  const ticket = async () => (await s.login(admin.username, admin.password)).body.token;
  assert.equal((await s.post('/auth/2fa', { token: await ticket(), code: admin.usedCode })).status, 400, 'the code from the setup is used up');
  const tokens = [await ticket(), await ticket(), await ticket()];
  const results = await Promise.all(tokens.map(token => s.post('/auth/2fa', { token, code: admin.recovery[0] })));
  assert.equal(results.filter(r => r.cookie).length, 1, 'used at the same time it may only work once');
});

test('REQUIRE_2FA: admin (default), all, false and typos', async () => {
  const [normal, all, off, typo] = await Promise.all([{}, { REQUIRE_2FA: 'all' }, { REQUIRE_2FA: 'false' }, { REQUIRE_2FA: 'flase' }].map(env => startServer({ env })));
  const bob = await normal.addUser(await normal.setupAdmin(), 'bob');
  assert.ok(bob.cookie, 'editors get in with a password');
  await all.addUser(await all.setupAdmin(), 'bob');
  assert.equal((await all.login('bob', 'bob-password-1')).body.step, 'setup');
  const r = await off.post('/auth/setup', { username: 'boss', password: 'boss-password-1' });
  assert.ok(r.cookie, 'signed in directly without the requirement');
  assert.match(off.log(), /WARNING: Two-factor/);
  assert.equal((await typo.post('/auth/setup', { username: 'boss', password: 'boss-password-1' })).body.step, 'setup', 'a typo must not turn off the protection');
});

test('Wrong passwords are throttled, forged addresses do not help', async () => {
  const s = await startServer();
  await s.setupAdmin();
  const codes = [];
  for (let i = 0; i < 8; i++) codes.push((await s.login('nobody' + i, 'wrong', { 'X-Forwarded-For': `9.9.9.${i}` })).status);
  assert.deepEqual(codes, [401, 401, 401, 401, 401, 429, 429, 429]);
});

test('Becoming an administrator requires 2FA – the old session ends', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob');
  await s.patch('/api/users/' + bob.id, { role: 'admin' }, admin.cookie);
  assert.equal((await s.get('/api/me', bob.cookie)).status, 401);
  assert.equal((await s.login('bob', bob.password)).body.step, 'setup');
});

test('Changing requests without the special header are rejected (CSRF)', async () => {
  const s = await startServer(), admin = await s.setupAdmin();
  const r = await fetch(s.url + '/api/folder', { method: 'POST', headers: { Cookie: admin.cookie }, body: '{"path":"x"}' });
  assert.equal(r.status, 403);
});

test('Administration needs a new confirmation after 10 minutes', async () => {
  const first = await startServer(), admin = await first.setupAdmin(), bob = await first.addUser(admin, 'bob');
  await first.stop();
  const sessions = first.read('sessions.json');
  for (const x of Object.values(sessions)) x.sudo = Date.now() - 11 * 60e3;
  const s = await startServer({ dir: first.dir, env: { SECRET_KEY: first.key }, files: { 'sessions.json': sessions } });
  const actions = [
    ['POST', '/api/users', { username: 'evil', password: 'evil-password', role: 'admin' }], ['PATCH', '/api/users/' + bob.id, { role: 'admin' }], ['DELETE', '/api/users/' + bob.id],
    ['PUT', '/api/settings/general', { require2fa: 'off' }], ['PUT', '/api/settings/login', { methods: ['sso'] }], ['PUT', '/api/settings/oidc', {}], ['PUT', '/api/settings/git', { push: true }],
  ];
  for (const [method, target, body] of actions) {
    const r = await s.request(method, target, { cookie: admin.cookie, body });
    assert.deepEqual([r.status, r.body.confirm], [403, true], `${method} ${target}`);
  }
  assert.equal((await s.post('/api/me/confirm', { password: admin.password }, admin.cookie)).status, 400, 'with 2FA the password alone is not enough');
  assert.equal((await s.post('/api/me/confirm', { password: admin.password, code: admin.recovery[0] }, admin.cookie)).status, 200);
  assert.equal((await s.patch('/api/users/' + bob.id, { name: 'Bobby' }, admin.cookie)).status, 200);
});

test('Only administrators can access users and settings', async () => {
  const s = await startServer(), admin = await s.setupAdmin();
  const others = [undefined, (await s.addUser(admin, 'bob')).cookie, (await s.addUser(admin, 'vera', 'viewer')).cookie];
  for (const cookie of others) for (const target of ['/api/users', '/api/settings/general', '/api/settings/login', '/api/settings/oidc', '/api/settings/git']) {
    assert.ok([401, 403].includes((await s.get(target, cookie)).status), 'GET ' + target);
    assert.ok([401, 403].includes((await s.put(target, {}, cookie)).status), 'PUT ' + target);
  }
});

test('Emergency exit reset-2fa', async () => {
  const s = await startServer(), admin = await s.setupAdmin();
  fs.writeFileSync(path.join(s.data, 'reset-2fa'), 'admin brand-new-password\n');
  assert.equal((await s.login('admin', 'brand-new-password')).body.step, 'setup');
  assert.equal((await s.get('/api/me', admin.cookie)).status, 401);
  assert.ok(!fs.existsSync(path.join(s.data, 'reset-2fa')));
  assert.ok(!s.log().includes('brand-new-password'), 'the password must not appear in the log');
});

test('An error means that nothing was changed', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob'), eve = await s.addUser(admin, 'eve');
  await s.post('/api/me', { email: 'eve@example.com' }, eve.cookie);
  const user = async () => (await s.get('/api/users', admin.cookie)).body.users.find(u => u.id === bob.id), before = await user();
  for (const wrong of [{ username: 'eve' }, { username: '!' }, { password: 'short' }, { role: 'boss' }])
    assert.ok((await s.patch('/api/users/' + bob.id, { role: 'admin', name: 'New', email: 'new@example.com', disabled: true, ...wrong }, admin.cookie)).status >= 400, JSON.stringify(wrong));
  for (const wrong of [{ email: 'eve@example.com' }, { newPassword: 'new-password-1', currentPassword: 'wrong' }, { newPassword: 'short', currentPassword: bob.password }])
    assert.ok((await s.post('/api/me', { name: 'New', prefs: { theme: 'dark' }, ...wrong }, bob.cookie)).status >= 400, JSON.stringify(wrong));
  assert.deepEqual(await user(), before);
  const r = await s.patch('/api/users/' + bob.id, { role: 'viewer', name: 'New', username: 'bobby', password: 'new-password-1' }, admin.cookie);
  assert.deepEqual([r.status, r.body.user.role, r.body.user.name, r.body.user.username], [200, 'viewer', 'New', 'bobby']);
  assert.ok((await s.login('bobby', 'new-password-1')).cookie);
});

test('If accounts can not be saved, the app does not say “saved”', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob'), file = path.join(s.data, 'users.json');
  await sleep(200);
  fs.renameSync(file, file + '.away'); fs.mkdirSync(file); fs.writeFileSync(path.join(file, 'x'), '');   // writing fails from now on
  assert.ok((await s.post('/api/users', { username: 'carl', password: 'carl-password-1' }, admin.cookie)).status >= 400);
  assert.ok((await s.post('/api/me', { newPassword: 'new-password-1', currentPassword: bob.password }, bob.cookie)).status >= 400);
  assert.ok((await s.login('bob', 'new-password-1')).cookie, 'signing in still works');
  assert.deepEqual(fs.readdirSync(s.data).filter(f => /\.tmp$/.test(f)), [], 'no leftovers');
  fs.rmSync(file, { recursive: true }); fs.renameSync(file + '.away', file);
  assert.equal((await s.post('/api/users', { username: 'carl', password: 'carl-password-1' }, admin.cookie)).status, 201);
  assert.ok(s.read('users.json').users.some(u => u.username === 'carl'));
});

test('Every email address belongs to one account only', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob'), eve = await s.addUser(admin, 'eve');
  const edit = (u, body) => s.patch('/api/users/' + u.id, body, admin.cookie), create = (username, email) => s.post('/api/users', { username, email, password: username + '-password-1' }, admin.cookie);
  assert.equal((await edit(bob, { email: 'team@example.com' })).status, 200);
  for (const r of [await edit(eve, { email: 'Team@Example.com', role: 'viewer' }), await create('carl', ' TEAM@example.com ')]) {
    assert.equal(r.status, 409);
    assert.match(r.body.error, /bob/, 'the administrator learns which account it is');
  }
  const own = await s.post('/api/me', { email: 'team@example.com' }, eve.cookie);
  assert.equal(own.status, 409);
  assert.ok(!/bob/.test(own.body.error), 'other users do not');
  const list = (await s.get('/api/users', admin.cookie)).body.users;
  assert.deepEqual(list.map(u => [u.username, u.role, u.email]), [['admin', 'admin', ''], ['bob', 'editor', 'team@example.com'], ['eve', 'editor', '']]);
  // Two requests at the same time
  const both = await Promise.all([create('dora', 'new@example.com'), create('emil', 'new@example.com')]);
  assert.deepEqual(both.map(r => r.status).sort(), [201, 409]);
  // Changing other things, a different spelling of the own address, no address: all still possible. A freed address can be used again
  assert.equal((await edit(bob, { email: 'Team@example.com', name: 'Bobby' })).status, 200);
  assert.equal((await edit(bob, { email: '' })).status, 200);
  assert.equal((await edit(eve, { email: 'team@example.com' })).status, 200);
});
