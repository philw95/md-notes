// Browser-Teil für das gemeinsame Live-Bearbeiten.
// Wird mit `npm run build` zu public/vendor/collab.js gebündelt.
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { CodemirrorBinding } from 'y-codemirror';

const MSG_SYNC = 0, MSG_AWARENESS = 1, MSG_CONTROL = 100;

// Verbindung zum Server für genau eine Notiz.
// Kümmert sich um Sync, Anwesenheit, Neuverbinden und Server-Neustarts (Epoche).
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
    this.unsynced = false; // lokale Änderungen, die der Server noch nicht bestätigt hat
    this._newDoc();
    this.connect();
  }

  _newDoc() {
    this.doc = new Y.Doc();
    this.text = this.doc.getText('md');
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    this.awareness.setLocalState({ user: this.user });
    this.doc.on('update', (update, origin) => {
      if (origin === this) return; // kam vom Server
      this.unsynced = true;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeUpdate(enc, update);
      this._send(encoding.toUint8Array(enc));
    });
    this.awareness.on('update', ({ added, updated, removed }, origin) => {
      if (origin === this) return;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_AWARENESS);
      encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(this.awareness, added.concat(updated, removed)));
      this._send(encoding.toUint8Array(enc));
    });
  }

  _send(data) { if (this.ws && this.ws.readyState === 1 && this.ready) this.ws.send(data); }

  connect() {
    if (this.closed) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/collab?path=${encodeURIComponent(this.path)}`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.ready = false;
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
      // Neu verbinden mit wachsender Wartezeit (max. 10 s)
      const wait = Math.min(10000, 500 * 2 ** this.retry++);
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
      if (msg.type === 'saved') this.unsynced = false;
      if (msg.type === 'renamed') this.path = msg.path;
      this.onControl(msg);
      return;
    }
    if (!this.ready) return;
    if (type === MSG_SYNC) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      const sub = syncProtocol.readSyncMessage(dec, enc, this.doc, this);
      if (encoding.length(enc) > 1) this.ws.send(encoding.toUint8Array(enc));
      if (sub === syncProtocol.messageYjsSyncStep2 && !this.synced) {
        this.synced = true;
        this.retry = 0;
        this.onStatus('online');
        if (this._pendingText !== undefined) {
          // nach Server-Neustart: eigene, noch nicht gespeicherte Änderungen wieder einspielen
          const local = this._pendingText;
          this._pendingText = undefined;
          this.onSynced(true, local);
        } else this.onSynced(false);
      }
    } else if (type === MSG_AWARENESS) {
      awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(dec), this);
    }
  }

  _hello(msg) {
    this.readonly = msg.readonly;
    if (this.epoch && this.epoch !== msg.epoch) {
      // Der Server hat das Dokument neu geladen (z. B. Neustart). Lokales Dokument verwerfen,
      // ungespeicherte Änderungen merken und nach dem Sync wieder anwenden.
      const local = this.text.toString();
      const hadUnsynced = this.unsynced;
      const oldAwareness = this.awareness.getLocalState();
      this.onReset();
      this.awareness.destroy();
      this.doc.destroy();
      this._newDoc();
      if (oldAwareness) this.awareness.setLocalState(oldAwareness);
      if (hadUnsynced) this._pendingText = local;
    }
    this.epoch = msg.epoch;
    this.ready = true;
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_SYNC);
    syncProtocol.writeSyncStep1(enc, this.doc);
    this.ws.send(encoding.toUint8Array(enc));
    // eigenen Stand gleich mitschicken (offline gemachte Änderungen)
    const enc2 = encoding.createEncoder();
    encoding.writeVarUint(enc2, MSG_SYNC);
    syncProtocol.writeSyncStep2(enc2, this.doc);
    this.ws.send(encoding.toUint8Array(enc2));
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

// Text minimal ändern (für das Wiedereinspielen und Wiederherstellen)
function applyText(ytext, next, origin) {
  const cur = ytext.toString();
  if (cur === next) return;
  let p = 0;
  const max = Math.min(cur.length, next.length);
  while (p < max && cur[p] === next[p]) p++;
  let s = 0;
  while (s < max - p && cur[cur.length - 1 - s] === next[next.length - 1 - s]) s++;
  ytext.doc.transact(() => {
    if (cur.length - p - s > 0) ytext.delete(p, cur.length - p - s);
    if (next.length - p - s > 0) ytext.insert(p, next.slice(p, next.length - s));
  }, origin);
}

window.YCollab = { Y, CollabSession, CodemirrorBinding, applyText };
