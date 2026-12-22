// MD Notes – Zwei-Faktor-Codes (TOTP nach RFC 6238) und Wiederherstellungscodes. Nur Node-Bordmittel.
'use strict';
const crypto = require('crypto');
const { tx } = require('./i18n');

const STEP = 30;       // Sekunden je Code
const WINDOW = 1;      // ein Code davor/danach gilt auch (Uhren laufen nie ganz gleich)
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32(buf) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
    value &= (1 << bits) - 1;
  }
  if (bits) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function unbase32(str) {
  let bits = 0, value = 0; const out = [];
  for (const ch of String(str).toUpperCase().replace(/[\s=-]/g, '')) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error(tx('Ungültiger Schlüssel'));
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
    value &= (1 << bits) - 1;
  }
  return Buffer.from(out);
}

function codeAt(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', unbase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Prüft einen Code. Liefert den Zeitschritt oder null. Schritte bis einschließlich „last“ sind verbraucht:
// Ein mitgelesener Code lässt sich so kein zweites Mal benutzen.
function verify(secret, code, last = 0, now = Date.now(), window = WINDOW) {
  if (!/^\d{6}$/.test(code)) return null;
  const cur = Math.floor(now / 1000 / STEP);
  let hit = null;
  for (let s = cur - window; s <= cur + window; s++) if (same(codeAt(secret, s), code) && s > last && hit === null) hit = s;
  return hit;
}
// Wie weit geht die Uhr des Handys falsch? (nur für einen verständlichen Hinweis beim Einrichten, max. ±15 Minuten)
function drift(secret, code, now = Date.now()) {
  const s = verify(secret, code, 0, now, 30);
  return s === null ? null : (s - Math.floor(now / 1000 / STEP)) * STEP;
}

const newSecret = () => base32(crypto.randomBytes(20));
const uri = (secret, account, issuer) => `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`
  + `?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP}`;

// ---------- Wiederherstellungscodes: je einmal gültig, gespeichert wird nur ihr Hash ----------
const REC = 'abcdefghjkmnpqrstuvwxyz23456789';   // ohne leicht verwechselbare Zeichen (i, l, o, 0, 1)
const cleanRec = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const hashRec = s => crypto.createHash('sha256').update('mdn-recovery:' + cleanRec(s)).digest('hex');
function newRecovery(n = 10) {
  const codes = Array.from({ length: n }, () => {
    const c = Array.from({ length: 12 }, () => REC[crypto.randomInt(REC.length)]).join('');
    return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
  });
  return { codes, hashes: codes.map(hashRec) };
}
const looksLikeRecovery = s => cleanRec(s).length === 12;

module.exports = { verify, drift, newSecret, uri, newRecovery, hashRec, looksLikeRecovery, codeAt, base32, unbase32, STEP };
