// Notes: private areas, permissions, paths, uploads and editing together
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const Y = require('yjs');
const sync = require('y-protocols/sync');
const encoding = require('lib0/encoding');
const decoding = require('lib0/decoding');
const { startServer, sleep, until } = require('./helpers');

const enc = encodeURIComponent;
const write = (s, user, path, content) => s.put('/api/file', { path, content, force: true }, user.cookie);
const read = async (s, user, path) => (await s.get('/api/file?path=' + enc(path), user.cookie)).body.content;

test('Only the owner sees private notes – not even an administrator does', async () => {
  const s = await startServer({ env: { GIT: 'auto' } }), admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), bob = await s.addUser(admin, 'bob');
  const own = `.private/${alice.id}/secret.md`;
  await write(s, alice, own, 'TOP SECRET #secrettag');
  await s.post('/api/git/commit', {}, alice.cookie);
  assert.equal(await read(s, alice, own), 'TOP SECRET #secrettag');
  for (const who of [bob, admin]) {
    for (const p of [own, './' + own, 'x/../' + own, own.replace(/\//g, '\\'), own.toUpperCase(), '.private//' + alice.id + '/secret.md'])
      for (const target of ['/api/file?path=' + enc(p), '/api/history?path=' + enc(p), '/api/version?rev=HEAD&path=' + enc(p), '/api/zip?path=' + enc(p), '/files/' + p.split('/').map(enc).join('/')])
        assert.ok(!JSON.stringify((await s.get(target, who.cookie)).body).includes('SECRET #'), target);
    for (const target of ['/api/tree', '/api/search?q=SECRET', '/api/dashboard', '/api/tags', '/api/trash', '/api/backlinks?path=secret'])
      assert.ok(!JSON.stringify((await s.get(target, who.cookie)).body).toLowerCase().includes('secret'), target);
  }
});

test('Viewers can not change anything, paths stay inside the notes folder', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), vera = await s.addUser(admin, 'vera', 'viewer'), bob = await s.addUser(admin, 'bob');
  await write(s, bob, 'a.md', 'Text');
  assert.equal((await write(s, vera, 'a.md', 'x')).status, 403);
  assert.equal((await s.request('DELETE', '/api/file?path=a.md', { cookie: vera.cookie })).status, 403);
  for (const p of ['../a.md', 'x/../../a.md', '.git/config.md', '/etc/../../a.md', '.trash/a.md']) assert.ok((await write(s, bob, p, 'x')).status >= 400, p);
  for (const p of ['%2e%2e/data/users.json', '..%2fdata%2fusers.json', '.git/config']) assert.ok((await s.get('/files/' + p, bob.cookie)).status >= 400, p);
});

test('Uploads: only text and images, scripts in SVG never run', async () => {
  const s = await startServer(), bob = await s.addUser(await s.setupAdmin(), 'bob');
  const upload = (name, raw) => s.request('POST', '/api/upload?dir=&name=' + enc(name), { cookie: bob.cookie, raw });
  for (const name of ['a.html', 'a.js', 'a.exe']) assert.equal((await upload(name, 'x')).status, 415, name);
  assert.equal((await upload('wrong.png', 'not an image')).status, 415);
  assert.equal((await upload('image.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')).status, 201);
  assert.match((await s.get('/files/image.svg', bob.cookie)).headers.get('content-security-policy'), /default-src 'none'.*sandbox/);
});

