// Shared helpers for the tests: starts real servers in empty folders and talks to them like a browser.
'use strict';
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { after } = require('node:test');
// In some places “localhost” is ::1 first, but the test server listens on IPv4. Node 18 only tries the first address
require('dns').setDefaultResultOrder('ipv4first');
const WebSocket = require('ws');
const Y = require('yjs');
const sync = require('y-protocols/sync');
const encoding = require('lib0/encoding');
const decoding = require('lib0/decoding');
const totp = require('../totp');

const APP = path.join(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const newKey = () => crypto.randomBytes(48).toString('base64');
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().once('error', reject).listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
async function until(check, what, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) { const v = await check(); if (v) return v; }
  throw new Error(`Timed out: ${what}`);
}

// Everything a test starts is cleaned up at the end of the test file
const cleanup = [];
const cleanUp = () => { while (cleanup.length) try { cleanup.pop()(); } catch {} };
after(cleanUp);                  // otherwise the running servers would keep the test process open
process.on('exit', cleanUp);
function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdnotes-test-'));
  cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  return dir;
}

// env: additional environment variables · files: files that are in the data folder before the start · dir: folder of an earlier server
// port: e.g. the one of an earlier server (restart)
// mayFail: the start may fail (then check exitCode() and log())
async function startServer({ env = {}, files = {}, dir = tempDir(), port, mayFail = false } = {}) {
  const data = path.join(dir, 'data'), notes = path.join(dir, 'notes');
  const fixedPort = !!port;
  port ||= await freePort();
  fs.mkdirSync(data, { recursive: true });
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(data, name), typeof content === 'string' ? content : JSON.stringify(content));
  // Only pass on the bare minimum so that variables from your own computer don't distort the tests
  const base = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'SystemRoot'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
  const all = { ...base, PORT: port, NOTES_DIR: notes, DATA_DIR: data, SECRET_KEY: newKey(), GIT: 'off', ...env };
  let child, log, exit;
  for (let attempt = 1; ; attempt++) {
    const c = child = spawn(process.execPath, [path.join(APP, 'server.js')], { env: all, stdio: ['ignore', 'pipe', 'pipe'] });
    log = ''; exit = null;
    for (const s of [c.stdout, c.stderr]) s.on('data', d => { log += d; });
    c.on('close', code => { exit = code ?? -1; });
    cleanup.push(() => c.kill('SIGKILL'));
    await until(() => exit !== null || /^(Notizen-Ordner|Notes folder): /m.test(log), 'server start');
    // Another test running at the same time was faster and took the port
    if (exit === null || attempt === 5 || !/EADDRINUSE/.test(log)) break;
    if (fixedPort) await sleep(200); else all.PORT = port = await freePort();
  }
  if (exit !== null && !mayFail) throw new Error('The server did not start:\n' + log);

  const url = `http://localhost:${port}`;
  const server = {
    url, port, dir, data, notes, key: all.SECRET_KEY,
    log: () => log, exitCode: () => exit,
    read: name => JSON.parse(fs.readFileSync(path.join(data, name), 'utf8')),
    // Request as from the interface. Returns { status, body, cookie, headers }
    async request(method, target, { cookie, body, raw, headers = {} } = {}) {
      const r = await fetch(url + target, {
        method, redirect: 'manual', body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
        headers: { 'X-MDN': '1', 'Accept-Language': 'en', ...(cookie ? { Cookie: cookie } : {}), ...headers },
      });
      const text = await r.text();
      let parsed = text;
      try { parsed = JSON.parse(text); } catch {}
      const session = r.headers.getSetCookie().find(c => /^mdn_session=[^;]/.test(c));
      return { status: r.status, body: parsed, cookie: session && session.split(';')[0], headers: r.headers };
    },
    get: (target, cookie, headers) => server.request('GET', target, { cookie, headers }),
    post: (target, body, cookie, headers) => server.request('POST', target, { body, cookie, headers }),
    put: (target, body, cookie, headers) => server.request('PUT', target, { body, cookie, headers }),
    patch: (target, body, cookie) => server.request('PATCH', target, { body, cookie }),
    async stop() { if (exit === null) { child.kill('SIGTERM'); await until(() => exit !== null, 'server end'); } },

    login: (username, password, headers) => server.post('/auth/login', { username, password }, undefined, headers),
    // Creates the first administrator including an authenticator app
    async setupAdmin(username = 'admin') {
      const password = `${username}-password-1`;
      const s = (await server.post('/auth/setup', { username, password })).body;
      if (s.step !== 'setup') throw new Error('Setup: ' + JSON.stringify(s));
      const code = codeFor(s.secret), r = await server.post('/auth/2fa', { token: s.token, code });
      if (!r.cookie) throw new Error('2FA: ' + JSON.stringify(r.body));
      return { username, password, secret: s.secret, usedCode: code, recovery: r.body.recovery, cookie: r.cookie };
    },
    // Creates a user and signs them in (password only)
    async addUser(admin, username, role = 'editor') {
      const password = `${username}-password-1`;
      const r = await server.post('/api/users', { username, password, role }, admin.cookie);
      if (r.status !== 201) throw new Error('User: ' + JSON.stringify(r.body));
      return { username, password, id: r.body.user.id, cookie: (await server.login(username, password)).cookie };
    },
    async addPasskey(user, key = new SoftKey()) {
      const options = await server.post('/api/me/passkeys/start', { password: user.password }, user.cookie);
      const r = await server.post('/api/me/passkeys/add', { passkey: key.create(options.body, url), name: 'Test' }, user.cookie);
      if (r.status !== 200) throw new Error('Passkey: ' + JSON.stringify(r.body));
      return { key, recovery: r.body.recovery };
    },
    // Confirmation with a passkey as required by “My account”
    confirmWith: async (key, cookie) => key.get((await server.post('/api/me/passkeys/ask', {}, cookie)).body, url),
    // The complete way via the SSO provider, on request with a one-time link. Returns { cookie, message }
    async sso(link) {
      let r = link ? await fetch(url + '/auth/link/start', { method: 'POST', headers: { 'X-MDN': '1', 'Accept-Language': 'en' }, body: JSON.stringify({ token: link.split('#')[1] }) })
        : await fetch(url + '/auth/oidc/start', { redirect: 'manual', headers: { 'Accept-Language': 'en' } });
      if (link && !r.ok) return { message: (await r.json()).error };
      const state = (r.headers.getSetCookie()[0] || '').split(';')[0], to = link ? (await r.json()).url : r.headers.get('location');
      if (to.startsWith('/')) return { message: decodeURIComponent((r.headers.getSetCookie().join().match(/mdn_msg=([^;]*)/) || [])[1] || '') };
      r = await fetch(to, { redirect: 'manual' });
      r = await fetch(r.headers.get('location'), { redirect: 'manual', headers: { cookie: state, 'Accept-Language': 'en' } });
      const cookies = r.headers.getSetCookie();
      return {
        cookie: cookies.find(c => /^mdn_session=[^;]/.test(c))?.split(';')[0],
        message: decodeURIComponent((cookies.join().match(/mdn_msg=([^;]*)/) || [])[1] || ''),
      };
    },
  };
  return server;
}

