// MD Notes – verschlüsselt die 2FA-Schlüssel in users.json und das SSO-Secret in settings.json (AES-256-GCM). Nur Node-Bordmittel.
// Der Schlüssel dafür kommt aus der Umgebungsvariable SECRET_KEY, liegt also NICHT im Daten-Ordner.
// Wer nur an data/ oder ein Backup davon kommt, kann mit den gespeicherten 2FA-Schlüsseln dann nichts anfangen.
'use strict';
const fs = require('fs');
const crypto = require('crypto');
const { tx } = require('./i18n');

const PREFIX = 'enc1:';
const MIN = 32;   // Zeichen
const HOWTO = "openssl rand -base64 60 | tr -d '\\n'";
class VaultError extends Error {}

const derive = (raw, info) => Buffer.from(crypto.hkdfSync('sha256', Buffer.from(raw, 'utf8'), Buffer.from('md-notes'), Buffer.from(info), 32));
function makeKey(raw, where) {
  // openssl bricht lange Ausgaben um, und in Compose-Listen bleiben Anführungszeichen Teil des Werts – beides darf nichts ändern
  raw = String(raw).replace(/\s+/g, '').replace(/^(["'])(.*)\1$/, '$2');
  if (raw.length < MIN || new Set(raw).size < 12) throw new VaultError(tx`Der Schlüssel aus ${where} ist zu kurz oder zu einfach (mindestens ${MIN} zufällige Zeichen).\n  Neuen erzeugen mit:  ${HOWTO}`);
  // id: daran erkennt man, mit welchem Schlüssel ein Eintrag verschlüsselt wurde (verrät nichts über ihn)
  return { key: derive(raw, 'totp-secret-encryption'), id: derive(raw, 'key-id').toString('hex').slice(0, 12), mac: derive(raw, 'mac') };
}
// SECRET_KEY, oder SECRET_KEY_FILE für Docker Secrets
function readKey(env, name) {
  if ((env[name] || '').trim()) return makeKey(env[name], name);
  const file = env[name + '_FILE'];
  if (!file) return null;
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (e) { throw new VaultError(tx`Die Schlüsseldatei ${file} (${name}_FILE) ist nicht lesbar (${e.code}).`); }
  return makeKey(raw, file);
}

// required: ohne Schlüssel nicht starten · hasEncrypted: Es gibt schon verschlüsselte Einträge
function open({ env, required, hasEncrypted }) {
  const cur = readKey(env, 'SECRET_KEY'), old = readKey(env, 'SECRET_KEY_OLD');
  if (!cur && (required || hasEncrypted)) {
    throw new VaultError(hasEncrypted
      ? tx('SECRET_KEY fehlt, aber es gibt schon damit verschlüsselte Daten (2FA oder SSO-Zugang).\n  Trag den BISHERIGEN Schlüssel wieder ein (z. B. aus dem Passwortmanager) – mit einem neuen lassen sie sich nicht lesen.\n  Ist er verloren: README, „Geheimer Schlüssel“.')
      : tx`SECRET_KEY fehlt. Damit werden die 2FA-Schlüssel der Benutzer verschlüsselt.\n  1. Schlüssel erzeugen:  ${HOWTO}\n  2. In der Datei .env neben docker-compose.yml eintragen:  SECRET_KEY=<Schlüssel>\n     und in docker-compose.yml unter „environment“:  - SECRET_KEY=\${SECRET_KEY}\n  3. Den Schlüssel zusätzlich sicher aufbewahren (z. B. im Passwortmanager), dann neu starten.`);
  }
  const keys = [cur, old].filter(Boolean);
  return {
    ready: !!cur,
    isSealed: v => typeof v === 'string' && v.startsWith(PREFIX),
    isCurrent: v => !!cur && typeof v === 'string' && v.startsWith(PREFIX + cur.id + ':'),
    // Merkmal, das nur dieser Server erzeugen kann (z. B. für bekannte Geräte)
    mac: text => crypto.createHmac('sha256', cur.mac).update(text).digest('base64url'),
    // context (Benutzer-ID) wird mitgesichert: Ein Eintrag lässt sich nicht in ein anderes Konto kopieren
    seal(plain, context) {
      if (!cur) throw new VaultError(tx('Kein Schlüssel'));
      const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', cur.key, iv);
      c.setAAD(Buffer.from('totp:' + context));
      const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
      return `${PREFIX}${cur.id}:${Buffer.concat([iv, c.getAuthTag(), data]).toString('base64url')}`;
    },
    unseal(v, context) {
      const [id, body] = String(v).slice(PREFIX.length).split(':');
      const k = keys.find(x => x.id === id);
      if (!k) throw new VaultError(tx('Mit einem anderen Schlüssel verschlüsselt'));
      const b = Buffer.from(body || '', 'base64url');
      const d = crypto.createDecipheriv('aes-256-gcm', k.key, b.subarray(0, 12), { authTagLength: 16 });
      d.setAAD(Buffer.from('totp:' + context)); d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    },
  };
}
module.exports = { open, VaultError };