// Small client for editing together that behaves like the browser: only sync after “hello”
async function connect(s, user, path) {
  const ws = new WebSocket(`ws://localhost:${s.port}/collab?path=${enc(path)}`, { headers: { Cookie: user.cookie } });
  ws.binaryType = 'arraybuffer';
  const doc = new Y.Doc(), text = doc.getText('md');
  let synced = false;
  const pack = write => { const e = encoding.createEncoder(); encoding.writeVarUint(e, 0); write(e); return encoding.toUint8Array(e); };
  ws.on('error', () => {});
  ws.on('message', data => {
    const d = decoding.createDecoder(new Uint8Array(data)), type = decoding.readVarUint(d);
    if (type === 100 && JSON.parse(decoding.readVarString(d)).type === 'hello') ws.send(pack(e => sync.writeSyncStep1(e, doc)));
    if (type !== 0) return;
    const e = encoding.createEncoder();
    encoding.writeVarUint(e, 0);
    if (sync.readSyncMessage(d, e, doc, 'server') === sync.messageYjsSyncStep2) synced = true;
    if (encoding.length(e) > 1 && ws.readyState === 1) ws.send(encoding.toUint8Array(e));
  });
  await until(() => synced, 'live connection');
  return {
    text: () => text.toString(),
    // raw: write past the WebSocket – this is how an attacker could ignore that the connection is closed
    insert(value, raw = false) {
      let update;
      doc.once('update', u => { update = u; });
      text.insert(0, value);
      const msg = Buffer.from(pack(e => sync.writeUpdate(e, update)));
      if (!raw) return ws.send(msg);
      const mask = [1, 2, 3, 4];
      ws._socket.write(Buffer.concat([Buffer.from([0x82, 0x80 | msg.length, ...mask]), Buffer.from(msg.map((x, i) => x ^ mask[i % 4]))]));
    },
    ignoreClose() { ws._receiver.removeAllListeners('conclude'); ws._receiver.on('conclude', () => {}); },
    close: () => ws.terminate(),
  };
}

test('Editing together: everyone sees everything, viewers do not write', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), bob = await s.addUser(admin, 'bob'), vera = await s.addUser(admin, 'vera', 'viewer');
  await write(s, alice, 'team.md', 'TEXT');
  const [a, b, v] = await Promise.all([connect(s, alice, 'team.md'), connect(s, bob, 'team.md'), connect(s, vera, 'team.md')]);
  a.insert('A '); await until(() => b.text().includes('A '), 'change arrives');
  b.insert('B '); await until(() => a.text() === 'B A TEXT' && v.text() === 'B A TEXT', 'change arrives');
  v.insert('VERA ');
  await sleep(1200);
  assert.equal(await read(s, alice, 'team.md'), 'B A TEXT');
  for (const c of [a, b, v]) c.close();
});

test('Moved to “Private”: old connections can no longer write to it', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), bob = await s.addUser(admin, 'bob');
  await write(s, alice, 'team.md', 'TEXT');
  const b = await connect(s, bob, 'team.md');
  b.ignoreClose();
  assert.equal((await s.post('/api/rename', { from: 'team.md', to: `.private/${alice.id}/team.md` }, alice.cookie)).status, 200);
  await sleep(150);
  b.insert('BOB ', true);
  await sleep(1200);
  assert.equal(await read(s, alice, `.private/${alice.id}/team.md`), 'TEXT');
  b.close();
});

test('Shared note: others do not see the private history', async () => {
  const s = await startServer({ env: { GIT: 'auto' } }), admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), bob = await s.addUser(admin, 'bob');
  const own = `.private/${alice.id}/plan.md`, commit = () => s.post('/api/git/commit', {}, alice.cookie);
  await write(s, alice, own, 'OLD CONFIDENTIAL STATE'); await commit();
  await write(s, alice, own, 'finished'); await commit();
  await s.post('/api/rename', { from: own, to: 'plan.md' }, alice.cookie); await commit();
  const versions = async u => (await s.get('/api/history?path=plan.md', u.cookie)).body.versions;
  const all = await versions(alice);
  assert.equal(all.length, 3);
  assert.equal((await versions(bob)).length, 1);
  for (const v of all) assert.ok(!JSON.stringify((await s.get(`/api/version?rev=${v.hash}&path=plan.md`, bob.cookie)).body).includes('CONFIDENTIAL'));
});
