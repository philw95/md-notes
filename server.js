// MD Notes – a lean, self-hosted Markdown editor.
// All notes are stored as normal .md files in NOTES_DIR.
// No runtime dependencies: just Node.js >= 18.

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const settings = require('./settings');
const { platformOf } = require('./public/video');
const i18n = require('./i18n');
const { tx, txLog, txKey } = i18n;
const PORT = settings.server.port.value, HOST = settings.server.host.value, NOTES_DIR = settings.server.notesDir.value;
const auth = require('./auth');
const notefile = require('./notefile');
const links = require('./links');
const dates = require('./public/tasks');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 25 * 1024 * 1024; // 25 MB (for image uploads)

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.pdf': 'application/pdf',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
};

// Needed to install MD Notes as an app – phones and computers fetch them without being signed in
const APP_ICONS = ['icon-192', 'icon-512', 'icon-maskable-512', 'apple-touch-icon'].map(n => `/icons/${n}.png`);

const IGNORED = new Set(['.git', 'node_modules', '.trash', '.DS_Store']);

// ---------- Helpers ----------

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

// Safely turns a relative path from the client into an absolute path inside NOTES_DIR.
// Private notes: NOTES_DIR/.private/<user ID>/… – only visible to their owner.
const PRIVATE = '.private';
const privRel = user => `${PRIVATE}/${user.id}`;
const privAbs = user => path.join(NOTES_DIR, PRIVATE, user.id);
const isPrivRel = rel => rel === PRIVATE || rel.startsWith(PRIVATE + '/');
const SYSTEM = Symbol('system'); // only for internal calls (live editing), never for requests

// Checks a path from a request. Without a user there is no access to private areas.
function safePath(rel, user) {
  if (typeof rel !== 'string') throw new HttpError(400, tx('Path is missing'));
  rel = rel.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
  const parts = rel ? rel.split('/') : [];
  if (/[\x00-\x1f\x7f]/.test(rel)) throw new HttpError(400, tx('Invalid path'));
  if (parts.some(p => p === '..' || p === '')) throw new HttpError(400, tx('Invalid path'));
  let rest = parts;
  if (parts[0] === PRIVATE) {
    const own = user === SYSTEM ? parts.length >= 2 : !!(user && user.id && parts[1] === user.id);
    if (!own) throw new HttpError(404, tx('Not found'));   // other people's private notes “don't exist”
    rest = parts.slice(2);
  }
  // .git, .trash, .gitignore etc. can never be reached directly
  if (rest.some(p => p.startsWith('.'))) throw new HttpError(400, tx('Invalid path'));
  const abs = path.resolve(NOTES_DIR, rel);
  if (abs !== NOTES_DIR && !abs.startsWith(NOTES_DIR + path.sep)) throw new HttpError(400, tx('Invalid path'));
  return abs;
}
const sysPath = rel => safePath(rel, SYSTEM);

function relPath(abs) {
  return path.relative(NOTES_DIR, abs).split(path.sep).join('/');
}

function ensureMd(rel) {
  if (typeof rel !== 'string') throw new HttpError(400, tx('Name is missing'));
  rel = rel.trim();
  if (!rel) throw new HttpError(400, tx('Name is missing'));
  return /\.md$/i.test(rel) ? rel : rel + '.md';
}

async function readBody(req, asBuffer = false) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, tx('Too large'));
    chunks.push(chunk);
  }
  const buf = Buffer.concat(chunks);
  if (asBuffer) return buf;
  if (!buf.length) return {};
  let body;
  try { body = JSON.parse(buf.toString('utf8')); } catch { throw new HttpError(400, tx('Invalid JSON')); }
  if (!body || typeof body !== 'object') throw new HttpError(400, tx('Invalid JSON'));
  return body;
}

async function exists(p) {
  try { await fsp.access(p); return true; } catch { return false; }
}

// Files and folders may disappear while they are being listed (someone saves, renames, deletes), and single folders may be
// unreadable. Neither may break the whole list.
const readFolder = dir => fsp.readdir(dir, { withFileTypes: true }).catch(e => {
  if (dir !== NOTES_DIR && ['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(e.code)) return [];
  throw e;
});
const hidden = name => IGNORED.has(name) || name.startsWith('.') || notefile.TMP_RE.test(name);

async function buildTree(dir) {
  const entries = await readFolder(dir);
  const out = [];
  for (const e of entries) {
    if (hidden(e.name)) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) {
      out.push({ type: 'dir', name: e.name, path: relPath(abs), children: await buildTree(abs) });
    } else if (e.isFile()) {
      const st = await fsp.stat(abs).catch(() => null);
      if (!st) continue;
      out.push({
        type: 'file', name: e.name, path: relPath(abs), mtime: st.mtimeMs, size: st.size,
        md: /\.md$/i.test(e.name),
      });
    }
  }
  out.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, 'de', { numeric: true }) : a.type === 'dir' ? -1 : 1));
  return out;
}

// All files of a tree in its order
const flat = nodes => nodes.flatMap(n => (n.type === 'dir' ? flat(n.children) : [n.path]));

async function walkMd(dir, list = []) {
  for (const e of await readFolder(dir)) {
    if (hidden(e.name)) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) await walkMd(abs, list);
    else if (e.isFile() && /\.md$/i.test(e.name)) list.push(abs);
  }
  return list;
}

// All notes a user may see: shared ones + their own private ones
async function userMdFiles(user) {
  const list = await walkMd(NOTES_DIR);
  if (user && user.id) { try { await walkMd(privAbs(user), list); } catch {} }
  return list;
}

// ---------- Full-text search ----------

