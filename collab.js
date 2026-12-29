// MD Notes – editing together live (Yjs over WebSocket)
//
// The server keeps one Y.Doc in memory per open note. All browsers that have the note
// open are connected via WebSocket and exchange changes in real time.
// The server writes the text to the .md file shortly after every change and applies
// changes made to the file outside MD Notes.

const fs = require('fs');
const fsp = fs.promises;
const crypto = require('crypto');
const notefile = require('./notefile');
const { tx, txLog } = require('./i18n');
const Y = require('yjs');
const { WebSocketServer } = require('ws');
const syncProtocol = require('y-protocols/sync');
const awarenessProtocol = require('y-protocols/awareness');
const encoding = require('lib0/encoding');
const decoding = require('lib0/decoding');

const MSG_SYNC = 0, MSG_AWARENESS = 1, MSG_CONTROL = 100;
const SAVE_DELAY = 700;          // save this many ms after the last change
const UNLOAD_DELAY = 30 * 1000;  // unload the document 30 s after the last connection ended
const POLL_INTERVAL = 2000;      // check for external changes to the file
const SAVE_MAX_WAIT = 5000;      // … but after 5 s at the latest, even if someone types without a pause
const RETRY_DELAY = 5000;        // next attempt if saving failed (e.g. disk full)

