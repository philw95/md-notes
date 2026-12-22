// Ordner als ZIP-Archiv streamen – ohne Zusatzpakete (nur zlib).
// Dateien werden nacheinander gelesen, komprimiert und direkt in die Antwort geschrieben,
// es liegt also nie das ganze Archiv im Speicher.
'use strict';
const fsp = require('fs/promises');
const path = require('path');
const zlib = require('zlib');
const { tx } = require('./i18n');

const SKIP = new Set(['.git', 'node_modules', '.trash', '.DS_Store']);
// Bereits komprimierte Formate werden nur gespeichert (schneller, kaum größer)
const STORE = /\.(png|jpe?g|gif|webp|avif|zip|gz|tgz|7z|rar|mp3|mp4|m4a|mov|webm|pdf|docx|xlsx|pptx|woff2?)$/i;
const LIMIT = 0xFFFFFFFF; // ohne ZIP64: bis 4 GB

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function dosTime(d) {
  const t = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF;
  const y = Math.max(1980, d.getFullYear());
  const dt = (((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF;
  return { t, dt };
}

// Alle Einträge (Ordner + Dateien) unterhalb von dir, relativ zu base, sortiert
async function collect(dir, base, out = []) {
  const entries = (await fsp.readdir(dir, { withFileTypes: true }))
    .filter(e => !SKIP.has(e.name) && !e.name.startsWith('.') && !e.isSymbolicLink())
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  for (const e of entries) {
    const abs = path.join(dir, e.name);
    const rel = path.relative(base, abs).split(path.sep).join('/');
    if (e.isDirectory()) { out.push({ abs, rel: rel + '/', dir: true }); await collect(abs, base, out); }
    else if (e.isFile()) out.push({ abs, rel, dir: false });
  }
  return out;
}

const write = (res, buf) => new Promise((resolve, reject) => {
  if (res.destroyed) return reject(new Error(tx('Verbindung abgebrochen')));
  if (res.write(buf)) resolve(); else { res.once('drain', resolve); res.once('close', () => reject(new Error(tx('Verbindung abgebrochen')))); }
});

// Schreibt das Archiv von rootAbs nach res. prefix = Ordnername im Archiv (z. B. "Projekte/")
async function streamZip(rootAbs, res, prefix = '') {
  const items = await collect(rootAbs, rootAbs);
  const central = [];
  let offset = 0, count = 0;
  for (const it of [{ rel: '', dir: true, root: true }, ...items]) {
    if (it.root && !prefix) continue;
    const name = Buffer.from(prefix + it.rel, 'utf8');
    let data = Buffer.alloc(0), comp = data, method = 0, crc = 0, mtime = new Date();
    if (!it.dir) {
      const st = await fsp.stat(it.abs).catch(() => null);
      if (!st) continue; // inzwischen gelöscht
      mtime = st.mtime;
      data = await fsp.readFile(it.abs);
      crc = crc32(data);
      if (!STORE.test(it.rel) && data.length > 64) {
        const d = zlib.deflateRawSync(data, { level: 6 });
        if (d.length < data.length) { comp = d; method = 8; } else comp = data;
      } else comp = data;
    }
    if (offset + comp.length + 30 + name.length > LIMIT) throw new Error(tx('Der Ordner ist zu groß für ein ZIP-Archiv (über 4 GB).'));
    const { t, dt } = dosTime(mtime);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);            // benötigte Version
    local.writeUInt16LE(0x0800, 6);        // Bit 11: Namen in UTF-8 (Umlaute!)
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(t, 10); local.writeUInt16LE(dt, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    await write(res, Buffer.concat([local, name]));
    if (comp.length) await write(res, comp);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(0x031E, 4);          // erstellt mit: Unix, Version 3.0
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(method, 10);
    cen.writeUInt16LE(t, 12); cen.writeUInt16LE(dt, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(name.length, 28);
    // Unix-Rechte im oberen Teil der externen Attribute, MS-DOS-Ordnerbit unten
    cen.writeUInt32LE(((it.dir ? 0o40755 : 0o100644) << 16 | (it.dir ? 0x10 : 0)) >>> 0, 38);
    cen.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([cen, name]));
    offset += 30 + name.length + comp.length;
    count++;
  }
  if (count > 0xFFFF) throw new Error(tx('Zu viele Dateien für ein ZIP-Archiv (über 65.535).'));
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  await write(res, Buffer.concat([cd, end]));
  return { files: items.filter(i => !i.dir).length };
}

module.exports = { streamZip };
