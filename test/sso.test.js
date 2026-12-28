// Signing in via SSO (OIDC) and its settings
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, startIdp } = require('./helpers');

const settingsFor = (idp, more = {}) => ({ issuer: idp.url, clientId: idp.clientId, clientSecret: idp.secret, name: 'Company', ...more });
const save = (s, admin, body) => s.put('/api/settings/oidc', body, admin.cookie);

test('Settings from the app apply immediately, the secret stays secret', async () => {
  const [s, idp] = await Promise.all([startServer(), startIdp()]), admin = await s.setupAdmin();
  const r = await save(s, admin, settingsFor(idp, { defaultRole: 'viewer' }));
  assert.equal(r.status, 200);
  assert.ok(!JSON.stringify(r.body).includes(idp.secret), 'not in the response');
  assert.ok(!fs.readFileSync(path.join(s.data, 'settings.json'), 'utf8').includes(idp.secret), 'not stored in plain text');
  assert.ok(!s.log().includes(idp.secret), 'not in the log');
  const { cookie } = await s.sso();
  const me = (await s.get('/api/me', cookie)).body.user;
  assert.deepEqual([me.username, me.role], ['sso.person', 'viewer']);
});

test('Allowed groups are enforced', async () => {
  const [s, idp] = await Promise.all([startServer(), startIdp()]), admin = await s.setupAdmin();
  await save(s, admin, settingsFor(idp, { allowedGroups: 'bosses' }));
  const r = await s.sso();
  assert.equal(r.cookie, undefined);
  assert.match(r.message, /missing group/);
});

test('First SSO sign-in: with an administrator group only its members become administrators', async () => {
  const idp = await startIdp(), env = { OIDC_ISSUER: idp.url, OIDC_CLIENT_ID: idp.clientId, OIDC_CLIENT_SECRET: idp.secret, LOGIN_METHODS: 'sso' };
  const role = async (s, sub, groups) => { idp.claims = { sub, preferred_username: sub, email: sub + '@example.com', groups }; return (await s.get('/api/me', (await s.sso()).cookie)).body.user.role; };
  const s = await startServer({ env: { ...env, OIDC_ADMIN_GROUP: 'bosses' } });
  assert.equal((await s.get('/auth/config')).body.oidc.adminGroup, true);
  assert.equal(await role(s, 'early', ['team']), 'editor');
  assert.match(s.log(), /no administrator until/);
  assert.equal(await role(s, 'boss', ['team', 'bosses']), 'admin');
  assert.equal(await role(s, 'early', ['team']), 'editor');
  const member = await startServer({ env: { ...env, OIDC_ADMIN_GROUP: 'bosses' } });
  assert.equal(await role(member, 'boss', ['bosses']), 'admin', 'a member can also be the first');
  const none = await startServer({ env });
  assert.equal((await none.get('/auth/config')).body.oidc.adminGroup, false);
  assert.equal(await role(none, 'early', ['team']), 'admin', 'without a group the first one, as before');
  assert.equal(await role(none, 'later', ['team']), 'editor');
});

test('A provider can not pretend to be another one', async () => {
  const [s, idp] = await Promise.all([startServer(), startIdp({ issuer: 'https://real-provider.example' })]), admin = await s.setupAdmin();
  for (const force of [false, true]) assert.equal((await save(s, admin, settingsFor(idp, { force }))).status, 400);
  const env = await startServer({ env: { OIDC_ISSUER: idp.url, OIDC_CLIENT_ID: idp.clientId, OIDC_CLIENT_SECRET: idp.secret } });
  assert.equal((await env.sso()).cookie, undefined);
});

test('New provider: the saved secret is never sent to it', async () => {
  const [s, idp, other] = await Promise.all([startServer(), startIdp(), startIdp()]), admin = await s.setupAdmin();
  await save(s, admin, settingsFor(idp));
  assert.equal((await save(s, admin, settingsFor(other, { clientSecret: '' }))).status, 400);
  assert.deepEqual(other.secretsSeen, []);
});