// ---------- Live editing ----------
// Small client for editing together that behaves like the browser: only sync after “hello”
async function connect(s, user, path) {
  const ws = new WebSocket(`ws://localhost:${s.port}/collab?path=${encodeURIComponent(path)}`, { headers: { Cookie: user.cookie } });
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

const codeFor = secret => totp.codeAt(secret, Math.floor(Date.now() / 1000 / totp.STEP));

// ---------- Passkey device in software ----------
const b64 = x => Buffer.from(x).toString('base64url');
const sha256 = x => crypto.createHash('sha256').update(x).digest();
const head = (major, n) => n < 24 ? Buffer.from([major << 5 | n]) : n < 256 ? Buffer.from([major << 5 | 24, n]) : Buffer.from([major << 5 | 25, n >> 8, n & 255]);
function cbor(v) {
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  if (typeof v === 'string') return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]);
  return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])]);
}
class SoftKey {
  // alg: -7 ES256, -8 Ed25519, -257 RS256 · counts: false as for synced passkeys, which don't count sign-ins
  constructor(alg = -7, counts = true) {
    this.alg = alg; this.counts = counts; this.id = crypto.randomBytes(32); this.count = 0;
    this.pair = alg === -7 ? crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }) : alg === -8 ? crypto.generateKeyPairSync('ed25519') : crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  }
  cose() {
    const j = this.pair.publicKey.export({ format: 'jwk' }), u = x => Buffer.from(x, 'base64url');
    if (this.alg === -7) return new Map([[1, 2], [3, -7], [-1, 1], [-2, u(j.x)], [-3, u(j.y)]]);
    if (this.alg === -8) return new Map([[1, 1], [3, -8], [-1, 6], [-2, u(j.x)]]);
    return new Map([[1, 3], [3, -257], [-1, u(j.n)], [-2, u(j.e)]]);
  }
  authData(rpId, flags, extra = Buffer.alloc(0)) {
    const n = Buffer.alloc(4); n.writeUInt32BE(this.count);
    return Buffer.concat([sha256(rpId), Buffer.from([flags]), n, extra]);
  }
  create(options, origin, { flags = 0x45 } = {}) {
    this.userHandle = options.user.id;
    const len = Buffer.alloc(2); len.writeUInt16BE(this.id.length);
    const data = this.authData(options.rp.id, flags, Buffer.concat([Buffer.alloc(16), len, this.id, cbor(this.cose())]));
    return {
      id: b64(this.id), transports: ['internal'],
      clientDataJSON: b64(JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin, crossOrigin: false })),
      attestationObject: b64(cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', data]]))),
    };
  }
  // flags: 1 = device touched, 4 = person verified (fingerprint, PIN …)
  get(options, origin, { flags = 5, challenge = options.challenge, broken = false } = {}) {
    if (this.counts) this.count++;
    const data = this.authData(options.rpId, flags), client = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false }));
    const sig = crypto.sign(this.alg === -8 ? null : 'sha256', Buffer.concat([data, sha256(client)]), this.pair.privateKey);
    if (broken) sig[sig.length - 3] ^= 1;
    return { id: b64(this.id), clientDataJSON: b64(client), authenticatorData: b64(data), signature: b64(sig), userHandle: this.userHandle };
  }
}

