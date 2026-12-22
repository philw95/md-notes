// Allowed ways to sign in (LOGIN_METHODS): password, passkey, SSO and every combination
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, startIdp, SoftKey, codeFor } = require('./helpers');

const restart = async (s, env = {}) => { await s.stop(); return startServer({ dir: s.dir, port: s.port, env: { SECRET_KEY: s.key, ...env } }); };
const methods = async (s, cookie) => (await s.get('/api/settings/oidc', cookie)).body.login;
const config = async s => (await s.get('/auth/config')).body;
// Sign in directly with a passkey
async function withPasskey(s, key) {
  const options = await s.post('/auth/passkey/options', {});
  return options.status === 200 ? s.post('/auth/passkey/login', { passkey: key.get(options.body, s.url) }) : options;
}
// Use a ticket to set up the first passkey
async function firstPasskey(s, token, key = new SoftKey()) {
  const options = await s.post('/auth/passkey/options', { token });
  return { key, r: options.status === 200 ? await s.post('/auth/2fa', { token, passkey: key.create(options.body, s.url), name: 'First' }) : options };
}
const works = async (s, cookie) => !!cookie && (await s.get('/api/me', cookie)).status === 200;

test('LOGIN_METHODS: spelling, typos, PASSWORD_LOGIN is deprecated but still works', async () => {
  const start = env => startServer({ env, mayFail: true });
  const [all, sso, spaces, typo, empty, off, on, both] = await Promise.all([{}, { LOGIN_METHODS: 'oidc' }, { LOGIN_METHODS: ' Passkey , SSO' }, { LOGIN_METHODS: 'paskey' }, { LOGIN_METHODS: ',' },
    { PASSWORD_LOGIN: 'false' }, { PASSWORD_LOGIN: 'true' }, { PASSWORD_LOGIN: 'true', LOGIN_METHODS: 'passkey' }].map(start));
  const look = async s => { const c = await config(s); return [c.password, c.passkeyLogin]; };
  assert.deepEqual(await look(all), [true, true]);
  assert.ok(!/LOGIN/.test(all.log()), 'nothing in the log without a restriction');
  assert.deepEqual(await look(sso), [false, false]);
  assert.match(sso.log(), /Allowed ways to sign in: SSO \(LOGIN_METHODS\)/);
  assert.match(sso.log(), /ATTENTION: Only SSO is allowed, but SSO is not set up/);
  assert.deepEqual(await look(spaces), [false, true]);
  for (const s of [typo, empty]) { assert.equal(s.exitCode(), 1); assert.match(s.log(), /Possible are password, passkey and sso/); }
  assert.deepEqual(await look(off), [false, false]);
  assert.match(off.log(), /PASSWORD_LOGIN is deprecated.*LOGIN_METHODS=sso$/m);
  assert.deepEqual(await look(on), [true, true]);
  assert.match(on.log(), /PASSWORD_LOGIN is deprecated.*LOGIN_METHODS=password,passkey,sso$/m);
  assert.deepEqual(await look(both), [false, true]);
  assert.match(both.log(), /PASSWORD_LOGIN is deprecated and is ignored/);
});

test('The former setting from the app is taken over', async () => {
  const s = await startServer({ files: { 'settings.json': { passwordLogin: false, sessionDays: 7 } } });
  assert.deepEqual(s.read('settings.json'), { sessionDays: 7, loginMethods: 'sso' });
  assert.equal((await config(s)).password, false);
  const t = await startServer({ files: { 'settings.json': { passwordLogin: true } } });
  assert.deepEqual(t.read('settings.json'), {});
  assert.equal((await config(t)).password, true);
  // Entered by hand: as a list, empty or with a typo
  const hand = value => startServer({ files: { 'settings.json': { loginMethods: value } }, mayFail: true });
  assert.equal((await config(await hand(['passkey', 'sso']))).password, false);
  assert.equal((await config(await hand(''))).password, true);
  assert.match((await hand('pass')).log(), /“loginMethods” in settings\.json contains “pass”/);
});

