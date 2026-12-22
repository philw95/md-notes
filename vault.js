// MD Notes – encrypts the 2FA keys in users.json and the SSO secret in settings.json (AES-256-GCM). Node built-ins only.
// The key for this comes from the environment variable SECRET_KEY, so it is NOT in the data folder.
// Whoever only gets hold of data/ or a backup of it can't do anything with the stored 2FA keys.
'use strict';
const fs = require('fs');
const crypto = require('crypto');
const { tx } = require('./i18n');

const PREFIX = 'enc1:';
const MIN = 32;   // characters
const HOWTO = "openssl rand -base64 60 | tr -d '\\n'";
class VaultError extends Error {}

const derive = (raw, info) => Buffer.from(crypto.hkdfSync('sha256', Buffer.from(raw, 'utf8'), Buffer.from('md-notes'), Buffer.from(info), 32));
function makeKey(raw, where) {
  // openssl wraps long output, and in Compose lists quotation marks stay part of the value – neither may change anything
  raw = String(raw).replace(/\s+/g, '').replace(/^(["'])(.*)\1$/, '$2');
  if (raw.length < MIN || new Set(raw).size < 12) throw new VaultError(tx`The key from ${where} is too short or too simple (at least ${MIN} random characters).\n  Create a new one with:  ${HOWTO}`);
  // id: tells which key an entry was encrypted with (reveals nothing about it)
  return { key: derive(raw, 'totp-secret-encryption'), id: derive(raw, 'key-id').toString('hex').slice(0, 12), mac: derive(raw, 'mac') };
}
// SECRET_KEY, or SECRET_KEY_FILE for Docker secrets
function readKey(env, name) {
  if ((env[name] || '').trim()) return makeKey(env[name], name);
  const file = env[name + '_FILE'];
  if (!file) return null;
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (e) { throw new VaultError(tx`The key file ${file} (${name}_FILE) can’t be read (${e.code}).`); }
  return makeKey(raw, file);
}

// required: don't start without a key · hasEncrypted: there are already encrypted entries
function open({ env, required, hasEncrypted }) {
  const cur = readKey(env, 'SECRET_KEY'), old = readKey(env, 'SECRET_KEY_OLD');
  if (!cur && (required || hasEncrypted)) {
    throw new VaultError(hasEncrypted
      ? tx('SECRET_KEY is missing, but there is already data encrypted with it (2FA or SSO access).\n  Enter the PREVIOUS key again (e.g. from your password manager) – the data can’t be read with a new one.\n  If it is lost: README, “Secret key”.')
      : tx`SECRET_KEY is missing. It is used to encrypt the users’ 2FA keys.\n  1. Create a key:  ${HOWTO}\n  2. Enter it in the .env file next to docker-compose.yml:  SECRET_KEY=<Key>\n     and in docker-compose.yml under “environment”:  - SECRET_KEY=\${SECRET_KEY}\n  3. Also keep the key in a safe place (e.g. your password manager), then restart.`);
  }
  const keys = [cur, old].filter(Boolean);
  return {
    ready: !!cur,
    isSealed: v => typeof v === 'string' && v.startsWith(PREFIX),
    isCurrent: v => !!cur && typeof v === 'string' && v.startsWith(PREFIX + cur.id + ':'),
    // Marker that only this server can create (e.g. for known devices)
    mac: text => crypto.createHmac('sha256', cur.mac).update(text).digest('base64url'),
    // context (user ID) is protected too: an entry can't be copied into another account
    seal(plain, context) {
      if (!cur) throw new VaultError(tx('No key'));
      const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', cur.key, iv);
      c.setAAD(Buffer.from('totp:' + context));
      const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
      return `${PREFIX}${cur.id}:${Buffer.concat([iv, c.getAuthTag(), data]).toString('base64url')}`;
    },
    unseal(v, context) {
      const [id, body] = String(v).slice(PREFIX.length).split(':');
      const k = keys.find(x => x.id === id);
      if (!k) throw new VaultError(tx('Encrypted with a different key'));
      const b = Buffer.from(body || '', 'base64url');
      const d = crypto.createDecipheriv('aes-256-gcm', k.key, b.subarray(0, 12), { authTagLength: 16 });
      d.setAAD(Buffer.from('totp:' + context)); d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    },
  };
}
module.exports = { open, VaultError };
