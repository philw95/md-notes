// MD Notes – users, sessions and login (password + OIDC)
// No external dependencies.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const net = require('net');
const totp = require('./totp');
const passkey = require('./passkey');
const vaultLib = require('./vault');
const settings = require('./settings');
const { readAllowed } = require('./public/video');
const { FORMATS } = require('./public/tasks');
const { version } = require('./package.json');
const { LANGS, tx, txLog } = require('./i18n');
const { replace } = require('./notefile');

const env = process.env;
const { DATA_DIR, general } = settings;   // general: BASE_URL, SESSION_DAYS, REQUIRE_2FA … – can change while running
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const COOKIE = 'mdn_session';
const ROLES = ['admin', 'editor', 'viewer'];
const bool = (v, d) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(v));

// SSO data comes either from the environment or from the app (settings.json), never mixed: as soon as one of these variables
// is set, only the environment counts, and the app only shows the values.
const OIDC_VARS = { issuer: 'OIDC_ISSUER', clientId: 'OIDC_CLIENT_ID', clientSecret: 'OIDC_CLIENT_SECRET', name: 'OIDC_NAME', scopes: 'OIDC_SCOPES',
  usernameClaim: 'OIDC_USERNAME_CLAIM', groupsClaim: 'OIDC_GROUPS_CLAIM', adminGroup: 'OIDC_ADMIN_GROUP', allowedGroups: 'OIDC_ALLOWED_GROUPS',
  defaultRole: 'OIDC_DEFAULT_ROLE', autoCreate: 'OIDC_AUTO_CREATE', linkEmail: 'OIDC_LINK_EMAIL', autoRedirect: 'OIDC_AUTO_REDIRECT' };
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
  linkEmail: bool(env.OIDC_LINK_EMAIL, true),
  autoRedirect: bool(env.OIDC_AUTO_REDIRECT, false),
  get configured() { return !!(this.on && this.issuer && this.clientId); },
  get enabled() { return this.configured && allow('sso'); },
};

// Ways to sign in that are allowed. Order: LOGIN_METHODS → PASSWORD_LOGIN (deprecated) → settings.json → all.
//   password: with a second step if it is set up or required (a passkey can be that step, even without “passkey” here)
//   passkey:  directly with a passkey. Without “password”, a password only serves to set up the first passkey (see startPassword)
const WAYS = ['password', 'passkey', 'sso'];
const ALL_WAYS = WAYS.join(',');
const methodsEnv = settings.fromEnv('LOGIN_METHODS'), oldEnv = settings.fromEnv('PASSWORD_LOGIN');
const waysFromEnv = methodsEnv ? 'LOGIN_METHODS' : oldEnv ? 'PASSWORD_LOGIN' : '';
let ways = new Set(WAYS);
const allow = w => ways.has(w);
// A typo must neither lock everyone out nor silently allow something → better not start
function readWays(value, where) {
  const list = String(value).toLowerCase().split(/[\s,]+/).filter(Boolean).map(w => ({ passwords: 'password', passkeys: 'passkey', oidc: 'sso' }[w] || w));
  const wrong = list.find(w => !WAYS.includes(w));
  if (!list.length || wrong !== undefined) {
    console.error(`\n${txLog`ERROR: ${where} contains “${wrong ?? ''}”. Possible are password, passkey and sso, separated by commas, e.g. passkey,sso.`}\n`);
    process.exit(1);
  }
  return new Set(WAYS.filter(w => list.includes(w)));
}
async function loadWays() {
  if (oldEnv) {
    const same = bool(oldEnv, true) ? ALL_WAYS : 'sso';
    if (!methodsEnv) ways = readWays(same, 'PASSWORD_LOGIN');
    console.warn(methodsEnv ? txLog('PASSWORD_LOGIN is deprecated and is ignored because LOGIN_METHODS is set. Please remove it.')
      : txLog`PASSWORD_LOGIN is deprecated and will be removed in a later version. Please use this instead: LOGIN_METHODS=${same}`);
  }
  if (methodsEnv) ways = readWays(methodsEnv, 'LOGIN_METHODS');
  // The app used to save “passwordLogin” – take it over once
  const saved = settings.get('loginMethods'), old = settings.get('passwordLogin');
  if (saved === undefined && old !== undefined)
    await settings.change(() => ({ passwordLogin: undefined, loginMethods: String(old) === 'false' ? 'sso' : undefined })).catch(e => console.error('settings.json:', e.message));
  const now = str(settings.get('loginMethods')) || (Array.isArray(saved) ? saved.join() : '') || (String(old) === 'false' ? 'sso' : '');   // empty = not set
  if (!waysFromEnv && now.trim()) ways = readWays(now, txLog`“${'loginMethods'}” in settings.json`);
}
const wayNames = () => WAYS.filter(allow).map(w => ({ password: txLog('Password'), passkey: 'Passkey', sso: 'SSO' })[w]).join(', ');

// Input from requests: only real text/numbers, everything else (objects, lists …) counts as empty
const str = v => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// ---------- Storage ----------

let db = { users: [] };
let sessions = {}; // sha256(sid) -> { uid, exp, created }

const writeJson = (file, data) => replace(file, JSON.stringify(data, null, 2), { mode: 0o600 });
let saveUsersP = Promise.resolve();
// Whoever waits for it also gets the error: with a full disk, the app must not say “saved” although a restart would undo the change
const saveUsers = () => {
  const p = saveUsersP.then(() => writeJson(USERS_FILE, db));
  saveUsersP = p.catch(e => console.error('users.json:', e.message));
  return p;
};
const saveUsersLater = () => { saveUsers().catch(() => {}); };   // for side effects of signing in, which must work even then
let sessTimer = null;
const saveSessions = () => { clearTimeout(sessTimer); sessTimer = setTimeout(() => writeJson(SESSIONS_FILE, sessions).catch(() => {}), 500); };

// On shutdown: save sessions and user data that have not been written yet
async function flush() {
  if (sessTimer) { clearTimeout(sessTimer); sessTimer = null; await writeJson(SESSIONS_FILE, sessions).catch(e => console.error('sessions.json:', e.message)); }
  await saveUsersP;
}

async function init() {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  // Only a MISSING file means “no users yet”. If it is damaged or unreadable, the server does not start –
  // otherwise the initial setup would be open and the next visitor could make themselves administrator.
  try {
    db = JSON.parse(await fsp.readFile(USERS_FILE, 'utf8'));
    if (!db || !Array.isArray(db.users)) throw new Error(tx('unexpected content'));
  } catch (e) {
    if (e.code !== 'ENOENT') {
      console.error(`\n${txLog`ERROR: ${USERS_FILE} can’t be read (${e.code || e.message}).\nMD Notes does not start, so that nobody can take over the initial setup. Restore the file from a backup.`}\n`);
      process.exit(1);
    }
    db = { users: [] };
  }
  // Recovery codes belong to the account, not just to the authenticator app
  for (const u of db.users) if (u.totp && u.totp.recovery) { u.recovery = u.totp.recovery; delete u.totp.recovery; }
  await loadWays();
  await openVault();
  await loadOidc();
  await joinSsoSwitches();
  try { sessions = JSON.parse(await fsp.readFile(SESSIONS_FILE, 'utf8')); } catch { sessions = {}; }
  const now = Date.now();
  for (const [k, s] of Object.entries(sessions)) if (s.exp < now) delete sessions[k];
  capSessions();

  // Create the first admin from environment variables (ADMIN_USER/ADMIN_PASS or formerly: AUTH_USER/AUTH_PASS)
  const u = env.ADMIN_USER || env.AUTH_USER, p = env.ADMIN_PASS || env.AUTH_PASS;
  if (!db.users.length && u && p) {
    if (/^(bitte-aendern|changeme|geheim|password|passwort|adminadmin)$/i.test(p) && env.NODE_ENV === 'production') {
      console.error(`\n${txLog('ERROR: ADMIN_PASS is still an example value. Set your own password – otherwise anyone could sign in as an administrator.')}\n`);
      process.exit(1);
    }
    await createUser({ username: u, name: u, role: 'admin', password: p });
    console.log(txLog`Administrator “${u}” was created.`);
  }
  if (ways.size < WAYS.length) console.log(txLog`Allowed ways to sign in: ${wayNames()} (${waysFromEnv || 'settings.json'}).`);
  if (onlySso() && !OIDC.enabled) console.error(txLog`ATTENTION: Only SSO is allowed, but SSO is not set up – nobody can sign in. Set LOGIN_METHODS=${ALL_WAYS} and restart.`);
  if (passkeyOnly()) {
    let u; try { u = general.baseUrl && new URL(general.baseUrl); } catch {}
    if (!u) console.warn(txLog('Passkeys are required and only work over HTTPS with a domain name. Set BASE_URL so that the address is fixed.'));
    else if (!goodForPasskeys(u)) console.error(txLog`ATTENTION: Passkeys need HTTPS and a domain name, but BASE_URL is ${general.baseUrl} – nobody can sign in with a passkey. Correct it, or set LOGIN_METHODS=${ALL_WAYS} and restart.`);
  }
  if (allow('password') && general.require2fa === 'off') console.warn(txLog('WARNING: Two-factor authentication is not required for anyone, not even for administrators (REQUIRE_2FA). This is not recommended: a guessed or stolen password is then enough for full access.'));
  if (OIDC.enabled) console.log(txLog`OIDC login active (${OIDC.issuer}).`);
  for (const names of sharedMails()) console.warn(txLog`WARNING: These accounts share an email address: ${names.join(', ')}. Please change it in the user management.`);
  if (!db.users.length) console.log(txLog('No users yet – an administrator is created on the first visit.'));
}

// ---------- Store 2FA keys encrypted ----------

let vault = null, unreadable = 0;   // unreadable: accounts whose entry does not match the key
async function openVault() {
  const has = db.users.some(u => u.totp && String(u.totp.secret).startsWith('enc1:')) || (!oidcFromEnv.length && !!settings.get('oidc')?.secret);
  // With SSO only there is no 2FA in MD Notes – then it also works without a key
  try { vault = vaultLib.open({ env, required: !onlySso(), hasEncrypted: has }); }
  catch (e) {
    if (!(e instanceof vaultLib.VaultError)) throw e;
    console.error(`\n${txLog`ERROR: ${e.message}`}\n`);
    process.exit(1);
  }
  // From here on the key is only needed in memory – child processes such as git should not inherit it
  delete env.SECRET_KEY; delete env.SECRET_KEY_OLD;
  // Convert existing entries: plain text → encrypted, old key (SECRET_KEY_OLD) → current one
  let moved = 0;
  for (const u of db.users) {
    if (!u.totp || !vault.ready || vault.isCurrent(u.totp.secret)) continue;
    let plain;
    try { plain = secretOf(u); } catch { unreadable++; continue; }
    const sealed = vault.seal(plain, u.id);
    if (vault.unseal(sealed, u.id) !== plain) throw new Error(tx('Encryption failed'));   // never replace unchecked
    u.totp.secret = sealed; moved++;
  }
  if (moved) { await writeJson(USERS_FILE, db); console.log(txLog`2FA keys of ${moved} user(s) encrypted.`); }
  if (unreadable) console.error(`${txLog`ERROR: The 2FA keys of ${unreadable} user(s) do not match the configured SECRET_KEY.`}\n`
    + `  ${txLog('Enter the previous key. Until then, only recovery codes are valid for these accounts. If it is lost: README, “Secret key”.')}`);
}
const secretOf = u => (vault.isSealed(u.totp.secret) ? vault.unseal(u.totp.secret, u.id) : u.totp.secret);
// Without a key (only possible with LOGIN_METHODS=sso) don't set anything up – nothing is ever stored in plain text
function needVault() {
  if (!vault.ready) throw new HttpError(503, tx('Two-factor authentication can’t be set up because the secret key is missing on the server (see README).'));
}

