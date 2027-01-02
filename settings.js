// MD Notes – settings. Order for every value: environment variable → settings.json → default.
// A variable that is set always wins, even if it is added later. The value in settings.json is kept.
// Loaded first, because this also decides where the data is stored and which port the server listens on.
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { tx, txLog, setServerLang } = require('./i18n');
const { replace } = require('./notefile');
const { PLATFORMS, readAllowed } = require('./public/video');

const env = process.env;
const fromEnv = name => (env[name] || '').trim();   // empty = not set
const fail = msg => { console.error(`\n${txLog`ERROR: ${msg}`}\n`); process.exit(1); };

// settings.json is always in the data folder from DATA_DIR (or ./data). A “dataDir” in it only moves the other data.
const BASE_DIR = path.resolve(fromEnv('DATA_DIR') || path.join(__dirname, 'data'));
const FILE = path.join(BASE_DIR, 'settings.json');

const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
function parse(text) {
  const v = JSON.parse(text);
  if (!isObject(v)) throw new Error(tx('unexpected content'));
  return v;
}
// A damaged file must not silently reopen e.g. a password sign-in that was turned off → better not start
let data = {};
try { data = parse(fs.readFileSync(FILE, 'utf8')); }
catch (e) {
  if (e.code !== 'ENOENT') fail(txLog`${FILE} can’t be read (${e.code || e.message}).\nIt contains the settings from the app. Restore the file from a backup or delete it, then the default values apply.`);
}

// Language of the log and startup messages: applies from here on
const readLang = v => (/^de/i.test(v) ? 'de' : 'en');
setServerLang(readLang(fromEnv('SERVER_LANG') || String(data.serverLang || '')));

// ---------- Only changeable on the server: variable or settings.json, never in the app ----------
function serverValue(name, key, dflt, read) {
  const e = fromEnv(name), j = data[key];
  const source = e ? 'env' : j !== undefined && j !== '' ? 'json' : 'default';
  return { name, key, source, value: source === 'default' ? dflt : read(e || j, e ? name : tx`“${key}” in settings.json`) };
}
const readPort = (v, where) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 65536 ? n : fail(txLog`${where} is not a valid port: ${v}`); };
const readHost = (v, where) => (typeof v === 'string' && !/[\s/]/.test(v) ? v : fail(txLog`${where} is not a valid address: ${v}`));
const readDir = (v, where) => {
  if (typeof v !== 'string') fail(txLog`${where} must be a path.`);
  if (!where.includes('settings.json')) return path.resolve(v);
  return path.isAbsolute(v) ? path.resolve(v) : fail(txLog`${where} must be a full path, e.g. /srv/notes.`);
};
const server = {
  port: serverValue('PORT', 'port', 3000, readPort),
  host: serverValue('HOST', 'host', '0.0.0.0', readHost),
  notesDir: serverValue('NOTES_DIR', 'notesDir', path.join(__dirname, 'notes'), readDir),
  dataDir: serverValue('DATA_DIR', 'dataDir', BASE_DIR, readDir),
};
const DATA_DIR = server.dataDir.value;
// New folder without users while the previous one has some: the initial setup would then be open
if (DATA_DIR !== BASE_DIR && fs.existsSync(path.join(BASE_DIR, 'users.json')) && !fs.existsSync(path.join(DATA_DIR, 'users.json')))
  fail(txLog`“dataDir” in settings.json points to ${DATA_DIR}, but there is no users.json there.\nFirst move all files except settings.json from ${BASE_DIR} there. Otherwise the next visitor could take over the initial setup.`);

// ---------- General values: also changeable in the app ----------
const on = v => /^(1|true|yes|on)$/i.test(v);
const GENERAL = {
  baseUrl: { env: 'BASE_URL', dflt: '', read: v => v.replace(/\/+$/, '') },
  // Typos must not result in sessions without an expiry date
  sessionDays: { env: 'SESSION_DAYS', dflt: 30, read: v => { const n = parseFloat(v); return n > 0 && n <= 3650 ? n : 30; } },
  // admin | all | off (required for nobody). A typo must not turn off the protection: everything unknown counts as “all”
  require2fa: { env: 'REQUIRE_2FA', dflt: 'admin', read: v => (/^admins?$/i.test(v) ? 'admin' : /^(false|0|no|off)$/i.test(v) ? 'off' : 'all') },
  totpIssuer: { env: 'TOTP_ISSUER', dflt: 'MD Notes', read: v => v.replace(/[:\x00-\x1f\x7f]/g, ' ').trim() || 'MD Notes' },
  cookieSecure: { env: 'COOKIE_SECURE', dflt: 'auto', read: v => (on(v) ? 'true' : /^auto$/i.test(v) ? 'auto' : 'false') },
  serverLang: { env: 'SERVER_LANG', dflt: 'en', read: readLang },
  // What can be played in notes: “youtube”, “vimeo”, names of PeerTube servers, or “off”. What can't be understood allows nothing
  videoEmbeds: { env: 'VIDEO_EMBEDS', dflt: Object.keys(PLATFORMS).join(), read: v => readAllowed(on(v) ? Object.keys(PLATFORMS) : v).allowed.join() || 'off' },
  // Days until something in the trash is deleted forever, 0 = never. A typo must not delete anything: everything unknown counts as “never”
  trashDays: { env: 'TRASH_DAYS', dflt: 0, read: v => (/^\d{1,4}$/.test(v) && Number(v) <= 3650 ? Number(v) : 0) },
  trustProxy: { env: 'TRUST_PROXY', dflt: 'false', read: v => (on(v) ? 'true' : /^auto$/i.test(v) ? 'auto' : 'false') },
};
const general = {};   // what currently applies
function loadGeneral() {
  for (const [k, g] of Object.entries(GENERAL)) {
    const v = fromEnv(g.env) || (['string', 'number', 'boolean'].includes(typeof data[k]) ? String(data[k]).trim() : '');
    general[k] = v ? g.read(v) : g.dflt;
  }
  setServerLang(general.serverLang);
}
loadGeneral();
// Which value applies if v is saved? (empty = default)
const effective = (k, v) => (v === '' ? GENERAL[k].dflt : GENERAL[k].read(String(v)));
const generalLocked = Object.keys(GENERAL).filter(k => fromEnv(GENERAL[k].env));

// ---------- Changing (from the app) ----------
// Changes run one after the other: change() checks the current state and returns what to save, which then applies immediately.
// Saving uses the file as it is NOW – what someone entered by hand in the meantime is kept for the restart.
let queue = Promise.resolve();
function change(patch, apply = () => {}) {
  const p = queue.then(async () => {
    const next = patch();
    if (!Object.keys(next).length) return apply();   // nothing changed → don't touch the file
    let disk = {};
    try { disk = parse(await fsp.readFile(FILE, 'utf8')); }
    catch (e) {
      if (e.code !== 'ENOENT') throw Object.assign(new Error(tx('settings.json on the server can’t be read right now or is not valid JSON. Please check it there, nothing was saved.')), { status: 409 });
    }
    await fsp.mkdir(BASE_DIR, { recursive: true });
    await replace(FILE, JSON.stringify({ ...disk, ...next }, null, 2), { mode: 0o600 });
    data = { ...data, ...next };
    await apply();
  });
  queue = p.catch(() => {});
  return p;
}

// The log only says who changed something and in which area – no values
const logChange = (area, user) => console.log(txLog`Settings changed by ${user.username} (${area}).`);

module.exports = { fromEnv, get: key => data[key], change, effective, logChange, server, DATA_DIR, BASE_DIR, GENERAL, general, generalLocked, loadGeneral };
