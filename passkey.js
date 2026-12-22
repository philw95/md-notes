// MD Notes – Passkeys (WebAuthn): prüft, was der Browser beim Anlegen und beim Anmelden liefert. Nur Node-Bordmittel.
// Verlangt immer die Bestätigung am Gerät (Fingerabdruck, Gesicht oder PIN) – ein Passkey zählt darum als zwei Faktoren.
'use strict';
const crypto = require('crypto');
const { tx } = require('./i18n');

class PasskeyError extends Error {}
const bad = why => new PasskeyError(tx`Der Passkey konnte nicht geprüft werden (${why}).`);
const sha256 = b => crypto.createHash('sha256').update(b).digest();

function bytes(v, what) {
  if (typeof v !== 'string' || !v || v.length > 20000 || !/^[A-Za-z0-9_-]+$/.test(v)) throw bad(what);
  return Buffer.from(v, 'base64url');
}

// ---------- CBOR: nur der Teil, den WebAuthn benutzt (feste Längen, keine Kommazahlen) ----------
function cbor(buf, pos = 0, depth = 0) {
  if (depth > 8 || pos >= buf.length) throw bad('CBOR');
  const major = buf[pos] >> 5, info = buf[pos] & 31;
  pos++;
  let n = info;
  if (info >= 24) {
    const size = { 24: 1, 25: 2, 26: 4 }[info];
    if (!size || pos + size > buf.length) throw bad('CBOR');
    n = buf.readUIntBE(pos, size); pos += size;
  }
  if (major === 0) return [n, pos];
  if (major === 1) return [-1 - n, pos];
  if (major === 2 || major === 3) {
    if (pos + n > buf.length) throw bad('CBOR');
    const part = buf.subarray(pos, pos + n);
    return [major === 2 ? part : part.toString('utf8'), pos + n];
  }
  if (major === 4 || major === 5) {
    if (n > 100) throw bad('CBOR');
    const list = [], map = new Map();
    for (let i = 0; i < n; i++) {
      let k, v;
      if (major === 5) [k, pos] = cbor(buf, pos, depth + 1);
      [v, pos] = cbor(buf, pos, depth + 1);
      if (major === 5) map.set(k, v); else list.push(v);
    }
    return [major === 5 ? map : list, pos];
  }
  if (major === 7 && info >= 20 && info <= 22) return [{ 20: false, 21: true, 22: null }[info], pos];
  throw bad('CBOR');
}

// ---------- Schlüssel ----------
const ALGS = [-7, -8, -257];   // ES256, Ed25519, RS256

// Öffentlicher Schlüssel im COSE-Format → Node-Schlüssel. Node prüft dabei, ob er gültig ist (z. B. Punkt auf der Kurve).
function publicKey(cose) {
  if (!(cose instanceof Map)) throw bad(tx('Schlüssel'));
  const kty = cose.get(1), alg = cose.get(3);
  const part = i => { const v = cose.get(i); if (!Buffer.isBuffer(v) || v.length > 1024) throw bad(tx('Schlüssel')); return v.toString('base64url'); };
  let jwk;
  if (alg === -7 && kty === 2 && cose.get(-1) === 1) jwk = { kty: 'EC', crv: 'P-256', x: part(-2), y: part(-3) };
  else if (alg === -8 && kty === 1 && cose.get(-1) === 6) jwk = { kty: 'OKP', crv: 'Ed25519', x: part(-2) };
  else if (alg === -257 && kty === 3) jwk = { kty: 'RSA', n: part(-1), e: part(-2) };
  else throw bad(tx('Schlüsselart wird nicht unterstützt'));
  let key;
  try { key = crypto.createPublicKey({ key: jwk, format: 'jwk' }); } catch { throw bad(tx('Schlüssel')); }
  if (jwk.kty === 'RSA' && key.asymmetricKeyDetails.modulusLength < 2048) throw bad(tx('Schlüssel zu kurz'));
  return { alg, key: key.export({ type: 'spki', format: 'der' }).toString('base64url') };
}

