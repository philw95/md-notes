// Favourites: everyone has their own, they follow the note, and nobody learns about those of others
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('./helpers');

const write = (s, user, path) => s.put('/api/file', { path, content: 'x', force: true }, user.cookie);
const fav = (s, user, path, on = true) => s.post('/api/favorites', { path, on }, user.cookie);
const favs = async (s, user) => (await s.get('/api/tree', user.cookie)).body.favorites;
const rename = async (s, user, from, to) => assert.equal((await s.post('/api/rename', { from, to }, user.cookie)).status, 200);

test('Separate for every account, also for viewers, kept after a restart', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), vera = await s.addUser(admin, 'vera', 'viewer');
  await write(s, alice, 'a.md'); await write(s, alice, 'b.md');
  assert.deepEqual((await fav(s, alice, 'b.md')).body.favorites, ['b.md']);
  await fav(s, alice, 'a.md'); await fav(s, alice, 'b.md');
  assert.deepEqual(await favs(s, alice), ['a.md', 'b.md'], 'nothing twice');
  assert.equal((await fav(s, vera, 'a.md')).status, 200);
  assert.deepEqual([await favs(s, vera), await favs(s, admin)], [['a.md'], []]);
  await fav(s, alice, 'a.md', false);
  await s.stop();
  const later = await startServer({ dir: s.dir, env: { SECRET_KEY: s.key } });
  assert.deepEqual([await favs(later, alice), await favs(later, vera)], [['b.md'], ['a.md']]);
});

test('Only own notes that exist, nothing without signing in', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), bob = await s.addUser(admin, 'bob'), A = `.private/${alice.id}/`;
  await write(s, alice, A + 'diary.md');
  assert.equal((await fav(s, alice, A + 'diary.md')).status, 200);
  for (const [path, status] of [[A + 'diary.md', 404], ['missing.md', 404], ['../x.md', 400], ['.git/config', 400], ['', 404], [undefined, 400], [{}, 400]]) assert.equal((await fav(s, bob, path)).status, status, String(path));
  assert.equal((await s.post('/api/favorites', { path: 'a.md', on: true })).status, 401);
  assert.equal((await s.request('POST', '/api/favorites', { cookie: alice.cookie, body: { path: 'a.md' }, headers: { 'X-MDN': '' } })).status, 403);
  const seen = JSON.stringify([(await s.get('/api/users', admin.cookie)).body, (await s.get('/api/tree', admin.cookie)).body, (await s.get('/api/me', alice.cookie)).body]);
  assert.ok(!seen.includes('diary'), 'administrators don’t see the names of private notes');
});

test('Renamed, moved to “Private”, deleted and restored', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), bob = await s.addUser(admin, 'bob'), A = `.private/${alice.id}/`;
  await write(s, alice, 'dir/a.md'); await write(s, alice, 'b.md');
  for (const u of [alice, bob]) { await fav(s, u, 'dir/a.md'); await fav(s, u, 'b.md'); }
  await rename(s, alice, 'dir', 'new'); await rename(s, alice, 'b.md', 'c.md');
  assert.deepEqual([await favs(s, alice), await favs(s, bob)], [['new/a.md', 'c.md'], ['new/a.md', 'c.md']]);
  await rename(s, alice, 'c.md', A + 'c.md');
  assert.deepEqual([await favs(s, alice), await favs(s, bob)], [['new/a.md', A + 'c.md'], ['new/a.md']]);
  assert.ok(!JSON.stringify(s.read('favorites.json')[bob.id]).includes('.private'));
  const { id } = (await s.request('DELETE', '/api/file?path=new/a.md', { cookie: alice.cookie })).body;
  assert.deepEqual(await favs(s, bob), []);
  await s.post('/api/trash/restore', { id }, alice.cookie);
  assert.deepEqual(await favs(s, bob), ['new/a.md']);
  assert.equal((await s.request('DELETE', `/api/users/${alice.id}`, { cookie: admin.cookie })).status, 200);
  assert.deepEqual(Object.keys(s.read('favorites.json')), [bob.id]);
});
