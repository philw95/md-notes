// Anmeldung: Ersteinrichtung, Passwort, Zwei-Faktor-Anmeldung, Sperren, Rechte und Bestätigung
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer } = require('./helpers');
const totp = require('../totp');

test('TOTP rechnet nach RFC 6238', () => {
  const secret = totp.base32(Buffer.from('12345678901234567890'));
  assert.equal(totp.codeAt(secret, 1), '287082');            // Zeitpunkt 59 s
  assert.equal(totp.codeAt(secret, 37037036), '081804');     // Zeitpunkt 1111111109 s
});

test('Ersteinrichtung verlangt 2FA und ist danach geschlossen', async () => {
  const s = await startServer();
  assert.equal((await s.get('/auth/config')).body.setup, true);
  const admin = await s.setupAdmin();
  assert.equal(admin.recovery.length, 10);
  assert.equal((await s.get('/api/me', admin.cookie)).body.user.role, 'admin');
  assert.equal((await s.post('/auth/setup', { username: 'x', password: 'passwort-123' })).status, 403);
  assert.ok(!fs.readFileSync(path.join(s.data, 'users.json'), 'utf8').includes(admin.secret), '2FA-Schlüssel darf nicht im Klartext gespeichert sein');
});

test('Code aus der App und Wiederherstellungscode gelten nur einmal', async () => {
  const s = await startServer(), admin = await s.setupAdmin();
  const ticket = async () => (await s.login(admin.username, admin.password)).body.token;
  assert.equal((await s.post('/auth/2fa', { token: await ticket(), code: admin.usedCode })).status, 400, 'der Code der Einrichtung ist verbraucht');
  const tokens = [await ticket(), await ticket(), await ticket()];
  const results = await Promise.all(tokens.map(token => s.post('/auth/2fa', { token, code: admin.recovery[0] })));
  assert.equal(results.filter(r => r.cookie).length, 1, 'gleichzeitig benutzt darf er nur einmal gelten');
});

test('REQUIRE_2FA: admin (Standard), all, false und Tippfehler', async () => {
  const [normal, all, off, typo] = await Promise.all([{}, { REQUIRE_2FA: 'all' }, { REQUIRE_2FA: 'false' }, { REQUIRE_2FA: 'flase' }].map(env => startServer({ env })));
  const bob = await normal.addUser(await normal.setupAdmin(), 'bob');
  assert.ok(bob.cookie, 'Bearbeiter kommen mit Passwort hinein');
  await all.addUser(await all.setupAdmin(), 'bob');
  assert.equal((await all.login('bob', 'bob-passwort-1')).body.step, 'setup');
  const r = await off.post('/auth/setup', { username: 'chef', password: 'chef-passwort-1' });
  assert.ok(r.cookie, 'ohne Pflicht direkt angemeldet');
  assert.match(off.log(), /WARNUNG: Die Zwei-Faktor/);
  assert.equal((await typo.post('/auth/setup', { username: 'chef', password: 'chef-passwort-1' })).body.step, 'setup', 'ein Tippfehler darf den Schutz nicht abschalten');
});

test('Falsche Passwörter werden gebremst, gefälschte Adressen helfen nicht', async () => {
  const s = await startServer();
  await s.setupAdmin();
  const codes = [];
  for (let i = 0; i < 8; i++) codes.push((await s.login('niemand' + i, 'falsch', { 'X-Forwarded-For': `9.9.9.${i}` })).status);
  assert.deepEqual(codes, [401, 401, 401, 401, 401, 429, 429, 429]);
});

test('Wer Administrator wird, braucht 2FA – die alte Sitzung endet', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob');
  await s.patch('/api/users/' + bob.id, { role: 'admin' }, admin.cookie);
  assert.equal((await s.get('/api/me', bob.cookie)).status, 401);
  assert.equal((await s.login('bob', bob.password)).body.step, 'setup');
});

test('Schreibende Anfragen ohne eigene Kopfzeile werden abgelehnt (CSRF)', async () => {
  const s = await startServer(), admin = await s.setupAdmin();
  const r = await fetch(s.url + '/api/folder', { method: 'POST', headers: { Cookie: admin.cookie }, body: '{"path":"x"}' });
  assert.equal(r.status, 403);
});

test('Verwaltung braucht nach 10 Minuten eine neue Bestätigung', async () => {
  const first = await startServer(), admin = await first.setupAdmin(), bob = await first.addUser(admin, 'bob');
  await first.stop();
  const sessions = first.read('sessions.json');
  for (const x of Object.values(sessions)) x.sudo = Date.now() - 11 * 60e3;
  const s = await startServer({ dir: first.dir, env: { SECRET_KEY: first.key }, files: { 'sessions.json': sessions } });
  const actions = [
    ['POST', '/api/users', { username: 'boese', password: 'boese-passwort', role: 'admin' }], ['PATCH', '/api/users/' + bob.id, { role: 'admin' }], ['DELETE', '/api/users/' + bob.id],
    ['PUT', '/api/settings/general', { require2fa: 'off' }], ['PUT', '/api/settings/password', { allowed: false }], ['PUT', '/api/settings/oidc', { on: false }], ['PUT', '/api/settings/git', { push: true }],
  ];
  for (const [method, target, body] of actions) {
    const r = await s.request(method, target, { cookie: admin.cookie, body });
    assert.deepEqual([r.status, r.body.confirm], [403, true], `${method} ${target}`);
  }
  assert.equal((await s.post('/api/me/confirm', { password: admin.password }, admin.cookie)).status, 400, 'das Passwort allein reicht bei 2FA nicht');
  assert.equal((await s.post('/api/me/confirm', { password: admin.password, code: admin.recovery[0] }, admin.cookie)).status, 200);
  assert.equal((await s.patch('/api/users/' + bob.id, { name: 'Bobby' }, admin.cookie)).status, 200);
});

test('Nur Administratoren kommen an Benutzer und Einstellungen', async () => {
  const s = await startServer(), admin = await s.setupAdmin();
  const others = [undefined, (await s.addUser(admin, 'bob')).cookie, (await s.addUser(admin, 'vera', 'viewer')).cookie];
  for (const cookie of others) for (const target of ['/api/users', '/api/settings/general', '/api/settings/oidc', '/api/settings/git']) {
    assert.ok([401, 403].includes((await s.get(target, cookie)).status), 'GET ' + target);
    assert.ok([401, 403].includes((await s.put(target, {}, cookie)).status), 'PUT ' + target);
  }
});

test('Notausgang reset-2fa', async () => {
  const s = await startServer(), admin = await s.setupAdmin();
  fs.writeFileSync(path.join(s.data, 'reset-2fa'), 'admin ganz-neues-passwort\n');
  assert.equal((await s.login('admin', 'ganz-neues-passwort')).body.step, 'setup');
  assert.equal((await s.get('/api/me', admin.cookie)).status, 401);
  assert.ok(!fs.existsSync(path.join(s.data, 'reset-2fa')));
  assert.ok(!s.log().includes('ganz-neues-passwort'), 'das Passwort darf nicht im Log stehen');
});