// ---------- Passwords ----------

// scrypt with the minimum values recommended by OWASP (16 MB, 5 passes). The values are part of every hash,
// so older hashes stay readable and are renewed at the next login.
const COST = { N: 16384, r: 8, p: 5 };
const scrypt = (pw, salt, len, opts) => new Promise((resolve, reject) =>
  crypto.scrypt(pw, salt, len, opts, (err, key) => err ? reject(err) : resolve(key)));

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, 64, COST);
  return `scrypt$${COST.N}$${COST.r}$${COST.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}
// Cost of a stored hash, measured in passes with the current values
const roundsOf = stored => { const [, N, r, p] = stored.split('$'); return (N * r * p) / (COST.N * COST.r); };

async function verifyPassword(pw, stored) {
  const parts = (stored || '').split('$');
  if (parts[0] !== 'scrypt' || parts.length !== 6) return false;
  try {
    const [, N, r, p, salt, hash] = parts;
    const expected = Buffer.from(hash, 'base64'), saltBuf = Buffer.from(salt, 'base64');
    const ok = crypto.timingSafeEqual(await scrypt(pw, saltBuf, expected.length, { N: +N, r: +r, p: +p }), expected);
    // For older hashes, make up for the missing passes – otherwise the faster answer reveals that the account exists
    const rest = Math.round(COST.p - roundsOf(stored));
    if (!ok && rest > 0) await scrypt(pw, saltBuf, 64, { ...COST, p: rest });
    return ok;
  } catch { return false; }
}
// Check the password of an account; with `renew`, an older hash is replaced by a stronger one.
// If the password was changed during the check, the new one counts.
async function checkPassword(user, pw, renew = false) {
  for (;;) {
    const stored = user.passwordHash;
    if (!(await verifyPassword(pw, stored))) return false;
    const fresh = renew && roundsOf(stored) < COST.p ? await hashPassword(pw) : stored;
    if (user.passwordHash !== stored) continue;
    if (fresh !== stored) { user.passwordHash = fresh; saveUsersLater(); }
    return true;
  }
}
// Dummy hash so that unknown users take as long as wrong passwords
const dummyHash = hashPassword(crypto.randomBytes(8).toString('hex'));

// At most two password checks at the same time, the rest waits: this way the lock after failed attempts also works with
// many simultaneous requests, and saving notes is not slowed down.
let checking = 0;
const waiting = [];
async function inTurn(fn) {
  if (checking < 2) checking++;
  else {
    if (waiting.length >= 200) throw new HttpError(503, tx('Too many sign-ins are running right now. Please try again in a moment.'));
    await new Promise(resolve => waiting.push(resolve));
  }
  try { return await fn(); }
  finally { const next = waiting.shift(); if (next) next(); else checking--; }
}

function checkPasswordRules(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw new HttpError(400, tx('The password must have at least 8 characters.'));
}

// ---------- Users ----------

const publicUser = u => u && ({
  id: u.id, username: u.username, name: u.name || u.username, email: u.email || '', role: u.role,
  sso: !!u.oidc, hasPassword: pwOf(u), startPassword: startPassword(u), disabled: !!u.disabled, created: u.created, lastLogin: u.lastLogin || null,
  prefs: u.prefs || {},
  // only the status – keys and recovery codes never leave the server through this interface
  totp: !!u.totp, passkeys: keysOf(u).length, recoveryLeft: (u.recovery || []).length, need2fa: needs2fa(u),
  linkUntil: linkOpen(u) ? u.link.exp : null,   // a one-time link is waiting to be used
});
const keysOf = u => u.passkeys || [];
const hasSecond = u => !!u.totp || keysOf(u).length > 0;
// Can the account sign in with its password? If passwords are not allowed, a saved one doesn't count
const pwOf = u => allow('password') && !!u.passwordHash;
// Passkeys but no passwords: whoever has no passkey yet uses the password one last time to set up the first one
const passkeyOnly = () => allow('passkey') && !allow('password');
const onlySso = () => !allow('password') && !allow('passkey');
const startPassword = u => passkeyOnly() && !!u.passwordHash && !keysOf(u).length;
// Without a password (passkey or SSO only) the question doesn't arise: a passkey is already both, with SSO the provider decides
const needs2fa = u => pwOf(u) && (general.require2fa === 'all' || (general.require2fa === 'admin' && u.role === 'admin'));
// Names end up in Git, in “last edited” and in the live display: no control characters
const cleanName = s => str(s).replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
const cleanEmail = s => str(s).replace(/[\x00-\x20\x7f<>]/g, '').slice(0, 200);
// Does another account already have this name? (display name or username)
const plainName = s => String(s || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const nameTaken = (name, self) => db.users.some(u => u !== self && [u.name, u.username].some(x => plainName(x) === plainName(name)));
// An email address belongs to one account only (upper/lower case doesn't matter). Returns the other account that has it.
const mailOwner = (mail, self) => (mail ? db.users.find(u => u !== self && (u.email || '').toLowerCase() === mail.toLowerCase()) : undefined);
const mailTaken = u => new HttpError(409, tx`The account “${u.username}” already has this email address.`);   // only for administrators
// Accounts from earlier versions that still share an address: [[username, username], …]
function sharedMails() {
  const by = new Map();
  for (const u of db.users) if (u.email) by.set(u.email.toLowerCase(), [...(by.get(u.email.toLowerCase()) || []), u.username]);
  return [...by.values()].filter(names => names.length > 1);
}
const findUser = id => db.users.find(u => u.id === id);
const byName = name => db.users.find(u => u.username.toLowerCase() === String(name).toLowerCase());
const admins = () => db.users.filter(u => u.role === 'admin' && !u.disabled);

function cleanUsername(s) {
  s = str(s).trim().replace(/\s+/g, '.').replace(/[^\p{L}\p{N}._@-]/gu, '');
  if (!s || s.length > 64) throw new HttpError(400, tx('Invalid username (letters, numbers, . _ - @).'));
  return s;
}

async function createUser({ username, name, email, role, password, oidc, onlyFirst }) {
  username = cleanUsername(username);
  name = cleanName(name); email = cleanEmail(email);
  if (byName(username)) throw new HttpError(409, tx('The username is already taken.'));
  if (mailOwner(email)) throw mailTaken(mailOwner(email));
  if (!ROLES.includes(role)) throw new HttpError(400, tx('Invalid role.'));
  if (password) checkPasswordRules(password);
  const passwordHash = password ? await hashPassword(password) : null;
  // The same request may have run in parallel while hashing → check again right before adding
  if (byName(username)) throw new HttpError(409, tx('The username is already taken.'));
  if (mailOwner(email)) throw mailTaken(mailOwner(email));
  if (onlyFirst && db.users.length) throw new HttpError(403, tx('The setup is already completed.'));
  const user = {
    id: crypto.randomUUID(), username, name: name || username, email,
    role, passwordHash, totp: null, passkeys: [], recovery: [], oidc: oidc || null, created: Date.now(), lastLogin: null,
  };
  db.users.push(user);
  try { await saveUsers(); } catch (e) { db.users = db.users.filter(u => u !== user); throw e; }
  return user;
}

// ---------- One-time links ----------
// An administrator creates a link for an account, and whoever opens it and signs in via SSO gets this account. No email address
// has to be trusted for that. Only the hash is stored, and a new link replaces the previous one.

const LINK_MS = 7 * 864e5;
const linkOpen = u => !!u.link && u.link.exp > Date.now() && !u.oidc && !u.disabled;
const byLink = hash => db.users.find(u => linkOpen(u) && u.link.hash === hash);
const linkGone = () => new HttpError(410, tx('This link is no longer valid. Please ask an administrator for a new one.'));
async function createLink(req, target, by) {
  if (!OIDC.enabled) throw new HttpError(400, tx('SSO is not active.'));
  if (target.oidc) throw new HttpError(409, tx('This account is already linked to SSO.'));
  if (target.disabled) throw new HttpError(400, tx('This account is deactivated.'));
  const token = crypto.randomBytes(24).toString('hex'), exp = Date.now() + LINK_MS;
  target.link = { hash: sha(token), exp };
  await saveUsers();
  console.log(txLog`SSO: ${by.username} created a one-time link for “${target.username}”.`);
  // After the #, so that it never gets into the logs of servers and proxies
  return { url: `${baseUrl(req)}/login?link=1#${token}`, exp };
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
    try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch {}   // ignore broken encoding
  }
  return out;
}
// Is THIS request made over HTTPS? (directly or behind a reverse proxy)
// Deliberately not derived from BASE_URL: whoever also opens the server via http://IP:3000
// would otherwise get a “Secure” cookie that the browser discards – and would be stuck at the login.
function viaHttps(req) {
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (proto) return proto === 'https';
  if (/(^|;)\s*proto=https/i.test(req.headers.forwarded || '')) return true;
  return !!req.socket.encrypted;
}
const secureCookie = req => (general.cookieSecure === 'auto' ? viaHttps(req) : general.cookieSecure === 'true');
function requestOrigin(req) {
  // COOKIE_SECURE=true also says that the page runs over HTTPS (in case the proxy doesn't report it). “false” only affects the cookie:
  // the address for SSO and passkeys must not switch to http:// because of it.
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

// If the session length was shortened, this also applies to existing sessions
function capSessions() {
  const max = Date.now() + general.sessionDays * 864e5;
  for (const s of Object.values(sessions)) if (s.exp > max) s.exp = max;
}

// Which of the allowed ways does a session belong to?
const wayOf = s => (s.via === 'passkey' ? 'passkey' : !s.via || s.via === 'sso' ? 'sso' : 'password');
// via: how the sign-in came about – 'password' (password only), '2fa' (password + second factor), 'passkey' or 'sso'
function startSession(req, res, user, via) {
  if (!['password', '2fa', 'passkey', 'sso'].includes(via)) throw new Error('startSession without a sign-in method');
  const sid = crypto.randomBytes(32).toString('base64url');
  sessions[sha(sid)] = { uid: user.id, exp: Date.now() + general.sessionDays * 864e5, created: Date.now(), sudo: Date.now(), via, ...(via === 'sso' ? { sso: oidcId() } : {}) };
  user.lastLogin = Date.now();
  saveUsersLater(); saveSessions();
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
  // Sessions from before the 2FA requirement are no longer valid (except for SSO-only accounts): sign in again once
  if (!s.via && !(u.oidc && !u.passwordHash)) { delete sessions[key]; saveSessions(); return null; }
  // This way to sign in is no longer allowed
  if (!allow(wayOf(s))) { delete sessions[key]; saveSessions(); return null; }
  // The second factor is required (made administrator or REQUIRE_2FA=all), but this session was created without it
  if (s.via !== 'sso' && needs2fa(u) && (s.via === 'password' || !hasSecond(u))) { delete sessions[key]; saveSessions(); return null; }
  // sliding expiry: extend once a day. SSO sessions, however, end at a fixed time so that the provider regularly decides
  // again whether the person may still get in.
  if (s.via && s.via !== 'sso' && s.exp - Date.now() < (general.sessionDays - 1) * 864e5) { s.exp = Date.now() + general.sessionDays * 864e5; saveSessions(); }
  req.sessionKey = key;
  return u;
}

// ---------- Protection against guessing ----------

const fails = new Map(); // key -> { n, until }
// The real client address: only believe X-Forwarded-For if TRUST_PROXY allows it – otherwise anyone could get around the
// throttle for failed attempts. “auto” believes all senders in the local network (localhost, Docker, LAN), so also devices that are no proxy.
// The last entry is used: our own proxy appended it, earlier ones can be sent by the client itself.
const PRIVATE_NET = /^(::1|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|fc|fd|::ffff:(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.))/i;
function clientIp(req) {
  const remote = req.socket.remoteAddress || '';
  const trust = general.trustProxy === 'true' || (general.trustProxy === 'auto' && PRIVATE_NET.test(remote));
  const xff = trust ? (req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean) : [];
  return netOf(xff.length ? xff[xff.length - 1] : remote);
}
// IPv6: a single connection has billions of addresses, so counting is per /64 network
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
  if (f && f.until > Date.now()) throw new HttpError(429, tx`Too many failed attempts. Please try again in ${Math.ceil((f.until - Date.now()) / 1000)} s.`);
}
function noteFail(key) {
  if (fails.size > 20000) {   // don't let it grow without limit (many different names/addresses)
    const now = Date.now();
    for (const [k, v] of fails) if (v.until < now) fails.delete(k);
    if (fails.size > 20000) for (const k of [...fails.keys()]) if (!k.startsWith('2fa:')) fails.delete(k);   // the 2FA throttle stays in place
  }
  const f = fails.get(key) || { n: 0, until: 0 };
  f.n++;
  if (f.n >= 5) { f.until = Date.now() + Math.min(15 * 60e3, 30e3 * 2 ** (f.n - 5)); }
  fails.set(key, f);
}

