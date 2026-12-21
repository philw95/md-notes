// MD Notes – Benutzer, Sessions und Login (Passwort + OIDC)
// Keine externen Abhängigkeiten.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const net = require('net');
const totp = require('./totp');
const vaultLib = require('./vault');

const env = process.env;
const DATA_DIR = path.resolve(env.DATA_DIR || path.join(__dirname, 'data'));
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
// Tippfehler in SESSION_DAYS dürfen keine Sitzungen ohne Ablaufdatum ergeben
const SESSION_DAYS = (d => (d > 0 && d <= 3650 ? d : 30))(parseFloat(env.SESSION_DAYS || '30'));
const COOKIE = 'mdn_session';
const ROLES = ['admin', 'editor', 'viewer'];
const bool = (v, d) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(v));

const OIDC = {
  issuer: (env.OIDC_ISSUER || '').replace(/\/+$/, ''),
  clientId: env.OIDC_CLIENT_ID || '',
  clientSecret: env.OIDC_CLIENT_SECRET || '',
  scopes: env.OIDC_SCOPES || 'openid profile email',
  name: env.OIDC_NAME || 'SSO',
  usernameClaim: env.OIDC_USERNAME_CLAIM || 'preferred_username',
  groupsClaim: env.OIDC_GROUPS_CLAIM || 'groups',
  adminGroup: env.OIDC_ADMIN_GROUP || '',
  allowedGroups: (env.OIDC_ALLOWED_GROUPS || '').split(',').map(s => s.trim()).filter(Boolean),
  defaultRole: ROLES.includes(env.OIDC_DEFAULT_ROLE) ? env.OIDC_DEFAULT_ROLE : 'editor',
  autoCreate: bool(env.OIDC_AUTO_CREATE, true),
  autoRedirect: bool(env.OIDC_AUTO_REDIRECT, false),
  get enabled() { return !!(this.issuer && this.clientId); },
};
const PASSWORD_LOGIN = bool(env.PASSWORD_LOGIN, true);
const TOTP_ISSUER = (env.TOTP_ISSUER || 'MD Notes').replace(/[:\r\n]/g, ' ').trim() || 'MD Notes';   // Name in der Authenticator-App
const BASE_URL = (env.BASE_URL || '').replace(/\/+$/, '');

// Eingaben aus Anfragen: nur echte Texte/Zahlen, alles andere (Objekte, Listen …) zählt als leer
const str = v => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// ---------- Speicher ----------

let db = { users: [] };
let sessions = {}; // sha256(sid) -> { uid, exp, created }

async function writeJson(file, data) {
  const tmp = file + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  await fsp.rename(tmp, file);
}
let saveUsersP = Promise.resolve();
const saveUsers = () => (saveUsersP = saveUsersP.then(() => writeJson(USERS_FILE, db)).catch(e => console.error('users.json:', e.message)));
let sessTimer = null;
const saveSessions = () => { clearTimeout(sessTimer); sessTimer = setTimeout(() => writeJson(SESSIONS_FILE, sessions).catch(() => {}), 500); };

// Beim Beenden: noch nicht geschriebene Anmeldungen und Benutzerdaten sichern
async function flush() {
  if (sessTimer) { clearTimeout(sessTimer); sessTimer = null; await writeJson(SESSIONS_FILE, sessions).catch(e => console.error('sessions.json:', e.message)); }
  await saveUsersP;
}

async function init() {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  // Nur eine FEHLENDE Datei bedeutet „noch keine Benutzer“. Ist sie beschädigt oder nicht lesbar, startet der Server nicht –
  // sonst stünde die Ersteinrichtung offen und der nächste Besucher könnte sich zum Administrator machen.
  try {
    db = JSON.parse(await fsp.readFile(USERS_FILE, 'utf8'));
    if (!db || !Array.isArray(db.users)) throw new Error('unerwarteter Inhalt');
  } catch (e) {
    if (e.code !== 'ENOENT') {
      console.error(`\nFEHLER: ${USERS_FILE} kann nicht gelesen werden (${e.code || e.message}).\nMD Notes startet nicht, damit niemand die Ersteinrichtung übernehmen kann. Stell die Datei aus einem Backup wieder her.\n`);
      process.exit(1);
    }
    db = { users: [] };
  }
  await openVault();
  try { sessions = JSON.parse(await fsp.readFile(SESSIONS_FILE, 'utf8')); } catch { sessions = {}; }
  const now = Date.now();
  for (const [k, s] of Object.entries(sessions)) if (s.exp < now) delete sessions[k];

  // Ersten Admin aus Umgebungsvariablen anlegen (ADMIN_USER/ADMIN_PASS oder alt: AUTH_USER/AUTH_PASS)
  const u = env.ADMIN_USER || env.AUTH_USER, p = env.ADMIN_PASS || env.AUTH_PASS;
  if (!db.users.length && u && p) {
    if (/^(bitte-aendern|changeme|geheim|password|passwort|adminadmin)$/i.test(p) && env.NODE_ENV === 'production') {
      console.error('\nFEHLER: ADMIN_PASS ist noch ein Beispielwert. Trag ein eigenes Passwort ein – sonst könnte sich jeder als Administrator anmelden.\n');
      process.exit(1);
    }
    await createUser({ username: u, name: u, role: 'admin', password: p });
    console.log(`Administrator „${u}“ wurde angelegt.`);
  }
  if (OIDC.enabled) console.log(`OIDC-Login aktiv (${OIDC.issuer}).`);
  if (!db.users.length) console.log('Noch keine Benutzer – beim ersten Aufruf wird ein Administrator angelegt.');
}

// ---------- 2FA-Schlüssel verschlüsselt speichern ----------

