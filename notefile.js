// MD Notes – reads and writes the text of notes. The files may also come from elsewhere (copied, synced, git pull).
// The app only works with \n. With the \r\n of Windows files, positions in the text would be off by one more with every line,
// and changes would end up in the wrong place. The file itself keeps its line endings.
'use strict';
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const TMP_RE = /\.[0-9a-f]{8}\.tmp$/;   // files that are being written right now
const tmpName = abs => `${abs}.${crypto.randomBytes(4).toString('hex')}.tmp`;
const eolOf = raw => (raw.includes('\r\n') ? '\r\n' : '\n');
const toLf = raw => (raw.includes('\r') ? raw.replace(/\r\n?/g, '\n') : raw);

function decode(buf) {
  let raw = buf.toString('utf8');
  // Invalid UTF-8 (old Windows files): otherwise every umlaut would be replaced and lost for good with the next save
  if (raw.includes('\uFFFD')) try { new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { raw = new TextDecoder('windows-1252').decode(buf); }
  if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1);
  return raw;
}
async function read(abs) {
  const raw = decode(await fsp.readFile(abs));
  return { text: toLf(raw), eol: eolOf(raw) };
}
const readText = async abs => (await read(abs)).text;

// Write to a temporary file first: nobody ever sees half a file, and if the disk is full, the old one is kept
async function replace(abs, data, options) {
  const tmp = tmpName(abs);
  try { await fsp.writeFile(tmp, data, options); await fsp.rename(tmp, abs); }
  catch (e) { await fsp.unlink(tmp).catch(() => {}); throw e; }
}
// eol: line endings. Without it, those of the previous file are kept
async function write(abs, text, eol) {
  if (!eol) eol = await fsp.readFile(abs).then(b => eolOf(b.toString('latin1')), () => '\n');
  await fsp.mkdir(path.dirname(abs), { recursive: true });
  text = toLf(text);
  await replace(abs, eol === '\n' ? text : text.replace(/\n/g, eol));
}

module.exports = { read, readText, write, replace, toLf, TMP_RE };
