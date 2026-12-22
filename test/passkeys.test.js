// Passkeys: anlegen, anmelden, Angriffe und das Löschen des Passworts
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, SoftKey } = require('./helpers');

const loginOptions = async s => (await s.post('/auth/passkey/options', {})).body;
const loginWith = (s, passkey) => s.post('/auth/passkey/login', { passkey });

for (const [name, alg] of [['ES256', -7], ['Ed25519', -8], ['RS256', -257]]) test(`Anlegen und direkt anmelden (${name})`, async () => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob');
  const { key, recovery } = await s.addPasskey(bob, new SoftKey(alg));
  assert.equal(recovery.length, 10);
  const r = await loginWith(s, key.get(await loginOptions(s), s.url));
  assert.equal((await s.get('/api/me', r.cookie)).body.user.username, 'bob');
});

test('Gefälschte oder wiederholte Antworten werden abgelehnt', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob'), { key } = await s.addPasskey(bob);
  const denied = async (why, passkey) => assert.equal((await loginWith(s, passkey)).cookie, undefined, why);
  await denied('fremde Adresse', key.get(await loginOptions(s), 'https://boese.example'));
  await denied('anderer Port', key.get(await loginOptions(s), 'http://localhost:1'));
  await denied('ohne Fingerabdruck/PIN', key.get(await loginOptions(s), s.url, { flags: 1 }));
  await denied('kaputte Signatur', key.get(await loginOptions(s), s.url, { broken: true }));
  await denied('erfundene Aufgabe', key.get(await loginOptions(s), s.url, { challenge: Buffer.alloc(54).toString('base64url') }));
  await denied('unbekannter Passkey', new SoftKey().get(await loginOptions(s), s.url));
  await denied('Aufgabe für eine andere Aktion', await s.confirmWith(key, bob.cookie));
});

test('Eine Antwort gilt genau einmal – auch bei synchronisierten Passkeys ohne Zähler', async () => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob'), { key } = await s.addPasskey(bob, new SoftKey(-7, false));
  const answer = key.get(await loginOptions(s), s.url);
  const results = await Promise.all(Array.from({ length: 8 }, () => loginWith(s, answer)));
  assert.equal(results.filter(r => r.cookie).length, 1);
});

test('Zweiter Schritt nach dem Passwort – nur mit dem eigenen Passkey', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob'), eva = await s.addUser(admin, 'eva');
  const { key } = await s.addPasskey(bob), other = await s.addPasskey(eva);
  const step = (await s.login('bob', bob.password)).body;
  assert.deepEqual([step.step, step.passkey, step.totp], ['code', true, false]);
  const options = (await s.post('/auth/passkey/options', { token: step.token })).body;
  assert.equal((await s.post('/auth/2fa', { token: step.token, passkey: other.key.get(options, s.url) })).cookie, undefined);
  assert.ok((await s.post('/auth/2fa', { token: step.token, passkey: key.get(options, s.url) })).cookie);
});

test('Passwort löschen: nur mit Passkey, danach ist er der einzige Weg', async () => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob'), { key, recovery } = await s.addPasskey(bob);
  assert.equal((await s.post('/api/me/password/remove', { password: bob.password, code: recovery[0] }, bob.cookie)).status, 400);
  const r = await s.post('/api/me/password/remove', { passkey: await s.confirmWith(key, bob.cookie) }, bob.cookie);
  assert.deepEqual([r.status, r.body.user.hasPassword, r.body.user.recoveryLeft], [200, false, 0]);
  assert.equal((await s.login('bob', bob.password)).status, 401);
  assert.ok((await loginWith(s, key.get(await loginOptions(s), s.url))).cookie);
  const id = (await s.get('/api/me', bob.cookie)).body.user.passkeyList[0].id;
  assert.equal((await s.post('/api/me/passkeys/remove', { id, passkey: await s.confirmWith(key, bob.cookie) }, bob.cookie)).status, 400, 'der letzte Zugang bleibt');
});

test('Eine gestohlene Sitzung allein ändert keine Anmeldewege', async () => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob');
  await s.addPasskey(bob);
  const id = (await s.get('/api/me', bob.cookie)).body.user.passkeyList[0].id;
  for (const [target, body] of [['passkeys/start', {}], ['passkeys/remove', { id }], ['password/remove', {}], ['2fa/start', {}], ['2fa/recovery', {}]])
    assert.ok((await s.post('/api/me/' + target, body, bob.cookie)).status >= 400, target);
});

test('Deaktivierte Konten und IP-Adressen', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), bob = await s.addUser(admin, 'bob'), { key } = await s.addPasskey(bob);
  await s.patch('/api/users/' + bob.id, { disabled: true }, admin.cookie);
  assert.equal((await loginWith(s, key.get(await loginOptions(s), s.url))).status, 403);
  assert.equal((await (await fetch(`http://127.0.0.1:${s.port}/auth/config`)).json()).passkeys, false, 'über eine IP-Adresse gibt es keine Passkeys');
});