let vault = null, unreadable = 0;   // unreadable: Konten, deren Eintrag nicht zum Schlüssel passt
async function openVault() {
  const has = db.users.some(u => u.totp && String(u.totp.secret).startsWith('enc1:'));
  // Bei reinem SSO-Betrieb gibt es keine 2FA in MD Notes – dann geht es auch ohne Schlüssel
  try { vault = vaultLib.open({ env, required: PASSWORD_LOGIN, hasEncrypted: has }); }
  catch (e) {
    if (!(e instanceof vaultLib.VaultError)) throw e;
    console.error(`\nFEHLER: ${e.message}\n`);
    process.exit(1);
  }
  // Der Schlüssel wird ab hier nur noch im Speicher gebraucht – Unterprogramme wie git sollen ihn nicht erben
  delete env.SECRET_KEY; delete env.SECRET_KEY_OLD;
  // Vorhandene Einträge umstellen: Klartext → verschlüsselt, alter Schlüssel (SECRET_KEY_OLD) → aktueller
  let moved = 0;
  for (const u of db.users) {
    if (!u.totp || !vault.ready || vault.isCurrent(u.totp.secret)) continue;
    let plain;
    try { plain = secretOf(u); } catch { unreadable++; continue; }
    const sealed = vault.seal(plain, u.id);
    if (vault.unseal(sealed, u.id) !== plain) throw new Error('Verschlüsselung fehlgeschlagen');   // nie ungeprüft ersetzen
    u.totp.secret = sealed; moved++;
  }
  if (moved) { await writeJson(USERS_FILE, db); console.log(`2FA-Schlüssel von ${moved} Benutzer(n) verschlüsselt.`); }
  if (unreadable) console.error(`FEHLER: Die 2FA-Schlüssel von ${unreadable} Benutzer(n) passen nicht zum eingetragenen SECRET_KEY.\n`
    + '  Trag den bisherigen Schlüssel ein. Bis dahin gelten für diese Konten nur Wiederherstellungscodes. Ist er verloren: README, „2FA-Schlüssel verschlüsseln“.');
}
const secretOf = u => (vault.isSealed(u.totp.secret) ? vault.unseal(u.totp.secret, u.id) : u.totp.secret);
// Ohne Schlüssel (nur bei PASSWORD_LOGIN=false möglich) nichts einrichten – im Klartext wird nie gespeichert
function needVault() {
  if (!vault.ready) throw new HttpError(503, 'Die Zwei-Faktor-Anmeldung kann nicht eingerichtet werden, weil auf dem Server SECRET_KEY fehlt.');
}

// ---------- Passwörter ----------