// Words of a search, all of them have to be in the note. Words in quotes belong together. The same as in app.js
const searchWords = q => [...new Set([...q.toLowerCase().matchAll(/["\u201c-\u201e]([^"\u201c-\u201e]+)["\u201c-\u201e]|\S+/g)].map(m => (m[1] || m[0]).trim()).filter(Boolean))].slice(0, 20);
// Which lines of a hit are shown (3 at most)? Those with the whole search text, then those with all words. If there are none:
// as few lines as possible that show as many of the words as possible
function searchLines(text, whole, words) {
  const exact = [], all = [], some = [], lines = text.split('\n');
  for (let i = 0; i < lines.length && exact.length < 3; i++) {
    const l = lines[i].toLowerCase();
    if (l.includes(whole)) { exact.push(i); continue; }
    const has = words.filter(w => l.includes(w));
    if (has.length === words.length) all.push(i); else if (has.length) some.push({ i, has });
  }
  const show = [...exact, ...all].slice(0, 3);
  for (const missing = new Set(words); !exact.length && !all.length && show.length < 3;) {
    let best = null, most = 0;
    for (const s of some) { const n = s.has.filter(w => missing.has(w)).length; if (n > most) { most = n; best = s; } }
    if (!best) break;
    show.push(best.i);
    best.has.forEach(w => missing.delete(w));
  }
  return show.sort((a, b) => a - b).map(i => ({ line: i + 1, text: lines[i].trim().slice(0, 200) }));
}

// ---------- Last edited (who + when) ----------

const META_FILE = path.join(auth.DATA_DIR, 'meta.json');
let meta = {};
try { meta = JSON.parse(fs.readFileSync(META_FILE, 'utf8')); } catch {}
let metaTimer = null;
function saveMeta() {
  clearTimeout(metaTimer);
  metaTimer = setTimeout(flushMeta, 500);
}
async function flushMeta() {
  if (!metaTimer) return;
  clearTimeout(metaTimer); metaTimer = null;
  await notefile.replace(META_FILE, JSON.stringify(meta)).catch(e => console.error('meta.json:', e.message));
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
  // Fallback: last Git commit if it matches the modification time
  if (git.enabled) {
    try {
      const out = (await git.run(['log', '-1', '--format=%an%x1f%at', '--', rel])).trim();
      if (out) {
        const [name, at] = out.split('\x1f');
        if (+at * 1000 >= mtime - 3000) return { name, time: +at * 1000 };
      }
    } catch {}
  }
  return { name: null, time: mtime }; // changed outside MD Notes
}

// Templates are notes in the folder “Templates” or “Vorlagen” (see app.js). What is in them is not meant for anyone yet
const isTemplate = rel => /^(?:\.private\/[^/]+\/)?(?:templates|vorlagen)\//i.test(rel);

// ---------- Links when renaming and moving ----------

const areaOf = rel => (isPrivRel(rel) ? rel.split('/').slice(0, 2).join('/') : '');   // '' = shared
// All files of every area, in the order of the file tree
async function filesByArea() {
  const areas = new Map([['', flat(await buildTree(NOTES_DIR))]]), priv = path.join(NOTES_DIR, PRIVATE);
  for (const e of await readFolder(priv)) if (e.isDirectory() && !hidden(e.name)) areas.set(`${PRIVATE}/${e.name}`, flat(await buildTree(path.join(priv, e.name))));
  return areas;
}
// from was renamed to to: links in all notes lead to the same files as before. Shared notes only know shared files, private ones
// also those of the same person – this way, no shared note ever says where something private is. Private notes of others are
// adapted too, but the user doesn't learn about it. areas: files before renaming. Returns { notes, links, failed }
async function keepLinks(from, to, areas, user) {
  const moved = p => (p === from ? to : p.startsWith(from + '/') ? to + p.slice(from.length) : p);
  const now = await filesByArea(), cache = new Map(), result = { notes: 0, links: 0, failed: 0 };
  const index = (when, all, area) => {
    const key = when + area;
    if (!cache.has(key)) cache.set(key, links.index([...(area ? all.get(area) || [] : []), ...all.get('')]));
    return cache.get(key);
  };
  const [a, b] = [areaOf(from), areaOf(to)];
  for (const [oldArea, files] of areas) {
    if (a && a === b && oldArea !== a) continue;   // renamed within a private area: nobody else can link to it
    for (const old of files) {
      if (!/\.md$/i.test(old)) continue;
      const rel = moved(old), area = areaOf(rel);
      const edits = text => (text.includes('[') ? links.changes(text, { from: old, to: rel, before: index('before', areas, oldArea), after: index('after', now, area), moved, allowed: p => !areaOf(p) || areaOf(p) === area }) : []);
      const mine = !area || area === privRel(user);
      try {
        let n = await collab.edit(rel, edits);
        if (n === null) {
          const abs = sysPath(rel), { text, eol } = await notefile.read(abs), list = edits(text);
          n = list.length;
          if (n) { await notefile.write(abs, links.apply(text, list), eol); await collab.fileChanged(rel); }
        }
        if (n && mine) { touchMeta(rel, user); result.notes++; result.links += n; }
      } catch (e) {
        if (e.code === 'ENOENT') continue;   // deleted in the meantime
        console.error(txLog('Links could not be adapted:'), e.message);
        if (mine) result.failed++;
      }
    }
  }
  return result;
}

// ---------- Favourites ----------
// Per user and in a file of their own: the names of private notes don't belong in the account data, which administrators can see

const FAV_FILE = path.join(auth.DATA_DIR, 'favorites.json'), MAX_FAVORITES = 200;
const favorites = new Map();   // user ID → paths
try { for (const [id, list] of Object.entries(JSON.parse(fs.readFileSync(FAV_FILE, 'utf8')))) if (Array.isArray(list)) favorites.set(id, list.filter(p => typeof p === 'string')); } catch {}
const saveFavorites = () => notefile.replace(FAV_FILE, JSON.stringify(Object.fromEntries(favorites)), { mode: 0o600 });
// Deleted notes stay in the list (they may be restored), but are not shown. files: what the user can see
const favoritesOf = (user, files) => { const all = new Set(files); return (favorites.get(user.id) || []).filter(p => all.has(p)); };
// Renamed or moved: the favourites of everyone follow, except into someone else's private area
async function moveFavorites(from, to) {
  let changed = false;
  for (const [id, list] of favorites) {
    const next = list.map(p => (p === from ? to : p.startsWith(from + '/') ? to + p.slice(from.length) : p)).filter(p => !isPrivRel(p) || p.startsWith(`${PRIVATE}/${id}/`));
    if (next.length !== list.length || next.some((p, i) => p !== list[i])) { favorites.set(id, next); changed = true; }
  }
  if (changed) await saveFavorites();
}
// Viewers have favourites too, that's why this is not part of the notes API
async function setFavorite(req, res, user) {
  if (req.method !== 'POST') throw new HttpError(404, tx('Unknown endpoint'));
  const body = await readBody(req), abs = safePath(body.path, user), rel = relPath(abs);
  const list = await inOrder(async () => {
    const next = (favorites.get(user.id) || []).filter(p => p !== rel);
    if (body.on === true) {
      if (!/\.md$/i.test(rel) || !(await fsp.stat(abs).catch(() => null))?.isFile()) throw new HttpError(404, tx('Not found'));
      if (next.length >= MAX_FAVORITES) throw new HttpError(400, tx`You can have at most ${MAX_FAVORITES} favourites.`);
      next.push(rel);
    }
    favorites.set(user.id, next);
    await saveFavorites();
    return favoritesOf(user, (await userMdFiles(user)).map(relPath));
  });
  send(res, 200, { ok: true, favorites: list });
}

// ---------- Trash (.trash in the notes folder) ----------

const TRASH_DIR = path.join(NOTES_DIR, '.trash');
const TRASH_INDEX = path.join(TRASH_DIR, '.index.json');
async function trashIndex() { try { return JSON.parse(await fsp.readFile(TRASH_INDEX, 'utf8')); } catch { return {}; } }
// Not being able to write it (disk full) must not prevent deleting: the path can also be read from the name in the trash
async function saveTrashIndex(idx) {
  await fsp.mkdir(TRASH_DIR, { recursive: true });
  await notefile.replace(TRASH_INDEX, JSON.stringify(idx, null, 1)).catch(e => console.error('.trash/.index.json:', e.message));
}
// Everything that first looks and then changes something (free name? still the same content?) runs one after the other.
// Otherwise two simultaneous requests would overwrite each other's result.
let fileQueue = Promise.resolve();
const inOrder = fn => { const p = fileQueue.then(fn); fileQueue = p.catch(() => {}); return p; };
async function trashList(user) {
  const all = await trashListAll();
  // only the owner sees private entries
  return all.filter(i => !(i.owner || isPrivRel(i.path)) || !!(user && (i.owner === user.id || (!i.owner && i.path.startsWith(privRel(user) + '/')))));
}
async function purgeTrash(items) {
  const idx = await trashIndex();
  for (const i of items) { await fsp.rm(path.join(TRASH_DIR, i.id), { recursive: true, force: true }); delete idx[i.id]; }
  await saveTrashIndex(idx);
}
async function trashListAll() {
  let names;
  try { names = await fsp.readdir(TRASH_DIR, { withFileTypes: true }); } catch { return []; }
  const idx = await trashIndex();
  const out = [];
  for (const e of names) {
    if (e.name.startsWith('.index.json')) continue;
    const meta = idx[e.name];
    let orig = meta ? meta.path : null, time = meta ? meta.time : null;
    if (!orig) { // older entries without an index: read the path from the name
      const m = /^(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)__(.+)$/.exec(e.name);
      orig = m ? m[2].replace(/__/g, '/') : e.name;
      if (m) { const [d, t] = m[1].split('T'); time = Date.parse(`${d}T${t.slice(0, 8).replace(/-/g, ':')}.${t.slice(9, 12)}Z`); }
    }
    out.push({ id: e.name, path: orig, dir: e.isDirectory(), time: time || 0, by: meta ? meta.by : '', owner: meta && meta.owner || null });
  }
  return out.sort((a, b) => b.time - a.time);
}

// Deletes forever what has been in the trash for longer than set (“Server” or TRASH_DAYS). An entry without a known time stays
async function expireTrash() {
  const days = settings.general.trashDays, limit = Date.now() - days * 864e5;
  if (!days) return;
  await inOrder(async () => {
    const old = (await trashListAll()).filter(i => i.time && i.time < limit);
    if (!old.length) return;
    await purgeTrash(old);
    console.log(txLog`Trash: deleted ${old.length} items forever that were older than ${days} days.`);
  }).catch(e => console.error(txLog('The trash could not be cleaned up:'), e.message));
}

// ---------- Tags ----------
// Finds tags in the front matter (tags: [a, b] / tags: a, b / list) and in the text (#tag).

// Everything here passes through each line exactly once: regular expressions that search to the end of the line from many
// places would block the whole server for minutes with crafted (or badly imported) notes.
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

// “[text](target)” → “[text]”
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
// Header line of a comment box: “@Name · Date”
function commentHead(inner) {
  const nl = inner.indexOf('\n'), line = (nl < 0 ? inner : inner.slice(0, nl)).trimStart();
  const i = line.indexOf('·'), who = line.slice(1, i < 0 ? undefined : i);
  if (line[0] !== '@' || !who) return null;
  return { who: who.trim(), date: i < 0 ? '' : line.slice(i + 1).trim(), rest: nl < 0 ? '' : inner.slice(nl + 1) };
}

// Tags in the front matter
function tagsInFrontmatter(fm) {
  let t = fm.data.tags ?? fm.data.tag;
  if (typeof t === 'string') t = t.split(/[,\s]+/);
  return Array.isArray(t) ? t.map(x => String(x).replace(/^#/, '').replace(/^["']|["']$/g, '').trim().toLowerCase()).filter(Boolean) : [];
}
// #tags in a line of text
function tagsInLine(line) {
  if (!line.includes('#')) return [];
  const clean = dropLinkTargets(line.replace(/`[^`]*`/g, ''));
  return [...clean.matchAll(TAG_RE)].filter(m => m[2].length <= 200 && !/^\d+$/.test(m[2])).map(m => trimTag(m[2]));
}
function extractTags(text) {
  const fm = parseFrontmatter(text), tags = new Set(tagsInFrontmatter(fm));
  let fence = false;
  for (const line of fm.body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
    if (!fence) for (const t of tagsInLine(line)) tags.add(t);
  }
  return [...tags];
}

// Tasks (“- [ ] text”) and comment boxes of a note, with the line they are in (from 0). Not those in code blocks
function tasksAndComments(text) {
  const tasks = [], comments = [], lines = text.split('\n');
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; continue; }
    if (fence) continue;
    const tm = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.*)$/.exec(l);
    if (tm) tasks.push({ line: i, done: tm[1] !== ' ', text: tm[2].trim() });
    if (/^ {0,3}<!--/.test(l)) {
      let j = i;
      while (!lines[j].includes('-->') && j + 1 < lines.length) j++;
      if (!/-->\s*$/.test(lines[j])) { i = j; continue; }
      const inner = lines.slice(i, j + 1).join('\n').replace(/^\s*<!--/, '').replace(/-->\s*$/, '').replace(/^[ \t]*\n/, '');
      const hm = commentHead(inner);
      comments.push({ line: i, author: hm ? hm.who.slice(0, 100) : '', date: hm ? hm.date.slice(0, 100) : '', text: (hm ? hm.rest : inner).trim().slice(0, 300) });
      i = j;
    }
  }
  return { tasks, comments };
}

async function tagsOf(abs) {
  const st = await fsp.stat(abs);
  const c = tagCache.get(abs);
  if (c && c.mtime === st.mtimeMs) return c.tags;
  const tags = extractTags(await notefile.readText(abs));
  tagCache.set(abs, { mtime: st.mtimeMs, tags });
  return tags;
}

// ---------- Git versioning ----------

const { execFile } = require('child_process');
const GIT_MAX_WAIT = 5 * 60 * 1000;                                   // commit after 5 minutes at the latest
const GIT_RETRY = 60 * 1000;                                          // next attempt after a failed commit
const GIT_LOCK_AGE = 10 * 60 * 1000;                                  // Git holds its lock for seconds at most – after this long it is a leftover
// Every value comes from the environment or, if the variable is not set, from the app (settings.json), otherwise the default applies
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
    delay: Number.isFinite(delay) && delay >= 0 ? delay : 60,                // seconds of quiet before the commit
    push: from('push', isOn, false) === true,
    private: from('private', v => !isOff(v), true) !== false,                // version private notes
    name: gitText(from('name', v => v, '')) || GIT_DEFAULTS.name,
    email: gitText(from('email', v => v, '')).replace(/ /g, '') || GIT_DEFAULTS.email,
  };
}
let gitCfg = { mode: 'off', delay: 60, push: false, private: true, ...GIT_DEFAULTS };   // until git.init()

// Author of a commit. A name that Git rejects would prevent versioning – and the changes would later end up
// under the name of the next person. So always return something valid here.
const gitText = s => { s = String(s || '').replace(/[\x00-\x1f\x7f-\x9f<>]/g, ' ').replace(/\s+/g, ' ').trim(); return /[\p{L}\p{N}]/u.test(s) ? s : ''; };
const gitIdent = u => ({ name: gitText(u.name) || gitText(u.username) || txLog('User'), email: gitText(u.email).replace(/ /g, '') || `${gitText(u.username) || 'user'}@mdnotes.local` });
// Git doesn't need the app's credentials. It can't ask for a password here either – better fail right away than hang
const GIT_ENV = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(SECRET_KEY|OIDC_|ADMIN_|AUTH_)/.test(k))), GIT_TERMINAL_PROMPT: '0' };
// Git's error message for the log and the interface: without credentials that may be part of the repository address
const gitError = e => String(e.stderr || e.message).replace(/\/\/[^/\s]*@/g, '//***@').trim();
const PRIVATE_MARK = '# added by MD Notes: do not version private notes';
const PRIVATE_MARKS = [PRIVATE_MARK, '# von MD Notes: private Notizen nicht versionieren'];   // what the line was called earlier

const git = {
  enabled: false, error: '', commitError: '', pushError: '', privateVersioned: true, prefix: '', queue: Promise.resolve(), timer: null, firstChange: 0, lastCommit: null, author: null, coauthors: new Map(),
  addCoauthor(u) { if (u) this.coauthors.set(u.id, gitIdent(u)); },
  run(args, opts = {}) {
    return new Promise((resolve, reject) => {
      // --literal-pathspecs: take paths literally. Otherwise “*” or “:/” would be patterns and would also match other people's private notes
      execFile('git', [...(opts.patterns ? [] : ['--literal-pathspecs']), '-c', 'safe.directory=*', '-c', 'core.quotepath=off', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args],
        { cwd: NOTES_DIR, env: GIT_ENV, timeout: opts.timeout || 0, maxBuffer: 50 * 1024 * 1024, encoding: opts.buffer ? 'buffer' : 'utf8' },
        (err, stdout, stderr) => err ? reject(Object.assign(err, { stderr: String(stderr) })) : resolve(stdout));
    });
  },
  // Run Git calls one after the other so that nothing overlaps
  serial(fn) { const p = this.queue.then(fn, fn); this.queue = p.catch(() => {}); return p; },

  init() { return this.configure(true); },

  // Apply the settings: at startup and after every change in the app
  async configure(start = false) {
    const hadPush = gitCfg.push;
    await this.serial(async () => {   // running commits still belong to the previous settings
      gitCfg = readGitConfig();
      if (gitCfg.mode !== 'off' && !this.enabled) await this.setup();
      else if (this.enabled) await this.applyPrivate().catch(e => console.error(txLog('.gitignore could not be updated:'), gitError(e)));
    });
    if (gitCfg.mode === 'off') {
      if (this.enabled) await this.commit().catch(() => {});   // still save open changes
      this.enabled = false; this.error = this.commitError = ''; clearTimeout(this.timer); this.timer = null; this.firstChange = 0;
      return;
    }
    if (!this.enabled) return;
    if (!gitCfg.push) this.pushError = '';
    this.schedule(1000);   // save open changes
    this.author = null;
    if (gitCfg.push && !hadPush && !start) this.push();   // just turned on: push what is already there right away
  },

  async setup() {
    this.error = '';
    try { await this.run(['--version']); } catch {
      this.error = txKey('Git is not installed on the server.');
      if (gitCfg.mode === 'on') console.error(txLog('GIT=on, but git is not installed.'));
      return;
    }
    try {
      const inside = (await this.run(['rev-parse', '--is-inside-work-tree']).catch(() => '')).trim() === 'true';
      if (!inside) {
        await this.run(['init', '-q']);
        console.log(txLog('Created a Git repository in the notes folder.'));
      }
      this.prefix = (await this.run(['rev-parse', '--show-prefix'])).trim();
      const gi = path.join(NOTES_DIR, '.gitignore');
      if (!(await exists(gi))) await fsp.writeFile(gi, '.trash/\n*.tmp\n.DS_Store\n');
      await this.applyPrivate();
      this.enabled = true;
      console.log(txLog`Git versioning active (commit ${gitCfg.delay}s after the last change${gitCfg.push ? txLog(', with push') : ''}${gitCfg.private ? '' : txLog(', without private notes')}).`);
    } catch (e) {
      this.error = gitError(e).slice(0, 300);
      console.error(txLog('Git could not be set up:'), gitError(e));
    }
  },

  // Version private notes or not (e.g. when pushing to someone else's server). This is controlled via .gitignore.
  // Later, only our own, marked line is removed – whoever added .private/ themselves keeps the exclusion.
  async applyPrivate() {
    const gi = path.join(NOTES_DIR, '.gitignore'), cur = await fsp.readFile(gi, 'utf8').catch(() => '');
    if (!gitCfg.private) {
      if (!/^\.private\/?\s*$/m.test(cur)) await fsp.writeFile(gi, cur.replace(/\n?$/, '\n') + `${PRIVATE_MARK}\n.private/\n`);
      await this.run(['rm', '-r', '-q', '--cached', '--ignore-unmatch', '.private']);
    } else if (PRIVATE_MARKS.some(m => cur.includes(m))) {
      await fsp.writeFile(gi, PRIVATE_MARKS.reduce((text, m) => text.replace(m + '\n.private/\n', ''), cur));
    }
    // Git decides what really applies (exit code 1 = not excluded)
    const ignored = await this.run(['check-ignore', '-q', '--no-index', '.private/x'], { patterns: true }).then(() => true, e => (e.code === 1 ? false : !gitCfg.private));
    this.privateVersioned = !ignored || !!(await this.run(['ls-files', '--', '.private'])).trim();
  },

  push() {
    return this.run(['push', '-q']).then(() => { this.pushError = ''; }, e => {
      this.pushError = gitError(e).slice(0, 500);
      console.error(txLog('Git push failed:'), gitError(e));
    });
  },

  // If another user still has open changes, they are saved under that user's name first
  async beforeWrite(user) {
    if (this.enabled && this.timer && this.author && user && this.author.id !== user.id) {
      await this.commit().catch(() => {});
    }
  },

  schedule(delay = gitCfg.delay * 1000, user) {
    if (!this.enabled) return;
    if (user) this.author = { id: user.id, ...gitIdent(user) };
    const now = Date.now();
    if (!this.firstChange) this.firstChange = now;
    clearTimeout(this.timer);
    const wait = Math.max(0, Math.min(delay, this.firstChange + GIT_MAX_WAIT - now));
    this.timer = setTimeout(() => this.commit().catch(() => {}), wait);
  },

  // If Git or the server was killed in the middle of something, Git's lock file stays and blocks every further version
  async clearOldLock() {
    const lock = path.resolve(NOTES_DIR, (await this.run(['rev-parse', '--git-path', 'index.lock'])).trim());
    const st = await fsp.stat(lock).catch(() => null);
    if (!st || Date.now() - st.mtimeMs < GIT_LOCK_AGE) return;
    await fsp.unlink(lock);
    console.log(txLog('Removed an old Git lock file (index.lock) left over from an interrupted process.'));
  },

  // Failures are logged once, shown in the settings, and the commit is tried again later
  commit(message, by) {
    if (!this.enabled) return Promise.resolve(null);
    clearTimeout(this.timer); this.timer = null; this.firstChange = 0;
    const before = this.author, helpers = [...this.coauthors];
    const author = by ? gitIdent(by) : (before || { name: gitCfg.name, email: gitCfg.email });
    this.author = null;
    const co = helpers.map(([, c]) => c).filter(c => c.email !== author.email);
    this.coauthors.clear();
    return this.serial(async () => {
      await this.clearOldLock();
      await this.run(['add', '-A', '.']);
      const status = (await this.run(['status', '--porcelain', '-z', '--', '.']));
      const entries = status.split('\0').filter(Boolean).filter(s => /^[ MADRCU?]{2} /.test(s));
      if (!entries.length) return null;
      const all = entries.map(s => s.slice(3));
      const names = all.filter(n => !n.split('/').includes(PRIVATE)).map(n => n.replace(/\.md$/, ''));
      const priv = all.length - names.length;
      if (priv) names.push(priv === 1 ? txLog('a private note') : txLog`${priv} private files`);
      const summary = names.length <= 3 ? names.join(', ') : txLog`${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;
      let msg = message ? message : txLog`Automatic: ${summary}`;
      if (co.length) msg += '\n\n' + co.map(c => `Co-authored-by: ${c.name} <${c.email}>`).join('\n');
      await this.run(['-c', `user.name=${gitCfg.name}`, '-c', `user.email=${gitCfg.email}`, 'commit', '-q',
        `--author=${author.name} <${author.email}>`, '-m', msg.replace(/\0/g, '')]);
      this.lastCommit = Date.now();
      if (gitCfg.push) this.push();
      return msg;
    }).then(r => { this.commitError = ''; return r; }, e => {
      const text = gitError(e).slice(0, 500);
      if (text !== this.commitError) console.error(txLog('Git commit failed:'), gitError(e));
      this.commitError = text;
      // Who wrote it is still needed for the next attempt
      this.author ||= before;
      for (const [id, c] of helpers) if (!this.coauthors.has(id)) this.coauthors.set(id, c);
      if (!this.timer) this.schedule(GIT_RETRY);
      throw e;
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

  // Only complete hashes of commits. Git would also take the (shortened, so guessable) hash of a folder – and with the one of
  // someone else's private folder, a harmless path would lead to their notes.
  async show(hash, rel) {
    if (!/^[0-9a-f]{40}$/i.test(hash)) throw new HttpError(400, tx('Invalid version'));
    const commit = (await this.run(['rev-parse', '--verify', '-q', `${hash}^{commit}`])).trim();
    return this.run(['show', `${commit}:./${rel}`]);
  },
};

// ---------- Allowed uploads: Markdown, text, images ----------
// Both the extension AND the content (file signature) are checked, so that e.g. a renamed .exe doesn't pass as “image.png”.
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
const uploadHint = () => tx('Allowed are .md, .txt and images (PNG, JPG, GIF, WebP, SVG, AVIF, BMP). The app converts HTML, ZIP and HEIC automatically when uploading.');
// Read text safely as UTF-8: invalid UTF-8 (e.g. old Windows files) is converted from Windows-1252
function decodeText(buf) {
  if (buf.includes(0)) throw new HttpError(415, `${tx('The file is not a text file.')} ` + uploadHint());
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { text = new TextDecoder('windows-1252').decode(buf); }
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  return text.replace(/\r\n?/g, '\n');
}

// ---------- Editing together live ----------
const { streamZip } = require('./zip');
const collab = require('./collab')({
  notesDir: NOTES_DIR, safePath: (rel, user) => user ? safePath(rel, user) : sysPath(rel), relPath: abs => relPath(abs), auth, canWrite: auth.canWrite,
  onSaved(rel, user, editors) {
    touchMeta(rel, user);
    editors.forEach(e => git.addCoauthor(e));
    git.schedule(undefined, user);
  },
});

// User deleted → remove their private notes for good (including trash entries and edit information)
auth.setHooks({
  settingsChanged: () => { expireTrash(); },
  async userDeleted(u) {
    if (!u || !u.id) return { files: 0 };
    const rel = privRel(u), abs = privAbs(u);
    await collab.flushAll().catch(() => {});
    let files = 0;
    try { files = (await streamCount(abs)); } catch {}
    await collab.exclusive(rel, async () => {
      collab.deleted(rel);                           // close open live connections
      await fsp.rm(abs, { recursive: true, force: true });
    });
    // Trash: private entries of this user
    await inOrder(async () => {
      const gone = (await trashListAll()).filter(it => it.owner === u.id || it.path === rel || it.path.startsWith(rel + '/'));
      if (gone.length) await purgeTrash(gone);
    });
    for (const k of Object.keys(meta)) if (k === rel || k.startsWith(rel + '/')) delete meta[k];
    saveMeta();
    if (favorites.delete(u.id)) await saveFavorites().catch(e => console.error('favorites.json:', e.message));
    for (const k of tagCache.keys()) if (k === abs || k.startsWith(abs + path.sep)) tagCache.delete(k);
    git.schedule(1000);                              // version the deletion soon
    console.log(txLog`User ${u.username} deleted – private files removed (${files}).`);
    return { files };
  },
});
async function streamCount(dir) {
  let n = 0;
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) n += e.isDirectory() ? await streamCount(path.join(dir, e.name)) : 1;
  return n;
}

async function shutdown() {
  try { await collab.flushAll(); await collab.close(); } catch {}
  await flushMeta();
  try { await auth.flush(); } catch {}
  try { await git.commit(); } catch {}
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// ---------- Git settings (administrators only) ----------

async function gitView() {
  let remote = '', privateHistory = false;
  if (git.enabled) {
    // Does the history contain versions (old ones too) of private notes? A push always transfers the whole history.
    privateHistory = !!(await git.run(['log', '-1', '--format=%H', '--', '.private']).catch(() => '')).trim();
    try {
      const names = (await git.run(['remote'])).trim().split('\n').filter(Boolean), name = names.includes('origin') ? 'origin' : names[0];
      if (name) remote = gitError({ message: await git.run(['remote', 'get-url', '--push', name]) });
    } catch {}
  }
  return { env: gitFromEnv, vars: GIT_VARS, values: { ...gitCfg, mode: gitCfg.mode === 'off' ? 'off' : 'auto' }, enabled: git.enabled, error: tx(git.error),
    remote, commitError: git.commitError, pushError: git.pushError, privateVersioned: git.privateVersioned, privateHistory, maxDelay: GIT_MAX_WAIT / 1000 };
}
// Checks what the app sends. Only known fields, and none that the environment sets.
function cleanGit(b) {
  const out = {}, bool = k => { if (typeof b[k] !== 'boolean') throw new HttpError(400, tx('Invalid setting.')); return b[k]; };
  for (const k of Object.keys(GIT_VARS)) {
    if (b[k] === undefined) continue;
    if (gitFromEnv.includes(k)) throw new HttpError(409, tx`This is set by the environment variable ${GIT_VARS[k]} and can’t be changed here.`);
    if (k === 'push' || k === 'private') out[k] = bool(k);
    else if (k === 'mode') { if (!['auto', 'off'].includes(b.mode)) throw new HttpError(400, tx('Invalid setting.')); out.mode = b.mode; }
    else if (k === 'delay') {
      if (!Number.isInteger(b.delay) || b.delay < 5 || b.delay > GIT_MAX_WAIT / 1000) throw new HttpError(400, tx`The waiting time must be between 5 and ${GIT_MAX_WAIT / 1000} seconds.`);
      out.delay = b.delay;
    } else {
      const v = typeof b[k] === 'string' ? gitText(b[k]).slice(0, 100) : '';
      if (k === 'email' && v && !validMail(v)) throw new HttpError(400, tx('The email address is invalid.'));
      out[k] = v;
    }
  }
  // The form always sends all fields – what remains is what really changes
  const now = { ...gitCfg, mode: gitCfg.mode === 'off' ? 'off' : 'auto' };
  for (const k of Object.keys(out)) if ((out[k] === '' ? GIT_DEFAULTS[k] : out[k]) === now[k]) delete out[k];
  return out;
}
async function gitSettings(req, res, url, user) {
  if (user.role !== 'admin') throw new HttpError(403, tx('Administrators only.'));
  if (url.pathname === '/api/settings/git/test' && req.method === 'POST') {
    // Dry run: establishes the connection and checks the permissions, but transfers nothing
    if (!git.enabled) throw new HttpError(400, tx('Git versioning is not active.'));
    try { await git.run(['push', '--dry-run', '-q'], { timeout: 20e3 }); }
    catch (e) {
      const t = gitError(e);
      throw new HttpError(422, e.killed ? tx('No response after 20 seconds.')
        : /No configured push destination/i.test(t) ? tx('No remote repository is configured in the notes folder (git remote add origin …).')
        : /no upstream branch/i.test(t) ? tx('The first push has to be done by hand: git push -u origin HEAD')
        : `${tx('Pushing would fail:')} ` + t.slice(0, 400));
    }
    return send(res, 200, { ok: true });
  }
  if (url.pathname === '/api/settings/git' && req.method === 'PUT') {
    auth.needSudo(req);
    const next = cleanGit(await readBody(req));
    const changed = Object.keys(next).length > 0;
    // configure() also runs without a change: saving is a new attempt that way if Git had an error before
    await settings.change(() => (changed ? { git: { ...settings.get('git'), ...next } } : {}), () => git.configure());
    if (changed) settings.logChange('Git', user);
  } else if (url.pathname !== '/api/settings/git' || req.method !== 'GET') throw new HttpError(404, tx('Unknown endpoint'));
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
    const tree = [{ type: 'dir', name: tx('Private'), path: privRel(user), private: true, children: priv }, ...await buildTree(NOTES_DIR)];
    const privVersioned = git.enabled && git.privateVersioned;
    return send(res, 200, { root: path.basename(NOTES_DIR), tree, privateRoot: privRel(user), privateInfo: { versioned: privVersioned, pushed: privVersioned && gitCfg.push }, favorites: favoritesOf(user, flat(tree)), trash: (await trashList(user)).length });
  }

  // Download a folder (or all notes) as ZIP
  if (p === '/api/zip' && m === 'GET') {
    const rel = (q.get('path') || '').replace(/^\/+|\/+$/g, '');
    const abs = safePath(rel, user);
    const st = await fsp.stat(abs).catch(() => null);
    if (!st || !st.isDirectory()) throw new HttpError(404, tx('Folder not found'));
    try { await collab.flushAll(); } catch {}   // save open live changes first
    const folder = !rel ? tx('notes') : abs === privAbs(user) ? tx('Private') : path.basename(abs);
    const fname = `${folder}-${new Date().toISOString().slice(0, 10)}.zip`;
    const ascii = fname.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.\- ]/g, '_');
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fname)}`,
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    });
    try { await streamZip(abs, res, rel ? folder + '/' : ''); res.end(); }
    catch (e) { console.error(txLog('ZIP failed:'), e.message); res.destroy(e); }
    return;
  }

  if (p === '/api/file' && m === 'GET') {
    const abs = safePath(q.get('path'), user);
    if (!(await fsp.stat(abs).catch(() => null))?.isFile()) throw new HttpError(404, tx('Not found'));
    const [disk, st] = await Promise.all([notefile.readText(abs), fsp.stat(abs)]);
    const live = collab.currentText(relPath(abs));
    return send(res, 200, { path: relPath(abs), content: live ?? disk, live: live !== null, mtime: st.mtimeMs, lastEdit: await lastEdit(relPath(abs), st.mtimeMs) });
  }

  // Save (with conflict detection via mtime)
  if (p === '/api/file' && m === 'PUT') {
    const body = await readBody(req);
    const abs = safePath(body.path, user);
    // The notes API only writes notes – images & co. only via the upload (with content check)
    if (!/\.md$/i.test(abs)) throw new HttpError(415, tx('Only notes (.md) can be saved this way.'));
    if (typeof body.content !== 'string') throw new HttpError(400, tx('Content is missing'));
    const st = await inOrder(async () => {
      const before = body.mtime && !body.force && await fsp.stat(abs).catch(() => null);
      if (before && Math.abs(before.mtimeMs - body.mtime) > 1) { send(res, 409, { error: tx('The file was changed elsewhere in the meantime.'), mtime: before.mtimeMs }); return null; }
      await notefile.write(abs, body.content);
      return fsp.stat(abs);
    });
    if (!st) return;
    touchMeta(relPath(abs), user);
    await collab.fileChanged(relPath(abs));
    return send(res, 200, { ok: true, mtime: st.mtimeMs, lastEdit: { name: user.name || user.username, time: Date.now() } });
  }

  // Create a new note
  if (p === '/api/file' && m === 'POST') {
    const body = await readBody(req);
    const rel = ensureMd(body.path || '');
    const abs = safePath(rel, user);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    const title = path.basename(rel).replace(/\.md$/i, '');
    await fsp.writeFile(abs, typeof body.content === 'string' ? body.content : `# ${title}\n\n`, { flag: 'wx' })   // wx: never overwrite
      .catch(e => { throw e.code === 'EEXIST' ? new HttpError(409, tx('A file with this name already exists.')) : e; });
    touchMeta(relPath(abs), user);
    const st = await fsp.stat(abs);
    return send(res, 201, { ok: true, path: relPath(abs), mtime: st.mtimeMs });
  }

  if (p === '/api/folder' && m === 'POST') {
    const body = await readBody(req);
    const abs = safePath(body.path, user);
    if (await exists(abs)) throw new HttpError(409, tx('The folder already exists.'));
    await fsp.mkdir(abs, { recursive: true });
    return send(res, 201, { ok: true, path: relPath(abs) });
  }

  if (p === '/api/rename' && m === 'POST') {
    const body = await readBody(req);
    const from = safePath(body.from, user);
    const to = safePath(body.to, user);
    if (from === NOTES_DIR || from === privAbs(user) || to === privAbs(user)) throw new HttpError(400, tx('The “Private” area can’t be renamed.'));
    const fromSt = await fsp.stat(from).catch(() => null);
    if (!fromSt) throw new HttpError(404, tx('Not found'));
    if (to === from || to.startsWith(from + path.sep)) throw new HttpError(400, tx('A folder can’t be moved into itself.'));
    // Files keep their type: a note can't become e.g. an .html or .svg file (which would then be unchecked)
    if (fromSt.isFile() && path.extname(from).toLowerCase() !== path.extname(to).toLowerCase())
      throw new HttpError(400, tx('The file extension can’t be changed when renaming.'));
    const toRel = relPath(to);
    const changed = await inOrder(async () => {
      if (await exists(to)) throw new HttpError(409, tx('The target already exists.'));
      await collab.flushAll();
      const areas = await filesByArea();
      await fsp.mkdir(path.dirname(to), { recursive: true });
      await collab.exclusive(relPath(from), async () => {
        await fsp.rename(from, to);
        collab.renamed(relPath(from), toRel, isPrivRel(toRel) ? u => !!u && toRel.startsWith(privRel(u) + '/') : null);
      });
      moveMeta(relPath(from), toRel);
      await moveFavorites(relPath(from), toRel).catch(e => console.error('favorites.json:', e.message));
      // The file is already in its new place: a problem with the links must not look like the renaming failed
      return keepLinks(relPath(from), toRel, areas, user).catch(e => { console.error(txLog('Links could not be adapted:'), e.message); return { notes: 0, links: 0, failed: 1 }; });
    });
    return send(res, 200, { ok: true, path: toRel, links: changed });
  }

  // Delete = move to .trash (can be restored)
  if (p === '/api/file' && m === 'DELETE') {
    const abs = safePath(q.get('path'), user);
    if (abs === NOTES_DIR || abs === privAbs(user)) throw new HttpError(400, tx('This folder can’t be deleted.'));
    if (!(await exists(abs))) throw new HttpError(404, tx('Not found'));
    await collab.flushAll();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    let flat = relPath(abs).replace(/\//g, '__');
    // File names may have at most 255 bytes – the full path is in the index
    if (Buffer.byteLength(flat) > 200) flat = Buffer.from(flat).subarray(0, 180).toString('utf8').replace(/\uFFFD+$/, '') + '~' + crypto.createHash('sha1').update(flat).digest('hex').slice(0, 12);
    const id = `${stamp}__${flat}`;
    await inOrder(async () => {
      const isDir = (await fsp.stat(abs)).isDirectory(), idx = await trashIndex();
      // First note where it came from, then move it: this way nothing is ever in the trash without its origin
      idx[id] = { path: relPath(abs), dir: isDir, time: Date.now(), by: user ? (user.name || user.username) : '', owner: isPrivRel(relPath(abs)) ? user.id : undefined };
      await saveTrashIndex(idx);
      await collab.exclusive(relPath(abs), async () => { await fsp.rename(abs, path.join(TRASH_DIR, id)); collab.deleted(relPath(abs)); });
    });
    return send(res, 200, { ok: true, id });
  }

  // Trash: show, restore, delete forever
  if (p === '/api/trash' && m === 'GET') {
    return send(res, 200, { items: await trashList(user), days: settings.general.trashDays });
  }
  if (p === '/api/trash/restore' && m === 'POST') {
    const body = await readBody(req);
    const restored = await inOrder(async () => {
      const item = (await trashList(user)).find(i => i.id === body.id);
      if (!item) throw new HttpError(404, tx('Not in the trash'));
      let target = safePath(item.path, user);
      if (await exists(target)) {
        const ext = item.dir ? '' : path.extname(target);
        const base = target.slice(0, target.length - ext.length);
        let n = 1;
        do { target = tx`${base} (restored${n > 1 ? ' ' + n : ''})${ext}`; n++; } while (await exists(target));
      }
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.rename(path.join(TRASH_DIR, item.id), target);
      const idx = await trashIndex(); delete idx[item.id]; await saveTrashIndex(idx);
      if (!item.dir) touchMeta(relPath(target), user);
      return relPath(target);
    });
    return send(res, 200, { ok: true, path: restored });
  }
  if (p === '/api/trash' && m === 'DELETE') {
    const all = q.get('all') === '1';
    const removed = await inOrder(async () => {
      const items = await trashList(user);
      const sel = all ? items : items.filter(i => i.id === q.get('id'));
      if (!sel.length) throw new HttpError(404, tx('Not in the trash'));
      await purgeTrash(sel);
      return sel.length;
    });
    return send(res, 200, { ok: true, removed });
  }

  // Full-text search
  if (p === '/api/search' && m === 'GET') {
    const whole = (q.get('q') || '').trim().slice(0, 200).toLowerCase(), words = searchWords(whole);
    if (!words.length) return send(res, 200, { results: [] });
    const found = [];
    let good = 0;
    for (const abs of await userMdFiles(user)) {
      const rel = relPath(abs), name = rel.toLowerCase(), nameHit = words.every(w => name.includes(w));
      if (good >= 100 && !nameHit) continue;   // enough hits in the text – but still find notes by their name
      let content; try { content = await notefile.readText(abs); } catch { continue; }
      const text = content.toLowerCase();
      if (!words.every(w => name.includes(w) || text.includes(w))) continue;
      const rank = nameHit ? 2 : words.length === 1 || text.includes(whole) ? 1 : 0;   // the words next to each other count more than far apart
      if (rank) good++;
      found.push({ rank, path: rel, nameHit, hits: searchLines(content, whole, words) });
    }
    found.sort((a, b) => b.rank - a.rank);
    return send(res, 200, { results: found.slice(0, 100).map(({ rank, ...r }) => r) });
  }

  // Backlinks: which notes have a link that leads to this one? Exactly those where a click on it would open this note
  if (p === '/api/backlinks' && m === 'GET') {
    const target = q.get('path') || '', to = /\.md$/i.test(target) ? target : target + '.md';
    const all = [...flat(await buildTree(privAbs(user))), ...flat(await buildTree(NOTES_DIR))], files = links.index(all);   // order as in /api/tree
    const results = [];
    for (const rel of all) {
      if (rel === to || !/\.md$/i.test(rel)) continue;
      let content; try { content = await notefile.readText(sysPath(rel)); } catch { continue; }
      const line = content.includes('[') ? links.lineTo(content, { from: rel, to, files }) : null;
      if (line !== null) results.push({ path: rel, text: line.trim().slice(0, 200) });
    }
    return send(res, 200, { results });
  }

  // Image/file upload (e.g. pasted from the clipboard)
  if (p === '/api/upload' && m === 'POST') {
    const dir = q.has('dir') ? q.get('dir') : 'attachments';   // empty = main folder
    let name = (q.get('name') || 'file').replace(/[^\w.\-äöüÄÖÜß ()]/g, '_').replace(/^\.+/, '_');
    name = name.replace(/\.(markdown|mdown|mkd|mkdn|txt)$/i, '.md');   // other Markdown extensions and text → .md (editable)
    const kind = UPLOAD_TYPES[(path.extname(name).slice(1) || '').toLowerCase()];
    if (!kind) throw new HttpError(415, tx`“${name}” can’t be uploaded. ${uploadHint()}`);
    const buf = await readBody(req, true);
    if (!buf.length) throw new HttpError(400, tx`“${name}” is empty.`);
    if (kind !== 'text' && !kind(buf)) throw new HttpError(415, tx`“${name}” is not a valid image (the content doesn’t match the extension).`);
    const absDir = safePath(dir, user);
    await fsp.mkdir(absDir, { recursive: true });
    const ext = path.extname(name);
    // Markdown/text: save as UTF-8 (remove the BOM, unify Windows line endings)
    const data = kind === 'text' ? decodeText(buf) : buf;
    let abs = path.join(absDir, name);
    // wx: fails if the name is taken – several uploads may arrive at the same time
    for (let i = 1; ; i++) {
      safePath(relPath(abs), user);
      try { await fsp.writeFile(abs, data, { flag: 'wx' }); break; }
      catch (e) { if (e.code !== 'EEXIST') { await fsp.unlink(abs).catch(() => {}); throw e; } }
      abs = path.join(absDir, `${path.basename(name, ext)}-${i}${ext}`);
    }
    if (/\.md$/i.test(abs)) touchMeta(relPath(abs), user);
    return send(res, 201, { ok: true, path: relPath(abs), renamed: path.basename(abs) !== name });
  }

  // Tags of all notes
  if (p === '/api/tags' && m === 'GET') {
    const files = {};
    for (const abs of await userMdFiles(user)) {
      const t = await tagsOf(abs).catch(() => []);
      if (t.length) files[relPath(abs)] = t;
    }
    return send(res, 200, { files });
  }

  // Home page: recently edited, open tasks, open comments, tags
  if (p === '/api/dashboard' && m === 'GET') {
    const files = [];
    for (const abs of await userMdFiles(user)) {
      let st; try { st = await fsp.stat(abs); } catch { continue; } // deleted in the meantime
      files.push({ abs, rel: relPath(abs), mtime: st.mtimeMs });
    }
    files.sort((a, b) => b.mtime - a.mtime);
    const recent = [];
    for (const f of files.slice(0, 8)) recent.push({ path: f.rel, mtime: f.mtime, lastEdit: await lastEdit(f.rel, f.mtime) });
    const open = [], comments = [], tagCount = new Map();
    for (const f of files) {
      let text; try { text = await notefile.readText(f.abs); } catch { continue; }
      for (const t of await tagsOf(f.abs).catch(() => [])) tagCount.set(t, (tagCount.get(t) || 0) + 1);
      if (isTemplate(f.rel)) continue;   // tasks and comments only count in the notes made from it
      const found = tasksAndComments(text);
      for (const t of found.tasks) if (!t.done) open.push({ path: f.rel, line: t.line, text: t.text, due: dates.dueOf(t.text), mtime: f.mtime });
      for (const c of found.comments) comments.push({ path: f.rel, ...c });
    }
    // What is due comes first, the oldest date at the top. The others stay in the order of the notes: last edited first
    const today = dates.isDay(q.get('today')) ? q.get('today') : new Date().toLocaleDateString('sv');
    const dueNow = open.filter(t => t.due && t.due <= today).sort((a, b) => a.due.localeCompare(b.due));
    const first = [...dueNow, ...open.filter(t => !t.due || t.due > today)].slice(0, 8);
    const tags = [...tagCount].map(([tag, n]) => ({ tag, n })).sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag));
    return send(res, 200, { notes: files.length, recent, tasks: first, taskCount: open.length, dueCount: dueNow.length, comments, tags });
  }

  // Page with all tasks: the open ones or the ones that are done. tags: those of the task itself and those in the front matter of the note
  if (p === '/api/tasks' && m === 'GET') {
    const done = q.get('done') === '1', out = [];
    for (const abs of await userMdFiles(user)) {
      const rel = relPath(abs);
      if (isTemplate(rel)) continue;
      let st, text; try { [st, text] = await Promise.all([fsp.stat(abs), notefile.readText(abs)]); } catch { continue; }
      const found = tasksAndComments(text).tasks.filter(t => t.done === done);
      if (!found.length) continue;
      const fm = tagsInFrontmatter(parseFrontmatter(text));
      for (const t of found) out.push({ path: rel, line: t.line, text: t.text, due: dates.dueOf(t.text), tags: [...new Set([...fm, ...tagsInLine(t.text)])], mtime: st.mtimeMs });
    }
    out.sort((a, b) => b.mtime - a.mtime || a.path.localeCompare(b.path) || a.line - b.line);
    return send(res, 200, { tasks: out });
  }

  // Change a task in a note: tick it (done) or give it another date (due, empty: none; format: how it is written, see public/tasks.js). Checks that the line still matches
  if (p === '/api/task' && m === 'POST') {
    const body = await readBody(req);
    const abs = safePath(body.path, user);
    const dated = body.due !== undefined;
    if (!/\.md$/i.test(abs) || !Number.isInteger(body.line) || body.line < 0 || (dated && body.due !== '' && !dates.isDay(body.due))) throw new HttpError(400, tx('Invalid task'));
    await inOrder(async () => {
      await collab.flush(relPath(abs));
      const { text, eol } = await notefile.read(abs);
      const lines = text.split('\n');
      const l = lines[body.line];
      const mm = l !== undefined && /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\]\s+)(.*)$/.exec(l);
      if (!mm || mm[4].trim() !== String(body.text || '').trim()) throw new HttpError(409, tx('The task was changed in the meantime. Please reload.'));
      const box = dated && body.done === undefined ? mm[2] : body.done === false ? ' ' : 'x';   // only a new date: the tick stays as it is
      lines[body.line] = mm[1] + box + mm[3] + (dated ? dates.withDue(mm[4], body.due, dates.FORMATS.includes(body.format) ? body.format : 'iso') : mm[4]);
      await notefile.write(abs, lines.join('\n'), eol);
      touchMeta(relPath(abs), user);
      await collab.fileChanged(relPath(abs));
    });
    return send(res, 200, { ok: true });
  }

  // Git: status
  if (p === '/api/git' && m === 'GET') {
    return send(res, 200, { enabled: git.enabled, pending: !!git.timer, lastCommit: git.lastCommit, delay: gitCfg.delay });
  }

  // Git: save a version right away
  if (p === '/api/git/commit' && m === 'POST') {
    if (!git.enabled) throw new HttpError(400, tx('Git versioning is not active.'));
    const body = await readBody(req);
    const msg = typeof body.message === 'string' && body.message.trim() ? body.message.trim().slice(0, 200) : '';
    const r = await git.commit(msg, user).catch(() => { throw new HttpError(503, tx('Git could not save the version. An administrator can see the reason under “Versioning (Git)”. It is tried again automatically.')); });
    return send(res, 200, { ok: true, committed: !!r, message: r });
  }

  // Git: versions of a file
  if (p === '/api/history' && m === 'GET') {
    if (!git.enabled) return send(res, 200, { enabled: false, versions: [] });
    const abs = safePath(q.get('path'), user);
    let versions = [];
    try { versions = await git.history(relPath(abs)); } catch {}
    // If the note used to be in someone else's private area, that part of the history belongs only to them
    versions = versions.filter(v => !isPrivRel(v.path) || v.path.startsWith(privRel(user) + '/'));
    return send(res, 200, { enabled: true, pending: !!git.timer, versions });
  }

  // Git: content of a specific version
  if (p === '/api/version' && m === 'GET') {
    if (!git.enabled) throw new HttpError(400, tx('Git versioning is not active.'));
    const abs = safePath(q.get('path'), user);
    try {
      const content = notefile.toLf(await git.show(q.get('rev') || '', relPath(abs)));
      return send(res, 200, { content });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(404, tx('Version not found'));
    }
  }

  throw new HttpError(404, tx('Unknown endpoint'));
}

