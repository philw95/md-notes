// MD Notes – Einstellungen. Reihenfolge für jeden Wert: Umgebungsvariable → settings.json → Standard.
// Eine gesetzte Variable gewinnt immer, auch wenn sie erst später dazukommt. Der Wert in settings.json bleibt dabei erhalten.
// Wird als Erstes geladen, denn hier entscheidet sich auch, wo die Daten liegen und auf welchem Port der Server lauscht.
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { tx, txLog, setServerLang } = require('./i18n');

const env = process.env;
const fromEnv = name => (env[name] || '').trim();   // leer = nicht gesetzt
const fail = msg => { console.error(`\n${txLog`FEHLER: ${msg}`}\n`); process.exit(1); };

// settings.json liegt immer im Daten-Ordner aus DATA_DIR (oder ./data). Ein „dataDir“ darin verlegt nur die übrigen Daten.
const BASE_DIR = path.resolve(fromEnv('DATA_DIR') || path.join(__dirname, 'data'));
const FILE = path.join(BASE_DIR, 'settings.json');

const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
function parse(text) {
  const v = JSON.parse(text);
  if (!isObject(v)) throw new Error(tx('unerwarteter Inhalt'));
  return v;
}
// Eine beschädigte Datei darf z. B. eine abgeschaltete Passwort-Anmeldung nicht unbemerkt wieder öffnen → lieber nicht starten
let data = {};
try { data = parse(fs.readFileSync(FILE, 'utf8')); }
catch (e) {
  if (e.code !== 'ENOENT') fail(txLog`${FILE} kann nicht gelesen werden (${e.code || e.message}).\nDarin stehen die Einstellungen aus der App. Stell die Datei aus einem Backup wieder her oder lösch sie, dann gelten die Standardwerte.`);
}

// Sprache für Log und Meldungen beim Start: gilt ab hier
const readLang = v => (/^en/i.test(v) ? 'en' : 'de');
setServerLang(readLang(fromEnv('SERVER_LANG') || String(data.serverLang || '')));

// ---------- Nur auf dem Server änderbar: Variable oder settings.json, nie in der App ----------
function serverValue(name, key, dflt, read) {
  const e = fromEnv(name), j = data[key];
  const source = e ? 'env' : j !== undefined && j !== '' ? 'json' : 'default';
  return { name, key, source, value: source === 'default' ? dflt : read(e || j, e ? name : tx`„${key}“ in settings.json`) };
}
const readPort = (v, where) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 65536 ? n : fail(txLog`${where} ist kein gültiger Port: ${v}`); };
const readHost = (v, where) => (typeof v === 'string' && !/[\s/]/.test(v) ? v : fail(txLog`${where} ist keine gültige Adresse: ${v}`));
const readDir = (v, where) => {
  if (typeof v !== 'string') fail(txLog`${where} muss ein Pfad sein.`);
  if (!where.includes('settings.json')) return path.resolve(v);
  return path.isAbsolute(v) ? path.resolve(v) : fail(txLog`${where} muss ein vollständiger Pfad sein, z. B. /srv/notes.`);
};
const server = {
  port: serverValue('PORT', 'port', 3000, readPort),
  host: serverValue('HOST', 'host', '0.0.0.0', readHost),
  notesDir: serverValue('NOTES_DIR', 'notesDir', path.join(__dirname, 'notes'), readDir),
  dataDir: serverValue('DATA_DIR', 'dataDir', BASE_DIR, readDir),
};
const DATA_DIR = server.dataDir.value;
// Neuer Ordner ohne Benutzer, während es im bisherigen welche gibt: Dann stünde die Ersteinrichtung offen
if (DATA_DIR !== BASE_DIR && fs.existsSync(path.join(BASE_DIR, 'users.json')) && !fs.existsSync(path.join(DATA_DIR, 'users.json')))
  fail(txLog`„dataDir“ in settings.json zeigt auf ${DATA_DIR}, dort gibt es aber keine users.json.\nVerschieb zuerst alle Dateien außer settings.json aus ${BASE_DIR} dorthin. Sonst könnte der nächste Besucher die Ersteinrichtung übernehmen.`);

