// Gemeinsame Helfer für die Tests: startet echte Server in leeren Ordnern und spricht mit ihnen wie ein Browser.
'use strict';
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { after } = require('node:test');
// „localhost“ ist mancherorts zuerst ::1, der Testserver lauscht aber auf IPv4. Node 18 probiert nur die erste Adresse
require('dns').setDefaultResultOrder('ipv4first');
const totp = require('../totp');

const APP = path.join(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const newKey = () => crypto.randomBytes(48).toString('base64');
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().once('error', reject).listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
async function until(check, what, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) { const v = await check(); if (v) return v; }
  throw new Error(`Zeit abgelaufen: ${what}`);
}

// Alles, was ein Test startet, wird am Ende der Testdatei wieder aufgeräumt
const cleanup = [];
const cleanUp = () => { while (cleanup.length) try { cleanup.pop()(); } catch {} };
after(cleanUp);                  // sonst hielten die laufenden Server den Testprozess offen
process.on('exit', cleanUp);
function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdnotes-test-'));
  cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  return dir;
}

// env: zusätzliche Umgebungsvariablen · files: Dateien, die vor dem Start im Daten-Ordner liegen · dir: Ordner eines früheren Servers
// mayFail: der Start darf scheitern (dann exitCode() und log() prüfen)
async function startServer({ env = {}, files = {}, dir = tempDir(), mayFail = false } = {}) {
  const data = path.join(dir, 'data'), notes = path.join(dir, 'notes'), port = await freePort();
  fs.mkdirSync(data, { recursive: true });
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(data, name), typeof content === 'string' ? content : JSON.stringify(content));
  // Nur das Nötigste weitergeben, damit Variablen vom eigenen Rechner die Tests nicht verfälschen
  const base = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'SystemRoot'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
  const all = { ...base, PORT: port, NOTES_DIR: notes, DATA_DIR: data, SECRET_KEY: newKey(), GIT: 'off', ...env };
  const child = spawn(process.execPath, [path.join(APP, 'server.js')], { env: all, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '', exit = null;
  for (const s of [child.stdout, child.stderr]) s.on('data', d => { log += d; });
  child.on('exit', c => { exit = c ?? -1; });
  cleanup.push(() => child.kill('SIGKILL'));
  await until(() => exit !== null || /^(Notizen-Ordner|Notes folder): /m.test(log), 'Serverstart');
  if (exit !== null && !mayFail) throw new Error('Der Server ist nicht gestartet:\n' + log);

  const url = `http://localhost:${port}`;
  const server = {
    url, port, dir, data, notes, key: all.SECRET_KEY,
    log: () => log, exitCode: () => exit,
    read: name => JSON.parse(fs.readFileSync(path.join(data, name), 'utf8')),
    // Anfrage wie aus der Oberfläche. Liefert { status, body, cookie, headers }
    async request(method, target, { cookie, body, raw, headers = {} } = {}) {
      const r = await fetch(url + target, {
        method, redirect: 'manual', body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
        headers: { 'X-MDN': '1', 'Accept-Language': 'de', ...(cookie ? { Cookie: cookie } : {}), ...headers },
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
    async stop() { if (exit === null) { child.kill('SIGTERM'); await until(() => exit !== null, 'Serverende'); } },

    login: (username, password, headers) => server.post('/auth/login', { username, password }, undefined, headers),
    // Legt den ersten Administrator samt Authenticator-App an
    async setupAdmin(username = 'admin') {
      const password = `${username}-passwort-1`;
      const s = (await server.post('/auth/setup', { username, password })).body;
      if (s.step !== 'setup') throw new Error('Einrichtung: ' + JSON.stringify(s));
      const code = codeFor(s.secret), r = await server.post('/auth/2fa', { token: s.token, code });
      if (!r.cookie) throw new Error('2FA: ' + JSON.stringify(r.body));
      return { username, password, secret: s.secret, usedCode: code, recovery: r.body.recovery, cookie: r.cookie };
    },
    // Legt einen Benutzer an und meldet ihn an (nur Passwort)
    async addUser(admin, username, role = 'editor') {
      const password = `${username}-passwort-1`;
      const r = await server.post('/api/users', { username, password, role }, admin.cookie);
      if (r.status !== 201) throw new Error('Benutzer: ' + JSON.stringify(r.body));
      return { username, password, id: r.body.user.id, cookie: (await server.login(username, password)).cookie };
    },
    async addPasskey(user, key = new SoftKey()) {
      const options = await server.post('/api/me/passkeys/start', { password: user.password }, user.cookie);
      const r = await server.post('/api/me/passkeys/add', { passkey: key.create(options.body, url), name: 'Test' }, user.cookie);
      if (r.status !== 200) throw new Error('Passkey: ' + JSON.stringify(r.body));
      return { key, recovery: r.body.recovery };
    },
    // Bestätigung mit Passkey, wie sie „Mein Konto“ verlangt
    confirmWith: async (key, cookie) => key.get((await server.post('/api/me/passkeys/ask', {}, cookie)).body, url),
    // Kompletter Weg über den SSO-Anbieter. Liefert { cookie, message }
    async sso() {
      let r = await fetch(url + '/auth/oidc/start', { redirect: 'manual', headers: { 'Accept-Language': 'de' } });
      const state = (r.headers.getSetCookie()[0] || '').split(';')[0], to = r.headers.get('location');
      if (to.startsWith('/')) return { message: decodeURIComponent((r.headers.getSetCookie().join().match(/mdn_msg=([^;]*)/) || [])[1] || '') };
      r = await fetch(to, { redirect: 'manual' });
      r = await fetch(r.headers.get('location'), { redirect: 'manual', headers: { cookie: state, 'Accept-Language': 'de' } });
      const cookies = r.headers.getSetCookie();
      return {
        cookie: cookies.find(c => /^mdn_session=[^;]/.test(c))?.split(';')[0],
        message: decodeURIComponent((cookies.join().match(/mdn_msg=([^;]*)/) || [])[1] || ''),
      };
    },
  };
  return server;
}

const codeFor = secret => totp.codeAt(secret, Math.floor(Date.now() / 1000 / totp.STEP));

// ---------- Passkey-Gerät in Software ----------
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
  // alg: -7 ES256, -8 Ed25519, -257 RS256 · counts: false wie bei synchronisierten Passkeys, die keine Anmeldungen mitzählen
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
  // flags: 1 = Gerät berührt, 4 = Person überprüft (Fingerabdruck, PIN …)
  get(options, origin, { flags = 5, challenge = options.challenge, broken = false } = {}) {
    if (this.counts) this.count++;
    const data = this.authData(options.rpId, flags), client = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false }));
    const sig = crypto.sign(this.alg === -8 ? null : 'sha256', Buffer.concat([data, sha256(client)]), this.pair.privateKey);
    if (broken) sig[sig.length - 3] ^= 1;
    return { id: b64(this.id), clientDataJSON: b64(client), authenticatorData: b64(data), signature: b64(sig), userHandle: this.userHandle };
  }
}

// ---------- SSO-Anbieter zum Testen: prüft Client-ID, Secret und PKCE ----------
async function startIdp({ clientId = 'mdnotes', secret = 'geheim-123', claims = {}, issuer } = {}) {
  const port = await freePort(), url = `http://localhost:${port}`, codes = new Map();
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const idp = { url, clientId, secret, claims, issuer: issuer || url, secretsSeen: [] };
  const srv = http.createServer(async (req, res) => {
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
  }).listen(port);
  srv.unref();
  cleanup.push(() => srv.close());
  return idp;
}

module.exports = { startServer, startIdp, SoftKey, codeFor, tempDir, sleep, until, newKey, APP };