test('Passkeys only: existing accounts, new ones and lost passkeys', async () => {
  let s = await startServer();
  const admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob'), eva = await s.addUser(admin, 'eva'), evaKey = (await s.addPasskey(eva)).key;
  const viaKey = (await withPasskey(s, evaKey)).cookie;
  s = await restart(s, { LOGIN_METHODS: 'passkey' });
  for (const [who, cookie] of [['admin', admin.cookie], ['bob', bob.cookie], ['eva', eva.cookie]]) assert.equal(await works(s, cookie), false, `password session of ${who} ends`);
  assert.equal(await works(s, viaKey), true, 'the passkey session stays');
  assert.deepEqual(((c) => [c.password, c.start, c.passkeyLogin])(await config(s)), [false, true, true]);

  // Whoever has a passkey never gets in with the password, not even to set up another one
  const denied = await s.login('eva', eva.password);
  assert.deepEqual([denied.status, denied.cookie, denied.body.token], [403, undefined, undefined]);
  assert.equal(await works(s, (await withPasskey(s, evaKey)).cookie), true);

  // Without a passkey: the password only leads to setting one up
  const step = await s.login('bob', bob.password);
  assert.deepEqual([step.status, step.cookie, step.body.step, step.body.secret], [200, undefined, 'passkey', undefined]);
  assert.equal((await s.post('/auth/2fa', { token: step.body.token, code: '123456' })).status, 400, 'no way in with a code');
  const { key, r } = await firstPasskey(s, step.body.token);
  assert.equal(await works(s, r.cookie), true);
  assert.equal(r.body.recovery, undefined);
  assert.equal(s.read('users.json').users.find(u => u.username === 'bob').passwordHash, null, 'the password is deleted');
  assert.equal((await s.login('bob', bob.password)).status, 401);
  assert.equal((await firstPasskey(s, step.body.token)).r.status, 410, 'the ticket is used up');
  assert.equal(await works(s, (await withPasskey(s, key)).cookie), true);

  // With an authenticator app: the password alone is not enough to set up a passkey
  const first = (await s.login('admin', admin.password)).body;
  assert.equal(first.step, 'code');
  assert.notEqual((await firstPasskey(s, first.token)).r.status, 200);
  assert.equal((await s.post('/auth/2fa', { token: first.token, code: '000000' })).status, 400);
  const second = await s.post('/auth/2fa', { token: first.token, code: admin.recovery[0] });
  assert.deepEqual([second.cookie, second.body.step], [undefined, 'passkey']);
  const boss = (await firstPasskey(s, second.body.token)).r.cookie;
  assert.equal(await works(s, boss), true);

  // My account: no way back to a password, the last passkey can't be removed
  const ask = async () => ({ passkey: await s.confirmWith(key, r.cookie) });
  assert.equal((await s.post('/api/me/password/set', { ...await ask(), newPassword: 'new-password-1' }, r.cookie)).status, 403);
  assert.equal((await s.post('/api/me', { newPassword: 'new-password-1', currentPassword: 'x' }, r.cookie)).status, 403);
  const id = (await s.get('/api/me', r.cookie)).body.user.passkeyList[0].id;
  assert.equal((await s.post('/api/me/passkeys/remove', { ...await ask(), id }, r.cookie)).status, 400);

  // New user: the password from the administrator is only valid until the passkey is set up
  assert.equal((await s.post('/api/users', { username: 'new' }, boss)).status, 400);
  assert.equal((await s.post('/api/users', { username: 'new', password: 'start-password' }, boss)).status, 201);
  const list = async name => (await s.get('/api/users', boss)).body.users.find(u => u.username === name);
  assert.deepEqual((u => [u.hasPassword, u.startPassword, u.passkeys])(await list('new')), [false, true, 0]);
  assert.equal(await works(s, (await firstPasskey(s, (await s.login('new', 'start-password')).body.token)).r.cookie), true);
  assert.deepEqual((u => [u.hasPassword, u.startPassword, u.passkeys])(await list('new')), [false, false, 1]);

  // Passkey lost: the administrator resets the access, or – without one – the file on the server
  assert.equal((await s.patch('/api/users/' + eva.id, { password: 'again-password', reset2fa: true }, boss)).status, 200);
  assert.equal((await withPasskey(s, evaKey)).cookie, undefined);
  assert.equal(await works(s, (await firstPasskey(s, (await s.login('eva', 'again-password')).body.token)).r.cookie), true);
  fs.writeFileSync(path.join(s.data, 'reset-2fa'), 'admin emergency-password\n');
  const rescue = (await s.login('admin', 'emergency-password')).body;
  assert.equal(await works(s, (await firstPasskey(s, rescue.token)).r.cookie), true);
  assert.equal(await works(s, boss), false);
});

test('Passkeys only: first administrator, and addresses where passkeys do not work', async () => {
  const s = await startServer({ env: { LOGIN_METHODS: 'passkey' } });
  const step = await s.post('/auth/setup', { username: 'admin', password: 'admin-password-1' });
  assert.deepEqual([step.cookie, step.body.step], [undefined, 'passkey']);
  assert.equal(await works(s, (await firstPasskey(s, step.body.token)).r.cookie), true);
  assert.match(s.log(), /Set BASE_URL/);
  const bad = await startServer({ env: { LOGIN_METHODS: 'passkey', BASE_URL: 'http://notes.example.com' } });
  assert.match(bad.log(), /ATTENTION: Passkeys need HTTPS/);
  assert.match((await config(bad)).passkeyProblem, /Passkeys only work at|need HTTPS/);
  assert.equal((await bad.post('/auth/setup', { username: 'admin', password: 'admin-password-1' })).status, 400);
  assert.equal((await config(bad)).setup, true, 'no account that nobody could use');
});