// A signed-in user confirms their password (change password, new 2FA device) – with the same lock as at the login
const confirmPassword = (user, pw, message) => inTurn(async () => {
  const key = 'account:' + user.id;   // separate counter: strangers can't trigger it via the login page
  checkThrottle(key);
  if (!(await checkPassword(user, pw))) { noteFail(key); throw new HttpError(400, message); }
  fails.delete(key);
});

// Known device: after a full sign-in, the browser remembers a signed marker. It then counts its failed attempts
// separately – otherwise any stranger could lock an account permanently with wrong passwords.
// It replaces neither the password nor the code.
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

// ---------- Two-factor authentication ----------
// If an account has a second factor (app or passkey) or needs one, the correct password does not lead to a session yet
// but only to a short-lived ticket for the second step.

const TICKET_MS = 10 * 60e3, TICKET_TRIES = 5;
const tickets = new Map(); // sha256(ticket) -> { uid, kind: 'code' | 'setup' | 'change', pw, secret, sess, tries, exp }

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
  // also invalid if the account was deactivated or the password changed in the meantime
  if (!t || !kinds.includes(t.kind) || t.exp < Date.now() || !user || user.disabled || user.passwordHash !== t.pw) {
    tickets.delete(key);
    throw new HttpError(410, tx('This step has expired. Please sign in again.'));
  }
  return { t, user, drop: () => tickets.delete(key) };
}
function dropTicketsOf(uid) { for (const [k, t] of tickets) if (t.uid === uid) tickets.delete(k); }

// Answer after the password if the second factor is required but not set up yet: app or passkey.
// Without password sign-in, only a passkey is possible.
function setupStep(req, user) {
  if (passkeyOnly()) { relyingParty(req); return { step: 'passkey', token: newTicket(user, 'setup'), passkey: true, account: user.username }; }
  const secret = totp.newSecret();
  return { step: 'setup', token: newTicket(user, 'setup', { secret }), passkey: !!passkeysHere(req), ...setupInfo(user, secret) };
}
const setupInfo = (user, secret) => ({ secret, uri: totp.uri(secret, user.username, general.totpIssuer), issuer: general.totpIssuer, account: user.username });

// Check the second factor: code from the app or a recovery code. The throttle is per account – also across
// several sign-ins, so that nobody who knows the password can try out the six digits.
function checkSecond(user, input) {
  const key = '2fa:' + user.id;
  checkThrottle(key);
  const code = str(input).trim(), digits = code.replace(/\s/g, '');
  if (!code) throw new HttpError(400, tx('Please enter the code.'));   // an empty field is not a failed attempt
  if (user.totp && /^\d{6}$/.test(digits)) {
    let secret;
    try { secret = secretOf(user); }
    catch { throw new HttpError(503, tx('Codes from the app can’t be checked right now because the key on the server doesn’t match. Use a recovery code or contact the administrator.')); }
    const step = totp.verify(secret, digits, user.totp.last || 0);
    if (step !== null) { user.totp.last = step; fails.delete(key); return 'app'; }
  }
  if (totp.looksLikeRecovery(code)) {
    const i = (user.recovery || []).indexOf(totp.hashRec(code));
    if (i >= 0) { user.recovery.splice(i, 1); fails.delete(key); return 'recovery'; }   // used up
  }
  noteFail(key);
  throw new HttpError(400, /^\d{6}$/.test(digits) ? tx('The code is wrong or was already used. Use the next code from the app.') : tx('The code is wrong.'));
}
// First code for a new key: only once it matches does 2FA become active
function confirmSecret(user, secret, input) {
  needVault();
  const key = '2fa:' + user.id;
  checkThrottle(key);
  const code = str(input).replace(/\s/g, '');
  if (!code) throw new HttpError(400, tx('Please enter the code.'));
  const step = totp.verify(secret, code);
  if (step === null) {
    noteFail(key);
    const off = totp.drift(secret, code);
    if (off !== null) throw new HttpError(400, tx`The code matches, but the clocks are about ${Math.round(Math.abs(off) / 60 * 10) / 10} minutes apart. Turn on automatic time on the phone (and the server).`);
    throw new HttpError(400, tx('The code is wrong. Use the code the app is currently showing for MD Notes.'));
  }
  fails.delete(key);
  user.totp = { secret: vault.seal(secret, user.id), last: step, since: Date.now() };
  return newRecoveryFor(user);
}
// New recovery codes, which makes the old ones invalid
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
  console.log(txLog`2FA and passkeys of “${user.username}” reset (${reason}).`);
}
// A second factor was just set up in this session
function upgradeSession(req) { const s = sessions[req.sessionKey]; if (s && s.via === 'password') { s.via = '2fa'; saveSessions(); } }
// Emergency exit for the server operator (e.g. the only administrator lost their phone and codes):
// create the file “reset-2fa” in the data folder with one username per line. Accounts without a password need a new one after it:
// “anna new-password”. The file is read and deleted at the next sign-in attempt.
const RESET_FILE = path.join(DATA_DIR, 'reset-2fa');
async function applyResetFile() {
  let lines;
  try { lines = await fsp.readFile(RESET_FILE, 'utf8'); } catch { return; }
  // delete first, then apply – otherwise the 2FA would be reset again at every login
  try { await fsp.unlink(RESET_FILE); } catch (e) { console.error(txLog`reset-2fa was ignored because the file can’t be deleted: ${e.message}`); return; }
  for (const line of lines.split(/\r?\n/).map(x => x.trim()).filter(Boolean)) {
    const [, name, pw] = /^(\S+)(?:\s+(.+))?$/.exec(line), u = byName(name);
    if (!u) { console.error(txLog`reset-2fa: there is no user “${name}”.`); continue; }
    if (pw ? pw.length < 8 : !u.passwordHash) {
      console.error(txLog`reset-2fa: “${name}” ${pw ? txLog('needs a password with at least 8 characters') : txLog('has no password')}. Write into the file: ${name} new-password`);
      continue;
    }
    if (pw) u.passwordHash = await hashPassword(pw);
    clearSecond(u, txLog('reset-2fa file'));
  }
  saveUsersLater();
  await saveUsersP;
}

// ---------- Passkeys ----------
// A passkey signs in on its own (device + fingerprint/PIN) and counts as the second step after a password.
// It is tied to one address. With SSO only, passkeys are not possible either.

const passwordOff = () => new HttpError(403, tx('Password sign-in is turned off.'));
const passkeyOff = () => new HttpError(403, tx('Signing in directly with a passkey is turned off.'));
const goodForPasskeys = u => !net.isIP(u.hostname.replace(/^\[|\]$/g, '')) && (u.protocol === 'https:' || u.hostname === 'localhost');
function needPasskeys() { if (onlySso() || !vault.ready) throw new HttpError(403, tx('Passkeys are turned off on this server.')); }

// Address that passkeys are valid for: BASE_URL, otherwise the one in use. Throws if it is not possible here.
function relyingParty(req) {
  needPasskeys();
  let here, base;
  try { here = new URL(requestOrigin(req)); base = general.baseUrl ? new URL(general.baseUrl) : here; } catch { throw new HttpError(400, tx('Invalid address')); }
  if (here.hostname !== base.hostname) throw new HttpError(400, tx`Passkeys only work at ${base.origin}.`);
  if (!goodForPasskeys(base))
    throw new HttpError(400, tx('Passkeys need HTTPS and a domain name. If MD Notes already runs that way, set the public address (BASE_URL).'));
  return { id: base.hostname, origin: base.origin };
}
const passkeysHere = req => { try { return relyingParty(req).id; } catch { return null; } };

// Challenge that the device signs. It carries its expiry time and checksum, the server only remembers used
// ones – so nobody can push out other people's sign-ins with many requests. ctx: what and whom it is valid for.
const CHALLENGE_MS = 5 * 60e3;
const usedChallenges = new Map();   // challenge -> expiry time
const challengeMac = (body, ctx) => Buffer.from(vault.mac(`passkey:${ctx}:${body.toString('base64url')}`), 'base64url');
function newChallenge(ctx) {
  const body = Buffer.concat([crypto.randomBytes(16), Buffer.alloc(6)]);
  body.writeUIntBE(Date.now() + CHALLENGE_MS, 16, 6);
  return Buffer.concat([body, challengeMac(body, ctx)]).toString('base64url');
}
function checkChallenge(value, ctx) {
  const b = Buffer.from(value, 'base64url'), body = b.subarray(0, 22);
  if (b.length !== 54 || !crypto.timingSafeEqual(b.subarray(22), challengeMac(body, ctx)) || body.readUIntBE(16, 6) < Date.now() || usedChallenges.has(b.toString('base64url')))
    throw new HttpError(400, tx('The confirmation has expired. Please try again.'));
}
function spendChallenge(cred) {
  const now = Date.now();
  for (const [k, exp] of usedChallenges) if (exp < now) usedChallenges.delete(k);
  const { challenge } = JSON.parse(Buffer.from(cred.clientDataJSON, 'base64url').toString('utf8'));
  usedChallenges.set(Buffer.from(challenge, 'base64url').toString('base64url'), now + CHALLENGE_MS);
}
const passkeyCheck = fn => { try { return fn(); } catch (e) { throw e instanceof passkey.PasskeyError ? new HttpError(400, e.message) : e; } };

