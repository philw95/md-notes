// Browser part for editing together live.
// Bundled into public/vendor/collab.js with `npm run build`.
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { CodemirrorBinding } from 'y-codemirror';

const MSG_SYNC = 0, MSG_AWARENESS = 1, MSG_CONTROL = 100;

// Connection to the server for exactly one note.
// Takes care of sync, presence, reconnecting and server restarts (epoch).
class CollabSession {
  constructor({ path, user, onStatus, onControl, onSynced, onReset }) {
    this.path = path;
    this.user = user;
    this.onStatus = onStatus || (() => {});
    this.onControl = onControl || (() => {});
    this.onSynced = onSynced || (() => {});
    this.onReset = onReset || (() => {});
    this.epoch = null;
    this.synced = false;
    this.closed = false;
    this.retry = 0;
    this.unsynced = false; // local changes the server has not saved yet
    this.sent = 0;         // sync messages sent over the current connection
    // For merging after a server restart: the text the server saved last and what was sent to it since then
    this.saved = '';
    this.marks = [];       // [number of messages sent, text]
    this._newDoc();
    this.connect();
  }

  _newDoc() {
    this.doc = new Y.Doc();
    this.text = this.doc.getText('md');
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    this.awareness.setLocalState({ user: this.user });
    this.doc.on('update', (update, origin) => {
      if (origin === this) return; // came from the server
      this.unsynced = true;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeUpdate(enc, update);
      if (!this._send(encoding.toUint8Array(enc))) return;
      const text = this.text.toString();
      this.marks.push([this.sent, text]);
      while (this.marks.length > 100 || (this.marks.length > 1 && this.marks.length * text.length > 5e6)) this.marks.shift();
    });
    this.awareness.on('update', ({ added, updated, removed }, origin) => {
      if (origin === this) return;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_AWARENESS);
      encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(this.awareness, added.concat(updated, removed)));
      this._send(encoding.toUint8Array(enc));
    });
  }

  _send(data) { if (!this.ws || this.ws.readyState !== 1 || !this.ready) return false; this._out(data); return true; }
  _out(data) { if (data[0] === MSG_SYNC) this.sent++; this.ws.send(data); }

  connect() {
    if (this.closed) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/collab?path=${encodeURIComponent(this.path)}`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.ready = false;
    this.sent = 0;
    this.onStatus('connecting');
    ws.onmessage = ev => this._onMessage(new Uint8Array(ev.data));
    ws.onclose = ev => {
      if (this.ws !== ws) return;
      this.ready = false;
      this.synced = false;
      if (this.closed) return;
      if (ev.code === 4001) { this.onControl({ type: 'deleted' }); return; }
      if (ev.code === 4004) { this.onStatus('error'); return; }
      this.onStatus('offline');
      // Reconnect with increasing waiting time (max. 10 s) – not all browsers at the same moment
      const wait = Math.min(10000, 500 * 2 ** this.retry++) * (0.7 + Math.random() * 0.3);
      this.reconnectTimer = setTimeout(() => this.connect(), wait);
    };
    ws.onerror = () => {};
  }

  _onMessage(data) {
    const dec = decoding.createDecoder(data);
    const type = decoding.readVarUint(dec);
    if (type === MSG_CONTROL) {
      const msg = JSON.parse(decoding.readVarString(dec));
      if (msg.type === 'hello') return this._hello(msg);
      if (msg.type === 'saved') this._saved(msg.received ?? this.sent);
      if (msg.type === 'renamed') this.path = msg.path;
      this.onControl(msg);
      return;
    }
    if (!this.ready) return;
    if (type === MSG_SYNC) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      const sub = syncProtocol.readSyncMessage(dec, enc, this.doc, this);
      if (encoding.length(enc) > 1) this._out(encoding.toUint8Array(enc));
      if (sub === syncProtocol.messageYjsSyncStep2 && !this.synced) {
        this.synced = true;
        this.retry = 0;
        this.onStatus('online');
        const pending = this._pending, server = this.text.toString();
        this._pending = null;
        if (!pending) { if (!this.unsynced) this.saved = server; this.onSynced(null); }
        else {
          // After a server restart: apply our own unsaved changes again, without losing what others have written since.
          // local: text of the editor, if something was typed until now. Returns false if everything was already there.
          this.saved = server;
          this.unsynced = false;
          this.onSynced((origin, local = pending.local) => {
            const list = merge(pending.sent.includes(server) ? server : pending.saved, local, server);
            applyChanges(this.text, list, origin);
            return list.length > 0;
          });
        }
        if (this.unsynced) this.flush();   // the answer says whether everything has arrived
      }
    } else if (type === MSG_AWARENESS) {
      awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(dec), this);
    }
  }

  // The server has saved everything up to this number of messages. Changes sent since then follow with the next “saved”.
  _saved(received) {
    if (received >= this.sent) { this.unsynced = false; this.saved = this.text.toString(); this.marks = []; return; }
    while (this.marks.length && this.marks[0][0] <= received) this.saved = this.marks.shift()[1];
  }

  _hello(msg) {
    this.readonly = msg.readonly;
    if (this.epoch && this.epoch !== msg.epoch) {
      // The server has reloaded the document (e.g. restart). Discard the local document,
      // remember unsaved changes and apply them again after the sync.
      const local = this.text.toString();
      const hadUnsynced = this.unsynced;
      const oldAwareness = this.awareness.getLocalState();
      this.onReset();
      this.awareness.destroy();
      this.doc.destroy();
      this._newDoc();
      this.awareness.setLocalState(oldAwareness);
      // disconnected again before the changes could be applied: keep the earlier ones
      if (hadUnsynced) this._pending ||= { saved: this.saved, sent: this.marks.map(m => m[1]), local };
    }
    this.marks = [];   // the numbers only apply to one connection
    this.epoch = msg.epoch;
    this.ready = true;
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_SYNC);
    syncProtocol.writeSyncStep1(enc, this.doc);
    this._out(encoding.toUint8Array(enc));
    // send our own state right away (changes made offline)
    const enc2 = encoding.createEncoder();
    encoding.writeVarUint(enc2, MSG_SYNC);
    syncProtocol.writeSyncStep2(enc2, this.doc);
    this._out(encoding.toUint8Array(enc2));
    if (this.awareness.getLocalState()) {
      const enc3 = encoding.createEncoder();
      encoding.writeVarUint(enc3, MSG_AWARENESS);
      encoding.writeVarUint8Array(enc3, awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID]));
      this.ws.send(encoding.toUint8Array(enc3));
    }
  }

  flush() {
    if (!this.ws || this.ws.readyState !== 1) return false;
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_CONTROL);
    encoding.writeVarString(enc, JSON.stringify({ type: 'flush' }));
    this.ws.send(encoding.toUint8Array(enc));
    return true;
  }

  // The note is closed although changes are not sent yet: keep the connection in the background until the server has saved them.
  // done(ok, text): ok is false if the note no longer exists
  finishInBackground(done) {
    const text = this.text.toString();
    const end = ok => { if (this.closed) return; this.destroy(); done(ok, text); };
    this.awareness.setLocalState(null);
    this.onStatus = st => { if (st === 'error') end(false); };
    this.onReset = () => {};
    this.onSynced = restore => { if (restore && !restore('restore')) end(true); };
    this.onControl = msg => {
      if (msg.type === 'saved' && !this.unsynced) end(true);
      else if (msg.type === 'deleted' || msg.type === 'gone') end(false);
    };
    if (this.ws.readyState > 1) { clearTimeout(this.reconnectTimer); this.connect(); }   // try right away
  }

  get online() { return !!(this.ws && this.ws.readyState === 1 && this.synced); }

  destroy() {
    this.closed = true;
    clearTimeout(this.reconnectTimer);
    try { awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], 'local'); } catch {}
    try { this.ws && this.ws.close(1000); } catch {}
    this.awareness.destroy();
    this.doc.destroy();
  }
}

// ---------- Merging line by line (after a server restart) ----------
// Changed places from a to b: [from, to, new lines], from/to are line numbers in a
function changedLines(a, b) {
  let s = 0, ea = a.length, eb = b.length;
  while (s < ea && s < eb && a[s] === b[s]) s++;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const n = ea - s, m = eb - s;
  if (!n && !m) return [];
  if (!n || !m || n * m > 4e6) return [[s, ea, b.slice(s, eb)]];
  const len = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));   // longest common subsequence
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) len[i][j] = a[s + i] === b[s + j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const out = [];
  for (let i = 0, j = 0; i < n || j < m;) {
    if (i < n && j < m && a[s + i] === b[s + j]) { i++; j++; continue; }
    const i0 = i, j0 = j;
    while ((i < n || j < m) && !(i < n && j < m && a[s + i] === b[s + j])) { if (j >= m || (i < n && len[i + 1][j] >= len[i][j + 1])) i++; else j++; }
    out.push([s + i0, s + i, b.slice(s + j0, s + j)]);
  }
  return out;
}
// Applies the changes base → mine to “theirs”. If both changed the same place differently, both versions are kept one below the other.
// Returns [line from, line to, new lines] in “theirs”.
function merge(base, mine, theirs) {
  const b = base.split('\n'), out = [];
  let moved = 0;   // by how many lines everything after a place is shifted in “theirs”
  const their = changedLines(b, theirs.split('\n')).map(([from, to, lines]) => {
    const at = from + moved;
    moved += lines.length - (to - from);
    return { from, to, lines, at, moved };
  });
  for (const [from, to, lines] of changedLines(b, mine.split('\n'))) {
    const hit = their.filter(t => (t.from < to && from < t.to) || (t.from === from && t.to === to));
    if (!hit.length) {
      const d = their.reduce((n, t) => (t.to <= from ? t.moved : n), 0);
      out.push([from + d, to + d, lines]);
      continue;
    }
    const last = hit[hit.length - 1], m = lines.join('\n'), t = last.lines.join('\n');
    const same = hit.length === 1 && last.from === from && last.to === to, more = same ? extent(t, m) : 0;
    if (more === 2) continue;                                                             // already there
    if (more === 1) { out.push([last.at, last.at + last.lines.length, lines]); continue; }   // the same change, continued
    const fresh = lines.filter(l => l.trim() && !b.slice(from, to).includes(l) && !last.lines.includes(l));
    const end = last.at + last.lines.length;
    if (fresh.length) out.push([end, end, fresh]);
  }
  return out;
}
// 2: b is contained in a (nothing new) · 1: b is a with something inserted in one place · 0: different
function extent(a, b) {
  let p = 0, s = 0;
  const max = Math.min(a.length, b.length);
  while (p < max && a[p] === b[p]) p++;
  while (s < max - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  return p + s === b.length ? 2 : p + s === a.length ? 1 : 0;
}
function applyChanges(ytext, changes, origin) {
  const cur = ytext.toString(), lines = cur.split('\n'), start = [0];
  for (const l of lines) start.push(start[start.length - 1] + l.length + 1);
  ytext.doc.transact(() => {
    for (const [from, to, add] of [...changes].reverse()) {   // from the end, so that the positions before it stay valid
      let a = start[from], e = start[to], text = add.map(l => l + '\n').join('');
      if (to >= lines.length) {   // the last line has no line break after it
        e = cur.length; text = text.slice(0, -1);
        if (from >= lines.length) { a = e; text = '\n' + text; } else if (!add.length && a > 0) a--;
      }
      // Within the lines, only replace what really differs
      const old = cur.slice(a, e);
      let p = 0, s = 0;
      while (p < old.length && p < text.length && old[p] === text[p]) p++;
      while (s < old.length - p && s < text.length - p && old[old.length - 1 - s] === text[text.length - 1 - s]) s++;
      if (old.length - p - s > 0) ytext.delete(a + p, old.length - p - s);
      if (text.length - p - s > 0) ytext.insert(a + p, text.slice(p, text.length - s));
    }
  }, origin);
}

window.YCollab = { Y, CollabSession, CodemirrorBinding, merge, applyChanges };