test('Environment variables lock the settings in the app', async () => {
  const idp = await startIdp(), s = await startServer({ env: { OIDC_ISSUER: idp.url, OIDC_CLIENT_ID: idp.clientId, OIDC_CLIENT_SECRET: idp.secret } }), admin = await s.setupAdmin();
  const view = (await s.get('/api/settings/oidc', admin.cookie)).body;
  assert.deepEqual(view.env.sort(), ['OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'OIDC_ISSUER']);
  assert.ok(!JSON.stringify(view).includes(idp.secret));
  assert.equal((await save(s, admin, {})).status, 409);
  assert.ok((await s.sso()).cookie);
});

test('Accounts are only linked via an email address entered by the administrator', async () => {
  const [s, idp] = await Promise.all([startServer(), startIdp()]), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob'), eva = await s.addUser(admin, 'eva');
  await save(s, admin, settingsFor(idp));
  await s.post('/api/me', { email: 'sso@example.com' }, eva.cookie);   // entered by the user → does not count
  const first = (await s.get('/api/me', (await s.sso()).cookie)).body.user;
  assert.notEqual(first.id, eva.id);
  assert.equal(first.email, '', 'the address stays with one account only');
  await s.post('/api/me', { email: '' }, eva.cookie);
  assert.equal((await s.get('/api/me', (await s.sso()).cookie)).body.user.email, 'sso@example.com', 'free again → added at the next sign-in');
  idp.claims = { sub: 'sub-2', email: 'bob@example.com' };
  await s.patch('/api/users/' + bob.id, { email: 'bob@example.com' }, admin.cookie);
  assert.equal((await s.get('/api/me', (await s.sso()).cookie)).body.user.id, bob.id);
});

test('Accounts from earlier versions with the same address: shown to the administrator, SSO does not guess', async () => {
  let s = await startServer();
  const idp = await startIdp(), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob');
  await s.addUser(admin, 'eva');
  await save(s, admin, settingsFor(idp));
  await s.stop();
  const db = s.read('users.json');
  db.users.filter(u => u.username !== 'admin').forEach(u => { u.email = u.username === 'bob' ? 'sso@example.com' : 'SSO@example.com'; });
  s = await startServer({ dir: s.dir, files: { 'users.json': db }, env: { SECRET_KEY: s.key } });
  assert.match(s.log(), /share an email address: bob, eva/);
  assert.deepEqual((await s.get('/api/users', admin.cookie)).body.sharedMails, [['bob', 'eva']]);
  const r = await s.sso();
  assert.equal(r.cookie, undefined);
  assert.match(r.message, /Several accounts/);
  await s.patch('/api/users/' + db.users.find(u => u.username === 'eva').id, { email: '' }, admin.cookie);
  assert.deepEqual((await s.get('/api/users', admin.cookie)).body.sharedMails, []);
  assert.equal((await s.get('/api/me', (await s.sso()).cookie)).body.user.id, bob.id);
});

test('SSO only: possible only after a proven SSO sign-in', async () => {
  const [s, idp] = await Promise.all([startServer(), startIdp()]), admin = await s.setupAdmin();
  const set = cookie => s.put('/api/settings/login', { methods: ['sso'] }, cookie);
  assert.equal((await set(admin.cookie)).status, 400, 'never without SSO');
  await save(s, admin, settingsFor(idp));
  assert.equal((await set(admin.cookie)).status, 400, 'being signed in with a password is not enough');
  const { cookie } = await s.sso(), id = (await s.get('/api/me', cookie)).body.user.id;
  await s.patch('/api/users/' + id, { role: 'admin' }, admin.cookie);
  assert.equal((await set(cookie)).status, 200);
  assert.equal((await s.login(admin.username, admin.password)).status, 403);
  assert.equal((await s.get('/api/me', admin.cookie)).status, 401, 'password sessions end');
  assert.equal((await s.put('/api/settings/oidc', {}, cookie)).status, 400, 'the data can not be removed then');
  await s.stop();
  const rescue = await startServer({ dir: s.dir, env: { SECRET_KEY: s.key, LOGIN_METHODS: 'password,passkey,sso' } });
  assert.equal((await rescue.login(admin.username, admin.password)).body.step, 'code', 'emergency exit via the variable');
});