// What the browser needs for signing in/confirming. Without a user, the device itself asks which passkey to use.
function askOptions(req, ctx, user) {
  const rp = relyingParty(req);
  if (user && !keysOf(user).some(k => k.rpId === rp.id)) throw new HttpError(400, tx`You have no passkey for ${rp.origin}. Yours are only valid for: ${[...new Set(keysOf(user).map(k => k.origin))].join(', ') || '–'}`);
  return {
    challenge: newChallenge(ctx), rpId: rp.id, userVerification: 'required', timeout: CHALLENGE_MS,
    allowCredentials: user ? keysOf(user).filter(k => k.rpId === rp.id).map(k => ({ type: 'public-key', id: k.id, transports: k.transports })) : [],
  };
}
// Checks the device's answer and returns the account. With `only` it has to be this account.
function checkPasskey(cred, ctx, only) {
  needPasskeys();
  const id = cred && typeof cred === 'object' ? str(cred.id) : '';
  const user = id && db.users.find(u => keysOf(u).some(k => k.id === id));
  if (!user || (only && user !== only) || (cred.userHandle && Buffer.from(str(cred.userHandle), 'base64url').toString() !== user.id))
    throw new HttpError(400, tx('This passkey is not known here (any more).'));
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
  if (keysOf(user).length >= MAX_PASSKEYS) throw new HttpError(400, tx`More than ${MAX_PASSKEYS} passkeys are not possible.`);
  return {
    challenge: newChallenge(ctx), rp: { id: rp.id, name: general.totpIssuer }, attestation: 'none', timeout: CHALLENGE_MS,
    user: { id: Buffer.from(user.id).toString('base64url'), name: user.username, displayName: user.name || user.username },
    pubKeyCredParams: passkey.ALGS.map(alg => ({ type: 'public-key', alg })),
    authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
    excludeCredentials: keysOf(user).map(k => ({ type: 'public-key', id: k.id, transports: k.transports })),
  };
}
// Add a new passkey. Returns recovery codes if the account has none yet (without a password they would be useless).
function addPasskey(req, user, cred, name, ctx) {
  const rp = relyingParty(req);
  const k = passkeyCheck(() => passkey.verifyRegistration(cred, { rpId: rp.id, origins: [rp.origin], challenge: c => checkChallenge(c, ctx) }));
  if (db.users.some(u => keysOf(u).some(x => x.id === k.id))) throw new HttpError(409, tx('This passkey is already set up.'));
  if (keysOf(user).length >= MAX_PASSKEYS) throw new HttpError(400, tx`More than ${MAX_PASSKEYS} passkeys are not possible.`);
  spendChallenge(cred);
  user.passkeys = [...keysOf(user), { ...k, name: cleanName(name).slice(0, 60) || 'Passkey', created: Date.now(), lastUsed: null }];
  return user.passwordHash && !(user.recovery || []).length ? newRecoveryFor(user) : null;
}
const passkeyList = (req, user) => { const here = passkeysHere(req); return keysOf(user).map(k => ({ id: k.id, name: k.name, created: k.created, lastUsed: k.lastUsed, synced: k.synced, host: k.rpId, here: k.rpId === here })); };

// Managing users and changing settings is only possible shortly after a sign-in or confirmation (/api/me/confirm). This way,
// a stolen administrator session can't be used to create a new administrator or take over an account.
const SUDO_MS = 10 * 60e3;
function needSudo(req) {
  const age = Date.now() - (sessions[req.sessionKey]?.sudo || 0);
  if (!(age >= 0 && age < SUDO_MS)) throw Object.assign(new HttpError(403, tx('Please confirm first that it’s you.')), { confirm: true });
}

// Before changing the ways to sign in, users confirm that it's them: with a passkey – or with a password and,
// if set up, a second factor. A stolen session alone is not enough.
const confirmCtx = (req, user) => `confirm:${user.id}:${req.sessionKey}`;
async function confirmIdentity(req, user, b) {
  if (b.passkey) { checkPasskey(b.passkey, confirmCtx(req, user), user); return; }
  if (!pwOf(user)) throw new HttpError(400, tx('Please confirm this with your passkey.'));
  await confirmPassword(user, str(b.password), tx('The password is wrong.'));
  if (hasSecond(user)) { try { checkSecond(user, b.code); } finally { saveUsersLater(); } }
}

// ---------- OIDC ----------

let discovery = null, discoveryAt = 0, jwks = null, jwksAt = 0;
let oidcGen = 0;   // counts changes of the settings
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
  if (!r.ok) throw new Error(`${tx('OIDC discovery failed: HTTP')} ` + r.status);
  const d = await r.json();
  // The provider must call itself exactly what is configured (OIDC Discovery 4.3). Otherwise it could pretend to be another one
  // and get into accounts linked to that one. Only a trailing slash may differ.
  const name = v => String(v).replace(/\/+$/, '');
  if (d && typeof d.issuer === 'string' && name(d.issuer) !== name(issuer))
    throw Object.assign(new Error(tx`The provider calls itself “${d.issuer.slice(0, 200)}”, but “${issuer}” is configured. Both must match.`), { mismatch: true });
  if (!d || typeof d.issuer !== 'string') throw new Error(tx('the OIDC description does not name an issuer'));
  return d;
}
// If the settings were changed during a request, nothing from the old provider may be used any more –
// otherwise the new client secret would go to the old address
function sameOidc(gen) { if (gen !== oidcGen) throw new Error(tx('The SSO settings were just changed. Please sign in again.')); }
async function getJwks(force) {
  if (jwks && !force && Date.now() - jwksAt < 3600e3) return jwks;
  const gen = oidcGen, d = await getDiscovery();
  const r = await fetch(d.jwks_uri, { signal: AbortSignal.timeout(10e3) });
  if (!r.ok) throw new Error(tx('JWKS could not be loaded'));
  const keys = (await r.json()).keys || [];
  sameOidc(gen);
  jwks = keys; jwksAt = Date.now();
  return jwks;
}

// ---------- Sign-in settings from the app ----------
// Fingerprint of the SSO settings that decide who gets in. It is part of every SSO session: if it still matches,
// it is proven that signing in works with exactly these settings.
const oidcId = () => (vault.ready ? vault.mac('oidc:' + JSON.stringify([OIDC.issuer, OIDC.clientId, OIDC.clientSecret, OIDC.scopes, OIDC.groupsClaim, OIDC.adminGroup, OIDC.allowedGroups])).slice(0, 16) : '');
const ssoProven = (req, user) => { const s = sessions[req.sessionKey]; return OIDC.enabled && user.role === 'admin' && !!s && s.via === 'sso' && !!s.sso && s.sso === oidcId(); };

// Way that this administrator is signed in with right now, i.e. that certainly works
function provenWay(req, user) {
  const s = sessions[req.sessionKey], w = s && wayOf(s);
  return w === 'sso' && !ssoProven(req, user) ? null : w;
}
// Window “Sign-in”: allowed ways, 2FA requirement, session length and name in the authenticator app are saved together – all or nothing
const LOGIN_KEYS = ['require2fa', 'sessionDays', 'totpIssuer'];
const only = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
function loginView(req, user) {
  const { env: locked, vars, values } = generalView(req);
  return { ...waysView(req, user), env: locked.filter(k => LOGIN_KEYS.includes(k)), vars: only(vars, LOGIN_KEYS), values: only(values, LOGIN_KEYS), configured: OIDC.configured, ssoName: OIDC.name };
}
// accounts: what each active account could sign in with – p password, k passkey, s SSO
const waysView = (req, user) => ({ methods: [...ways], waysEnv: waysFromEnv, mine: provenWay(req, user) || null,
  accounts: db.users.filter(u => !u.disabled).map(u => (u.passwordHash ? 'p' : '') + (keysOf(u).length ? 'k' : '') + (u.oidc ? 's' : '')) });
function cleanWays(list) {
  if (waysFromEnv) throw new HttpError(409, tx`This is set by the environment variable ${waysFromEnv} and can’t be changed here.`);
  if (!Array.isArray(list) || list.some(w => !WAYS.includes(w))) throw new HttpError(400, tx('Invalid setting.'));
  if (!list.length) throw new HttpError(400, tx('At least one way to sign in has to stay allowed.'));
  const next = new Set(WAYS.filter(w => list.includes(w)));
  return WAYS.every(w => next.has(w) === allow(w)) ? null : next;   // null: nothing changed
}
async function saveLogin(req, user, b) {
  const next = b.methods === undefined ? null : cleanWays(b.methods), rest = cleanGeneral(req, only(b, LOGIN_KEYS));
  if (!next && !Object.keys(rest).length) return;
  await settings.change(() => {
    if (!next) return rest;
    if ((next.has('password') || next.has('passkey')) && !vault.ready) throw new HttpError(503, tx('The secret key is missing on the server (see README). Only SSO is possible without it.'));
    // Whoever takes something away must be signed in with something that stays
    if (WAYS.some(w => allow(w) && !next.has(w)) && !next.has(provenWay(req, user)))
      throw new HttpError(400, tx('First sign in yourself with one of the ways that stay allowed. This makes sure that someone can still get in afterwards.'));
    return { ...rest, loginMethods: [...next].join(','), passwordLogin: undefined };
  }, () => {
    applyGeneral();
    if (!next) return;
    ways = next;
    // Whoever is signed in another way has to sign in again
    tickets.clear(); pending.clear();
    for (const [k, s] of Object.entries(sessions)) if (!allow(wayOf(s))) delete sessions[k];
    saveSessions();
  });
  settings.logChange(txLog('sign-in'), user);
}