// scrypt mit den von OWASP empfohlenen Mindestwerten (16 MB, 5 Durchgänge). Die Werte stehen in jedem Hash,
// ältere Hashes bleiben also lesbar und werden beim nächsten Login erneuert.
const COST = { N: 16384, r: 8, p: 5 };
const scrypt = (pw, salt, len, opts) => new Promise((resolve, reject) =>
  crypto.scrypt(pw, salt, len, opts, (err, key) => err ? reject(err) : resolve(key)));

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, 64, COST);
  return `scrypt$${COST.N}$${COST.r}$${COST.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}
// Aufwand eines gespeicherten Hashes, gemessen in Durchgängen mit den aktuellen Werten
const roundsOf = stored => { const [, N, r, p] = stored.split('$'); return (N * r * p) / (COST.N * COST.r); };

async function verifyPassword(pw, stored) {
  const parts = (stored || '').split('$');
  if (parts[0] !== 'scrypt' || parts.length !== 6) return false;
  try {
    const [, N, r, p, salt, hash] = parts;
    const expected = Buffer.from(hash, 'base64'), saltBuf = Buffer.from(salt, 'base64');
    const ok = crypto.timingSafeEqual(await scrypt(pw, saltBuf, expected.length, { N: +N, r: +r, p: +p }), expected);
    // Bei älteren Hashes die restlichen Durchgänge nachholen – sonst verrät die schnellere Antwort, dass es das Konto gibt
    const rest = Math.round(COST.p - roundsOf(stored));
    if (!ok && rest > 0) await scrypt(pw, saltBuf, 64, { ...COST, p: rest });
    return ok;
  } catch { return false; }
}
// Passwort eines Kontos prüfen; mit `renew` wird ein älterer Hash dabei durch einen stärkeren ersetzt.
// Hat sich das Passwort während der Prüfung geändert, zählt das neue.
async function checkPassword(user, pw, renew = false) {
  for (;;) {
    const stored = user.passwordHash;
    if (!(await verifyPassword(pw, stored))) return false;
    const fresh = renew && roundsOf(stored) < COST.p ? await hashPassword(pw) : stored;
    if (user.passwordHash !== stored) continue;
    if (fresh !== stored) { user.passwordHash = fresh; await saveUsers(); }
    return true;
  }
}
// Dummy-Hash, damit unbekannte Benutzer gleich lange brauchen wie falsche Passwörter
const dummyHash = hashPassword(crypto.randomBytes(8).toString('hex'));

// Höchstens zwei Passwort-Prüfungen gleichzeitig, der Rest wartet: So greift die Sperre nach Fehlversuchen auch bei
// vielen gleichzeitigen Anfragen, und das Speichern von Notizen wird nicht ausgebremst.
let checking = 0;
const waiting = [];
async function inTurn(fn) {
  if (checking < 2) checking++;
  else {
    if (waiting.length >= 200) throw new HttpError(503, 'Gerade laufen zu viele Anmeldungen. Bitte gleich noch einmal versuchen.');
    await new Promise(resolve => waiting.push(resolve));
  }
  try { return await fn(); }
  finally { const next = waiting.shift(); if (next) next(); else checking--; }
}

function checkPasswordRules(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw new HttpError(400, 'Das Passwort muss mindestens 8 Zeichen haben.');
}

// ---------- Benutzer ----------

const publicUser = u => u && ({
  id: u.id, username: u.username, name: u.name || u.username, email: u.email || '', role: u.role,
  sso: !!u.oidc, hasPassword: !!u.passwordHash, disabled: !!u.disabled, created: u.created, lastLogin: u.lastLogin || null,
  prefs: u.prefs || {},
  // nur der Status – Schlüssel und Wiederherstellungscodes verlassen den Server nie über diese Schnittstelle
  totp: !!u.totp, recoveryLeft: u.totp ? u.totp.recovery.length : 0,
});
// Namen landen in Git, in „zuletzt bearbeitet“ und bei der Live-Anzeige: keine Steuerzeichen
const cleanName = s => str(s).replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
const cleanEmail = s => str(s).replace(/[\x00-\x20\x7f<>]/g, '').slice(0, 200);
// Heißt schon ein anderes Konto so? (Anzeigename oder Benutzername)
const plainName = s => String(s || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const nameTaken = (name, self) => db.users.some(u => u !== self && [u.name, u.username].some(x => plainName(x) === plainName(name)));
const findUser = id => db.users.find(u => u.id === id);
const byName = name => db.users.find(u => u.username.toLowerCase() === String(name).toLowerCase());
const admins = () => db.users.filter(u => u.role === 'admin' && !u.disabled);

function cleanUsername(s) {
  s = str(s).trim().replace(/\s+/g, '.').replace(/[^\p{L}\p{N}._@-]/gu, '');
  if (!s || s.length > 64) throw new HttpError(400, 'Ungültiger Benutzername (Buchstaben, Zahlen, . _ - @).');
  return s;
}

async function createUser({ username, name, email, role, password, oidc, onlyFirst }) {
  username = cleanUsername(username);
  name = cleanName(name); email = cleanEmail(email);
  if (byName(username)) throw new HttpError(409, 'Benutzername ist bereits vergeben.');
  if (!ROLES.includes(role)) throw new HttpError(400, 'Ungültige Rolle.');
  if (password) checkPasswordRules(password);
  const passwordHash = password ? await hashPassword(password) : null;
  // Während des Hashens kann dieselbe Anfrage parallel gelaufen sein → direkt vor dem Eintragen nochmals prüfen
  if (byName(username)) throw new HttpError(409, 'Benutzername ist bereits vergeben.');
  if (onlyFirst && db.users.length) throw new HttpError(403, 'Die Einrichtung ist bereits abgeschlossen.');
  const user = {
    id: crypto.randomUUID(), username, name: name || username, email,
    role, passwordHash, totp: null, oidc: oidc || null, created: Date.now(), lastLogin: null,
  };
  db.users.push(user);
  await saveUsers();
  return user;
}

function dropSessionsOf(uid, exceptKey) {
  for (const [k, s] of Object.entries(sessions)) if (s.uid === uid && k !== exceptKey) delete sessions[k];
  saveSessions();
}

// ---------- Sessions ----------

const sha = s => crypto.createHash('sha256').update(s).digest('hex');

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch {}   // kaputte Kodierung ignorieren
  }
  return out;
}
// Läuft DIESE Anfrage über HTTPS? (direkt oder hinter einem Reverse-Proxy)
// Bewusst nicht aus BASE_URL abgeleitet: Wer den Server zusätzlich per http://IP:3000 aufruft,
// würde sonst ein „Secure“-Cookie bekommen, das der Browser verwirft – und bliebe im Login hängen.
function isHttps(req) {
  if (env.COOKIE_SECURE) return bool(env.COOKIE_SECURE, false);
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (proto) return proto === 'https';
  if (/(^|;)\s*proto=https/i.test(req.headers.forwarded || '')) return true;
  return !!req.socket.encrypted;
}
function requestOrigin(req) {
  const proto = isHttps(req) ? 'https' : 'http';
  const host = (req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
  return `${proto}://${host}`;
}
function cookieStr(req, name, value, maxAgeSec) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${isHttps(req) ? '; Secure' : ''}`;
}
function addCookie(res, c) {
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', prev ? [].concat(prev, c) : c);
}

// via: wie die Anmeldung zustande kam – 'totp' (Passwort + zweiter Faktor) oder 'sso'
function startSession(req, res, user, via) {
  if (via !== 'totp' && via !== 'sso') throw new Error('startSession ohne Anmeldeart');
  const sid = crypto.randomBytes(32).toString('base64url');
  sessions[sha(sid)] = { uid: user.id, exp: Date.now() + SESSION_DAYS * 864e5, created: Date.now(), via };
  user.lastLogin = Date.now();
  saveUsers(); saveSessions();
  addCookie(res, cookieStr(req, COOKIE, sid, Math.round(SESSION_DAYS * 86400)));
}

function getUser(req) {
  const sid = parseCookies(req)[COOKIE];
  if (!sid) return null;
  const key = sha(sid);
  const s = sessions[key];
  if (!s) return null;
  if (s.exp < Date.now()) { delete sessions[key]; saveSessions(); return null; }
  const u = findUser(s.uid);
  if (!u || u.disabled) return null;
  // Sitzungen aus der Zeit vor der 2FA-Pflicht gelten nicht mehr (außer bei reinen SSO-Konten): einmal neu anmelden
  if (!s.via && !(u.oidc && !u.passwordHash)) { delete sessions[key]; saveSessions(); return null; }
  // gleitende Laufzeit: einmal pro Tag verlängern. SSO-Sitzungen enden dagegen fest, damit der Anbieter regelmäßig neu
  // entscheidet, ob die Person noch hinein darf.
  if (s.via === 'totp' && s.exp - Date.now() < (SESSION_DAYS - 1) * 864e5) { s.exp = Date.now() + SESSION_DAYS * 864e5; saveSessions(); }
  req.sessionKey = key;
  return u;
}

// ---------- Schutz gegen Durchprobieren ----------

const fails = new Map(); // key -> { n, until }
// Die echte Client-Adresse: X-Forwarded-For nur glauben, wenn die Anfrage von einem Proxy im eigenen Netz kommt
// (localhost, Docker-/LAN-Adressen) oder TRUST_PROXY gesetzt ist – sonst könnte jeder die Fehlversuch-Bremse umgehen.
// Genommen wird der letzte Eintrag: den hat der eigene Proxy angehängt, frühere kann der Client selbst mitschicken.
const PRIVATE_NET = /^(::1|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|fc|fd|::ffff:(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.))/i;
function clientIp(req) {
  const remote = req.socket.remoteAddress || '';
  const trust = env.TRUST_PROXY ? bool(env.TRUST_PROXY, false) : PRIVATE_NET.test(remote);
  const xff = trust ? (req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean) : [];
  return netOf(xff.length ? xff[xff.length - 1] : remote);
}
// IPv6: Ein Anschluss hat Milliarden Adressen, gezählt wird deshalb je /64-Netz
function netOf(ip) {
  ip = ip.replace(/^::ffff:(?=\d+\.)/i, '');
  if (!net.isIPv6(ip)) return ip.slice(0, 64);
  const [a, b = ''] = ip.split('%')[0].split('::');
  const left = a ? a.split(':') : [], right = b ? b.split(':') : [];
  const all = ip.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return all.slice(0, 4).map(x => parseInt(x, 16).toString(16)).join(':') + '::/64';
}
function checkThrottle(key) {
  const f = fails.get(key);
  if (f && f.until > Date.now()) throw new HttpError(429, `Zu viele Fehlversuche. Bitte in ${Math.ceil((f.until - Date.now()) / 1000)} s erneut versuchen.`);
}
function noteFail(key) {
  if (fails.size > 20000) {   // nicht unbegrenzt wachsen lassen (viele verschiedene Namen/Adressen)
    const now = Date.now();
    for (const [k, v] of fails) if (v.until < now) fails.delete(k);
    if (fails.size > 20000) for (const k of [...fails.keys()]) if (!k.startsWith('2fa:')) fails.delete(k);   // die 2FA-Bremse bleibt bestehen
  }
  const f = fails.get(key) || { n: 0, until: 0 };
  f.n++;
  if (f.n >= 5) { f.until = Date.now() + Math.min(15 * 60e3, 30e3 * 2 ** (f.n - 5)); }
  fails.set(key, f);
}

// Angemeldeter Benutzer bestätigt sein Passwort (Passwort ändern, neues 2FA-Gerät) – mit derselben Sperre wie beim Login
const confirmPassword = (user, pw, message) => inTurn(async () => {
  const key = 'konto:' + user.id;   // eigener Zähler: Fremde können ihn über die Login-Seite nicht auslösen
  checkThrottle(key);
  if (!(await checkPassword(user, pw))) { noteFail(key); throw new HttpError(400, message); }
  fails.delete(key);
});

// Bekanntes Gerät: Nach einer vollständigen Anmeldung merkt sich der Browser ein signiertes Merkmal. Damit zählt er seine
// Fehlversuche für sich – sonst könnte jeder Fremde mit falschen Passwörtern ein Konto dauerhaft sperren.
// Es ersetzt weder Passwort noch Code.
const DEVICE = 'mdn_device';
const deviceMac = (uid, id) => vault.mac(`device:${uid}:${id}`);
function rememberDevice(req, res, user) {
  if (!vault.ready || knownDevice(req, user)) return;
  const id = crypto.randomBytes(16).toString('base64url');
  addCookie(res, cookieStr(req, DEVICE, `${id}.${deviceMac(user.id, id)}`, 365 * 86400).replace('Path=/;', 'Path=/auth/;'));
}
function knownDevice(req, user) {
  const [id, mac] = (parseCookies(req)[DEVICE] || '').split('.');
  if (!user || !id || !mac || !vault.ready) return null;
  const want = Buffer.from(deviceMac(user.id, id)), got = Buffer.from(mac);
  return want.length === got.length && crypto.timingSafeEqual(want, got) ? id : null;
}

// ---------- Zwei-Faktor-Anmeldung (Pflicht bei Anmeldung mit Passwort) ----------
// Nach dem richtigen Passwort gibt es noch keine Sitzung, sondern nur ein kurzlebiges Ticket für den zweiten Schritt.

const TICKET_MS = 10 * 60e3, TICKET_TRIES = 5;
const tickets = new Map(); // sha256(Ticket) -> { uid, kind: 'code' | 'setup' | 'change', pw, secret, sess, tries, exp }

function newTicket(user, kind, extra = {}) {
  const now = Date.now();
  for (const [k, t] of tickets) if (t.exp < now) tickets.delete(k);
  while (tickets.size > 5000) tickets.delete(tickets.keys().next().value);
  const token = crypto.randomBytes(32).toString('base64url');
  tickets.set(sha(token), { uid: user.id, kind, pw: user.passwordHash, tries: 0, exp: now + TICKET_MS, ...extra });
  return token;
}
function useTicket(token, kinds) {
  const key = sha(str(token)), t = tickets.get(key);
  const user = t && findUser(t.uid);
  // ungültig auch dann, wenn das Konto inzwischen deaktiviert oder das Passwort geändert wurde
  if (!t || !kinds.includes(t.kind) || t.exp < Date.now() || !user || user.disabled || user.passwordHash !== t.pw) {
    tickets.delete(key);
    throw new HttpError(410, 'Dieser Schritt ist abgelaufen. Bitte melde dich noch einmal an.');
  }
  return { t, user, drop: () => tickets.delete(key) };
}
function dropTicketsOf(uid) { for (const [k, t] of tickets) if (t.uid === uid) tickets.delete(k); }

const setupInfo = (user, secret) => ({ secret, uri: totp.uri(secret, user.username, TOTP_ISSUER), issuer: TOTP_ISSUER, account: user.username });

// Zweiten Faktor prüfen: Code aus der App oder ein Wiederherstellungscode. Gebremst wird je Konto – auch über
// mehrere Anmeldungen hinweg, damit niemand mit bekanntem Passwort die sechs Ziffern durchprobieren kann.
function checkSecond(user, input) {
  const key = '2fa:' + user.id;
  checkThrottle(key);
  const code = str(input).trim(), digits = code.replace(/\s/g, '');
  if (!code) throw new HttpError(400, 'Bitte gib den Code ein.');   // leeres Feld ist kein Fehlversuch
  if (/^\d{6}$/.test(digits)) {
    let secret;
    try { secret = secretOf(user); }
    catch { throw new HttpError(503, 'Codes aus der App können gerade nicht geprüft werden, weil der Schlüssel auf dem Server nicht passt. Nimm einen Wiederherstellungscode oder wende dich an den Administrator.'); }
    const step = totp.verify(secret, digits, user.totp.last || 0);
    if (step !== null) { user.totp.last = step; fails.delete(key); return 'app'; }
  }
  if (totp.looksLikeRecovery(code)) {
    const i = user.totp.recovery.indexOf(totp.hashRec(code));
    if (i >= 0) { user.totp.recovery.splice(i, 1); fails.delete(key); return 'recovery'; }   // verbraucht
  }
  noteFail(key);
  throw new HttpError(400, /^\d{6}$/.test(digits) ? 'Der Code stimmt nicht oder wurde schon benutzt. Nimm den nächsten Code aus der App.' : 'Der Code stimmt nicht.');
}
// Erster Code zu einem neuen Schlüssel: Erst wenn er passt, wird die 2FA aktiv
function confirmSecret(user, secret, input) {
  needVault();
  const key = '2fa:' + user.id;
  checkThrottle(key);
  const code = str(input).replace(/\s/g, '');
  if (!code) throw new HttpError(400, 'Bitte gib den Code ein.');
  const step = totp.verify(secret, code);
  if (step === null) {
    noteFail(key);
    const off = totp.drift(secret, code);
    if (off !== null) throw new HttpError(400, `Der Code passt, aber die Uhren gehen um etwa ${Math.round(Math.abs(off) / 60 * 10) / 10} Minuten auseinander. Stell auf dem Handy (und dem Server) die automatische Uhrzeit ein.`);
    throw new HttpError(400, 'Der Code stimmt nicht. Nimm den Code, den die App gerade für MD Notes anzeigt.');
  }
  fails.delete(key);
  const rec = totp.newRecovery();
  user.totp = { secret: vault.seal(secret, user.id), last: step, recovery: rec.hashes, since: Date.now() };
  return rec.codes;
}
function clearTotp(user, reason) {
  user.totp = null;
  fails.delete('2fa:' + user.id);
  dropTicketsOf(user.id);
  dropSessionsOf(user.id);
  console.log(`2FA von „${user.username}“ zurückgesetzt (${reason}). Beim nächsten Login wird sie neu eingerichtet.`);
}
// Notausgang für den Server-Betreiber (z. B. einziger Administrator hat Handy und Codes verloren):
// Datei „reset-2fa“ mit dem Benutzernamen im Daten-Ordner anlegen. Sie wird beim nächsten Login gelesen und gelöscht.
const RESET_FILE = path.join(DATA_DIR, 'reset-2fa');
async function applyResetFile() {
  let names;
  try { names = await fsp.readFile(RESET_FILE, 'utf8'); } catch { return; }
  // erst löschen, dann anwenden – sonst würde die 2FA bei jedem Login erneut zurückgesetzt
  try { await fsp.unlink(RESET_FILE); } catch (e) { console.error(`reset-2fa wurde ignoriert, weil die Datei nicht gelöscht werden kann: ${e.message}`); return; }
  for (const n of names.split(/\r?\n/).map(x => x.trim()).filter(Boolean)) {
    const u = byName(n);
    if (u) clearTotp(u, 'Datei reset-2fa'); else console.error(`reset-2fa: Benutzer „${n}“ gibt es nicht.`);
  }
  await saveUsers();
}

// ---------- OIDC ----------

let discovery = null, discoveryAt = 0, jwks = null, jwksAt = 0;
const pending = new Map(); // state -> { verifier, nonce, next, exp }

async function getDiscovery() {
  if (discovery && Date.now() - discoveryAt < 3600e3) return discovery;
  const r = await fetch(OIDC.issuer + '/.well-known/openid-configuration');
  if (!r.ok) throw new Error('OIDC-Discovery fehlgeschlagen: HTTP ' + r.status);
  discovery = await r.json(); discoveryAt = Date.now();
  return discovery;
}
async function getJwks(force) {
  if (jwks && !force && Date.now() - jwksAt < 3600e3) return jwks;
  const d = await getDiscovery();
  const r = await fetch(d.jwks_uri);
  if (!r.ok) throw new Error('JWKS konnte nicht geladen werden');
  jwks = (await r.json()).keys || []; jwksAt = Date.now();
  return jwks;
}

function baseUrl(req) {
  return BASE_URL || requestOrigin(req);
}
const redirectUri = req => env.OIDC_REDIRECT_URI || baseUrl(req) + '/auth/oidc/callback';

async function verifyIdToken(idToken, nonce) {
  const parts = String(idToken).split('.');
  if (parts.length !== 3) throw new Error('Ungültiges ID-Token');
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
  const data = Buffer.from(parts[0] + '.' + parts[1]);
  const sig = Buffer.from(parts[2], 'base64url');
  const alg = header.alg;
  let ok = false;
  if (/^HS(256|384|512)$/.test(alg)) {
    if (!OIDC.clientSecret) throw new Error('HS-signierte ID-Tokens brauchen ein Client-Secret');
    const mac = crypto.createHmac('sha' + alg.slice(2), OIDC.clientSecret).update(data).digest();
    ok = mac.length === sig.length && crypto.timingSafeEqual(mac, sig);
  } else {
    if (!/^(RS|PS|ES)(256|384|512)$|^EdDSA$/.test(alg)) throw new Error('Nicht unterstützter Signatur-Algorithmus: ' + alg);
    const check = keys => {
      const jwk = keys.find(k => (!header.kid || k.kid === header.kid) && (!k.use || k.use === 'sig'));
      if (!jwk) return null;
      const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
      const hash = { 256: 'sha256', 384: 'sha384', 512: 'sha512' }[alg.slice(2)];
      if (/^RS/.test(alg)) return crypto.verify(hash, data, key, sig);
      if (/^PS/.test(alg)) return crypto.verify(hash, data, { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: +alg.slice(2) / 8 }, sig);
      if (/^ES/.test(alg)) return crypto.verify(hash, data, { key, dsaEncoding: 'ieee-p1363' }, sig);
      return crypto.verify(null, data, key, sig);
    };
    let r = check(await getJwks());
    // Schlüssel fehlt oder passt nicht (z. B. Schlüsseltausch beim Anbieter) → Schlüssel einmal neu laden
    if (r !== true) r = check(await getJwks(true));
    if (r === null) throw new Error('Kein passender Schlüssel für das ID-Token');
    ok = r;
  }
  if (!ok) throw new Error('Signatur des ID-Tokens ist ungültig');
  const d = await getDiscovery();
  const now = Date.now() / 1000;
  if (claims.iss !== d.issuer) throw new Error('Falscher Aussteller (iss) im ID-Token');
  const aud = [].concat(claims.aud);
  if (!aud.includes(OIDC.clientId)) throw new Error('ID-Token ist nicht für diese Anwendung (aud)');
  if (aud.length > 1 && claims.azp && claims.azp !== OIDC.clientId) throw new Error('Falscher azp im ID-Token');
  if (typeof claims.exp !== 'number' || claims.exp < now - 60) throw new Error('ID-Token ist abgelaufen');
  if (claims.nonce !== nonce) throw new Error('Nonce stimmt nicht überein');
  return claims;
}

function groupsOf(claims) {
  let g = OIDC.groupsClaim.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), claims);
  if (typeof g === 'string') g = g.split(/[,\s]+/);
  return Array.isArray(g) ? g.map(String) : [];
}

async function oidcUser(claims) {
  const groups = groupsOf(claims);
  if (OIDC.allowedGroups.length && !groups.some(g => OIDC.allowedGroups.includes(g)))
    throw new HttpError(403, 'Dein Konto ist für MD Notes nicht freigeschaltet (fehlende Gruppe).');
  const iss = claims.iss, sub = String(claims.sub);
  let user = db.users.find(u => u.oidc && u.oidc.iss === iss && u.oidc.sub === sub);
  if (!user && claims.email && claims.email_verified === true) {
    // vorhandenes Konto (vom Admin angelegt) über bestätigte E-Mail verknüpfen
    // nur E-Mails, die ein Administrator eingetragen hat – sonst könnte jemand die Adresse eines Kollegen in sein
    // eigenes Konto schreiben und dessen ersten SSO-Login auf sich umleiten
    user = db.users.find(u => !u.oidc && u.email && !u.emailBySelf && u.email.toLowerCase() === String(claims.email).toLowerCase());
    if (user) user.oidc = { iss, sub };
  }
  if (!user) {
    if (!OIDC.autoCreate) throw new HttpError(403, 'Für dieses Konto gibt es keinen Benutzer in MD Notes. Bitte einen Administrator fragen.');
    let base;
    try { base = cleanUsername(claims[OIDC.usernameClaim] || claims.preferred_username || (claims.email || '').split('@')[0] || sub); }
    catch { base = 'user-' + sub.slice(0, 8); }
    let name = base, i = 2;
    while (byName(name)) name = `${base}${i++}`;
    const first = !db.users.length;
    user = await createUser({
      username: name, name: claims.name || name, email: claims.email || '',
      role: first ? 'admin' : (OIDC.adminGroup && groups.includes(OIDC.adminGroup) ? 'admin' : OIDC.defaultRole),
      oidc: { iss, sub },
    });
    if (user.email && claims.email_verified !== true) user.emailBySelf = true;   // unbestätigt → nie zum Verknüpfen verwenden
  }
  if (user.disabled) throw new HttpError(403, 'Dieses Konto ist deaktiviert.');
  if (cleanName(claims.name)) user.name = cleanName(claims.name);
  if (cleanEmail(claims.email) && !user.email) { user.email = cleanEmail(claims.email); if (claims.email_verified !== true) user.emailBySelf = true; }
  if (OIDC.adminGroup) {
    if (groups.includes(OIDC.adminGroup)) user.role = 'admin';
    else if (user.role === 'admin' && admins().length > 1) user.role = OIDC.defaultRole;
  }
  await saveUsers();
  return user;
}

// ---------- HTTP ----------

async function readJson(req) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 64 * 1024) throw new HttpError(413, 'Zu groß'); chunks.push(c); }
  let body;
  try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; }
  catch { throw new HttpError(400, 'Ungültiges JSON'); }
  if (!body || typeof body !== 'object') throw new HttpError(400, 'Ungültiges JSON');
  return body;
}
function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function redirect(res, to) { res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' }); res.end(); }
// Nur Pfade auf dieser Seite: „/…“, aber nicht „//…“ oder „/\…“ (Browser machen daraus eine fremde Adresse) und ohne Steuerzeichen
const safeNext = n => (typeof n === 'string' && n.length <= 2000 && /^\/(?![\/\\])[^\\\s]*$/.test(n) ? n : '/');

// Meldung für die Login-Seite: in einem kurzlebigen Cookie statt in der Adresse – sonst könnte jeder mit einem
// präparierten Link beliebigen Text auf der echten Login-Seite anzeigen
function loginError(res, msg) {
  addCookie(res, `mdn_msg=${encodeURIComponent(String(msg).slice(0, 300))}; Path=/login; SameSite=Lax; Max-Age=60`);
  redirect(res, '/login?error=1');
}

// Öffentliche Routen: /login, /auth/*. Gibt true zurück, wenn behandelt.
async function handlePublic(req, res, url, serveStatic) {
  const p = url.pathname, m = req.method;

  if (p === '/login' && m === 'GET') {
    if (getUser(req)) return redirect(res, safeNext(url.searchParams.get('next'))), true;
    if (OIDC.enabled && OIDC.autoRedirect && db.users.length && !url.searchParams.has('error') && !url.searchParams.has('local')) {
      return redirect(res, '/auth/oidc/start?next=' + encodeURIComponent(safeNext(url.searchParams.get('next')))), true;
    }
    await serveStatic('login.html');
    return true;
  }

  if (p === '/auth/config' && m === 'GET') {
    json(res, 200, { setup: db.users.length === 0, password: PASSWORD_LOGIN || db.users.length === 0, oidc: OIDC.enabled ? { name: OIDC.name } : null,
      baseUrl: BASE_URL || null, origin: requestOrigin(req) });
    return true;
  }

  // Ersteinrichtung: erster Administrator
  if (p === '/auth/setup' && m === 'POST') {
    if (db.users.length) throw new HttpError(403, 'Die Einrichtung ist bereits abgeschlossen.');
    needVault();
    const b = await readJson(req);
    const user = await createUser({ username: b.username, name: b.name, password: b.password, role: 'admin', onlyFirst: true });
    const secret = totp.newSecret();
    json(res, 200, { step: 'setup', token: newTicket(user, 'setup', { secret }), ...setupInfo(user, secret) });
    return true;
  }

  if (p === '/auth/login' && m === 'POST') {
    if (!PASSWORD_LOGIN && db.users.length) throw new HttpError(403, 'Anmeldung mit Passwort ist deaktiviert.');
    const b = await readJson(req);
    const name = str(b.username).trim().slice(0, 100), dev = knownDevice(req, byName(name));
    const keys = dev ? ['geraet:' + dev] : ['ip:' + clientIp(req), 'u:' + name.toLowerCase()];
    keys.forEach(checkThrottle);
    const user = await inTurn(async () => {
      keys.forEach(checkThrottle);
      const u = byName(name);
      const ok = u?.passwordHash ? await checkPassword(u, str(b.password), true) : (await verifyPassword(str(b.password), await dummyHash), false);
      if (ok) return u;
      keys.forEach(noteFail);
      throw new HttpError(401, 'Benutzername oder Passwort ist falsch.');
    });
    if (user.disabled) throw new HttpError(403, 'Dieses Konto ist deaktiviert.');
    keys.forEach(k => fails.delete(k));
    await applyResetFile();
    // Passwort stimmt – angemeldet ist man aber erst nach dem zweiten Schritt
    if (user.totp) json(res, 200, { step: 'code', token: newTicket(user, 'code'), recoveryLeft: user.totp.recovery.length });
    else {
      needVault();
      const secret = totp.newSecret();
      json(res, 200, { step: 'setup', token: newTicket(user, 'setup', { secret }), ...setupInfo(user, secret) });
    }
    return true;
  }

  // Schritt 2: Code aus der App (oder Wiederherstellungscode) bzw. Einrichtung bestätigen
  if (p === '/auth/2fa' && m === 'POST') {
    const b = await readJson(req);   // Tickets gibt es nur nach einem erlaubten ersten Schritt
    const { t, user, drop } = useTicket(b.token, ['code', 'setup']);
    if (t.kind === 'setup' ? user.totp : !user.totp) { drop(); throw new HttpError(410, 'Die 2FA dieses Kontos wurde inzwischen geändert. Bitte melde dich noch einmal an.'); }
    if (++t.tries > TICKET_TRIES) { drop(); throw new HttpError(410, 'Zu viele falsche Codes. Bitte melde dich noch einmal an.'); }
    let recovery, used;
    if (t.kind === 'setup') recovery = confirmSecret(user, t.secret, b.code);
    else used = checkSecond(user, b.code);
    drop();
    rememberDevice(req, res, user);
    startSession(req, res, user, 'totp');   // speichert auch den Benutzer (verbrauchter Code, neuer Schlüssel)
    await saveUsersP;
    json(res, 200, { ok: true, recovery, usedRecovery: used === 'recovery', recoveryLeft: user.totp.recovery.length });
    return true;
  }

  if (p === '/auth/logout' && m === 'POST') {
    getUser(req);
    if (req.sessionKey) { delete sessions[req.sessionKey]; saveSessions(); }
    addCookie(res, cookieStr(req, COOKIE, '', 0));
    json(res, 200, { ok: true });
    return true;
  }

  if (p === '/auth/oidc/start' && m === 'GET') {
    if (!OIDC.enabled) return loginError(res, 'OIDC ist nicht eingerichtet.'), true;
    try {
      const d = await getDiscovery();
      const state = crypto.randomBytes(24).toString('base64url');
      const nonce = crypto.randomBytes(24).toString('base64url');
      const verifier = crypto.randomBytes(48).toString('base64url');
      const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
      for (const [k, v] of pending) { if (v.exp >= Date.now()) break; pending.delete(k); }   // älteste zuerst
      while (pending.size > 5000) pending.delete(pending.keys().next().value);
      pending.set(state, { verifier, nonce, next: safeNext(url.searchParams.get('next')), exp: Date.now() + 10 * 60e3, redirect: redirectUri(req) });
      addCookie(res, cookieStr(req, 'mdn_oidc', state, 600));
      const q = new URLSearchParams({
        response_type: 'code', client_id: OIDC.clientId, redirect_uri: redirectUri(req), scope: OIDC.scopes,
        state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
      });
      redirect(res, d.authorization_endpoint + (d.authorization_endpoint.includes('?') ? '&' : '?') + q);
    } catch (e) {
      console.error('OIDC:', e.message);
      loginError(res, 'Der Anmeldedienst ist nicht erreichbar.');
    }
    return true;
  }

  if (p === '/auth/oidc/callback' && m === 'GET') {
    const sp = url.searchParams;
    const state = sp.get('state') || '';
    const st = pending.get(state);
    pending.delete(state);
    addCookie(res, cookieStr(req, 'mdn_oidc', '', 0));
    if (!st || st.exp < Date.now() || parseCookies(req).mdn_oidc !== state) return loginError(res, 'Die Anmeldung ist abgelaufen. Bitte erneut versuchen.'), true;
    if (sp.get('error')) return loginError(res, 'Anmeldung abgebrochen: ' + (sp.get('error_description') || sp.get('error'))), true;
    try {
      const d = await getDiscovery();
      const body = new URLSearchParams({ grant_type: 'authorization_code', code: sp.get('code') || '', redirect_uri: st.redirect, code_verifier: st.verifier });
      const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
      const methods = d.token_endpoint_auth_methods_supported || ['client_secret_basic'];
      if (!OIDC.clientSecret) body.set('client_id', OIDC.clientId);
      else if (methods.includes('client_secret_basic') || !methods.includes('client_secret_post')) {
        headers.Authorization = 'Basic ' + Buffer.from(encodeURIComponent(OIDC.clientId) + ':' + encodeURIComponent(OIDC.clientSecret)).toString('base64');
      } else { body.set('client_id', OIDC.clientId); body.set('client_secret', OIDC.clientSecret); }
      const r = await fetch(d.token_endpoint, { method: 'POST', headers, body });
      const tok = await r.json().catch(() => ({}));
      if (!r.ok || !tok.id_token) throw new Error('Token-Abruf fehlgeschlagen: ' + (tok.error_description || tok.error || 'HTTP ' + r.status));
      let claims = await verifyIdToken(tok.id_token, st.nonce);
      if (d.userinfo_endpoint && tok.access_token) {
        try {
          const ui = await fetch(d.userinfo_endpoint, { headers: { Authorization: 'Bearer ' + tok.access_token } });
          if (ui.ok) { const info = await ui.json(); if (info.sub === claims.sub) claims = { ...info, ...claims, [OIDC.groupsClaim]: claims[OIDC.groupsClaim] ?? info[OIDC.groupsClaim] }; }
        } catch {}
      }
      const user = await oidcUser(claims);
      startSession(req, res, user, 'sso');
      redirect(res, st.next);
    } catch (e) {
      console.error('OIDC:', e.message);
      loginError(res, e instanceof HttpError ? e.message : 'Anmeldung fehlgeschlagen: ' + e.message);
    }
    return true;
  }
  return false;
}

// Geschützte Benutzer-API: /api/me, /api/users
async function handleApi(req, res, url, user) {
  const p = url.pathname, m = req.method;

  if (p === '/api/me' && m === 'GET') {
    json(res, 200, { user: publicUser(user), passwordLogin: PASSWORD_LOGIN, oidc: OIDC.enabled ? { name: OIDC.name } : null });
    return true;
  }
  if (p === '/api/me' && m === 'POST') {
    const b = await readJson(req);
    const newName = cleanName(b.name);
    if (newName && newName !== user.name) {
      if (nameTaken(newName, user)) throw new HttpError(409, 'So heißt schon ein anderes Konto. Bitte wähl einen anderen Anzeigenamen.');
      user.name = newName;
    }
    if (typeof b.email === 'string' && cleanEmail(b.email) !== (user.email || '')) {
      const mail = cleanEmail(b.email);
      if (/@mdnotes\.local$/i.test(mail) || (mail && db.users.some(u => u !== user && (u.email || '').toLowerCase() === mail.toLowerCase())))
        throw new HttpError(409, 'Diese E-Mail-Adresse kann nicht verwendet werden.');
      user.email = mail;
      user.emailBySelf = true;   // selbst eingetragen → nicht für die SSO-Verknüpfung verwenden
    }
    if (b.prefs && typeof b.prefs === 'object') {
      const pr = { ...(user.prefs || {}) };
      if (typeof b.prefs.design === 'string' && /^[a-z0-9-]{1,30}$/.test(b.prefs.design)) pr.design = b.prefs.design;
      if (b.prefs.theme === 'light' || b.prefs.theme === 'dark') pr.theme = b.prefs.theme;
      if (b.prefs.layout === 'nahtlos' || b.prefs.layout === 'karten') pr.layout = b.prefs.layout;
      if (['plain', 'color', 'styled'].includes(b.prefs.editorStyle)) pr.editorStyle = b.prefs.editorStyle;
      if (['plain', 'color', 'styled'].includes(b.prefs.liveStyle)) pr.liveStyle = b.prefs.liveStyle;
      if (typeof b.prefs.privateWarn === 'boolean') pr.privateWarn = b.prefs.privateWarn;
      if (b.prefs.page === 'sanft' || b.prefs.page === 'blatt') pr.page = b.prefs.page;
      if (['schmal', 'normal', 'breit', 'voll'].includes(b.prefs.width)) pr.width = b.prefs.width;
      if (['auto', 'collapsed'].includes(b.prefs.toc)) pr.toc = b.prefs.toc;
      user.prefs = pr;
    }
    if (b.newPassword !== undefined) {
      // SSO-Konten: kein selbst gesetztes Passwort. Sonst käme man nach einer Sperre beim Anbieter weiter hinein,
      // und eine gestohlene Sitzung ließe sich in einen dauerhaften Zugang verwandeln.
      if (!user.passwordHash) throw new HttpError(403, 'Du meldest dich über SSO an. Ein Passwort kann nur ein Administrator vergeben.');
      await confirmPassword(user, str(b.currentPassword), 'Das aktuelle Passwort ist falsch.');
      checkPasswordRules(b.newPassword);
      user.passwordHash = await hashPassword(b.newPassword);
      dropSessionsOf(user.id, req.sessionKey);
    }
    await saveUsers();
    json(res, 200, { ok: true, user: publicUser(user) });
    return true;
  }

  // 2FA im eigenen Konto: neues Gerät einrichten (Passwort + bisheriger Code nötig) und neue Wiederherstellungscodes
  if (p.startsWith('/api/me/2fa/') && m === 'POST') {
    const b = await readJson(req);
    if (!user.passwordHash) throw new HttpError(400, 'Die 2FA gibt es nur bei Anmeldung mit Passwort.');
    if (p === '/api/me/2fa/start') {
      await confirmPassword(user, str(b.password), 'Das Passwort ist falsch.');
      needVault();
      if (user.totp) { try { checkSecond(user, b.code); } finally { saveUsers(); } }
      const secret = totp.newSecret();
      json(res, 200, { token: newTicket(user, 'change', { secret, sess: req.sessionKey }), ...setupInfo(user, secret) });
      return true;
    }
    if (p === '/api/me/2fa/confirm') {
      const { t, user: owner, drop } = useTicket(b.token, ['change']);
      if (owner.id !== user.id || t.sess !== req.sessionKey) throw new HttpError(410, 'Dieser Schritt ist abgelaufen. Bitte fang noch einmal an.');
      if (++t.tries > TICKET_TRIES) { drop(); throw new HttpError(410, 'Zu viele falsche Codes. Bitte fang noch einmal an.'); }
      const recovery = confirmSecret(user, t.secret, b.code);
      drop(); dropTicketsOf(user.id); dropSessionsOf(user.id, req.sessionKey);   // andere Geräte müssen sich neu anmelden
      await saveUsers();
      json(res, 200, { ok: true, recovery });
      return true;
    }
    if (p === '/api/me/2fa/recovery') {
      if (!user.totp) throw new HttpError(400, 'Für dieses Konto ist noch keine 2FA eingerichtet.');
      checkSecond(user, b.code);
      const rec = totp.newRecovery();
      user.totp.recovery = rec.hashes;
      await saveUsers();
      json(res, 200, { ok: true, recovery: rec.codes });
      return true;
    }
  }

  if (p.startsWith('/api/users')) {
    if (user.role !== 'admin') throw new HttpError(403, 'Nur für Administratoren.');
    if (p === '/api/users' && m === 'GET') {
      json(res, 200, { users: db.users.map(publicUser), roles: ROLES, totpUnreadable: db.users.filter(u => u.totp && !vault.isCurrent(u.totp.secret)).length, oidc: OIDC.enabled ? { name: OIDC.name, adminGroup: OIDC.adminGroup } : null });
      return true;
    }
    if (p === '/api/users' && m === 'POST') {
      const b = await readJson(req);
      if (!b.password && !OIDC.enabled) throw new HttpError(400, 'Bitte ein Passwort vergeben.');
      const u = await createUser({ username: b.username, name: b.name, email: b.email, role: b.role || 'editor', password: b.password || null });
      json(res, 201, { ok: true, user: publicUser(u) });
      return true;
    }
    const mm = /^\/api\/users\/([\w-]+)$/.exec(p);
    if (mm) {
      const target = findUser(mm[1]);
      if (!target) throw new HttpError(404, 'Benutzer nicht gefunden.');
      if (m === 'PATCH') {
        const b = await readJson(req);
        const lastAdmin = target.role === 'admin' && admins().length <= 1;
        if (b.role !== undefined) {
          if (!ROLES.includes(b.role)) throw new HttpError(400, 'Ungültige Rolle.');
          if (lastAdmin && b.role !== 'admin') throw new HttpError(400, 'Es muss mindestens einen Administrator geben.');
          target.role = b.role;
        }
        if (b.disabled !== undefined) {
          if (target.id === user.id) throw new HttpError(400, 'Du kannst dich nicht selbst deaktivieren.');
          if (lastAdmin && b.disabled) throw new HttpError(400, 'Es muss mindestens einen Administrator geben.');
          target.disabled = !!b.disabled;
          if (target.disabled) dropSessionsOf(target.id);
        }
        if (cleanName(b.name)) target.name = cleanName(b.name);
        // Nur eine wirklich geänderte Adresse gilt als vom Administrator eingetragen (das Formular schickt sie immer mit)
        if (typeof b.email === 'string' && cleanEmail(b.email) !== (target.email || '')) { target.email = cleanEmail(b.email); delete target.emailBySelf; }
        if (b.username !== undefined && b.username !== target.username) {
          const n = cleanUsername(b.username);
          if (byName(n) && byName(n) !== target) throw new HttpError(409, 'Benutzername ist bereits vergeben.');
          target.username = n;
        }
        if (b.password) {
          checkPasswordRules(b.password);
          target.passwordHash = await hashPassword(b.password);
          dropSessionsOf(target.id, target.id === user.id ? req.sessionKey : undefined);
        }
        if (b.unlinkSso) target.oidc = null;
        if (b.reset2fa) {
          if (target.id === user.id) throw new HttpError(400, 'Deine eigene 2FA änderst du unter „Mein Konto“.');
          clearTotp(target, `durch ${user.username}`);
        }
        await saveUsers();
        json(res, 200, { ok: true, user: publicUser(target) });
        return true;
      }
      if (m === 'DELETE') {
        if (target.id === user.id) throw new HttpError(400, 'Du kannst dich nicht selbst löschen.');
        if (target.role === 'admin' && admins().length <= 1) throw new HttpError(400, 'Es muss mindestens einen Administrator geben.');
        db.users = db.users.filter(u => u !== target);
        dropTicketsOf(target.id);
        dropSessionsOf(target.id);
        await saveUsers();
        // erst danach seine privaten Dateien entfernen (er kann sich ab jetzt nicht mehr anmelden)
        let removed = null;
        if (hooks.userDeleted) {
          try { removed = await hooks.userDeleted(target); }
          catch (e) { console.error('Private Dateien konnten nicht gelöscht werden:', e.message); removed = { error: true }; }
        }
        json(res, 200, { ok: true, privateRemoved: !!(removed && !removed.error), privateError: !!(removed && removed.error) });
        return true;
      }
    }
  }
  return false;
}

const canWrite = u => u && (u.role === 'admin' || u.role === 'editor');
// Rückmeldungen an den Server (z. B. private Notizen beim Löschen eines Benutzers entfernen)
let hooks = {};
const setHooks = h => { hooks = { ...hooks, ...h }; };

module.exports = { init, flush, getUser, handlePublic, handleApi, canWrite, HttpError, publicUser, DATA_DIR, setHooks };
