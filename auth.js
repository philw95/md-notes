// MD Notes – Benutzer, Sessions und Login (Passwort + OIDC)
// Keine externen Abhängigkeiten.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const net = require('net');
const totp = require('./totp');
const passkey = require('./passkey');
const vaultLib = require('./vault');
const settings = require('./settings');
const { LANGS, tx, txLog } = require('./i18n');

const env = process.env;
const { DATA_DIR, general } = settings;   // general: BASE_URL, SESSION_DAYS, REQUIRE_2FA … – kann sich im Betrieb ändern
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const COOKIE = 'mdn_session';
const ROLES = ['admin', 'editor', 'viewer'];
const bool = (v, d) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(v));

// SSO-Daten kommen entweder aus der Umgebung oder aus der App (settings.json), nie gemischt: Sobald eine dieser Variablen
// gesetzt ist, gilt nur die Umgebung, und in der App lassen sich die Werte nur ansehen.
const OIDC_VARS = { issuer: 'OIDC_ISSUER', clientId: 'OIDC_CLIENT_ID', clientSecret: 'OIDC_CLIENT_SECRET', name: 'OIDC_NAME', scopes: 'OIDC_SCOPES',
  usernameClaim: 'OIDC_USERNAME_CLAIM', groupsClaim: 'OIDC_GROUPS_CLAIM', adminGroup: 'OIDC_ADMIN_GROUP', allowedGroups: 'OIDC_ALLOWED_GROUPS',
  defaultRole: 'OIDC_DEFAULT_ROLE', autoCreate: 'OIDC_AUTO_CREATE', autoRedirect: 'OIDC_AUTO_REDIRECT' };
const oidcFromEnv = Object.values(OIDC_VARS).filter(k => (env[k] || '').trim());
const OIDC = {
  on: true,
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
  get enabled() { return !!(this.on && this.issuer && this.clientId); },
};
// Anmeldung mit Passwort (und Passkey) erlaubt? Aus der Umgebung – ist PASSWORD_LOGIN nicht gesetzt, aus der App.
const passwordFromEnv = !!(env.PASSWORD_LOGIN || '').trim();
let PASSWORD_LOGIN = passwordFromEnv ? bool(env.PASSWORD_LOGIN.trim(), true) : true;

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
    if (!db || !Array.isArray(db.users)) throw new Error(tx('unerwarteter Inhalt'));
  } catch (e) {
    if (e.code !== 'ENOENT') {
      console.error(`\n${txLog`FEHLER: ${USERS_FILE} kann nicht gelesen werden (${e.code || e.message}).\nMD Notes startet nicht, damit niemand die Ersteinrichtung übernehmen kann. Stell die Datei aus einem Backup wieder her.`}\n`);
      process.exit(1);
    }
    db = { users: [] };
  }
  // Wiederherstellungscodes gelten für das Konto, nicht nur für die Authenticator-App
  for (const u of db.users) if (u.totp && u.totp.recovery) { u.recovery = u.totp.recovery; delete u.totp.recovery; }
  if (!passwordFromEnv) PASSWORD_LOGIN = String(settings.get('passwordLogin')) !== 'false';
  await openVault();
  await loadOidc();
  try { sessions = JSON.parse(await fsp.readFile(SESSIONS_FILE, 'utf8')); } catch { sessions = {}; }
  const now = Date.now();
  for (const [k, s] of Object.entries(sessions)) if (s.exp < now) delete sessions[k];
  capSessions();

  // Ersten Admin aus Umgebungsvariablen anlegen (ADMIN_USER/ADMIN_PASS oder alt: AUTH_USER/AUTH_PASS)
  const u = env.ADMIN_USER || env.AUTH_USER, p = env.ADMIN_PASS || env.AUTH_PASS;
  if (!db.users.length && u && p) {
    if (/^(bitte-aendern|changeme|geheim|password|passwort|adminadmin)$/i.test(p) && env.NODE_ENV === 'production') {
      console.error(`\n${txLog('FEHLER: ADMIN_PASS ist noch ein Beispielwert. Trag ein eigenes Passwort ein – sonst könnte sich jeder als Administrator anmelden.')}\n`);
      process.exit(1);
    }
    await createUser({ username: u, name: u, role: 'admin', password: p });
    console.log(txLog`Administrator „${u}“ wurde angelegt.`);
  }
  if (!PASSWORD_LOGIN && !OIDC.enabled && db.users.length) console.error(txLog('ACHTUNG: Die Anmeldung mit Passwort ist abgeschaltet, aber SSO ist nicht aktiv – niemand kann sich anmelden. Setz PASSWORD_LOGIN=true und starte neu.'));
  if (PASSWORD_LOGIN && general.require2fa === 'off') console.warn(txLog('WARNUNG: Die Zwei-Faktor-Anmeldung ist für niemanden Pflicht, auch nicht für Administratoren (REQUIRE_2FA). Das ist nicht empfohlen: Ein erratenes oder gestohlenes Passwort reicht dann für den vollen Zugriff.'));
  if (OIDC.enabled) console.log(txLog`OIDC-Login aktiv (${OIDC.issuer}).`);
  if (!db.users.length) console.log(txLog('Noch keine Benutzer – beim ersten Aufruf wird ein Administrator angelegt.'));
}

// ---------- 2FA-Schlüssel verschlüsselt speichern ----------

let vault = null, unreadable = 0;   // unreadable: Konten, deren Eintrag nicht zum Schlüssel passt
async function openVault() {
  const has = db.users.some(u => u.totp && String(u.totp.secret).startsWith('enc1:')) || (!oidcFromEnv.length && !!settings.get('oidc')?.secret);
  // Bei reinem SSO-Betrieb gibt es keine 2FA in MD Notes – dann geht es auch ohne Schlüssel
  try { vault = vaultLib.open({ env, required: PASSWORD_LOGIN, hasEncrypted: has }); }
  catch (e) {
    if (!(e instanceof vaultLib.VaultError)) throw e;
    console.error(`\n${txLog`FEHLER: ${e.message}`}\n`);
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
    if (vault.unseal(sealed, u.id) !== plain) throw new Error(tx('Verschlüsselung fehlgeschlagen'));   // nie ungeprüft ersetzen
    u.totp.secret = sealed; moved++;
  }
  if (moved) { await writeJson(USERS_FILE, db); console.log(txLog`2FA-Schlüssel von ${moved} Benutzer(n) verschlüsselt.`); }
  if (unreadable) console.error(`${txLog`FEHLER: Die 2FA-Schlüssel von ${unreadable} Benutzer(n) passen nicht zum eingetragenen SECRET_KEY.`}\n`
    + `  ${txLog('Trag den bisherigen Schlüssel ein. Bis dahin gelten für diese Konten nur Wiederherstellungscodes. Ist er verloren: README, „Geheimer Schlüssel“.')}`);
}
const secretOf = u => (vault.isSealed(u.totp.secret) ? vault.unseal(u.totp.secret, u.id) : u.totp.secret);
// Ohne Schlüssel (nur bei PASSWORD_LOGIN=false möglich) nichts einrichten – im Klartext wird nie gespeichert
function needVault() {
  if (!vault.ready) throw new HttpError(503, tx('Die Zwei-Faktor-Anmeldung kann nicht eingerichtet werden, weil auf dem Server der geheime Schlüssel fehlt (siehe README).'));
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
    if (waiting.length >= 200) throw new HttpError(503, tx('Gerade laufen zu viele Anmeldungen. Bitte gleich noch einmal versuchen.'));
    await new Promise(resolve => waiting.push(resolve));
  }
  try { return await fn(); }
  finally { const next = waiting.shift(); if (next) next(); else checking--; }
}

function checkPasswordRules(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw new HttpError(400, tx('Das Passwort muss mindestens 8 Zeichen haben.'));
}

// ---------- Benutzer ----------

const publicUser = u => u && ({
  id: u.id, username: u.username, name: u.name || u.username, email: u.email || '', role: u.role,
  sso: !!u.oidc, hasPassword: !!u.passwordHash, disabled: !!u.disabled, created: u.created, lastLogin: u.lastLogin || null,
  prefs: u.prefs || {},
  // nur der Status – Schlüssel und Wiederherstellungscodes verlassen den Server nie über diese Schnittstelle
  totp: !!u.totp, passkeys: keysOf(u).length, recoveryLeft: (u.recovery || []).length, need2fa: needs2fa(u),
});
const keysOf = u => u.passkeys || [];
const hasSecond = u => !!u.totp || keysOf(u).length > 0;
// Ohne Passwort (nur Passkey oder SSO) stellt sich die Frage nicht: Ein Passkey ist schon beides, bei SSO entscheidet der Anbieter
const needs2fa = u => !!u.passwordHash && (general.require2fa === 'all' || (general.require2fa === 'admin' && u.role === 'admin'));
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
  if (!s || s.length > 64) throw new HttpError(400, tx('Ungültiger Benutzername (Buchstaben, Zahlen, . _ - @).'));
  return s;
}