// ---------- General settings from the app ----------
// Deliberately a fixed list: credentials and keys (ADMIN_…, SECRET_KEY…) never appear here, not even by name
function generalView(req) {
  const docker = ['PUID', 'PGID', 'FIX_PERMISSIONS'].filter(k => settings.fromEnv(k)).map(name => ({ name, value: settings.fromEnv(name) }));
  return {
    env: settings.generalLocked, vars: Object.fromEntries(Object.entries(settings.GENERAL).map(([k, g]) => [k, g.env])), values: { ...general },
    server: Object.values(settings.server), docker, file: path.join(settings.BASE_DIR, 'settings.json'),
    viaProxy: !!req.headers['x-forwarded-for'],
  };
}
const ONE_OF = { serverLang: LANGS, require2fa: ['admin', 'all', 'off'], cookieSecure: ['auto', 'true', 'false'], trustProxy: ['auto', 'true', 'false'] };
// Checks what the app sends and returns what really changes
function cleanGeneral(req, b) {
  const next = {}, why = [], origin = str(req.headers.origin);   // why: what has to be confirmed first (force) · origin: address shown in the browser – regardless of what a proxy reports
  for (const k of Object.keys(settings.server)) if (b[k] !== undefined) throw new HttpError(409, tx`${settings.server[k].name} can only be changed on the server (environment variable or settings.json).`);
  for (const [k, g] of Object.entries(settings.GENERAL)) {
    if (b[k] === undefined) continue;
    if (settings.generalLocked.includes(k)) throw new HttpError(409, tx`This is set by the environment variable ${g.env} and can’t be changed here.`);
    if (ONE_OF[k]) { if (!ONE_OF[k].includes(b[k])) throw new HttpError(400, tx('Invalid setting.')); next[k] = b[k]; }
    else if (k === 'sessionDays') {
      if (!Number.isInteger(b[k]) || b[k] < 1 || b[k] > 365) throw new HttpError(400, tx('The session length must be between 1 and 365 days.'));
      next[k] = b[k];
    } else if (k === 'trashDays') {
      if (!Number.isInteger(b[k]) || b[k] < 0 || b[k] > 3650) throw new HttpError(400, tx('Invalid setting.'));
      next[k] = b[k];
    } else if (k === 'totpIssuer') next[k] = oneLine(b[k], 40);
    else if (k === 'videoEmbeds') {
      if (typeof b[k] !== 'string' || !b[k].trim() || b[k].length > 1000) throw new HttpError(400, tx('Invalid setting.'));
      const { allowed, bad } = b[k] === 'off' ? { allowed: [], bad: [] } : readAllowed(b[k]);
      if (bad.length) throw new HttpError(400, tx`“${oneLine(bad[0], 80)}” is not a PeerTube server. Please enter names such as video.example.org, separated by commas.`);
      next[k] = allowed.join() || 'off';
    }
    else if (k === 'baseUrl') {
      const v = oneLine(b[k], 300);
      let u; if (v) try { u = new URL(v); } catch {}
      if (v && (!u || !/^https?:$/.test(u.protocol) || u.username || u.password || u.pathname !== '/' || u.search || u.hash)) throw new HttpError(400, tx('The address is invalid. Example: https://notes.example.com (without a path).'));
      next[k] = u ? u.origin : '';
    }
  }
  // The form always sends all fields – what remains is what really changes
  for (const k of Object.keys(next)) if (settings.effective(k, next[k]) === general[k]) delete next[k];
  // With “always”, the browser discards the sign-in cookie on http:// – then nobody could get in via this address any more
  if (next.cookieSecure === 'true' && !origin.startsWith('https://')) throw new HttpError(400, tx('“Always” can only be turned on if you have opened MD Notes over https://.'));
  if (next.cookieSecure === 'false' && origin.startsWith('https://')) throw new HttpError(400, tx('“Never” is not possible while you use MD Notes over https://: the sign-in cookie would then also be sent unencrypted. “Automatic” is right here.'));
  if (next.trashDays && (!general.trashDays || next.trashDays < general.trashDays))
    why.push(tx`Everything that has been in the trash for more than ${next.trashDays} days is then deleted forever right away, also the private notes of other users in it.`);
  // New public address: SSO and passkeys will then only work there. A wrong one would disable both.
  if (next.baseUrl) {
    const host = new URL(next.baseUrl).hostname;
    if (next.baseUrl !== origin) {
      if (!allow('password')) throw new HttpError(400, tx`You have opened MD Notes at ${origin || tx('another address')}. Because passwords are turned off, the new address can only be changed if you enter it there. This makes sure that it works.`);
      why.push(tx`You have opened MD Notes at ${origin || tx('another address')}. SSO and passkeys will then only work at ${next.baseUrl}.`);
    }
    const stuck = db.users.filter(u => !u.disabled && !pwOf(u) && !u.oidc && keysOf(u).length && !keysOf(u).some(k => k.rpId === host));
    if (stuck.length) why.push(tx`${stuck.length === 1 ? tx('One account has') : stuck.length + ` ${tx('accounts have')}`} no password and only passkeys for another address (${stuck.slice(0, 5).map(u => u.username).join(', ')}${stuck.length > 5 ? ' …' : ''}). They could no longer get in until you reset their access.`);
  }
  if (why.length && b.force !== true) throw new HttpError(422, why.join(' '));
  return next;
}
function applyGeneral() { settings.loadGeneral(); capSessions(); saveSessions(); hooks.settingsChanged?.(); }
async function saveGeneral(req, b, by) {
  const next = cleanGeneral(req, b);
  if (!Object.keys(next).length) return;
  await settings.change(() => next, applyGeneral);
  settings.logChange(txLog('server'), by);
}

// ---------- SSO settings from the app ----------
// SSO used to have a switch of its own (oidc.on). Whoever had turned it off there keeps it turned off – now via the allowed ways.
async function joinSsoSwitches() {
  const s = settings.get('oidc'), rest = WAYS.filter(w => allow(w) && w !== 'sso');
  if (oidcFromEnv.length || waysFromEnv || !s || s.on !== false || !(s.issuer && s.clientId) || !rest.length) return;
  await settings.change(() => ({ oidc: { ...s, on: true }, loginMethods: rest.join(',') }), async () => { ways = new Set(rest); await loadOidc(); })
    .catch(e => console.error('settings.json:', e.message));   // can't be written: SSO simply stays off
}
const OIDC_CTX = 'oidc-client-secret';   // what the encrypted entry is valid for (see vault.seal)
let oidcSecretBad = false;               // the saved secret does not match SECRET_KEY

// apply settings.json (at startup and after every change)
async function loadOidc() {
  const s = settings.get('oidc');
  if (oidcFromEnv.length || !s) return;
  let clientSecret = '';
  oidcSecretBad = false;
  if (s.secret) {
    try { clientSecret = vault.unseal(s.secret, OIDC_CTX); }
    catch { oidcSecretBad = true; console.error(txLog('ERROR: The client secret for SSO does not match the configured SECRET_KEY. SSO is off until the previous key is entered again or the secret is entered anew.')); }
    if (!oidcSecretBad && vault.ready && !vault.isCurrent(s.secret)) {   // after changing the key (SECRET_KEY_OLD)
      await settings.change(() => ({ oidc: { ...s, secret: vault.seal(clientSecret, OIDC_CTX) } }));
      console.log(txLog('Client secret for SSO encrypted with the new key.'));
    }
  }
  for (const k of Object.keys(OIDC_VARS)) if (k !== 'clientSecret' && s[k] !== undefined) OIDC[k] = s[k];
  OIDC.clientSecret = clientSecret;
  OIDC.on = !!s.on && !oidcSecretBad;
  // Forget everything from the previous provider, including sign-ins in progress
  oidcGen++; discovery = jwks = null; pending.clear();
}

// What the app shows. The secret itself never leaves the server.
function oidcView(req, user) {
  const { clientSecret, enabled, configured, on, ...values } = OIDC;
  return {
    env: oidcFromEnv, vars: OIDC_VARS, values, enabled, configured,
    hasSecret: !!clientSecret || (!oidcFromEnv.length && !!settings.get('oidc')?.secret), secretUnreadable: oidcSecretBad,
    redirectUri: redirectUri(req), baseUrl: !!general.baseUrl, linked: db.users.filter(u => u.oidc).length,
    login: waysView(req, user),
  };
}
const oneLine = (v, max = 300) => str(v).replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, max);
function cleanIssuer(v) {
  const s = oneLine(v, 500).replace(/\/\.well-known\/openid-configuration\/?$/, '').replace(/\/+$/, '');
  if (!s) return '';
  let u; try { u = new URL(s); } catch {}
  if (!u || !/^https?:$/.test(u.protocol) || u.username || u.password || u.search || u.hash) throw new HttpError(400, tx('The issuer URL is invalid. Example: https://auth.example.com/application/o/mdnotes'));
  return s;
}
// Does an OIDC provider respond at this address? (Client ID and secret can't be checked this way, only a sign-in shows that.)
async function probeOidc(issuer) {
  if (!issuer) throw new HttpError(400, tx('Please enter the issuer URL.'));
  let d;
  try { d = await fetchDiscovery(issuer); }
  catch (e) {
    if (e.mismatch) throw new HttpError(400, e.message + ` ${tx('Enter exactly what the provider states as the issuer URL.')}`);
    const why = e.name === 'TimeoutError' ? tx('no response after 10 seconds') : e instanceof SyntaxError ? tx('the response is not an OIDC description')
      : { ENOTFOUND: tx('address not found'), EAI_AGAIN: tx('address not found'), ECONNREFUSED: tx('connection refused') }[e.cause?.code] || e.cause?.code || (e.message === 'fetch failed' ? tx('not reachable') : e.message);
    throw new HttpError(422, tx`No OIDC provider responds at this address: ${String(why).slice(0, 150)}`);
  }
  if (!d || !['issuer', 'authorization_endpoint', 'token_endpoint', 'jwks_uri'].every(k => typeof d[k] === 'string')) throw new HttpError(422, tx('The provider responds, but its OIDC description is incomplete.'));
  return { issuer: d.issuer.slice(0, 300) };
}
async function saveOidc(b, by) {
  if (oidcFromEnv.length) throw new HttpError(409, tx`SSO is configured by environment variables (${oidcFromEnv.join(', ')}) and can’t be changed here.`);
  // Complete data means: set up. Whether SSO may be used is decided by the allowed ways alone. Both empty removes it.
  const old = settings.get('oidc') || {}, issuer = cleanIssuer(b.issuer), clientId = oneLine(b.clientId), gen = oidcGen;
  const scopes = oneLine(b.scopes).split(/\s+/).filter(Boolean).join(' ') || 'openid profile email';
  const next = {
    on: !!(issuer && clientId), issuer, clientId, name: oneLine(b.name, 40) || 'SSO', scopes,
    usernameClaim: oneLine(b.usernameClaim, 100) || 'preferred_username', groupsClaim: oneLine(b.groupsClaim, 200) || 'groups',
    adminGroup: oneLine(b.adminGroup), allowedGroups: oneLine(b.allowedGroups, 2000).split(',').map(s => s.trim()).filter(Boolean),
    defaultRole: b.defaultRole === 'viewer' ? 'viewer' : 'editor', autoCreate: b.autoCreate !== false, linkEmail: b.linkEmail !== false, autoRedirect: b.autoRedirect === true,
  };
  if (!next.on && (issuer || clientId)) throw new HttpError(400, tx('Issuer URL and client ID are required.'));
  if (!scopes.split(' ').includes('openid')) throw new HttpError(400, tx('The scopes must include “openid”.'));
  const force = b.force === true;
  const keepWayIn = () => { if (!next.on && onlySso()) throw new HttpError(400, tx('Only SSO is allowed. Without it, nobody could get in any more.')); };
  keepWayIn();
  // Secret: new value, null = remove, empty = keep
  const secret = oneLine(b.clientSecret, 1000);
  if (secret) {
    if (!vault.ready) throw new HttpError(503, tx('The client secret can’t be saved because the secret key is missing on the server (see README).'));
    next.secret = vault.seal(secret, OIDC_CTX);
  } else if (b.clientSecret !== null && old.secret && issuer) {
    // Otherwise someone could have the saved secret sent to themselves with a foreign issuer URL
    if (issuer !== old.issuer) throw new HttpError(400, tx('The issuer URL has changed. Please enter the client secret again.'));
    if (oidcSecretBad && next.on) throw new HttpError(400, tx('The saved client secret can no longer be read. Please enter it again.'));
    next.secret = old.secret;
  }
  if (settings.get('oidc') && JSON.stringify(Object.entries(next).sort()) === JSON.stringify(Object.entries(old).sort())) return;   // nothing changed
  // If only SSO is allowed, a wrong address would lock everyone out – then there is no “save anyway”
  // “Anyway” only applies if the provider can't be reached right now (422) – not if it calls itself something else
  let checked = true;
  if (next.on) try { await probeOidc(issuer); } catch (e) { if (e.status !== 422 || !force || onlySso()) throw e; checked = false; }
  await settings.change(() => {
    if (gen !== oidcGen) throw new HttpError(409, tx('Someone else just changed the SSO settings. Please open them again.'));
    keepWayIn();   // the allowed ways may have changed in the meantime
    if (!checked && onlySso()) throw new HttpError(409, tx('The allowed ways to sign in were just changed. Please open the settings again.'));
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
  if (parts.length !== 3) throw new Error(tx('Invalid ID token'));
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
  const data = Buffer.from(parts[0] + '.' + parts[1]);
  const sig = Buffer.from(parts[2], 'base64url');
  const alg = header.alg;
  let ok = false;
  if (/^HS(256|384|512)$/.test(alg)) {
    if (!OIDC.clientSecret) throw new Error(tx('HS-signed ID tokens need a client secret'));
    const mac = crypto.createHmac('sha' + alg.slice(2), OIDC.clientSecret).update(data).digest();
    ok = mac.length === sig.length && crypto.timingSafeEqual(mac, sig);
  } else {
    if (!/^(RS|PS|ES)(256|384|512)$|^EdDSA$/.test(alg)) throw new Error(`${tx('Unsupported signature algorithm:')} ` + alg);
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
    // Key missing or not matching (e.g. key rotation at the provider) → reload the keys once
    if (r !== true) r = check(await getJwks(true));
    if (r === null) throw new Error(tx('No matching key for the ID token'));
    ok = r;
  }
  if (!ok) throw new Error(tx('The signature of the ID token is invalid'));
  const d = await getDiscovery();
  const now = Date.now() / 1000;
  if (claims.iss !== d.issuer) throw new Error(tx('Wrong issuer (iss) in the ID token'));
  const aud = [].concat(claims.aud);
  if (!aud.includes(OIDC.clientId)) throw new Error(tx('The ID token is not for this application (aud)'));
  if (aud.length > 1 && claims.azp && claims.azp !== OIDC.clientId) throw new Error(tx('Wrong azp in the ID token'));
  if (typeof claims.exp !== 'number' || claims.exp < now - 60) throw new Error(tx('The ID token has expired'));
  if (claims.nonce !== nonce) throw new Error(tx('The nonce does not match'));
  return claims;
}

function groupsOf(claims) {
  let g = OIDC.groupsClaim.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), claims);
  if (typeof g === 'string') g = g.split(/[,\s]+/);
  return Array.isArray(g) ? g.map(String) : [];
}

