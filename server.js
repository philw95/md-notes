// MD Notes – ein schlanker, selbst gehosteter Markdown-Editor.
// Alle Notizen liegen als normale .md-Dateien in NOTES_DIR.
// Keine Laufzeit-Abhängigkeiten: nur Node.js >= 18.

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const settings = require('./settings');
const i18n = require('./i18n');
const { tx, txLog, txKey } = i18n;
const PORT = settings.server.port.value, HOST = settings.server.host.value, NOTES_DIR = settings.server.notesDir.value;
const auth = require('./auth');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 25 * 1024 * 1024; // 25 MB (für Bild-Uploads)

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.pdf': 'application/pdf',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
};

const IGNORED = new Set(['.git', 'node_modules', '.trash', '.DS_Store']);

// ---------- Hilfsfunktionen ----------

function send(res, status, body, headers = {}) {
  const isObj = body !== null && typeof body === 'object' && !Buffer.isBuffer(body);
  const data = isObj ? JSON.stringify(body) : body;
  res.writeHead(status, {
    'Content-Type': isObj ? MIME['.json'] : 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(data);
}

class HttpError extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}

// Wandelt einen relativen Pfad aus dem Client sicher in einen absoluten Pfad im NOTES_DIR um.
// Private Notizen: NOTES_DIR/.private/<Benutzer-ID>/… – sichtbar nur für ihren Besitzer.
const PRIVATE = '.private';
const privRel = user => `${PRIVATE}/${user.id}`;
const privAbs = user => path.join(NOTES_DIR, PRIVATE, user.id);
const isPrivRel = rel => rel === PRIVATE || rel.startsWith(PRIVATE + '/');
const SYSTEM = Symbol('system'); // nur für interne Aufrufe (Live-Bearbeiten), nie für Anfragen

// Prüft einen Pfad aus einer Anfrage. Ohne Benutzer gibt es keinen Zugriff auf private Bereiche.
function safePath(rel, user) {
  if (typeof rel !== 'string') throw new HttpError(400, tx('Pfad fehlt'));
  rel = rel.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
  const parts = rel ? rel.split('/') : [];
  if (/[\x00-\x1f\x7f]/.test(rel)) throw new HttpError(400, tx('Ungültiger Pfad'));
  if (parts.some(p => p === '..' || p === '')) throw new HttpError(400, tx('Ungültiger Pfad'));
  let rest = parts;
  if (parts[0] === PRIVATE) {
    const own = user === SYSTEM ? parts.length >= 2 : !!(user && user.id && parts[1] === user.id);
    if (!own) throw new HttpError(404, tx('Nicht gefunden'));   // fremde private Notizen „gibt es nicht“
    rest = parts.slice(2);
  }
  // .git, .trash, .gitignore usw. sind nie direkt erreichbar
  if (rest.some(p => p.startsWith('.'))) throw new HttpError(400, tx('Ungültiger Pfad'));
  const abs = path.resolve(NOTES_DIR, rel);
  if (abs !== NOTES_DIR && !abs.startsWith(NOTES_DIR + path.sep)) throw new HttpError(400, tx('Ungültiger Pfad'));
  return abs;
}
const sysPath = rel => safePath(rel, SYSTEM);

function relPath(abs) {
  return path.relative(NOTES_DIR, abs).split(path.sep).join('/');
}

function ensureMd(rel) {
  if (typeof rel !== 'string') throw new HttpError(400, tx('Name fehlt'));
  rel = rel.trim();
  if (!rel) throw new HttpError(400, tx('Name fehlt'));
  return /\.md$/i.test(rel) ? rel : rel + '.md';
}

async function readBody(req, asBuffer = false) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, tx('Zu groß'));
    chunks.push(chunk);
  }
  const buf = Buffer.concat(chunks);
  if (asBuffer) return buf;
  if (!buf.length) return {};
  let body;
  try { body = JSON.parse(buf.toString('utf8')); } catch { throw new HttpError(400, tx('Ungültiges JSON')); }
  if (!body || typeof body !== 'object') throw new HttpError(400, tx('Ungültiges JSON'));
  return body;
}

async function exists(p) {
  try { await fsp.access(p); return true; } catch { return false; }
}

async function buildTree(dir) {
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const out = [];
  for (const e of entries) {
    if (IGNORED.has(e.name) || e.name.startsWith('.')) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) {
      out.push({ type: 'dir', name: e.name, path: relPath(abs), children: await buildTree(abs) });
    } else if (e.isFile()) {
      const st = await fsp.stat(abs);
      out.push({
        type: 'file', name: e.name, path: relPath(abs), mtime: st.mtimeMs, size: st.size,
        md: /\.md$/i.test(e.name),
      });
    }
  }
  out.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, 'de', { numeric: true }) : a.type === 'dir' ? -1 : 1));
  return out;
}

async function walkMd(dir, list = []) {
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    if (IGNORED.has(e.name) || e.name.startsWith('.')) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) await walkMd(abs, list);
    else if (e.isFile() && /\.md$/i.test(e.name)) list.push(abs);
  }
  return list;
}

// Alle Notizen, die ein Benutzer sehen darf: gemeinsame + eigene private
async function userMdFiles(user) {
  const list = await walkMd(NOTES_DIR);
  if (user && user.id) { try { await walkMd(privAbs(user), list); } catch {} }
  return list;
}

function escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// ---------- Zuletzt bearbeitet (wer + wann) ----------

const META_FILE = path.join(auth.DATA_DIR, 'meta.json');
let meta = {};
try { meta = JSON.parse(fs.readFileSync(META_FILE, 'utf8')); } catch {}
let metaTimer = null;
function saveMeta() {
  clearTimeout(metaTimer);
  metaTimer = setTimeout(() => {
    const tmp = META_FILE + '.tmp';
    fsp.writeFile(tmp, JSON.stringify(meta)).then(() => fsp.rename(tmp, META_FILE)).catch(() => {});
  }, 500);
}
function touchMeta(rel, user) {
  if (!user) return;
  meta[rel] = { uid: user.id, name: user.name || user.username, time: Date.now() };
  saveMeta();
}
function moveMeta(from, to) {
  for (const k of Object.keys(meta)) {
    if (k === from || k.startsWith(from + '/')) { meta[to + k.slice(from.length)] = meta[k]; delete meta[k]; }
  }
  saveMeta();
}
async function lastEdit(rel, mtime) {
  const m = meta[rel];
  if (m && mtime <= m.time + 3000) return { name: m.name, time: m.time };
  // Fallback: letzter Git-Commit, falls er zur Änderungszeit passt
  if (git.enabled) {
    try {
      const out = (await git.run(['log', '-1', '--format=%an%x1f%at', '--', rel])).trim();
      if (out) {
        const [name, at] = out.split('\x1f');
        if (+at * 1000 >= mtime - 3000) return { name, time: +at * 1000 };
      }
    } catch {}
  }
  return { name: null, time: mtime }; // außerhalb von MD Notes geändert
}

// ---------- Papierkorb (.trash im Notizen-Ordner) ----------

const TRASH_DIR = path.join(NOTES_DIR, '.trash');
const TRASH_INDEX = path.join(TRASH_DIR, '.index.json');
async function trashIndex() { try { return JSON.parse(await fsp.readFile(TRASH_INDEX, 'utf8')); } catch { return {}; } }
async function saveTrashIndex(idx) { await fsp.mkdir(TRASH_DIR, { recursive: true }); await fsp.writeFile(TRASH_INDEX, JSON.stringify(idx, null, 1)); }
async function trashList(user) {
  const all = await trashListAll();
  // private Einträge sieht nur ihr Besitzer
  return all.filter(i => !(i.owner || isPrivRel(i.path)) || !!(user && (i.owner === user.id || (!i.owner && i.path.startsWith(privRel(user) + '/')))));
}
async function trashListAll() {
  let names;
  try { names = await fsp.readdir(TRASH_DIR, { withFileTypes: true }); } catch { return []; }
  const idx = await trashIndex();
  const out = [];
  for (const e of names) {
    if (e.name === '.index.json') continue;
    const meta = idx[e.name];
    let orig = meta ? meta.path : null, time = meta ? meta.time : null;
    if (!orig) { // ältere Einträge ohne Index: Pfad aus dem Namen lesen
      const m = /^(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)__(.+)$/.exec(e.name);
      orig = m ? m[2].replace(/__/g, '/') : e.name;
      if (m) { const [d, t] = m[1].split('T'); time = Date.parse(`${d}T${t.slice(0, 8).replace(/-/g, ':')}.${t.slice(9, 12)}Z`); }
    }
    out.push({ id: e.name, path: orig, dir: e.isDirectory(), time: time || 0, by: meta ? meta.by : '', owner: meta && meta.owner || null });
  }
  return out.sort((a, b) => b.time - a.time);
}

