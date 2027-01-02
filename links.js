// MD Notes – finds out where links between notes lead and keeps them intact when files are renamed or moved.
// Here, only texts and lists of paths go in and out. Files are read and written by server.js.
'use strict';

const stripMd = p => p.replace(/\.md$/i, '');
const dirOf = p => p.slice(0, Math.max(0, p.lastIndexOf('/')));
const nameOf = p => p.slice(p.lastIndexOf('/') + 1);
const decode = s => { try { return decodeURIComponent(s); } catch { return s; } };
function normalize(p) {
  const out = [];
  for (const part of p.split('/')) { if (part === '..') out.pop(); else if (part && part !== '.') out.push(part); }
  return out.join('/');
}
function relative(dir, to) {
  const a = dir ? dir.split('/') : [], b = to.split('/');
  while (a.length && b.length > 1 && a[0] === b[0]) { a.shift(); b.shift(); }
  return '../'.repeat(a.length) + b.join('/');
}
const encode = p => p.split('/').map(encodeURIComponent).join('/').replace(/\(/g, '%28').replace(/\)/g, '%29');

// [[Note#Heading]] → [['Note#Heading', ''], ['Note', 'Heading']]. Names may contain a “#” themselves, so the longest one comes first.
// A “#” next to a space or at the end belongs to the name (“Ticket #12”, “C#”). The same as splitHeading in app.js
function splitHeading(target) {
  const out = [[target, '']];
  for (let i = target.indexOf('#', 1); i > 0 && out.length <= 10; i = target.indexOf('#', i + 1)) {
    if (!/[\s#]/.test(target[i - 1]) && /[^\s#/]/.test(target[i + 1] || ' ')) out.splice(1, 0, [target.slice(0, i), target.slice(i + 1)]);
  }
  return out;
}

// Finds what a link means, like the interface does (findWiki in app.js): whole path → path below the folder of the note → name.
// files: in the order of the file tree, because the first of several notes with the same name counts
function index(files) {
  const all = new Set(files), paths = new Map(), names = new Map();
  for (const f of files) {
    if (!/\.md$/i.test(f)) continue;
    const p = stripMd(f).toLowerCase(), n = nameOf(p);
    if (!paths.has(p)) paths.set(p, f);
    if (!names.has(n)) names.set(n, f);
  }
  return {
    has: p => all.has(p),
    wiki(target, dir) {
      const parts = splitHeading(target.trim()), shortest = parts[parts.length - 1][0].length;
      for (const [note, heading] of parts) {
        const t = stripMd(note).toLowerCase(), name = t.lastIndexOf('/') <= shortest && names.get(nameOf(t));   // not with a “/” in the heading
        for (const [how, path] of [['path', paths.get(t)], ['folder', dir && paths.get(`${dir}/${t}`.toLowerCase())], ['name', name]]) if (path) return { path, how, note, heading };
      }
      return null;
    },
  };
}

// `Code` in a line is replaced by spaces: links in it are only examples
function hideCode(line) {
  if (!line.includes('`')) return line;
  const runs = [...line.matchAll(/`+/g)], next = [], last = new Map();
  for (let i = runs.length - 1; i >= 0; i--) { const n = runs[i][0].length; next[i] = last.get(n); last.set(n, i); }
  let out = '', pos = 0;
  for (let i = 0; i < runs.length; i++) {
    if (next[i] === undefined) continue;
    const from = runs[i].index, end = runs[next[i]];
    const to = end.index + end[0].length;
    out += line.slice(pos, from) + ' '.repeat(to - from);
    pos = to; i = next[i];
  }
  return out + line.slice(pos);
}

// All links in a text: { wiki, at, text }, at = where the target starts. Every character is only looked at a few times,
// so that even deliberately odd notes don't slow down the server
function find(text) {
  const found = [];
  let fence = '', start = 0;
  for (const raw of text.split('\n')) {
    const at = start;
    start += raw.length + 1;
    const f = /^[ \t]*(?:>[ \t]*)*(`{3,}|~{3,})(.*)$/.exec(raw);
    if (fence) { if (f && f[1].startsWith(fence) && !f[2].trim()) fence = ''; continue; }
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) { fence = f[1]; continue; }
    if (!raw.includes('[')) continue;
    const line = hideCode(raw);
    // [[Note]] and [[Note|text]]
    for (let i = line.indexOf('[['); i >= 0;) {
      const end = line.indexOf(']', i + 2);
      if (end < 0) break;
      const inner = line.slice(i + 2, end), bar = inner.indexOf('|');
      if (line[end + 1] === ']' && inner && bar !== 0 && bar !== inner.length - 1) found.push({ wiki: true, at: at + i + 2, text: raw.slice(i + 2, end) });
      i = line.indexOf('[[', end + 1);
    }
    // [text](address), ![image](address) and [name]: address
    const dest = from => {
      let s = from;
      while (line[s] === ' ' || line[s] === '\t') s++;
      let e = s;
      if (line[s] === '<') { s++; e = line.indexOf('>', s); if (e < 0) return line.length; }
      else for (let depth = 0; e < line.length && line[e] !== ' ' && line[e] !== '\t'; e++) {
        if (line[e] === '\\') e++;
        else if (line[e] === '(') depth++;
        else if (line[e] === ')' && !depth--) break;
      }
      if (e > s) found.push({ wiki: false, at: at + s, text: raw.slice(s, e) });
      return Math.max(e, from);
    };
    const def = /^ {0,3}\[(?!\^)[^[\]]+\]:/.exec(line);
    if (def) dest(def[0].length);
    else for (let i = line.indexOf(']('); i >= 0;) i = line.indexOf('](', dest(i + 2));
  }
  return found;
}

// File that the address of a Markdown link means, seen from the folder dir. null: not a file, but another website, an address
// of the server or a place in the same note
function address(raw, dir) {
  const clean = raw.replace(/\\([!-/:-@[-`{-~])/g, '$1');
  if (/^(?:[a-z][a-z0-9+.-]*:|[/#])/i.test(clean)) return null;
  const cut = clean.indexOf('#');
  return { path: normalize(`${dir}/${decode(cut < 0 ? clean : clean.slice(0, cut))}`), hash: cut < 0 ? '' : clean.slice(cut) };
}

// First line of a text with a link to the note “to” (null: there is none). from: path of the note with the text · files: index
function lineTo(text, { from, to, files }) {
  const dir = dirOf(from);
  for (const l of find(text)) {
    const hit = l.wiki ? files.wiki(l.text.split('|', 1)[0], dir) : address(l.text, dir);
    if (hit?.path !== to) continue;
    const end = text.indexOf('\n', l.at);
    return text.slice(text.lastIndexOf('\n', l.at) + 1, end < 0 ? undefined : end);
  }
  return null;
}

// Which places of a note have to change so that all links lead to the same files as before? Returns [{ at, del, ins }]
// from/to: path of the note before and after · before/after: index of the files it can link to · moved: old path → new path
// allowed: may the note name this file? (a shared note must not reveal where a private one is)
function changes(text, { from, to, before, after, moved, allowed }) {
  const oldDir = dirOf(from), dir = dirOf(to), out = [];
  for (const l of find(text)) {
    const ins = l.wiki ? wikiLink(l.text) : mdLink(l.text);
    if (ins !== null && ins !== l.text) out.push({ at: l.at, del: l.text.length, ins });
  }
  return out.sort((a, b) => a.at - b.at);

  function wikiLink(inner) {
    const bar = inner.indexOf('|'), target = bar < 0 ? inner : inner.slice(0, bar), label = bar < 0 ? '' : inner.slice(bar);
    const old = before.wiki(target, oldDir), next = old && moved(old.path);
    if (!next || !allowed(next)) return null;
    const now = after.wiki(target, dir), withPath = old.note.includes('/'), heading = old.heading && '#' + old.heading;
    // Still right. A path that no longer exists and is only found by its name is corrected as well
    if (now && now.path === next && (!withPath || now.how !== 'name' || old.how === 'name')) return null;
    const full = stripMd(next), short = nameOf(full), below = dir && full.startsWith(dir + '/') ? full.slice(dir.length + 1) : '';
    for (const t of withPath ? (old.how === 'folder' ? [below, full] : [full]) : [short, full]) {
      const link = t + (/\.md$/i.test(old.note) ? '.md' : '') + heading;
      if (!t || /[\]|]/.test(t) || after.wiki(link, dir)?.path !== next) continue;
      return link + (label || (t.includes('/') && !withPath ? '|' + short + heading : ''));
    }
    return null;   // can't be written as a link, e.g. because of a “]” in the name
  }

  function mdLink(raw) {
    const old = address(raw, oldDir);
    if (!old || !before.has(old.path)) return null;
    const next = moved(old.path);
    if (!allowed(next) || address(raw, dir).path === next) return null;
    return encode(relative(dir, next)) + old.hash;
  }
}

const apply = (text, edits) => { let out = '', pos = 0; for (const e of edits) { out += text.slice(pos, e.at) + e.ins; pos = e.at + e.del; } return out + text.slice(pos); };

module.exports = { index, find, lineTo, changes, apply };