// link: hash of the one-time link this sign-in was started with
async function oidcUser(claims, link) {
  const groups = groupsOf(claims);
  if (OIDC.allowedGroups.length && !groups.some(g => OIDC.allowedGroups.includes(g)))
    throw new HttpError(403, tx('Your account is not enabled for MD Notes (missing group).'));
  const iss = claims.iss, sub = String(claims.sub);
  let user = db.users.find(u => u.oidc && u.oidc.iss === iss && u.oidc.sub === sub);
  if (link) {
    const target = byLink(link);
    if (!target) throw linkGone();
    // The link stays valid here: it works as soon as the other account is out of the way
    if (user) throw new HttpError(409, tx`You already have the account “${user.username}” in MD Notes. Ask an administrator to delete it or to remove its SSO link, then open the link again.`);
    user = target;
    user.oidc = { iss, sub };
    delete user.link;
    console.log(txLog`SSO: “${user.username}” was linked with a one-time link.`);
  }
  if (!user && OIDC.linkEmail && claims.email && claims.email_verified === true) {
    // link an existing account (created by the admin) via a confirmed email address
    // only email addresses entered by an administrator – otherwise someone could put a colleague's address into their
    // own account and redirect that person's first SSO sign-in to themselves
    const match = db.users.filter(u => !u.oidc && u.email && !u.emailBySelf && u.email.toLowerCase() === String(claims.email).toLowerCase());
    // Only possible with accounts from earlier versions – never guess whose account it is
    if (match.length > 1) throw new HttpError(403, tx('Several accounts in MD Notes have your email address. Please ask an administrator.'));
    user = match[0];
    if (user) { user.oidc = { iss, sub }; delete user.link; }
  }
  if (!user) {
    if (!OIDC.autoCreate) throw new HttpError(403, tx('There is no user in MD Notes for this account. Please ask an administrator.'));
    let base;
    try { base = cleanUsername(claims[OIDC.usernameClaim] || claims.preferred_username || (claims.email || '').split('@')[0] || sub); }
    catch { base = 'user-' + sub.slice(0, 8); }
    let name = base, i = 2;
    while (byName(name)) name = `${base}${i++}`;
    // Another account has the address (e.g. someone entered it for themselves): sign in anyway, but without the address –
    // otherwise anyone could lock out others that way
    const first = !db.users.length, owner = mailOwner(cleanEmail(claims.email));
    if (owner) console.log(txLog`SSO: the new account “${name}” has no email address because “${owner.username}” already has it.`);
    // With an administrator group only the group decides. Without one, whoever comes first becomes the administrator.
    const admin = OIDC.adminGroup ? groups.includes(OIDC.adminGroup) : first;
    user = await createUser({
      username: name, name: claims.name || name, email: owner ? '' : claims.email || '',
      role: admin ? 'admin' : OIDC.defaultRole,
      oidc: { iss, sub },
    });
    if (first && !admin) console.warn(txLog`SSO: “${name}” is the first user but not in the group “${OIDC.adminGroup}” – there is no administrator until a member of this group signs in.`);
    if (user.email && claims.email_verified !== true) user.emailBySelf = true;   // not confirmed → never use it for linking
  }
  if (user.disabled) throw new HttpError(403, tx('This account is deactivated.'));
  if (cleanName(claims.name)) user.name = cleanName(claims.name);
  if (cleanEmail(claims.email) && !user.email && !mailOwner(cleanEmail(claims.email))) { user.email = cleanEmail(claims.email); if (claims.email_verified !== true) user.emailBySelf = true; }
  if (OIDC.adminGroup) {
    if (groups.includes(OIDC.adminGroup)) user.role = 'admin';
    else if (user.role === 'admin' && admins().length > 1) user.role = OIDC.defaultRole;
  }
  saveUsersLater();
  await saveUsersP;
  return user;
}

// ---------- HTTP ----------