// ---------- Tags ----------
// Erkennt Tags im Frontmatter (tags: [a, b] / tags: a, b / Liste) und im Text (#tag).

// Alles hier läuft je Zeile genau einmal durch: Reguläre Ausdrücke, die an vielen Stellen bis zum Zeilenende suchen,
// würden bei präparierten (oder kaputt importierten) Notizen den ganzen Server minutenlang blockieren.
const TAG_RE = /(^|[\s(])#([\p{L}\p{N}_][\p{L}\p{N}_\-/]*)/gu;
const tagCache = new Map(); // abs -> { mtime, tags }

function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(text);
  if (!m) return { raw: '', data: {}, body: text };
  const data = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    let val = kv[2].trim();
    if (!val) {
      const list = [];
      while (i + 1 < lines.length && /^\s*-\s+/.test(lines[i + 1])) list.push(lines[++i].replace(/^\s*-\s+/, '').trim());
      data[kv[1]] = list;
    } else if (val.startsWith('[') && val.endsWith(']')) {
      data[kv[1]] = val.slice(1, -1).split(',').map(s => s.trim()).filter(Boolean);
    } else data[kv[1]] = val;
  }
  return { raw: m[0], data, body: text.slice(m[0].length) };
}

// „[Text](Ziel)“ → „[Text]“
function dropLinkTargets(line) {
  let out = '', pos = 0;
  for (;;) {
    const i = line.indexOf('](', pos), e = i < 0 ? -1 : line.indexOf(')', i + 2);
    if (e < 0) return out + line.slice(pos);
    out += line.slice(pos, i + 1); pos = e + 1;
  }
}
function trimTag(t) {
  let e = t.length;
  while (e > 0 && (t[e - 1] === '-' || t[e - 1] === '/')) e--;
  return t.slice(0, e).toLowerCase();
}
// Kopfzeile einer Kommentar-Box: „@Name · Datum“
function commentHead(inner) {
  const nl = inner.indexOf('\n'), line = (nl < 0 ? inner : inner.slice(0, nl)).trimStart();
  const i = line.indexOf('·'), who = line.slice(1, i < 0 ? undefined : i);
  if (line[0] !== '@' || !who) return null;
  return { who: who.trim(), date: i < 0 ? '' : line.slice(i + 1).trim(), rest: nl < 0 ? '' : inner.slice(nl + 1) };
}
// Enthält die Zeile [[ziel]] oder [[ziel|Text]]?
function linksTo(line, names) {
  for (let pos = 0, e; (e = line.indexOf(']]', pos)) >= 0; pos = e + 2) {
    const seg = line.slice(pos, e), close = seg.lastIndexOf(']');
    for (let i = seg.indexOf('[['); i >= 0;) {
      let from = i + 2;
      while (seg[from] === '[') from++;
      i = seg.indexOf('[[', from);
      const part = seg.slice(from, i < 0 ? seg.length : i), bar = part.indexOf('|');
      if (bar < 0 && i >= 0) continue;                       // hier endet kein Verweis
      if (close >= from + Math.max(bar, 0)) continue;        // einzelne „]“ sind im Verweis nicht erlaubt
      if (names.has((bar < 0 ? part : part.slice(0, bar)).toLowerCase())) return true;
    }
  }
  return false;
}