async function createUser({ username, name, email, role, password, oidc, onlyFirst }) {
  username = cleanUsername(username);
  name = cleanName(name); email = cleanEmail(email);
  if (byName(username)) throw new HttpError(409, tx('Benutzername ist bereits vergeben.'));
  if (!ROLES.includes(role)) throw new HttpError(400, tx('Ungültige Rolle.'));
  if (password) checkPasswordRules(password);
  const passwordHash = password ? await hashPassword(password) : null;
  // Während des Hashens kann dieselbe Anfrage parallel gelaufen sein → direkt vor dem Eintragen nochmals prüfen
  if (byName(username)) throw new HttpError(409, tx('Benutzername ist bereits vergeben.'));
  if (onlyFirst && db.users.length) throw new HttpError(403, tx('Die Einrichtung ist bereits abgeschlossen.'));
  const user = {
    id: crypto.randomUUID(), username, name: name || username, email,
    role, passwordHash, totp: null, passkeys: [], recovery: [], oidc: oidc || null, created: Date.now(), lastLogin: null,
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
function viaHttps(req) {
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (proto) return proto === 'https';
  if (/(^|;)\s*proto=https/i.test(req.headers.forwarded || '')) return true;
  return !!req.socket.encrypted;
}
const secureCookie = req => (general.cookieSecure === 'auto' ? viaHttps(req) : general.cookieSecure === 'true');
function requestOrigin(req) {
  // COOKIE_SECURE=true sagt auch, dass die Seite über HTTPS läuft (falls der Proxy es nicht meldet). „false“ betrifft nur das Cookie:
  // Die Adresse für SSO und Passkeys darf davon nicht auf http:// kippen.
  const proto = general.cookieSecure === 'true' || viaHttps(req) ? 'https' : 'http';
  const host = (req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
  return `${proto}://${host}`;
}
function cookieStr(req, name, value, maxAgeSec) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secureCookie(req) ? '; Secure' : ''}`;
}
function addCookie(res, c) {
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', prev ? [].concat(prev, c) : c);
}

// Wurde die Anmeldedauer verkürzt, gilt das auch für laufende Sitzungen
function capSessions() {
  const max = Date.now() + general.sessionDays * 864e5;
  for (const s of Object.values(sessions)) if (s.exp > max) s.exp = max;
}

// via: wie die Anmeldung zustande kam – 'password' (nur Passwort), '2fa' (Passwort + zweiter Faktor), 'passkey' oder 'sso'
function startSession(req, res, user, via) {
  if (!['password', '2fa', 'passkey', 'sso'].includes(via)) throw new Error('startSession ohne Anmeldeart');
  const sid = crypto.randomBytes(32).toString('base64url');
  sessions[sha(sid)] = { uid: user.id, exp: Date.now() + general.sessionDays * 864e5, created: Date.now(), sudo: Date.now(), via, ...(via === 'sso' ? { sso: oidcId() } : {}) };
  user.lastLogin = Date.now();
  saveUsers(); saveSessions();
  addCookie(res, cookieStr(req, COOKIE, sid, Math.round(general.sessionDays * 86400)));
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
  // Der zweite Faktor ist Pflicht (zum Administrator gemacht oder REQUIRE_2FA=all), diese Sitzung kam aber ohne ihn zustande
  if (s.via !== 'sso' && needs2fa(u) && (s.via === 'password' || !hasSecond(u))) { delete sessions[key]; saveSessions(); return null; }
  // gleitende Laufzeit: einmal pro Tag verlängern. SSO-Sitzungen enden dagegen fest, damit der Anbieter regelmäßig neu
  // entscheidet, ob die Person noch hinein darf.
  if (s.via && s.via !== 'sso' && s.exp - Date.now() < (general.sessionDays - 1) * 864e5) { s.exp = Date.now() + general.sessionDays * 864e5; saveSessions(); }
  req.sessionKey = key;
  return u;
}

// ---------- Schutz gegen Durchprobieren ----------

const fails = new Map(); // key -> { n, until }
// Die echte Client-Adresse: X-Forwarded-For nur glauben, wenn TRUST_PROXY es erlaubt – sonst könnte jeder die Fehlversuch-Bremse
// umgehen. „auto“ glaubt allen Absendern im eigenen Netz (localhost, Docker, LAN), also auch Geräten, die gar kein Proxy sind.
// Genommen wird der letzte Eintrag: den hat der eigene Proxy angehängt, frühere kann der Client selbst mitschicken.
const PRIVATE_NET = /^(::1|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|fc|fd|::ffff:(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.))/i;
function clientIp(req) {
  const remote = req.socket.remoteAddress || '';
  const trust = general.trustProxy === 'true' || (general.trustProxy === 'auto' && PRIVATE_NET.test(remote));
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
  if (f && f.until > Date.now()) throw new HttpError(429, tx`Zu viele Fehlversuche. Bitte in ${Math.ceil((f.until - Date.now()) / 1000)} s erneut versuchen.`);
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

// ---------- Zwei-Faktor-Anmeldung ----------
// Hat ein Konto einen zweiten Faktor (App oder Passkey) oder braucht es einen, gibt es nach dem richtigen Passwort noch keine
// Sitzung, sondern nur ein kurzlebiges Ticket für den zweiten Schritt.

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
    throw new HttpError(410, tx('Dieser Schritt ist abgelaufen. Bitte melde dich noch einmal an.'));
  }
  return { t, user, drop: () => tickets.delete(key) };
}
function dropTicketsOf(uid) { for (const [k, t] of tickets) if (t.uid === uid) tickets.delete(k); }

// Antwort nach dem Passwort, wenn der zweite Faktor Pflicht, aber noch nicht eingerichtet ist: App oder Passkey
function setupStep(req, user) {
  const secret = totp.newSecret();
  return { step: 'setup', token: newTicket(user, 'setup', { secret }), passkey: !!passkeysHere(req), ...setupInfo(user, secret) };
}
const setupInfo = (user, secret) => ({ secret, uri: totp.uri(secret, user.username, general.totpIssuer), issuer: general.totpIssuer, account: user.username });

// Zweiten Faktor prüfen: Code aus der App oder ein Wiederherstellungscode. Gebremst wird je Konto – auch über
// mehrere Anmeldungen hinweg, damit niemand mit bekanntem Passwort die sechs Ziffern durchprobieren kann.
function checkSecond(user, input) {
  const key = '2fa:' + user.id;
  checkThrottle(key);
  const code = str(input).trim(), digits = code.replace(/\s/g, '');
  if (!code) throw new HttpError(400, tx('Bitte gib den Code ein.'));   // leeres Feld ist kein Fehlversuch
  if (user.totp && /^\d{6}$/.test(digits)) {
    let secret;
    try { secret = secretOf(user); }
    catch { throw new HttpError(503, tx('Codes aus der App können gerade nicht geprüft werden, weil der Schlüssel auf dem Server nicht passt. Nimm einen Wiederherstellungscode oder wende dich an den Administrator.')); }
    const step = totp.verify(secret, digits, user.totp.last || 0);
    if (step !== null) { user.totp.last = step; fails.delete(key); return 'app'; }
  }
  if (totp.looksLikeRecovery(code)) {
    const i = (user.recovery || []).indexOf(totp.hashRec(code));
    if (i >= 0) { user.recovery.splice(i, 1); fails.delete(key); return 'recovery'; }   // verbraucht
  }
  noteFail(key);
  throw new HttpError(400, /^\d{6}$/.test(digits) ? tx('Der Code stimmt nicht oder wurde schon benutzt. Nimm den nächsten Code aus der App.') : tx('Der Code stimmt nicht.'));
}
// Erster Code zu einem neuen Schlüssel: Erst wenn er passt, wird die 2FA aktiv
function confirmSecret(user, secret, input) {
  needVault();
  const key = '2fa:' + user.id;
  checkThrottle(key);
  const code = str(input).replace(/\s/g, '');
  if (!code) throw new HttpError(400, tx('Bitte gib den Code ein.'));
  const step = totp.verify(secret, code);
  if (step === null) {
    noteFail(key);
    const off = totp.drift(secret, code);
    if (off !== null) throw new HttpError(400, tx`Der Code passt, aber die Uhren gehen um etwa ${Math.round(Math.abs(off) / 60 * 10) / 10} Minuten auseinander. Stell auf dem Handy (und dem Server) die automatische Uhrzeit ein.`);
    throw new HttpError(400, tx('Der Code stimmt nicht. Nimm den Code, den die App gerade für MD Notes anzeigt.'));
  }
  fails.delete(key);
  user.totp = { secret: vault.seal(secret, user.id), last: step, since: Date.now() };
  return newRecoveryFor(user);
}
// Neue Wiederherstellungscodes, die alten sind damit ungültig
function newRecoveryFor(user) {
  const rec = totp.newRecovery();
  user.recovery = rec.hashes;
  return rec.codes;
}
function clearSecond(user, reason) {
  user.totp = null; user.passkeys = []; user.recovery = [];
  fails.delete('2fa:' + user.id);
  dropTicketsOf(user.id);
  dropSessionsOf(user.id);
  console.log(txLog`2FA und Passkeys von „${user.username}“ zurückgesetzt (${reason}).`);
}
// In dieser Sitzung wurde gerade ein zweiter Faktor eingerichtet
function upgradeSession(req) { const s = sessions[req.sessionKey]; if (s && s.via === 'password') { s.via = '2fa'; saveSessions(); } }
// Notausgang für den Server-Betreiber (z. B. einziger Administrator hat Handy und Codes verloren):
// Datei „reset-2fa“ im Daten-Ordner anlegen, je Zeile ein Benutzername. Konten ohne Passwort brauchen dahinter ein neues:
// „anna neues-passwort“. Die Datei wird beim nächsten Anmeldeversuch gelesen und gelöscht.
const RESET_FILE = path.join(DATA_DIR, 'reset-2fa');
async function applyResetFile() {
  let lines;
  try { lines = await fsp.readFile(RESET_FILE, 'utf8'); } catch { return; }
  // erst löschen, dann anwenden – sonst würde die 2FA bei jedem Login erneut zurückgesetzt
  try { await fsp.unlink(RESET_FILE); } catch (e) { console.error(txLog`reset-2fa wurde ignoriert, weil die Datei nicht gelöscht werden kann: ${e.message}`); return; }
  for (const line of lines.split(/\r?\n/).map(x => x.trim()).filter(Boolean)) {
    const [, name, pw] = /^(\S+)(?:\s+(.+))?$/.exec(line), u = byName(name);
    if (!u) { console.error(txLog`reset-2fa: Benutzer „${name}“ gibt es nicht.`); continue; }
    if (pw ? pw.length < 8 : !u.passwordHash) {
      console.error(txLog`reset-2fa: „${name}“ ${pw ? txLog('braucht ein Passwort mit mindestens 8 Zeichen') : txLog('hat kein Passwort')}. Schreib in die Datei: ${name} neues-passwort`);
      continue;
    }
    if (pw) u.passwordHash = await hashPassword(pw);
    clearSecond(u, txLog('Datei reset-2fa'));
  }
  await saveUsers();
}

// ---------- Passkeys ----------
// Ein Passkey meldet allein an (Gerät + Fingerabdruck/PIN) und zählt nach einem Passwort als zweiter Schritt.
// Er gehört fest zu einer Adresse. Angeboten wird er nur, wenn die Anmeldung mit Passwort erlaubt ist – PASSWORD_LOGIN=false heißt „nur SSO“.

const passwordOff = () => new HttpError(403, tx('Anmeldung mit Passwort ist deaktiviert.'));
function needPasskeys() { if (!PASSWORD_LOGIN || !vault.ready) throw new HttpError(403, tx('Passkeys sind auf diesem Server abgeschaltet.')); }

// Adresse, für die Passkeys gelten: BASE_URL, sonst die gerade benutzte. Wirft, wenn es hier nicht geht.
function relyingParty(req) {
  needPasskeys();
  let here, base;
  try { here = new URL(requestOrigin(req)); base = general.baseUrl ? new URL(general.baseUrl) : here; } catch { throw new HttpError(400, tx('Ungültige Adresse')); }
  if (here.hostname !== base.hostname) throw new HttpError(400, tx`Passkeys funktionieren nur unter ${base.origin}.`);
  const local = base.hostname === 'localhost';
  if (net.isIP(base.hostname.replace(/^\[|\]$/g, '')) || (base.protocol !== 'https:' && !local))
    throw new HttpError(400, tx('Passkeys brauchen HTTPS und einen Domainnamen. Läuft MD Notes schon so, trag die öffentliche Adresse (BASE_URL) ein.'));
  return { id: base.hostname, origin: base.origin };
}
const passkeysHere = req => { try { return relyingParty(req).id; } catch { return null; } };

// Aufgabe (Challenge), die das Gerät unterschreibt. Sie trägt Ablaufzeit und Prüfsumme in sich, der Server merkt sich nur
// benutzte – so kann niemand mit vielen Anfragen die Anmeldung anderer verdrängen. ctx: wofür und für wen sie gilt.
const CHALLENGE_MS = 5 * 60e3;
const usedChallenges = new Map();   // Challenge -> Ablaufzeit
const challengeMac = (body, ctx) => Buffer.from(vault.mac(`passkey:${ctx}:${body.toString('base64url')}`), 'base64url');
function newChallenge(ctx) {
  const body = Buffer.concat([crypto.randomBytes(16), Buffer.alloc(6)]);
  body.writeUIntBE(Date.now() + CHALLENGE_MS, 16, 6);
  return Buffer.concat([body, challengeMac(body, ctx)]).toString('base64url');
}
function checkChallenge(value, ctx) {
  const b = Buffer.from(value, 'base64url'), body = b.subarray(0, 22);
  if (b.length !== 54 || !crypto.timingSafeEqual(b.subarray(22), challengeMac(body, ctx)) || body.readUIntBE(16, 6) < Date.now() || usedChallenges.has(b.toString('base64url')))
    throw new HttpError(400, tx('Die Bestätigung ist abgelaufen. Bitte versuch es noch einmal.'));
}
function spendChallenge(cred) {
  const now = Date.now();
  for (const [k, exp] of usedChallenges) if (exp < now) usedChallenges.delete(k);
  const { challenge } = JSON.parse(Buffer.from(cred.clientDataJSON, 'base64url').toString('utf8'));
  usedChallenges.set(Buffer.from(challenge, 'base64url').toString('base64url'), now + CHALLENGE_MS);
}
const passkeyCheck = fn => { try { return fn(); } catch (e) { throw e instanceof passkey.PasskeyError ? new HttpError(400, e.message) : e; } };

// Was der Browser zum Anmelden/Bestätigen braucht. Ohne Benutzer fragt das Gerät selbst, welcher Passkey es sein soll.
function askOptions(req, ctx, user) {
  const rp = relyingParty(req);
  if (user && !keysOf(user).some(k => k.rpId === rp.id)) throw new HttpError(400, tx`Unter ${rp.origin} hast du keinen Passkey. Deine gelten nur für: ${[...new Set(keysOf(user).map(k => k.origin))].join(', ') || '–'}`);
  return {
    challenge: newChallenge(ctx), rpId: rp.id, userVerification: 'required', timeout: CHALLENGE_MS,
    allowCredentials: user ? keysOf(user).filter(k => k.rpId === rp.id).map(k => ({ type: 'public-key', id: k.id, transports: k.transports })) : [],
  };
}
// Prüft die Antwort des Geräts und liefert das Konto. Mit `only` muss es dieses Konto sein.
function checkPasskey(cred, ctx, only) {
  needPasskeys();
  const id = cred && typeof cred === 'object' ? str(cred.id) : '';
  const user = id && db.users.find(u => keysOf(u).some(k => k.id === id));
  if (!user || (only && user !== only) || (cred.userHandle && Buffer.from(str(cred.userHandle), 'base64url').toString() !== user.id))
    throw new HttpError(400, tx('Dieser Passkey ist hier nicht (mehr) bekannt.'));
  const k = keysOf(user).find(x => x.id === id);
  const origins = [k.origin];
  if (general.baseUrl) try { origins.push(new URL(general.baseUrl).origin); } catch {}
  const r = passkeyCheck(() => passkey.verifyAssertion(cred, k, { origins, challenge: c => checkChallenge(c, ctx) }));
  spendChallenge(cred);
  Object.assign(k, { count: r.count, synced: r.synced, lastUsed: Date.now() });
  return user;
}

const MAX_PASSKEYS = 20;
function createOptions(req, ctx, user) {
  const rp = relyingParty(req);
  if (keysOf(user).length >= MAX_PASSKEYS) throw new HttpError(400, tx`Mehr als ${MAX_PASSKEYS} Passkeys sind nicht möglich.`);
  return {
    challenge: newChallenge(ctx), rp: { id: rp.id, name: general.totpIssuer }, attestation: 'none', timeout: CHALLENGE_MS,
    user: { id: Buffer.from(user.id).toString('base64url'), name: user.username, displayName: user.name || user.username },
    pubKeyCredParams: passkey.ALGS.map(alg => ({ type: 'public-key', alg })),
    authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
    excludeCredentials: keysOf(user).map(k => ({ type: 'public-key', id: k.id, transports: k.transports })),
  };
}
// Neuen Passkey eintragen. Liefert Wiederherstellungscodes, falls das Konto noch keine hat (ohne Passwort wären sie nutzlos).
function addPasskey(req, user, cred, name, ctx) {
  const rp = relyingParty(req);
  const k = passkeyCheck(() => passkey.verifyRegistration(cred, { rpId: rp.id, origins: [rp.origin], challenge: c => checkChallenge(c, ctx) }));
  if (db.users.some(u => keysOf(u).some(x => x.id === k.id))) throw new HttpError(409, tx('Dieser Passkey ist schon eingerichtet.'));
  if (keysOf(user).length >= MAX_PASSKEYS) throw new HttpError(400, tx`Mehr als ${MAX_PASSKEYS} Passkeys sind nicht möglich.`);
  spendChallenge(cred);
  user.passkeys = [...keysOf(user), { ...k, name: cleanName(name).slice(0, 60) || 'Passkey', created: Date.now(), lastUsed: null }];
  return user.passwordHash && !(user.recovery || []).length ? newRecoveryFor(user) : null;
}
const passkeyList = (req, user) => { const here = passkeysHere(req); return keysOf(user).map(k => ({ id: k.id, name: k.name, created: k.created, lastUsed: k.lastUsed, synced: k.synced, host: k.rpId, here: k.rpId === here })); };

// Benutzer verwalten und Einstellungen ändern geht nur kurz nach einer Anmeldung oder Bestätigung (/api/me/confirm). Mit einer
// gestohlenen Administrator-Sitzung lässt sich so kein neuer Administrator anlegen und kein Konto übernehmen.
const SUDO_MS = 10 * 60e3;
function needSudo(req) {
  const age = Date.now() - (sessions[req.sessionKey]?.sudo || 0);
  if (!(age >= 0 && age < SUDO_MS)) throw Object.assign(new HttpError(403, tx('Bitte bestätige zuerst, dass du es bist.')), { confirm: true });
}

// Vor Änderungen an den Anmeldewegen bestätigt der Benutzer, dass er es ist: mit einem Passkey – oder mit Passwort und,
// falls eingerichtet, zweitem Faktor. Eine gestohlene Sitzung allein reicht dafür nicht.
const confirmCtx = (req, user) => `confirm:${user.id}:${req.sessionKey}`;
async function confirmIdentity(req, user, b) {
  if (b.passkey) { checkPasskey(b.passkey, confirmCtx(req, user), user); return; }
  if (!user.passwordHash) throw new HttpError(400, tx('Bitte bestätige das mit deinem Passkey.'));
  await confirmPassword(user, str(b.password), tx('Das Passwort ist falsch.'));
  if (hasSecond(user)) { try { checkSecond(user, b.code); } finally { saveUsers(); } }
}

// ---------- OIDC ----------

let discovery = null, discoveryAt = 0, jwks = null, jwksAt = 0;
let oidcGen = 0;   // zählt Änderungen der Einstellungen
const pending = new Map(); // state -> { verifier, nonce, next, exp }

async function getDiscovery() {
  if (discovery && Date.now() - discoveryAt < 3600e3) return discovery;
  const gen = oidcGen, d = await fetchDiscovery(OIDC.issuer);
  sameOidc(gen);
  discovery = d; discoveryAt = Date.now();
  return discovery;
}
async function fetchDiscovery(issuer) {
  const r = await fetch(issuer + '/.well-known/openid-configuration', { signal: AbortSignal.timeout(10e3) });
  if (!r.ok) throw new Error(`${tx('OIDC-Discovery fehlgeschlagen: HTTP')} ` + r.status);
  const d = await r.json();
  // Der Anbieter muss sich so nennen wie eingetragen (OIDC Discovery 4.3). Sonst könnte er sich als ein anderer ausgeben und
  // käme in Konten, die mit dem anderen verknüpft sind. Nur ein Schrägstrich am Ende darf abweichen.
  const name = v => String(v).replace(/\/+$/, '');
  if (d && typeof d.issuer === 'string' && name(d.issuer) !== name(issuer))
    throw Object.assign(new Error(tx`Der Anbieter nennt sich „${d.issuer.slice(0, 200)}“, eingetragen ist aber „${issuer}“. Beides muss übereinstimmen.`), { mismatch: true });
  if (!d || typeof d.issuer !== 'string') throw new Error(tx('die OIDC-Beschreibung nennt keinen Issuer'));
  return d;
}
// Wurden die Einstellungen während einer Abfrage geändert, darf nichts vom alten Anbieter weiterbenutzt werden –
// sonst ginge das neue Client-Secret an die alte Adresse
function sameOidc(gen) { if (gen !== oidcGen) throw new Error(tx('Die SSO-Einstellungen wurden gerade geändert. Bitte erneut anmelden.')); }
async function getJwks(force) {
  if (jwks && !force && Date.now() - jwksAt < 3600e3) return jwks;
  const gen = oidcGen, d = await getDiscovery();
  const r = await fetch(d.jwks_uri);
  if (!r.ok) throw new Error(tx('JWKS konnte nicht geladen werden'));
  const keys = (await r.json()).keys || [];
  sameOidc(gen);
  jwks = keys; jwksAt = Date.now();
  return jwks;
}

// ---------- Anmelde-Einstellungen aus der App ----------
// Kennung der SSO-Einstellungen, von denen abhängt, wer hineinkommt. Sie steht in jeder SSO-Sitzung: Stimmt sie noch, ist
// bewiesen, dass die Anmeldung mit genau diesen Einstellungen funktioniert.
const oidcId = () => (vault.ready ? vault.mac('oidc:' + JSON.stringify([OIDC.issuer, OIDC.clientId, OIDC.clientSecret, OIDC.scopes, OIDC.groupsClaim, OIDC.adminGroup, OIDC.allowedGroups])).slice(0, 16) : '');
const ssoProven = (req, user) => { const s = sessions[req.sessionKey]; return OIDC.enabled && user.role === 'admin' && !!s && s.via === 'sso' && !!s.sso && s.sso === oidcId(); };

// Anmeldung mit Passwort und Passkey erlauben oder abschalten
async function setPasswordLogin(req, user, allowed) {
  if (passwordFromEnv) throw new HttpError(409, tx('Das ist über die Umgebungsvariable PASSWORD_LOGIN eingestellt und lässt sich hier nicht ändern.'));
  if (typeof allowed !== 'boolean') throw new HttpError(400, tx('Ungültige Einstellung.'));
  if (allowed === PASSWORD_LOGIN) return;
  await settings.change(() => {
    if (allowed && !vault.ready) throw new HttpError(503, tx('Auf dem Server fehlt der geheime Schlüssel (siehe README). Ohne ihn ist die Anmeldung mit Passwort nicht möglich.'));
    if (!allowed && !OIDC.enabled) throw new HttpError(400, tx('Richte zuerst SSO ein. Sonst käme niemand mehr hinein.'));
    if (!allowed && !ssoProven(req, user)) throw new HttpError(400, tx('Melde dich zuerst per SSO mit einem Administrator-Konto an. So steht fest, dass danach noch jemand hineinkommt.'));
    return { passwordLogin: allowed };
  }, () => {
    PASSWORD_LOGIN = allowed;
    if (allowed) return;
    // Ab jetzt nur noch SSO: Wer mit Passwort oder Passkey angemeldet ist, muss sich neu anmelden
    tickets.clear();
    for (const [k, s] of Object.entries(sessions)) if (s.via !== 'sso') delete sessions[k];
    saveSessions();
  });
  settings.logChange(txLog('Anmeldung mit Passwort'), user);
}

// ---------- Allgemeine Einstellungen aus der App ----------
// Bewusst eine feste Liste: Zugangsdaten und Schlüssel (ADMIN_…, SECRET_KEY…) tauchen hier nie auf, auch nicht dem Namen nach
function generalView(req) {
  const docker = ['PUID', 'PGID', 'FIX_PERMISSIONS'].filter(k => settings.fromEnv(k)).map(name => ({ name, value: settings.fromEnv(name) }));
  return {
    env: settings.generalLocked, vars: Object.fromEntries(Object.entries(settings.GENERAL).map(([k, g]) => [k, g.env])), values: { ...general },
    server: Object.values(settings.server), docker, file: path.join(settings.BASE_DIR, 'settings.json'),
    viaProxy: !!req.headers['x-forwarded-for'], passwordLogin: PASSWORD_LOGIN,
  };
}
const ONE_OF = { serverLang: LANGS, require2fa: ['admin', 'all', 'off'], cookieSecure: ['auto', 'true', 'false'], trustProxy: ['auto', 'true', 'false'] };
async function saveGeneral(req, b, by) {
  const next = {}, origin = str(req.headers.origin);   // Adresse, die im Browser steht – unabhängig davon, was ein Proxy meldet
  for (const k of Object.keys(settings.server)) if (b[k] !== undefined) throw new HttpError(409, tx`${settings.server[k].name} lässt sich nur auf dem Server ändern (Umgebungsvariable oder settings.json).`);
  for (const [k, g] of Object.entries(settings.GENERAL)) {
    if (b[k] === undefined) continue;
    if (settings.generalLocked.includes(k)) throw new HttpError(409, tx`Das ist über die Umgebungsvariable ${g.env} eingestellt und lässt sich hier nicht ändern.`);
    if (ONE_OF[k]) { if (!ONE_OF[k].includes(b[k])) throw new HttpError(400, tx('Ungültige Einstellung.')); next[k] = b[k]; }
    else if (k === 'sessionDays') {
      if (!Number.isInteger(b[k]) || b[k] < 1 || b[k] > 365) throw new HttpError(400, tx('Die Anmeldedauer muss zwischen 1 und 365 Tagen liegen.'));
      next[k] = b[k];
    } else if (k === 'totpIssuer') next[k] = oneLine(b[k], 40);
    else if (k === 'baseUrl') {
      const v = oneLine(b[k], 300);
      let u; if (v) try { u = new URL(v); } catch {}
      if (v && (!u || !/^https?:$/.test(u.protocol) || u.username || u.password || u.pathname !== '/' || u.search || u.hash)) throw new HttpError(400, tx('Die Adresse ist ungültig. Beispiel: https://notes.example.com (ohne Pfad).'));
      next[k] = u ? u.origin : '';
    }
  }
  // Das Formular schickt immer alle Felder – übrig bleibt, was sich wirklich ändert
  for (const k of Object.keys(next)) if (settings.effective(k, next[k]) === general[k]) delete next[k];
  if (!Object.keys(next).length) return;
  // Mit „immer“ verwirft der Browser das Anmelde-Cookie bei http:// – dann käme man über diese Adresse nicht mehr hinein
  if (next.cookieSecure === 'true' && !origin.startsWith('https://')) throw new HttpError(400, tx('„Nur über HTTPS“ lässt sich nur einschalten, wenn du MD Notes gerade über https:// geöffnet hast.'));
  if (next.cookieSecure === 'false' && origin.startsWith('https://')) throw new HttpError(400, tx('„Nie“ geht nicht, solange du MD Notes über https:// benutzt: Das Anmelde-Cookie würde dann auch unverschlüsselt gesendet. „Automatisch“ passt hier.'));
  // Neue öffentliche Adresse: SSO und Passkeys funktionieren danach nur noch dort. Eine falsche würde beides lahmlegen.
  if (next.baseUrl) {
    const host = new URL(next.baseUrl).hostname, why = [];
    if (next.baseUrl !== origin) {
      if (!PASSWORD_LOGIN) throw new HttpError(400, tx`Du hast MD Notes gerade unter ${origin || tx('einer anderen Adresse')} geöffnet. Weil nur SSO erlaubt ist, lässt sich die neue Adresse nur ändern, wenn du sie dort eingibst. So steht fest, dass sie funktioniert.`);
      why.push(tx`Du hast MD Notes gerade unter ${origin || tx('einer anderen Adresse')} geöffnet. SSO und Passkeys funktionieren danach nur noch unter ${next.baseUrl}.`);
    }
    const stuck = db.users.filter(u => !u.disabled && !u.passwordHash && !u.oidc && keysOf(u).length && !keysOf(u).some(k => k.rpId === host));
    if (stuck.length) why.push(tx`${stuck.length === 1 ? tx('Ein Konto hat') : stuck.length + ` ${tx('Konten haben')}`} kein Passwort und nur Passkeys für eine andere Adresse (${stuck.slice(0, 5).map(u => u.username).join(', ')}${stuck.length > 5 ? ' …' : ''}). Sie kämen nicht mehr hinein, bis du ihren Zugang zurücksetzt.`);
    if (why.length && b.force !== true) throw new HttpError(422, why.join(' '));
  }
  await settings.change(() => next, () => {
    settings.loadGeneral();
    capSessions(); saveSessions();
  });
  settings.logChange(txLog('Server'), by);
}

// ---------- SSO-Einstellungen aus der App ----------
const OIDC_CTX = 'oidc-client-secret';   // wofür der verschlüsselte Eintrag gilt (siehe vault.seal)
let oidcSecretBad = false;               // gespeichertes Secret passt nicht zum SECRET_KEY

// settings.json übernehmen (beim Start und nach jeder Änderung)
async function loadOidc() {
  const s = settings.get('oidc');
  if (oidcFromEnv.length || !s) return;
  let clientSecret = '';
  oidcSecretBad = false;
  if (s.secret) {
    try { clientSecret = vault.unseal(s.secret, OIDC_CTX); }
    catch { oidcSecretBad = true; console.error(txLog('FEHLER: Das Client-Secret für SSO passt nicht zum eingetragenen SECRET_KEY. SSO ist aus, bis der bisherige Schlüssel wieder eingetragen oder das Secret neu eingegeben ist.')); }
    if (!oidcSecretBad && vault.ready && !vault.isCurrent(s.secret)) {   // nach einem Schlüsselwechsel (SECRET_KEY_OLD)
      await settings.change(() => ({ oidc: { ...s, secret: vault.seal(clientSecret, OIDC_CTX) } }));
      console.log(txLog('Client-Secret für SSO mit dem neuen Schlüssel verschlüsselt.'));
    }
  }
  for (const k of Object.keys(OIDC_VARS)) if (k !== 'clientSecret' && s[k] !== undefined) OIDC[k] = s[k];
  OIDC.clientSecret = clientSecret;
  OIDC.on = !!s.on && !oidcSecretBad;
  // Alles vom bisherigen Anbieter vergessen, auch angefangene Anmeldungen
  oidcGen++; discovery = jwks = null; pending.clear();
}

// Was die App anzeigt. Das Secret selbst verlässt den Server nie.
function oidcView(req, user) {
  const { clientSecret, enabled, on, ...values } = OIDC;
  return {
    env: oidcFromEnv, vars: OIDC_VARS, values: { ...values, on: oidcFromEnv.length ? enabled : !!settings.get('oidc')?.on }, enabled,
    hasSecret: !!clientSecret || (!oidcFromEnv.length && !!settings.get('oidc')?.secret), secretUnreadable: oidcSecretBad,
    redirectUri: redirectUri(req), baseUrl: !!general.baseUrl, linked: db.users.filter(u => u.oidc).length,
    passwordLogin: PASSWORD_LOGIN, passwordEnv: passwordFromEnv, ssoProven: ssoProven(req, user), unlinked: db.users.filter(u => !u.oidc && !u.disabled).length,
  };
}
const oneLine = (v, max = 300) => str(v).replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, max);
function cleanIssuer(v) {
  const s = oneLine(v, 500).replace(/\/\.well-known\/openid-configuration\/?$/, '').replace(/\/+$/, '');
  if (!s) return '';
  let u; try { u = new URL(s); } catch {}
  if (!u || !/^https?:$/.test(u.protocol) || u.username || u.password || u.search || u.hash) throw new HttpError(400, tx('Die Issuer-URL ist ungültig. Beispiel: https://auth.example.com/application/o/mdnotes'));
  return s;
}
// Antwortet unter dieser Adresse ein OIDC-Anbieter? (Client-ID und Secret lassen sich so nicht prüfen, das zeigt erst eine Anmeldung.)
async function probeOidc(issuer) {
  if (!issuer) throw new HttpError(400, tx('Bitte trag die Issuer-URL ein.'));
  let d;
  try { d = await fetchDiscovery(issuer); }
  catch (e) {
    if (e.mismatch) throw new HttpError(400, e.message + ` ${tx('Trag als Issuer-URL genau das ein, was der Anbieter nennt.')}`);
    const why = e.name === 'TimeoutError' ? tx('keine Antwort nach 10 Sekunden') : e instanceof SyntaxError ? tx('die Antwort ist keine OIDC-Beschreibung')
      : { ENOTFOUND: tx('Adresse nicht gefunden'), EAI_AGAIN: tx('Adresse nicht gefunden'), ECONNREFUSED: tx('Verbindung abgelehnt') }[e.cause?.code] || e.cause?.code || (e.message === 'fetch failed' ? tx('nicht erreichbar') : e.message);
    throw new HttpError(422, tx`Unter dieser Adresse antwortet kein OIDC-Anbieter: ${String(why).slice(0, 150)}`);
  }
  if (!d || !['issuer', 'authorization_endpoint', 'token_endpoint', 'jwks_uri'].every(k => typeof d[k] === 'string')) throw new HttpError(422, tx('Der Anbieter antwortet, aber seine OIDC-Beschreibung ist unvollständig.'));
  return { issuer: d.issuer.slice(0, 300) };
}
async function saveOidc(b, by) {
  if (oidcFromEnv.length) throw new HttpError(409, tx`SSO ist über Umgebungsvariablen eingestellt (${oidcFromEnv.join(', ')}) und lässt sich hier nicht ändern.`);
  const old = settings.get('oidc') || {}, issuer = cleanIssuer(b.issuer), gen = oidcGen;
  const scopes = oneLine(b.scopes).split(/\s+/).filter(Boolean).join(' ') || 'openid profile email';
  const next = {
    on: b.on === true, issuer, clientId: oneLine(b.clientId), name: oneLine(b.name, 40) || 'SSO', scopes,
    usernameClaim: oneLine(b.usernameClaim, 100) || 'preferred_username', groupsClaim: oneLine(b.groupsClaim, 200) || 'groups',
    adminGroup: oneLine(b.adminGroup), allowedGroups: oneLine(b.allowedGroups, 2000).split(',').map(s => s.trim()).filter(Boolean),
    defaultRole: b.defaultRole === 'viewer' ? 'viewer' : 'editor', autoCreate: b.autoCreate !== false, autoRedirect: b.autoRedirect === true,
  };
  if (next.on && !(issuer && next.clientId)) throw new HttpError(400, tx('Issuer-URL und Client-ID werden gebraucht.'));
  if (!scopes.split(' ').includes('openid')) throw new HttpError(400, tx('Unter Scopes muss „openid“ stehen.'));
  const force = b.force === true;
  const keepWayIn = () => { if (!next.on && !PASSWORD_LOGIN) throw new HttpError(400, tx('Die Anmeldung mit Passwort ist abgeschaltet. Ohne SSO käme niemand mehr hinein.')); };
  keepWayIn();
  // Secret: neuer Wert, null = entfernen, leer = behalten
  const secret = oneLine(b.clientSecret, 1000);
  if (secret) {
    if (!vault.ready) throw new HttpError(503, tx('Das Client-Secret kann nicht gespeichert werden, weil auf dem Server der geheime Schlüssel fehlt (siehe README).'));
    next.secret = vault.seal(secret, OIDC_CTX);
  } else if (b.clientSecret !== null && old.secret && issuer) {
    // Sonst könnte jemand mit einer fremden Issuer-URL das gespeicherte Secret an sich schicken lassen
    if (issuer !== old.issuer) throw new HttpError(400, tx('Die Issuer-URL hat sich geändert. Bitte gib das Client-Secret neu ein.'));
    if (oidcSecretBad && next.on) throw new HttpError(400, tx('Das gespeicherte Client-Secret ist nicht mehr lesbar. Bitte gib es neu ein.'));
    next.secret = old.secret;
  }
  if (settings.get('oidc') && JSON.stringify(Object.entries(next).sort()) === JSON.stringify(Object.entries(old).sort())) return;   // nichts geändert
  // Ohne Passwort-Anmeldung würde eine falsche Adresse alle aussperren – dann gibt es kein „trotzdem speichern“
  // „Trotzdem“ gilt nur, wenn der Anbieter gerade nicht erreichbar ist (422) – nicht, wenn er sich falsch nennt
  let checked = true;
  if (next.on) try { await probeOidc(issuer); } catch (e) { if (e.status !== 422 || !force || !PASSWORD_LOGIN) throw e; checked = false; }
  await settings.change(() => {
    if (gen !== oidcGen) throw new HttpError(409, tx('Die SSO-Einstellungen wurden gerade von jemand anderem geändert. Bitte neu öffnen.'));
    keepWayIn();   // die Anmeldung mit Passwort kann inzwischen abgeschaltet worden sein
    if (!checked && !PASSWORD_LOGIN) throw new HttpError(409, tx('Die Anmeldung mit Passwort wurde gerade abgeschaltet. Bitte neu öffnen.'));
    return { oidc: next };
  }, loadOidc);
  settings.logChange('SSO', by);
}

function baseUrl(req) {
  return general.baseUrl || requestOrigin(req);
}
const redirectUri = req => env.OIDC_REDIRECT_URI || baseUrl(req) + '/auth/oidc/callback';

async function verifyIdToken(idToken, nonce) {
  const parts = String(idToken).split('.');
  if (parts.length !== 3) throw new Error(tx('Ungültiges ID-Token'));
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
  const data = Buffer.from(parts[0] + '.' + parts[1]);
  const sig = Buffer.from(parts[2], 'base64url');
  const alg = header.alg;
  let ok = false;
  if (/^HS(256|384|512)$/.test(alg)) {
    if (!OIDC.clientSecret) throw new Error(tx('HS-signierte ID-Tokens brauchen ein Client-Secret'));
    const mac = crypto.createHmac('sha' + alg.slice(2), OIDC.clientSecret).update(data).digest();
    ok = mac.length === sig.length && crypto.timingSafeEqual(mac, sig);
  } else {
    if (!/^(RS|PS|ES)(256|384|512)$|^EdDSA$/.test(alg)) throw new Error(`${tx('Nicht unterstützter Signatur-Algorithmus:')} ` + alg);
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
    if (r === null) throw new Error(tx('Kein passender Schlüssel für das ID-Token'));
    ok = r;
  }
  if (!ok) throw new Error(tx('Signatur des ID-Tokens ist ungültig'));
  const d = await getDiscovery();
  const now = Date.now() / 1000;
  if (claims.iss !== d.issuer) throw new Error(tx('Falscher Aussteller (iss) im ID-Token'));
  const aud = [].concat(claims.aud);
  if (!aud.includes(OIDC.clientId)) throw new Error(tx('ID-Token ist nicht für diese Anwendung (aud)'));
  if (aud.length > 1 && claims.azp && claims.azp !== OIDC.clientId) throw new Error(tx('Falscher azp im ID-Token'));
  if (typeof claims.exp !== 'number' || claims.exp < now - 60) throw new Error(tx('ID-Token ist abgelaufen'));
  if (claims.nonce !== nonce) throw new Error(tx('Nonce stimmt nicht überein'));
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
    throw new HttpError(403, tx('Dein Konto ist für MD Notes nicht freigeschaltet (fehlende Gruppe).'));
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
    if (!OIDC.autoCreate) throw new HttpError(403, tx('Für dieses Konto gibt es keinen Benutzer in MD Notes. Bitte einen Administrator fragen.'));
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
  if (user.disabled) throw new HttpError(403, tx('Dieses Konto ist deaktiviert.'));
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
  for await (const c of req) { size += c.length; if (size > 64 * 1024) throw new HttpError(413, tx('Zu groß')); chunks.push(c); }
  let body;
  try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; }
  catch { throw new HttpError(400, tx('Ungültiges JSON')); }
  if (!body || typeof body !== 'object') throw new HttpError(400, tx('Ungültiges JSON'));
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

// Anmeldung ohne zweiten Schritt: Das Konto hat keinen und braucht keinen
async function passwordOnly(req, res, user) {
  rememberDevice(req, res, user);
  startSession(req, res, user, 'password');
  await saveUsersP;
  json(res, 200, { ok: true });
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
    json(res, 200, { setup: db.users.length === 0, password: PASSWORD_LOGIN || db.users.length === 0, passkeys: !!passkeysHere(req), oidc: OIDC.enabled ? { name: OIDC.name } : null,
      baseUrl: general.baseUrl || null, origin: requestOrigin(req) });
    return true;
  }

  // Ersteinrichtung: erster Administrator
  if (p === '/auth/setup' && m === 'POST') {
    if (db.users.length) throw new HttpError(403, tx('Die Einrichtung ist bereits abgeschlossen.'));
    needVault();
    const b = await readJson(req);
    const user = await createUser({ username: b.username, name: b.name, password: b.password, role: 'admin', onlyFirst: true });
    if (needs2fa(user)) json(res, 200, setupStep(req, user));
    else await passwordOnly(req, res, user);
    return true;
  }

  if (p === '/auth/login' && m === 'POST') {
    if (!PASSWORD_LOGIN && db.users.length) throw passwordOff();
    const b = await readJson(req);
    await applyResetFile();
    const name = str(b.username).trim().slice(0, 100), dev = knownDevice(req, byName(name));
    const keys = dev ? ['geraet:' + dev] : ['ip:' + clientIp(req), 'u:' + name.toLowerCase()];
    keys.forEach(checkThrottle);
    const user = await inTurn(async () => {
      keys.forEach(checkThrottle);
      const u = byName(name);
      const ok = u?.passwordHash ? await checkPassword(u, str(b.password), true) : (await verifyPassword(str(b.password), await dummyHash), false);
      if (ok) return u;
      keys.forEach(noteFail);
      throw new HttpError(401, tx('Benutzername oder Passwort ist falsch.'));
    });
    if (!PASSWORD_LOGIN) throw passwordOff();   // während der Prüfung abgeschaltet
    if (user.disabled) throw new HttpError(403, tx('Dieses Konto ist deaktiviert.'));
    keys.forEach(k => fails.delete(k));
    // Passwort stimmt. Mit zweitem Faktor (eingerichtet oder Pflicht) ist man aber erst nach dem nächsten Schritt angemeldet.
    if (hasSecond(user)) {
      const here = passkeysHere(req);
      json(res, 200, { step: 'code', token: newTicket(user, 'code'), totp: !!user.totp, passkey: keysOf(user).some(k => k.rpId === here), recoveryLeft: (user.recovery || []).length });
    } else if (needs2fa(user)) {
      needVault();
      json(res, 200, setupStep(req, user));
    } else await passwordOnly(req, res, user);
    return true;
  }

  // Passkey: Aufgabe für den Browser – ohne Ticket zum direkten Anmelden, mit Ticket als zweiter Schritt bzw. zum Einrichten
  if (p === '/auth/passkey/options' && m === 'POST') {
    const b = await readJson(req);
    if (!b.token) { json(res, 200, askOptions(req, 'login')); return true; }
    const { t, user } = useTicket(b.token, ['code', 'setup']), ctx = `${t.kind}:${sha(str(b.token))}`;
    json(res, 200, t.kind === 'setup' ? createOptions(req, ctx, user) : askOptions(req, ctx, user));
    return true;
  }
  if (p === '/auth/passkey/login' && m === 'POST') {
    const b = await readJson(req);
    await applyResetFile();
    const user = checkPasskey(b.passkey, 'login');
    if (user.disabled) throw new HttpError(403, tx('Dieses Konto ist deaktiviert.'));
    rememberDevice(req, res, user);
    startSession(req, res, user, 'passkey');
    await saveUsersP;
    json(res, 200, { ok: true });
    return true;
  }

  // Schritt 2: Code aus der App, Passkey oder Wiederherstellungscode – bzw. App oder Passkey neu einrichten
  if (p === '/auth/2fa' && m === 'POST') {
    const b = await readJson(req);   // Tickets gibt es nur nach einem erlaubten ersten Schritt
    const { t, user, drop } = useTicket(b.token, ['code', 'setup']);
    if (t.kind === 'setup' ? hasSecond(user) : !hasSecond(user)) { drop(); throw new HttpError(410, tx('Die 2FA dieses Kontos wurde inzwischen geändert. Bitte melde dich noch einmal an.')); }
    if (++t.tries > TICKET_TRIES) { drop(); throw new HttpError(410, tx('Zu viele falsche Codes. Bitte melde dich noch einmal an.')); }
    const ctx = `${t.kind}:${sha(str(b.token))}`;
    let recovery, used;
    if (t.kind === 'setup') recovery = b.passkey ? addPasskey(req, user, b.passkey, b.name, ctx) : confirmSecret(user, t.secret, b.code);
    else if (b.passkey) checkPasskey(b.passkey, ctx, user);
    else used = checkSecond(user, b.code);
    drop();
    rememberDevice(req, res, user);
    startSession(req, res, user, '2fa');   // speichert auch den Benutzer (verbrauchter Code, neuer Schlüssel)
    await saveUsersP;
    json(res, 200, { ok: true, recovery, usedRecovery: used === 'recovery', recoveryLeft: user.recovery.length });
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
    if (!OIDC.enabled) return loginError(res, tx('OIDC ist nicht eingerichtet.')), true;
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
      loginError(res, e.mismatch ? tx('SSO ist falsch eingerichtet. Bitte informiere einen Administrator.') : tx('Der Anmeldedienst ist nicht erreichbar.'));
    }
    return true;
  }

  if (p === '/auth/oidc/callback' && m === 'GET') {
    const sp = url.searchParams;
    const state = sp.get('state') || '';
    const st = pending.get(state);
    pending.delete(state);
    addCookie(res, cookieStr(req, 'mdn_oidc', '', 0));
    if (!st || st.exp < Date.now() || parseCookies(req).mdn_oidc !== state) return loginError(res, tx('Die Anmeldung ist abgelaufen. Bitte erneut versuchen.')), true;
    if (sp.get('error')) return loginError(res, `${tx('Anmeldung abgebrochen:')} ` + (sp.get('error_description') || sp.get('error'))), true;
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
      if (!r.ok || !tok.id_token) throw new Error(`${tx('Token-Abruf fehlgeschlagen:')} ` + (tok.error_description || tok.error || 'HTTP ' + r.status));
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
      loginError(res, e instanceof HttpError ? e.message : `${tx('Anmeldung fehlgeschlagen:')} ` + e.message);
    }
    return true;
  }
  return false;
}

// Geschützte Benutzer-API: /api/me, /api/users
async function handleApi(req, res, url, user) {
  const p = url.pathname, m = req.method;

  if (p === '/api/me' && m === 'GET') {
    json(res, 200, { user: { ...publicUser(user), passkeyList: passkeyList(req, user) }, passwordLogin: PASSWORD_LOGIN, passkeys: !!passkeysHere(req), require2fa: general.require2fa, oidc: OIDC.enabled ? { name: OIDC.name } : null });
    return true;
  }
  if (p === '/api/me' && m === 'POST') {
    const b = await readJson(req);
    const newName = cleanName(b.name);
    if (newName && newName !== user.name) {
      if (nameTaken(newName, user)) throw new HttpError(409, tx('So heißt schon ein anderes Konto. Bitte wähl einen anderen Anzeigenamen.'));
      user.name = newName;
    }
    if (typeof b.email === 'string' && cleanEmail(b.email) !== (user.email || '')) {
      const mail = cleanEmail(b.email);
      if (/@mdnotes\.local$/i.test(mail) || (mail && db.users.some(u => u !== user && (u.email || '').toLowerCase() === mail.toLowerCase())))
        throw new HttpError(409, tx('Diese E-Mail-Adresse kann nicht verwendet werden.'));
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
      if (LANGS.includes(b.prefs.lang)) pr.lang = b.prefs.lang; else if (b.prefs.lang === 'auto') delete pr.lang;   // auto = Sprache des Browsers
      user.prefs = pr;
    }
    if (b.newPassword !== undefined) {
      // SSO-Konten: kein selbst gesetztes Passwort. Sonst käme man nach einer Sperre beim Anbieter weiter hinein,
      // und eine gestohlene Sitzung ließe sich in einen dauerhaften Zugang verwandeln.
      if (!user.passwordHash) throw new HttpError(403, keysOf(user).length ? tx('Dein Konto hat kein Passwort.') : tx('Du meldest dich über SSO an. Ein Passwort kann nur ein Administrator vergeben.'));
      await confirmPassword(user, str(b.currentPassword), tx('Das aktuelle Passwort ist falsch.'));
      checkPasswordRules(b.newPassword);
      user.passwordHash = await hashPassword(b.newPassword);
      dropSessionsOf(user.id, req.sessionKey);
    }
    await saveUsers();
    json(res, 200, { ok: true, user: publicUser(user) });
    return true;
  }

  if (p === '/api/me/confirm' && m === 'POST') {
    const b = await readJson(req);
    // Eine neue SSO-Anmeldung zählt ebenfalls als Bestätigung (startSession)
    if (!PASSWORD_LOGIN || !(user.passwordHash || keysOf(user).length)) throw new HttpError(400, tx('Melde dich zur Bestätigung noch einmal über SSO an.'));
    await confirmIdentity(req, user, b);
    const s = sessions[req.sessionKey];
    if (s) { s.sudo = Date.now(); saveSessions(); }
    await saveUsers();
    json(res, 200, { ok: true });
    return true;
  }

  // Anmeldewege im eigenen Konto. Jede Änderung braucht eine frische Bestätigung (confirmIdentity).
  if (p.startsWith('/api/me/2fa/') && m === 'POST') {
    const b = await readJson(req);
    if (!user.passwordHash) throw new HttpError(400, tx('Die 2FA gibt es nur bei Anmeldung mit Passwort.'));
    if (p === '/api/me/2fa/start') {
      needVault();
      await confirmIdentity(req, user, b);
      const secret = totp.newSecret();
      json(res, 200, { token: newTicket(user, 'change', { secret, sess: req.sessionKey }), ...setupInfo(user, secret) });
      return true;
    }
    if (p === '/api/me/2fa/confirm') {
      const { t, user: owner, drop } = useTicket(b.token, ['change']);
      if (owner.id !== user.id || t.sess !== req.sessionKey) throw new HttpError(410, tx('Dieser Schritt ist abgelaufen. Bitte fang noch einmal an.'));
      if (++t.tries > TICKET_TRIES) { drop(); throw new HttpError(410, tx('Zu viele falsche Codes. Bitte fang noch einmal an.')); }
      const recovery = confirmSecret(user, t.secret, b.code);
      drop(); dropTicketsOf(user.id); dropSessionsOf(user.id, req.sessionKey);   // andere Geräte müssen sich neu anmelden
      upgradeSession(req);
      await saveUsers();
      json(res, 200, { ok: true, recovery });
      return true;
    }
    if (p === '/api/me/2fa/disable') {
      if (!user.totp) throw new HttpError(400, tx('Codes aus der App sind nicht eingerichtet.'));
      if (needs2fa(user) && !keysOf(user).length) throw new HttpError(400, tx('Für dein Konto ist ein zweiter Faktor Pflicht. Richte zuerst einen Passkey ein.'));
      await confirmIdentity(req, user, b);
      if (needs2fa(user) && !keysOf(user).length) throw new HttpError(409, tx('Die Anmeldung wurde inzwischen geändert.'));
      user.totp = null;
      if (!hasSecond(user)) user.recovery = [];
      dropTicketsOf(user.id);
      await saveUsers();
      json(res, 200, { ok: true });
      return true;
    }
    if (p === '/api/me/2fa/recovery') {
      if (!hasSecond(user)) throw new HttpError(400, tx('Für dieses Konto ist noch keine 2FA eingerichtet.'));
      if (b.passkey) checkPasskey(b.passkey, confirmCtx(req, user), user); else checkSecond(user, b.code);
      const recovery = newRecoveryFor(user);
      await saveUsers();
      json(res, 200, { ok: true, recovery });
      return true;
    }
  }

  // Passkeys und Passwort im eigenen Konto
  if (/^\/api\/me\/(passkeys|password)\//.test(p) && m === 'POST') {
    const b = await readJson(req), here = keysOf(user);
    // Reine SSO-Konten nicht: Sonst käme man nach einer Sperre beim Anbieter mit dem Passkey weiter hinein
    if (!user.passwordHash && !here.length) throw new HttpError(403, tx('Du meldest dich über SSO an. Passkeys verwaltest du dort.'));
    const regCtx = `new:${user.id}:${req.sessionKey}`;
    if (p === '/api/me/passkeys/ask') { json(res, 200, askOptions(req, confirmCtx(req, user), user)); return true; }
    if (p === '/api/me/passkeys/start') {
      relyingParty(req);
      await confirmIdentity(req, user, b);
      saveUsers();
      json(res, 200, createOptions(req, regCtx, user));
      return true;
    }
    if (p === '/api/me/passkeys/add') {
      const first = !hasSecond(user);
      const recovery = addPasskey(req, user, b.passkey, b.name, regCtx);
      if (first) { dropTicketsOf(user.id); dropSessionsOf(user.id, req.sessionKey); }   // ab jetzt reicht das Passwort allein nicht mehr
      upgradeSession(req);
      await saveUsers();
      json(res, 200, { ok: true, recovery });
      return true;
    }
    if (p === '/api/me/passkeys/remove') {
      const id = str(b.id);
      const check = () => {
        if (!keysOf(user).some(k => k.id === id)) throw new HttpError(404, tx('Diesen Passkey gibt es nicht mehr.'));
        if (keysOf(user).length > 1) return;
        if (!user.passwordHash) throw new HttpError(400, tx('Das ist dein einziger Zugang. Richte zuerst einen weiteren Passkey ein oder setz ein Passwort.'));
        if (needs2fa(user) && !user.totp) throw new HttpError(400, tx('Für dein Konto ist ein zweiter Faktor Pflicht. Richte zuerst die Authenticator-App oder einen weiteren Passkey ein.'));
      };
      check();
      await confirmIdentity(req, user, b);
      check();   // während der Bestätigung kann sich etwas geändert haben
      user.passkeys = keysOf(user).filter(k => k.id !== id);
      if (!hasSecond(user)) user.recovery = [];
      dropTicketsOf(user.id); dropSessionsOf(user.id, req.sessionKey);   // das Gerät ist vielleicht verloren
      await saveUsers();
      json(res, 200, { ok: true });
      return true;
    }
    // Passwort löschen: nur mit frisch bestätigtem Passkey. Damit steht fest, dass er funktioniert.
    if (p === '/api/me/password/remove') {
      if (!user.passwordHash) throw new HttpError(400, tx('Dein Konto hat kein Passwort.'));
      if (!here.length) throw new HttpError(400, tx('Richte zuerst einen Passkey ein.'));
      checkPasskey(b.passkey, confirmCtx(req, user), user);
      user.passwordHash = null; user.totp = null; user.recovery = [];   // beides gilt nur zusammen mit einem Passwort
      dropTicketsOf(user.id); dropSessionsOf(user.id, req.sessionKey);
      await saveUsers();
      json(res, 200, { ok: true, user: publicUser(user) });
      return true;
    }
    if (p === '/api/me/password/set') {
      if (user.passwordHash) throw new HttpError(400, tx('Dein Konto hat schon ein Passwort.'));
      checkPasswordRules(b.newPassword);
      checkPasskey(b.passkey, confirmCtx(req, user), user);
      user.passwordHash = await hashPassword(b.newPassword);
      const recovery = newRecoveryFor(user);
      dropTicketsOf(user.id);
      await saveUsers();
      json(res, 200, { ok: true, recovery });
      return true;
    }
  }

  // Anmelde-Einstellungen
  if (p === '/api/settings/general' && (m === 'GET' || m === 'PUT')) {
    if (user.role !== 'admin') throw new HttpError(403, tx('Nur für Administratoren.'));
    if (m === 'PUT') { needSudo(req); await saveGeneral(req, await readJson(req), user); }
    json(res, 200, generalView(req));
    return true;
  }
  if (p === '/api/settings/password' && m === 'PUT') {
    if (user.role !== 'admin') throw new HttpError(403, tx('Nur für Administratoren.'));
    needSudo(req);
    await setPasswordLogin(req, user, (await readJson(req)).allowed);
    json(res, 200, oidcView(req, user));
    return true;
  }
  if (p === '/api/settings/oidc' || p === '/api/settings/oidc/test') {
    if (user.role !== 'admin') throw new HttpError(403, tx('Nur für Administratoren.'));
    if (p.endsWith('/test') && m === 'POST') {
      const b = await readJson(req);
      json(res, 200, { ok: true, ...await probeOidc(oidcFromEnv.length ? OIDC.issuer : cleanIssuer(b.issuer)) });
      return true;
    }
    if (p.endsWith('/oidc') && m === 'PUT') { needSudo(req); await saveOidc(await readJson(req), user); }
    else if (m !== 'GET' || p.endsWith('/test')) return false;
    json(res, 200, oidcView(req, user));
    return true;
  }

  if (p.startsWith('/api/users')) {
    if (user.role !== 'admin') throw new HttpError(403, tx('Nur für Administratoren.'));
    if (m !== 'GET') needSudo(req);
    if (p === '/api/users' && m === 'GET') {
      json(res, 200, { users: db.users.map(publicUser), roles: ROLES, totpUnreadable: db.users.filter(u => u.totp && !vault.isCurrent(u.totp.secret)).length, oidc: OIDC.enabled ? { name: OIDC.name, adminGroup: OIDC.adminGroup } : null });
      return true;
    }
    if (p === '/api/users' && m === 'POST') {
      const b = await readJson(req);
      if (!b.password && !OIDC.enabled) throw new HttpError(400, tx('Bitte ein Passwort vergeben.'));
      const u = await createUser({ username: b.username, name: b.name, email: b.email, role: b.role || 'editor', password: b.password || null });
      json(res, 201, { ok: true, user: publicUser(u) });
      return true;
    }
    const mm = /^\/api\/users\/([\w-]+)$/.exec(p);
    if (mm) {
      const target = findUser(mm[1]);
      if (!target) throw new HttpError(404, tx('Benutzer nicht gefunden.'));
      if (m === 'PATCH') {
        const b = await readJson(req);
        const lastAdmin = target.role === 'admin' && admins().length <= 1;
        if (b.reset2fa && target.id !== user.id && !b.password && !target.passwordHash && !target.oidc)
          throw new HttpError(400, tx('Dieses Konto hat kein Passwort. Vergib gleichzeitig ein neues, sonst kommt niemand mehr hinein.'));
        if (b.role !== undefined) {
          if (!ROLES.includes(b.role)) throw new HttpError(400, tx('Ungültige Rolle.'));
          if (lastAdmin && b.role !== 'admin') throw new HttpError(400, tx('Es muss mindestens einen Administrator geben.'));
          target.role = b.role;
        }
        if (b.disabled !== undefined) {
          if (target.id === user.id) throw new HttpError(400, tx('Du kannst dich nicht selbst deaktivieren.'));
          if (lastAdmin && b.disabled) throw new HttpError(400, tx('Es muss mindestens einen Administrator geben.'));
          target.disabled = !!b.disabled;
          if (target.disabled) dropSessionsOf(target.id);
        }
        if (cleanName(b.name)) target.name = cleanName(b.name);
        // Nur eine wirklich geänderte Adresse gilt als vom Administrator eingetragen (das Formular schickt sie immer mit)
        if (typeof b.email === 'string' && cleanEmail(b.email) !== (target.email || '')) { target.email = cleanEmail(b.email); delete target.emailBySelf; }
        if (b.username !== undefined && b.username !== target.username) {
          const n = cleanUsername(b.username);
          if (byName(n) && byName(n) !== target) throw new HttpError(409, tx('Benutzername ist bereits vergeben.'));
          target.username = n;
        }
        if (b.password) {
          checkPasswordRules(b.password);
          target.passwordHash = await hashPassword(b.password);
          dropSessionsOf(target.id, target.id === user.id ? req.sessionKey : undefined);
        }
        if (b.unlinkSso) target.oidc = null;
        if (b.reset2fa) {
          if (target.id === user.id) throw new HttpError(400, tx('Deine eigene 2FA änderst du unter „Mein Konto“.'));
          clearSecond(target, txLog`durch ${user.username}`);
        }
        await saveUsers();
        json(res, 200, { ok: true, user: publicUser(target) });
        return true;
      }
      if (m === 'DELETE') {
        if (target.id === user.id) throw new HttpError(400, tx('Du kannst dich nicht selbst löschen.'));
        if (target.role === 'admin' && admins().length <= 1) throw new HttpError(400, tx('Es muss mindestens einen Administrator geben.'));
        db.users = db.users.filter(u => u !== target);
        dropTicketsOf(target.id);
        dropSessionsOf(target.id);
        await saveUsers();
        // erst danach seine privaten Dateien entfernen (er kann sich ab jetzt nicht mehr anmelden)
        let removed = null;
        if (hooks.userDeleted) {
          try { removed = await hooks.userDeleted(target); }
          catch (e) { console.error(txLog('Private Dateien konnten nicht gelöscht werden:'), e.message); removed = { error: true }; }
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

module.exports = { init, flush, getUser, handlePublic, handleApi, canWrite, HttpError, publicUser, DATA_DIR, setHooks, needSudo };