// ---------- Allgemeine Werte: auch in der App änderbar ----------
const on = v => /^(1|true|yes|on)$/i.test(v);
const GENERAL = {
  baseUrl: { env: 'BASE_URL', dflt: '', read: v => v.replace(/\/+$/, '') },
  // Tippfehler dürfen keine Sitzungen ohne Ablaufdatum ergeben
  sessionDays: { env: 'SESSION_DAYS', dflt: 30, read: v => { const n = parseFloat(v); return n > 0 && n <= 3650 ? n : 30; } },
  // admin | all | off (für niemanden Pflicht). Ein Tippfehler darf den Schutz nicht abschalten: Alles Unbekannte zählt als „all“
  require2fa: { env: 'REQUIRE_2FA', dflt: 'admin', read: v => (/^admins?$/i.test(v) ? 'admin' : /^(false|0|no|off)$/i.test(v) ? 'off' : 'all') },
  totpIssuer: { env: 'TOTP_ISSUER', dflt: 'MD Notes', read: v => v.replace(/[:\x00-\x1f\x7f]/g, ' ').trim() || 'MD Notes' },
  cookieSecure: { env: 'COOKIE_SECURE', dflt: 'auto', read: v => (on(v) ? 'true' : /^auto$/i.test(v) ? 'auto' : 'false') },
  serverLang: { env: 'SERVER_LANG', dflt: 'de', read: readLang },
  trustProxy: { env: 'TRUST_PROXY', dflt: 'false', read: v => (on(v) ? 'true' : /^auto$/i.test(v) ? 'auto' : 'false') },
};
const general = {};   // was gerade gilt
function loadGeneral() {
  for (const [k, g] of Object.entries(GENERAL)) {
    const v = fromEnv(g.env) || (['string', 'number', 'boolean'].includes(typeof data[k]) ? String(data[k]).trim() : '');
    general[k] = v ? g.read(v) : g.dflt;
  }
  setServerLang(general.serverLang);
}
loadGeneral();
// Welcher Wert gilt, wenn v gespeichert wird? (leer = Standard)
const effective = (k, v) => (v === '' ? GENERAL[k].dflt : GENERAL[k].read(String(v)));
const generalLocked = Object.keys(GENERAL).filter(k => fromEnv(GENERAL[k].env));

// ---------- Ändern (aus der App) ----------
// Änderungen laufen nacheinander: change() prüft den aktuellen Stand und liefert, was gespeichert wird, danach gilt es sofort.
// Gespeichert wird in die Datei, wie sie JETZT ist – was jemand inzwischen von Hand eingetragen hat, bleibt für den Neustart erhalten.
let queue = Promise.resolve();
function change(patch, apply = () => {}) {
  const p = queue.then(async () => {
    const next = patch();
    if (!Object.keys(next).length) return apply();   // nichts geändert → Datei nicht anfassen
    let disk = {};
    try { disk = parse(await fsp.readFile(FILE, 'utf8')); }
    catch (e) {
      if (e.code !== 'ENOENT') throw Object.assign(new Error(tx('settings.json auf dem Server ist gerade nicht lesbar oder kein gültiges JSON. Bitte dort prüfen, gespeichert wurde nichts.')), { status: 409 });
    }
    await fsp.mkdir(BASE_DIR, { recursive: true });
    const tmp = `${FILE}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify({ ...disk, ...next }, null, 2), { mode: 0o600 });
    await fsp.rename(tmp, FILE);
    data = { ...data, ...next };
    await apply();
  });
  queue = p.catch(() => {});
  return p;
}

// Ins Log kommt nur, wer etwas geändert hat und in welchem Bereich – keine Werte
const logChange = (area, user) => console.log(txLog`Einstellungen geändert durch ${user.username} (${area}).`);

module.exports = { fromEnv, get: key => data[key], change, effective, logChange, server, DATA_DIR, BASE_DIR, GENERAL, general, generalLocked, loadGeneral };