function extractTags(text) {
  const tags = new Set();
  const fm = parseFrontmatter(text);
  let t = fm.data.tags ?? fm.data.tag;
  if (typeof t === 'string') t = t.split(/[,\s]+/);
  if (Array.isArray(t)) t.forEach(x => { x = String(x).replace(/^#/, '').replace(/^["']|["']$/g, '').trim(); if (x) tags.add(x.toLowerCase()); });
  let fence = false;
  for (const line of fm.body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
    if (fence) continue;
    if (!line.includes('#')) continue;
    const clean = dropLinkTargets(line.replace(/`[^`]*`/g, ''));
    for (const m of clean.matchAll(TAG_RE)) if (m[2].length <= 200 && !/^\d+$/.test(m[2])) tags.add(trimTag(m[2]));
  }
  return [...tags];
}

async function tagsOf(abs) {
  const st = await fsp.stat(abs);
  const c = tagCache.get(abs);
  if (c && c.mtime === st.mtimeMs) return c.tags;
  const tags = extractTags(await fsp.readFile(abs, 'utf8'));
  tagCache.set(abs, { mtime: st.mtimeMs, tags });
  return tags;
}

// ---------- Git-Versionierung ----------

const { execFile } = require('child_process');
const GIT_MAX_WAIT = 5 * 60 * 1000;                                   // spätestens nach 5 Min. committen
// Jeder Wert kommt aus der Umgebung oder, wenn die Variable nicht gesetzt ist, aus der App (settings.json), sonst gilt der Standard
const GIT_VARS = { mode: 'GIT', delay: 'GIT_DELAY', push: 'GIT_PUSH', private: 'GIT_PRIVATE', name: 'GIT_NAME', email: 'GIT_EMAIL' };
const gitFromEnv = Object.entries(GIT_VARS).filter(([, v]) => (process.env[v] || '').trim()).map(([k]) => k);
const isOff = v => /^(0|false|no|off)$/i.test(v), isOn = v => /^(1|true|yes|on)$/i.test(v);
const validMail = s => /^[^\s<>@]+@[^\s<>@]+$/.test(s);
const GIT_DEFAULTS = { name: 'MD Notes', email: 'mdnotes@localhost' };
function readGitConfig() {
  const app = settings.get('git') || {};
  const from = (k, parse, dflt) => gitFromEnv.includes(k) ? parse(process.env[GIT_VARS[k]].trim()) : (app[k] ?? dflt);
  const delay = Number(from('delay', v => parseInt(v, 10), 60));
  return {
    mode: from('mode', v => (isOff(v) ? 'off' : v.toLowerCase()), 'auto'),   // auto | on | off
    delay: Number.isFinite(delay) && delay >= 0 ? delay : 60,                // Sekunden Ruhe vor dem Commit
    push: from('push', isOn, false) === true,
    private: from('private', v => !isOff(v), true) !== false,                // private Notizen versionieren
    name: gitText(from('name', v => v, '')) || GIT_DEFAULTS.name,
    email: gitText(from('email', v => v, '')).replace(/ /g, '') || GIT_DEFAULTS.email,
  };
}
let gitCfg = { mode: 'off', delay: 60, push: false, private: true, ...GIT_DEFAULTS };   // bis git.init()

// Autor eines Commits. Ein Name, den Git ablehnt, würde das Versionieren verhindern – und die Änderungen landeten
// später unter dem Namen des Nächsten. Darum hier immer etwas Gültiges liefern.
const gitText = s => { s = String(s || '').replace(/[\x00-\x1f\x7f-\x9f<>]/g, ' ').replace(/\s+/g, ' ').trim(); return /[\p{L}\p{N}]/u.test(s) ? s : ''; };
const gitIdent = u => ({ name: gitText(u.name) || gitText(u.username) || txLog('Benutzer'), email: gitText(u.email).replace(/ /g, '') || `${gitText(u.username) || 'user'}@mdnotes.local` });
// Git braucht die Zugangsdaten der App nicht. Nach einem Passwort fragen kann es hier auch nicht – lieber gleich scheitern als hängen
const GIT_ENV = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(SECRET_KEY|OIDC_|ADMIN_|AUTH_)/.test(k))), GIT_TERMINAL_PROMPT: '0' };
// Fehlermeldung von Git für Log und Oberfläche: ohne Zugangsdaten, die in der Adresse des Repositorys stehen können
const gitError = e => String(e.stderr || e.message).replace(/\/\/[^/\s]*@/g, '//***@').trim();
const PRIVATE_MARK = '# added by MD Notes: do not version private notes';
const PRIVATE_MARKS = [PRIVATE_MARK, '# von MD Notes: private Notizen nicht versionieren'];   // so hieß die Zeile früher

const git = {
  enabled: false, error: '', pushError: '', privateVersioned: true, prefix: '', queue: Promise.resolve(), timer: null, firstChange: 0, lastCommit: null, author: null, coauthors: new Map(),
  addCoauthor(u) { if (u) this.coauthors.set(u.id, gitIdent(u)); },
  run(args, opts = {}) {
    return new Promise((resolve, reject) => {
      // --literal-pathspecs: Pfade wörtlich nehmen. Sonst wären „*“ oder „:/“ Suchmuster und würden auch fremde private Notizen treffen
      execFile('git', [...(opts.patterns ? [] : ['--literal-pathspecs']), '-c', 'safe.directory=*', '-c', 'core.quotepath=off', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args],
        { cwd: NOTES_DIR, env: GIT_ENV, timeout: opts.timeout || 0, maxBuffer: 50 * 1024 * 1024, encoding: opts.buffer ? 'buffer' : 'utf8' },
        (err, stdout, stderr) => err ? reject(Object.assign(err, { stderr: String(stderr) })) : resolve(stdout));
    });
  },
  // Git-Aufrufe nacheinander ausführen, damit sich nichts überschneidet
  serial(fn) { const p = this.queue.then(fn, fn); this.queue = p.catch(() => {}); return p; },

  init() { return this.configure(true); },

  // Einstellungen übernehmen: beim Start und nach jeder Änderung in der App
  async configure(start = false) {
    const hadPush = gitCfg.push;
    await this.serial(async () => {   // laufende Commits gehören noch zu den bisherigen Einstellungen
      gitCfg = readGitConfig();
      if (gitCfg.mode !== 'off' && !this.enabled) await this.setup();
      else if (this.enabled) await this.applyPrivate().catch(e => console.error(txLog('.gitignore konnte nicht angepasst werden:'), gitError(e)));
    });
    if (gitCfg.mode === 'off') {
      if (this.enabled) { try { await this.commit(); } catch (e) { console.error(txLog('Git-Commit fehlgeschlagen:'), gitError(e)); } }   // offene Änderungen noch sichern
      this.enabled = false; this.error = ''; clearTimeout(this.timer); this.timer = null; this.firstChange = 0;
      return;
    }
    if (!this.enabled) return;
    if (!gitCfg.push) this.pushError = '';
    this.schedule(1000);   // offene Änderungen sichern
    this.author = null;
    if (gitCfg.push && !hadPush && !start) this.push();   // gerade eingeschaltet: Bisheriges gleich übertragen
  },

  async setup() {
    this.error = '';
    try { await this.run(['--version']); } catch {
      this.error = txKey('Git ist auf dem Server nicht installiert.');
      if (gitCfg.mode === 'on') console.error(txLog('GIT=on, aber git ist nicht installiert.'));
      return;
    }
    try {
      const inside = (await this.run(['rev-parse', '--is-inside-work-tree']).catch(() => '')).trim() === 'true';
      if (!inside) {
        await this.run(['init', '-q']);
        console.log(txLog('Git-Repository im Notizen-Ordner angelegt.'));
      }
      this.prefix = (await this.run(['rev-parse', '--show-prefix'])).trim();
      const gi = path.join(NOTES_DIR, '.gitignore');
      if (!(await exists(gi))) await fsp.writeFile(gi, '.trash/\n*.tmp\n.DS_Store\n');
      await this.applyPrivate();
      this.enabled = true;
      console.log(txLog`Git-Versionierung aktiv (Commit ${gitCfg.delay}s nach der letzten Änderung${gitCfg.push ? txLog(', mit Push') : ''}${gitCfg.private ? '' : txLog(', ohne private Notizen')}).`);
    } catch (e) {
      this.error = gitError(e).slice(0, 300);
      console.error(txLog('Git konnte nicht eingerichtet werden:'), gitError(e));
    }
  },

  // Private Notizen versionieren oder nicht (z. B. wenn auf einen fremden Server übertragen wird). Geregelt wird das über .gitignore.
  // Entfernt wird später nur die eigene, markierte Zeile – wer .private/ selbst eingetragen hat, behält den Ausschluss.
  async applyPrivate() {
    const gi = path.join(NOTES_DIR, '.gitignore'), cur = await fsp.readFile(gi, 'utf8').catch(() => '');
    if (!gitCfg.private) {
      if (!/^\.private\/?\s*$/m.test(cur)) await fsp.writeFile(gi, cur.replace(/\n?$/, '\n') + `${PRIVATE_MARK}\n.private/\n`);
      await this.run(['rm', '-r', '-q', '--cached', '--ignore-unmatch', '.private']);
    } else if (PRIVATE_MARKS.some(m => cur.includes(m))) {
      await fsp.writeFile(gi, PRIVATE_MARKS.reduce((text, m) => text.replace(m + '\n.private/\n', ''), cur));
    }
    // Was wirklich gilt, entscheidet Git (Rückgabewert 1 = nicht ausgeschlossen)
    const ignored = await this.run(['check-ignore', '-q', '--no-index', '.private/x'], { patterns: true }).then(() => true, e => (e.code === 1 ? false : !gitCfg.private));
    this.privateVersioned = !ignored || !!(await this.run(['ls-files', '--', '.private'])).trim();
  },

  push() {
    return this.run(['push', '-q']).then(() => { this.pushError = ''; }, e => {
      this.pushError = gitError(e).slice(0, 500);
      console.error(txLog('Git-Push fehlgeschlagen:'), gitError(e));
    });
  },

  // Hat ein anderer Benutzer noch offene Änderungen, werden diese zuerst unter dessen Namen gespeichert
  async beforeWrite(user) {
    if (this.enabled && this.timer && this.author && user && this.author.id !== user.id) {
      try { await this.commit(); } catch (e) { console.error(txLog('Git-Commit fehlgeschlagen:'), gitError(e)); }
    }
  },

  schedule(delay = gitCfg.delay * 1000, user) {
    if (!this.enabled) return;
    if (user) this.author = { id: user.id, ...gitIdent(user) };
    const now = Date.now();
    if (!this.firstChange) this.firstChange = now;
    clearTimeout(this.timer);
    const wait = Math.max(0, Math.min(delay, this.firstChange + GIT_MAX_WAIT - now));
    this.timer = setTimeout(() => this.commit().catch(e => console.error(txLog('Git-Commit fehlgeschlagen:'), gitError(e))), wait);
  },

  commit(message, by) {
    if (!this.enabled) return Promise.resolve(null);
    clearTimeout(this.timer); this.timer = null; this.firstChange = 0;
    const author = by ? gitIdent(by) : (this.author || { name: gitCfg.name, email: gitCfg.email });
    this.author = null;
    const co = [...this.coauthors.values()].filter(c => c.email !== author.email);
    this.coauthors.clear();
    return this.serial(async () => {
      await this.run(['add', '-A', '.']);
      const status = (await this.run(['status', '--porcelain', '-z', '--', '.']));
      const entries = status.split('\0').filter(Boolean).filter(s => /^[ MADRCU?]{2} /.test(s));
      if (!entries.length) return null;
      const all = entries.map(s => s.slice(3));
      const names = all.filter(n => !n.split('/').includes(PRIVATE)).map(n => n.replace(/\.md$/, ''));
      const priv = all.length - names.length;
      if (priv) names.push(priv === 1 ? txLog('eine private Notiz') : txLog`${priv} private Dateien`);
      const summary = names.length <= 3 ? names.join(', ') : txLog`${names.slice(0, 3).join(', ')} und ${names.length - 3} weitere`;
      let msg = message ? message : txLog`Automatisch: ${summary}`;
      if (co.length) msg += '\n\n' + co.map(c => `Co-authored-by: ${c.name} <${c.email}>`).join('\n');
      await this.run(['-c', `user.name=${gitCfg.name}`, '-c', `user.email=${gitCfg.email}`, 'commit', '-q',
        `--author=${author.name} <${author.email}>`, '-m', msg.replace(/\0/g, '')]);
      this.lastCommit = Date.now();
      if (gitCfg.push) this.push();
      return msg;
    });
  },

  async history(rel) {
    const out = await this.run(['log', '--follow', '-n', '200', '--format=%x1e%H%x1f%at%x1f%an%x1f%s', '--name-only', '--', rel]);
    return out.split('\x1e').filter(s => s.trim()).map(rec => {
      const [head, ...rest] = rec.split('\n');
      const [hash, at, author, subject] = head.split('\x1f');
      const file = rest.map(s => s.trim()).filter(Boolean)[0] || '';
      const repoRel = file.startsWith(this.prefix) ? file.slice(this.prefix.length) : file;
      return { hash, date: +at * 1000, author, subject, path: repoRel };
    });
  },

  async show(hash, rel) {
    if (!/^[0-9a-f]{7,40}$/i.test(hash)) throw new HttpError(400, tx('Ungültige Version'));
    return this.run(['show', `${hash}:./${rel}`]);
  },
};

// ---------- Erlaubte Uploads: Markdown, Text, Bilder ----------
// Geprüft wird die Endung UND der Inhalt (Dateisignatur), damit z. B. keine umbenannte .exe als „bild.png“ durchkommt.
const UPLOAD_TYPES = {
  md: 'text', txt: 'text',
  png: b => b.length > 8 && b.readUInt32BE(0) === 0x89504E47,
  jpg: b => b.length > 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF,
  jpeg: b => UPLOAD_TYPES.jpg(b),
  gif: b => b.length > 6 && /^GIF8[79]a$/.test(b.toString('latin1', 0, 6)),
  webp: b => b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
  avif: b => b.length > 12 && /^ftyp(avif|avis)$/.test(b.toString('latin1', 4, 12)),
  bmp: b => b.length > 2 && b.toString('latin1', 0, 2) === 'BM',
  svg: b => { try { return /<svg[\s>]/i.test(new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, 4096))); } catch { return false; } },
};
const uploadHint = () => tx('Erlaubt sind .md, .txt und Bilder (PNG, JPG, GIF, WebP, SVG, AVIF, BMP). HTML, ZIP und HEIC wandelt die App beim Hochladen automatisch um.');
// Text sicher als UTF-8 lesen: ungültiges UTF-8 (z. B. alte Windows-Dateien) wird aus Windows-1252 umgewandelt
function decodeText(buf) {
  if (buf.includes(0)) throw new HttpError(415, `${tx('Die Datei ist keine Textdatei.')} ` + uploadHint());
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { text = new TextDecoder('windows-1252').decode(buf); }
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  return text.replace(/\r\n?/g, '\n');
}

// ---------- Gemeinsames Live-Bearbeiten ----------
const { streamZip } = require('./zip');
const collab = require('./collab')({
  notesDir: NOTES_DIR, safePath: (rel, user) => user ? safePath(rel, user) : sysPath(rel), relPath: abs => relPath(abs), auth, canWrite: auth.canWrite,
  onSaved(rel, user, editors) {
    touchMeta(rel, user);
    editors.forEach(e => git.addCoauthor(e));
    git.schedule(undefined, user);
  },
});

// Benutzer gelöscht → seine privaten Notizen endgültig entfernen (inkl. Papierkorb-Einträgen und Bearbeitungsinfos)
auth.setHooks({
  async userDeleted(u) {
    if (!u || !u.id) return { files: 0 };
    const rel = privRel(u), abs = privAbs(u);
    await collab.flushAll().catch(() => {});
    await collab.deleted(rel);                       // offene Live-Verbindungen schließen
    let files = 0;
    try { files = (await streamCount(abs)); } catch {}
    await fsp.rm(abs, { recursive: true, force: true });
    // Papierkorb: private Einträge dieses Benutzers
    const idx = await trashIndex();
    let changed = false;
    for (const it of await trashListAll()) {
      if (it.owner === u.id || it.path === rel || it.path.startsWith(rel + '/')) {
        await fsp.rm(path.join(TRASH_DIR, it.id), { recursive: true, force: true });
        delete idx[it.id]; changed = true;
      }
    }
    if (changed) await saveTrashIndex(idx);
    for (const k of Object.keys(meta)) if (k === rel || k.startsWith(rel + '/')) delete meta[k];
    saveMeta();
    for (const k of tagCache.keys()) if (k === abs || k.startsWith(abs + path.sep)) tagCache.delete(k);
    git.schedule(1000);                              // Löschung zeitnah versionieren
    console.log(txLog`Benutzer ${u.username} gelöscht – private Dateien entfernt (${files}).`);
    return { files };
  },
});
async function streamCount(dir) {
  let n = 0;
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) n += e.isDirectory() ? await streamCount(path.join(dir, e.name)) : 1;
  return n;
}

async function shutdown() {
  try { await collab.flushAll(); } catch {}
  try { await auth.flush(); } catch {}
  try { await git.commit(); } catch {}
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// ---------- Git-Einstellungen (nur Administratoren) ----------

async function gitView() {
  let remote = '', privateHistory = false;
  if (git.enabled) {
    // Stehen (auch alte) Versionen privater Notizen im Verlauf? Ein Push überträgt immer den ganzen Verlauf.
    privateHistory = !!(await git.run(['log', '-1', '--format=%H', '--', '.private']).catch(() => '')).trim();
    try {
      const names = (await git.run(['remote'])).trim().split('\n').filter(Boolean), name = names.includes('origin') ? 'origin' : names[0];
      if (name) remote = gitError({ message: await git.run(['remote', 'get-url', '--push', name]) });
    } catch {}
  }
  return { env: gitFromEnv, vars: GIT_VARS, values: { ...gitCfg, mode: gitCfg.mode === 'off' ? 'off' : 'auto' }, enabled: git.enabled, error: tx(git.error),
    remote, pushError: git.pushError, privateVersioned: git.privateVersioned, privateHistory, maxDelay: GIT_MAX_WAIT / 1000 };
}
// Prüft, was die App schickt. Nur bekannte Felder, und keine, die die Umgebung festlegt.
function cleanGit(b) {
  const out = {}, bool = k => { if (typeof b[k] !== 'boolean') throw new HttpError(400, tx('Ungültige Einstellung.')); return b[k]; };
  for (const k of Object.keys(GIT_VARS)) {
    if (b[k] === undefined) continue;
    if (gitFromEnv.includes(k)) throw new HttpError(409, tx`Das ist über die Umgebungsvariable ${GIT_VARS[k]} eingestellt und lässt sich hier nicht ändern.`);
    if (k === 'push' || k === 'private') out[k] = bool(k);
    else if (k === 'mode') { if (!['auto', 'off'].includes(b.mode)) throw new HttpError(400, tx('Ungültige Einstellung.')); out.mode = b.mode; }
    else if (k === 'delay') {
      if (!Number.isInteger(b.delay) || b.delay < 5 || b.delay > GIT_MAX_WAIT / 1000) throw new HttpError(400, tx`Die Wartezeit muss zwischen 5 und ${GIT_MAX_WAIT / 1000} Sekunden liegen.`);
      out.delay = b.delay;
    } else {
      const v = typeof b[k] === 'string' ? gitText(b[k]).slice(0, 100) : '';
      if (k === 'email' && v && !validMail(v)) throw new HttpError(400, tx('Die E-Mail-Adresse ist ungültig.'));
      out[k] = v;
    }
  }
  // Das Formular schickt immer alle Felder – übrig bleibt, was sich wirklich ändert
  const now = { ...gitCfg, mode: gitCfg.mode === 'off' ? 'off' : 'auto' };
  for (const k of Object.keys(out)) if ((out[k] === '' ? GIT_DEFAULTS[k] : out[k]) === now[k]) delete out[k];
  return out;
}
async function gitSettings(req, res, url, user) {
  if (user.role !== 'admin') throw new HttpError(403, tx('Nur für Administratoren.'));
  if (url.pathname === '/api/settings/git/test' && req.method === 'POST') {
    // Probelauf: baut die Verbindung auf und prüft die Rechte, überträgt aber nichts
    if (!git.enabled) throw new HttpError(400, tx('Git-Versionierung ist nicht aktiv.'));
    try { await git.run(['push', '--dry-run', '-q'], { timeout: 20e3 }); }
    catch (e) {
      const t = gitError(e);
      throw new HttpError(422, e.killed ? tx('Keine Antwort nach 20 Sekunden.')
        : /No configured push destination/i.test(t) ? tx('Im Notizen-Ordner ist kein entferntes Repository eingetragen (git remote add origin …).')
        : /no upstream branch/i.test(t) ? tx('Der erste Push muss von Hand laufen: git push -u origin HEAD')
        : `${tx('Die Übertragung würde scheitern:')} ` + t.slice(0, 400));
    }
    return send(res, 200, { ok: true });
  }
  if (url.pathname === '/api/settings/git' && req.method === 'PUT') {
    auth.needSudo(req);
    const next = cleanGit(await readBody(req));
    const changed = Object.keys(next).length > 0;
    // configure() läuft auch ohne Änderung: Speichern ist so ein neuer Versuch, wenn Git vorher einen Fehler hatte
    await settings.change(() => (changed ? { git: { ...settings.get('git'), ...next } } : {}), () => git.configure());
    if (changed) settings.logChange('Git', user);
  } else if (url.pathname !== '/api/settings/git' || req.method !== 'GET') throw new HttpError(404, tx('Unbekannter Endpunkt'));
  return send(res, 200, await gitView());
}

// ---------- API ----------

async function api(req, res, url, user) {
  const p = url.pathname;
  const q = url.searchParams;
  const m = req.method;

  if (p === '/api/tree' && m === 'GET') {
    let priv = [];
    try { priv = await buildTree(privAbs(user)); } catch {}
    const tree = [{ type: 'dir', name: tx('Privat'), path: privRel(user), private: true, children: priv }, ...await buildTree(NOTES_DIR)];
    const privVersioned = git.enabled && git.privateVersioned;
    return send(res, 200, { root: path.basename(NOTES_DIR), tree, privateRoot: privRel(user), privateInfo: { versioned: privVersioned, pushed: privVersioned && gitCfg.push }, trash: (await trashList(user)).length });
  }

  // Ordner (oder alle Notizen) als ZIP herunterladen
  if (p === '/api/zip' && m === 'GET') {
    const rel = (q.get('path') || '').replace(/^\/+|\/+$/g, '');
    const abs = safePath(rel, user);
    const st = await fsp.stat(abs).catch(() => null);
    if (!st || !st.isDirectory()) throw new HttpError(404, tx('Ordner nicht gefunden'));
    try { await collab.flushAll(); } catch {}   // offene Live-Änderungen zuerst speichern
    const folder = !rel ? tx('Notizen') : abs === privAbs(user) ? tx('Privat') : path.basename(abs);
    const fname = `${folder}-${new Date().toISOString().slice(0, 10)}.zip`;
    const ascii = fname.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.\- ]/g, '_');
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fname)}`,
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    });
    try { await streamZip(abs, res, rel ? folder + '/' : ''); res.end(); }
    catch (e) { console.error(txLog('ZIP fehlgeschlagen:'), e.message); res.destroy(e); }
    return;
  }

  if (p === '/api/file' && m === 'GET') {
    const abs = safePath(q.get('path'), user);
    if (!(await fsp.stat(abs).catch(() => null))?.isFile()) throw new HttpError(404, tx('Nicht gefunden'));
    const [disk, st] = await Promise.all([fsp.readFile(abs, 'utf8'), fsp.stat(abs)]);
    const live = collab.currentText(relPath(abs));
    return send(res, 200, { path: relPath(abs), content: live ?? disk, live: live !== null, mtime: st.mtimeMs, lastEdit: await lastEdit(relPath(abs), st.mtimeMs) });
  }

  // Speichern (mit Konflikterkennung über mtime)
  if (p === '/api/file' && m === 'PUT') {
    const body = await readBody(req);
    const abs = safePath(body.path, user);
    // Über die Notiz-API nur Notizen schreiben – Bilder & Co. nur über den Upload (mit Inhaltsprüfung)
    if (!/\.md$/i.test(abs)) throw new HttpError(415, tx('Nur Notizen (.md) können so gespeichert werden.'));
    if (typeof body.content !== 'string') throw new HttpError(400, tx('Inhalt fehlt'));
    if (body.mtime && !body.force && (await exists(abs))) {
      const st = await fsp.stat(abs);
      if (Math.abs(st.mtimeMs - body.mtime) > 1) {
        return send(res, 409, { error: tx('Die Datei wurde zwischenzeitlich extern geändert.'), mtime: st.mtimeMs });
      }
    }
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    const tmp = abs + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
    await fsp.writeFile(tmp, body.content, 'utf8');
    await fsp.rename(tmp, abs);
    const st = await fsp.stat(abs);
    touchMeta(relPath(abs), user);
    await collab.fileChanged(relPath(abs));
    return send(res, 200, { ok: true, mtime: st.mtimeMs, lastEdit: { name: user.name || user.username, time: Date.now() } });
  }

  // Neue Notiz anlegen
  if (p === '/api/file' && m === 'POST') {
    const body = await readBody(req);
    const rel = ensureMd(body.path || '');
    const abs = safePath(rel, user);
    if (await exists(abs)) throw new HttpError(409, tx('Eine Datei mit diesem Namen existiert bereits.'));
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    const title = path.basename(rel).replace(/\.md$/i, '');
    await fsp.writeFile(abs, typeof body.content === 'string' ? body.content : `# ${title}\n\n`, 'utf8');
    touchMeta(relPath(abs), user);
    const st = await fsp.stat(abs);
    return send(res, 201, { ok: true, path: relPath(abs), mtime: st.mtimeMs });
  }

  if (p === '/api/folder' && m === 'POST') {
    const body = await readBody(req);
    const abs = safePath(body.path, user);
    if (await exists(abs)) throw new HttpError(409, tx('Ordner existiert bereits.'));
    await fsp.mkdir(abs, { recursive: true });
    return send(res, 201, { ok: true, path: relPath(abs) });
  }

  if (p === '/api/rename' && m === 'POST') {
    const body = await readBody(req);
    const from = safePath(body.from, user);
    const to = safePath(body.to, user);
    if (from === NOTES_DIR || from === privAbs(user) || to === privAbs(user)) throw new HttpError(400, tx('Der Bereich „Privat“ kann nicht umbenannt werden.'));
    const fromSt = await fsp.stat(from).catch(() => null);
    if (!fromSt) throw new HttpError(404, tx('Nicht gefunden'));
    if (to === from || to.startsWith(from + path.sep)) throw new HttpError(400, tx('Ein Ordner kann nicht in sich selbst verschoben werden.'));
    // Dateien behalten ihre Art: aus einer Notiz wird z. B. keine .html- oder .svg-Datei (die sonst ungeprüft wäre)
    if (fromSt.isFile() && path.extname(from).toLowerCase() !== path.extname(to).toLowerCase())
      throw new HttpError(400, tx('Die Dateiendung kann beim Umbenennen nicht geändert werden.'));
    if (await exists(to)) throw new HttpError(409, tx('Ziel existiert bereits.'));
    await collab.flushAll();
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.rename(from, to);
    moveMeta(relPath(from), relPath(to));
    const toRel = relPath(to);
    await collab.renamed(relPath(from), toRel, isPrivRel(toRel) ? u => !!u && toRel.startsWith(privRel(u) + '/') : null);
    return send(res, 200, { ok: true, path: relPath(to) });
  }

  // Löschen = in .trash verschieben (wiederherstellbar)
  if (p === '/api/file' && m === 'DELETE') {
    const abs = safePath(q.get('path'), user);
    if (abs === NOTES_DIR || abs === privAbs(user)) throw new HttpError(400, tx('Dieser Ordner kann nicht gelöscht werden.'));
    if (!(await exists(abs))) throw new HttpError(404, tx('Nicht gefunden'));
    await collab.flushAll();
    await collab.deleted(relPath(abs));
    await fsp.mkdir(TRASH_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    let flat = relPath(abs).replace(/\//g, '__');
    // Dateinamen dürfen höchstens 255 Bytes haben – der volle Pfad steht im Index
    if (Buffer.byteLength(flat) > 200) flat = Buffer.from(flat).subarray(0, 180).toString('utf8').replace(/\uFFFD+$/, '') + '~' + crypto.createHash('sha1').update(flat).digest('hex').slice(0, 12);
    const id = `${stamp}__${flat}`;
    const isDir = (await fsp.stat(abs)).isDirectory();
    await fsp.rename(abs, path.join(TRASH_DIR, id));
    const idx = await trashIndex();
    idx[id] = { path: relPath(abs), dir: isDir, time: Date.now(), by: user ? (user.name || user.username) : '', owner: isPrivRel(relPath(abs)) ? user.id : undefined };
    await saveTrashIndex(idx);
    return send(res, 200, { ok: true, id });
  }

  // Papierkorb: anzeigen, wiederherstellen, endgültig löschen
  if (p === '/api/trash' && m === 'GET') {
    return send(res, 200, { items: await trashList(user) });
  }
  if (p === '/api/trash/restore' && m === 'POST') {
    const body = await readBody(req);
    const item = (await trashList(user)).find(i => i.id === body.id);
    if (!item) throw new HttpError(404, tx('Nicht im Papierkorb'));
    let target = safePath(item.path, user);
    if (await exists(target)) {
      const ext = item.dir ? '' : path.extname(target);
      const base = target.slice(0, target.length - ext.length);
      let n = 1;
      do { target = tx`${base} (wiederhergestellt${n > 1 ? ' ' + n : ''})${ext}`; n++; } while (await exists(target));
    }
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.rename(path.join(TRASH_DIR, item.id), target);
    const idx = await trashIndex(); delete idx[item.id]; await saveTrashIndex(idx);
    if (!item.dir) touchMeta(relPath(target), user);
    return send(res, 200, { ok: true, path: relPath(target) });
  }
  if (p === '/api/trash' && m === 'DELETE') {
    const all = q.get('all') === '1';
    const items = await trashList(user);
    const sel = all ? items : items.filter(i => i.id === q.get('id'));
    if (!sel.length) throw new HttpError(404, tx('Nicht im Papierkorb'));
    const idx = await trashIndex();
    for (const i of sel) { await fsp.rm(path.join(TRASH_DIR, i.id), { recursive: true, force: true }); delete idx[i.id]; }
    await saveTrashIndex(idx);
    return send(res, 200, { ok: true, removed: sel.length });
  }

  // Volltextsuche
  if (p === '/api/search' && m === 'GET') {
    const term = (q.get('q') || '').trim().slice(0, 200);
    if (!term) return send(res, 200, { results: [] });
    const re = new RegExp(escapeRegExp(term), 'i');
    const results = [];
    for (const abs of await userMdFiles(user)) {
      const rel = relPath(abs);
      let content; try { content = await fsp.readFile(abs, 'utf8'); } catch { continue; }
      const nameHit = re.test(rel);
      const lines = content.split('\n');
      const hits = [];
      for (let i = 0; i < lines.length && hits.length < 3; i++) {
        if (re.test(lines[i])) hits.push({ line: i + 1, text: lines[i].trim().slice(0, 200) });
      }
      if (nameHit || hits.length) results.push({ path: rel, nameHit, hits });
      if (results.length >= 100) break;
    }
    results.sort((a, b) => (b.nameHit - a.nameHit));
    return send(res, 200, { results });
  }

  // Rückverweise: welche Notizen verlinken auf [[name]]
  if (p === '/api/backlinks' && m === 'GET') {
    const target = (q.get('path') || '').replace(/\.md$/i, '');
    const base = target.split('/').pop();
    const names = new Set([target.toLowerCase(), base.toLowerCase()]);
    const results = [];
    for (const abs of await userMdFiles(user)) {
      const rel = relPath(abs);
      if (rel.replace(/\.md$/i, '') === target) continue;
      let content; try { content = await fsp.readFile(abs, 'utf8'); } catch { continue; }
      const line = content.includes('[[') && content.split('\n').find(l => linksTo(l, names));
      if (line) results.push({ path: rel, text: line.trim().slice(0, 200) });
    }
    return send(res, 200, { results });
  }

  // Bild/Datei-Upload (z. B. per Einfügen aus der Zwischenablage)
  if (p === '/api/upload' && m === 'POST') {
    const dir = q.has('dir') ? q.get('dir') : 'attachments';   // leer = Hauptordner
    let name = (q.get('name') || 'file').replace(/[^\w.\-äöüÄÖÜß ()]/g, '_').replace(/^\.+/, '_');
    name = name.replace(/\.(markdown|mdown|mkd|mkdn|txt)$/i, '.md');   // andere Markdown-Endungen und Text → .md (bearbeitbar)
    const kind = UPLOAD_TYPES[(path.extname(name).slice(1) || '').toLowerCase()];
    if (!kind) throw new HttpError(415, tx`„${name}“ kann nicht hochgeladen werden. ${uploadHint()}`);
    const buf = await readBody(req, true);
    if (!buf.length) throw new HttpError(400, tx`„${name}“ ist leer.`);
    if (kind !== 'text' && !kind(buf)) throw new HttpError(415, tx`„${name}“ ist kein gültiges Bild (Inhalt passt nicht zur Endung).`);
    const absDir = safePath(dir, user);
    await fsp.mkdir(absDir, { recursive: true });
    let abs = path.join(absDir, name);
    const ext = path.extname(name);
    let i = 1;
    while (await exists(abs)) abs = path.join(absDir, `${path.basename(name, ext)}-${i++}${ext}`);
    safePath(relPath(abs), user);
    if (kind === 'text') {
      // Markdown/Text: als UTF-8 speichern (BOM entfernen, Windows-Zeilenenden vereinheitlichen)
      await fsp.writeFile(abs, decodeText(buf), 'utf8');
      if (/\.md$/i.test(abs)) touchMeta(relPath(abs), user);
    } else await fsp.writeFile(abs, buf);
    return send(res, 201, { ok: true, path: relPath(abs), renamed: path.basename(abs) !== name });
  }

  // Tags aller Notizen
  if (p === '/api/tags' && m === 'GET') {
    const files = {};
    for (const abs of await userMdFiles(user)) {
      const t = await tagsOf(abs).catch(() => []);
      if (t.length) files[relPath(abs)] = t;
    }
    return send(res, 200, { files });
  }

  // Startseite: zuletzt bearbeitet, offene Aufgaben, offene Kommentare, Tags
  if (p === '/api/dashboard' && m === 'GET') {
    const files = [];
    for (const abs of await userMdFiles(user)) {
      let st; try { st = await fsp.stat(abs); } catch { continue; } // inzwischen gelöscht
      files.push({ abs, rel: relPath(abs), mtime: st.mtimeMs });
    }
    files.sort((a, b) => b.mtime - a.mtime);
    const recent = [];
    for (const f of files.slice(0, 8)) recent.push({ path: f.rel, mtime: f.mtime, lastEdit: await lastEdit(f.rel, f.mtime) });
    const tasks = [], comments = [], tagCount = new Map();
    for (const f of files) {
      let text; try { text = await fsp.readFile(f.abs, 'utf8'); } catch { continue; }
      for (const t of await tagsOf(f.abs).catch(() => [])) tagCount.set(t, (tagCount.get(t) || 0) + 1);
      const lines = text.split('\n');
      let fence = false;
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (/^\s*(```|~~~)/.test(l)) { fence = !fence; continue; }
        if (fence) continue;
        const tm = /^\s*(?:[-*+]|\d+[.)])\s+\[ \]\s+(.*)$/.exec(l);
        if (tm && tasks.length < 100) tasks.push({ path: f.rel, line: i, text: tm[1].trim(), mtime: f.mtime });
        if (/^ {0,3}<!--/.test(l)) {
          let j = i;
          while (!lines[j].includes('-->') && j + 1 < lines.length) j++;
          if (!/-->\s*$/.test(lines[j])) { i = j; continue; }
          const inner = lines.slice(i, j + 1).join('\n').replace(/^\s*<!--/, '').replace(/-->\s*$/, '').replace(/^[ \t]*\n/, '');
          const hm = commentHead(inner);
          const rest = (hm ? hm.rest : inner).trim();
          comments.push({ path: f.rel, line: i, author: hm ? hm.who.slice(0, 100) : '', date: hm ? hm.date.slice(0, 100) : '', text: rest.slice(0, 300) });
          i = j;
        }
      }
    }
    tasks.sort((a, b) => b.mtime - a.mtime);
    const tags = [...tagCount].map(([tag, n]) => ({ tag, n })).sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag));
    return send(res, 200, { notes: files.length, recent, tasks: tasks.slice(0, 30), taskCount: tasks.length, comments, tags });
  }

  // Aufgabe in einer Notiz abhaken (prüft, dass die Zeile noch passt)
  if (p === '/api/task' && m === 'POST') {
    const body = await readBody(req);
    const abs = safePath(body.path, user);
    if (!/\.md$/i.test(abs) || !Number.isInteger(body.line) || body.line < 0) throw new HttpError(400, tx('Ungültige Aufgabe'));
    await collab.flush(relPath(abs));
    const text = await fsp.readFile(abs, 'utf8');
    const lines = text.split('\n');
    const l = lines[body.line];
    const mm = l !== undefined && /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\]\s+)(.*)$/.exec(l);
    if (!mm || mm[4].trim() !== String(body.text || '').trim()) throw new HttpError(409, tx('Die Aufgabe wurde inzwischen geändert. Bitte neu laden.'));
    lines[body.line] = mm[1] + (body.done === false ? ' ' : 'x') + mm[3] + mm[4];
    await fsp.writeFile(abs, lines.join('\n'), 'utf8');
    touchMeta(relPath(abs), user);
    await collab.fileChanged(relPath(abs));
    return send(res, 200, { ok: true });
  }

  // Git: Status
  if (p === '/api/git' && m === 'GET') {
    return send(res, 200, { enabled: git.enabled, pending: !!git.timer, lastCommit: git.lastCommit, delay: gitCfg.delay });
  }

  // Git: sofort eine Version speichern
  if (p === '/api/git/commit' && m === 'POST') {
    if (!git.enabled) throw new HttpError(400, tx('Git-Versionierung ist nicht aktiv.'));
    const body = await readBody(req);
    const msg = typeof body.message === 'string' && body.message.trim() ? body.message.trim().slice(0, 200) : '';
    const r = await git.commit(msg, user);
    return send(res, 200, { ok: true, committed: !!r, message: r });
  }

  // Git: Versionen einer Datei
  if (p === '/api/history' && m === 'GET') {
    if (!git.enabled) return send(res, 200, { enabled: false, versions: [] });
    const abs = safePath(q.get('path'), user);
    let versions = [];
    try { versions = await git.history(relPath(abs)); } catch {}
    // War die Notiz früher im privaten Bereich eines anderen, gehört dieser Teil des Verlaufs nur ihm
    versions = versions.filter(v => !isPrivRel(v.path) || v.path.startsWith(privRel(user) + '/'));
    return send(res, 200, { enabled: true, pending: !!git.timer, versions });
  }

  // Git: Inhalt einer bestimmten Version
  if (p === '/api/version' && m === 'GET') {
    if (!git.enabled) throw new HttpError(400, tx('Git-Versionierung ist nicht aktiv.'));
    const abs = safePath(q.get('path'), user);
    try {
      const content = await git.show(q.get('rev') || '', relPath(abs));
      return send(res, 200, { content });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(404, tx('Version nicht gefunden'));
    }
  }

  throw new HttpError(404, tx('Unbekannter Endpunkt'));
}

// ---------- Statische Dateien ----------

// Oberfläche: komprimiert (gzip) und mit ETag ausliefern, damit der Browser cachen kann
const zlib = require('zlib');
const staticCache = new Map(); // abs (bei Seiten mit Sprache) -> { key, etag, raw, gz, csp, vary }
// Zweite Schutzschicht der Oberfläche: Der Browser führt nur Skripte dieser App aus. Selbst wenn in einer Notiz einmal
// etwas durch die Bereinigung rutscht, läuft es nicht. Bilder dürfen weiterhin von überall kommen.
const htmlCsp = raw => ["default-src 'self'",
  `script-src 'self' ${[...raw.toString('utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`).join(' ')}`.trim(),
  "style-src 'self' 'unsafe-inline'", 'img-src * data: blob:', 'media-src * data: blob:', "font-src 'self' data:",
  "connect-src 'self' ws: wss:", "worker-src 'self'", "object-src 'none'", "frame-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');
// Die HEIC-Umwandlung braucht „unsafe-eval“ – nur dieses Arbeitsskript darf das, dafür kein Netzwerk und keinen Zugriff auf die Seite
const WORKER_CSP = "default-src 'none'; script-src 'self' 'unsafe-eval'";
// Seiten und Texte gibt es je Sprache einmal: HTML wird übersetzt, für die Markdown-Hilfe gibt es eine eigene Datei
const LANG_VARY = 'Accept-Encoding, Accept-Language, Cookie';
const asset = (raw, abs, key, more = {}) => ({ key, etag: '"' + crypto.createHash('sha1').update(raw).digest('base64url').slice(0, 20) + '"', raw,
  gz: /\.(js|css|html|svg|json|md|txt)$/i.test(abs) && raw.length > 1024 ? zlib.gzipSync(raw, { level: 9 }) : null, vary: 'Accept-Encoding', csp: null, ...more });
const langScript = {};
const serveLang = (req, res) => { const l = i18n.lang(); deliver(req, res, langScript[l] ||= asset(Buffer.from(i18n.script(l)), 'lang.js', '', { vary: LANG_VARY }), '.js'); };
async function serveStatic(req, res, abs) {
  const l = i18n.lang(), help = path.basename(abs) === 'mdhelp.js', page = /\.html$/i.test(abs);
  if (help && l !== 'en') abs = abs.replace(/js$/, l + '.js');
  if (abs !== PUBLIC_DIR && !abs.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, tx('Verboten'));
  let st;
  try { st = await fsp.stat(abs); if (!st.isFile()) throw new Error(); } catch { return send(res, 404, tx('Nicht gefunden')); }
  const key = st.mtimeMs + ':' + st.size;
  const id = page ? `${l}:${abs}` : abs;
  let c = staticCache.get(id);
  if (!c || c.key !== key) {
    let raw = await fsp.readFile(abs);
    if (page) raw = Buffer.from(i18n.html(raw.toString('utf8'), l));
    c = asset(raw, abs, key, { ...(page || help ? { vary: LANG_VARY } : {}), csp: page ? htmlCsp(raw) : path.basename(abs) === 'heic-worker.js' ? WORKER_CSP : null });
    staticCache.set(id, c);
  }
  deliver(req, res, c, path.extname(abs).toLowerCase());
}
function deliver(req, res, c, ext) {
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache', ETag: c.etag, Vary: c.vary, 'X-Content-Type-Options': 'nosniff',
  };
  if (c.csp) headers['Content-Security-Policy'] = c.csp;
  if (req.headers['if-none-match'] === c.etag) { res.writeHead(304, headers); return res.end(); }
  const useGz = c.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  const body = useGz ? c.gz : c.raw;
  if (useGz) headers['Content-Encoding'] = 'gzip';
  headers['Content-Length'] = body.length;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

async function serveFile(res, abs, root) {
  if (abs !== root && !abs.startsWith(root + path.sep)) return send(res, 403, tx('Verboten'));
  try {
    const st = await fsp.stat(abs);
    if (!st.isFile()) throw new Error();
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': root === PUBLIC_DIR ? 'no-cache' : 'no-store',
      'X-Content-Type-Options': 'nosniff',
      // Dateien aus den Notizen dürfen nichts ausführen – auch nicht, wenn man sie direkt im Browser öffnet
      ...(root === NOTES_DIR ? { 'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox; frame-ancestors 'self'" } : {}),
    });
    fs.createReadStream(abs).on('error', () => res.destroy()).pipe(res);
  } catch {
    send(res, 404, tx('Nicht gefunden'));
  }
}

// Alles, was zu einer Anfrage gehört, läuft in der Sprache des Benutzers oder seines Browsers
const server = http.createServer((req, res) => {
  let user = null;
  try { user = auth.getUser(req); } catch {}
  i18n.run(i18n.pick(req, user), () => handle(req, res));
});
async function handle(req, res) {
  // Für alle Antworten: nicht in fremde Seiten einbetten (Clickjacking), keine Adressen an fremde Seiten weitergeben
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    let url;
    try { url = new URL(req.url, 'http://localhost'); decodeURIComponent(url.pathname); } catch { return send(res, 400, tx('Ungültige Adresse')); }
    const isApi = url.pathname.startsWith('/api/');
    if (!isApi && req.method !== 'GET' && !url.pathname.startsWith('/auth/')) return send(res, 405, tx('Nicht erlaubt'));
    // CSRF-Schutz: schreibende Anfragen müssen vom eigenen Frontend kommen
    if (req.method !== 'GET' && req.headers['x-mdn'] !== '1') return send(res, 403, { error: tx('Ungültige Anfrage') });

    // Öffentlich: Login-Seite und Anmelde-Routen
    if (await auth.handlePublic(req, res, url, f => serveStatic(req, res, path.join(PUBLIC_DIR, f)))) return;
    if (url.pathname === '/lang.js') return serveLang(req, res);
    if (['/app.css', '/designs.css', '/login.js', '/totp-ui.js', '/passkey-ui.js', '/vendor/qrcode.js', '/favicon.svg'].includes(url.pathname)) return await serveStatic(req, res, path.join(PUBLIC_DIR, url.pathname));

    const user = auth.getUser(req);
    if (!user) {
      if (isApi || url.pathname.startsWith('/files/')) return send(res, 401, { error: tx('Bitte anmelden'), login: true });
      res.writeHead(302, { Location: '/login' + (url.pathname !== '/' ? '?next=' + encodeURIComponent(url.pathname) : '') });
      return res.end();
    }

    if (isApi) {
      if (emptyAtStart) { await (welcomeNote ||= createWelcome()); emptyAtStart = false; }
      if (await auth.handleApi(req, res, url, user)) return;
      if (url.pathname.startsWith('/api/settings/git')) return await gitSettings(req, res, url, user);
      if (req.method !== 'GET') {
        if (!auth.canWrite(user)) return send(res, 403, { error: tx('Du hast nur Leserechte.') });
        if (!url.pathname.startsWith('/api/git')) {
          await git.beforeWrite(user);
          res.on('finish', () => { if (res.statusCode < 400) git.schedule(undefined, user); });
        }
      }
      return await api(req, res, url, user);
    }
    if (url.pathname.startsWith('/files/')) {
      const rel = decodeURIComponent(url.pathname.slice('/files/'.length));
      return await serveFile(res, safePath(rel, user), NOTES_DIR);
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || !path.extname(rel)) rel = '/index.html'; // SPA-Routing
    return await serveStatic(req, res, path.join(PUBLIC_DIR, path.normalize(rel)));
  } catch (err) {
    // Erwartbare Fehler des Dateisystems verständlich melden, statt sie als internen Fehler zu behandeln
    const known = !err.status && { ENOENT: [404, tx('Nicht gefunden')], ENAMETOOLONG: [400, tx('Der Name oder Pfad ist zu lang.')], ENOTDIR: [400, tx('Ungültiger Pfad')],
      EISDIR: [400, tx('Ungültiger Pfad')], ENOSPC: [507, tx('Auf dem Server ist kein Speicherplatz mehr frei.')] }[err.code];
    if (known) { if (err.code === 'ENOSPC') console.error(err.message); err = new HttpError(...known); }
    const status = err.status || 500;
    if (status === 500) console.error(err);
    if (res.headersSent) { res.destroy(); return; }
    // interne Fehler ohne Details (z. B. Serverpfade) an den Browser
    send(res, status, { error: status === 500 ? tx('Interner Fehler – Details stehen im Server-Log.') : (err.message || tx('Fehler')), ...(err.confirm ? { confirm: true } : {}) });
  }
}

// Start-Notiz: entsteht erst, wenn jemand die App öffnet, dann steht sie in dessen Sprache da
let emptyAtStart = false, welcomeNote = null;
async function createWelcome() {
  const [from, to] = i18n.lang() === 'de' ? ['welcome.de.md', 'Willkommen.md'] : ['welcome.md', 'Welcome.md'];
  try {
    if ((await walkMd(NOTES_DIR)).length) return;
    await fsp.writeFile(path.join(NOTES_DIR, to), await fsp.readFile(path.join(__dirname, from)), { flag: 'wx' });
    git.schedule(1000);
  } catch (e) { console.error(`${to}:`, e.message); }
}

async function checkWritable(dir, label) {
  try {
    await fsp.mkdir(dir, { recursive: true });
    await fsp.access(dir, fs.constants.W_OK);
    const probe = path.join(dir, '.mdnotes-write-test');
    await fsp.writeFile(probe, ''); await fsp.unlink(probe);
  } catch (e) {
    const uid = process.getuid ? process.getuid() : '?', gid = process.getgid ? process.getgid() : '?';
    console.error(`\n${txLog`FEHLER: Der ${label} „${dir}“ ist nicht beschreibbar (${e.code}).`}`);
    console.error(txLog`MD Notes läuft als UID ${uid}, GID ${gid}. Lösung auf dem Server, z. B.:`);
    console.error(`  sudo chown -R ${uid}:${gid} <${txLog('Ordner auf dem Host')}>\n`);
    process.exit(1);
  }
}

(async () => {
  await checkWritable(NOTES_DIR, tx('Notizen-Ordner'));
  await checkWritable(settings.DATA_DIR, tx('Daten-Ordner'));
  emptyAtStart = !(await walkMd(NOTES_DIR)).length;
  await auth.init();
  await git.init();
  server.on('upgrade', (req, socket, head) => {
    // Fehler hier dürfen nie den ganzen Server beenden (kaputte Adresse, abgebrochene Verbindung)
    socket.on('error', () => socket.destroy());
    try { if (!i18n.run(i18n.pick(req, auth.getUser(req)), () => collab.handleUpgrade(req, socket, head))) socket.destroy(); }
    catch (e) { console.error(txLog('Live-Verbindung abgelehnt:'), e.message); socket.destroy(); }
  });
  server.listen(PORT, HOST, () => {
    console.log(txLog`MD Notes läuft auf http://${HOST}:${PORT}`);
    console.log(txLog`Notizen-Ordner: ${NOTES_DIR}`);
  });
})();