module.exports = function createCollab({ notesDir, safePath, relPath, auth, canWrite, onSaved }) {
  const docs = new Map(); // rel -> doc
  const wss = new WebSocketServer({ noServer: true, maxPayload: 20 * 1024 * 1024 });

  // ---------- Helpers ----------
  const send = (ws, data) => { if (ws.readyState === 1) ws.send(data, err => { if (err) ws.terminate(); }); };
  const control = (ws, obj) => {
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_CONTROL);
    encoding.writeVarString(enc, JSON.stringify(obj));
    send(ws, encoding.toUint8Array(enc));
  };
  const broadcastControl = (d, obj) => d.conns.forEach((_, ws) => control(ws, obj));

  // Change the text minimally (common start/end is kept → other people's cursors don't jump)
  function applyText(ytext, next, origin) {
    const cur = ytext.toString();
    if (cur === next) return false;
    let p = 0;
    const max = Math.min(cur.length, next.length);
    while (p < max && cur[p] === next[p]) p++;
    let s = 0;
    while (s < max - p && cur[cur.length - 1 - s] === next[next.length - 1 - s]) s++;
    ytext.doc.transact(() => {
      if (cur.length - p - s > 0) ytext.delete(p, cur.length - p - s);
      if (next.length - p - s > 0) ytext.insert(p, next.slice(p, next.length - s));
    }, origin);
    return true;
  }

  // ---------- Documents ----------
  async function loadDoc(rel) {
    if (docs.has(rel)) return docs.get(rel);
    const abs = safePath(rel);
    const { text: content, eol } = await notefile.read(abs);
    const st = await fsp.stat(abs);
    if (docs.has(rel)) return docs.get(rel); // loaded in parallel
    const ydoc = new Y.Doc();
    const ytext = ydoc.getText('md');
    ytext.insert(0, content);
    const d = {
      rel, ydoc, ytext,
      awareness: new awarenessProtocol.Awareness(ydoc),
      conns: new Map(),          // ws -> { user, ids:Set, readonly }
      epoch: crypto.randomBytes(8).toString('hex'), // changes with every reload from disk
      diskText: content, diskMtime: st.mtimeMs, eol,
      saveTimer: null, unloadTimer: null, editors: new Map(), lastUser: null, saving: null,
      hold: null,                // the file is being renamed or deleted right now: don't save until that is done
      gone: false,               // deleted: never write it again
      failed: false,             // the last attempt to save failed
    };
    d.awareness.setLocalState(null);
    ydoc.on('update', (update, origin) => {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeUpdate(enc, update);
      const msg = encoding.toUint8Array(enc);
      d.conns.forEach((_, ws) => send(ws, msg));
      const c = origin && d.conns.get(origin);
      if (c) { d.lastUser = c.user; d.editors.set(c.user.id, c.user); scheduleSave(d); }
    });
    d.awareness.on('update', ({ added, updated, removed }, origin) => {
      const changed = added.concat(updated, removed);
      const c = origin && d.conns.get(origin);
      if (c) { added.forEach(id => c.ids.add(id)); removed.forEach(id => c.ids.delete(id)); }
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_AWARENESS);
      encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(d.awareness, changed));
      const msg = encoding.toUint8Array(enc);
      d.conns.forEach((_, ws) => send(ws, msg));
    });
    docs.set(rel, d);
    return d;
  }

  function scheduleSave(d, delay = SAVE_DELAY) {
    clearTimeout(d.saveTimer);
    const now = Date.now();
    d.changedAt ||= now;
    d.saveTimer = setTimeout(() => save(d).catch(() => {}), Math.max(0, Math.min(delay, d.changedAt + SAVE_MAX_WAIT - now)));
  }

  async function save(d) {
    clearTimeout(d.saveTimer); d.saveTimer = null; d.changedAt = 0;
    while (d.hold || d.saving) await (d.hold || d.saving.catch(() => {}));
    if (d.gone) return;
    if (d.ytext.toString() === d.diskText) { d.failed = false; tellSaved(d); return; }
    d.saving = (async () => {
      const abs = safePath(d.rel);
      // first check whether the file was changed externally – only then apply
      try {
        const st = await fsp.stat(abs);
        if (Math.abs(st.mtimeMs - d.diskMtime) > 1) await pullFromDisk(d, true);
      } catch {}
      const out = d.ytext.toString(), seen = new Map([...d.conns].map(([ws, c]) => [ws, c.received]));
      await notefile.write(abs, out, d.eol);
      d.diskText = out;
      d.diskMtime = (await fsp.stat(abs)).mtimeMs;
      const editors = [...d.editors.values()];
      d.editors.clear();
      const user = d.lastUser;
      d.lastEditInfo = user ? { name: user.name || user.username, time: Date.now() } : null;
      if (onSaved) onSaved(d.rel, user, editors);
      tellSaved(d, { mtime: d.diskMtime }, seen);
    })();
    try { await d.saving; d.failed = false; }
    catch (e) {
      // Tell everyone (once) and keep trying – the text only exists in memory until then
      if (!d.failed) { d.failed = true; console.error(txLog('Live saving failed:'), e.message); broadcastControl(d, { type: 'savefailed' }); }
      if (!d.gone && !d.saveTimer) scheduleSave(d, RETRY_DELAY);
      throw e;
    } finally { d.saving = null; }
  }
  // received: how many messages of this browser are included. If it has sent more since then, those are not saved yet
  function tellSaved(d, more = {}, seen = null) {
    d.conns.forEach((c, ws) => control(ws, { type: 'saved', lastEdit: d.lastEditInfo || null, ...more, received: seen ? seen.get(ws) || 0 : c.received }));
  }

  // File was changed outside → apply the content to the live document
  async function pullFromDisk(d, force) {
    const abs = safePath(d.rel);
    let st;
    try { st = await fsp.stat(abs); } catch { return; }
    if (!force && Math.abs(st.mtimeMs - d.diskMtime) <= 1) return;
    const { text: content, eol } = await notefile.read(abs);
    d.diskMtime = st.mtimeMs; d.eol = eol;
    if (content === d.diskText) return;
    const base = d.diskText;
    d.diskText = content;
    const merged = mergeExternal(base, content, d.ytext.toString());
    if (merged === null) {
      // overlapping changes: the version on disk wins, everyone is informed
      applyText(d.ytext, content, 'disk');
      broadcastControl(d, { type: 'external', conflict: true });
    } else if (applyText(d.ytext, merged, 'disk')) {
      broadcastControl(d, { type: 'external' });
    }
  }

  // Apply an external change (base → next) to the current live text
  // without losing simultaneous live changes elsewhere.
  function mergeExternal(base, next, cur) {
    if (cur === base) return next;
    let p = 0;
    const max = Math.min(base.length, next.length);
    while (p < max && base[p] === next[p]) p++;
    let s = 0;
    while (s < max - p && base[base.length - 1 - s] === next[next.length - 1 - s]) s++;
    const removed = base.slice(p, base.length - s), inserted = next.slice(p, next.length - s);
    const head = base.slice(0, p), tail = base.slice(base.length - s);
    // Case 1: live changes are after this place
    if (cur.startsWith(head) && cur.slice(p, p + removed.length) === removed) {
      return cur.slice(0, p) + inserted + cur.slice(p + removed.length);
    }
    // Case 2: live changes are before it
    if (cur.endsWith(tail)) {
      const at = cur.length - s - removed.length;
      if (at >= 0 && cur.slice(at, at + removed.length) === removed) return cur.slice(0, at) + inserted + cur.slice(at + removed.length);
    }
    return null;
  }

  function unload(d) {
    clearTimeout(d.unloadTimer);
    d.unloadTimer = setTimeout(async () => {
      if (d.conns.size) return;
      try { await save(d); } catch { return unload(d); }   // not saved yet → must stay in memory
      if (d.conns.size) return;
      if (docs.get(d.rel) === d) docs.delete(d.rel);        // after “delete” + “restore”, the path belongs to a new document
      d.awareness.destroy();
      d.ydoc.destroy();
    }, UNLOAD_DELAY);
  }

  // Check for external changes regularly (e.g. git pull, text editor on the server)
  const poll = setInterval(() => {
    for (const d of docs.values()) if (!d.saving && !d.hold) pullFromDisk(d).catch(() => {});
  }, POLL_INTERVAL);
  poll.unref();

  // ---------- Connections ----------
  function handleUpgrade(req, socket, head) {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/collab') return false;
    const user = auth.getUser(req);
    const fail = (code, msg) => { socket.write(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\n\r\n`); socket.destroy(); };
    if (!user) { fail(401, 'Unauthorized'); return true; }
    // only connections from our own page (protection against other websites)
    const origin = req.headers.origin;
    if (origin) {
      try {
        const o = new URL(origin);
        const host = (req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
        if (o.host !== host) { fail(403, 'Forbidden'); return true; }
      } catch { fail(403, 'Forbidden'); return true; }
    }
    let rel;
    try { rel = relPath(safePath(url.searchParams.get('path') || '', user)); } catch { fail(404, 'Not Found'); return true; }
    if (!/\.md$/i.test(rel)) { fail(400, 'Bad Request'); return true; }
    wss.handleUpgrade(req, socket, head, ws => onConnection(ws, user, rel, req).catch(err => {
      control(ws, { type: 'error', message: err.code === 'ENOENT' ? tx('Note not found') : tx('The note can’t be opened live.') });
      if (err.code !== 'ENOENT') console.error(txLog('Live connection:'), err.message);
      ws.close(4004, 'error');
    }));
    return true;
  }

  // Presence (name/colour of the others): the server sets the name – nobody can pretend to be someone
  // else. Only your own entries may be changed, and the colour must be a real colour.
  // Only known fields of limited size are passed on – otherwise even a viewer could cripple all other browsers.
  const COLOR_RE = /^#[0-9a-f]{3,8}$/i;
  const MAX_AWARENESS = 16 * 1024, MAX_IDS = 20;
  function trustedAwareness(update, conn, d) {
    if (update.length > MAX_AWARENESS) throw new Error(txLog('Presence data too large'));
    const dec = decoding.createDecoder(update);
    const enc = encoding.createEncoder();
    const n = decoding.readVarUint(dec);
    const items = [];
    let room = MAX_IDS - conn.ids.size;   // number of new entries this connection may still create
    for (let i = 0; i < n; i++) {
      const id = decoding.readVarUint(dec), clock = decoding.readVarUint(dec);
      let state = JSON.parse(decoding.readVarString(dec));
      // don't touch other people's client IDs (they belong to another connection)
      let foreign = false;
      for (const c of d.conns.values()) if (c !== conn && c.ids.has(id)) { foreign = true; break; }
      if (foreign || (!conn.ids.has(id) && room-- <= 0)) continue;
      if (state && typeof state === 'object') {
        const u = state.user && typeof state.user === 'object' ? state.user : {};
        state = { mode: state.mode, cursor: state.cursor && typeof state.cursor === 'object' ? state.cursor : null,
          live: typeof state.live === 'string' ? state.live : null, user: { id: conn.user.id, name: conn.user.name || conn.user.username, username: conn.user.username,
          color: typeof u.color === 'string' && COLOR_RE.test(u.color) ? u.color : '#888888',
          ...(u.mode === 'read' || u.mode === 'edit' ? { mode: u.mode } : {}) } };
        if (state.mode !== 'read' && state.mode !== 'edit') delete state.mode;
      } else state = null;
      items.push([id, clock, state]);
    }
    encoding.writeVarUint(enc, items.length);
    for (const [id, clock, state] of items) { encoding.writeVarUint(enc, id); encoding.writeVarUint(enc, clock); encoding.writeVarString(enc, JSON.stringify(state)); }
    return encoding.toUint8Array(enc);
  }

  async function onConnection(ws, user, rel, req) {
    ws.on('error', () => ws.terminate());   // invalid or too large message: only end this connection, not the server
    const d = await loadDoc(rel);
    if (ws.readyState !== 1) { if (!d.conns.size) unload(d); return; }   // already disconnected again in the meantime
    clearTimeout(d.unloadTimer);
    const readonly = !canWrite(user);
    const conn = { user, ids: new Set(), readonly, received: 0 };   // received: number of sync messages
    // Check session and permissions continuously: signed out, deactivated, deleted or made a viewer → effective immediately
    const relogin = tx('Please sign in again.');   // the user's language is still known here
    let checkedAt = Date.now();
    const recheck = (force) => {
      if (!force && Date.now() - checkedAt < 5000) return true;
      checkedAt = Date.now();
      const now = auth.getUser(req);
      if (!now || now.id !== user.id) { control(ws, { type: 'error', message: relogin }); ws.close(4401, 'auth'); return false; }
      conn.user = now;
      // Write access removed → have the connection re-established, the new permissions then apply
      if (!canWrite(now) && !conn.readonly) { conn.readonly = true; ws.close(4000, 'rights'); return false; }
      return true;
    };
    d.conns.set(ws, conn);
    ws.binaryType = 'arraybuffer';

    // 1) greeting (epoch, permissions), 2) sync step 1, 3) current presence
    control(ws, { type: 'hello', epoch: d.epoch, readonly, path: rel });
    let enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_SYNC);
    syncProtocol.writeSyncStep1(enc, d.ydoc);
    send(ws, encoding.toUint8Array(enc));
    const states = d.awareness.getStates();
    if (states.size) {
      enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_AWARENESS);
      encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(d.awareness, [...states.keys()]));
      send(ws, encoding.toUint8Array(enc));
    }

    ws.on('message', data => {
      // Closed connections (signed out, note now private or deleted) can still send messages until the
      // browser confirms the close – those no longer count
      if (ws.readyState !== 1 || d.conns.get(ws) !== conn) return;
      try {
        const msg = new Uint8Array(data);
        const dec = decoding.createDecoder(msg);
        const type = decoding.readVarUint(dec);
        if (!recheck()) return;
        if (type === MSG_SYNC) {
          conn.received++;
          const out = encoding.createEncoder();
          encoding.writeVarUint(out, MSG_SYNC);
          if (conn.readonly) {
            // Viewers may only read: only answer sync step 1, ignore changes
            const sub = decoding.readVarUint(dec);
            if (sub === syncProtocol.messageYjsSyncStep1) syncProtocol.readSyncStep1(dec, out, d.ydoc);
          } else {
            syncProtocol.readSyncMessage(dec, out, d.ydoc, ws);
          }
          if (encoding.length(out) > 1) send(ws, encoding.toUint8Array(out));
        } else if (type === MSG_AWARENESS) {
          awarenessProtocol.applyAwarenessUpdate(d.awareness, trustedAwareness(decoding.readVarUint8Array(dec), conn, d), ws);
        } else if (type === MSG_CONTROL) {
          const obj = JSON.parse(decoding.readVarString(dec));
          if (obj.type === 'flush' && !conn.readonly) save(d).catch(() => {});
        }
      } catch (e) {
        console.error(txLog('Faulty live message:'), e.message);
      }
    });

    // Keep the connection alive (proxies otherwise cut inactive WebSockets)
    let alive = true;
    ws.on('pong', () => { alive = true; });
    const ping = setInterval(() => {
      if (!alive) return ws.terminate();
      if (!recheck(true)) return;
      alive = false;
      try { ws.ping(); } catch {}
    }, 25000);

    ws.on('close', () => {
      clearInterval(ping);
      const c = d.conns.get(ws);
      d.conns.delete(ws);
      if (c && c.ids.size) awarenessProtocol.removeAwarenessStates(d.awareness, [...c.ids], null);
      if (!d.conns.size) { if (d.saveTimer) save(d).catch(() => {}); unload(d); }
    });
  }

  // ---------- Interface for the REST API ----------
  return {
    handleUpgrade,
    // current text if the note is open live right now
    currentText(rel) { const d = docs.get(rel); return d ? d.ytext.toString() : null; },
    // after writes via the REST API: apply the file to the live document
    async fileChanged(rel) { const d = docs.get(rel); if (d) await pullFromDisk(d, true); },
    // Change single places of an open note (edits: text → [{ at, del, ins }]) without disturbing those who are writing in it:
    // nothing can come in between, and their cursors stay where they are. Returns the number of places, null = not open
    async edit(rel, edits) {
      const d = docs.get(rel);
      if (!d) return null;
      const list = edits(d.ytext.toString());
      if (!list.length) return 0;
      d.ydoc.transact(() => { for (const e of [...list].reverse()) { d.ytext.delete(e.at, e.del); d.ytext.insert(e.at, e.ins); } }, 'links');
      await save(d);
      return list.length;
    },
    // before reading/changing via the REST API: save open changes first
    async flush(rel) { const d = docs.get(rel); if (d && (d.saveTimer || d.saving)) await save(d); },
    async flushAll() { for (const d of docs.values()) if (d.saveTimer || d.saving) await save(d).catch(() => {}); },
    // Rename, move or delete files (fn) without saving at the same moment – otherwise the file would be created again at its old place
    async exclusive(rel, fn) {
      const hit = [...docs.values()].filter(d => d.rel === rel || d.rel.startsWith(rel + '/'));
      let release;
      const hold = new Promise(r => { release = r; });
      hit.forEach(d => { d.hold = hold; });
      try { for (const d of hit) if (d.saving) await d.saving.catch(() => {}); return await fn(); }
      finally { hit.forEach(d => { d.hold = null; }); release(); }
    },
    // Rename/move (whole folders too)
    // allow(user): may this user still see the note in its new place? (e.g. after “Move to Private”)
    renamed(from, to, allow) {
      for (const [rel, d] of [...docs]) {
        if (rel !== from && !rel.startsWith(from + '/')) continue;
        const next = to + rel.slice(from.length);
        docs.delete(rel);
        d.rel = next;
        docs.set(next, d);
        if (allow) {
          for (const [ws, c] of [...d.conns]) {
            if (allow(c.user)) continue;
            control(ws, { type: 'gone' });        // without the new path – it is private
            d.conns.delete(ws);
            ws.close(4003, 'gone');
          }
        }
        broadcastControl(d, { type: 'renamed', path: next });
      }
    },
    deleted(rel) {
      for (const [r, d] of [...docs]) {
        if (r !== rel && !r.startsWith(rel + '/')) continue;
        d.gone = true;
        clearTimeout(d.saveTimer); d.saveTimer = null;
        broadcastControl(d, { type: 'deleted' });
        docs.delete(r);
        d.conns.forEach((_, ws) => ws.close(4001, 'deleted'));
      }
    },
    // Before the server ends: deliver what was just saved so that the browsers know where to continue after the restart
    async close() {
      wss.clients.forEach(ws => ws.close(1012, 'restart'));
      for (let i = 0; i < 20 && wss.clients.size; i++) await new Promise(r => setTimeout(r, 25));
    },
    stats() { return [...docs.values()].map(d => ({ path: d.rel, users: [...d.conns.values()].map(c => c.user.username) })); },
  };
};