// ---------- Gemeinsame Prüfungen ----------
function authData(buf, rpId) {
  if (buf.length < 37) throw bad(tx('Gerätedaten'));
  if (!crypto.timingSafeEqual(buf.subarray(0, 32), sha256(rpId))) throw bad(tx('falsche Adresse'));
  const flags = buf[32];
  if (!(flags & 1)) throw bad(tx('nicht bestätigt'));
  if (!(flags & 4)) throw new PasskeyError(tx('Dein Gerät hat dich nicht überprüft. Richte dort eine Displaysperre, PIN, Fingerabdruck oder Gesichtserkennung ein.'));
  return { count: buf.readUInt32BE(33), synced: !!(flags & 16), hasKey: !!(flags & 64) };
}
// challenge(wert) wirft, wenn die Aufgabe nicht vom Server stammt, abgelaufen oder verbraucht ist
function clientData(raw, type, rpId, origins, challenge) {
  let c;
  try { c = JSON.parse(raw.toString('utf8')); } catch { throw bad(tx('Browserdaten')); }
  if (!c || c.type !== type || typeof c.challenge !== 'string' || c.crossOrigin === true) throw bad(tx('Browserdaten'));
  // Adresse genau vergleichen: Der Browser würde einen Passkey auch auf Unterdomains benutzen
  let host = '';
  try { host = new URL(c.origin).hostname; } catch {}
  if (host !== rpId || !origins.includes(c.origin)) throw new PasskeyError(tx`Dieser Passkey gilt nur unter ${origins[0]}.`);
  challenge(c.challenge);
  return c.origin;
}

// Neuer Passkey. Eine Herstellerbescheinigung wird weder verlangt noch ausgewertet (attestation: none).
function verifyRegistration(cred, { rpId, origins, challenge }) {
  if (!cred || typeof cred !== 'object') throw bad(tx('Daten fehlen'));
  const origin = clientData(bytes(cred.clientDataJSON, tx('Browserdaten')), 'webauthn.create', rpId, origins, challenge);
  const [att] = cbor(bytes(cred.attestationObject, tx('Gerätedaten')));
  const data = att instanceof Map && att.get('authData');
  if (!Buffer.isBuffer(data)) throw bad(tx('Gerätedaten'));
  const info = authData(data, rpId);
  if (!info.hasKey || data.length < 55) throw bad(tx('Schlüssel fehlt'));
  const len = data.readUInt16BE(53), id = data.subarray(55, 55 + len);
  if (!len || len > 1023 || id.length !== len) throw bad(tx('Kennung'));
  const [cose] = cbor(data, 55 + len);
  const transports = (Array.isArray(cred.transports) ? cred.transports : []).filter(t => ['usb', 'nfc', 'ble', 'internal', 'hybrid', 'smart-card'].includes(t)).slice(0, 6);
  return { id: id.toString('base64url'), ...publicKey(cose), count: info.count, synced: info.synced, rpId, origin, transports };
}

// Anmeldung oder Bestätigung mit einem gespeicherten Passkey. Liefert den neuen Zählerstand.
function verifyAssertion(cred, stored, { origins, challenge }) {
  const raw = bytes(cred.clientDataJSON, tx('Browserdaten')), data = bytes(cred.authenticatorData, tx('Gerätedaten'));
  clientData(raw, 'webauthn.get', stored.rpId, origins, challenge);
  const info = authData(data, stored.rpId);
  const key = crypto.createPublicKey({ key: Buffer.from(stored.key, 'base64url'), type: 'spki', format: 'der' });
  let ok = false;
  try { ok = crypto.verify(stored.alg === -8 ? null : 'sha256', Buffer.concat([data, sha256(raw)]), key, bytes(cred.signature, tx('Signatur'))); } catch {}
  if (!ok) throw bad(tx('Signatur'));
  // Manche Sicherheitsschlüssel zählen mit. Steht der Zähler still oder läuft er zurück, gibt es vermutlich eine Kopie.
  if ((info.count || stored.count) && info.count <= stored.count) throw bad(tx('Zähler – möglicherweise wurde der Schlüssel kopiert'));
  return { count: info.count, synced: info.synced };
}

module.exports = { verifyRegistration, verifyAssertion, PasskeyError, ALGS };