test('Password only: passkeys just as the second step', async () => {
  let s = await startServer();
  const bob = await s.addUser(await s.setupAdmin(), 'bob'), { key } = await s.addPasskey(bob), direct = (await withPasskey(s, key)).cookie;
  s = await restart(s, { LOGIN_METHODS: 'password' });
  assert.equal(await works(s, direct), false);
  assert.deepEqual((c => [c.password, c.passkeyLogin, c.passkeys])(await config(s)), [true, false, true]);
  assert.equal((await withPasskey(s, key)).status, 403);
  assert.equal((await s.post('/auth/passkey/login', { passkey: {} })).status, 403);
  const step = (await s.login('bob', bob.password)).body, options = (await s.post('/auth/passkey/options', { token: step.token })).body;
  const { cookie } = await s.post('/auth/2fa', { token: step.token, passkey: key.get(options, s.url) });
  assert.equal(await works(s, cookie), true);
  assert.equal((await s.post('/api/me/password/remove', { passkey: await s.confirmWith(key, cookie) }, cookie)).status, 403, 'that would lock you out');
});

test('SSO only, and SSO with passkeys', async () => {
  const idp = await startIdp(), oidc = { OIDC_ISSUER: idp.url, OIDC_CLIENT_ID: idp.clientId, OIDC_CLIENT_SECRET: idp.secret };
  let s = await startServer({ env: oidc });
  const bob = await s.addUser(await s.setupAdmin(), 'bob'), { key } = await s.addPasskey(bob);
  s = await restart(s, { ...oidc, LOGIN_METHODS: 'sso' });
  assert.equal((await s.login('bob', bob.password)).status, 403);
  assert.equal((await withPasskey(s, key)).status, 403);
  const { cookie } = await s.sso();
  assert.equal(await works(s, cookie), true);
  s = await restart(s, { ...oidc, LOGIN_METHODS: 'passkey,sso' });
  assert.equal(await works(s, cookie), true);
  assert.equal(await works(s, (await withPasskey(s, key)).cookie), true);
  assert.equal((await s.login('bob', bob.password)).status, 403);
  s = await restart(s, { ...oidc, LOGIN_METHODS: 'password,passkey' });
  assert.equal(await works(s, cookie), false, 'SSO sessions end');
  assert.equal((await s.sso()).cookie, undefined);
  assert.equal((await config(s)).oidc, null);
  const fresh = await startServer({ env: { ...oidc, LOGIN_METHODS: 'sso' } });
  assert.equal((await fresh.post('/auth/setup', { username: 'admin', password: 'admin-password-1' })).status, 403, 'the first administrator comes via SSO');
  assert.equal((await fresh.get('/api/me', (await fresh.sso()).cookie)).body.user.role, 'admin');
});

test('Choosing the ways in the app: nobody can lock themselves out', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob'), set = (list, cookie) => s.put('/api/settings/login', { methods: list }, cookie);
  const options = await s.post('/api/me/passkeys/start', { password: admin.password, code: admin.recovery[0] }, admin.cookie), key = new SoftKey();
  assert.equal((await s.post('/api/me/passkeys/add', { passkey: key.create(options.body, s.url), name: 'Test' }, admin.cookie)).status, 200);
  assert.equal((await set(['passkey'], bob.cookie)).status, 403);
  assert.deepEqual(await methods(s, admin.cookie), { methods: ['password', 'passkey', 'sso'], env: '', mine: 'password', accounts: ['pk', 'p'] });
  for (const list of [[], ['x'], 'passkey', undefined]) assert.equal((await set(list, admin.cookie)).status, 400, String(list));
  assert.equal((await set(['passkey', 'sso'], admin.cookie)).status, 400, 'signed in with a password');
  const { cookie } = await withPasskey(s, key);
  assert.equal((await set(['password'], cookie)).status, 400, 'signed in with a passkey');
  assert.equal((await set(['passkey', 'sso'], cookie)).status, 200);
  assert.equal(await works(s, admin.cookie), false); assert.equal(await works(s, bob.cookie), false);
  assert.equal(await works(s, cookie), true);
  assert.equal(s.read('settings.json').loginMethods, 'passkey,sso');
  assert.match(s.log(), /Settings changed by admin \(ways to sign in\)/);
  // Allowing something again is always possible. The password of an account without a passkey is still valid then
  assert.equal((await set(['password', 'passkey', 'sso'], cookie)).status, 200);
  assert.ok((await s.login('bob', bob.password)).cookie);
  // Another address would make every passkey useless
  await set(['passkey'], cookie);
  assert.equal((await s.put('/api/settings/general', { baseUrl: 'https://other.example.com', force: true }, cookie)).status, 400);
  const locked = await restart(s, { LOGIN_METHODS: 'passkey' });
  assert.equal((await locked.put('/api/settings/login', { methods: ['password'] }, cookie)).status, 409);
});
