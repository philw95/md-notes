// Einstellungen: Umgebungsvariable → settings.json → Standard
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startServer, newKey, tempDir, sleep } = require('./helpers');

const general = (s, admin) => s.get('/api/settings/general', admin.cookie).then(r => r.body);
const save = (s, admin, body, headers) => s.put('/api/settings/general', body, admin.cookie, headers);

test('Zugangsdaten und Schlüssel tauchen nirgends auf', async () => {
  const key = newKey(), old = newKey(), file = path.join(tempDir(), 'schluessel');
  fs.writeFileSync(file, key);
  const s = await startServer({ env: { SECRET_KEY: '', SECRET_KEY_FILE: file, SECRET_KEY_OLD: old, ADMIN_USER: 'erster-chef', ADMIN_PASS: 'Chef-Passwort-99', REQUIRE_2FA: 'false' } });
  const { cookie } = await s.login('erster-chef', 'Chef-Passwort-99');
  const everything = JSON.stringify(await Promise.all(['/api/settings/general', '/api/settings/oidc', '/api/settings/git', '/auth/config'].map(t => s.get(t, cookie).then(r => r.body))));
  for (const x of ['SECRET_KEY', 'ADMIN_USER', 'ADMIN_PASS', key, old, file, 'erster-chef', 'Chef-Passwort-99']) assert.ok(!everything.includes(x), x);
  assert.ok(!s.log().includes('Chef-Passwort-99') && !s.log().includes(key));
});

test('Eine Variable gewinnt immer, der Wert aus der App bleibt erhalten', async () => {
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
  assert.equal((await general(again, admin)).values.sessionDays, 7, 'eine leere Variable zählt nicht');
});

test('PORT, HOST, NOTES_DIR und DATA_DIR sind in der App nicht änderbar', async () => {
  const s = await startServer(), admin = await s.setupAdmin();
  for (const k of ['port', 'host', 'notesDir', 'dataDir']) assert.equal((await save(s, admin, { [k]: 'x' })).status, 409, k);
  assert.deepEqual((await general(s, admin)).server.map(x => x.name), ['PORT', 'HOST', 'NOTES_DIR', 'DATA_DIR']);
  assert.ok(!fs.existsSync(path.join(s.data, 'settings.json')));
});

test('settings.json: Ordner von Hand eintragen, Fehler verhindern den Start', async () => {
  const notes = path.join(tempDir(), 'meine-notizen');
  const s = await startServer({ env: { NOTES_DIR: '' }, files: { 'settings.json': { notesDir: notes } } });
  assert.ok(fs.existsSync(path.join(notes, 'Willkommen.md')) && s.exitCode() === null);
  for (const [content, message] of [['{kaputt', /kann nicht gelesen werden/], [{ notesDir: 'relativ' }, /vollständiger Pfad/], [{ port: 99999 }, /gültiger Port/]]) {
    const bad = await startServer({ mayFail: true, env: content.port ? { PORT: '' } : { NOTES_DIR: '' }, files: { 'settings.json': content } });
    assert.equal(bad.exitCode(), 1);
    assert.match(bad.log(), message);
  }
});

test('Was jemand von Hand in die settings.json schreibt, überschreibt die App nicht', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), file = path.join(s.data, 'settings.json');
  fs.writeFileSync(file, '{"port":4000}');
  await save(s, admin, { sessionDays: 5 });
  assert.deepEqual(s.read('settings.json'), { port: 4000, sessionDays: 5 });
  fs.writeFileSync(file, '{kaputt');
  assert.equal((await save(s, admin, { sessionDays: 6 })).status, 409);
  assert.equal(fs.readFileSync(file, 'utf8'), '{kaputt');
});

test('Im Log steht nur, wer geändert hat – und nur bei echten Änderungen', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), before = s.log().length, { values } = await general(s, admin);
  await save(s, admin, values);
  await save(s, admin, { ...values, sessionDays: 14 });
  await sleep(100);
  assert.equal(s.log().slice(before).trim(), 'Einstellungen geändert durch admin (Server).');
  assert.deepEqual(s.read('settings.json'), { sessionDays: 14 });
});

test('Cookie „Nie“ geht nicht über HTTPS und kippt die Adresse nicht', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), https = { 'X-Forwarded-Host': 'n.example.com', 'X-Forwarded-Proto': 'https' };
  assert.equal((await save(s, admin, { cookieSecure: 'false' }, { ...https, Origin: 'https://n.example.com' })).status, 400);
  assert.equal((await save(s, admin, { cookieSecure: 'true' }, { Origin: s.url })).status, 400, '„Immer“ nur über HTTPS');
  assert.equal((await save(s, admin, { cookieSecure: 'false' }, { Origin: s.url })).status, 200);
  assert.equal((await s.get('/auth/config', undefined, https)).body.passkeys, true);
});

test('Andere öffentliche Adresse: erst nach Rückfrage', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), body = { baseUrl: 'https://neu.example.com' };
  assert.equal((await save(s, admin, body, { Origin: s.url })).status, 422);
  assert.equal((await save(s, admin, body, { Origin: 'https://neu.example.com' })).status, 200);
  assert.equal((await s.get('/api/settings/oidc', admin.cookie)).body.redirectUri, 'https://neu.example.com/auth/oidc/callback');
  assert.equal((await save(s, admin, { baseUrl: 'javascript:alert(1)' })).status, 400);
});

test('Neuer SECRET_KEY: Daten werden umgeschlüsselt, ohne alten gelten nur Wiederherstellungscodes', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), next = newKey();
  await s.stop();
  const lost = await startServer({ files: { 'users.json': s.read('users.json') }, env: { SECRET_KEY: next } });
  const token = async srv => (await srv.login(admin.username, admin.password)).body.token;
  assert.equal((await lost.post('/auth/2fa', { token: await token(lost), code: '123456' })).status, 503);
  assert.ok((await lost.post('/auth/2fa', { token: await token(lost), code: admin.recovery[0] })).cookie);
  const moved = await startServer({ files: { 'users.json': s.read('users.json') }, env: { SECRET_KEY: next, SECRET_KEY_OLD: s.key } });
  assert.match(moved.log(), /2FA-Schlüssel von 1 Benutzer/);
});
