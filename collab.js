// MD Notes – gemeinsames Live-Bearbeiten (Yjs über WebSocket)
//
// Pro geöffneter Notiz hält der Server ein Y.Doc im Speicher. Alle Browser, die die Notiz
// offen haben, sind per WebSocket verbunden und tauschen Änderungen in Echtzeit aus.
// Der Server schreibt den Text kurz nach jeder Änderung in die .md-Datei und übernimmt
// Änderungen, die außerhalb von MD Notes an der Datei gemacht werden.

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { tx, txLog } = require('./i18n');
const Y = require('yjs');
const { WebSocketServer } = require('ws');
const syncProtocol = require('y-protocols/sync');
const awarenessProtocol = require('y-protocols/awareness');
const encoding = require('lib0/encoding');
const decoding = require('lib0/decoding');

const MSG_SYNC = 0, MSG_AWARENESS = 1, MSG_CONTROL = 100;
const SAVE_DELAY = 700;          // ms nach der letzten Änderung speichern
const UNLOAD_DELAY = 30 * 1000;  // Dokument 30 s nach dem letzten Verbindungsende entladen
const POLL_INTERVAL = 2000;      // externe Änderungen an der Datei prüfen

module.exports = function createCollab({ notesDir, safePath, relPath, auth, canWrite, onSaved }) {
  const docs = new Map(); // rel -> Doc
  const wss = new WebSocketServer({ noServer: true, maxPayload: 20 * 1024 * 1024 });

  // ---------- Hilfen ----------
  const send = (ws, data) => { if (ws.readyState === 1) ws.send(data, err => { if (err) ws.terminate(); }); };
  const control = (ws, obj) => {
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_CONTROL);
    encoding.writeVarString(enc, JSON.stringify(obj));
    send(ws, encoding.toUint8Array(enc));
  };
  const broadcastControl = (d, obj) => d.conns.forEach((_, ws) => control(ws, obj));

  // Text minimal ändern (gemeinsames Anfangs-/Endstück bleibt erhalten → fremde Cursor springen nicht)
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

  // ---------- Dokumente ----------
  async function loadDoc(rel) {
    if (docs.has(rel)) return docs.get(rel);
    const abs = safePath(rel);
    const content = await fsp.readFile(abs, 'utf8');
    const st = await fsp.stat(abs);
    if (docs.has(rel)) return docs.get(rel); // parallel geladen
    const ydoc = new Y.Doc();
    const ytext = ydoc.getText('md');
    ytext.insert(0, content);
    const d = {
      rel, ydoc, ytext,
      awareness: new awarenessProtocol.Awareness(ydoc),
      conns: new Map(),          // ws -> { user, ids:Set, readonly }
      epoch: crypto.randomBytes(8).toString('hex'), // ändert sich bei jedem Neuladen vom Datenträger
      diskText: content, diskMtime: st.mtimeMs,
      saveTimer: null, unloadTimer: null, editors: new Map(), lastUser: null, saving: null,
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
    d.saveTimer = setTimeout(() => save(d).catch(e => console.error(txLog('Live-Speichern fehlgeschlagen:'), e.message)), delay);
  }

  async function save(d) {
    clearTimeout(d.saveTimer); d.saveTimer = null;
    if (d.saving) { await d.saving; }
    const text = d.ytext.toString();
    if (text === d.diskText) { broadcastControl(d, { type: 'saved', lastEdit: d.lastEditInfo || null }); return; }
    d.saving = (async () => {
      const abs = safePath(d.rel);
      // vorher prüfen, ob die Datei extern geändert wurde – dann erst übernehmen
      try {
        const st = await fsp.stat(abs);
        if (Math.abs(st.mtimeMs - d.diskMtime) > 1) await pullFromDisk(d, true);
      } catch {}
      const out = d.ytext.toString();
      await fsp.mkdir(path.dirname(abs), { recursive: true });
      const tmp = abs + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
      await fsp.writeFile(tmp, out, 'utf8');
      await fsp.rename(tmp, abs);
      d.diskText = out;
      d.diskMtime = (await fsp.stat(abs)).mtimeMs;
      const editors = [...d.editors.values()];
      d.editors.clear();
      const user = d.lastUser;
      d.lastEditInfo = user ? { name: user.name || user.username, time: Date.now() } : null;
      if (onSaved) onSaved(d.rel, user, editors);
      broadcastControl(d, { type: 'saved', lastEdit: d.lastEditInfo, mtime: d.diskMtime });
    })();
    try { await d.saving; } finally { d.saving = null; }
  }

  // Datei wurde außerhalb geändert → Inhalt ins Live-Dokument übernehmen
  async function pullFromDisk(d, force) {
    const abs = safePath(d.rel);
    let st;
    try { st = await fsp.stat(abs); } catch { return; }
    if (!force && Math.abs(st.mtimeMs - d.diskMtime) <= 1) return;
    const content = await fsp.readFile(abs, 'utf8');
    d.diskMtime = st.mtimeMs;
    if (content === d.diskText) return;
    const base = d.diskText;
    d.diskText = content;
    const merged = mergeExternal(base, content, d.ytext.toString());
    if (merged === null) {
      // überlappende Änderungen: Version auf dem Datenträger gewinnt, alle werden informiert
      applyText(d.ytext, content, 'disk');
      broadcastControl(d, { type: 'external', conflict: true });
    } else if (applyText(d.ytext, merged, 'disk')) {
      broadcastControl(d, { type: 'external' });
    }
  }

  // Externe Änderung (base → next) auf den aktuellen Live-Text übertragen,
  // ohne gleichzeitige Live-Änderungen an anderer Stelle zu verlieren.
  function mergeExternal(base, next, cur) {
    if (cur === base) return next;
    let p = 0;
    const max = Math.min(base.length, next.length);
    while (p < max && base[p] === next[p]) p++;
    let s = 0;
    while (s < max - p && base[base.length - 1 - s] === next[next.length - 1 - s]) s++;
    const removed = base.slice(p, base.length - s), inserted = next.slice(p, next.length - s);
    const head = base.slice(0, p), tail = base.slice(base.length - s);
    // Fall 1: Live-Änderungen liegen hinter der Stelle
    if (cur.startsWith(head) && cur.slice(p, p + removed.length) === removed) {
      return cur.slice(0, p) + inserted + cur.slice(p + removed.length);
    }
    // Fall 2: Live-Änderungen liegen davor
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
      try { await save(d); } catch {}
      if (d.conns.size) return;
      docs.delete(d.rel);
      d.awareness.destroy();
      d.ydoc.destroy();
    }, UNLOAD_DELAY);
  }

  // Externe Änderungen regelmäßig prüfen (z. B. git pull, Texteditor auf dem Server)
  const poll = setInterval(() => {
    for (const d of docs.values()) if (!d.saving) pullFromDisk(d).catch(() => {});
  }, POLL_INTERVAL);
  poll.unref();

  // ---------- Verbindungen ----------
  function handleUpgrade(req, socket, head) {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/collab') return false;
    const user = auth.getUser(req);
    const fail = (code, msg) => { socket.write(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\n\r\n`); socket.destroy(); };
    if (!user) { fail(401, 'Unauthorized'); return true; }
    // nur Verbindungen von der eigenen Seite (Schutz gegen fremde Webseiten)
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
      control(ws, { type: 'error', message: err.code === 'ENOENT' ? tx('Notiz nicht gefunden') : tx('Die Notiz kann nicht live geöffnet werden.') });
      if (err.code !== 'ENOENT') console.error(txLog('Live-Verbindung:'), err.message);
      ws.close(4004, 'error');
    }));
    return true;
  }

  // Anwesenheit (Name/Farbe der anderen): Den Namen legt der Server fest – niemand kann sich als jemand anderes
  // ausgeben. Nur eigene Einträge dürfen geändert werden, die Farbe muss eine echte Farbe sein.
  // Weitergegeben werden nur bekannte Felder in kleiner Größe – sonst könnte selbst ein Leser alle anderen Browser lahmlegen.
  const COLOR_RE = /^#[0-9a-f]{3,8}$/i;
  const MAX_AWARENESS = 16 * 1024, MAX_IDS = 20;
  function trustedAwareness(update, conn, d) {
    if (update.length > MAX_AWARENESS) throw new Error(txLog('Anwesenheit zu groß'));
    const dec = decoding.createDecoder(update);
    const enc = encoding.createEncoder();
    const n = decoding.readVarUint(dec);
    const items = [];
    let room = MAX_IDS - conn.ids.size;   // so viele neue Einträge darf diese Verbindung noch anlegen
    for (let i = 0; i < n; i++) {
      const id = decoding.readVarUint(dec), clock = decoding.readVarUint(dec);
      let state = JSON.parse(decoding.readVarString(dec));
      // fremde Client-IDs (gehören einer anderen Verbindung) nicht anfassen
      let foreign = false;
      for (const [w, c] of d.conns) if (c !== conn && c.ids.has(id)) { foreign = true; break; }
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
    ws.on('error', () => ws.terminate());   // ungültige oder zu große Nachricht: nur diese Verbindung beenden, nicht den Server
    const d = await loadDoc(rel);
    if (ws.readyState !== 1) { if (!d.conns.size) unload(d); return; }   // inzwischen schon wieder getrennt
    clearTimeout(d.unloadTimer);
    const readonly = !canWrite(user);
    const conn = { user, ids: new Set(), readonly };
    // Sitzung und Rechte laufend prüfen: abgemeldet, deaktiviert, gelöscht oder zum Leser gemacht → sofort wirksam
    const relogin = tx('Bitte neu anmelden.');   // hier ist die Sprache des Benutzers noch bekannt
    let checkedAt = Date.now();
    const recheck = (force) => {
      if (!force && Date.now() - checkedAt < 5000) return true;
      checkedAt = Date.now();
      const now = auth.getUser(req);
      if (!now || now.id !== user.id) { control(ws, { type: 'error', message: relogin }); ws.close(4401, 'auth'); return false; }
      conn.user = now;
      // Schreibrecht entzogen → Verbindung neu aufbauen lassen, dabei gelten die neuen Rechte
      if (!canWrite(now) && !conn.readonly) { conn.readonly = true; ws.close(4000, 'rights'); return false; }
      return true;
    };
    d.conns.set(ws, conn);
    ws.binaryType = 'arraybuffer';

    // 1) Begrüßung (Epoche, Rechte), 2) Sync-Schritt 1, 3) aktuelle Anwesenheit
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
      // Getrennte Verbindungen (abgemeldet, Notiz jetzt privat oder gelöscht) können noch Nachrichten schicken, bis der
      // Browser das Schließen bestätigt – die zählen nicht mehr
      if (ws.readyState !== 1 || d.conns.get(ws) !== conn) return;
      try {
        const msg = new Uint8Array(data);
        const dec = decoding.createDecoder(msg);
        const type = decoding.readVarUint(dec);
        if (!recheck()) return;
        if (type === MSG_SYNC) {
          const out = encoding.createEncoder();
          encoding.writeVarUint(out, MSG_SYNC);
          if (conn.readonly) {
            // Leser dürfen nur lesen: nur Sync-Schritt 1 beantworten, Änderungen ignorieren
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
        console.error(txLog('Live-Nachricht fehlerhaft:'), e.message);
      }
    });

    // Verbindung lebendig halten (Proxys trennen sonst inaktive WebSockets)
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

  // ---------- Schnittstelle für die REST-API ----------
  return {
    handleUpgrade,
    // aktueller Text, falls die Notiz gerade live offen ist
    currentText(rel) { const d = docs.get(rel); return d ? d.ytext.toString() : null; },
    // nach Schreibzugriffen über die REST-API: Datei ins Live-Dokument übernehmen
    async fileChanged(rel) { const d = docs.get(rel); if (d) await pullFromDisk(d, true); },
    // vor dem Lesen/Ändern über die REST-API: offene Änderungen zuerst speichern
    async flush(rel) { const d = docs.get(rel); if (d && (d.saveTimer || d.saving)) await save(d); },
    async flushAll() { for (const d of docs.values()) if (d.saveTimer || d.saving) await save(d).catch(() => {}); },
    // Umbenennen/Verschieben (auch ganze Ordner)
    // allow(user): darf dieser Benutzer die Notiz am neuen Ort noch sehen? (z. B. nach „In Privat verschieben“)
    async renamed(from, to, allow) {
      for (const [rel, d] of [...docs]) {
        if (rel !== from && !rel.startsWith(from + '/')) continue;
        const next = to + rel.slice(from.length);
        docs.delete(rel);
        d.rel = next;
        docs.set(next, d);
        if (allow) {
          for (const [ws, c] of [...d.conns]) {
            if (allow(c.user)) continue;
            control(ws, { type: 'gone' });        // ohne neuen Pfad – der ist privat
            d.conns.delete(ws);
            ws.close(4003, 'gone');
          }
        }
        broadcastControl(d, { type: 'renamed', path: next });
      }
    },
    async deleted(rel) {
      for (const [r, d] of [...docs]) {
        if (r !== rel && !r.startsWith(rel + '/')) continue;
        clearTimeout(d.saveTimer);
        broadcastControl(d, { type: 'deleted' });
        docs.delete(r);
        d.conns.forEach((_, ws) => ws.close(4001, 'deleted'));
      }
    },
    stats() { return [...docs.values()].map(d => ({ path: d.rel, users: [...d.conns.values()].map(c => c.user.username) })); },
  };
};
