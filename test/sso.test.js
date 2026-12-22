// Anmeldung per SSO (OIDC) und ihre Einstellungen
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, startIdp } = require('./helpers');

const settingsFor = (idp, more = {}) => ({ on: true, issuer: idp.url, clientId: idp.clientId, clientSecret: idp.secret, name: 'Firma', ...more });
const save = (s, admin, body) => s.put('/api/settings/oidc', body, admin.cookie);

test('In der App einstellen gilt sofort, das Secret bleibt geheim', async () => {
  const [s, idp] = await Promise.all([startServer(), startIdp()]), admin = await s.setupAdmin();
  const r = await save(s, admin, settingsFor(idp, { defaultRole: 'viewer' }));
  assert.equal(r.status, 200);
  assert.ok(!JSON.stringify(r.body).includes(idp.secret), 'nicht in der Antwort');
  assert.ok(!fs.readFileSync(path.join(s.data, 'settings.json'), 'utf8').includes(idp.secret), 'nicht im Klartext gespeichert');
  assert.ok(!s.log().includes(idp.secret), 'nicht im Log');
  const { cookie } = await s.sso();
  const me = (await s.get('/api/me', cookie)).body.user;
  assert.deepEqual([me.username, me.role], ['sso.person', 'viewer']);
});

test('Erlaubte Gruppen werden durchgesetzt', async () => {
  const [s, idp] = await Promise.all([startServer(), startIdp()]), admin = await s.setupAdmin();
  await save(s, admin, settingsFor(idp, { allowedGroups: 'chefs' }));
  const r = await s.sso();
  assert.equal(r.cookie, undefined);
  assert.match(r.message, /Gruppe/);
});

test('Ein Anbieter darf sich nicht als ein anderer ausgeben', async () => {
  const [s, idp] = await Promise.all([startServer(), startIdp({ issuer: 'https://echter-anbieter.example' })]), admin = await s.setupAdmin();
  for (const force of [false, true]) assert.equal((await save(s, admin, settingsFor(idp, { force }))).status, 400);
  const env = await startServer({ env: { OIDC_ISSUER: idp.url, OIDC_CLIENT_ID: idp.clientId, OIDC_CLIENT_SECRET: idp.secret } });
  assert.equal((await env.sso()).cookie, undefined);
});

test('Neuer Anbieter: das gespeicherte Secret geht nie an ihn', async () => {
  const [s, idp, other] = await Promise.all([startServer(), startIdp(), startIdp()]), admin = await s.setupAdmin();
  await save(s, admin, settingsFor(idp));
  assert.equal((await save(s, admin, settingsFor(other, { clientSecret: '' }))).status, 400);
  assert.deepEqual(other.secretsSeen, []);
});

test('Umgebungsvariablen sperren die Einstellungen in der App', async () => {
  const idp = await startIdp(), s = await startServer({ env: { OIDC_ISSUER: idp.url, OIDC_CLIENT_ID: idp.clientId, OIDC_CLIENT_SECRET: idp.secret } }), admin = await s.setupAdmin();
  const view = (await s.get('/api/settings/oidc', admin.cookie)).body;
  assert.deepEqual(view.env.sort(), ['OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET', 'OIDC_ISSUER']);
  assert.ok(!JSON.stringify(view).includes(idp.secret));
  assert.equal((await save(s, admin, { on: false })).status, 409);
  assert.ok((await s.sso()).cookie);
});

test('Konten verknüpfen nur über eine vom Administrator eingetragene E-Mail', async () => {
  const [s, idp] = await Promise.all([startServer(), startIdp()]), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob'), eva = await s.addUser(admin, 'eva');
  await save(s, admin, settingsFor(idp));
  await s.post('/api/me', { email: 'sso@example.com' }, eva.cookie);   // selbst eingetragen → zählt nicht
  const first = (await s.get('/api/me', (await s.sso()).cookie)).body.user;
  assert.notEqual(first.id, eva.id);
  idp.claims = { sub: 'sub-2', email: 'bob@example.com' };
  await s.patch('/api/users/' + bob.id, { email: 'bob@example.com' }, admin.cookie);
  assert.equal((await s.get('/api/me', (await s.sso()).cookie)).body.user.id, bob.id);
});

test('Nur noch SSO: abschalten geht erst mit nachgewiesener SSO-Anmeldung', async () => {
  const [s, idp] = await Promise.all([startServer(), startIdp()]), admin = await s.setupAdmin();
  const set = (allowed, cookie) => s.put('/api/settings/password', { allowed }, cookie);
  assert.equal((await set(false, admin.cookie)).status, 400, 'ohne SSO nie');
  await save(s, admin, settingsFor(idp));
  assert.equal((await set(false, admin.cookie)).status, 400, 'mit Passwort angemeldet reicht nicht');
  const { cookie } = await s.sso(), id = (await s.get('/api/me', cookie)).body.user.id;
  await s.patch('/api/users/' + id, { role: 'admin' }, admin.cookie);
  assert.equal((await set(false, cookie)).status, 200);
  assert.equal((await s.login(admin.username, admin.password)).status, 403);
  assert.equal((await s.get('/api/me', admin.cookie)).status, 401, 'Passwort-Sitzungen enden');
  assert.equal((await s.put('/api/settings/oidc', { on: false }, cookie)).status, 400, 'nie beides abschalten');
  await s.stop();
  const rescue = await startServer({ dir: s.dir, env: { SECRET_KEY: s.key, PASSWORD_LOGIN: 'true' } });
  assert.equal((await rescue.login(admin.username, admin.password)).body.step, 'code', 'Notausgang über die Variable');
});