// ---------- SSO provider for testing: checks client ID, secret and PKCE ----------
async function startIdp({ clientId = 'mdnotes', secret = 'secret-123', claims = {}, issuer } = {}) {
  const srv = http.createServer(), codes = new Map();
  await new Promise(resolve => srv.listen(0, resolve));
  const url = `http://localhost:${srv.address().port}`;
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const idp = { url, clientId, secret, claims, issuer: issuer || url, secretsSeen: [] };
  srv.on('request', async (req, res) => {
    const u = new URL(req.url, url), json = (o, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/.well-known/openid-configuration') return json({ issuer: idp.issuer, authorization_endpoint: url + '/auth', token_endpoint: url + '/token', jwks_uri: url + '/jwks' });
    if (u.pathname === '/jwks') return json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: '1', use: 'sig' }] });
    if (u.pathname === '/auth') {
      const code = crypto.randomUUID(), q = u.searchParams;
      codes.set(code, Object.fromEntries(q));
      res.writeHead(302, { Location: `${q.get('redirect_uri')}?code=${code}&state=${q.get('state')}` });
      return res.end();
    }
    if (u.pathname === '/token') {
      let text = ''; for await (const c of req) text += c;
      const p = new URLSearchParams(text), asked = codes.get(p.get('code'));
      const [id, given] = Buffer.from((req.headers.authorization || '').slice(6), 'base64').toString().split(':').map(decodeURIComponent);
      idp.secretsSeen.push(given);
      if (!asked || id !== clientId || given !== secret) return json({ error: 'invalid_client' }, 401);
      if (crypto.createHash('sha256').update(p.get('code_verifier')).digest('base64url') !== asked.code_challenge) return json({ error: 'pkce' }, 400);
      const token = b64(JSON.stringify({ alg: 'RS256', kid: '1' })) + '.' + b64(JSON.stringify({
        iss: idp.issuer, aud: clientId, exp: Date.now() / 1000 + 300, nonce: asked.nonce, sub: 'sub-1', preferred_username: 'sso.person', name: 'SSO Person',
        email: 'sso@example.com', email_verified: true, groups: ['team'], ...idp.claims,
      }));
      return json({ access_token: 'x', id_token: token + '.' + b64(crypto.sign('sha256', Buffer.from(token), privateKey)) });
    }
    json({}, 404);
  });
  srv.unref();
  cleanup.push(() => srv.close());
  return idp;
}

module.exports = { startServer, startIdp, connect, SoftKey, codeFor, tempDir, sleep, until, newKey, APP };