// ---------- Static files ----------

// Interface: serve compressed (gzip) and with an ETag so that the browser can cache it
const zlib = require('zlib');
const staticCache = new Map(); // abs (with the language for pages) -> { key, etag, raw, gz, csp, vary }
// Second layer of protection for the interface: the browser only runs scripts of this app. Even if something in a note
// slips through sanitising, it doesn't run. Images may still come from anywhere, embedded pages only from the video platforms
// and PeerTube servers that are allowed in the settings (and there only the player, see public/video.js).
const htmlCsp = (raw, frames) => ["default-src 'self'",
  `script-src 'self' ${[...raw.toString('utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`).join(' ')}`.trim(),
  "style-src 'self' 'unsafe-inline'", 'img-src * data: blob:', 'media-src * data: blob:', "font-src 'self' data:",
  "connect-src 'self' ws: wss:", "worker-src 'self'", "object-src 'none'", `frame-src ${frames.join(' ') || "'none'"}`, "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');
// The HEIC conversion needs “unsafe-eval” – only this worker script may do that, without network and without access to the page
const WORKER_CSP = "default-src 'none'; script-src 'self' 'unsafe-eval'";
// There is one version of pages and texts per language: HTML is translated, the Markdown help has its own file
const LANG_VARY = 'Accept-Encoding, Accept-Language, Cookie';
// The ETag includes the security policy: if only that changes, the browser must not keep using the old one
const asset = (raw, abs, key, more = {}) => ({ key, etag: '"' + crypto.createHash('sha1').update(raw).update(more.csp || '').digest('base64url').slice(0, 20) + '"', raw,
  gz: /\.(js|css|html|svg|json|md|txt)$/i.test(abs) && raw.length > 1024 ? zlib.gzipSync(raw, { level: 9 }) : null, vary: 'Accept-Encoding', csp: null, ...more });
const langScript = {};
const serveLang = (req, res) => { const l = i18n.lang(); deliver(req, res, langScript[l] ||= asset(Buffer.from(i18n.script(l)), 'lang.js', '', { vary: LANG_VARY }), '.js'); };
async function serveStatic(req, res, abs) {
  const l = i18n.lang(), help = path.basename(abs) === 'mdhelp.js', page = /\.html$/i.test(abs);
  if (help && l !== 'en') abs = abs.replace(/js$/, l + '.js');
  if (abs !== PUBLIC_DIR && !abs.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, tx('Forbidden'));
  let st;
  try { st = await fsp.stat(abs); if (!st.isFile()) throw new Error(); } catch { return send(res, 404, tx('Not found')); }
  const videos = abs === path.join(PUBLIC_DIR, 'index.html') ? settings.general.videoEmbeds.split(',').map(k => platformOf(k)?.frame).filter(Boolean) : [];   // never on the login page
  const key = [st.mtimeMs, st.size, ...videos].join(':');
  const id = page ? `${l}:${abs}` : abs;
  let c = staticCache.get(id);
  if (!c || c.key !== key) {
    let raw = await fsp.readFile(abs);
    if (page) raw = Buffer.from(i18n.html(raw.toString('utf8'), l));
    c = asset(raw, abs, key, { ...(page || help ? { vary: LANG_VARY } : {}), csp: page ? htmlCsp(raw, videos) : path.basename(abs) === 'heic-worker.js' ? WORKER_CSP : null });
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

// Description of the app for installing it. Android colours the bar at the bottom of the screen with theme_color (older versions of
// Chrome with background_color) and ignores what the page sets later. That's why the colour comes from the design in the account.
// Without a choice there, the app follows the light or dark setting of the phone, and so does the bar if no colour is given.
const MANIFEST = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8'));
const barColors = new Map();   // “neon dark” → colour of the bar with the icons
for (const [, design, dark, rules] of fs.readFileSync(path.join(PUBLIC_DIR, 'designs.css'), 'utf8').matchAll(/^\[data-design="([a-z0-9-]+)"\](\[data-theme="dark"\])? \{([^}]*)\}/gm)) {
  const color = /--system-bar:\s*(#[0-9a-f]{6});/i.exec(rules) || /--sidebar:\s*(#[0-9a-f]{6});/i.exec(rules);
  if (color && !barColors.has(`${design} ${dark ? 'dark' : 'light'}`)) barColors.set(`${design} ${dark ? 'dark' : 'light'}`, color[1]);
}
function sendManifest(req, res) {
  const { design = 'standard', theme } = auth.getUser(req)?.prefs || {}, color = barColors.get(`${design} ${theme}`);
  send(res, 200, { ...MANIFEST, ...(color ? { theme_color: color, background_color: color } : {}) }, { 'Content-Type': MIME['.webmanifest'] });
}

async function serveFile(res, abs, root) {
  if (abs !== root && !abs.startsWith(root + path.sep)) return send(res, 403, tx('Forbidden'));
  try {
    const st = await fsp.stat(abs);
    if (!st.isFile()) throw new Error();
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': root === PUBLIC_DIR ? 'no-cache' : 'no-store',
      'X-Content-Type-Options': 'nosniff',
      // Files from the notes must not execute anything – not even when opened directly in the browser
      ...(root === NOTES_DIR ? { 'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox; frame-ancestors 'self'" } : {}),
    });
    fs.createReadStream(abs).on('error', () => res.destroy()).pipe(res);
  } catch {
    send(res, 404, tx('Not found'));
  }
}

// Everything that belongs to a request runs in the language of the user or their browser
const server = http.createServer((req, res) => {
  let user = null;
  try { user = auth.getUser(req); } catch {}
  i18n.run(i18n.pick(req, user), () => handle(req, res));
});
async function handle(req, res) {
  // For all responses: don't embed in other pages (clickjacking), don't pass addresses on to other pages
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    let url;
    try { url = new URL(req.url, 'http://localhost'); decodeURIComponent(url.pathname); } catch { return send(res, 400, tx('Invalid address')); }
    const isApi = url.pathname.startsWith('/api/');
    const isRead = req.method === 'GET' || (req.method === 'HEAD' && !isApi);   // HEAD: e.g. monitoring tools
    if (!isApi && !isRead && !url.pathname.startsWith('/auth/')) return send(res, 405, tx('Not allowed'));
    // CSRF protection: requests that change something must come from our own frontend
    if (!isRead && req.headers['x-mdn'] !== '1') return send(res, 403, { error: tx('Invalid request') });

    // Public: login page and sign-in routes
    if (await auth.handlePublic(req, res, url, f => serveStatic(req, res, path.join(PUBLIC_DIR, f)))) return;
    if (url.pathname === '/lang.js') return serveLang(req, res);
    if (url.pathname === '/manifest.webmanifest') return sendManifest(req, res);
    if (['/app.css', '/designs.css', '/login.js', '/totp-ui.js', '/passkey-ui.js', '/vendor/qrcode.js', '/favicon.svg', ...APP_ICONS].includes(url.pathname)) return await serveStatic(req, res, path.join(PUBLIC_DIR, url.pathname));

    const user = auth.getUser(req);
    if (!user) {
      if (isApi || url.pathname.startsWith('/files/')) return send(res, 401, { error: tx('Please sign in'), login: true });
      res.writeHead(302, { Location: '/login' + (url.pathname !== '/' ? '?next=' + encodeURIComponent(url.pathname) : '') });
      return res.end();
    }

    if (isApi) {
      if (emptyAtStart) { await (welcomeNote ||= createWelcome()); emptyAtStart = false; }
      if (await auth.handleApi(req, res, url, user)) return;
      if (url.pathname === '/api/favorites') return await setFavorite(req, res, user);
      if (url.pathname.startsWith('/api/settings/git')) return await gitSettings(req, res, url, user);
      if (req.method !== 'GET') {
        if (!auth.canWrite(user)) return send(res, 403, { error: tx('You only have read access.') });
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
    if (rel === '/' || !path.extname(rel)) rel = '/index.html'; // SPA routing
    return await serveStatic(req, res, path.join(PUBLIC_DIR, path.normalize(rel)));
  } catch (err) {
    // Report expected file system errors in plain words instead of treating them as internal errors
    const known = !err.status && { ENOENT: [404, tx('Not found')], ENAMETOOLONG: [400, tx('The name or path is too long.')], ENOTDIR: [400, tx('Invalid path')],
      EISDIR: [400, tx('Invalid path')], ENOSPC: [507, tx('There is no free disk space left on the server.')] }[err.code];
    if (known) { if (err.code === 'ENOSPC') console.error(err.message); err = new HttpError(...known); }
    const status = err.status || 500;
    if (status === 500) console.error(err);
    if (res.headersSent) { res.destroy(); return; }
    // internal errors go to the browser without details (e.g. server paths)
    send(res, status, { error: status === 500 ? tx('Internal error – see the server log for details.') : (err.message || tx('Error')), ...(err.confirm ? { confirm: true } : {}) });
  }
}

// Welcome note: only created once someone opens the app, so that it is written in their language
let emptyAtStart = false, welcomeNote = null;
async function createWelcome() {
  const [from, to] = i18n.lang() === 'de' ? ['welcome.de.md', 'Willkommen.md'] : ['welcome.md', 'Welcome.md'];
  try {
    if ((await walkMd(NOTES_DIR)).length) return;
    await fsp.writeFile(path.join(NOTES_DIR, to), await fsp.readFile(path.join(__dirname, from)), { flag: 'wx' });
    await git.commit();   // a version of its own, not under the name of whoever writes next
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
    console.error(`\n${txLog`ERROR: The ${label} “${dir}” is not writable (${e.code}).`}`);
    console.error(txLog`MD Notes runs as UID ${uid}, GID ${gid}. Fix it on the server, e.g.:`);
    console.error(`  sudo chown -R ${uid}:${gid} <${txLog('folder on the host')}>\n`);
    process.exit(1);
  }
}

(async () => {
  await checkWritable(NOTES_DIR, tx('notes folder'));
  await checkWritable(settings.DATA_DIR, tx('data folder'));
  emptyAtStart = !(await walkMd(NOTES_DIR)).length;
  await auth.init();
  await git.init();
  server.on('upgrade', (req, socket, head) => {
    // Errors here must never end the whole server (broken address, aborted connection)
    socket.on('error', () => socket.destroy());
    try { if (!i18n.run(i18n.pick(req, auth.getUser(req)), () => collab.handleUpgrade(req, socket, head))) socket.destroy(); }
    catch (e) { console.error(txLog('Live connection rejected:'), e.message); socket.destroy(); }
  });
  server.listen(PORT, HOST, () => {
    console.log(txLog`MD Notes is running at http://${HOST}:${PORT}`);
    console.log(txLog`Notes folder: ${NOTES_DIR}`);
  });
  expireTrash();
  setInterval(expireTrash, 36e5).unref();
})();
