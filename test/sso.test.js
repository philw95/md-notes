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

test('Linking via the email address can be turned off', async () => {
  const idp = await startIdp(), s = await startServer({ env: { OIDC_ISSUER: idp.url, OIDC_CLIENT_ID: idp.clientId, OIDC_CLIENT_SECRET: idp.secret, OIDC_LINK_EMAIL: 'false' } });
  const admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob');
  await s.patch('/api/users/' + bob.id, { email: 'sso@example.com' }, admin.cookie);
  assert.notEqual((await s.get('/api/me', (await s.sso()).cookie)).body.user.id, bob.id);
  const app = await startServer(), boss = await app.setupAdmin();
  await save(app, boss, settingsFor(idp));
  assert.equal((await app.get('/api/settings/oidc', boss.cookie)).body.values.linkEmail, true, 'on by default');
  await save(app, boss, settingsFor(idp, { linkEmail: false }));
  assert.equal((await app.get('/api/settings/oidc', boss.cookie)).body.values.linkEmail, false);
});

test('One-time link: the account goes to whoever signs in with it, exactly once', async () => {
  const [s, idp] = await Promise.all([startServer(), startIdp()]), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob');
  const create = (id = bob.id, who = admin) => s.post(`/api/users/${id}/link`, undefined, who.cookie), me = async c => (await s.get('/api/me', c)).body.user;
  const listed = async () => (await s.get('/api/users', admin.cookie)).body.users.find(u => u.id === bob.id);
  assert.equal((await create()).status, 400, 'not without SSO');
  await save(s, admin, settingsFor(idp));
  assert.equal((await create(bob.id, bob)).status, 403, 'administrators only');
  assert.equal((await create('nobody')).status, 404);

  const old = (await create()).body.url, { url, exp } = (await create()).body, token = url.split('#')[1];
  assert.match(url, /\/login\?link=1#[0-9a-f]{48}$/);
  assert.ok(Math.abs(exp - Date.now() - 7 * 864e5) < 60e3);
  assert.equal((await listed()).linkUntil, exp);
  assert.ok(!fs.readFileSync(path.join(s.data, 'users.json'), 'utf8').includes(token) && !s.log().includes(token), 'only the hash is stored');
  assert.match((await s.sso(old)).message, /no longer valid/, 'a new link replaces the previous one');
  assert.match((await s.sso('x#')).message, /no longer valid/);
  // Opening it (e.g. a preview in a chat) doesn't use it up
  assert.equal((await s.get('/login?link=1', admin.cookie)).status, 200, 'the page also appears for people who are signed in');
  for (let i = 0; i < 2; i++) assert.deepEqual((await s.post('/auth/link', { token })).body, { username: 'bob' });

  idp.claims = { sub: 'bob-sub', email: 'other@example.com', email_verified: false };
  assert.equal((await me((await s.sso(url)).cookie)).id, bob.id, 'without a confirmed address');
  assert.equal((await me((await s.sso()).cookie)).id, bob.id, 'from now on also without the link');
  assert.equal((await listed()).linkUntil, null);
  idp.claims = { sub: 'eva-sub' };
  assert.match((await s.sso(url)).message, /no longer valid/, 'only once');
  assert.equal((await create()).status, 409, 'already linked');
});

test('One-time link: withdrawn, expired, deactivated, wrong group, account of their own', async () => {
  let s = await startServer();
  const idp = await startIdp(), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob'), id = async r => (await s.get('/api/me', r.cookie)).body.user.id;
  const create = async () => (await s.post(`/api/users/${bob.id}/link`, undefined, admin.cookie)).body.url;
  await save(s, admin, settingsFor(idp, { allowedGroups: 'team' }));
  let url = await create();
  assert.equal((await s.request('DELETE', `/api/users/${bob.id}/link`, { cookie: admin.cookie })).status, 200);
  assert.match((await s.sso(url)).message, /no longer valid/);

  url = await create();
  await s.patch('/api/users/' + bob.id, { disabled: true }, admin.cookie);
  assert.match((await s.sso(url)).message, /no longer valid/);
  assert.equal(await create(), undefined, 'not for deactivated accounts');
  await s.patch('/api/users/' + bob.id, { disabled: false }, admin.cookie);

  idp.claims = { sub: 'stranger', groups: ['others'] };
  assert.match((await s.sso(url)).message, /missing group/, 'the link does not replace the group');

  idp.claims = { sub: 'bob-sub', preferred_username: 'bob.sso' };
  const own = await id(await s.sso());
  assert.match((await s.sso(url)).message, /already have the account “bob\.sso”/);
  await s.request('DELETE', '/api/users/' + own, { cookie: admin.cookie });

  await s.stop();   // the link survives a restart, but not its date
  const db = s.read('users.json'), entry = db.users.find(u => u.id === bob.id), exp = entry.link.exp;
  entry.link.exp = Date.now() - 1000;
  s = await startServer({ dir: s.dir, files: { 'users.json': db }, env: { SECRET_KEY: s.key } });
  assert.match((await s.sso(url)).message, /no longer valid/, 'expired');
  await s.stop();
  entry.link.exp = exp;
  s = await startServer({ dir: s.dir, files: { 'users.json': db }, env: { SECRET_KEY: s.key } });
  assert.equal(await id(await s.sso(url)), bob.id);
});

test('One-time link: withdrawn while someone is signing in', async () => {
  const [s, idp] = await Promise.all([startServer(), startIdp()]), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob');
  await save(s, admin, settingsFor(idp));
  const { url } = (await s.post(`/api/users/${bob.id}/link`, undefined, admin.cookie)).body;
  const start = await s.post('/auth/link/start', { token: url.split('#')[1] }), state = start.headers.getSetCookie()[0].split(';')[0];
  const back = (await fetch(start.body.url, { redirect: 'manual' })).headers.get('location');
  await s.request('DELETE', `/api/users/${bob.id}/link`, { cookie: admin.cookie });
  const r = await fetch(back, { redirect: 'manual', headers: { cookie: state, 'Accept-Language': 'en' } });
  assert.ok(!r.headers.getSetCookie().some(c => /^mdn_session=[^;]/.test(c)));
  assert.equal((await s.get('/api/users', admin.cookie)).body.users.length, 2, 'no other account is created instead');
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