async function readJson(req) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 64 * 1024) throw new HttpError(413, tx('Too large')); chunks.push(c); }
  let body;
  try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; }
  catch { throw new HttpError(400, tx('Invalid JSON')); }
  if (!body || typeof body !== 'object') throw new HttpError(400, tx('Invalid JSON'));
  return body;
}
function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function redirect(res, to) { res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' }); res.end(); }
// Only paths on this site: “/…”, but not “//…” or “/\…” (browsers turn those into another address) and without control characters
const safeNext = n => (typeof n === 'string' && n.length <= 2000 && /^\/(?![\/\\])[^\\\s]*$/.test(n) ? n : '/');

// Message for the login page: in a short-lived cookie instead of the address – otherwise anyone could show any
// text on the real login page with a crafted link
function loginError(res, msg) {
  addCookie(res, `mdn_msg=${encodeURIComponent(String(msg).slice(0, 300))}; Path=/login; SameSite=Lax; Max-Age=60`);
  redirect(res, '/login?error=1');
}

// Sign-in without a second step: the account has none and needs none
async function passwordOnly(req, res, user) {
  rememberDevice(req, res, user);
  startSession(req, res, user, 'password');
  await saveUsersP;
  json(res, 200, { ok: true });
}

// Prepares a sign-in at the provider and returns the address there. more: what the way back needs (next, link)
async function startOidc(req, res, more) {
  const d = await getDiscovery();
  const state = crypto.randomBytes(24).toString('base64url');
  const nonce = crypto.randomBytes(24).toString('base64url');
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  for (const [k, v] of pending) { if (v.exp >= Date.now()) break; pending.delete(k); }   // oldest first
  while (pending.size > 5000) pending.delete(pending.keys().next().value);
  pending.set(state, { verifier, nonce, ...more, exp: Date.now() + 10 * 60e3, redirect: redirectUri(req) });
  addCookie(res, cookieStr(req, 'mdn_oidc', state, 600));
  const q = new URLSearchParams({
    response_type: 'code', client_id: OIDC.clientId, redirect_uri: redirectUri(req), scope: OIDC.scopes,
    state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
  });
  return d.authorization_endpoint + (d.authorization_endpoint.includes('?') ? '&' : '?') + q;
}
function startProblem(e) {
  console.error('OIDC:', e.message);
  return e.mismatch ? tx('SSO is misconfigured. Please tell an administrator.') : tx('The sign-in service can’t be reached.');
}

// Public routes: /login, /auth/*. Returns true if handled.
async function handlePublic(req, res, url, serveStatic) {
  const p = url.pathname, m = req.method;

  if (p === '/login' && (m === 'GET' || m === 'HEAD')) {
    // One-time link: always show the page, even if someone is signed in or the login page is skipped otherwise
    if (url.searchParams.has('link')) { await serveStatic('login.html'); return true; }
    if (getUser(req)) return redirect(res, safeNext(url.searchParams.get('next'))), true;
    if (OIDC.enabled && OIDC.autoRedirect && db.users.length && !url.searchParams.has('error') && !url.searchParams.has('local')) {
      return redirect(res, '/auth/oidc/start?next=' + encodeURIComponent(safeNext(url.searchParams.get('next')))), true;
    }
    await serveStatic('login.html');
    return true;
  }

  if (p === '/auth/config' && m === 'GET') {
    let passkeyProblem = null;   // passkeys are required but don't work at this address: say why
    if (passkeyOnly()) try { relyingParty(req); } catch (e) { passkeyProblem = e.message; }
    // start: a password is only accepted for setting up the first passkey
    json(res, 200, { setup: db.users.length === 0, password: allow('password'), start: passkeyOnly() && !passkeyProblem, passkeyProblem,
      passkeys: !!passkeysHere(req), passkeyLogin: allow('passkey') && !!passkeysHere(req), oidc: OIDC.enabled ? { name: OIDC.name, adminGroup: !!OIDC.adminGroup } : null,
      baseUrl: general.baseUrl || null, origin: requestOrigin(req) });
    return true;
  }

  // Initial setup: first administrator
  if (p === '/auth/setup' && m === 'POST') {
    if (db.users.length) throw new HttpError(403, tx('The setup is already completed.'));
    if (onlySso()) throw new HttpError(403, tx('Only SSO is allowed. The first administrator signs in that way.'));
    needVault();
    if (passkeyOnly()) relyingParty(req);   // before creating an account that could not be used
    const b = await readJson(req);
    const user = await createUser({ username: b.username, name: b.name, password: b.password, role: 'admin', onlyFirst: true });
    if (needs2fa(user) || passkeyOnly()) json(res, 200, setupStep(req, user));
    else await passwordOnly(req, res, user);
    return true;
  }

  if (p === '/auth/login' && m === 'POST') {
    if (onlySso()) throw passwordOff();
    const b = await readJson(req);
    await applyResetFile();
    const name = str(b.username).trim().slice(0, 100), dev = knownDevice(req, byName(name));
    const keys = dev ? ['device:' + dev] : ['ip:' + clientIp(req), 'u:' + name.toLowerCase()];
    keys.forEach(checkThrottle);
    const user = await inTurn(async () => {
      keys.forEach(checkThrottle);
      const u = byName(name);
      const ok = u?.passwordHash ? await checkPassword(u, str(b.password), true) : (await verifyPassword(str(b.password), await dummyHash), false);
      if (ok) return u;
      keys.forEach(noteFail);
      throw new HttpError(401, tx('The username or password is wrong.'));
    });
    if (onlySso()) throw passwordOff();   // turned off during the check
    if (user.disabled) throw new HttpError(403, tx('This account is deactivated.'));
    keys.forEach(k => fails.delete(k));
    if (passkeyOnly()) {
      // The password alone gets nobody in, it only allows setting up the first passkey – with 2FA only after the code
      if (keysOf(user).length) throw new HttpError(403, tx('Passwords are turned off here. Please sign in with your passkey. If you no longer have it, an administrator can reset your access.'));
      needVault(); relyingParty(req);
      json(res, 200, user.totp ? { step: 'code', token: newTicket(user, 'code'), totp: true, passkey: false, recoveryLeft: (user.recovery || []).length } : setupStep(req, user));
      return true;
    }
    // The password is correct. With a second factor (set up or required) you are only signed in after the next step, though.
    if (hasSecond(user)) {
      const here = passkeysHere(req);
      json(res, 200, { step: 'code', token: newTicket(user, 'code'), totp: !!user.totp, passkey: keysOf(user).some(k => k.rpId === here), recoveryLeft: (user.recovery || []).length });
    } else if (needs2fa(user)) {
      needVault();
      json(res, 200, setupStep(req, user));
    } else await passwordOnly(req, res, user);
    return true;
  }

  // Passkey: challenge for the browser – without a ticket for signing in directly, with a ticket as the second step or for setting it up
  if (p === '/auth/passkey/options' && m === 'POST') {
    const b = await readJson(req);
    if (!b.token) { if (!allow('passkey')) throw passkeyOff(); json(res, 200, askOptions(req, 'login')); return true; }
    const { t, user } = useTicket(b.token, ['code', 'setup']), ctx = `${t.kind}:${sha(str(b.token))}`;
    json(res, 200, t.kind === 'setup' ? createOptions(req, ctx, user) : askOptions(req, ctx, user));
    return true;
  }
  if (p === '/auth/passkey/login' && m === 'POST') {
    if (!allow('passkey')) throw passkeyOff();
    const b = await readJson(req);
    await applyResetFile();
    const user = checkPasskey(b.passkey, 'login');
    if (user.disabled) throw new HttpError(403, tx('This account is deactivated.'));
    rememberDevice(req, res, user);
    startSession(req, res, user, 'passkey');
    await saveUsersP;
    json(res, 200, { ok: true });
    return true;
  }

  // Step 2: code from the app, passkey or recovery code – or setting up the app or a passkey
  if (p === '/auth/2fa' && m === 'POST') {
    const b = await readJson(req);   // Tickets only exist after a permitted first step
    if (onlySso()) throw passwordOff();
    const { t, user, drop } = useTicket(b.token, ['code', 'setup']);
    const first = passkeyOnly();   // sets up the first passkey
    if (first ? keysOf(user).length || (t.kind === 'code' && !user.totp) : t.kind === 'setup' ? hasSecond(user) : !hasSecond(user)) { drop(); throw new HttpError(410, tx('The 2FA of this account was changed in the meantime. Please sign in again.')); }
    if (++t.tries > TICKET_TRIES) { drop(); throw new HttpError(410, tx('Too many wrong codes. Please sign in again.')); }
    const ctx = `${t.kind}:${sha(str(b.token))}`;
    if (first) {
      if (t.kind === 'code') {
        checkSecond(user, b.code);
        drop(); saveUsersLater();
        json(res, 200, setupStep(req, user));
        return true;
      }
      if (!b.passkey) throw new HttpError(400, tx('Please set up a passkey.'));
      addPasskey(req, user, b.passkey, b.name, ctx);
      user.passwordHash = null; user.totp = null; user.recovery = [];   // no longer valid from now on
      dropTicketsOf(user.id);
      rememberDevice(req, res, user);
      startSession(req, res, user, 'passkey');
      await saveUsersP;
      json(res, 200, { ok: true });
      return true;
    }
    let recovery, used;
    if (t.kind === 'setup') recovery = b.passkey ? addPasskey(req, user, b.passkey, b.name, ctx) : confirmSecret(user, t.secret, b.code);
    else if (b.passkey) checkPasskey(b.passkey, ctx, user);
    else used = checkSecond(user, b.code);
    drop();
    rememberDevice(req, res, user);
    startSession(req, res, user, '2fa');   // also saves the user (used code, new key)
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
    if (!OIDC.enabled) return loginError(res, tx('OIDC is not configured.')), true;
    try { redirect(res, await startOidc(req, res, { next: safeNext(url.searchParams.get('next')) })); }
    catch (e) { loginError(res, startProblem(e)); }
    return true;
  }

  // One-time link: /auth/link says which account it belongs to, /auth/link/start leads to the provider.
  // It is only used up by a completed sign-in, not by opening it.
  if ((p === '/auth/link' || p === '/auth/link/start') && m === 'POST') {
    if (!OIDC.enabled) throw new HttpError(400, tx('SSO is not active.'));
    const link = sha(str((await readJson(req)).token)), u = byLink(link);
    if (!u) throw linkGone();
    if (p === '/auth/link') json(res, 200, { username: u.username });
    else {
      let to;
      try { to = await startOidc(req, res, { next: '/', link }); } catch (e) { throw new HttpError(503, startProblem(e)); }
      json(res, 200, { url: to });
    }
    return true;
  }

  if (p === '/auth/oidc/callback' && m === 'GET') {
    const sp = url.searchParams;
    const state = sp.get('state') || '';
    const st = pending.get(state);
    pending.delete(state);
    addCookie(res, cookieStr(req, 'mdn_oidc', '', 0));
    if (!st || st.exp < Date.now() || parseCookies(req).mdn_oidc !== state) return loginError(res, tx('The sign-in has expired. Please try again.')), true;
    if (sp.get('error')) return loginError(res, `${tx('Sign-in cancelled:')} ` + (sp.get('error_description') || sp.get('error'))), true;
    try {
      const d = await getDiscovery();
      const body = new URLSearchParams({ grant_type: 'authorization_code', code: sp.get('code') || '', redirect_uri: st.redirect, code_verifier: st.verifier });
      const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
      const methods = d.token_endpoint_auth_methods_supported || ['client_secret_basic'];
      if (!OIDC.clientSecret) body.set('client_id', OIDC.clientId);
      else if (methods.includes('client_secret_basic') || !methods.includes('client_secret_post')) {
        headers.Authorization = 'Basic ' + Buffer.from(encodeURIComponent(OIDC.clientId) + ':' + encodeURIComponent(OIDC.clientSecret)).toString('base64');
      } else { body.set('client_id', OIDC.clientId); body.set('client_secret', OIDC.clientSecret); }
      const r = await fetch(d.token_endpoint, { method: 'POST', headers, body, signal: AbortSignal.timeout(10e3) });
      const tok = await r.json().catch(() => ({}));
      if (!r.ok || !tok.id_token) throw new Error(`${tx('Token request failed:')} ` + (tok.error_description || tok.error || 'HTTP ' + r.status));
      let claims = await verifyIdToken(tok.id_token, st.nonce);
      if (d.userinfo_endpoint && tok.access_token) {
        try {
          const ui = await fetch(d.userinfo_endpoint, { headers: { Authorization: 'Bearer ' + tok.access_token }, signal: AbortSignal.timeout(10e3) });
          if (ui.ok) { const info = await ui.json(); if (info.sub === claims.sub) claims = { ...info, ...claims, [OIDC.groupsClaim]: claims[OIDC.groupsClaim] ?? info[OIDC.groupsClaim] }; }
        } catch {}
      }
      const user = await oidcUser(claims, st.link);
      startSession(req, res, user, 'sso');
      redirect(res, st.next);
    } catch (e) {
      console.error('OIDC:', e.message);
      loginError(res, e instanceof HttpError ? e.message : `${tx('Sign-in failed:')} ` + e.message);
    }
    return true;
  }
  return false;
}

// Protected user API: /api/me, /api/users
async function handleApi(req, res, url, user) {
  const p = url.pathname, m = req.method;

  if (p === '/api/me' && m === 'GET') {
    json(res, 200, { version, user: { ...publicUser(user), passkeyList: passkeyList(req, user) }, loginMethods: [...ways], passkeys: !!passkeysHere(req), require2fa: general.require2fa, videoEmbeds: general.videoEmbeds, oidc: OIDC.enabled ? { name: OIDC.name, linkEmail: OIDC.linkEmail } : null });
    return true;
  }
  if (p === '/api/me' && m === 'POST') {
    const b = await readJson(req);
    // Check everything first and only then change something – an error message must mean that nothing was saved
    const newName = cleanName(b.name), mail = typeof b.email === 'string' ? cleanEmail(b.email) : user.email || '';
    const check = () => {
      if (newName && newName !== user.name && nameTaken(newName, user)) throw new HttpError(409, tx('Another account already has this name. Please choose a different display name.'));
      if (mail !== (user.email || '') && (/@mdnotes\.local$/i.test(mail) || mailOwner(mail, user)))
        throw new HttpError(409, tx('This email address can’t be used.'));
    };
    check();
    let newHash = null;
    if (b.newPassword !== undefined) {
      // SSO accounts: no password set by the user. Otherwise people could still get in after being blocked at the provider,
      // and a stolen session could be turned into permanent access.
      if (!pwOf(user)) throw new HttpError(403, keysOf(user).length ? tx('Your account has no password.') : tx('You sign in via SSO. Only an administrator can assign a password.'));
      await confirmPassword(user, str(b.currentPassword), tx('The current password is wrong.'));
      checkPasswordRules(b.newPassword);
      newHash = await hashPassword(b.newPassword);
      check();   // someone may have taken the name in the meantime
    }
    if (newName) user.name = newName;
    if (mail !== (user.email || '')) { user.email = mail; user.emailBySelf = true; }   // entered by the user → don't use it for SSO linking
    if (newHash) { user.passwordHash = newHash; dropSessionsOf(user.id, req.sessionKey); }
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
      if (typeof b.prefs.codeWrap === 'boolean') pr.codeWrap = b.prefs.codeWrap;
      if (typeof b.prefs.gutterLine === 'boolean') pr.gutterLine = b.prefs.gutterLine;
      if (['tab', 'spaces'].includes(b.prefs.tabKey)) pr.tabKey = b.prefs.tabKey;
      if (FORMATS.includes(b.prefs.dueFormat)) pr.dueFormat = b.prefs.dueFormat;
      if (typeof b.prefs.showVersion === 'boolean') pr.showVersion = b.prefs.showVersion;
      if (LANGS.includes(b.prefs.lang)) pr.lang = b.prefs.lang; else if (b.prefs.lang === 'auto') delete pr.lang;   // auto = language of the browser
      user.prefs = pr;
    }
    await saveUsers();
    json(res, 200, { ok: true, user: publicUser(user) });
    return true;
  }

  if (p === '/api/me/confirm' && m === 'POST') {
    const b = await readJson(req);
    // A new SSO sign-in counts as confirmation too (startSession)
    if (onlySso() || !(pwOf(user) || keysOf(user).length)) throw new HttpError(400, tx('Sign in via SSO once more to confirm.'));
    await confirmIdentity(req, user, b);
    const s = sessions[req.sessionKey];
    if (s) { s.sudo = Date.now(); saveSessions(); }
    await saveUsers();
    json(res, 200, { ok: true });
    return true;
  }

  // Ways to sign in for your own account. Every change needs a fresh confirmation (confirmIdentity).
  if (p.startsWith('/api/me/2fa/') && m === 'POST') {
    const b = await readJson(req);
    if (!pwOf(user)) throw new HttpError(400, tx('2FA is only available when signing in with a password.'));
    if (p === '/api/me/2fa/start') {
      needVault();
      await confirmIdentity(req, user, b);
      const secret = totp.newSecret();
      json(res, 200, { token: newTicket(user, 'change', { secret, sess: req.sessionKey }), ...setupInfo(user, secret) });
      return true;
    }
    if (p === '/api/me/2fa/confirm') {
      const { t, user: owner, drop } = useTicket(b.token, ['change']);
      if (owner.id !== user.id || t.sess !== req.sessionKey) throw new HttpError(410, tx('This step has expired. Please start again.'));
      if (++t.tries > TICKET_TRIES) { drop(); throw new HttpError(410, tx('Too many wrong codes. Please start again.')); }
      const recovery = confirmSecret(user, t.secret, b.code);
      drop(); dropTicketsOf(user.id); dropSessionsOf(user.id, req.sessionKey);   // other devices have to sign in again
      upgradeSession(req);
      await saveUsers();
      json(res, 200, { ok: true, recovery });
      return true;
    }
    if (p === '/api/me/2fa/disable') {
      if (!user.totp) throw new HttpError(400, tx('Codes from the app are not set up.'));
      if (needs2fa(user) && !keysOf(user).length) throw new HttpError(400, tx('A second factor is required for your account. Set up a passkey first.'));
      await confirmIdentity(req, user, b);
      if (needs2fa(user) && !keysOf(user).length) throw new HttpError(409, tx('The sign-in was changed in the meantime.'));
      user.totp = null;
      if (!hasSecond(user)) user.recovery = [];
      dropTicketsOf(user.id);
      await saveUsers();
      json(res, 200, { ok: true });
      return true;
    }
    if (p === '/api/me/2fa/recovery') {
      if (!hasSecond(user)) throw new HttpError(400, tx('2FA is not set up for this account yet.'));
      if (b.passkey) checkPasskey(b.passkey, confirmCtx(req, user), user); else checkSecond(user, b.code);
      const recovery = newRecoveryFor(user);
      await saveUsers();
      json(res, 200, { ok: true, recovery });
      return true;
    }
  }

  // Passkeys and password in your own account
  if (/^\/api\/me\/(passkeys|password)\//.test(p) && m === 'POST') {
    const b = await readJson(req), here = keysOf(user);
    // Not for SSO-only accounts: otherwise people could still get in with the passkey after being blocked at the provider
    if (!pwOf(user) && !here.length) throw new HttpError(403, tx('You sign in via SSO. You manage passkeys there.'));
    const regCtx = `new:${user.id}:${req.sessionKey}`;
    if (p === '/api/me/passkeys/ask') { json(res, 200, askOptions(req, confirmCtx(req, user), user)); return true; }
    if (p === '/api/me/passkeys/start') {
      relyingParty(req);
      await confirmIdentity(req, user, b);
      saveUsersLater();
      json(res, 200, createOptions(req, regCtx, user));
      return true;
    }
    if (p === '/api/me/passkeys/add') {
      const first = !hasSecond(user);
      const recovery = addPasskey(req, user, b.passkey, b.name, regCtx);
      if (first) { dropTicketsOf(user.id); dropSessionsOf(user.id, req.sessionKey); }   // from now on the password alone is no longer enough
      upgradeSession(req);
      await saveUsers();
      json(res, 200, { ok: true, recovery });
      return true;
    }
    if (p === '/api/me/passkeys/remove') {
      const id = str(b.id);
      const check = () => {
        if (!keysOf(user).some(k => k.id === id)) throw new HttpError(404, tx('This passkey no longer exists.'));
        if (keysOf(user).length > 1) return;
        if (!pwOf(user)) throw new HttpError(400, tx('This is your only way in. Set up another passkey or set a password first.'));
        if (needs2fa(user) && !user.totp) throw new HttpError(400, tx('A second factor is required for your account. Set up the authenticator app or another passkey first.'));
      };
      check();
      await confirmIdentity(req, user, b);
      check();   // something may have changed during the confirmation
      user.passkeys = keysOf(user).filter(k => k.id !== id);
      if (!hasSecond(user)) user.recovery = [];
      dropTicketsOf(user.id); dropSessionsOf(user.id, req.sessionKey);   // the device may be lost
      await saveUsers();
      json(res, 200, { ok: true });
      return true;
    }
    // Delete the password: only with a freshly confirmed passkey. This proves that it works.
    if (p === '/api/me/password/remove') {
      if (!user.passwordHash) throw new HttpError(400, tx('Your account has no password.'));
      if (!here.length) throw new HttpError(400, tx('Set up a passkey first.'));
      if (!allow('passkey')) throw passkeyOff();   // otherwise you could no longer get in
      checkPasskey(b.passkey, confirmCtx(req, user), user);
      user.passwordHash = null; user.totp = null; user.recovery = [];   // both are only valid together with a password
      dropTicketsOf(user.id); dropSessionsOf(user.id, req.sessionKey);
      await saveUsers();
      json(res, 200, { ok: true, user: publicUser(user) });
      return true;
    }
    if (p === '/api/me/password/set') {
      if (!allow('password')) throw passwordOff();
      if (user.passwordHash) throw new HttpError(400, tx('Your account already has a password.'));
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

  // Sign-in settings
  if (p === '/api/settings/general' && (m === 'GET' || m === 'PUT')) {
    if (user.role !== 'admin') throw new HttpError(403, tx('Administrators only.'));
    if (m === 'PUT') { needSudo(req); await saveGeneral(req, await readJson(req), user); }
    json(res, 200, generalView(req));
    return true;
  }
  if (p === '/api/settings/login' && (m === 'GET' || m === 'PUT')) {
    if (user.role !== 'admin') throw new HttpError(403, tx('Administrators only.'));
    if (m === 'PUT') { needSudo(req); await saveLogin(req, user, await readJson(req)); }
    json(res, 200, loginView(req, user));
    return true;
  }
  if (p === '/api/settings/oidc' || p === '/api/settings/oidc/test') {
    if (user.role !== 'admin') throw new HttpError(403, tx('Administrators only.'));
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
    if (user.role !== 'admin') throw new HttpError(403, tx('Administrators only.'));
    if (m !== 'GET') needSudo(req);
    if (p === '/api/users' && m === 'GET') {
      json(res, 200, { users: db.users.map(publicUser), roles: ROLES, sharedMails: sharedMails(), totpUnreadable: db.users.filter(u => u.totp && !vault.isCurrent(u.totp.secret)).length, oidc: OIDC.enabled ? { name: OIDC.name, adminGroup: OIDC.adminGroup } : null });
      return true;
    }
    if (p === '/api/users' && m === 'POST') {
      const b = await readJson(req);
      if (!b.password && !OIDC.enabled) throw new HttpError(400, tx('Please assign a password.'));
      const u = await createUser({ username: b.username, name: b.name, email: b.email, role: b.role || 'editor', password: b.password || null });
      json(res, 201, { ok: true, user: publicUser(u) });
      return true;
    }
    const lm = /^\/api\/users\/([\w-]+)\/link$/.exec(p);
    if (lm && (m === 'POST' || m === 'DELETE')) {
      const target = findUser(lm[1]);
      if (!target) throw new HttpError(404, tx('User not found.'));
      if (m === 'POST') { json(res, 201, await createLink(req, target, user)); return true; }
      delete target.link;
      await saveUsers();
      json(res, 200, { ok: true });
      return true;
    }
    const mm = /^\/api\/users\/([\w-]+)$/.exec(p);
    if (mm) {
      const target = findUser(mm[1]);
      if (!target) throw new HttpError(404, tx('User not found.'));
      if (m === 'PATCH') {
        const b = await readJson(req);
        if (b.password) checkPasswordRules(b.password);
        const newHash = b.password ? await hashPassword(b.password) : null;
        // Check everything first and only then change something – an error message must mean that nothing was saved
        const self = target.id === user.id, lastAdmin = target.role === 'admin' && admins().length <= 1;
        const newUsername = b.username !== undefined && b.username !== target.username ? cleanUsername(b.username) : target.username;
        if (!findUser(target.id)) throw new HttpError(404, tx('User not found.'));   // deleted in the meantime
        if (b.reset2fa && self) throw new HttpError(400, tx('You change your own 2FA under “My account”.'));
        if (b.reset2fa && !b.password && !target.passwordHash && !(target.oidc && allow('sso')))
          throw new HttpError(400, tx('This account has no password. Assign a new one at the same time, otherwise nobody can get in any more.'));
        if (b.role !== undefined && !ROLES.includes(b.role)) throw new HttpError(400, tx('Invalid role.'));
        if (b.disabled !== undefined && self) throw new HttpError(400, tx('You can’t deactivate yourself.'));
        if (lastAdmin && ((b.role !== undefined && b.role !== 'admin') || b.disabled)) throw new HttpError(400, tx('There must be at least one administrator.'));
        if (byName(newUsername) && byName(newUsername) !== target) throw new HttpError(409, tx('The username is already taken.'));
        const mail = typeof b.email === 'string' ? cleanEmail(b.email) : target.email || '', newMail = mail !== (target.email || '');
        if (newMail && mailOwner(mail, target)) throw mailTaken(mailOwner(mail, target));

        target.username = newUsername;
        if (b.role !== undefined) target.role = b.role;
        if (b.disabled !== undefined) { target.disabled = !!b.disabled; if (target.disabled) dropSessionsOf(target.id); }
        if (cleanName(b.name)) target.name = cleanName(b.name);
        // Only an address that really changed counts as entered by the administrator (the form always sends it)
        if (newMail) { target.email = mail; delete target.emailBySelf; }
        if (newHash) { target.passwordHash = newHash; dropSessionsOf(target.id, self ? req.sessionKey : undefined); }
        if (b.unlinkSso) target.oidc = null;
        if (b.reset2fa) clearSecond(target, txLog`by ${user.username}`);
        await saveUsers();
        json(res, 200, { ok: true, user: publicUser(target) });
        return true;
      }
      if (m === 'DELETE') {
        if (target.id === user.id) throw new HttpError(400, tx('You can’t delete yourself.'));
        if (target.role === 'admin' && admins().length <= 1) throw new HttpError(400, tx('There must be at least one administrator.'));
        db.users = db.users.filter(u => u !== target);
        dropTicketsOf(target.id);
        dropSessionsOf(target.id);
        await saveUsers();
        // only then remove their private files (they can no longer sign in from now on)
        let removed = null;
        if (hooks.userDeleted) {
          try { removed = await hooks.userDeleted(target); }
          catch (e) { console.error(txLog('Private files could not be deleted:'), e.message); removed = { error: true }; }
        }
        json(res, 200, { ok: true, privateRemoved: !!(removed && !removed.error), privateError: !!(removed && removed.error) });
        return true;
      }
    }
  }
  return false;
}

const canWrite = u => u && (u.role === 'admin' || u.role === 'editor');
// Callbacks to the server (e.g. remove private notes when a user is deleted)
let hooks = {};
const setHooks = h => { hooks = { ...hooks, ...h }; };

module.exports = { init, flush, getUser, handlePublic, handleApi, canWrite, HttpError, publicUser, DATA_DIR, setHooks, needSudo };
