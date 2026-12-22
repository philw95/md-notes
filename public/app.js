/* MD Notes – Frontend */
(() => {
  'use strict';

  // Texte stehen auf Deutsch im Code: tx() liefert sie in der Sprache des Browsers oder Kontos (siehe i18n.js)
  const { tx, locale: LOC } = window.MDN_I18N;

  // ---------- Kleine Helfer ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Cursor in ein neues Fenster setzen – aber nie aus einem Feld wegnehmen, in dem schon jemand tippt
  const focusFirst = (win, el) => setTimeout(() => { if (!win.contains(document.activeElement)) el?.focus(); }, 30);
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const store = {
    get(k, d) { try { const v = localStorage.getItem('mdn-' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('mdn-' + k, JSON.stringify(v)); } catch {} },
  };
  const dirname = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
  const basename = p => p.split('/').pop();
  const stripMd = p => p.replace(/\.md$/i, '');
  const joinPath = (...parts) => parts.filter(Boolean).join('/').replace(/\/+/g, '/');
  function normalizePath(p) {
    const out = [];
    for (const part of p.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') out.pop(); else out.push(part);
    }
    return out.join('/');
  }
  function relativePath(fromDir, to) {
    const a = fromDir ? fromDir.split('/') : [], b = to.split('/');
    while (a.length && b.length > 1 && a[0] === b[0]) { a.shift(); b.shift(); }
    return '../'.repeat(a.length) + b.join('/');
  }
  const safeDecode = s => { try { return decodeURIComponent(s); } catch { return s; } };   // „%zz“ und Ähnliches nicht als Fehler werten
  const encPath = p => p.split('/').map(encodeURIComponent).join('/');

  async function api(method, url, body, raw, again = false) {
    const opts = { method, headers: { 'X-MDN': '1' } };
    if (raw) { opts.body = raw; }
    else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
    const res = await fetch(url, opts);
    let data = null;
    try { data = await res.json(); } catch {}
    if (res.status === 401 && data && data.login) {
      location.href = '/login?next=' + encodeURIComponent('/' + location.hash);
      throw new Error(tx('Bitte anmelden'));
    }
    // Heikle Änderung: erst bestätigen, dann dieselbe Anfrage noch einmal
    if (res.status === 403 && data && data.confirm && !again) {
      if (!(await askSudo())) throw new Error(tx('Nicht bestätigt – es wurde nichts geändert.'));
      return api(method, url, body, raw, true);
    }
    if (!res.ok) { const e = new Error((data && data.error) || res.statusText); e.status = res.status; e.data = data; throw e; }
    return data;
  }

  function toast(msg, err) {
    const el = document.createElement('div');
    el.className = 'toast' + (err ? ' err' : '');
    el.textContent = msg;
    $('#toasts').appendChild(el);
    setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, err ? 4500 : 2200);
  }

  // ---------- Dialog ----------
  // choice: optionale Auswahl über dem Eingabefeld – { options: [{ id, label, icon }], value, text: id => Hinweistext }
  // Mit choice liefert der Dialog { value, choice } statt nur den Text.
  function dialog({ title, text = '', value, ok = 'OK', danger = false, cancel = tx('Abbrechen'), select, type = 'text', choice = null }) {
    return new Promise(resolve => {
      const ov = $('#dialog'), form = $('#dialogForm'), input = $('#dialogInput');
      $('#dialogTitle').textContent = title;
      $('#dialogText').textContent = text;
      const ch = $('#dialogChoice');
      let picked = choice ? choice.value : null;
      ch.hidden = !choice;
      ch.innerHTML = choice ? choice.options.map(o => `<button type="button" role="radio" data-id="${o.id}">${o.icon ? `<svg><use href="#${o.icon}"/></svg>` : ''}${esc(o.label)}</button>`).join('') : '';
      const paint = () => {
        ch.querySelectorAll('button').forEach(b => { const on = b.dataset.id === picked; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
        if (choice && choice.text) $('#dialogText').textContent = choice.text(picked);
      };
      if (choice) { paint(); ch.onclick = e => { const b = e.target.closest('button'); if (!b) return; picked = b.dataset.id; paint(); input.focus(); }; }
      $('#dialogOk').textContent = ok;
      $('#dialogOk').className = 'btn ' + (danger ? 'danger' : 'primary');
      $('#dialogCancel').textContent = cancel;
      const hasInput = value !== undefined;
      input.hidden = !hasInput;
      input.type = type;
      input.autocomplete = type === 'password' ? 'new-password' : 'off';
      input.value = hasInput ? value : '';
      ov.hidden = false;
      setTimeout(() => {
        if (hasInput) {
          input.focus();
          if (select) input.setSelectionRange(select[0], select[1]); else input.select();
        } else $('#dialogOk').focus();
      }, 10);
      const done = v => {
        ov.hidden = true; form.onsubmit = null; $('#dialogCancel').onclick = null; ov.onmousedown = null; document.removeEventListener('keydown', onKey, true);
        resolve(v);
      };
      const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); } };
      document.addEventListener('keydown', onKey, true);
      form.onsubmit = e => { e.preventDefault(); const v = hasInput ? input.value.trim() : true; done(choice ? (v ? { value: v, choice: picked } : null) : v); };
      $('#dialogCancel').onclick = () => done(null);
      ov.onmousedown = e => { if (e.target === ov) done(null); };
    });
  }

  // ---------- Kontextmenü ----------
  function showMenu(x, y, items, opt = {}) {
    const m = $('#menu');
    m.innerHTML = '';
    for (const it of items) {
      if (it === '-') { m.appendChild(document.createElement('hr')); continue; }
      if (it.title) { const t = document.createElement('div'); t.className = 'menu-title'; t.textContent = it.title; m.appendChild(t); continue; }
      const b = document.createElement('button');
      if (it.danger) b.className = 'danger';
      b.innerHTML = `<svg><use href="#${it.icon}"/></svg><span>${esc(it.label)}</span>`;
      b.onclick = () => { hideMenu(); it.action(); };
      m.appendChild(b);
    }
    m.hidden = false;
    const r = m.getBoundingClientRect();
    if (opt.alignRight) x -= r.width;          // rechte Kante am Knopf
    if (opt.above) y -= r.height;              // nach oben aufklappen (z. B. aus der Statusleiste)
    m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
  }
  function hideMenu() { $('#menu').hidden = true; }
  document.addEventListener('mousedown', e => { if (!e.target.closest('#menu')) hideMenu(); });
  // Klicks im Menü nehmen dem Editor (z. B. einem offenen Live-Absatz) nicht den Fokus
  $('#menu').addEventListener('mousedown', e => e.preventDefault());

  // ---------- Zustand ----------
  const state = {
    tree: [],
    files: [],          // flache Liste aller Dateien
    current: null,      // { path, mtime }
    dirty: false,
    saving: false,
    loading: false,
    view: 'preview',
    editView: ['live', 'edit', 'split'].includes(store.get('editView', 'live')) ? store.get('editView', 'live') : 'live',
    open: new Set(store.get('openFolders', [])),
    user: null,
  };
  const canWrite = () => state.user && state.user.role !== 'viewer';
  // Private Notizen liegen unter .private/<Benutzer-ID>/ – angezeigt wird „Privat“
  const PRIV_RE = /^\.private\/[^/]+(?=\/|$)/;
  const isPrivate = p => PRIV_RE.test(p || '');
  const displayPath = p => (p || '').replace(PRIV_RE, tx('Privat'));
  const displayDir = p => displayPath(dirname(p)) || tx('Hauptordner');

  // ---------- Emoji-Kürzel (GitHub-Liste) ----------
  const EMOJI_LIST = (window.MDN_EMOJI || []).map(([names, emoji, kw]) => ({ names, emoji, kw }));
  const EMOJI_MAP = new Map();
  for (const e of EMOJI_LIST) for (const n of e.names) EMOJI_MAP.set(n, e.emoji);
  const EMOJI_POPULAR = ['+1', 'smile', 'joy', 'heart', 'tada', 'rocket', 'fire', 'white_check_mark', 'x', 'warning', 'bulb', 'eyes', 'thinking', 'star', 'pushpin', 'memo'];
  // Häufig genutzte zuerst vorschlagen
  const EMOJI_RANK = new Map(['+1', '-1', 'heart', 'smile', 'grinning', 'joy', 'laughing', 'wink', 'blush', 'heart_eyes', 'sob', 'cry', 'thinking', 'tada', 'rocket', 'fire', 'sparkles', 'star', 'white_check_mark', 'heavy_check_mark', 'x', 'warning', 'bulb', 'eyes', 'pray', 'clap', 'muscle', 'wave', 'ok_hand', 'raised_hands', 'point_right', 'pushpin', 'memo', 'calendar', 'books', 'book', 'bug', 'wrench', 'hammer', 'gear', 'lock', 'key', 'link', 'mag', 'bell', 'zap', 'sunny', 'coffee', 'beer', 'pizza', 'house', 'computer', 'phone', 'email', 'moneybag', 'chart_with_upwards_trend', 'hourglass', 'alarm_clock', 'question', 'exclamation', 'construction', 'stop_sign', 'green_heart', 'blue_heart', 'broken_heart', 'smiley', 'sunglasses', 'stuck_out_tongue', 'rofl', 'slightly_smiling_face', 'upside_down_face', 'confused', 'scream', 'rage', 'see_no_evil', 'hugs', 'party_popper', 'rainbow', 'snowflake', 'christmas_tree', 'gift', 'checkered_flag', 'trophy', 'medal_sports', 'dart', 'brain', 'robot', 'ghost', 'skull', 'poop', 'unicorn', 'dog', 'cat', 'heavy_plus_sign', 'arrow_right', 'arrow_up', 'arrow_down', 'recycle', 'new', 'information_source'].map((n, i) => [n, i]));

  // ---------- Editor ----------
  CodeMirror.defineMode('mdnotes', (config) => {
    const base = CodeMirror.getMode(config, { name: 'yaml-frontmatter', base: { name: 'gfm', highlightFormatting: true, fencedCodeBlockHighlighting: true, taskLists: true, strikethrough: true, emoji: false } });
    return CodeMirror.overlayMode(base, {
      startState: () => ({ c: false, m: false, f: null }),
      copyState: s => ({ c: s.c, m: s.m, f: s.f }),
      token(stream, st) {
        // Code-Blöcke (``` / ~~~) und `Inline-Code` nicht einfärben
        if (stream.sol()) {
          const fm = stream.match(/^\s{0,3}(`{3,}|~{3,})/, false);
          if (fm && (!st.f || fm[1][0] === st.f[0] && fm[1].length >= st.f.length)) { st.f = st.f ? null : fm[1]; stream.skipToEnd(); return null; }
        }
        if (st.f) { stream.skipToEnd(); return null; }
        if (st.m) {   // mehrzeiliger $$-Formelblock
          if (stream.match(/^[\s\S]*?\$\$/)) st.m = false; else stream.skipToEnd();
          return 'mathtex';
        }
        if (st.c) {
          if (stream.match(/^[\s\S]*?-->/)) st.c = false; else stream.skipToEnd();
          return 'mdcomment';
        }
        if (stream.match('<!--')) { st.c = true; return 'mdcomment'; }
        if (stream.sol() && stream.match(/^:::.*$/)) return 'spoilerfence';
        if (!st.m && stream.peek() === '`') { const bt = stream.match(/^`+/)[0]; const end = stream.string.indexOf(bt, stream.pos); stream.pos = end < 0 ? stream.pos : end + bt.length; return null; }
        if (stream.match(/^\[\[[^\]\n]+\]\]/)) return 'wikilink';
        if (stream.match('$$')) { if (!stream.match(/^[\s\S]*?\$\$/)) { st.m = true; stream.skipToEnd(); } return 'mathtex'; }
        if (stream.match(/^\$(?!\s)(?:\\.|[^\\$\n])+?(?<!\s)\$(?!\d)/)) return 'mathtex';
        if (stream.match(/^:[a-z0-9_+\-]+:/, false)) { const m = stream.match(/^:([a-z0-9_+\-]+):/); if (EMOJI_MAP.has(m[1])) return 'emojicode'; stream.backUp(m[0].length - 1); return null; }
        const prev = stream.pos === 0 ? ' ' : stream.string.charAt(stream.pos - 1);
        if (/[\s(]/.test(prev) && stream.match(/^#[\p{L}\p{N}_][\p{L}\p{N}_\-/]*/u)) return 'hashtag';
        stream.next();
        while (!stream.eol() && !/[\[#<\s($:`]/.test(stream.peek())) stream.next();
        return null;
      },
    });
  });

  // ---------- Zuklappen wie in VS Code: Überschriften, Codeblöcke, Front-Matter, Zitate/Hinweis-Boxen ----------
  const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/, HEAD_RE = /^\s{0,3}(#{1,6})(\s|$)/;
  // Welche Zeilen liegen in einem Codeblock? Einmal je Textstand berechnet statt für jede Zeile neu (wichtig bei langen Notizen)
  const fenceCache = new WeakMap();
  function fencedLines(ed) {
    const gen = ed.changeGeneration(), doc = ed.getDoc(), c = fenceCache.get(doc);
    if (c && c.gen === gen && c.n === ed.lineCount() && !c.dirty) return c.inside;
    const inside = new Uint8Array(ed.lineCount());
    let f = null, i = 0;
    ed.eachLine(h => {
      if (f) inside[i] = 1;
      const m = h.text.match(FENCE_RE);
      if (m) f = f ? (m[1][0] === f ? null : f) : m[1][0];
      i++;
    });
    fenceCache.set(doc, { gen, n: i, inside, dirty: false });
    return inside;
  }
  CodeMirror.registerHelper('fold', 'mdnotes', (ed, start) => {
    const n = ed.lineCount(), L = i => ed.getLine(i), first = L(start.line);
    const range = (a, b) => b > a ? { from: CodeMirror.Pos(a, L(a).length), to: CodeMirror.Pos(b, L(b).length) } : undefined;
    // Front-Matter
    if (start.line === 0 && first === '---') { for (let i = 1; i < n; i++) if (L(i) === '---' || L(i) === '...') return range(0, i); return; }
    // liegt die Zeile in einem Codeblock? (dann nur dessen Anfang faltbar)
    const f = first.match(FENCE_RE);
    if (!f && !HEAD_RE.test(first) && !/^\s{0,3}>/.test(first)) return;   // die meisten Zeilen sind nicht faltbar
    const inFence = fencedLines(ed)[start.line];
    if (f && !inFence) { for (let i = start.line + 1; i < n; i++) { const g = L(i).match(FENCE_RE); if (g && g[1][0] === f[1][0] && g[1].length >= f[1].length) return range(start.line, i); } return; }
    if (inFence) return;
    // Überschrift: bis vor die nächste gleich hohe oder höhere Überschrift
    const h = first.match(HEAD_RE);
    if (h) {
      const lvl = h[1].length; let end = n - 1, fence = null;
      for (let i = start.line + 1; i < n; i++) {
        const t = L(i), g = t.match(FENCE_RE);
        if (g) { fence = fence ? (g[1][0] === fence ? null : fence) : g[1][0]; continue; }
        const m = !fence && t.match(HEAD_RE);
        if (m && m[1].length <= lvl) { end = i - 1; break; }
      }
      while (end > start.line && !L(end).trim()) end--;   // Leerzeilen am Ende sichtbar lassen
      return range(start.line, end);
    }
    // Zitat / Hinweis-Box: zusammenhängende „>“-Zeilen
    if (/^\s{0,3}>/.test(first) && !(start.line > 0 && /^\s{0,3}>/.test(L(start.line - 1)))) {
      let end = start.line; while (end + 1 < n && /^\s{0,3}>/.test(L(end + 1))) end++;
      return range(start.line, end);
    }
  });
  const foldWidget = () => { const w = document.createElement('span'); w.className = 'cm-fold-dots'; w.textContent = '⋯'; w.title = tx('Aufklappen'); return w; };

  const cm = CodeMirror.fromTextArea($('#editor'), {
    foldOptions: { rangeFinder: CodeMirror.fold.mdnotes, widget: foldWidget, minFoldSize: 1, scanUp: false },
    gutters: ['CodeMirror-linenumbers', 'CodeMirror-foldgutter'],
    mode: 'mdnotes',
    lineWrapping: true,
    autoCloseBrackets: { pairs: '()[]{}``**', explode: '' },
    placeholder: tx('Schreib los…'),
    indentUnit: 2, tabSize: 2, indentWithTabs: false,
    viewportMargin: 50,
    historyEventDelay: 1000,
    spellcheck: true, inputStyle: 'contenteditable',
    extraKeys: {
      Enter: 'newlineAndIndentContinueMarkdownList',
      Tab: c => c.somethingSelected() ? c.indentSelection('add') : listIndent(c, 1) || c.replaceSelection('  '),
      'Shift-Tab': c => c.somethingSelected() ? c.indentSelection('subtract') : listIndent(c, -1),
      'Ctrl-B': () => cmd.bold(), 'Cmd-B': () => cmd.bold(),
      'Ctrl-I': () => cmd.italic(), 'Cmd-I': () => cmd.italic(),
      'Ctrl-L': () => cmd.link(), 'Cmd-L': () => cmd.link(),
      // Rückgängig erst nach der laufenden Editor-Aktion ausführen (siehe undoSoon)
      'Ctrl-Z': () => undoSoon(), 'Cmd-Z': () => undoSoon(),
      'Ctrl-Y': () => redoSoon(), 'Shift-Ctrl-Z': () => redoSoon(), 'Shift-Cmd-Z': () => redoSoon(),
      // wie VS Code: Strg+Umschalt+[ zuklappen, Strg+Umschalt+] aufklappen
      'Shift-Ctrl-[': c => c.foldCode(c.getCursor(), null, 'fold'), 'Shift-Cmd-[': c => c.foldCode(c.getCursor(), null, 'fold'),
      'Shift-Ctrl-]': c => c.foldCode(c.getCursor(), null, 'unfold'), 'Shift-Cmd-]': c => c.foldCode(c.getCursor(), null, 'unfold'),
    },
  });
  cm.on('change', () => { const c = fenceCache.get(cm.getDoc()); if (c) c.dirty = true; });
  cm.on('fold', () => requestAnimationFrame(() => typeof updatePageArea === 'function' && updatePageArea()));
  cm.on('unfold', () => requestAnimationFrame(() => typeof updatePageArea === 'function' && updatePageArea()));

  function listIndent(c, dir) {
    const cur = c.getCursor(), line = c.getLine(cur.line);
    if (!/^\s*([-*+]|\d+[.)])\s/.test(line)) return false;
    c.indentLine(cur.line, dir > 0 ? 'add' : 'subtract');
    return true;
  }

  // ---------- Toolbar-Befehle ----------
  // Wirken auf den gerade aktiven Editor: Haupteditor oder Live-Block
  let liveEd = null;
  const E = () => liveEd || cm;

  // ---------- Emoji-Vorschläge ----------
  let eh = null; // { ed, from, items, sel, el, keys }
  function emojiMatches(q) {
    if (!q) return EMOJI_POPULAR.map(n => ({ name: n, emoji: EMOJI_MAP.get(n) })).filter(x => x.emoji);
    const a = [], b = [], c = [];
    for (const e of EMOJI_LIST) {
      const n = e.names.find(x => x.startsWith(q)) || e.names.find(x => x.includes(q));
      if (n && n.startsWith(q)) a.push({ name: n, emoji: e.emoji });
      else if (n) b.push({ name: n, emoji: e.emoji });
      else if (e.kw.split(' ').some(w => w.startsWith(q))) c.push({ name: e.names[0], emoji: e.emoji });
    }
    const score = x => (x.name === q ? -1000 : 0) + (EMOJI_RANK.has(x.name) ? EMOJI_RANK.get(x.name) - 500 : 0) + x.name.length;
    a.sort((x, y) => score(x) - score(y)); b.sort((x, y) => score(x) - score(y));
    return [...a, ...b, ...c].slice(0, 8);
  }
  function closeEmojiHint() {
    if (!eh) return;
    eh.ed.removeKeyMap(eh.keys); eh.el.remove(); eh = null;
  }
  function emojiHint(ed, force) {
    const c = ed.getCursor(), before = ed.getLine(c.line).slice(0, c.ch);
    const m = (force ? /()(:([a-z0-9_+\-]*))$/ : /(^|[\s(\[>*_~])(:([a-z0-9_+\-]*))$/).exec(before);
    if (!m || (!force && m[3].length < 2) || /\bcomment\b/.test(ed.getTokenTypeAt(c) || '')) return closeEmojiHint(); // nicht in Code
    const items = emojiMatches(m[3]);
    if (!items.length) return closeEmojiHint();
    const from = { line: c.line, ch: c.ch - m[2].length };
    if (!eh || eh.ed !== ed) {
      closeEmojiHint();
      const el = document.createElement('div');
      el.className = 'emoji-hint';
      el.addEventListener('mousedown', e => { e.preventDefault(); const b = e.target.closest('[data-i]'); if (b) pickEmoji(+b.dataset.i); });
      document.body.appendChild(el);
      const keys = {
        Up: () => moveEmoji(-1), Down: () => moveEmoji(1),
        Enter: () => pickEmoji(eh.sel), Tab: () => pickEmoji(eh.sel), Esc: () => closeEmojiHint(),
      };
      ed.addKeyMap(keys);
      eh = { ed, el, keys };
    }
    Object.assign(eh, { from, items, sel: 0 });
    drawEmojiHint();
  }
  function drawEmojiHint() {
    const { ed, el, items, from } = eh;
    el.innerHTML = items.map((x, i) => `<button type="button" data-i="${i}" class="${i === eh.sel ? 'on' : ''}"><span class="eh-e">${x.emoji}</span><span class="eh-n">:${esc(x.name)}:</span></button>`).join('')
      + `<div class="eh-foot">${tx('↑↓ wählen · Enter einfügen · Esc schließen')}</div>`;
    const p = ed.cursorCoords(from, 'window');
    el.style.left = Math.min(p.left, innerWidth - 250) + 'px';
    const below = p.bottom + 6, h = el.offsetHeight;
    el.style.top = (below + h > innerHeight - 8 ? p.top - h - 6 : below) + 'px';
  }
  function moveEmoji(d) { eh.sel = (eh.sel + d + eh.items.length) % eh.items.length; drawEmojiHint(); }
  function pickEmoji(i) {
    if (!eh) return;
    const { ed, from, items } = eh, it = items[i];
    closeEmojiHint();
    // Das Emoji selbst einfügen – so ist es auch in jedem anderen Programm lesbar
    ed.replaceRange(it.emoji, from, ed.getCursor(), '+input');
    ed.focus();
  }
  function attachEmojiHints(ed) {
    ed.on('inputRead', (c, ch) => { if (ch.origin === '+input' || ch.origin === '*compose') emojiHint(c, false); });
    ed.on('change', (c, ch) => { if (eh && eh.ed === c && ch.origin === '+delete') emojiHint(c, false); });
    ed.on('cursorActivity', c => { if (eh && eh.ed === c) { const p = c.getCursor(); if (p.line !== eh.from.line || p.ch < eh.from.ch) closeEmojiHint(); } });
    ed.on('blur', () => setTimeout(() => { if (eh && eh.ed === ed && !ed.hasFocus()) closeEmojiHint(); }, 120));
  }
  attachEmojiHints(cm);
  cm.on('cursorActivity', () => { updateHeadLabel(); updateCursorSoon(); });
  function wrap(before, after = before, placeholder = '') {
    const ed = E();
    const sel = ed.getSelection();
    if (sel && sel.startsWith(before) && sel.endsWith(after) && sel.length >= before.length + after.length) {
      ed.replaceSelection(sel.slice(before.length, sel.length - after.length), 'around');
    } else if (sel) {
      ed.replaceSelection(before + sel + after, 'around');
    } else {
      const c = ed.getCursor();
      ed.replaceRange(before + placeholder + after, c);
      ed.setSelection({ line: c.line, ch: c.ch + before.length }, { line: c.line, ch: c.ch + before.length + placeholder.length });
    }
    ed.focus();
  }
  function linePrefix(prefix, re) {
    const ed = E();
    const from = ed.getCursor('from').line, to = ed.getCursor('to').line;
    ed.operation(() => {
      for (let l = from; l <= to; l++) {
        const text = ed.getLine(l);
        const m = text.match(re);
        if (m && m[0] === prefix) ed.replaceRange('', { line: l, ch: 0 }, { line: l, ch: m[0].length });
        else if (m) ed.replaceRange(prefix, { line: l, ch: 0 }, { line: l, ch: m[0].length });
        else ed.replaceRange(prefix, { line: l, ch: 0 });
      }
    });
    ed.focus();
  }
  function insertBlock(text, selStart, selEnd) {
    const ed = E();
    const c = ed.getCursor();
    const line = ed.getLine(c.line);
    let pre = '';
    if (line.trim()) { ed.setCursor({ line: c.line, ch: line.length }); pre = '\n\n'; }
    const start = ed.getCursor();
    ed.replaceRange(pre + text, start);
    const base = ed.indexFromPos(start) + pre.length;
    if (selStart !== undefined) ed.setSelection(ed.posFromIndex(base + selStart), ed.posFromIndex(base + (selEnd ?? selStart)));
    ed.focus();
  }
  const heading = n => linePrefix('#'.repeat(n) + ' ', /^#{1,6}\s/);
  // Überschrift fest setzen (0 = normaler Text) – für das Auswahlmenü
  function setHeading(n) {
    const ed = E();
    const from = ed.getCursor('from').line, to = ed.getCursor('to').line;
    ed.operation(() => {
      for (let l = from; l <= to; l++) {
        const m = ed.getLine(l).match(/^#{1,6}\s+/);
        ed.replaceRange(n ? '#'.repeat(n) + ' ' : '', { line: l, ch: 0 }, { line: l, ch: m ? m[0].length : 0 });
      }
    });
    ed.focus();
  }
  // TeX an der Cursorstelle einfügen – außerhalb einer Formel automatisch in $ … $
  function insertTex(tex) {
    const ed = E(), c = ed.getCursor(), line = ed.getLine(c.line).slice(0, c.ch);
    const inside = (line.match(/(?<!\\)\$/g) || []).length % 2 === 1 || insideMathBlock(ed, c.line);
    ed.replaceRange(inside ? tex : '$' + tex + '$', c);
    ed.focus();
  }
  function insideMathBlock(ed, lineNo) {
    let open = false;
    for (let l = 0; l < lineNo; l++) if (/^\s*\$\$\s*$/.test(ed.getLine(l))) open = !open;
    return open;
  }
  const headLevel = () => { const ed = E(); const m = ed && ed.getLine(ed.getCursor().line)?.match(/^(#{1,6})\s/); return m ? m[1].length : 0; };
  function openHeadMenu() {
    const btn = $('#tbHead'), r = btn.getBoundingClientRect(), cur = headLevel(), m = $('#menu');
    const opts = [[0, tx('Normaler Text')], [1, tx('Überschrift 1')], [2, tx('Überschrift 2')], [3, tx('Überschrift 3')], [4, tx('Überschrift 4')], [5, tx('Überschrift 5')], [6, tx('Überschrift 6')]];
    m.innerHTML = opts.map(([n, t]) => `<button class="hm-item hm-${n}${n === cur ? ' on' : ''}" data-h="${n}"><span class="hm-tag">${n ? 'H' + n : '¶'}</span><span class="hm-txt">${t}</span></button>`).join('');
    m.querySelectorAll('button').forEach(b => {
      b.onmousedown = e => e.preventDefault();
      b.onclick = () => { hideMenu(); setHeading(+b.dataset.h); updateHeadLabel(); };
    });
    m.hidden = false;
    m.style.left = Math.min(r.left, innerWidth - m.offsetWidth - 8) + 'px';
    m.style.top = (r.bottom + 6) + 'px';
  }
  function updateHeadLabel() {
    const n = headLevel(), el = $('#tbHeadLabel');
    if (el) el.textContent = n ? `${tx('Überschrift')} ` + n : tx('Überschrift');
    $('#tbHead')?.classList.toggle('active', !!n);
  }
  const cmd = {
    headmenu: () => openHeadMenu(),
    h1: () => heading(1), h2: () => heading(2), h3: () => heading(3), h4: () => heading(4), h5: () => heading(5), h6: () => heading(6), p: () => setHeading(0),
    bold: () => wrap('**', '**', tx('fett')),
    italic: () => wrap('*', '*', tx('kursiv')),
    strike: () => wrap('~~', '~~', tx('durchgestrichen')),
    code: () => wrap('`', '`', 'code'),
    ul: () => linePrefix('- ', /^\s*([-*+]|\d+\.)\s(\[[ xX]\]\s)?/),
    ol: () => linePrefix('1. ', /^\s*([-*+]|\d+\.)\s(\[[ xX]\]\s)?/),
    task: () => linePrefix('- [ ] ', /^\s*([-*+]|\d+\.)\s(\[[ xX]\]\s)?/),
    quote: () => linePrefix('> ', /^>\s/),
    link: () => {
      const ed = E();
      const sel = ed.getSelection();
      if (/^https?:\/\//.test(sel)) { ed.replaceSelection(`[Link](${sel})`); return ed.focus(); }
      const c = ed.getCursor('from');
      const text = sel || tx('Linktext');
      ed.replaceSelection(`[${text}](https://)`);
      const start = c.ch + text.length + 3;
      ed.setSelection({ line: c.line, ch: start }, { line: c.line, ch: start + 8 });
      ed.focus();
    },
    wikilink: () => wrap('[[', ']]', tx('Notiz')),
    image: () => openImageDialog(),
    table: () => insertBlock(`${tx('| Spalte 1 | Spalte 2 | Spalte 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |')}\n`, 2, 10),
    codeblock: () => { const ed = E(); const sel = ed.getSelection(); if (sel) { ed.replaceSelection('```\n' + sel + '\n```'); ed.focus(); } else insertBlock('```\n\n```\n', 4); },
    hr: () => insertBlock('---\n\n', 5),
    spoiler: () => {
      const ed = E(), sel = ed.getSelection();
      if (sel) { ed.replaceSelection(`:::spoiler Spoiler\n${sel}\n:::`); ed.focus(); }
      else insertBlock(`${tx(':::spoiler Spoiler\nVersteckter Inhalt\n:::')}\n`, 11, 18);
    },
    comment: () => {
      const who = state.user ? state.user.name : '';
      const head = `<!-- @${who} · ${new Date().toLocaleDateString(LOC, LOC === 'de' ? {} : { dateStyle: 'medium' })}\n`, text = tx('Kommentar');
      insertBlock(`${head}${text}\n-->\n`, head.length, head.length + text.length);
    },
    undo: () => doUndo(), redo: () => doRedo(),
    callout: () => {
      const r = $('[data-cmd=callout]').getBoundingClientRect();
      const ed = E();
      const insert = (type, label) => {
        const sel = ed.getSelection();
        if (sel) { ed.replaceSelection(`> [!${type}] ${label}\n` + sel.split('\n').map(l => '> ' + l).join('\n')); ed.focus(); }
        else insertBlock(`> [!${type}] ${label}\n> Text\n`, `> [!${type}] ${label}\n> `.length, `> [!${type}] ${label}\n> Text`.length);
      };
      showMenu(r.left, r.bottom + 4, Object.entries(CALLOUT_MENU).map(([type, [label, icon]]) => ({ icon, label, action: () => insert(type, label) })));
    },
    math: () => {
      const r = $('[data-cmd=math]').getBoundingClientRect();
      const ed = E();
      showMenu(r.left, r.bottom + 4, [
        { icon: 'i-math', label: tx('Formel im Text   $ … $'), action: () => {
          const sel = ed.getSelection();
          if (sel) { ed.replaceSelection('$' + sel + '$'); return ed.focus(); }
          const c = ed.getCursor(); ed.replaceRange('$a^2 + b^2 = c^2$', c);
          ed.setSelection({ line: c.line, ch: c.ch + 1 }, { line: c.line, ch: c.ch + 16 }); ed.focus();
        } },
        { icon: 'i-math', label: tx('Formel als Block   $$ … $$'), action: () => {
          const sel = ed.getSelection(), body = sel || '\\int_0^1 x^2 \\, dx = \\frac{1}{3}';
          if (sel) { ed.replaceSelection('$$\n' + sel + '\n$$'); return ed.focus(); }
          insertBlock('$$\n' + body + '\n$$\n', 3, 3 + body.length);
        } },
        '-',
        { icon: 'i-math', label: tx('Bruch   \\frac{a}{b}'), action: () => insertTex('\\frac{a}{b}') },
        { icon: 'i-math', label: tx('Wurzel   \\sqrt{x}'), action: () => insertTex('\\sqrt{x}') },
        { icon: 'i-math', label: tx('Summe   \\sum_{i=1}^{n}'), action: () => insertTex('\\sum_{i=1}^{n} i') },
        { icon: 'i-math', label: 'Matrix', action: () => insertTex('\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}') },
      ]);
    },
    emoji: () => {
      const ed = E(), c = ed.getCursor('from'), prev = ed.getLine(c.line).charAt(c.ch - 1);
      ed.replaceSelection(prev && !/\s/.test(prev) ? ' :' : ':'); ed.focus(); emojiHint(ed, true);
    },
    diagram: () => {
      const r = $('[data-cmd=diagram]').getBoundingClientRect();
      showMenu(r.left, r.bottom + 4, Object.entries(DIAGRAMS).map(([label, code]) => ({
        icon: 'i-diagram', label, action: () => insertBlock('```mermaid\n' + code + '\n```\n', 11, 11 + code.length),
      })));
    },
    footnote: () => {
      const text = cm.getValue();
      const nums = [...text.matchAll(/\[\^(\d+)\]/g)].map(m => +m[1]);
      const n = (nums.length ? Math.max(...nums) : 0) + 1;
      const ed = E();
      ed.setCursor(ed.getCursor('to')); // markierten Text nicht ersetzen
      ed.replaceSelection(`[^${n}]`);
      const t = cm.getValue();
      const tail = /\n\[\^[^\]]+\]:[^\n]*\n?$/.test(t) ? (t.endsWith('\n') ? '' : '\n') : (t.endsWith('\n\n') ? '' : t.endsWith('\n') ? '\n' : '\n\n');
      cm.replaceRange(`${tx`${tail}[^${n}]: Fußnotentext`}\n`, cm.posFromIndex(t.length));
      ed.focus();
      toast(tx`Fußnote ${n} angelegt – der Text steht am Ende der Notiz`);
    },
  };
  const DIAGRAMS = {
    'Flussdiagramm': tx('flowchart TD\n  A[Start] --> B{Entscheidung?}\n  B -->|Ja| C[Weiter]\n  B -->|Nein| D[Stopp]'),
    'Ablauf (Sequenz)': tx('sequenceDiagram\n  participant Nutzer\n  participant Server\n  Nutzer->>Server: Anfrage\n  Server-->>Nutzer: Antwort'),
    'Projektplan (Gantt)': tx`gantt\n  title Projektplan\n  dateFormat YYYY-MM-DD\n  section Phase 1\n  Planung   :a1, ${new Date().toISOString().slice(0, 10)}, 7d\n  Umsetzung :after a1, 14d`,
    'Zeitstrahl': tx('timeline\n  title Meilensteine\n  2025 : Idee\n  2026 : Start : Erste Version'),
    'Mindmap': tx('mindmap\n  root((Thema))\n    Idee A\n      Detail\n    Idee B'),
    'Tortendiagramm': tx('pie title Verteilung\n  "A" : 45\n  "B" : 30\n  "C" : 25'),
    'Zustände': tx('stateDiagram-v2\n  [*] --> Entwurf\n  Entwurf --> Prüfung\n  Prüfung --> Fertig\n  Fertig --> [*]'),
    'Datenbank (ER)': tx('erDiagram\n  KUNDE ||--o{ BESTELLUNG : gibt_auf\n  BESTELLUNG ||--|{ POSTEN : enthaelt'),
  };
  const CALLOUT_MENU = {
    NOTE: [tx('Hinweis'), 'ci-note'], TIP: [tx('Tipp'), 'ci-tip'], IMPORTANT: [tx('Wichtig'), 'ci-important'],
    WARNING: [tx('Warnung'), 'ci-warning'], CAUTION: [tx('Achtung'), 'ci-caution'], SUCCESS: [tx('Erledigt'), 'ci-success'],
    QUESTION: [tx('Frage'), 'ci-question'], EXAMPLE: [tx('Beispiel'), 'ci-example'], QUOTE: [tx('Zitat'), 'ci-quote'],
  };

  // ---------- Rückgängig / Wiederholen ----------
  // Es gibt nur einen Verlauf (im Haupteditor). Tippen wird zu Schritten zusammengefasst:
  // neuer Schritt nach einer Pause, nach Zeilenumbruch, nach Satzende oder beim Wechsel Tippen/Löschen.
  let groupLen = 0;
  cm.on('change', (c, ch) => {
    if (!ch.origin || !/^\+(input|live|delete)$/.test(ch.origin)) { groupLen = 0; return; }
    const t = ch.text.join('\n');
    groupLen += t.length;
    const before = c.getRange({ line: ch.from.line, ch: Math.max(0, ch.from.ch - 1) }, ch.from);
    if (groupLen > 2 && (t.includes('\n') || (/^\s$/.test(t) && /[.!?:;]/.test(before)))) { c.changeGeneration(true); collab.um && collab.um.stopCapturing(); groupLen = 0; }
  });

  function historyStep(kind) {
    const um = collab.um;
    if (um) { if (!(kind === 'undo' ? um.undoStack.length : um.redoStack.length)) return; }
    else { const size = cm.historySize(); if (!(kind === 'undo' ? size.undo : size.redo)) return; }
    const before = cm.getValue();
    state.historyStep = true;
    try { if (um) um[kind](); else cm[kind](); } finally { state.historyStep = false; }
    const after = cm.getValue();
    if (um && !liveEdit) {
      // Cursor an die zurückgenommene Stelle setzen
      let p = 0; while (p < before.length && p < after.length && before[p] === after[p]) p++;
      if (state.view === 'edit' || state.view === 'split') cm.setCursor(cm.posFromIndex(p));
    }
    if (liveEdit) {
      // geänderten Bereich per Textvergleich bestimmen
      // (bei wiederholtem Text ist der Bereich mehrdeutig – daher beide Ausrichtungen prüfen)
      const diff = prefixFirst => {
        let p = 0, s = 0;
        const max = Math.min(before.length, after.length);
        if (prefixFirst) {
          while (p < max && before[p] === after[p]) p++;
          while (s < max - p && before[before.length - 1 - s] === after[after.length - 1 - s]) s++;
        } else {
          while (s < max && before[before.length - 1 - s] === after[after.length - 1 - s]) s++;
          while (p < max - s && before[p] === after[p]) p++;
        }
        return { p, s };
      };
      const a = liveEdit.start, len = liveEd.getValue().length;
      const fits = d => d.p >= a && before.length - d.s <= a + len;
      const d1 = diff(true), d2 = diff(false);
      const inside = fits(d1) || fits(d2);
      const s = fits(d1) ? d1.s : d2.s;
      if (inside) {
        const newLen = len + after.length - before.length;
        state.fromMain = true;
        liveEd.setValue(after.slice(a, a + newLen));
        state.fromMain = false;
        liveEd.setCursor(liveEd.posFromIndex(Math.max(0, after.length - s - a)));
        liveEd.focus();
      } else {
        finishLiveEdit(true);
      }
    } else if (state.view === 'live') renderLive();
    else if (state.view === 'edit' || state.view === 'split') cm.focus();
    updateUndoButtons();
  }
  const doUndo = () => historyStep('undo');
  const doRedo = () => historyStep('redo');
  // Tastenkürzel laufen innerhalb einer CodeMirror-Operation. Dort meldet CodeMirror Änderungen erst verspätet –
  // die Live-Verbindung hielte die zurückgenommene Änderung dann für eine neue und würde sie im gemeinsamen
  // Dokument ein zweites Mal anwenden. Deshalb Rückgängig/Wiederholen direkt nach der Operation ausführen.
  const undoSoon = () => { setTimeout(doUndo, 0); };
  const redoSoon = () => { setTimeout(doRedo, 0); };
  function updateUndoButtons() {
    if (collab.um) {
      $('#tbUndo').disabled = !collab.um.undoStack.length;
      $('#tbRedo').disabled = !collab.um.redoStack.length;
      return;
    }
    const h = cm.historySize();
    $('#tbUndo').disabled = !h.undo;
    $('#tbRedo').disabled = !h.redo;
  }
  $('#toolbar').addEventListener('click', e => {
    const b = e.target.closest('[data-cmd]');
    if (!b || !state.current) return;
    const c = b.dataset.cmd;
    if (c === 'help') return openHelp();
    if (c === 'undo' || c === 'redo') { cmd[c](); return updateUndoButtons(); }
    if (state.view === 'live' && !liveEd) startLiveEdit(liveBlocks.length ? liveBlocks.length - 1 : -1, { atEnd: true });
    cmd[c]();
  });
  $('#toolbar').addEventListener('mousedown', e => { if (e.target.closest('[data-cmd]')) e.preventDefault(); });

  // ---------- Erlaubte Dateien (der Server prüft zusätzlich den Inhalt) ----------
  const UP_IMG = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;
  const UP_TEXT = /\.(md|markdown|mdown|mkdn?|txt)$/i;
  const UP_HINT = tx('Erlaubt sind .md, .txt und Bilder (PNG, JPG, GIF, WebP, SVG, AVIF, BMP).');
  const fileExtOk = (f, imagesOnly) => UP_IMG.test(f.name || '') || /\.(heic|heif)$/i.test(f.name || '') || (!f.name || f.name === 'image.png') && /^image\/(png|jpeg|gif|webp|svg\+xml|avif|bmp)$/.test(f.type) || !imagesOnly && UP_TEXT.test(f.name || '');
  function filterUploads(files, imagesOnly) {
    const ok = files.filter(f => fileExtOk(f, imagesOnly)), bad = files.filter(f => !ok.includes(f));
    if (bad.length) toast(tx`${bad.length === 1 ? tx`„${bad[0].name}“ wird` : tx`${bad.length} Dateien werden`} nicht hochgeladen. ${imagesOnly ? tx('Hier gehen nur Bilder (PNG, JPG, GIF, WebP, SVG, AVIF, BMP, HEIC) – Notizen und Ordner lädst du über den Dateibaum hoch.') : UP_HINT}`, true);
    return ok;
  }

  // ---------- Bilder hochladen (Einfügen, Ziehen, Button) ----------
  async function uploadFiles(files, imagesOnly = 'doc') {
    if (!state.current) return;
    files = filterUploads(files, imagesOnly);
    if (!files.length) return;
    // Bilder einer privaten Notiz landen im privaten Bereich (nicht im gemeinsamen attachments/)
    const attachDir = isPrivate(state.current.path) ? joinPath(state.privateRoot, 'attachments') : 'attachments';
    if (isPrivate(attachDir) && !(await confirmPrivate('hochladen'))) return;
    // iPhone-Fotos (HEIC) vorher in JPG umwandeln
    for (let k = 0; k < files.length; k++) {
      const f = files[k];
      if (!/\.(heic|heif)$/i.test(f.name || '')) continue;
      try {
        const h = await libHeic(); let out = await h({ blob: f, toType: 'image/jpeg', quality: 0.9 }); if (Array.isArray(out)) out = out[0];
        files[k] = new File([out], f.name.replace(/\.(heic|heif)$/i, '.jpg'), { type: 'image/jpeg' });
      } catch { toast(tx`„${f.name}“ konnte nicht umgewandelt werden.`, true); files.splice(k--, 1); }
    }
    for (const f of files) {
      const ext = (f.name.match(/\.[^.]+$/) || ['.' + ((f.type.split('/')[1] || 'bin').replace('jpeg', 'jpg'))])[0];
      const base = (f.name && f.name !== 'image.png') ? f.name.replace(/\.[^.]+$/, '') : tx`bild-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}`;
      try {
        const r = await api('POST', `/api/upload?dir=${encodeURIComponent(attachDir)}&name=${encodeURIComponent(base + ext)}`, undefined, f);
        const rel = relativePath(dirname(state.current.path), r.path);
        const isImg = f.type.startsWith('image/') || UP_IMG.test(r.path);
        const md = `${isImg ? '!' : ''}[${base}](${encPath(rel).replace(/%2F/g, '/')})`;
        const ed = E(), c = ed.getCursor('from'), line = ed.getLine(c.line), before = line.slice(0, c.ch), after = line.slice(ed.getCursor('to').ch);
        // Bilder in eine eigene Zeile; Links am Zeilenanfang ebenfalls, mitten im Text mit Leerzeichen abgetrennt
        if (isImg || !before.trim() && after.trim()) ed.replaceSelection((before.trim() ? '\n' : '') + md + (after.trim() || isImg ? '\n' : ''));
        else ed.replaceSelection((before && !/\s$/.test(before) ? ' ' : '') + md + (after && !/^\s/.test(after) ? ' ' : ''));
        refreshTree();
      } catch (e) { toast(`${tx('Upload fehlgeschlagen:')} ` + e.message, true); }
    }
  }
  cm.on('paste', (c, e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.length) { e.preventDefault(); uploadFiles(files); }
  });
  cm.on('drop', (c, e) => {
    if (dropIntoEditor(c, e)) return;
    const files = [...(e.dataTransfer?.files || [])];
    if (files.length) { e.preventDefault(); uploadFiles(files); }
  });
  $('#fileInput').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; (imgUploadHook || uploadFiles)(f); imgUploadHook = null; });

  // ---------- Bild einfügen: Hochladen · Aus den Notizen · Per Link ----------
  let imgUploadHook = null;
  const IMG_RE = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;
  function openImageDialog() {
    if (!state.current) return;
    const ed = E(), sels = ed.listSelections(), selText = ed.getSelection();
    let tab = ['upload', 'intern', 'link'].includes(store.get('imgTab')) ? store.get('imgTab') : 'upload';
    const images = state.files.filter(f => IMG_RE.test(f.path)).sort((a, b) => (b.mtime || 0) - (a.mtime || 0) || a.path.localeCompare(b.path));
    let done = false;
    const m = modal({
      title: tx('Bild einfügen'), wide: true,
      body: `<div class="seg img-tabs" role="tablist">
          <button data-tab="upload" role="tab"><svg><use href="#i-upload"/></svg>${tx('Hochladen')}</button>
          <button data-tab="intern" role="tab"><svg><use href="#i-files"/></svg>${tx('Aus den Notizen')} <span class="img-count">${images.length}</span></button>
          <button data-tab="link" role="tab"><svg><use href="#i-link"/></svg>${tx('Per Link')}</button>
        </div>
        <section class="img-pane" data-pane="upload">
          <label class="img-drop" tabindex="0">
            <svg><use href="#i-upload"/></svg>
            ${tx('<b>Bild hierher ziehen oder klicken zum Auswählen</b>')}
            <span>${tx`PNG, JPG, GIF, WebP, SVG, AVIF oder BMP · wird in <code>attachments/</code> gespeichert. Mehrere Bilder auf einmal gehen auch – genauso wie Einfügen mit ${esc(MOD)}V.`}</span>
          </label>
        </section>
        <section class="img-pane" data-pane="intern">
          <div class="img-search"><svg><use href="#i-search"/></svg><input id="imgQ" placeholder="${tx('Bilder durchsuchen …')}" autocomplete="off"></div>
          <div class="img-grid">${images.map(f => `
            <button class="img-tile" data-path="${esc(f.path)}" title="${esc(f.path)}">
              <span class="img-thumb"><img loading="lazy" src="/files/${esc(encPath(f.path))}" alt=""></span>
              <span class="img-name">${esc(basename(f.path))}</span><span class="img-dir">${esc(displayDir(f.path))}</span>
            </button>`).join('') || ''}</div>
          <div class="img-empty"${images.length ? ' hidden' : ''}>${images.length ? tx('Kein Bild gefunden.') : tx('Noch keine Bilder in deinen Notizen – lade eins im Reiter „Hochladen“ hoch.')}</div>
        </section>
        <section class="img-pane" data-pane="link">
          <div class="field"><label for="imgUrl">${tx('Bildadresse')}</label><input id="imgUrl" type="url" placeholder="https://example.com/${tx('bild.png')}" autocomplete="off"></div>
          <div class="row2">
            <div class="field"><label for="imgAlt">${tx('Beschreibung')}</label><input id="imgAlt" placeholder="${tx('Was ist zu sehen?')}" value="${esc(selText.split('\n')[0])}"></div>
            <div class="field"><label for="imgTitle">${tx('Titel <small>(optional, beim Überfahren)</small>')}</label><input id="imgTitle"></div>
          </div>
          <div class="img-preview"><span>${tx('Vorschau erscheint, sobald eine Adresse eingegeben ist.')}</span></div>
          <div class="m-err" hidden></div>
          <div class="img-note">${tx('Das Bild wird nicht kopiert, sondern bei jedem Anzeigen von dieser Adresse geladen. Ist es dort weg, fehlt es auch in der Notiz.')}</div>
        </section>`,
      foot: `<span class="img-foot-hint"></span><button class="btn" data-cancel>${tx('Abbrechen')}</button><button class="btn primary" data-insert hidden>${tx('Einfügen')}</button>`,
      onClose: () => { if (!done) { ed.focus(); ed.setSelections(sels); } },
    });
    m.box.classList.add('img-modal');
    const box = m.box;
    const insert = md => {
      done = true; m.close();
      ed.focus(); ed.setSelections(sels);
      const c = ed.getCursor('from'), line = ed.getLine(c.line), before = line.slice(0, c.ch);
      ed.replaceSelection((before && !/\s$/.test(before) ? ' ' : '') + md);
      cm.changeGeneration(true);
    };
    const show = t => {
      tab = t; store.set('imgTab', t);
      box.querySelectorAll('.img-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
      box.querySelectorAll('.img-pane').forEach(p => p.hidden = p.dataset.pane !== t);
      box.querySelector('[data-insert]').hidden = t !== 'link';
      box.querySelector('.img-foot-hint').textContent = t === 'intern' ? tx('Klick auf ein Bild fügt es ein.') : '';
      setTimeout(() => (t === 'link' ? $('#imgUrl') : t === 'intern' ? $('#imgQ') : box.querySelector('.img-drop'))?.focus(), 20);
    };
    box.querySelector('.img-tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab); };
    box.querySelector('[data-cancel]').onclick = m.close;
    // Hochladen
    const drop = box.querySelector('.img-drop');
    const upload = files => {
      files = filterUploads(files, true);
      if (!files.length) return;
      imgUploadHook = null;
      done = true; m.close(); ed.focus(); ed.setSelections(sels); uploadFiles(files, true);
    };
    drop.onclick = e => { e.preventDefault(); imgUploadHook = upload; $('#fileInput').click(); };
    drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); drop.click(); } };
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => {
      e.preventDefault(); drop.classList.remove('over');
      const files = [...(e.dataTransfer?.files || [])];
      if (files.length) return upload(files);
      const info = isTreeDrag(e) && treeDragInfo(e);   // Bild aus dem Dateibaum hierher gezogen
      if (info && IMG_RE.test(info.path)) insert(markdownForPath(info.path, 'file'));
    };
    // Aus den Notizen
    const imgMd = path => {
      const rel = encPath(relativePath(dirname(state.current.path), path)).replace(/%2F/g, '/');
      return `![${selText.split('\n')[0] || basename(path).replace(/\.[^.]+$/, '')}](${rel})`;
    };
    box.querySelector('.img-grid').onclick = e => { const t = e.target.closest('.img-tile'); if (t) insert(imgMd(t.dataset.path)); };
    $('#imgQ').oninput = e => {
      const q = e.target.value.trim().toLowerCase(); let n = 0;
      box.querySelectorAll('.img-tile').forEach(t => { const hit = !q || t.dataset.path.toLowerCase().includes(q); t.hidden = !hit; n += hit; });
      const empty = box.querySelector('.img-empty'); empty.hidden = !!n || !images.length; empty.textContent = tx('Kein Bild gefunden.');
    };
    // Per Link
    const pv = box.querySelector('.img-preview');
    const urlOk = u => /^https?:\/\/\S+$/i.test(u);
    $('#imgUrl').oninput = debounce(() => {
      const u = $('#imgUrl').value.trim(); m.err('');
      if (!u) { pv.innerHTML = `<span>${tx('Vorschau erscheint, sobald eine Adresse eingegeben ist.')}</span>`; return; }
      if (!urlOk(u)) { pv.innerHTML = `<span>${tx('Die Adresse muss mit https:// oder http:// beginnen.')}</span>`; return; }
      pv.innerHTML = `<span>${tx('Lade Vorschau …')}</span>`;
      const img = new Image();
      img.onload = () => { pv.innerHTML = ''; pv.appendChild(img); };
      img.onerror = () => { pv.innerHTML = `<span class="warn">${tx('Unter dieser Adresse wurde kein Bild gefunden – einfügen geht trotzdem.')}</span>`; };
      img.referrerPolicy = 'no-referrer';
      img.src = u;
    }, 350);
    const doLink = () => {
      const u = $('#imgUrl').value.trim();
      if (!urlOk(u)) { m.err(tx('Bitte eine vollständige Adresse mit https:// eingeben.')); return $('#imgUrl').focus(); }
      const alt = $('#imgAlt').value.trim().replace(/[\[\]]/g, '') || tx('Bild');
      const title = $('#imgTitle').value.trim().replace(/"/g, '“');
      insert(`![${alt}](${u.replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29')}${title ? ` "${title}"` : ''})`);
    };
    box.querySelector('[data-insert]').onclick = doLink;
    box.querySelectorAll('[data-pane="link"] input').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doLink(); } }));
    show(tab);
  }

  // ---------- Markdown-Vorschau ----------
  function resolveWiki(target) {
    const t = target.trim().replace(/\.md$/i, '').toLowerCase();
    const md = state.files.filter(f => f.md);
    return md.find(f => stripMd(f.path).toLowerCase() === t)
      || (state.current && md.find(f => stripMd(f.path).toLowerCase() === joinPath(dirname(state.current.path), t).toLowerCase()))
      || md.find(f => stripMd(f.name).toLowerCase() === basename(t));
  }

  marked.use({
    gfm: true, breaks: false,
    extensions: [{
      name: 'wikilink', level: 'inline',
      start: src => src.indexOf('[['),
      tokenizer(src) {
        const m = /^\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/.exec(src);
        if (m) return { type: 'wikilink', raw: m[0], target: m[1].trim(), label: (m[2] || m[1]).trim() };
      },
      renderer(t) {
        const hit = resolveWiki(t.target);
        return `<a href="#" class="wikilink${hit ? '' : ' missing'}" data-wiki="${esc(t.target)}" title="${hit ? esc(hit.path) : tx('Neue Notiz anlegen')}">${esc(t.label)}</a>`;
      },
    }, {
      name: 'hashtag', level: 'inline',
      start(src) { const m = src.match(/(^|[\s(])#[\p{L}\p{N}_]/u); return m ? m.index + m[1].length : undefined; },
      tokenizer(src) {
        const m = /^#([\p{L}\p{N}_][\p{L}\p{N}_\-/]*)/u.exec(src);
        if (m && !/^\d+$/.test(m[1])) return { type: 'hashtag', raw: m[0], tag: m[1] };
      },
      renderer(t) { const k = t.tag.toLowerCase().replace(/[-/]+$/, ''); return `<a href="#" class="hashtag" data-tag="${esc(k)}" style="--tag-h:${tagHue(k)}">${esc(t.tag)}</a>`; },
    }, {
      // Hinweis-Boxen: > [!NOTE] Titel   (mit - oder + einklappbar: > [!TIP]- Titel)
      name: 'callout', level: 'block',
      start(src) { const m = src.match(/^ {0,3}> ?\[!/m); return m ? m.index : undefined; },
      tokenizer(src) {
        const m = /^(?: {0,3}>[^\n]*(?:\n|$))+/.exec(src);
        if (!m) return;
        const lines = m[0].replace(/\n$/, '').split('\n').map(l => l.replace(/^ {0,3}> ?/, ''));
        const h = /^\[!([A-Za-z]+)\]([+-]?)[ \t]*(.*)$/.exec(lines[0]);
        if (!h) return;
        const t = { type: 'callout', raw: m[0], kind: h[1].toLowerCase(), fold: h[2], title: h[3].trim(), tokens: [] };
        t.titleTokens = this.lexer.inlineTokens(t.title);
        this.lexer.blockTokens(lines.slice(1).join('\n'), t.tokens);
        return t;
      },
      renderer(t) {
        const [cls, label] = calloutType(t.kind);
        const title = t.title ? this.parser.parseInline(t.titleTokens) : esc(label);
        const head = `<svg><use href="#ci-${cls}"/></svg><span>${title}</span>`;
        const body = t.tokens.length ? `<div class="co-body">${this.parser.parse(t.tokens)}</div>` : '';
        if (t.fold) return `<details class="callout co-${cls}"${t.fold === '+' ? ' open' : ''}><summary class="co-title">${head}</summary>${body}</details>`;
        return `<div class="callout co-${cls}"><div class="co-title">${head}</div>${body}</div>`;
      },
    }, {
      // Fußnoten-Definition: [^1]: Text
      name: 'fndef', level: 'block',
      start(src) { const m = src.match(/^\[\^[^\]\s]+\]:/m); return m ? m.index : undefined; },
      tokenizer(src) {
        const m = /^\[\^([^\]\s]+)\]:[ \t]*([^\n]*(?:\n(?: {2,}|\t)[^\n]*)*)(?:\n+|$)/.exec(src);
        if (!m) return;
        return { type: 'fndef', raw: m[0], id: m[1], tokens: this.lexer.inlineTokens(m[2].replace(/\n\s+/g, ' ')) };
      },
      renderer(t) {
        const n = fn.map.get(t.id) || '?';
        return `<div class="fn-def" id="fn-${esc(t.id)}"><span class="fn-num">${n}</span><div class="fn-text">${this.parser.parseInline(t.tokens)}</div>`
          + `<a href="#" class="fn-back" data-anchor="fnref-${esc(t.id)}" title="${tx('Zurück zum Text')}">↩</a></div>`;
      },
    }, {
      // Fußnoten-Verweis: [^1]
      name: 'fnref', level: 'inline',
      start(src) { const i = src.indexOf('[^'); return i < 0 ? undefined : i; },
      tokenizer(src) {
        const m = /^\[\^([^\]\s]+)\](?!:)/.exec(src);
        if (m) return { type: 'fnref', raw: m[0], id: m[1] };
      },
      renderer(t) {
        const n = fn.map.get(t.id) || '?';
        const first = !fn.seen.has(t.id); fn.seen.add(t.id);
        const tip = fn.defs.get(t.id) || tx('Fußnote fehlt');
        return `<sup class="fn-ref"${first ? ` id="fnref-${esc(t.id)}"` : ''}><a href="#" data-anchor="fn-${esc(t.id)}" title="${esc(tip)}">${n}</a></sup>`;
      },
    }, {
      name: 'spoiler', level: 'block',
      start(src) { const m = src.match(/^:::[ \t]*spoiler/im); return m ? m.index : undefined; },
      tokenizer(src) {
        const m = /^:::[ \t]*spoiler\b[ \t]*([^\n]*)\n((?:[\s\S]*?\n)?):::[ \t]*(?:\n+|$)/i.exec(src);
        if (!m) return;
        const t = { type: 'spoiler', raw: m[0], title: m[1].trim(), tokens: [] };
        this.lexer.blockTokens(m[2], t.tokens);
        return t;
      },
      renderer(t) {
        return `<details class="spoiler"><summary><span>${esc(t.title || 'Spoiler')}</span><span class="sp-hint">${tx('Zum Anzeigen klicken')}</span></summary><div class="spoiler-body">${this.parser.parse(t.tokens)}</div></details>`;
      },
    }, {
      // Formel als Block: $$ … $$ (auch mehrzeilig)
      name: 'mathblock', level: 'block',
      start(src) { const m = src.match(/^ {0,3}\$\$/m); return m ? m.index : undefined; },
      tokenizer(src) {
        const m = /^ {0,3}\$\$([\s\S]+?)\$\$[ \t]*(?:\n+|$)/.exec(src);
        if (m) return { type: 'mathblock', raw: m[0], tex: m[1].trim() };
      },
      renderer(t) { return `<div class="math math-block" data-tex="${esc(encodeURIComponent(t.tex))}">${esc(t.tex)}</div>\n`; },
    }, {
      // Formel im Text: $ … $ (nicht bei Geldbeträgen wie „5$ und 10$“)
      name: 'mathinline', level: 'inline',
      start: src => src.indexOf('$'),
      tokenizer(src) {
        let m = /^\$\$((?:\\.|[^\\$])+?)\$\$/.exec(src);
        if (m) return { type: 'mathinline', raw: m[0], tex: m[1].trim(), display: true };
        m = /^\$(?!\s)((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d)/.exec(src);
        if (m) return { type: 'mathinline', raw: m[0], tex: m[1], display: false };
      },
      renderer(t) { return `<span class="math math-inline${t.display ? ' math-display' : ''}" data-tex="${esc(encodeURIComponent(t.tex))}">${esc(t.tex)}</span>`; },
    }, {
      // Emoji-Kürzel wie :rocket: (GitHub-Namen)
      name: 'emoji', level: 'inline',
      start(src) { const m = src.match(/:[a-z0-9_+\-]+:/); return m ? m.index : undefined; },
      tokenizer(src) {
        const m = /^:([a-z0-9_+\-]+):/.exec(src);
        if (m && EMOJI_MAP.has(m[1])) return { type: 'emoji', raw: m[0], name: m[1] };
      },
      renderer(t) { return `<span class="emoji" title=":${esc(t.name)}:">${EMOJI_MAP.get(t.name)}</span>`; },
    }, {
      name: 'highlight', level: 'inline',
      start: src => src.indexOf('=='),
      tokenizer(src) {
        const m = /^==([^=\n]+)==/.exec(src);
        if (m) return { type: 'highlight', raw: m[0], text: m[1] };
      },
      renderer(t) { return `<mark>${esc(t.text)}</mark>`; },
    }],
  });

  // Jeder Tag bekommt eine feste Farbe (aus dem Namen berechnet)
  function tagHue(tag) {
    const t = String(tag).toLowerCase().split('/')[0];
    let h = 7;
    for (const ch of t) h = (h * 31 + ch.codePointAt(0)) % 3600;
    return Math.round(h / 10);
  }

  // Hinweis-Typen (GitHub + Obsidian, deutsche Beschriftung)
  function calloutType(k) {
    const map = {
      note: ['note', tx('Hinweis')], info: ['note', 'Info'], abstract: ['note', tx('Zusammenfassung')], summary: ['note', tx('Zusammenfassung')], tldr: ['note', tx('Kurzfassung')], todo: ['note', tx('Aufgabe')],
      tip: ['tip', tx('Tipp')], hint: ['tip', tx('Tipp')],
      important: ['important', tx('Wichtig')],
      warning: ['warning', tx('Warnung')], attention: ['warning', tx('Achtung')],
      caution: ['caution', tx('Achtung')], danger: ['caution', tx('Gefahr')], error: ['caution', tx('Fehler')], failure: ['caution', tx('Fehlgeschlagen')], fail: ['caution', tx('Fehlgeschlagen')], missing: ['caution', tx('Fehlt')],
      success: ['success', tx('Erledigt')], check: ['success', tx('Erledigt')], done: ['success', tx('Erledigt')],
      question: ['question', tx('Frage')], help: ['question', tx('Hilfe')], faq: ['question', 'FAQ'],
      example: ['example', tx('Beispiel')], quote: ['quote', tx('Zitat')], cite: ['quote', tx('Zitat')], bug: ['bug', 'Bug'],
    };
    return map[k] || ['note', k.charAt(0).toUpperCase() + k.slice(1)];
  }

  // Fußnoten: Nummern nach Reihenfolge des ersten Verweises (vor dem Rendern ermitteln)
  let fn = { map: new Map(), defs: new Map(), seen: new Set() };
  function scanFootnotes(text) {
    const map = new Map(), defs = new Map();
    let fence = false;
    for (const line of text.split('\n')) {
      if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
      if (fence) continue;
      const d = /^\[\^([^\]\s]+)\]:\s*(.*)$/.exec(line);
      if (d) { defs.set(d[1], d[2]); continue; }
      for (const m of line.replace(/`[^`]*`/g, '').matchAll(/\[\^([^\]\s]+)\]/g)) if (!map.has(m[1])) map.set(m[1], map.size + 1);
    }
    for (const id of defs.keys()) if (!map.has(id)) map.set(id, map.size + 1);
    fn = { map, defs, seen: new Set() };
  }

  // HTML-Kommentare als Block (<!-- ... -->) werden als Kommentar-Box angezeigt
  marked.use({
    renderer: {
      html(html, block) {
        const src = typeof html === 'object' ? html.text : html;
        const m = /^\s*<!--([\s\S]*?)-->\s*$/.exec(src);
        if (!m || (typeof html === 'object' ? !html.block : !block)) return src;
        let body = m[1].replace(/^[ \t]*\n/, '').replace(/\n[ \t]*$/, '');
        let who = '', when = '';
        // Kopfzeile „@Name · Datum“
        const nl = body.indexOf('\n'), line = (nl < 0 ? body : body.slice(0, nl)).trimStart(), dot = line.indexOf('·');
        if (line[0] === '@' && line.slice(1, dot < 0 ? undefined : dot)) {
          who = line.slice(1, dot < 0 ? undefined : dot).trim(); when = dot < 0 ? '' : line.slice(dot + 1).trim(); body = nl < 0 ? '' : body.slice(nl + 1);
        }
        body = body.replace(/^\s+|\s+$/g, '');
        return `<div class="cmt-box" data-raw="${esc(encodeURIComponent(src.trim()))}"><div class="cmt-head"><svg><use href="#i-comment"/></svg><span>${esc(who || tx('Kommentar'))}</span>${when ? `<span class="cmt-date">· ${esc(when)}</span>` : ''}</div>`
          + `<div class="cmt-body">${esc(body)}</div><div class="cmt-foot"><button class="cmt-resolve" type="button" title="${tx('Kommentar als erledigt entfernen')}"><svg><use href="#i-done"/></svg>${tx('Erledigt')}</button></div></div>`;
      },
    },
  });

  // Quellzeilen aller Aufgaben (außerhalb von Code-Blöcken), um Häkchen zurückzuschreiben
  function taskLines(text) {
    const lines = text.split('\n'), out = [];
    let fence = null;
    lines.forEach((l, i) => {
      const f = l.match(/^\s*(```|~~~)/);
      if (f) { fence = fence ? (l.trim().startsWith(fence) ? null : fence) : f[1]; return; }
      if (!fence && /^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]/.test(l)) out.push(i);
    });
    return out;
  }

  // Frontmatter (--- ... ---) am Dateianfang
  const FM_RE = /^---\n([\s\S]*?)\n---[ \t]*(\n|$)/;
  function parseFM(raw) {
    const data = [];
    const lines = raw.replace(/^---\n|\n---[ \t]*\n?$/g, '').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const kv = /^([\w-]+):\s*(.*)$/.exec(lines[i]);
      if (!kv) continue;
      let val = kv[2].trim();
      if (!val) { const list = []; while (i + 1 < lines.length && /^\s*-\s+/.test(lines[i + 1])) list.push(lines[++i].replace(/^\s*-\s+/, '').trim()); val = list; }
      else if (/^\[.*\]$/.test(val)) val = val.slice(1, -1).split(',').map(s => s.trim()).filter(Boolean);
      data.push([kv[1], val]);
    }
    return data;
  }
  function renderFM(raw) {
    const data = parseFM(raw);
    if (!data.length) return '';
    return '<dl class="props">' + data.map(([k, v]) => {
      const isTags = /^tags?$/i.test(k);
      let vals = Array.isArray(v) ? v : (isTags ? v.split(/[,\s]+/).filter(Boolean) : [v]);
      vals = vals.map(x => String(x).replace(/^["']|["']$/g, ''));
      const html = isTags
        ? vals.map(t => { const k = t.replace(/^#/, '').toLowerCase(); return `<a class="tag-pill" href="#" data-tag="${esc(k)}" style="--tag-h:${tagHue(k)}">${esc(t.replace(/^#/, ''))}</a>`; }).join('')
        : esc(vals.join(', '));
      return `<dt>${esc(k)}</dt><dd>${html}</dd>`;
    }).join('') + '</dl>';
  }

  // Nachbearbeitung gerenderter Markdown-Inhalte (Bilder, Links, Aufgaben)
  function decorate(root, text) {
    const noteDir = state.current ? dirname(state.current.path) : '';
    renderMath(root);
    prepareMermaid(root);
    highlightCode(root);
    // Code-Blöcke: Sprache + Kopieren-Button
    root.querySelectorAll('pre > code').forEach(code => {
      const pre = code.parentNode;
      if (pre.parentNode.classList.contains('code-wrap')) return;
      const wrap = document.createElement('div');
      wrap.className = 'code-wrap';
      const lang = ([...code.classList].find(c => c.startsWith('language-')) || '').slice(9);
      if (lang) { wrap.classList.add('has-lang'); wrap.insertAdjacentHTML('afterbegin', `<span class="code-lang">${esc(lang)}</span>`); }
      pre.replaceWith(wrap);
      wrap.appendChild(pre);
      wrap.insertAdjacentHTML('beforeend', `<button class="copy-btn" type="button" title="${tx('Code kopieren')}"><svg><use href="#i-copy2"/></svg><span>${tx('Kopieren')}</span></button>`);
    });
    root.querySelectorAll(':not(pre) > code').forEach(c => { c.title = tx('Klicken zum Kopieren'); });
    // Überschriften: Anker-IDs
    const used = new Map();
    root.querySelectorAll('h1, h2, h3, h4').forEach(h => {
      let id = 'h-' + (h.textContent.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'abschnitt');
      const n = used.get(id) || 0; used.set(id, n + 1);
      if (n) id += '-' + (n + 1);
      h.id = id;
    });
    root.querySelectorAll('img').forEach(img => {
      const src = img.getAttribute('src') || '';
      if (src && !/^([a-z]+:|\/|#|data:)/i.test(src)) img.src = '/files/' + encPath(normalizePath(joinPath(noteDir, safeDecode(src))));
      img.loading = 'lazy';
    });
    root.querySelectorAll('a[href]:not(.wikilink):not(.hashtag):not(.tag-pill)').forEach(a => {
      const href = a.getAttribute('href');
      if (/^[a-z]+:/i.test(href)) { a.target = '_blank'; a.rel = 'noopener'; return; }
      if (href.startsWith('#')) { if (!a.dataset.anchor && href.length > 1) a.dataset.anchor = href.slice(1); return; }
      const target = normalizePath(joinPath(noteDir, safeDecode(href.split('#')[0])));
      if (/\.md$/i.test(target)) a.dataset.note = target;
      else { a.href = '/files/' + encPath(target); a.target = '_blank'; }
    });
    const lines = taskLines(text);
    root.querySelectorAll('input[type=checkbox]').forEach((cb, i) => {
      cb.disabled = false;
      cb.dataset.line = lines[i];
      const li = cb.closest('li');
      if (li) {
        li.classList.add('task');
        if (cb.checked) li.classList.add('done');
        const span = document.createElement('span');
        while (cb.nextSibling) span.appendChild(cb.nextSibling);
        cb.parentNode.appendChild(span);
      }
    });
  }
  // ---------- Mermaid-Diagramme (Bibliothek wird nur bei Bedarf geladen) ----------
  let mermaidLoad = null, mermaidTheme = null, mermaidSeq = 0;
  const mermaidCache = new Map(); // theme + code -> svg
  let katexLoad = null;
  function loadKatex() {
    if (window.katex) return Promise.resolve(window.katex);
    if (!katexLoad) katexLoad = new Promise((resolve, reject) => {
      const l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = 'vendor/katex/katex.min.css';
      document.head.appendChild(l);
      const s = document.createElement('script');
      s.src = 'vendor/katex/katex.min.js';
      s.onload = () => resolve(window.katex);
      s.onerror = () => { katexLoad = null; reject(new Error(tx('KaTeX konnte nicht geladen werden'))); };
      document.head.appendChild(s);
    });
    return katexLoad;
  }
  function renderMath(root) {
    const els = [...root.querySelectorAll('.math[data-tex]:not(.math-done)')];
    if (!els.length) return;
    const draw = k => {
      for (const el of els) {
        let tex = ''; try { tex = decodeURIComponent(el.dataset.tex); } catch { tex = el.dataset.tex; }
        const display = el.classList.contains('math-block') || el.classList.contains('math-display');
        try {
          k.render(tex, el, { displayMode: display, throwOnError: true, strict: 'ignore', trust: false, output: 'htmlAndMathml' });
          el.classList.add('math-done'); el.title = '';
        } catch (e) {
          el.classList.add('math-done', 'math-error');
          el.textContent = tex;
          el.title = `${tx('Formel-Fehler:')} ` + String(e.message || e).replace(/^KaTeX parse error: /, '');
        }
      }
    };
    if (window.katex) draw(window.katex);   // schon geladen → sofort (kein Flackern in der Live-Ansicht)
    else loadKatex().then(draw).catch(() => els.forEach(el => el.classList.add('math-error')));
  }
  function loadMermaid() {
    if (window.mermaid) return Promise.resolve(window.mermaid);
    if (!mermaidLoad) mermaidLoad = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/mermaid.min.js';
      s.onload = () => resolve(window.mermaid);
      s.onerror = () => { mermaidLoad = null; reject(new Error(tx('Mermaid konnte nicht geladen werden'))); };
      document.head.appendChild(s);
    });
    return mermaidLoad;
  }
  function mermaidConfig(dark) {
    const v = dark
      ? { primaryColor: '#2a2a40', primaryBorderColor: '#8b8bff', primaryTextColor: '#e8e6e3', lineColor: '#9a98a6', secondaryColor: '#23302b', tertiaryColor: '#24242a', textColor: '#e8e6e3', mainBkg: '#2a2a40', noteBkgColor: '#3a3420', noteTextColor: '#e8e6e3', edgeLabelBackground: '#1e1e22' }
      : { primaryColor: '#eeeefc', primaryBorderColor: '#5b5bd6', primaryTextColor: '#24221f', lineColor: '#8a857c', secondaryColor: '#e8f5ee', tertiaryColor: '#f6f4f0', textColor: '#24221f', mainBkg: '#eeeefc', noteBkgColor: '#fff6d6', noteTextColor: '#24221f', edgeLabelBackground: '#ffffff' };
    // Farben aus dem gewählten Design übernehmen (nur deckende Farben – Mermaid rechnet damit)
    const cs = getComputedStyle(document.documentElement), solid = k => { const x = cs.getPropertyValue(k).trim(); return /^#[0-9a-f]{3,8}$/i.test(x) ? x : null; };
    const pick = (key, cssVar) => { const c = solid(cssVar); if (c) v[key] = c; };
    pick('primaryBorderColor', '--accent'); pick('primaryTextColor', '--text'); pick('textColor', '--text'); pick('noteTextColor', '--text');
    pick('lineColor', '--text-3'); pick('primaryColor', '--code-bg'); pick('mainBkg', '--code-bg'); pick('tertiaryColor', '--sidebar'); pick('edgeLabelBackground', '--bg-elev');
    // look/layout ausdrücklich: Seit Mermaid 12 sind andere Vorgaben Standard, bestehende Diagramme sähen sonst anders aus
    return { startOnLoad: false, securityLevel: 'strict', look: 'classic', layout: 'dagre', theme: 'base', darkMode: dark,
      fontFamily: getComputedStyle(document.body).fontFamily, themeVariables: { ...v, darkMode: dark, fontSize: '14px' } };
  }
  // Ersetzt ```mermaid-Blöcke durch Platzhalter und zeichnet sie danach
  function prepareMermaid(root) {
    const codes = [...root.querySelectorAll('pre > code.language-mermaid')];
    if (!codes.length) return;
    const theme = (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light') + ':' + (document.documentElement.dataset.design || 'standard');
    const jobs = [];
    for (const code of codes) {
      const src = code.textContent.replace(/\n$/, '');
      const box = document.createElement('div');
      box.className = 'mermaid-box';
      const cached = mermaidCache.get(theme + '\n' + src);
      if (cached) box.innerHTML = cached;
      else { box.innerHTML = `<div class="mermaid-loading">${tx('Diagramm wird gezeichnet…')}</div>`; jobs.push({ box, src }); }
      code.parentNode.replaceWith(box);
    }
    if (!jobs.length) return;
    loadMermaid().then(async mm => {
      if (mermaidTheme !== theme) { mm.initialize(mermaidConfig(theme.startsWith('dark'))); mermaidTheme = theme; }
      for (const { box, src } of jobs) {
        try {
          const { svg } = await mm.render('mmd-' + (++mermaidSeq), src);
          mermaidCache.set(theme + '\n' + src, svg);
          if (mermaidCache.size > 200) mermaidCache.delete(mermaidCache.keys().next().value);
          box.innerHTML = svg;
        } catch (e) {
          const msg = String(e && (e.message || e.str) || e).split('\n').slice(0, 4).join('\n');
          box.innerHTML = `<div class="mermaid-error">${tx('<b>Diagramm konnte nicht gezeichnet werden</b>')}<pre>${esc(msg)}</pre></div>`;
          document.getElementById('dmmd-' + mermaidSeq)?.remove();
        }
      }
    }).catch(e => jobs.forEach(j => { j.box.innerHTML = `<div class="mermaid-error">${esc(e.message)}</div>`; }));
  }

  // Syntax-Hervorhebung (highlight.js, lokal eingebunden)
  function highlightCode(root) {
    if (!window.hljs) return;
    root.querySelectorAll('pre > code[class*="language-"]').forEach(code => {
      if (code.dataset.hl) return;
      const lang = ([...code.classList].find(c => c.startsWith('language-')) || '').slice(9).toLowerCase();
      if (!lang || !hljs.getLanguage(lang)) return;
      try {
        code.innerHTML = hljs.highlight(code.textContent, { language: lang, ignoreIllegals: true }).value;
        code.classList.add('hljs');
        code.dataset.hl = '1';
      } catch {}
    });
  }
  // HTML aus Notizen bereinigen. Zusätzlich zu DOMPurify: Notizen dürfen die App nicht nachbauen oder überdecken
  // (keine Formulare, kein <style>, keine fest positionierten Elemente) und keine IDs der App belegen.
  const SAFE_ID = /^(fn|fnref)-\S+$/;   // Fußnoten dürfen auch Umlaute, Punkte usw. im Namen haben
  // Geprüft wird, was der Browser versteht, nicht der Rohtext: „pos\\69tion“ und „position/**/:“ bedeuten dasselbe.
  // Zusätzlich hält „contain: layout“ (app.css) alles innerhalb der Notiz.
  const BAD_STYLE = /position\s*:|url\s*\(|expression\s*\(|behavior\s*:|-moz-binding|@import|z-index\s*:/i;
  DOMPurify.addHook('uponSanitizeElement', (node, data) => {
    const t = data.tagName;
    if (t === 'input' && !/^checkbox$/i.test(node.getAttribute('type') || '')) node.parentNode && node.parentNode.removeChild(node);
    if (t === 'button' && !(node.classList && node.classList.contains('cmt-resolve'))) node.parentNode && node.parentNode.removeChild(node);
  });
  DOMPurify.addHook('afterSanitizeAttributes', node => {
    if (node.hasAttribute('id') && !SAFE_ID.test(node.getAttribute('id'))) node.removeAttribute('id');
    if (node.hasAttribute('name')) node.removeAttribute('name');
    if (node.hasAttribute('style')) {
      const css = node.style ? node.style.cssText : '';
      if (!css || BAD_STYLE.test(css)) node.removeAttribute('style'); else node.setAttribute('style', css);
    }
    if (node.tagName === 'INPUT') { node.setAttribute('disabled', ''); node.removeAttribute('form'); }
    if (node.tagName === 'A' && node.hasAttribute('target')) node.setAttribute('rel', 'noopener noreferrer');
  });
  const sanitize = html => DOMPurify.sanitize(html, {
    ADD_ATTR: ['target'], ADD_TAGS: ['use'], ADD_URI_SAFE_ATTR: [],
    FORBID_TAGS: ['style', 'form', 'textarea', 'select', 'option', 'link', 'meta', 'base', 'dialog', 'object', 'embed', 'iframe', 'frame', 'frameset'],
    FORBID_ATTR: ['formaction', 'action', 'autofocus'],
  });

  function renderPreview() {
    if (!state.current) return;
    const text = cm.getValue();
    scanFootnotes(text);
    const fm = FM_RE.exec(text);
    const body = fm ? text.slice(fm[0].length) : text;
    const pv = $('#preview');
    pv.innerHTML = sanitize((fm ? renderFM(fm[0]) : '') + marked.parse(body));
    decorate(pv, text);
    buildOutline();
    updateStats(text);
  }

  // ---------- Eigenes Rechtsklick-Menü (mit Untermenüs) ----------
  // Umschalt + Rechtsklick öffnet weiterhin das normale Browser-Menü (z. B. für Rechtschreibvorschläge).
  let ctxEl = null;
  function closeCtx() { if (ctxEl) { ctxEl.remove(); ctxEl = null; document.removeEventListener('keydown', ctxKey, true); } }
  function ctxKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeCtx(); } }
  function buildCtxList(items, level) {
    const ul = document.createElement('div');
    ul.className = 'ctx-list';
    for (const it of items) {
      if (it === '-') { ul.appendChild(Object.assign(document.createElement('hr'), {})); continue; }
      if (it.head) { const h = document.createElement('div'); h.className = 'ctx-head'; h.textContent = it.head; ul.appendChild(h); continue; }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ctx-item' + (it.danger ? ' danger' : '') + (it.sub ? ' has-sub' : '');
      b.disabled = !!it.disabled;
      b.innerHTML = `<span class="ctx-ic">${it.icon ? `<svg><use href="#${it.icon}"/></svg>` : (it.glyph ? `<b>${esc(it.glyph)}</b>` : '')}</span>`
        + `<span class="ctx-lb">${esc(it.label)}</span>`
        + (it.kbd ? `<span class="ctx-kb">${esc(it.kbd)}</span>` : '')
        + (it.sub ? '<svg class="ctx-arrow"><use href="#i-chev"/></svg>' : '');
      b.addEventListener('mousedown', e => e.preventDefault()); // Fokus/Markierung im Editor behalten
      if (it.sub) {
        const open = () => {
          ul.querySelectorAll(':scope > .ctx-item.open').forEach(x => { if (x !== b) { x.classList.remove('open'); x._sub?.remove(); x._sub = null; } });
          if (b._sub) return;
          const sub = buildCtxList(it.sub, level + 1);
          sub.classList.add('ctx-sub');
          ctxEl.appendChild(sub);
          const r = b.getBoundingClientRect(), sr = sub.getBoundingClientRect();
          let x = r.right + 2; if (x + sr.width > innerWidth - 6) x = r.left - sr.width - 2;
          let y = r.top - 5; if (y + sr.height > innerHeight - 6) y = Math.max(6, innerHeight - sr.height - 6);
          sub.style.left = x + 'px'; sub.style.top = y + 'px';
          b._sub = sub; b.classList.add('open');
          sub._parent = b;
        };
        b.addEventListener('mouseenter', () => { clearTimeout(b._t); b._t = setTimeout(open, 90); });
        b.addEventListener('click', open);
      } else {
        b.addEventListener('mouseenter', () => {
          ul.querySelectorAll(':scope > .ctx-item.open').forEach(x => { x.classList.remove('open'); x._sub?.remove(); x._sub = null; });
        });
        b.addEventListener('click', () => { closeCtx(); it.action && it.action(); });
      }
      ul.appendChild(b);
    }
    // Untermenüs eines geschlossenen Zweigs mit entfernen
    const obs = new MutationObserver(() => { if (!ul.isConnected) { ul.querySelectorAll('.ctx-item.open').forEach(x => x._sub?.remove()); obs.disconnect(); } });
    setTimeout(() => ctxEl && obs.observe(ctxEl, { childList: true }), 0);
    return ul;
  }
  let ctxOpenedAt = 0;
  // Scrollen schließt das Menü – aber nicht ein verspätetes Scroll-Ereignis direkt nach dem Öffnen
  const closeCtxOnScroll = e => { if (ctxEl && Date.now() - ctxOpenedAt > 300 && !(e.target instanceof Element && e.target.closest('.ctx'))) closeCtx(); };
  function openCtx(x, y, items) {
    closeCtx(); hideMenu();
    ctxOpenedAt = Date.now();
    ctxEl = document.createElement('div');
    ctxEl.className = 'ctx';
    document.body.appendChild(ctxEl);
    const list = buildCtxList(items, 0);
    ctxEl.appendChild(list);
    const r = list.getBoundingClientRect();
    list.style.left = Math.min(x, innerWidth - r.width - 6) + 'px';
    list.style.top = (y + r.height > innerHeight - 6 ? Math.max(6, y - r.height) : y) + 'px';
    document.addEventListener('keydown', ctxKey, true);
  }
  document.addEventListener('mousedown', e => { if (ctxEl && !e.target.closest('.ctx')) closeCtx(); }, true);
  window.addEventListener('blur', closeCtx);
  window.addEventListener('resize', closeCtx);
  document.addEventListener('scroll', closeCtxOnScroll, true);

  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; }
    catch {
      const ta = Object.assign(document.createElement('textarea'), { value: t });
      ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy'); ta.remove(); return ok;
    }
  }
  const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : tx('Strg+');
  function insertCalloutType(type, label) {
    const ed = E(), sel = ed.getSelection();
    if (sel) { ed.replaceSelection(`> [!${type}] ${label}\n` + sel.split('\n').map(l => '> ' + l).join('\n')); ed.focus(); }
    else insertBlock(`> [!${type}] ${label}\n> Text\n`, `> [!${type}] ${label}\n> `.length, `> [!${type}] ${label}\n> Text`.length);
  }
  function editorCtxItems(ed) {
    const sel = ed.somethingSelected(), live = ed === liveEd;
    const run = c => () => { ed.focus(); cmd[c](); };
    const items = [
      { icon: 'i-cut', label: tx('Ausschneiden'), kbd: MOD + 'X', disabled: !sel, action: async () => { if (await copyText(ed.getSelection())) { ed.replaceSelection(''); ed.focus(); } } },
      { icon: 'i-copy', label: tx('Kopieren'), kbd: MOD + 'C', disabled: !sel, action: async () => { await copyText(ed.getSelection()); ed.focus(); } },
      { icon: 'i-paste', label: tx('Einfügen¦Zwischenablage'), kbd: MOD + 'V', action: async () => {
        try { const t = await navigator.clipboard.readText(); ed.replaceSelection(t); ed.focus(); }
        catch { ed.focus(); toast(tx`Der Browser erlaubt das Einfügen hier nicht – bitte ${MOD}V verwenden.`); }
      } },
      '-',
      { icon: 'i-bold', label: tx('Fett'), kbd: MOD + 'B', action: run('bold') },
      { icon: 'i-italic', label: tx('Kursiv'), kbd: MOD + 'I', action: run('italic') },
      { icon: 'i-code', label: 'Code', action: run('code') },
      { icon: 'i-strike', label: tx('Durchgestrichen'), action: run('strike') },
      { icon: 'i-mark', label: tx('Hervorheben'), action: () => { ed.focus(); wrap('==', '==', tx('markiert')); } },
      { icon: 'i-link', label: 'Link', kbd: MOD + 'L', action: run('link') },
      '-',
      { glyph: 'H', label: tx('Überschrift'), sub: [[0, tx('Normaler Text')], [1, tx('Überschrift 1')], [2, tx('Überschrift 2')], [3, tx('Überschrift 3')], [4, tx('Überschrift 4')], [5, tx('Überschrift 5')], [6, tx('Überschrift 6')]]
        .map(([n, t]) => ({ glyph: n ? 'H' + n : '¶', label: t, action: () => { ed.focus(); setHeading(n); updateHeadLabel(); } })) },
      { icon: 'i-list', label: tx('Liste & Zitat'), sub: [
        { icon: 'i-list', label: tx('Aufzählung'), action: run('ul') },
        { icon: 'i-olist', label: tx('Nummerierte Liste'), action: run('ol') },
        { icon: 'i-check', label: tx('Aufgabe'), action: run('task') },
        { icon: 'i-quote', label: tx('Zitat'), action: run('quote') },
      ] },
      { icon: 'i-plus', label: tx('Hinzufügen'), sub: [
        { head: 'Markdown' },
        { icon: 'i-image', label: tx('Bild …'), action: run('image') },
        { icon: 'i-codeblock', label: tx('Code-Block'), action: run('codeblock') },
        { icon: 'i-hr', label: tx('Trennlinie'), action: run('hr') },
        { head: 'GitHub' },
        { icon: 'i-table', label: tx('Tabelle'), action: run('table') },
        { icon: 'i-callout', label: tx('Hinweis-Box'), sub: Object.entries(CALLOUT_MENU).map(([type, [label, icon]]) => ({ icon, label, action: () => { ed.focus(); insertCalloutType(type, label); } })) },
        { icon: 'i-footnote', label: tx('Fußnote'), action: run('footnote') },
        { icon: 'i-diagram', label: tx('Diagramm'), sub: Object.entries(DIAGRAMS).map(([label, code]) => ({ icon: 'i-diagram', label, action: () => { ed.focus(); insertBlock('```mermaid\n' + code + '\n```\n', 11, 11 + code.length); } })) },
        { icon: 'i-math', label: tx('Formel'), sub: [
          { icon: 'i-math', label: tx('Im Text   $ … $'), action: () => { ed.focus(); const s0 = ed.getSelection(); if (s0) ed.replaceSelection('$' + s0 + '$'); else { const c = ed.getCursor(); ed.replaceRange('$x^2$', c); ed.setSelection({ line: c.line, ch: c.ch + 1 }, { line: c.line, ch: c.ch + 4 }); } } },
          { icon: 'i-math', label: tx('Als Block   $$ … $$'), action: () => { ed.focus(); insertBlock('$$\nx^2\n$$\n', 3, 6); } },
          { icon: 'i-math', label: tx('Bruch'), action: () => { ed.focus(); insertTex('\\frac{a}{b}'); } },
          { icon: 'i-math', label: tx('Wurzel'), action: () => { ed.focus(); insertTex('\\sqrt{x}'); } },
        ] },
        { icon: 'i-emoji', label: 'Emoji …', action: run('emoji') },
        { head: 'Extras' },
        { icon: 'i-brackets', label: tx('Wiki-Link'), action: run('wikilink') },
        { icon: 'i-spoiler', label: tx('Spoiler-Box'), action: run('spoiler') },
        { icon: 'i-comment', label: tx('Kommentar'), action: run('comment') },
      ] },
      '-',
      { icon: 'i-select', label: tx('Alles markieren'), kbd: MOD + 'A', action: () => { ed.focus(); ed.execCommand('selectAll'); } },
    ];
    if (!live) items.push('-',
      { icon: 'i-chev', label: tx('Hier zuklappen / aufklappen'), kbd: MOD + '⇧[', action: () => { ed.foldCode(ed.getCursor()); ed.focus(); } },
      { icon: 'i-chev', label: tx('Alle Überschriften zuklappen'), action: () => { foldAllHeads(ed); ed.focus(); } },
      { icon: 'i-chev', label: tx('Alles aufklappen'), action: () => { unfoldAll(ed); ed.focus(); } });
    if (live) items.push({ icon: 'i-check', label: tx('Bearbeiten beenden'), kbd: 'Esc', action: () => finishLiveEdit() });
    items.push({ icon: 'i-help', label: tx('Markdown-Hilfe …'), action: () => openHelp() });
    return items;
  }
  // Alle Abschnitte zuklappen – eine einzelne Titel-Überschrift ganz oben bleibt offen, damit man die Gliederung sieht
  function foldAllHeads(ed) {
    unfoldAll(ed);
    const heads = [], fold = CodeMirror.fold.mdnotes;
    let fence = null;
    for (let i = 0; i < ed.lineCount(); i++) {
      const t = ed.getLine(i), g = t.match(FENCE_RE);
      if (g) { fence = fence ? (g[1][0] === fence ? null : fence) : g[1][0]; continue; }
      const m = !fence && t.match(HEAD_RE);
      if (m) heads.push({ i, lvl: m[1].length });
    }
    if (!heads.length) return;
    const min = Math.min(...heads.map(h => h.lvl));
    const target = heads.filter(h => h.lvl === min).length === 1 && heads.some(h => h.lvl > min) ? heads.filter(h => h.lvl > min).reduce((a, h) => Math.min(a, h.lvl), 9) : min;
    ed.operation(() => { for (const h of heads) if (h.lvl === target && fold(ed, CodeMirror.Pos(h.i, 0))) ed.foldCode(CodeMirror.Pos(h.i, 0), null, 'fold'); });
  }
  function unfoldAll(ed) {
    ed.operation(() => { for (const m of ed.getAllMarks()) if (m.__isFold) m.clear(); });
  }
  function editorContextMenu(ed, e) {
    if (e.shiftKey || !canWrite()) return;   // Umschalt = normales Browser-Menü
    e.preventDefault();
    // Cursor an die Klickstelle setzen, wenn außerhalb der Markierung geklickt wurde
    const pos = ed.coordsChar({ left: e.clientX, top: e.clientY }, 'window');
    if (!ed.somethingSelected() || !ed.listSelections().some(r => {
      const a = ed.indexFromPos(r.from()), b = ed.indexFromPos(r.to()), p = ed.indexFromPos(pos); return p >= a && p <= b;
    })) ed.setCursor(pos);
    ed.focus();
    openCtx(e.clientX, e.clientY, editorCtxItems(ed));
  }
  cm.on('contextmenu', editorContextMenu);

  // Rechtsklick auf einen Block der Live-Ansicht (nicht in Bearbeitung)
  function blockCtxItems(i) {
    const b = liveBlocks[i], n = liveBlocks.length;
    const isFm = b.type === 'frontmatter';
    const firstMovable = liveBlocks[0]?.type === 'frontmatter' ? 1 : 0;
    const piece = () => cm.getValue().slice(liveBlocks[i].start, liveBlocks[i].end);
    const items = [
      { icon: 'i-edit', label: tx('Bearbeiten'), kbd: tx('Klick'), action: () => startLiveEdit(i) },
    ];
    if (!isFm) items.push(
      '-',
      { icon: 'i-insert-above', label: tx('Neuer Absatz darüber'), action: () => startLiveEdit(-1, { beforeBlock: i }) },
      { icon: 'i-insert-below', label: tx('Neuer Absatz darunter'), action: () => startLiveEdit(-1, { afterBlock: i }) },
      { icon: 'i-copy', label: tx('Duplizieren'), action: () => {
        const t = piece(); cm.replaceRange('\n\n' + t, cm.posFromIndex(liveBlocks[i].end), null, '+move'); cm.changeGeneration(true); renderLive();
      } },
      '-',
      { icon: 'i-up', label: tx('Nach oben'), disabled: i <= firstMovable, action: () => moveBlock(i, i - 1) },
      { icon: 'i-down', label: tx('Nach unten'), disabled: i >= n - 1, action: () => moveBlock(i, i + 2) },
      '-',
      { icon: 'i-copy', label: tx('Markdown kopieren'), action: async () => { if (await copyText(piece())) toast(tx('Markdown kopiert')); } },
      { icon: 'i-trash', label: tx('Absatz löschen'), danger: true, action: () => deleteBlock(i) },
    );
    items.push('-', { icon: 'i-help', label: tx('Markdown-Hilfe …'), action: () => openHelp() });
    return items;
  }
  function deleteBlock(i) {
    const B = liveBlocks, s0 = B[i];
    let from, to;
    if (i < B.length - 1) { from = s0.start; to = B[i + 1].start; }
    else { from = i > 0 ? B[i - 1].end : s0.start; to = s0.end; }
    collab.um && collab.um.stopCapturing();
    cm.replaceRange('', cm.posFromIndex(from), cm.posFromIndex(to), '+move');
    cm.changeGeneration(true);
    collab.um && collab.um.stopCapturing();
    renderLive();
    toast(tx`Absatz gelöscht – ${MOD}Z macht es rückgängig`);
  }
  $('#live').addEventListener('contextmenu', e => {
    if (e.defaultPrevented || e.shiftKey || !canWrite()) return;
    if (e.target.closest('.lv-block.editing')) return;      // dort greift das Editor-Menü
    if (e.target.closest('a[href]:not(.wikilink):not(.hashtag), img')) return; // Links/Bilder: Browser-Menü
    const bl = e.target.closest('.lv-block');
    if (!bl || !liveBlocks[+bl.dataset.i]) return;
    e.preventDefault();
    if (liveEdit) finishLiveEdit(true);
    const i = +bl.dataset.i;
    openCtx(e.clientX, e.clientY, blockCtxItems(i));
  });

  // ---------- Rechtsklick auf die Werkzeugleiste: Hilfe zum jeweiligen Punkt ----------
  const CMD_HELP = {
    headmenu: 'headings', bold: 'emphasis', italic: 'emphasis', code: 'emphasis', ul: 'lists', ol: 'lists', quote: 'quote',
    link: 'links', image: 'images', codeblock: 'code', hr: 'hr', strike: 'strike', task: 'tasks', table: 'tables',
    callout: 'callouts', footnote: 'footnotes', diagram: 'mermaid', math: 'math', emoji: 'emoji',
    wikilink: 'wikilinks', spoiler: 'spoiler', comment: 'comments',
  };
  $('#toolbar').addEventListener('contextmenu', e => {
    if (e.shiftKey) return;
    const b = e.target.closest('[data-cmd]'), grp = e.target.closest('.tb-group');
    const items = [];
    const helpItem = (window.MDN_HELP || []).find(x => x.id === CMD_HELP[b?.dataset.cmd]);
    const label = b ? (b.title || '').split(' · ')[0].replace(/\s*\(.*\)$/, '') : '';
    if (b && b.dataset.cmd !== 'help' && !b.disabled && cmd[b.dataset.cmd]) items.push({ icon: 'i-check', label: label || tx('Ausführen'), action: () => b.click() });
    if (helpItem) items.push({ icon: 'i-help', label: tx`Hilfe zu „${helpItem.title}“`, action: () => openHelp(helpItem.id) });
    else if (grp && !b) {
      const g = grp.classList.contains('tb-gfm') ? 'GitHub' : grp.classList.contains('tb-ext') ? 'Extras' : 'Markdown';
      items.push({ icon: 'i-help', label: tx`Hilfe zu „${g}“`, action: () => openHelp('g:' + g) });
    }
    items.push('-', { icon: 'i-help', label: tx('Ganze Markdown-Hilfe …'), action: () => openHelp() });
    e.preventDefault();
    openCtx(e.clientX, e.clientY, items);
  });

  // ---------- Plus-Linie zwischen zwei Absätzen (Live-Ansicht) ----------
  const insLine = document.createElement('button');
  insLine.type = 'button';
  insLine.className = 'lv-insert';
  insLine.hidden = true;
  insLine.title = tx('Hier einen neuen Absatz einfügen');
  insLine.setAttribute('aria-label', tx('Neuen Absatz einfügen'));
  insLine.innerHTML = '<span class="lv-insert-line"></span><span class="lv-insert-plus"><svg><use href="#i-plus"/></svg></span>';
  $('#livePane').appendChild(insLine);
  let insAfter = null;
  const hideIns = () => { if (!insLine.hidden) { insLine.hidden = true; insAfter = null; $('#live').classList.remove('ins-hover'); } };
  function updateIns(e) {
    if (!canWrite() || state.view !== 'live' || document.body.classList.contains('dragging-block') || ctxEl) return hideIns();
    const pane = $('#livePane'), pr = pane.getBoundingClientRect();
    const els = [...$('#live').querySelectorAll(':scope > .lv-block')];
    const ZONE = 7;
    let hit = null;
    for (let k = 0; k < els.length - 1; k++) {
      const a = els[k].getBoundingClientRect(), b = els[k + 1].getBoundingClientRect();
      const y = (a.bottom + b.top) / 2;
      if (Math.abs(e.clientY - y) <= ZONE && e.clientX >= a.left - 30 && e.clientX <= a.right + 10) { hit = { k, y, left: Math.min(a.left, b.left), right: Math.max(a.right, b.right) }; break; }
      if (a.top > e.clientY) break;
    }
    if (!hit || els[hit.k].classList.contains('editing') && els[hit.k].contains(e.target) && Math.abs(e.clientY - hit.y) > 3) return hideIns();
    insAfter = +els[hit.k].dataset.i;
    insLine.style.top = (hit.y - pr.top + pane.scrollTop - 9) + 'px';
    insLine.style.left = (hit.left - pr.left + pane.scrollLeft) + 'px';
    insLine.style.width = (hit.right - hit.left) + 'px';
    insLine.hidden = false;
    $('#live').classList.add('ins-hover');
  }
  $('#livePane').addEventListener('mousemove', e => { if (e.target.closest('.lv-insert')) return; updateIns(e); });
  $('#livePane').addEventListener('mouseleave', hideIns);
  $('#livePane').addEventListener('scroll', hideIns);
  // Klick: neuen Absatz hinter Block „insAfter“ anlegen (darf weder Block-Klick noch Ziehen auslösen)
  ['pointerdown', 'mousedown'].forEach(t => insLine.addEventListener(t, e => { e.stopPropagation(); e.preventDefault(); }));
  insLine.addEventListener('click', e => {
    e.stopPropagation();
    const i = insAfter;
    hideIns();
    if (i === null || !liveBlocks[i]) return;
    startLiveEdit(-1, { afterBlock: i });
  });

  // ---------- Markdown-Hilfe: Beispiele aller Funktionen ----------
  function renderSnippet(md, el) {
    const saved = fn;
    scanFootnotes(md);
    const fm = FM_RE.exec(md);
    el.innerHTML = sanitize((fm ? renderFM(fm[0]) : '') + marked.parse(fm ? md.slice(fm[0].length) : md));
    decorate(el, md);
    fn = saved;
  }
  const HELP_GROUPS = {
    Markdown: tx('Der Standard (CommonMark) – funktioniert in jedem Markdown-Programm.'),
    GitHub: tx('Funktioniert auf GitHub und in den meisten Programmen wie Obsidian, VS Code oder Typora.'),
    Extras: tx('Gibt es nur in dieser App (teils auch in Obsidian). Anderswo erscheint es als normaler Text.'),
  };
  let helpLast = null;
  function openHelp(focusId) {
    const items = window.MDN_HELP || [];
    const groups = Object.keys(HELP_GROUPS);
    const nav = groups.map(g => `<div class="hp-ng">${esc(g)}</div>` + items.filter(x => x.group === g)
      .map(x => `<button class="hp-nl" data-go="${x.id}">${esc(x.title)}</button>`).join('')).join('');
    const body = groups.map(g => `<section class="hp-group" data-g="${esc(g)}"><h2 class="hp-gh hp-g-${g.toLowerCase()}">${esc(g)}<small>${esc(HELP_GROUPS[g])}</small></h2>`
      + items.filter(x => x.group === g).map(x => `
        <article class="hp-item" id="hp-${x.id}" data-id="${x.id}" data-search="${esc((x.title + ' ' + x.desc + ' ' + x.md + ' ' + x.tips.join(' ')).toLowerCase())}">
          <header><h3>${esc(x.title)}</h3><p>${renderInline(x.desc)}</p></header>
          <div class="hp-cols">
            <div class="hp-src"><div class="hp-cap">${tx('So schreibst du es')}</div><pre><code>${esc(x.md)}</code></pre>
              <div class="hp-btns"><button class="btn sm" data-copy="${x.id}"><svg><use href="#i-copy"/></svg>${tx('Kopieren')}</button>
              ${state.current && canWrite() ? `<button class="btn sm primary" data-ins="${x.id}"><svg><use href="#i-plus"/></svg>${tx('In Notiz einfügen')}</button>` : ''}</div></div>
            <div class="hp-out"><div class="hp-cap">${tx('So sieht es aus')}</div><div class="md hp-md" data-render="${x.id}"></div></div>
          </div>
          ${x.tips.length ? `<div class="hp-tips"><div class="hp-cap">${tx('Außerdem möglich')}</div><ul>${x.tips.map(t => `<li>${renderInline(t)}</li>`).join('')}</ul></div>` : ''}
        </article>`).join('') + '</section>').join('');
    const m = modal({
      title: tx('Markdown-Hilfe'), wide: true,
      body: `<div class="hp-wrap"><nav class="hp-nav"><div class="hp-search"><svg><use href="#i-search"/></svg><input id="hpQ" placeholder="${tx('Suchen, z. B. Tabelle, Formel …')}" autocomplete="off"></div>${nav}</nav>
        <div class="hp-main">${body}<div class="hp-none" hidden>${tx('Nichts gefunden.')}</div></div></div>`,
    });
    m.box.classList.add('help-modal');
    const main = m.box.querySelector('.hp-main');
    // Beispiele erst zeichnen, wenn sie sichtbar werden (Diagramme/Formeln laden sonst unnötig)
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return;
      const el = e.target, it = items.find(x => x.id === el.dataset.render);
      io.unobserve(el);
      try { renderSnippet(it.md, el); } catch (err) { el.textContent = String(err); }
    }), { root: main, rootMargin: '300px' });
    main.querySelectorAll('[data-render]').forEach(el => io.observe(el));
    // Links in den Beispielen nicht ausführen
    main.addEventListener('click', e => {
      const a = e.target.closest('.hp-md a'); if (a) { e.preventDefault(); return; }
      if (e.target.closest('.hp-md input[type=checkbox]')) { e.preventDefault(); return; }
      const cp = e.target.closest('[data-copy]');
      if (cp) { navigator.clipboard?.writeText(items.find(x => x.id === cp.dataset.copy).md).then(() => toast(tx('Kopiert'))); return; }
      const ins = e.target.closest('[data-ins]');
      if (ins) {
        const it = items.find(x => x.id === ins.dataset.ins);
        m.close();
        if (state.view === 'preview') setView(state.editView);
        setTimeout(() => { insertBlock(it.insert + '\n'); toast(tx`„${it.title}“ eingefügt`); }, 60);
      }
    });
    // Navigation + aktiver Eintrag beim Scrollen
    m.box.querySelector('.hp-nav').addEventListener('click', e => {
      const b = e.target.closest('[data-go]'); if (!b) return;
      main.querySelector('#hp-' + b.dataset.go).scrollIntoView({ block: 'start' });
      links.forEach(l => l.classList.toggle('on', l === b)); helpLast = b.dataset.go; skipMark = true;
    });
    const links = [...m.box.querySelectorAll('.hp-nl')];
    let skipMark = false;
    const mark = () => {
      if (skipMark) { skipMark = false; return; }
      const top = main.getBoundingClientRect().top + 40;
      let cur = null;
      for (const a of main.querySelectorAll('.hp-item:not([hidden])')) { if (a.getBoundingClientRect().top <= top) cur = a.dataset.id; else break; }
      cur = cur || main.querySelector('.hp-item:not([hidden])')?.dataset.id;
      links.forEach(l => l.classList.toggle('on', l.dataset.go === cur));
      helpLast = cur;
      const on = links.find(l => l.dataset.go === cur), nav = m.box.querySelector('.hp-nav');
      if (on && nav) {
        const r = on.getBoundingClientRect(), nr = nav.getBoundingClientRect();
        if (r.top < nr.top + 50) nav.scrollTop -= nr.top + 50 - r.top;
        else if (r.bottom > nr.bottom - 20) nav.scrollTop += r.bottom - nr.bottom + 20;
      }
    };
    main.addEventListener('scroll', debounce(mark, 60));
    // Suche
    m.box.querySelector('#hpQ').addEventListener('input', e => {
      const q = e.target.value.trim().toLowerCase();
      let any = false;
      main.querySelectorAll('.hp-item').forEach(a => { const hit = !q || a.dataset.search.includes(q); a.hidden = !hit; any = any || hit; });
      main.querySelectorAll('.hp-group').forEach(g => { g.hidden = !g.querySelector('.hp-item:not([hidden])'); });
      links.forEach(l => { l.hidden = !!q && main.querySelector('#hp-' + l.dataset.go).hidden; });
      main.querySelector('.hp-none').hidden = any;
      main.scrollTop = 0; mark();
    });
    const start = focusId || helpLast;
    const target = start && (start.startsWith('g:') ? main.querySelector(`.hp-group[data-g="${start.slice(2)}"]`) : main.querySelector('#hp-' + start));
    if (target) {
      main.scrollTop = target.offsetTop - main.offsetTop - 6;
      if (!start.startsWith('g:')) { target.classList.add('hp-flash'); setTimeout(() => target.classList.remove('hp-flash'), 1400); }
    }
    mark();
    if (target && start.startsWith('g:')) {   // Gruppe: deren ersten Eintrag markieren
      const first = target.querySelector('.hp-item')?.dataset.id;
      links.forEach(l => l.classList.toggle('on', l.dataset.go === first));
      skipMark = true;   // das folgende Scroll-Ereignis nicht überschreiben lassen
    }
  }
  // Kurzer Text mit `Code` und **fett** für die Tipps
  const renderInline = t => sanitize(marked.parseInline(t));

  // ---------- Schreibfläche: Hintergrund genau hinter der Textspalte (Lesen, Live, Text) ----------
  // Die Spalte wird gemessen und als CSS-Variablen an die Fläche gegeben – so passt sie bei jeder Breite,
  // mit Zeilennummern, Gliederung und Minimap, und reicht immer über die ganze Höhe.
  // Zeilennummern und Faltpfeile werden direkt links am Text gezeichnet (die Textspalte ist eingerückt).
  // Die eigentliche Leiste – über die CodeMirror Klicks erkennt – wird genau dorthin verschoben,
  // damit Anzeige und Klickfläche übereinstimmen (Zahl = nur Zahl, Pfeil = Zuklappen, Text = Text).
  function alignGutters() {
    const g = cm.getWrapperElement().querySelector('.CodeMirror-gutters');
    if (!g) return;
    const lines = cm.getWrapperElement().querySelector('.CodeMirror-lines');
    const shift = cm.getOption('lineNumbers') && lines ? Math.max(0, parseFloat(getComputedStyle(lines).paddingLeft)) : 0;
    const v = shift ? `translateX(${Math.round(shift)}px)` : '';
    if (g.style.transform !== v) g.style.transform = v;
  }
  function updatePageArea() {
    const v = state.view;
    let host = null, col = null, pad = 0;
    if (v === 'preview') { host = $('#previewPane'); col = $('#preview'); }
    else if (v === 'live') { host = $('#livePane'); col = $('#live'); }
    else if (v === 'edit') { host = cm.getWrapperElement(); col = host.querySelector('.CodeMirror-lines'); pad = 1; }
    for (const el of [$('#previewPane'), $('#livePane'), cm.getWrapperElement()]) if (el !== host) el.style.removeProperty('--pg-w');
    if (v === 'split') alignGutters();
    if (!host || !col || !host.offsetWidth) return;
    if (pad) {
      const g = host.querySelector('.CodeMirror-gutters'), gw = g && cm.getOption('lineNumbers') ? g.offsetWidth : 0;
      if (host.style.getPropertyValue('--cm-gut') !== gw + 'px') { host.style.setProperty('--cm-gut', gw + 'px'); cm.refresh(); }
      alignGutters();
    }
    const hr = host.getBoundingClientRect(), cr = col.getBoundingClientRect();
    let left = cr.left - hr.left, width = cr.width;
    if (pad) {   // Text-Editor: Spalte = Textbreite plus Rand; die Zeilennummern (direkt links am Text) liegen mit auf dem Blatt
      const cs = getComputedStyle(col), pl = parseFloat(cs.paddingLeft), pr = parseFloat(cs.paddingRight);
      const textL = left + pl, textW = width - pl - pr;
      const ln = cm.getOption('lineNumbers') && host.querySelector('.CodeMirror-code .CodeMirror-linenumber');
      let air = Math.min(32, pl, pr);
      if (ln && ln.offsetWidth) air = Math.max(air, textL - (ln.getBoundingClientRect().left - hr.left) + 14);
      air = Math.min(air, textL);   // nicht über den linken Rand hinaus
      left = textL - air; width = textW + 2 * air;
      // Spalte, die fast bis an den Rand reicht, ganz bis an den Rand ziehen (kein dunkler Streifen)
      const vs = host.querySelector('.CodeMirror-vscrollbar');
      const visW = host.clientWidth - (vs && getComputedStyle(vs).display !== 'none' ? vs.offsetWidth : 0);
      if (left < 48) { width += left; left = 0; }
      if (visW - (left + width) < 48) width = visW - left;
    }
    host.style.setProperty('--pg-l', Math.round(left) + 'px');
    host.style.setProperty('--pg-w', Math.round(width) + 'px');
    placePageCard(v, host, left, width);
  }
  // Aufbau „Karten“: die Notiz liegt als eigene Karte (runde Ecken, Schatten) in der Ansicht.
  // Die Karte ist ein eigenes Element hinter dem Text, das mitscrollt und mit dem Inhalt wächst.
  const PG_GAP = 12;   // Abstand der Karte rundum – oben, unten und an den Seiten gleich
  function placePageCard(v, host, left, width) {
    const on = currentLayout() === 'karten' && currentDesign() !== 'glas' && innerWidth > 860;
    const scroller = v === 'edit' ? cm.getScrollerElement() : host;
    document.querySelectorAll('.pg-sheet').forEach(el => { if (!on || el.parentNode !== scroller) el.remove(); });
    if (!on) return;
    let sheet = scroller.querySelector(':scope > .pg-sheet');
    if (!sheet) { sheet = document.createElement('div'); sheet.className = 'pg-sheet'; sheet.setAttribute('aria-hidden', 'true'); scroller.prepend(sheet); }
    const visible = v === 'edit' ? cm.getWrapperElement().clientHeight : host.clientHeight;
    const content = v === 'edit' ? scroller.querySelector('.CodeMirror-sizer').offsetHeight : [...host.children].filter(c => c !== sheet && !c.matches('.lv-insert, .pg-sheet')).reduce((h, c) => Math.max(h, c.offsetTop + c.offsetHeight), 0);
    // Nie bis an die Kante: links und rechts mindestens PG_GAP Abstand – so viel wie oben (wichtig bei voller Breite).
    // Text-Editor: CodeMirror ragt intern 50px über den sichtbaren Rand hinaus (versteckte Browser-Leiste)
    // und zeichnet eine eigene Scrollleiste – darum hier die sichtbare Breite des Editors nehmen.
    let paneW = scroller.clientWidth, cmBar = 0;
    if (v === 'edit') {
      const wrap = cm.getWrapperElement(), vs = wrap.querySelector('.CodeMirror-vscrollbar');
      cmBar = vs && getComputedStyle(vs).display !== 'none' ? vs.offsetWidth : 0;
      paneW = wrap.clientWidth - cmBar;
    }
    let l = Math.max(PG_GAP, left), r = Math.min(paneW - PG_GAP, left + width);
    // Kleine Restabstände (z. B. im Text-Editor bei voller Breite) auf denselben Abstand wie oben einrasten.
    const snapR = paneW - r < 3 * PG_GAP, snapL = l < 3 * PG_GAP;
    // Rastet eine Seite ein, die andere bei knappem Rest mitnehmen – sonst wirkt das Blatt schief
    if (snapL || (snapR && l < 6 * PG_GAP)) l = PG_GAP;
    if (snapR || (snapL && paneW - r < 6 * PG_GAP)) {
      // Die Scrollleiste ist fast durchsichtig und zählt optisch zum Rand: so viel weniger Abstand lassen.
      const sb = v === 'edit' ? cmBar : scroller.offsetWidth - scroller.clientWidth;
      r = paneW - Math.max(4, PG_GAP - sb);
    }
    sheet.style.left = Math.round(l) + 'px';
    sheet.style.width = Math.max(0, Math.round(r - l)) + 'px';
    sheet.style.top = PG_GAP + 'px';
    sheet.style.height = Math.max(content, visible) - 2 * PG_GAP + 'px';
  }
  const pageRO = new ResizeObserver(() => requestAnimationFrame(updatePageArea));
  [$('#previewPane'), $('#preview'), $('#backlinks'), $('#livePane'), $('#live'), cm.getWrapperElement(), cm.getWrapperElement().querySelector('.CodeMirror-lines'), cm.getWrapperElement().querySelector('.CodeMirror-sizer')].forEach(el => el && pageRO.observe(el));
  cm.on('refresh', () => requestAnimationFrame(updatePageArea));

  // ---------- Live-Ansicht: formatiert lesen, Block anklicken = Markdown bearbeiten ----------
  let liveBlocks = [];
  let liveEdit = null; // { i, start, el }

  // Zerlegt den Text in Blöcke (Absatz, Überschrift, Liste, Tabelle …) mit Zeichen-Offsets
  function splitBlocks(text) {
    const lineStarts = [0];
    for (let i = 0; i < text.length; i++) if (text[i] === '\n') lineStarts.push(i + 1);
    const lineEnd = l => (l + 1 < lineStarts.length ? lineStarts[l + 1] - 1 : text.length);
    const blocks = [];
    let line = 0, offset = 0;
    const fm = FM_RE.exec(text);
    if (fm) {
      const n = (fm[0].match(/\n/g) || []).length;
      const last = fm[0].endsWith('\n') ? n - 1 : n;
      blocks.push({ type: 'frontmatter', start: 0, end: lineEnd(last) });
      line = n; offset = fm[0].length;
    }
    const tokens = marked.lexer(text.slice(offset));
    for (const t of tokens) {
      const n = (t.raw.match(/\n/g) || []).length;
      if (t.type !== 'space' && line < lineStarts.length) {
        let last = t.raw.endsWith('\n') ? line + n - 1 : line + n;
        last = Math.min(Math.max(last, line), lineStarts.length - 1);
        const st = lineStarts[line];
        const en = st + text.slice(st, lineEnd(last)).replace(/\s+$/, '').length; // Leerzeilen am Ende gehören nicht zum Block
        blocks.push({ type: t.type, token: t, start: st, end: en });
      }
      line += n;
    }
    blocks.links = tokens.links;
    return blocks;
  }

  function renderLive() {
    if (!state.current || liveEdit) return;
    const text = cm.getValue();
    scanFootnotes(text);
    liveBlocks = splitBlocks(text);
    let html = '';
    liveBlocks.forEach((b, i) => {
      let inner;
      if (b.type === 'frontmatter') inner = renderFM(text.slice(b.start, b.end)) || `<p class="lv-empty">${tx('Eigenschaften (leer)')}</p>`;
      else { const arr = [b.token]; arr.links = liveBlocks.links; inner = marked.parser(arr); }
      html += `<div class="lv-block" data-i="${i}">${inner}</div>`;
    });
    if (!liveBlocks.length) html = `<div class="lv-block lv-empty" data-i="-1"><p>${tx('Leere Notiz – klicken, um zu schreiben')}</p></div>`;
    const lv = $('#live');
    lv.innerHTML = sanitize(html);
    decorate(lv, text);
    spaceLiveBlocks(lv);
    addGrips();
    buildOutline();
    markLiveBlocks();
    updateStats(text);
  }

  // i bezieht sich auf die Blöcke, wie sie gerade angezeigt werden
  function startLiveEdit(i, { atEnd = false, ratio = null, cursorAt = null, afterBlock = null, beforeBlock = null } = {}) {
    if (!canWrite()) return;
    if (beforeBlock !== null) {
      if (beforeBlock > 0) afterBlock = beforeBlock - 1;   // „vor Block b“ = „hinter Block b-1“
      else {
        if (liveEdit) finishLiveEdit(true);
        var histSnap0 = snapHistory();
        // ganz am Anfang der Notiz
        state.liveSync = true;
        cm.replaceRange('\n\n', cm.posFromIndex(0), cm.posFromIndex(0), '+live');
        state.liveSync = false;
        renderLive();
        $$('#live .lv-block').forEach(b => { b.dataset.i = +b.dataset.i + 1; });
        liveBlocks.splice(0, 0, { type: 'paragraph', start: 0, end: 0 });
        const nb = document.createElement('div');
        nb.className = 'lv-block'; nb.dataset.i = 0;
        $('#live').prepend(nb);
        return startLiveEdit(0, { _created: true, _hist: histSnap0 });
      }
    }
    if (arguments[1] && arguments[1]._created) { var createdFirst = true; var histSnap = arguments[1]._hist; }
    if (liveEdit) {
      const ei = liveEdit.i, oldCount = liveBlocks.length;
      finishLiveEdit(true);
      if (i > ei) i += liveBlocks.length - oldCount;
    }
    let text = cm.getValue();
    let start, end;
    if (afterBlock !== null && liveBlocks[afterBlock]) {
      // neuen, leeren Absatz direkt hinter Block „afterBlock“ anlegen
      var histSnap = snapHistory();
      const pos = liveBlocks[afterBlock].end;
      state.liveSync = true;
      cm.replaceRange('\n\n', cm.posFromIndex(pos), cm.posFromIndex(pos), '+live');
      state.liveSync = false;
      start = end = pos + 2;
      renderLive();
      $$('#live .lv-block').forEach(b => { if (+b.dataset.i > afterBlock) b.dataset.i = +b.dataset.i + 1; });
      liveBlocks.splice(afterBlock + 1, 0, { type: 'paragraph', start, end });
      const el = document.createElement('div');
      el.className = 'lv-block';
      el.dataset.i = afterBlock + 1;
      $(`#live .lv-block[data-i="${afterBlock}"]`).after(el);
      i = afterBlock + 1;
      var createdBlock = true;
    } else if (i < 0 || i >= liveBlocks.length) {
      // neuen Absatz am Ende anlegen
      var histSnap = snapHistory();
      const trimmed = text.replace(/\s+$/, '');
      const sep = trimmed ? '\n\n' : '';
      state.liveSync = true;
      cm.replaceRange(sep, cm.posFromIndex(trimmed.length), cm.posFromIndex(text.length));
      state.liveSync = false;
      start = end = trimmed.length + sep.length;
      renderLive();
      const el = document.createElement('div');
      el.className = 'lv-block';
      el.dataset.i = liveBlocks.length;
      $('#live').appendChild(el);
      $('#live .lv-empty')?.remove();
      i = liveBlocks.length;
      var createdBlock = !!trimmed;
    } else {
      ({ start, end } = liveBlocks[i]);
    }
    const el = $(`#live .lv-block[data-i="${i}"]`);
    if (!el) return;
    const value = cm.getValue().slice(start, end);
    el.innerHTML = '';
    el.classList.add('editing');
    el.classList.remove('lv-empty');
    const ed = CodeMirror(el, {
      value, mode: 'mdnotes', lineWrapping: true, viewportMargin: Infinity,
      autoCloseBrackets: { pairs: '()[]{}``**', explode: '' }, indentUnit: 2, tabSize: 2,
      spellcheck: true, inputStyle: 'contenteditable', undoDepth: 1,
      extraKeys: {
        Enter: c => {
          // Enter auf einer leeren letzten Zeile: Block abschließen und darunter einen neuen Absatz beginnen
          const cur = c.getCursor(), last = c.lastLine();
          if (!c.somethingSelected() && cur.line === last && cur.line > 0 && !c.getLine(last).trim() && c.getValue().trim()) {
            splitLiveBlock(); // sofort, damit auch schnell getippte Zeichen im neuen Absatz landen
            return;
          }
          return c.execCommand('newlineAndIndentContinueMarkdownList');
        },
        Tab: c => c.somethingSelected() ? c.indentSelection('add') : listIndent(c, 1) || c.replaceSelection('  '),
        'Shift-Tab': c => c.somethingSelected() ? c.indentSelection('subtract') : listIndent(c, -1),
        Esc: () => finishLiveEdit(),
        'Ctrl-Z': () => undoSoon(), 'Cmd-Z': () => undoSoon(),
        'Ctrl-Y': () => redoSoon(), 'Shift-Ctrl-Z': () => redoSoon(), 'Shift-Cmd-Z': () => redoSoon(),
        'Ctrl-Enter': () => finishLiveEdit(), 'Cmd-Enter': () => finishLiveEdit(),
        'Ctrl-B': () => cmd.bold(), 'Cmd-B': () => cmd.bold(),
        'Ctrl-I': () => cmd.italic(), 'Cmd-I': () => cmd.italic(),
        'Ctrl-L': () => cmd.link(), 'Cmd-L': () => cmd.link(),
        Up: c => { const p = c.getCursor(); if (p.line === 0 && liveEdit.i > 0 && !c.somethingSelected()) { startLiveEdit(liveEdit.i - 1, { atEnd: true }); } else return CodeMirror.Pass; },
        Down: c => { const p = c.getCursor(); if (p.line === c.lastLine() && liveEdit.i < liveBlocks.length - 1 && !c.somethingSelected()) { startLiveEdit(liveEdit.i + 1, { cursorAt: 0 }); } else return CodeMirror.Pass; },
      },
    });
    liveEd = ed;
    liveEdit = { i, start, el, created: (typeof createdBlock !== 'undefined' && createdBlock) || (typeof createdFirst !== 'undefined' && createdFirst), hist: typeof histSnap !== 'undefined' ? histSnap : null };
    updateUndoButtons();
    setPresence({ live: start });
    setTimeout(updateCursorInfo, 0);
    const presenceAtCursor = debounce(() => { if (liveEd === ed && liveEdit) setPresence({ live: liveEdit.start + ed.indexFromPos(ed.getCursor()) }); }, 150);
    ed.on('cursorActivity', presenceAtCursor);
    ed.on('cursorActivity', updateHeadLabel);
    ed.on('cursorActivity', updateCursorSoon);
    attachEmojiHints(ed);
    ed.on('contextmenu', editorContextMenu);
    // Jede Änderung im Block wird direkt in den Haupttext übertragen (-> Autosave, gemeinsamer Verlauf)
    ed.on('change', (c, ch) => {
      if (state.fromMain || ch.origin === 'setValue' || ch.origin === 'remote') return; // Fremdänderung nicht zurückspiegeln
      const from = liveEdit.start + c.indexFromPos(ch.from);
      const removed = ch.removed.join('\n').length;
      state.liveSync = true;
      cm.replaceRange(ch.text.join('\n'), cm.posFromIndex(from), cm.posFromIndex(from + removed), ch.origin && ch.origin[0] === '+' ? ch.origin : '+live');
      state.liveSync = false;
    });
    ed.on('paste', (c, e) => { const files = [...(e.clipboardData?.files || [])]; if (files.length) { e.preventDefault(); uploadFiles(files); } });
    ed.on('drop', (c, e) => { if (dropIntoEditor(c, e)) return; const files = [...(e.dataTransfer?.files || [])]; if (files.length) { e.preventDefault(); uploadFiles(files); } });
    ed.focus();
    if (cursorAt !== null) ed.setCursor(ed.posFromIndex(cursorAt));
    else if (ratio !== null) ed.setCursor({ line: Math.min(ed.lastLine(), Math.floor(ratio * ed.lineCount())), ch: 0 });
    else if (atEnd) ed.setCursor(ed.posFromIndex(ed.getValue().length));
    ed.refresh();
  }

  // Aktuellen Block abschließen (leere Zeilen am Ende entfernen) und darunter weiterschreiben
  function splitLiveBlock() {
    if (!liveEdit) return;
    const v = liveEd.getValue(), trimmed = v.replace(/\s+$/, ''), a = liveEdit.start;
    // Leerzeilen am Blockende direkt im Haupttext entfernen (nicht über den Block-Editor)
    if (trimmed.length < v.length && cm.getValue().slice(a, a + v.length) === v) {
      state.liveSync = true;
      cm.replaceRange('', cm.posFromIndex(a + trimmed.length), cm.posFromIndex(a + v.length), '+live');
      state.liveSync = false;
    }
    const lastIdx = a + Math.max(0, trimmed.length - 1);
    liveEdit.created = false; // nicht als leeren Absatz wieder entfernen
    finishLiveEdit(true);
    // Block finden, in dem das Ende des bisherigen Textes jetzt liegt (falls er sich in mehrere Absätze geteilt hat)
    let j = liveBlocks.findIndex(b => lastIdx >= b.start && lastIdx <= b.end);
    if (j < 0) j = liveBlocks.length - 1;
    startLiveEdit(-2, { afterBlock: j });
  }

  // Verlauf merken/wiederherstellen (für leer gebliebene neue Absätze)
  function snapHistory() {
    return collab.um ? { um: collab.um.undoStack.length } : { cm: cm.getHistory() };
  }
  function restoreHistory(h) {
    if (!h) return;
    if (h.um !== undefined && collab.um) {
      // Die Änderung landet erst nach dem aktuellen Durchlauf im gemeinsamen Verlauf
      const um = collab.um;
      setTimeout(() => { if (collab.um === um && um.undoStack.length > h.um) um.undoStack.splice(h.um); um.stopCapturing(); updateUndoButtons(); }, 0);
    } else if (h.cm && !collab.um) { cm.setHistory(h.cm); updateUndoButtons(); }
  }
  function finishLiveEdit(render = true) {
    if (!liveEdit) return;
    // neu angelegter, aber leer gebliebener Absatz: die eingefügten Leerzeilen wieder entfernen
    if (liveEdit.created && liveEd && !liveEd.getValue().trim()) {
      const a = liveEdit.start, len = liveEd.getValue().length, t = cm.getValue();
      if (a >= 2 && t.slice(a - 2, a) === '\n\n' || a === 0 && t.slice(len, len + 2) === '\n\n') {
        state.liveSync = true;
        if (a >= 2) cm.replaceRange('', cm.posFromIndex(a - 2), cm.posFromIndex(a + len), '+live');
        else cm.replaceRange('', cm.posFromIndex(0), cm.posFromIndex(len + 2), '+live');
        state.liveSync = false;
        // Anlegen + Entfernen hinterlassen keinen Rückgängig-Schritt
        restoreHistory(liveEdit.hist);
      }
    }
    cm.changeGeneration(true); // neue Bearbeitung = neuer Rückgängig-Schritt
    collab.um && collab.um.stopCapturing();
    setPresence({ live: null });
    liveEdit = null;
    liveEd = null;
    updateUndoButtons();
    updateCursorSoon();
    if (render) renderLive();
  }

  document.addEventListener('mousedown', e => {
    if (!liveEdit) return;
    if (liveEdit.el.contains(e.target) || e.target.closest('#toolbar, #btnEdStyle, #btnToc, .overlay, #menu, .CodeMirror-hints')) return;
    if (e.target.closest('.lv-block, #liveAdd')) return; // wird im Klick-Handler behandelt
    finishLiveEdit();
  });

  $('#livePane').addEventListener('click', e => {
    if (handleContentClick(e)) return;
    const blk = e.target.closest('.lv-block');
    if (blk) {
      if (blk.classList.contains('editing')) return;
      if (e.target.closest('a, input, button') ) return;
      if (window.getSelection().toString()) return; // Text wird markiert
      const r = blk.getBoundingClientRect();
      startLiveEdit(+blk.dataset.i, { ratio: (e.clientY - r.top) / Math.max(1, r.height) });
    } else if (e.target.closest('#liveAdd')) {
      if (liveEdit) finishLiveEdit();
      const last = liveBlocks[liveBlocks.length - 1];
      if (last && last.type === 'paragraph' && !cm.getValue().slice(last.start, last.end).trim()) startLiveEdit(liveBlocks.length - 1, { atEnd: true });
      else startLiveEdit(-1);
    }
  });

  const renderPreviewSoon = debounce(renderPreview, 120);

  // Klicks auf Häkchen, Wiki-Links, Tags und interne Links (Vorschau + Live)
  function handleContentClick(e) {
    const copy = e.target.closest('.copy-btn');
    if (copy) { copyCode(copy); return true; }
    const res = e.target.closest('.cmt-resolve');
    if (res) { resolveComment(res.closest('.cmt-box')); return true; }
    if (e.target.closest('summary')) return true; // Spoiler auf-/zuklappen
    const ic = e.target.closest('code');
    if (ic && !ic.closest('pre') && !e.target.closest('a')) {
      e.preventDefault();
      copyText(ic.textContent).then(ok => {
        if (!ok) return toast(tx('Kopieren nicht möglich'), true);
        ic.classList.remove('copied'); void ic.offsetWidth; ic.classList.add('copied');
        clearTimeout(ic._t); ic._t = setTimeout(() => ic.classList.remove('copied'), 1200);
      });
      return true;
    }
    const anchor = e.target.closest('a[data-anchor]');
    if (anchor) { e.preventDefault(); scrollToHeading(anchor.dataset.anchor); return true; }
    const cb = e.target.closest('input[type=checkbox]');
    if (cb && !canWrite()) { e.preventDefault(); return true; }
    if (cb && cb.dataset.line !== undefined && cb.dataset.line !== 'undefined') {
      const ln = +cb.dataset.line;
      const line = cm.getLine(ln);
      const m = line.match(/^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])\]/);
      if (m) {
        if (liveEdit) finishLiveEdit(false);
        cm.replaceRange(m[2] === ' ' ? 'x' : ' ', { line: ln, ch: m[1].length }, { line: ln, ch: m[1].length + 1 });
        if (state.view === 'live') renderLive();
      }
      return true;
    }
    const a = e.target.closest('a');
    if (!a) return false;
    if (a.dataset.tag) { e.preventDefault(); openTag(a.dataset.tag); return true; }
    if (a.dataset.wiki) { e.preventDefault(); openWiki(a.dataset.wiki); return true; }
    if (a.dataset.note) { e.preventDefault(); const hit = state.files.find(f => f.path === a.dataset.note); hit ? openFile(hit.path) : createNote(a.dataset.note); return true; }
    return !!a.getAttribute('href') && a.getAttribute('href') !== '#';
  }
  $('#preview').addEventListener('click', handleContentClick);
  $('#hContent').addEventListener('click', e => { const b = e.target.closest('.copy-btn'); if (b) copyCode(b); });

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;left:-9999px';
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {}
    ta.remove();
    return ok;
  }
  async function copyCode(btn) {
    const code = btn.parentNode.querySelector('pre code');
    const ok = await copyText(code ? code.textContent.replace(/\n$/, '') : '');
    const label = btn.querySelector('span');
    btn.classList.add('done');
    btn.querySelector('use').setAttribute('href', ok ? '#i-done' : '#i-x');
    label.textContent = ok ? tx('Kopiert') : tx('Fehler');
    clearTimeout(btn._t);
    btn._t = setTimeout(() => { btn.classList.remove('done'); btn.querySelector('use').setAttribute('href', '#i-copy2'); label.textContent = tx('Kopieren'); }, 1600);
  }

  // Kommentar „erledigt“: aus dem Text entfernen (Strg+Z / Versionen machen es rückgängig)
  function resolveComment(box) {
    if (!box || !canWrite()) return;
    const raw = safeDecode(box.dataset.raw);
    const root = box.closest('#live, #preview');
    const same = [...root.querySelectorAll('.cmt-box')].filter(b => b.dataset.raw === box.dataset.raw);
    const k = same.indexOf(box);
    if (liveEdit) finishLiveEdit(false);
    const text = cm.getValue();
    let pos = -1;
    for (let i = 0; i <= k; i++) { pos = text.indexOf(raw, pos + 1); if (pos < 0) break; }
    if (pos < 0) return toast(tx('Kommentar nicht gefunden'), true);
    let s = pos, e = pos + raw.length;
    while (s > 0 && (text[s - 1] === ' ' || text[s - 1] === '\t')) s--;
    while (e < text.length && (text[e] === ' ' || text[e] === '\t')) e++;
    if (text[e] === '\n') e++;
    // doppelte Leerzeilen vermeiden
    if ((s === 0 || text[s - 1] === '\n') && (s < 2 || text[s - 2] === '\n') && text[e] === '\n') e++;
    cm.replaceRange('', cm.posFromIndex(s), cm.posFromIndex(e));
    renderView();
    toast(tx('Kommentar erledigt – Strg+Z macht es rückgängig'));
  }


  async function openWiki(target) {
    const hit = resolveWiki(target);
    if (hit) return openFile(hit.path);
    if (!canWrite()) return toast(tx('Diese Notiz existiert noch nicht.'));
    const dir = target.includes('/') ? '' : dirname(state.current?.path || '');
    await createNote(joinPath(dir, target));
  }

  const countWords = t => (t.match(/[\p{L}\p{N}]+/gu) || []).length;
  function updateStats(text) {
    const words = countWords(text);
    const mins = Math.max(1, Math.round(words / 220));
    $('#stats').innerHTML = tx`<b>${words.toLocaleString(LOC)}</b> Wörter<i>·</i><b>${text.length.toLocaleString(LOC)}</b> Zeichen<i>·</i>ca. ${mins} Min. Lesezeit`;
    $('#stats').title = tx`${words.toLocaleString(LOC)} Wörter, ${text.length.toLocaleString(LOC)} Zeichen (mit Leerzeichen), ${text.replace(/\s/g, '').length.toLocaleString(LOC)} ohne Leerzeichen`;
  }
  // Links in der Statusleiste: Position des Cursors bzw. Umfang der Markierung
  function updateCursorInfo() {
    const el = $('#cursorPos');
    if (!el || !state.current) return;
    const ed = liveEd || cm;
    if (state.view === 'preview' || (state.view === 'live' && !liveEd)) { el.textContent = ''; return; }
    const sel = ed.getSelection();
    if (sel) {
      el.innerHTML = tx`Markiert: <b>${countWords(sel).toLocaleString(LOC)}</b> Wörter<i>·</i><b>${sel.length.toLocaleString(LOC)}</b> Zeichen`;
      return;
    }
    let pos = ed.getCursor();
    if (ed === liveEd && liveEdit) pos = cm.posFromIndex(liveEdit.start + liveEd.indexFromPos(pos));   // Zeile in der ganzen Notiz
    el.innerHTML = tx`Zeile <b>${pos.line + 1}</b>, Spalte <b>${pos.ch + 1}</b>`;
  }
  const updateCursorSoon = debounce(updateCursorInfo, 60);

  async function loadBacklinks() {
    const el = $('#backlinks');
    el.innerHTML = '';
    if (!state.current) return;
    const p = state.current.path;
    try {
      const { results } = await api('GET', '/api/backlinks?path=' + encodeURIComponent(p));
      if (state.current?.path !== p || !results.length) return;
      el.innerHTML = `<h4>${tx`Verlinkt von ${results.length} ${results.length === 1 ? tx('Notiz') : tx('Notizen')}`}</h4>` +
        results.map(r => `<div class="backlink" data-path="${esc(r.path)}"><b>${esc(stripMd(basename(r.path)))}</b><span>${esc(r.text)}</span></div>`).join('');
    } catch {}
  }
  $('#backlinks').addEventListener('click', e => { const b = e.target.closest('.backlink'); if (b) openFile(b.dataset.path); });

  // ---------- Scroll-Synchronisation (geteilte Ansicht) ----------
  let syncLock = 0;
  const pvPane = $('#previewPane');
  let jumpLock = 0;   // während eines Sprungs aus dem Inhaltsverzeichnis keine Gegen-Synchronisation
  cm.on('scroll', () => {
    if (state.view !== 'split' || syncLock === 2 || jumpLock) return;
    syncLock = 1;
    const s = cm.getScrollInfo();
    const ratio = s.top / Math.max(1, s.height - s.clientHeight);
    pvPane.scrollTop = ratio * (pvPane.scrollHeight - pvPane.clientHeight);
    requestAnimationFrame(() => { syncLock = 0; });
  });
  pvPane.addEventListener('scroll', () => {
    if (state.view !== 'split' || syncLock === 1 || jumpLock) return;
    syncLock = 2;
    const s = cm.getScrollInfo();
    const ratio = pvPane.scrollTop / Math.max(1, pvPane.scrollHeight - pvPane.clientHeight);
    cm.scrollTo(null, ratio * (s.height - s.clientHeight));
    requestAnimationFrame(() => { syncLock = 0; });
  });

  // ---------- Speichern ----------
  function setSaveState(cls, label) {
    const dot = $('#saveDot');
    dot.className = 'save-dot ' + (cls || (label ? '' : 'clean'));
    $('#btnSave').title = (label ? label + ' – ' : '') + tx('Speichern (Strg+S)');
  }

  // „Zuletzt bearbeitet von … · vor …“
  function renderLastEdit() {
    const el = $('#lastEdit');
    const le = state.current && state.current.lastEdit;
    if (!le) { el.textContent = ''; return; }
    const who = le.name ? esc(le.name) : tx('außerhalb von MD Notes');
    el.innerHTML = `<b>${who}</b> · ${esc(relTime(le.time))}`;
    el.title = tx`Zuletzt bearbeitet von ${le.name || tx('außerhalb von MD Notes')} am ${fmtDate(le.time)}`;
  }
  setInterval(renderLastEdit, 30000);

  async function save(force = false) {
    if (collab.binding) {
      if (!collab.session.online) { if (force) toast(tx('Offline – Änderungen werden übertragen, sobald die Verbindung wieder da ist')); return; }
      if (state.dirty || force) { setSaveState('saving', tx('Speichert…')); collab.session.flush(); }
      return;
    }
    if (!state.current || (!state.dirty && !force) || state.saving || !canWrite()) return;
    state.saving = true;
    const p = state.current.path;
    const content = cm.getValue();
    setSaveState('saving', tx('Speichert…'));
    try {
      const r = await api('PUT', '/api/file', { path: p, content, mtime: state.current.mtime, force });
      if (state.current?.path === p) {
        state.current.mtime = r.mtime;
        if (r.lastEdit) { state.current.lastEdit = r.lastEdit; renderLastEdit(); }
        if (cm.getValue() === content) { state.dirty = false; setSaveState('', tx('Gespeichert')); }
        refreshTagsSoon();
        loadOverviewSoon();
      }
    } catch (e) {
      if (e.status === 409) {
        setSaveState('error', tx('Konflikt'));
        state.saving = false;
        const ok = await dialog({
          title: tx('Datei wurde extern geändert'),
          text: tx`„${basename(p)}“ wurde außerhalb des Editors bearbeitet (z. B. auf dem Server). Deine Version überschreiben oder die Serverversion laden?`,
          ok: tx('Meine Version behalten'), cancel: tx('Serverversion laden'),
        });
        if (ok) return save(true);
        state.dirty = false;
        return openFile(p, { force: true });
      }
      setSaveState('error', tx('Fehler beim Speichern'));
      toast(`${tx('Speichern fehlgeschlagen:')} ` + e.message, true);
    } finally {
      state.saving = false;
    }
    if (state.dirty) saveSoon();
  }
  const saveSoon = debounce(() => { if (!collab.binding) save(); }, 700);

  cm.on('changes', () => updateUndoButtons());
  cm.on('change', (c, ch) => {
    if (state.loading) return;
    const remote = ch && ch.origin === 'y-codemirror';
    if (collab.binding) {
      // Live-Modus: der Server speichert; lokal nur den Status anzeigen
      if (!remote && !state.historyStep && !state.dirty) { state.dirty = true; setSaveState('dirty', tx('Wird übertragen…')); }
      if (state.historyStep && !state.dirty) { state.dirty = true; setSaveState('dirty', tx('Wird übertragen…')); }
    } else {
      if (!state.dirty) { state.dirty = true; setSaveState('dirty', tx('Ungespeichert')); }
      saveSoon();
    }
    if (state.view === 'split' || state.view === 'preview') renderPreviewSoon();
    else if (state.view === 'live' && !liveEdit && !state.liveSync) renderLiveSoon();
    else updateStatsSoon();
  });
  cm.on('beforeChange', (c, ch) => {
    if (ch.origin !== 'y-codemirror' || !liveEdit || state.historyStep) return;
    const from = c.indexFromPos(ch.from), to = c.indexFromPos(ch.to), ins = ch.text.join('\n');
    const a = liveEdit.start, len = liveEd.getValue().length;
    const pureInsert = from === to;
    // Einfügungen genau an der Blockgrenze sind mehrdeutig:
    // „\n…“ am Ende = neuer Absatz dahinter, „…\n“ am Anfang = neuer Absatz davor.
    const beforeBlock = to < a || (to === a && from < a) || (pureInsert && from === a && ins.endsWith('\n'));
    // Löschen ab dem Blockende liegt eindeutig dahinter; Einfügen am Blockende nur, wenn es mit einem Umbruch beginnt
    const afterBlock = from > a + len || (from === a + len && (!pureInsert || ins.startsWith('\n')));
    if (beforeBlock) {
      liveEdit.start += ins.length - (to - from);           // davor: Block verschiebt sich
    } else if (afterBlock) {
      // dahinter: nichts zu tun
    } else if (from >= a && to <= a + len) {
      state.fromMain = true;                                  // im selben Block: in den Block-Editor übernehmen
      liveEd.replaceRange(ins, liveEd.posFromIndex(from - a), liveEd.posFromIndex(to - a), 'remote');
      state.fromMain = false;
    } else {
      setTimeout(() => finishLiveEdit(true), 0);              // überlappt den Blockrand: Block neu aufbauen
    }
  });

  // Zeilen in Code-Blöcken markieren (für Monospace-Darstellung im Editor)
  let codeLines = new Set();
  function markCodeLines() {
    const next = new Set();
    let fence = null;
    cm.eachLine(h => {
      const t = h.text, f = t.match(/^\s*(```|~~~)/);
      if (f) { next.add(h); fence = fence ? (t.trim().startsWith(fence) ? null : fence) : f[1]; return; }
      if (fence) next.add(h);
    });
    cm.operation(() => {
      for (const h of codeLines) if (!next.has(h)) cm.removeLineClass(h, 'wrap', 'cm-codeline');
      for (const h of next) if (!codeLines.has(h)) cm.addLineClass(h, 'wrap', 'cm-codeline');
    });
    codeLines = next;
  }
  const markCodeLinesSoon = debounce(markCodeLines, 150);
  cm.on('change', () => markCodeLinesSoon());

  const updateStatsSoon = debounce(() => updateStats(cm.getValue()), 300);
  const renderLiveSoon = debounce(() => renderLive(), 120);
  function renderView() {
    if (state.view === 'live') renderLive();
    else if (state.view !== 'edit') renderPreview();
    else { updateStats(cm.getValue()); buildOutline(); }
  }

  window.addEventListener('beforeunload', e => {
    if (collab.binding) { if (collab.session.unsynced && !collab.session.online) { e.preventDefault(); e.returnValue = ''; } return; }
    if (state.dirty) { save(); e.preventDefault(); e.returnValue = ''; }
  });

  // ---------- Dateien öffnen ----------
  async function openFile(p, { force = false, line, keepView = false } = {}) {
    if (!force && state.current?.path === p) { if (line) jumpTo(line); return; }
    if (liveEdit) finishLiveEdit(false);
    if (state.dirty) await save();
    const file = state.files.find(f => f.path === p);
    if (file && !file.md) { window.open('/files/' + encPath(p), '_blank'); return; }
    if (force && collab.binding && state.current?.path === p) return; // Live-Notiz ist immer aktuell
    // Live-Verbindung der bisherigen Notiz trennen, BEVOR der Editor neu befüllt wird –
    // sonst würde der neue Inhalt in die alte Notiz übertragen.
    stopCollab();
    try {
      const r = await api('GET', '/api/file?path=' + encodeURIComponent(p));
      if (collab.session) stopCollab(); // falls zwischendurch eine andere Notiz geöffnet wurde
      state.loading = true;
      state.current = { path: r.path, mtime: r.mtime, lastEdit: r.lastEdit };
      state.dirty = false;
      const top = cm.getScrollInfo().top;
      cm.setValue(r.content);
      cm.clearHistory();
      updateUndoButtons();
      codeLines = new Set();
      markCodeLines();
      state.loading = false;
      if (force) cm.scrollTo(0, top); else { cm.scrollTo(0, 0); pvPane.scrollTop = 0; }
      store.set('last', r.path);
      if (location.hash.slice(2) !== encPath(r.path)) history.pushState(null, '', '#/' + encPath(r.path));
      startCollab(r.path);
      $('#workspace').classList.remove('no-file');
      setSaveState('', '');
      if (!force && !keepView && state.view !== 'preview') setView('preview', { render: false });
      $('#app').classList.remove('no-file');
      renderCrumbs();
      renderLastEdit();
      renderView();
      loadBacklinks();
      markActive();
      revealInTree(r.path);
      setRailActive();
      document.title = stripMd(basename(r.path)) + ' – MD Notes';
      closeSidebarMobile();
      if (line) jumpTo(line);
      else if ((state.view === 'edit' || state.view === 'split') && !matchMedia('(pointer: coarse)').matches) setTimeout(() => cm.focus(), 0);
      setTimeout(() => cm.refresh(), 0);
    } catch (e) {
      state.loading = false;
      if (e.status === 404) { toast(tx('Notiz nicht gefunden'), true); store.set('last', null); showEmpty(); }
      else toast(`${tx('Öffnen fehlgeschlagen:')} ` + e.message, true);
    }
  }

  function jumpTo(line) {
    if (state.view === 'preview' || state.view === 'live') setView(state.editView !== 'live' ? state.editView : (innerWidth < 860 ? 'edit' : 'split'));
    setTimeout(() => {
      cm.focus();
      cm.setCursor({ line: line - 1, ch: 0 });
      cm.scrollIntoView({ line: line - 1, ch: 0 }, 140);
    }, 30);
  }

  function showEmpty() {
    if (liveEdit) finishLiveEdit(false);
    stopCollab();
    state.current = null; state.dirty = false;
    $('#app').classList.add('no-file');
    renderLastEdit();
    $('#workspace').classList.add('no-file');
    $('#crumbs').innerHTML = '';
    setSaveState('', '');
    $('#stats').textContent = '';
    document.title = 'MD Notes';
    if (location.hash && location.hash !== '#/') history.pushState(null, '', location.pathname + '#/');
    markActive();
    setRailActive();
    loadOverview();
  }
  const showHome = async () => { if (state.dirty) await save(); showEmpty(); closePanelMobile(); };

  window.addEventListener('popstate', () => {
    const p = safeDecode(location.hash.slice(2));
    if (!p && !state.current) return;
    if (p) openFile(p); else if (state.current) showEmpty();
  });

  // ---------- Breadcrumbs + Titel umbenennen ----------
  function renderCrumbs() {
    const c = $('#crumbs');
    if (!state.current) { c.innerHTML = ''; return; }
    const parts = state.current.path.split('/');
    const name = stripMd(parts.pop());
    const shown = isPrivate(state.current.path) ? ['\u0000', ...parts.slice(2)] : parts;
    $('#app').classList.toggle('note-private', isPrivate(state.current.path));
    c.innerHTML = shown.map(p => p === '\u0000'
      ? `<span class="path priv-crumb" title="${tx('Nur für dich sichtbar')}"><svg><use href="#i-lock"/></svg>${tx('Privat')}</span><span class="sep path">/</span>`
      : `<span class="path">${esc(p)}</span><span class="sep path">/</span>`).join('') +
      `<input class="title" id="titleInput" value="${esc(name)}" spellcheck="false" title="${canWrite() ? tx('Klicken zum Umbenennen') : ''}"${canWrite() ? '' : ' readonly'}>`;
    const inp = $('#titleInput');
    const fit = () => { inp.style.width = Math.max(60, Math.min(520, inp.value.length * 8.6 + 20)) + 'px'; };
    fit();
    inp.addEventListener('input', fit);
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); inp.blur(); }
      if (e.key === 'Escape') { inp.value = name; inp.blur(); }
    });
    inp.addEventListener('blur', () => {
      const v = inp.value.trim();
      if (v && v !== name) renamePath(state.current.path, joinPath(parts.join('/'), v + '.md'));
      else { inp.value = name; fit(); }
    });
  }

  // ---------- Dateibaum ----------
  function flatten(nodes, out = []) {
    for (const n of nodes) { if (n.type === 'dir') flatten(n.children, out); else out.push(n); }
    return out;
  }

  async function refreshTree() {
    try {
      const r = await api('GET', '/api/tree');
      const { tree } = r;
      state.tree = tree;
      state.privateRoot = r.privateRoot || null;
      state.privateInfo = r.privateInfo || { versioned: true, pushed: false };
      state.files = flatten(tree);
      renderTree();
      refreshTags();
      $('#trashCount').hidden = !r.trash; $('#trashCount').textContent = r.trash || '';
      const n = state.files.filter(f => f.md).length;
      $('#noteCount').textContent = n;
    } catch (e) { toast(`${tx('Dateiliste konnte nicht geladen werden:')} ` + e.message, true); }
  }

  function renderTree() {
    const root = $('#tree');
    root.innerHTML = '';
    if (!state.tree.length) { root.innerHTML = `<div class="tree-empty">${tx('Noch keine Notizen. Leg mit ＋ die erste an.')}</div>`; return; }
    const priv = state.tree.find(n => n.private);
    if (!priv) { root.appendChild(buildNodes(state.tree)); markActive(); return; }
    // Zwei Bereiche: „Privat“ oben, dann ein Trennstrich und „Für alle“ – beide aufklappbar
    root.appendChild(buildNodes([priv]));
    const sep = document.createElement('div'); sep.className = 'tree-sep'; sep.setAttribute('role', 'separator'); root.appendChild(sep);
    // „Für alle“ als Überschrift, die Notizen direkt darunter
    const rest = state.tree.filter(n => n !== priv);
    const head = document.createElement('div');
    head.className = 'tree-section';
    head.title = tx('Alle mit Zugang sehen diese Notizen.');
    head.innerHTML = `<svg><use href="#i-users"/></svg><span>${tx('Für alle')}</span><span class="priv-count">${countFiles(rest) || ''}</span>`;
    root.appendChild(head);
    if (rest.length) root.appendChild(buildNodes(rest));
    else root.insertAdjacentHTML('beforeend', `<div class="tree-hint">${tx('Noch keine Notizen für alle.')}</div>`);
    markActive();
  }

  const countFiles = nodes => nodes.reduce((n, x) => n + (x.type === 'dir' ? countFiles(x.children) : x.md ? 1 : 0), 0);
  function buildNodes(nodes) {
    const frag = document.createDocumentFragment();
    for (const n of nodes) {
      const item = document.createElement('div');
      item.className = 'tree-item';
      item.dataset.path = n.path;
      item.dataset.type = n.type;
      item.draggable = true;
      item.tabIndex = 0;
      if (n.type === 'dir') {
        const open = state.open.has(n.path);
        if (open) item.classList.add('open');
        if (n.private) {
          item.classList.add('tree-private'); item.draggable = false;
          item.title = tx('Nur für dich sichtbar – kein anderer Benutzer sieht diese Notizen, auch keine Administratoren.');
        }
        item.innerHTML = `<svg class="chev"><use href="#i-chev"/></svg><svg><use href="#${n.private ? 'i-lock' : 'i-folder'}"/></svg><span class="name">${esc(n.name)}</span>`
          + (n.private ? `<span class="priv-count">${countFiles(n.children) || ''}</span>` : '') + `<span class="more"><svg><use href="#i-dots"/></svg></span>`;
        frag.appendChild(item);
        const kids = document.createElement('div');
        kids.className = 'tree-children';
        kids.hidden = !open;
        if (n.private && !n.children.length) kids.innerHTML = `<div class="tree-hint">${tx('Noch leer – nur du siehst, was du hier ablegst.')}</div>`;
        else kids.appendChild(buildNodes(n.children));
        frag.appendChild(kids);
      } else {
        const icon = n.md ? 'i-file' : 'i-attach';
        item.innerHTML = `<span class="spacer"></span><svg><use href="#${icon}"/></svg><span class="name">${esc(n.md ? stripMd(n.name) : n.name)}</span><span class="more"><svg><use href="#i-dots"/></svg></span>`;
        frag.appendChild(item);
      }
    }
    return frag;
  }

  function toggleFolder(item, force) {
    const p = item.dataset.path;
    const open = force ?? !state.open.has(p);
    if (open) state.open.add(p); else state.open.delete(p);
    store.set('openFolders', [...state.open]);
    item.classList.toggle('open', open);
    item.nextElementSibling.hidden = !open;
  }

  function markActive() {
    $$('.tree-item.active').forEach(el => el.classList.remove('active'));
    if (!state.current) return;
    const el = $(`.tree-item[data-path="${CSS.escape(state.current.path)}"]`);
    if (el) el.classList.add('active');
  }

  function revealInTree(p) {
    const parts = p.split('/');
    let changed = false;
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join('/');
      if (!state.open.has(dir)) { state.open.add(dir); changed = true; }
    }
    if (changed) { store.set('openFolders', [...state.open]); renderTree(); }
    const el = $(`.tree-item[data-path="${CSS.escape(p)}"]`);
    if (el) el.scrollIntoView({ block: 'nearest' });
  }

  const tree = $('#tree');
  tree.addEventListener('click', e => {
    const item = e.target.closest('.tree-item');
    if (!item) return;
    if (e.target.closest('.more')) { const r = e.target.closest('.more').getBoundingClientRect(); return itemMenu(item, r.left, r.bottom + 4); }
    if (item.dataset.type === 'dir') toggleFolder(item);
    else openFile(item.dataset.path);
  });
  tree.addEventListener('keydown', e => {
    const item = e.target.closest('.tree-item');
    if (item && e.key === 'Enter') item.click();
    if (!canWrite()) return;
    const fixed = item && item.dataset.path === state.privateRoot;   // „Privat“ selbst nicht löschen/umbenennen
    if (item && !fixed && (e.key === 'Delete' || e.key === 'Backspace') && !e.repeat) deletePath(item.dataset.path, item.dataset.type);
    if (item && !fixed && e.key === 'F2') renamePrompt(item.dataset.path, item.dataset.type);
  });
  const rootMenu = (x, y) => showMenu(x, y, [
      ...(canWrite() ? [
        { icon: 'i-note-plus', label: tx('Neue Notiz'), action: () => newNotePrompt('') },
        { icon: 'i-folder-plus', label: tx('Neuer Ordner'), action: () => newFolderPrompt('') },
        { icon: 'i-upload', label: tx('Dateien hochladen …'), action: () => pickUpload('') },
        { icon: 'i-folder', label: tx('Ordner hochladen …'), action: () => pickFolderUpload('') },
        '-'] : []),
      { icon: 'i-archive', label: tx('Alle Notizen als ZIP'), action: () => downloadZip('') },
    ]);
  tree.addEventListener('contextmenu', e => {
    const item = e.target.closest('.tree-item');
    e.preventDefault();
    if (item) itemMenu(item, e.clientX, e.clientY);
    else rootMenu(e.clientX, e.clientY);
  });

  function itemMenu(item, x, y) {
    const p = item.dataset.path, type = item.dataset.type;
    const items = [];
    if (!canWrite()) {
      showMenu(x, y, [type === 'file'
        ? { icon: 'i-download', label: tx('Herunterladen'), action: () => download(p) }
        : { icon: 'i-archive', label: tx('Als ZIP herunterladen'), action: () => downloadZip(p) }]);
      return;
    }
    if (type === 'dir') {
      items.push({ icon: 'i-note-plus', label: tx('Neue Notiz hier'), action: () => newNotePrompt(p) });
      items.push({ icon: 'i-folder-plus', label: tx('Neuer Unterordner'), action: () => newFolderPrompt(p) });
      items.push({ icon: 'i-upload', label: tx('Dateien hierher hochladen …'), action: () => pickUpload(p) });
      items.push({ icon: 'i-folder', label: tx('Ordner hierher hochladen …'), action: () => pickFolderUpload(p) });
      items.push({ icon: 'i-archive', label: tx('Als ZIP herunterladen'), action: () => downloadZip(p) });
      items.push('-');
    } else {
      items.push({ icon: 'i-copy', label: tx('Duplizieren'), action: () => duplicate(p) });
      items.push({ icon: 'i-download', label: tx('Herunterladen'), action: () => download(p) });
    }
    const privRoot = state.privateRoot;
    if (p === privRoot) { items.pop(); return showMenu(x, y, items); }   // „Privat“ selbst: nicht umbenennen/löschen
    items.push({ icon: 'i-rename', label: tx('Umbenennen'), action: () => renamePrompt(p, type) });
    if (privRoot) {
      if (isPrivate(p)) items.push({ icon: 'i-unlock', label: tx('Für alle freigeben (in den Hauptordner)'), action: () => moveVisibility(p, false) });
      else items.push({ icon: 'i-lock', label: tx('In „Privat“ verschieben'), action: () => moveVisibility(p, true) });
    }
    items.push('-');
    items.push({ icon: 'i-trash', label: tx('Löschen'), danger: true, action: () => deletePath(p, type) });
    showMenu(x, y, items);
  }

  // Drag & Drop zum Verschieben
  let dragPath = null;
  tree.addEventListener('dragstart', e => {
    const item = e.target.closest('.tree-item');
    if (!item || !canWrite()) { e.preventDefault(); return; }
    dragPath = item.dataset.path;
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('text/plain', dragPath);
    e.dataTransfer.setData('application/x-mdnotes-path', JSON.stringify({ path: dragPath, type: item.dataset.type }));
  });
  tree.addEventListener('dragover', e => {
    if (!dragPath && [...(e.dataTransfer?.types || [])].includes('Files') && canWrite()) {
      e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
      $$('.tree-item.drop').forEach(el => el.classList.remove('drop'));
      const it = e.target.closest('.tree-item');
      const dirEl = it && (it.dataset.type === 'dir' ? it : tree.querySelector(`.tree-item[data-type="dir"][data-path="${CSS.escape(dirname(it.dataset.path))}"]`));
      if (dirEl) dirEl.classList.add('drop'); else tree.classList.add('drop-root');
      return;
    }
    if (!dragPath) return;
    e.preventDefault();
    $$('.tree-item.drop').forEach(el => el.classList.remove('drop'));
    const item = e.target.closest('.tree-item[data-type="dir"]');
    if (item) item.classList.add('drop');
  });
  tree.addEventListener('dragleave', e => { if (!tree.contains(e.relatedTarget)) { $$('.tree-item.drop').forEach(el => el.classList.remove('drop')); tree.classList.remove('drop-root'); } });
  tree.addEventListener('drop', async e => {
    tree.classList.remove('drop-root');
    if (!dragPath && e.dataTransfer?.files?.length && canWrite()) {
      e.preventDefault();
      $$('.tree-item.drop').forEach(el => el.classList.remove('drop'));
      const it = e.target.closest('.tree-item');
      const dir = it ? (it.dataset.type === 'dir' ? it.dataset.path : dirname(it.dataset.path)) : '';
      return droppedSources(e.dataTransfer).then(src => importFiles(src, dir));
    }
    if (!dragPath) return;
    e.preventDefault();
    $$('.tree-item.drop').forEach(el => el.classList.remove('drop'));
    const item = e.target.closest('.tree-item[data-type="dir"]');
    const destDir = item ? item.dataset.path : '';
    const from = dragPath; dragPath = null;
    if (destDir === from || destDir.startsWith(from + '/') || dirname(from) === destDir) return;
    await renamePath(from, joinPath(destDir, basename(from)));
    if (destDir) { state.open.add(destDir); store.set('openFolders', [...state.open]); renderTree(); }
  });
  tree.addEventListener('dragend', () => { dragPath = null; hideIns(); });

  // ---------- Datei aus dem Baum ins Dokument ziehen → passendes Markdown ----------
  const IMG_EXT = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;
  const isTreeDrag = e => [...(e.dataTransfer?.types || [])].includes('application/x-mdnotes-path');
  function treeDragInfo(e) {
    try { return JSON.parse(e.dataTransfer.getData('application/x-mdnotes-path')); } catch { return null; }
  }
  function markdownForPath(path, type) {
    if (!state.current || type === 'dir') return null;
    if (/\.md$/i.test(path)) {
      // Notiz → Wiki-Link; bei gleichnamigen Notizen mit Ordner, damit der Link eindeutig ist
      const short = stripMd(basename(path));
      const hit = resolveWiki(short);
      return `[[${hit && hit.path === path ? short : stripMd(path)}]]`;
    }
    const rel = encPath(relativePath(dirname(state.current.path), path)).replace(/%2F/g, '/');
    const name = basename(path).replace(/\.[^.]+$/, '');
    return IMG_EXT.test(path) ? `![${name}](${rel})` : `[${basename(path)}](${rel})`;
  }
  function dropIntoEditor(ed, e) {
    if (!isTreeDrag(e)) return false;
    e.preventDefault();
    const info = treeDragInfo(e); dragPath = null;
    const md = info && markdownForPath(info.path, info.type);
    if (!md) { toast(info?.type === 'dir' ? tx('Ordner lassen sich nicht verlinken – zieh eine Datei hinein.') : tx('Hier kann nichts eingefügt werden.')); return true; }
    const pos = ed.coordsChar({ left: e.clientX, top: e.clientY }, 'window');
    ed.focus();
    ed.setCursor(pos);
    const line = ed.getLine(pos.line), before = line.slice(0, pos.ch), after = line.slice(pos.ch);
    // Mitten im Text mit Leerzeichen abgrenzen; in einer leeren Zeile steht es für sich
    let text = md;
    if (before && !/\s$/.test(before)) text = ' ' + text;
    if (after && !/^\s/.test(after)) text += ' ';
    ed.replaceRange(text, pos, pos, '+input');
    cm.changeGeneration(true);
    toast(`${tx('Eingefügt:')} ` + md);
    return true;
  }
  // Live-Ansicht ohne offenen Block: als neuer Absatz an der Plus-Linie ablegen
  let dropAt = null;
  $('#livePane').addEventListener('dragover', e => {
    if (!isTreeDrag(e) || !canWrite() || e.target.closest('.lv-block.editing')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const els = [...$('#live').querySelectorAll(':scope > .lv-block')];
    if (!els.length) { dropAt = { after: -1 }; return; }
    const pane = $('#livePane'), pr = pane.getBoundingClientRect();
    // nächste Grenze zwischen zwei Blöcken (oder vor dem ersten / hinter dem letzten)
    let best = null;
    for (let k = 0; k <= els.length; k++) {
      const y = k === 0 ? els[0].getBoundingClientRect().top : els[k - 1].getBoundingClientRect().bottom;
      const d = Math.abs(e.clientY - y);
      if (!best || d < best.d) best = { d, k, y };
    }
    const ref = els[Math.min(best.k, els.length - 1)].getBoundingClientRect();
    dropAt = { after: best.k - 1 };
    insLine.style.top = (best.y - pr.top + pane.scrollTop - 9) + 'px';
    insLine.style.left = (ref.left - pr.left) + 'px';
    insLine.style.width = ref.width + 'px';
    insLine.hidden = false; insLine.classList.add('dropping');
  });
  $('#livePane').addEventListener('dragleave', e => { if (!$('#livePane').contains(e.relatedTarget)) { hideIns(); insLine.classList.remove('dropping'); } });
  $('#livePane').addEventListener('drop', e => {
    if (!isTreeDrag(e) || e.target.closest('.lv-block.editing')) return;
    e.preventDefault();
    hideIns(); insLine.classList.remove('dropping');
    const info = treeDragInfo(e); dragPath = null;
    const md = info && markdownForPath(info.path, info.type);
    if (!md) { toast(tx('Ordner lassen sich nicht verlinken – zieh eine Datei hinein.')); return; }
    if (liveEdit) finishLiveEdit(true);
    const k = dropAt ? dropAt.after : liveBlocks.length - 1;
    const text = cm.getValue();
    collab.um && collab.um.stopCapturing();
    if (k >= 0 && liveBlocks[k]) cm.replaceRange('\n\n' + md, cm.posFromIndex(liveBlocks[k].end), null, '+move');
    else if (liveBlocks.length) {
      const first = liveBlocks[0].type === 'frontmatter' ? liveBlocks[0].end : 0;
      cm.replaceRange(first ? '\n\n' + md : md + '\n\n', cm.posFromIndex(first), null, '+move');
    } else cm.replaceRange((text.trim() ? '\n\n' : '') + md, cm.posFromIndex(text.length), null, '+move');
    cm.changeGeneration(true);
    collab.um && collab.um.stopCapturing();
    renderLive();
    toast(`${tx('Eingefügt:')} ` + md);
  });

  // ---------- Datei-Aktionen ----------
  function contextDir() {
    return state.current ? dirname(state.current.path) : '';
  }

  async function newNotePrompt(dir = contextDir()) {
    const priv = state.privateRoot;
    if (!priv) {   // kein privater Bereich verfügbar: wie bisher
      const name = await dialog({ title: tx('Neue Notiz'), text: dir ? tx`In Ordner „${displayPath(dir)}“. Mit „/“ gibst du Unterordner an, ein „/“ am Anfang legt sie im Hauptordner an.` : tx('Mit „/“ kannst du Ordner angeben, z. B. Projekte/Idee.'), value: '', ok: tx('Anlegen') });
      if (name) await createNote(name.startsWith('/') ? normalizePath(name) : joinPath(dir, name));
      return;
    }
    // Für alle oder nur für mich? Im privaten Ordner ist „nur für mich“ vorausgewählt, sonst die letzte Wahl.
    const inPriv = !!dir && isPrivate(dir);
    const start = inPriv ? 'me' : (dir ? 'all' : store.get('newNoteScope', 'all'));
    // Zielordner je Wahl: der aktuelle Ordner, wenn er zum Bereich passt – sonst die oberste Ebene des Bereichs
    const baseFor = sc => sc === 'me' ? (inPriv ? dir : priv) : (inPriv ? '' : dir);
    const where = sc => { const b = baseFor(sc); return b ? `„${displayPath(b)}“` : tx('den Hauptordner'); };
    const res = await dialog({
      title: tx('Neue Notiz'), value: '', ok: tx('Anlegen'),
      choice: {
        value: start,
        options: [{ id: 'all', label: tx('Für alle'), icon: 'i-users' }, { id: 'me', label: tx('Nur für mich'), icon: 'i-lock' }],
        text: sc => (sc === 'me' ? `${tx('Nur du siehst sie – sie liegt in deinem privaten Bereich.')} ` : `${tx('Alle mit Zugang sehen sie.')} `)
          + tx`Kommt in ${where(sc)}. Mit „/“ gibst du Unterordner an, z. B. Projekte/Idee.`,
      },
    });
    if (!res) return;
    if (!dir || inPriv === (res.choice === 'me')) store.set('newNoteScope', res.choice);
    const base = res.choice === 'me' ? (res.value.startsWith('/') ? priv : baseFor('me')) : (res.value.startsWith('/') ? '' : baseFor('all'));
    await createNote(joinPath(base, res.value.replace(/^\/+/, '')));
  }

  async function createNote(p, content) {
    if (isPrivate(p) && !(await confirmPrivate('anlegen'))) return;
    try {
      const r = await api('POST', '/api/file', { path: p, content });
      await refreshTree();
      await openFile(r.path);
      setView(state.editView);
      if (state.view === 'live') startLiveEdit(-1);
      else { cm.focus(); cm.setCursor(cm.lineCount(), 0); }
    } catch (e) { toast(e.message, true); }
  }

  async function newFolderPrompt(dir = contextDir()) {
    const name = await dialog({ title: tx('Neuer Ordner'), text: dir ? tx`In „${displayPath(dir)}“ – ein „/“ am Anfang legt ihn im Hauptordner an.` : '', value: '', ok: tx('Anlegen') });
    if (!name) return;
    try {
      const r = await api('POST', '/api/folder', { path: name.startsWith('/') ? normalizePath(name) : joinPath(dir, name) });
      state.open.add(r.path);
      if (dir) state.open.add(dir);
      store.set('openFolders', [...state.open]);
      await refreshTree();
    } catch (e) { toast(e.message, true); }
  }

  async function renamePrompt(p, type) {
    const isMd = type === 'file' && /\.md$/i.test(p);
    const cur = isMd ? stripMd(basename(p)) : basename(p);
    const name = await dialog({ title: tx('Umbenennen'), value: cur, ok: tx('Umbenennen'), select: [0, type === 'file' && !isMd && cur.includes('.') ? cur.lastIndexOf('.') : cur.length] });
    if (!name || name === cur) return;
    await renamePath(p, joinPath(dirname(p), isMd ? name + '.md' : name));
  }

  // ---------- Hinweis, bevor etwas im privaten Bereich landet ----------
  const privWarnOn = () => state.user?.prefs?.privateWarn !== false;
  function confirmPrivate(action = 'speichern') {
    if (!privWarnOn()) return Promise.resolve(true);
    const info = state.privateInfo || { versioned: true, pushed: false };
    const labels = { anlegen: tx('Verstanden, privat anlegen'), verschieben: tx('Verstanden, in „Privat“ verschieben'), hochladen: tx('Verstanden, privat hochladen'), wiederherstellen: tx('Verstanden, wiederherstellen'), speichern: tx('Verstanden, fortfahren') };
    return new Promise(resolve => {
      const ov = document.createElement('div');
      ov.className = 'overlay priv-warn';
      ov.innerHTML = `<div class="pw-box" role="alertdialog" aria-labelledby="pwTitle" aria-describedby="pwBody">
        <div class="pw-head"><span class="pw-ico"><svg><use href="#i-lock"/></svg></span>
          <div><h3 id="pwTitle">${tx('Gut zu wissen: So privat sind private Notizen')}</h3><p>${tx('Bevor du etwas in deinen Bereich „Privat“ legst:')}</p></div></div>
        <ul class="pw-list" id="pwBody">
          <li class="ok"><svg><use href="#i-check"/></svg><div>${tx('<b>Nur du siehst sie in MD Notes.</b> Andere Benutzer finden sie weder im Dateibaum noch in Suche, Tags oder auf der Startseite – auch Administratoren nicht.')}</div></li>
          <li class="warn"><svg><use href="#i-unlock"/></svg><div>${tx('<b>Nicht verschlüsselt.</b> Die Notizen liegen als normale Textdateien auf dem Server. Wer direkten Zugriff auf den Server oder den Notizen-Ordner hat (z. B. per SSH, Backup oder Docker-Volume), kann sie lesen.')}</div></li>
          ${info.versioned
            ? `<li class="warn"><svg><use href="#i-history"/></svg><div>${tx`<b>Versioniert.</b> Jede Änderung wird im Git-Verlauf gespeichert. Alte Stände bleiben dort erhalten – auch wenn du die Notiz später änderst oder löschst.${info.pushed ? ` ${tx('<b>Der Verlauf wird außerdem an ein entferntes Git-Repository übertragen.</b>')}` : ''}`}</div></li>`
            : `<li class="ok"><svg><use href="#i-history"/></svg><div>${tx('<b>Nicht versioniert.</b> Auf diesem Server werden private Notizen nicht im Git-Verlauf gespeichert – dafür gibt es für sie auch keine älteren Versionen.')}</div></li>`}
        </ul>
        <p class="pw-tip">${tx('Für wirklich Vertrauliches wie Passwörter, Zugangsdaten oder Gesundheitsdaten nimm lieber einen Passwort-Manager oder einen verschlüsselten Speicher.')}</p>
        <label class="pw-check"><input type="checkbox" id="pwHide"> ${tx('Diesen Hinweis nicht mehr anzeigen <small>(wieder einschalten unter „Mein Konto“)</small>')}</label>
        <div class="pw-foot"><button class="btn" data-no>${tx('Abbrechen')}</button><button class="btn primary" data-yes>${esc(labels[action] || labels.speichern)}</button></div>
      </div>`;
      document.body.appendChild(ov);
      const close = ok => {
        if (ok && ov.querySelector('#pwHide').checked) { savePrefs({ privateWarn: false }); toast(tx('Der Hinweis wird nicht mehr angezeigt – unter „Mein Konto“ kannst du ihn wieder einschalten.')); }
        document.removeEventListener('keydown', onKey, true); ov.remove(); resolve(ok);
      };
      const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); } };
      document.addEventListener('keydown', onKey, true);
      ov.querySelector('[data-no]').onclick = () => close(false);
      ov.querySelector('[data-yes]').onclick = () => close(true);
      ov.addEventListener('mousedown', e => { if (e.target === ov) close(false); });
      setTimeout(() => ov.querySelector('[data-yes]').focus(), 20);
    });
  }

  // Zwischen „Privat“ und dem gemeinsamen Bereich verschieben (Ordnerstruktur bleibt erhalten)
  async function moveVisibility(p, toPrivate) {
    const rest = isPrivate(p) ? p.replace(PRIV_RE, '').replace(/^\//, '') : p;
    const target = toPrivate ? joinPath(state.privateRoot, rest) : rest;
    const name = stripMd(basename(p));
    if (!toPrivate) {
      const ok = await dialog({ title: tx('Für alle freigeben?'), text: tx`„${name}“ wird in den gemeinsamen Bereich verschoben und ist dann für alle Benutzer sichtbar.`, ok: tx('Freigeben') });
      if (ok === null || ok === false) return;
    }
    if (state.files.some(f => f.path === target || f.path.startsWith(target + '/'))) return toast(tx`Dort gibt es schon „${displayPath(target)}“.`, true);
    if (await renamePath(p, target) === false) return;
    const dir = dirname(target);
    if (dir) { state.open.add(dir); if (toPrivate) state.open.add(state.privateRoot); store.set('openFolders', [...state.open]); renderTree(); }
    toast(toPrivate ? tx`„${name}“ ist jetzt privat – nur du siehst es.` : tx`„${name}“ ist jetzt für alle sichtbar.`);
  }
  async function renamePath(from, to) {
    if (from === to) return;
    if (isPrivate(to) && !isPrivate(from) && !(await confirmPrivate('verschieben'))) return false;
    if (state.current && (state.current.path === from || state.current.path.startsWith(from + '/')) && state.dirty) await save();
    try {
      const r = await api('POST', '/api/rename', { from, to });
      // offene Ordner mitziehen
      state.open = new Set([...state.open].map(o => o === from ? r.path : o.startsWith(from + '/') ? r.path + o.slice(from.length) : o));
      store.set('openFolders', [...state.open]);
      if (state.current && (state.current.path === from || state.current.path.startsWith(from + '/'))) {
        state.current.path = r.path + state.current.path.slice(from.length);
        history.replaceState(null, '', '#/' + encPath(state.current.path));
        store.set('last', state.current.path);
        document.title = stripMd(basename(state.current.path)) + ' – MD Notes';
        renderCrumbs();
      }
      await refreshTree();
      toast(tx('Umbenannt'));
    } catch (e) {
      toast(e.message, true);
      renderCrumbs();
    }
  }

  async function deletePath(p, type) {
    const ok = await dialog({
      title: type === 'dir' ? tx('Ordner löschen?') : tx('Notiz löschen?'),
      text: tx`„${basename(p)}“${type === 'dir' ? tx(' und sein gesamter Inhalt werden') : tx(' wird')} in den Papierkorb (.trash) verschoben.`,
      ok: tx('Löschen'), danger: true,
    });
    if (!ok) return;
    try {
      if (state.current && (state.current.path === p || state.current.path.startsWith(p + '/'))) { state.dirty = false; showEmpty(); }
      await api('DELETE', '/api/file?path=' + encodeURIComponent(p));
      await refreshTree();
      toast(tx('In den Papierkorb verschoben'));
    } catch (e) { toast(e.message, true); }
  }

  async function duplicate(p) {
    try {
      if (state.current?.path === p && state.dirty) await save();
      const r = await api('GET', '/api/file?path=' + encodeURIComponent(p));
      let i = 1, target;
      const base = stripMd(p);
      do { target = tx`${base} Kopie${i > 1 ? ' ' + i : ''}.md`; i++; } while (state.files.some(f => f.path === target));
      await createNote(target, r.content);
    } catch (e) { toast(e.message, true); }
  }

  // ---------- Dateien in einen Ordner hochladen (.md wird zur Notiz) ----------
  let uploadDir = '';
  function pickUpload(dir) { uploadDir = dir; $('#treeUpload').click(); }
  function pickFolderUpload(dir) { uploadDir = dir; $('#treeUploadDir').click(); }
  const fromInput = input => [...input.files].map(f => ({ path: f.webkitRelativePath || f.name, file: f }));
  $('#treeUpload').addEventListener('change', e => { const s = fromInput(e.target); e.target.value = ''; if (s.length) importFiles(s, uploadDir); });
  $('#treeUploadDir').addEventListener('change', e => { const s = fromInput(e.target); e.target.value = ''; if (s.length) importFiles(s, uploadDir); });
  $('#btnUpload').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect();
    showMenu(r.left, r.bottom + 4, [
      { icon: 'i-upload', label: tx('Dateien hochladen …'), action: () => pickUpload('') },
      { icon: 'i-folder', label: tx('Ordner hochladen …'), action: () => pickFolderUpload('') },
    ]);
  });
  // ---------- Import: Dateien, Ordner, ZIP-Archive, HTML, HEIC ----------
  // Alles Umwandeln passiert im Browser; zum Server gehen nur erlaubte Dateien (er prüft sie zusätzlich).
  const IMP = {
    text: /\.(md|markdown|mdown|mkdn?|txt)$/i, img: /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i,
    html: /\.html?$/i, heic: /\.(heic|heif)$/i, zip: /\.zip$/i,
  };
  const IMP_ACCEPT = '.md,.markdown,.mdown,.mkd,.mkdn,.txt,.png,.jpg,.jpeg,.gif,.webp,.svg,.avif,.bmp,.html,.htm,.heic,.heif,.zip';
  const IMP_MAX_FILE = 25 * 1024 * 1024, IMP_MAX_TOTAL = 500 * 1024 * 1024, IMP_MAX_COUNT = 5000;
  const scriptCache = {};
  const loadScript = (src, global) => window[global] ? Promise.resolve(window[global]) : (scriptCache[src] ||= new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src;
    s.onload = () => res(window[global]); s.onerror = () => { delete scriptCache[src]; rej(new Error(tx`Konnte ${src} nicht laden`)); };
    document.head.appendChild(s);
  }));
  const libFflate = () => loadScript('vendor/import/fflate.js', 'fflate');
  const libTurndown = async () => { await loadScript('vendor/import/turndown.js', 'TurndownService'); await loadScript('vendor/import/turndown-gfm.js', 'turndownPluginGfm'); return window.TurndownService; };
  const libHeic = () => loadScript('vendor/import/heic2any.js', 'heic2any');

  // Datei-/Ordnernamen so bereinigen, wie der Server sie annimmt
  const cleanSeg = s => s.normalize('NFC').replace(/[^\w.\-äöüÄÖÜß ()]/g, '_').replace(/^\.+/, '_').trim() || '_';
  const skipPath = p => p.split('/').some(s => s.startsWith('.') || s === '__MACOSX' || /^(thumbs\.db|desktop\.ini)$/i.test(s));

  // Ordner, die vom Rechner gezogen werden: Einträge rekursiv lesen (muss noch im Drop-Ereignis beginnen)
  function droppedSources(dt) {
    const entries = [...(dt.items || [])].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    if (!entries.length) return Promise.resolve([...(dt.files || [])].map(f => ({ path: f.name, file: f })));
    const out = [];
    const readAll = r => new Promise((res, rej) => { const acc = []; const next = () => r.readEntries(b => b.length ? (acc.push(...b), next()) : res(acc), rej); next(); });
    const walk = async (e, base) => {
      if (e.isFile) out.push({ path: base + e.name, file: await new Promise((res, rej) => e.file(res, rej)) });
      else if (e.isDirectory) for (const c of await readAll(e.createReader())) await walk(c, base + e.name + '/');
    };
    return Promise.all(entries.map(e => walk(e, ''))).then(() => out);
  }

  // Fortschrittsanzeige
  function importProgress() {
    let el = $('#impProg');
    if (!el) { el = document.createElement('div'); el.id = 'impProg'; el.className = 'imp-prog'; el.innerHTML = '<div class="imp-txt"></div><div class="imp-bar"><i></i></div>'; document.body.appendChild(el); }
    el.hidden = false;
    return {
      set(text, frac) { el.querySelector('.imp-txt').textContent = text; el.querySelector('.imp-bar i').style.width = Math.round((frac || 0) * 100) + '%'; },
      done() { el.hidden = true; },
    };
  }

  // HTML → Markdown (eingebettete Bilder werden als eigene Dateien abgelegt)
  async function htmlToMarkdown(html, notePath, extra) {
    const TD = await libTurndown();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script, style, noscript, iframe, object, embed, template, link, meta, form, button, input, select, textarea, svg').forEach(n => n.remove());
    const stem = basename(notePath).replace(/\.[^.]+$/, '');
    const dir = dirname(notePath);
    let n = 0;
    for (const img of doc.querySelectorAll('img[src^="data:image/"]')) {
      const m = /^data:image\/(png|jpe?g|gif|webp|svg\+xml|bmp|avif);base64,(.+)$/i.exec(img.getAttribute('src').replace(/\s/g, ''));
      if (!m) { img.remove(); continue; }
      const ext = m[1].toLowerCase().replace('jpeg', 'jpg').replace('svg+xml', 'svg');
      const bin = atob(m[2]); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const imgName = tx`${stem}-bild-${++n}.${ext}`;
      extra.push({ path: joinPath(dir, tx`${stem}-bilder/${imgName}`), file: new Blob([u8], { type: 'image/' + m[1] }), from: 'html' });
      img.setAttribute('src', tx`${encodeURI(stem)}-bilder/${encodeURI(imgName)}`);
    }
    // Links auf andere HTML-Seiten des Imports zeigen künftig auf die .md-Notizen
    doc.querySelectorAll('a[href]').forEach(a => {
      const h = a.getAttribute('href');
      if (!/^[a-z]+:|^#|^\/\//i.test(h) && /\.html?(#|$)/i.test(h)) a.setAttribute('href', h.replace(/\.html?(?=#|$)/i, '.md'));
    });
    const td = new TD({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*', hr: '---' });
    td.use(window.turndownPluginGfm.gfm);
    td.remove(['head']);
    // Listen kompakt: „- Punkt“ statt „-   Punkt“ (Unterpunkte passend eingerückt)
    td.addRule('listItemKompakt', {
      filter: 'li',
      replacement(content, node, opt) {
        const parent = node.parentNode;
        let prefix = opt.bulletListMarker + ' ';
        if (parent.nodeName === 'OL') { const start = +parent.getAttribute('start') || 1; prefix = (start + [...parent.children].indexOf(node)) + '. '; }
        content = content.replace(/^\n+/, '').replace(/\n+$/, '\n').replace(/\n/gm, '\n' + ' '.repeat(prefix.length));
        return prefix + content + (node.nextSibling && !/\n$/.test(content) ? '\n' : '');
      },
    });
    let md = td.turndown(doc.body || doc.documentElement).replace(/\n{3,}/g, '\n\n').trim();
    const title = (doc.title || '').trim();
    if (title && !/^# /m.test(md.split('\n').slice(0, 3).join('\n'))) md = `# ${title}\n\n${md}`;
    return md + '\n';
  }

  // Quellen einsammeln, ZIPs entpacken, umwandeln → Liste fertiger Dateien
  async function prepareImport(sources, prog) {
    const files = [], skipped = [], conv = { html: 0, heic: 0, txt: 0, zip: 0 };
    let total = 0;
    const queue = [...sources];
    while (queue.length) {
      const { path: p0, file } = queue.shift();
      const p = p0.replace(/\\/g, '/').replace(/^\/+/, '');
      const name = basename(p);
      if (skipPath(p)) continue;   // .obsidian, .git, __MACOSX …: still überspringen
      if (files.length >= IMP_MAX_COUNT) { skipped.push({ path: p, why: tx`mehr als ${IMP_MAX_COUNT} Dateien` }); continue; }
      if (IMP.zip.test(name)) {
        prog.set(tx`Entpacke ${name} …`, 0);
        const fflate = await libFflate();
        let entries;
        try {
          let size = 0;
          entries = fflate.unzipSync(new Uint8Array(await file.arrayBuffer()), {
            filter: f => { if (f.name.endsWith('/') || skipPath(f.name)) return false; if (f.originalSize > IMP_MAX_FILE) { skipped.push({ path: f.name, why: tx('größer als 25 MB') }); return false; } size += f.originalSize; return size <= IMP_MAX_TOTAL; },
          });
        } catch (e) { skipped.push({ path: p, why: tx('ZIP-Archiv ist beschädigt oder verschlüsselt') }); continue; }
        const names = Object.keys(entries).map(n => n.replace(/\\/g, '/'));
        // Hat das Archiv genau einen Hauptordner, wird dieser übernommen – sonst ein Ordner mit dem Namen des Archivs
        const tops = new Set(names.map(n => n.split('/')[0]));
        const single = tops.size === 1 && names.every(n => n.includes('/'));
        const base = joinPath(dirname(p), single ? '' : name.replace(/\.zip$/i, ''));
        Object.keys(entries).forEach((n, i) => queue.push({ path: joinPath(base, names[i]), file: new Blob([entries[n]]) }));
        conv.zip++;
        continue;
      }
      if (file.size > IMP_MAX_FILE) { skipped.push({ path: p, why: tx('größer als 25 MB') }); continue; }
      total += file.size;
      if (IMP.text.test(name) || IMP.img.test(name)) {
        if (/\.txt$/i.test(name)) conv.txt++;
        files.push({ path: p, file });
      } else if (IMP.html.test(name)) {
        try {
          const extra = [];
          const md = await htmlToMarkdown(await file.text(), p, extra);
          files.push({ path: p.replace(/\.html?$/i, '.md'), file: new Blob([md], { type: 'text/markdown' }) }, ...extra);
          conv.html++;
        } catch (e) { skipped.push({ path: p, why: tx('HTML konnte nicht umgewandelt werden') }); }
      } else if (IMP.heic.test(name)) {
        prog.set(tx`Wandle ${name} um …`, 0);
        try {
          const heic2any = await libHeic();
          let out = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.9 });
          if (Array.isArray(out)) out = out[0];
          files.push({ path: p.replace(/\.(heic|heif)$/i, '.jpg'), file: out });
          conv.heic++;
        } catch (e) { skipped.push({ path: p, why: tx('HEIC-Foto konnte nicht umgewandelt werden') }); }
      } else skipped.push({ path: p, why: tx('Dateityp wird nicht unterstützt') });
    }
    return { files, skipped, conv };
  }

  // Hochladen in einen Zielordner (Unterordner aus dem Import bleiben erhalten)
  async function importFiles(sources, targetDir = '') {
    if (!canWrite() || !sources.length) return;
    if (isPrivate(targetDir) && !(await confirmPrivate('hochladen'))) return;
    const prog = importProgress();
    prog.set(tx('Bereite Import vor …'), 0);
    let prep;
    try { prep = await prepareImport(sources, prog); }
    catch (e) { prog.done(); return toast(`${tx('Import fehlgeschlagen:')} ` + e.message, true); }
    const { files, skipped, conv } = prep;
    const done = [], renamed = [], errors = [];
    let i = 0, finished = 0;
    const worker = async () => {
      while (i < files.length) {
        const f = files[i++];
        const rel = dirname(f.path).split('/').filter(Boolean).map(cleanSeg).join('/');
        const dir = joinPath(targetDir, rel), name = cleanSeg(basename(f.path));
        try {
          const r = await api('POST', `/api/upload?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(name)}`, undefined, f.file);
          done.push(r.path); if (r.renamed) renamed.push(r.path);
        } catch (e) { errors.push({ path: f.path, why: e.message }); }
        finished++;
        prog.set(tx`Lade hoch … ${finished} von ${files.length}`, finished / files.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, files.length) }, worker));
    prog.done();
    if (done.length) {
      const dirs = new Set(done.map(p => dirname(p)).filter(Boolean));
      dirs.forEach(d => { let x = d; while (x) { state.open.add(x); x = dirname(x); } });
      store.set('openFolders', [...state.open]);
      await refreshTree();
    }
    const notes = done.filter(p => /\.md$/i.test(p));
    // Ein einzelnes Dokument: direkt öffnen und kurz melden
    if (sources.length === 1 && done.length === 1 && !skipped.length && !errors.length) {
      toast(tx`„${basename(done[0])}“ hochgeladen` + (conv.html ? ` ${tx('(aus HTML umgewandelt)')}` : conv.heic ? ` ${tx('(aus HEIC in JPG umgewandelt)')}` : conv.txt ? ` ${tx('(als Notiz)')}` : '') + (renamed.length ? ` ${tx('– umbenannt, da schon vorhanden')}` : ''));
      if (notes.length === 1) openFile(notes[0]);
      return;
    }
    if (done.length && !skipped.length && !errors.length && !Object.values(conv).some(Boolean) && files.length <= 5) {
      toast(tx`${done.length} ${done.length === 1 ? tx('Datei¦Anzahl') : tx('Dateien¦Anzahl')} hochgeladen` + (notes.length ? ` (${notes.length} ${notes.length === 1 ? tx('Notiz') : tx('Notizen')})` : ''));
      if (notes.length === 1) openFile(notes[0]);
      return;
    }
    importSummary({ done, renamed, errors, skipped, conv, targetDir });
  }

  function importSummary({ done, renamed, errors, skipped, conv, targetDir }) {
    const count = re => done.filter(p => re.test(p)).length;
    const notes = count(/\.md$/i), imgs = count(IMP.img);
    const convList = [conv.zip && (conv.zip > 1 ? tx`${conv.zip} ZIP-Archive entpackt` : tx('1 ZIP-Archiv entpackt')), conv.html && (conv.html > 1 ? tx`${conv.html} HTML-Seiten → Notiz` : tx('1 HTML-Seite → Notiz')),
      conv.heic && (conv.heic > 1 ? tx`${conv.heic} HEIC-Fotos → JPG` : tx('1 HEIC-Foto → JPG')), conv.txt && (conv.txt > 1 ? tx`${conv.txt} Textdateien → Notiz` : tx('1 Textdatei → Notiz'))].filter(Boolean);
    const list = (arr, cls) => `<ul class="imp-list ${cls}">${arr.slice(0, 40).map(x => `<li><span>${esc(displayPath(x.path))}</span><em>${esc(x.why)}</em></li>`).join('')}${arr.length > 40 ? `<li>${tx`<em>… und ${arr.length - 40} weitere</em>`}</li>` : ''}</ul>`;
    const m = modal({
      title: done.length ? tx('Import abgeschlossen') : tx('Nichts importiert'), wide: true,
      body: `<div class="imp-stats">
          <div><b>${notes}</b><span>${tx('Notizen')}</span></div><div><b>${imgs}</b><span>${tx('Bilder')}</span></div>
          <div class="${skipped.length + errors.length ? 'warn' : ''}"><b>${skipped.length + errors.length}</b><span>${tx('übersprungen')}</span></div>
        </div>
        ${done.length ? `<p class="imp-where">${tx`Gespeichert in <b>${esc(displayPath(targetDir) || tx('Hauptordner'))}</b>${renamed.length ? ` ${tx`· ${renamed.length} umbenannt, weil der Name schon vergeben war`}` : ''}.`}</p>` : ''}
        ${convList.length ? `<div class="imp-conv"><svg><use href="#i-check"/></svg>${esc(convList.join(' · '))}</div>` : ''}
        ${errors.length ? `<h4>${tx('Vom Server abgelehnt')}</h4>${list(errors, 'err')}` : ''}
        ${skipped.length ? `<h4>${tx('Übersprungen')}</h4>${list(skipped, 'skip')}` : ''}`,
      foot: `<button class="btn primary" data-close-ok>${tx('Fertig')}</button>`,
    });
    m.box.querySelector('[data-close-ok]').onclick = m.close;
  }

  // Ordner als ZIP: der Server packt das Archiv beim Herunterladen
  async function downloadZip(p) {
    if (state.dirty) await save();
    const a = document.createElement('a');
    a.href = '/api/zip?path=' + encodeURIComponent(p);
    a.download = '';
    document.body.appendChild(a); a.click(); a.remove();
    toast(tx`„${p ? basename(p) : tx('Alle Notizen')}“ wird als ZIP heruntergeladen …`);
  }
  function download(p) {
    const a = document.createElement('a');
    a.href = '/files/' + encPath(p);
    a.download = basename(p);
    document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------- Schnellsuche (Strg+K) ----------
  const pal = { el: $('#palette'), input: $('#paletteInput'), list: $('#paletteList'), items: [], sel: 0, seq: 0 };

  function fuzzyScore(q, s) {
    q = q.toLowerCase(); s = s.toLowerCase();
    const idx = s.indexOf(q);
    if (idx >= 0) return 1000 - idx - s.length * .1 + (s.lastIndexOf('/') < idx ? 200 : 0);
    let si = 0, score = 0;
    for (const ch of q) {
      const f = s.indexOf(ch, si);
      if (f < 0) return -1;
      score += f === si ? 5 : 1;
      si = f + 1;
    }
    return score;
  }

  function openPalette(initial = '') {
    pal.el.hidden = false;
    pal.input.value = initial;
    pal.input.focus();
    updatePalette();
  }
  function closePalette() { pal.el.hidden = true; }

  function highlight(text, q) {
    if (!q) return esc(text);
    const i = text.toLowerCase().indexOf(q.toLowerCase());
    if (i < 0) return esc(text);
    return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length));
  }

  function drawPalette(groups) {
    pal.items = [];
    let html = '';
    for (const g of groups) {
      if (!g.items.length) continue;
      if (g.title) html += `<div class="p-group">${esc(g.title)}</div>`;
      for (const it of g.items) {
        const i = pal.items.push(it) - 1;
        html += `<div class="p-item${it.create ? ' create' : ''}" data-i="${i}"><svg><use href="#${it.icon}"/></svg><div class="p-main"><div class="p-title">${it.title}</div>${it.sub ? `<div class="p-sub">${it.sub}</div>` : ''}</div></div>`;
      }
    }
    pal.list.innerHTML = html || `<div class="p-empty">${tx('Keine Treffer')}</div>`;
    pal.sel = Math.min(pal.sel, Math.max(0, pal.items.length - 1));
    markPalSel();
  }
  function markPalSel() {
    $$('.p-item', pal.list).forEach(el => el.classList.toggle('sel', +el.dataset.i === pal.sel));
    const s = $('.p-item.sel', pal.list);
    if (s) s.scrollIntoView({ block: 'nearest' });
  }

  function fileItems(q) {
    let files = state.files.filter(f => f.md);
    if (q) files = files.map(f => ({ f, s: fuzzyScore(q, stripMd(f.path)) })).filter(x => x.s >= 0).sort((a, b) => b.s - a.s).map(x => x.f);
    else files = [...files].sort((a, b) => b.mtime - a.mtime);
    return files.slice(0, q ? 12 : 10).map(f => ({
      icon: isPrivate(f.path) ? 'i-lock' : 'i-file', title: highlight(stripMd(f.name), q), sub: dirname(f.path) ? esc(displayPath(dirname(f.path))) : '',
      run: () => openFile(f.path),
    }));
  }

  const fullText = debounce(async (q, seq, base) => {
    try {
      const { results } = await api('GET', '/api/search?q=' + encodeURIComponent(q));
      if (seq !== pal.seq) return;
      const items = [];
      for (const r of results) for (const h of r.hits) {
        items.push({ icon: 'i-search', title: esc(stripMd(basename(r.path))) + `<span style="color:var(--text-3);font-weight:400"> ${tx`· Zeile ${h.line}`}</span>`, sub: highlight(h.text, q), run: () => openFile(r.path, { line: h.line }) });
        if (items.length >= 20) break;
      }
      drawPalette([...base, { title: tx('Im Text'), items }]);
    } catch {}
  }, 180);

  function updatePalette() {
    const q = pal.input.value.trim();
    pal.sel = 0;
    const seq = ++pal.seq;
    if (q.startsWith('#')) {
      const t = q.slice(1).toLowerCase();
      const exact = tags.list.find(x => x.tag === t);
      const notes = exact ? notesWithTag(t).sort((a, b) => a.localeCompare(b, LOC)).map(p => ({
        icon: isPrivate(p) ? 'i-lock' : 'i-file', title: esc(stripMd(basename(p))), sub: esc([displayPath(dirname(p)), ...(tags.files[p] || []).map(x => '#' + x)].filter(Boolean).join('  ')), run: () => openFile(p),
      })) : [];
      const others = tags.list.filter(x => x.tag !== t && x.tag.includes(t)).slice(0, 30).map(x => ({
        icon: 'i-tag', title: '#' + highlight(x.tag, t), sub: `${x.n} ${x.n === 1 ? tx('Notiz') : tx('Notizen')}`, keep: true,
        run: () => { pal.input.value = '#' + x.tag; updatePalette(); },
      }));
      drawPalette([{ title: exact ? tx`Notizen mit #${t}` : '', items: notes }, { title: 'Tags', items: others }]);
      return;
    }
    const groups = [{ title: q ? tx('Notizen') : tx('Zuletzt bearbeitet'), items: fileItems(q) }];
    if (q && canWrite() && !state.files.some(f => stripMd(f.path).toLowerCase() === q.toLowerCase())) {
      groups.push({ title: '', items: [{ icon: 'i-note-plus', create: true, title: tx`Neue Notiz „${esc(q)}“ anlegen`, sub: '', run: () => createNote(q) }] });
    }
    drawPalette(groups);
    if (q.length >= 2) fullText(q, seq, groups);
  }

  pal.input.addEventListener('input', updatePalette);
  pal.input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); pal.sel = Math.min(pal.items.length - 1, pal.sel + 1); markPalSel(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); pal.sel = Math.max(0, pal.sel - 1); markPalSel(); }
    else if (e.key === 'Enter') { e.preventDefault(); const it = pal.items[pal.sel]; if (it) { if (!it.keep) closePalette(); it.run(); } }
    else if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
  });
  pal.list.addEventListener('mousemove', e => { const el = e.target.closest('.p-item'); if (el && +el.dataset.i !== pal.sel) { pal.sel = +el.dataset.i; markPalSel(); } });
  pal.list.addEventListener('click', e => { const el = e.target.closest('.p-item'); if (!el) return; const it = pal.items[+el.dataset.i]; if (!it.keep) closePalette(); it.run(); if (it.keep) pal.input.focus(); });
  pal.el.addEventListener('mousedown', e => { if (e.target === pal.el) closePalette(); });

  // ---------- Ansicht & Theme ----------
  function setView(v, { render = true } = {}) {
    if (liveEdit) finishLiveEdit(false);
    if (v !== 'preview' && !canWrite()) v = 'preview';
    if (v === 'split' && innerWidth < 860) v = 'edit';
    state.view = v;
    if (v !== 'preview') { state.editView = v; store.set('editView', v); }
    setPresence({ mode: v === 'preview' ? 'read' : 'edit' });
    $('#app').classList.toggle('mode-read', v === 'preview');
    $('#app').classList.toggle('mode-edit', v !== 'preview');
    $('#app').classList.toggle('view-text', v === 'edit' || v === 'split');
    requestAnimationFrame(updatePageArea);
    updateCursorSoon();
    updateEdStyleLabel();
    updateTocLabel();
    const ws = $('#workspace');
    ws.classList.remove('view-edit', 'view-split', 'view-preview', 'view-live');
    ws.classList.add('view-' + v);
    $('#toolbar').hidden = v === 'preview';
    $$('#viewSeg button').forEach(b => b.classList.toggle('on', b.dataset.view === v));
    const bl = $('#backlinks');
    // Live: erst „Klicken, um weiterzuschreiben“, darunter die Verlinkungen
    if (v === 'live') $('#livePane').appendChild(bl); else $('#previewPane').appendChild(bl);
    cm.setOption('lineNumbers', v === 'edit' || v === 'split');
    cm.setOption('foldGutter', v === 'edit' || v === 'split' ? { rangeFinder: CodeMirror.fold.mdnotes } : false);
    if (v !== 'edit' && v !== 'split') unfoldAll(cm);
    $('#workspace').classList.remove('ol-open');
    if (state.current && render) renderView();
    updateOutlineMode();
    renderPresence();
    setTimeout(() => cm.refresh(), 0);
  }
  $('#viewSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setView(b.dataset.view); });
  $('#btnEdit').addEventListener('click', () => setView(state.editView));
  $('#btnRead').addEventListener('click', async () => { if (state.dirty) await save(); setView('preview'); });

  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('mdn-theme', t); } catch {}
    $('#btnTheme use').setAttribute('href', t === 'dark' ? '#i-sun' : '#i-moon');
  }
  const rerenderDiagrams = () => { if (state.current && document.querySelector('.mermaid-box') && !liveEdit) renderView(); };
  const toggleTheme = () => {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    savePrefs({ theme: document.documentElement.dataset.theme });
    rerenderDiagrams();
  };

  // ---------- Designs (pro Benutzer wählbar) ----------
  const DESIGNS = [{"id": "standard", "name": "Warm", "desc": tx("Das bisherige Design: warmes Papierweiß, Indigo-Akzent")}, {"id": "klar", "name": tx("Klar"), "desc": tx("Strahlend weiß mit kräftigem Blau, sehr aufgeräumt")}, {"id": "nord", "name": "Nord", "desc": tx("Kühles Blaugrau, ruhig und klar")}, {"id": "glas", "name": tx("Glas"), "desc": tx("Milchglas-Flächen über einem sanften Farbverlauf")}, {"id": "papier", "name": tx("Papier"), "desc": tx("Wie ein gedrucktes Buch: Serifenschrift, cremefarben")}, {"id": "mono", "name": "Mono", "desc": tx("Reines Schwarz-Weiß ohne Farbe, maximal reduziert")}, {"id": "brutal", "name": "Brutal", "desc": tx("Neo-Brutalismus: dicke Ränder, harte Schatten, kräftige Farben")}, {"id": "terminal", "name": "Terminal", "desc": tx("Monospace-Schrift und Phosphor-Grün wie in der Konsole")}, {"id": "solar", "name": "Solarized", "desc": tx("Der Klassiker unter Entwicklern: ausgewogene Kontraste")}, {"id": "neon", "name": "Neon", "desc": tx("Cyberpunk mit leuchtendem Pink und Violett")}, {"id": "pastell", "name": tx("Pastell"), "desc": tx("Weich und freundlich: runde Ecken, zarte Farben")}, {"id": "wald", "name": tx("Wald"), "desc": tx("Erdige Grün- und Holztöne, entspannend")}, {"id": "ozean", "name": tx("Ozean"), "desc": tx("Petrol und Türkis, frisch wie Meerwasser")}];
  const LAYOUTS = [
    { id: 'nahtlos', name: tx('Nahtlos'), desc: tx('Alle Bereiche gehen bündig ineinander über – klassisch und platzsparend.') },
    { id: 'karten', name: tx('Karten'), desc: tx('Jeder Bereich schwebt als eigene Karte mit Abstand und Schatten – luftig und modern.') },
  ];
  const currentLayout = () => document.documentElement.dataset.layout || 'nahtlos';
  const PAGES = [
    { id: 'sanft', name: tx('Sanfte Fläche'), desc: tx('Ein Hauch hellerer Hintergrund hinter dem Text – ruhig und unaufdringlich. (Standard)') },
    { id: 'blatt', name: tx('Papierblatt'), desc: tx('Die Notiz liegt wie ein Blatt Papier auf dunklerem Grund, mit feinem Rand und Schatten.') },
  ];
  const currentPage = () => document.documentElement.dataset.page || 'sanft';
  const WIDTHS = [
    { id: 'schmal', name: tx('Schmal'), desc: tx('640 px – wie ein Buch'), pic: 36 },
    { id: 'normal', name: 'Normal', desc: tx('760 px – angenehm zu lesen (Standard)'), pic: 54 },
    { id: 'breit', name: tx('Breit'), desc: tx('1000 px – Platz für Tabellen und Code'), pic: 86 },
    { id: 'voll', name: tx('Volle Breite'), desc: tx('nutzt den ganzen Platz, Inhaltsverzeichnis eingeklappt'), pic: 94 },
  ];
  const currentWidth = () => document.documentElement.dataset.width || 'normal';
  const pageMaxPx = () => ({ schmal: 640, normal: 760, breit: 1000, voll: 760 })[currentWidth()] || 760;
  // Inhaltsverzeichnis: „auto“ = andocken, wenn Platz ist · „collapsed“ = immer eingeklappt (bei voller Breite immer eingeklappt)
  const TOCS = [
    { id: 'auto', name: tx('Andocken, wenn Platz ist'), short: tx('angedockt') },
    { id: 'collapsed', name: tx('Immer eingeklappt'), short: tx('eingeklappt') },
  ];
  const currentToc = () => { try { return localStorage.getItem('mdn-toc') === 'collapsed' ? 'collapsed' : 'auto'; } catch { return 'auto'; } };
  function setToc(id, save = false) {
    if (!TOCS.some(x => x.id === id)) id = 'auto';
    try { localStorage.setItem('mdn-toc', id); } catch {}
    if (save) savePrefs({ toc: id });
    updateOutlineMode(); updateTocLabel();
    requestAnimationFrame(updatePageArea);
  }
  function updateTocLabel() {
    const el = $('#tocLabel'); if (!el) return;
    const full = currentWidth() === 'voll';
    el.textContent = `${tx('Inhalt')} ` + (full ? tx('eingeklappt') : TOCS.find(x => x.id === currentToc()).short);
    $('#btnToc').classList.toggle('locked', full);
    $('#btnToc').title = full ? tx('Bei „Volle Breite“ ist das Inhaltsverzeichnis immer eingeklappt') : tx('Inhaltsverzeichnis: angedockt, wenn Platz ist, oder immer eingeklappt');
  }
  $('#btnToc').addEventListener('mousedown', e => e.preventDefault());   // offener Live-Absatz bleibt offen
  $('#btnToc').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect(), full = currentWidth() === 'voll';
    showMenu(r.right, r.top - 6, [
      { title: tx('Inhaltsverzeichnis') },
      ...TOCS.map(x => ({ icon: (full ? x.id === 'collapsed' : x.id === currentToc()) ? 'i-check' : 'i-none', label: x.name + (full && x.id === 'auto' ? ` ${tx('– nicht bei „Volle Breite“')}` : ''),
        action: () => { if (full && x.id === 'auto') return toast(tx('Bei „Volle Breite“ bleibt das Inhaltsverzeichnis eingeklappt – wähle unter „Design wählen …“ eine andere Seitenbreite.')); setToc(x.id, true); } })),
    ], { above: true, alignRight: true });
  });
  function setWidth(id) {
    if (!WIDTHS.some(x => x.id === id)) id = 'normal';
    document.documentElement.dataset.width = id;
    try { localStorage.setItem('mdn-width', id); } catch {}
    setTimeout(() => { cm.refresh(); updateOutlineMode(); updatePageArea(); updateTocLabel(); }, 0);
  }
  function setPage(id) {
    if (!PAGES.some(x => x.id === id)) id = 'sanft';
    document.documentElement.dataset.page = id;
    try { localStorage.setItem('mdn-page', id); } catch {}
    updatePageArea();
  }
  function setLayout(id) {
    if (!LAYOUTS.some(l => l.id === id)) id = 'nahtlos';
    document.documentElement.dataset.layout = id;
    try { localStorage.setItem('mdn-layout', id); } catch {}
    requestAnimationFrame(updatePageArea);
    setTimeout(() => { cm.refresh(); }, 30);
  }
  const currentDesign = () => document.documentElement.dataset.design || 'standard';
  function setDesign(id) {
    if (!DESIGNS.some(d => d.id === id)) id = 'standard';
    document.documentElement.dataset.design = id;
    try { localStorage.setItem('mdn-design', id); } catch {}
    requestAnimationFrame(() => typeof updatePageArea === 'function' && updatePageArea());
    // Editor misst Schriftbreiten neu (Terminal/Papier haben andere Schriften)
    setTimeout(() => { cm.refresh(); liveEd && liveEd.refresh && liveEd.refresh(); }, 30);
  }
  let prefTimer = null, prefPending = {};
  function savePrefs(p) {
    if (!state.user) return;
    Object.assign(prefPending, p);
    state.user.prefs = { ...(state.user.prefs || {}), ...p };
    clearTimeout(prefTimer);
    prefTimer = setTimeout(() => {
      const prefs = prefPending; prefPending = {};
      api('POST', '/api/me', { prefs }).catch(() => {});
    }, 400);
  }
  // ---------- Darstellung im Text-Editor ----------
  const ED_STYLES = [
    { id: 'plain', label: tx('Reiner Text'), desc: tx('Alles gleich groß, ohne Farben und Hervorhebungen') },
    { id: 'color', label: tx('Nur Farben'), desc: tx('Reiner Text, Markdown-Zeichen dezent eingefärbt') },
    { id: 'styled', label: tx('Formatiert'), desc: tx('Mit Farben, dazu Überschriften groß und Fett/Kursiv sichtbar') },
  ];
  const lsGet = (k, def) => { try { const v = localStorage.getItem(k); return ED_STYLES.some(x => x.id === v) ? v : def; } catch { return def; } };
  // zwei getrennte Einstellungen: Text-Editor (Standard „Reiner Text“) und Absatz-Bearbeitung in Live (Standard „Formatiert“)
  let edStyle = lsGet('mdn-edstyle', 'plain');
  let liveStyle = lsGet('mdn-livestyle', 'styled');
  const styleClasses = (el, id) => { el.classList.toggle('ed-raw', id !== 'styled'); el.classList.toggle('ed-plain', id === 'plain'); };
  function setEdStyle(id, save = true) {
    if (!ED_STYLES.some(x => x.id === id)) id = 'plain';
    edStyle = id;
    styleClasses($('#editorPane'), id);
    try { localStorage.setItem('mdn-edstyle', id); } catch {}
    if (save) savePrefs({ editorStyle: id });
    if (typeof updateEdStyleLabel === 'function') updateEdStyleLabel();
    setTimeout(() => cm.refresh(), 0);
  }
  function setLiveStyle(id, save = true) {
    if (!ED_STYLES.some(x => x.id === id)) id = 'styled';
    liveStyle = id;
    styleClasses($('#livePane'), id);
    try { localStorage.setItem('mdn-livestyle', id); } catch {}
    if (save) savePrefs({ liveStyle: id });
    if (typeof updateEdStyleLabel === 'function') updateEdStyleLabel();
    setTimeout(() => liveEd && liveEd.refresh(), 0);
  }
  // Statusleiste zeigt die Darstellung der aktuellen Ansicht
  function updateEdStyleLabel() {
    const id = state.view === 'live' ? liveStyle : edStyle;
    const el = $('#edStyleLabel'); if (el) el.textContent = ED_STYLES.find(x => x.id === id).label;
  }
  setEdStyle(edStyle, false);
  setLiveStyle(liveStyle, false);
  $('#btnEdStyle').addEventListener('mousedown', e => e.preventDefault());   // Live-Absatz bleibt beim Klick offen
  $('#btnEdStyle').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect();
    const live = state.view === 'live', cur = live ? liveStyle : edStyle;
    showMenu(r.right, r.top - 6, [
      { title: live ? tx('Beim Bearbeiten in Live') : tx('Im Text-Editor') },
      ...ED_STYLES.map(x => ({
        icon: x.id === cur ? 'i-check' : 'i-none', label: x.label + ' – ' + x.desc,
        action: () => { live ? setLiveStyle(x.id) : setEdStyle(x.id); if (live && liveEd) liveEd.focus(); },
      }))], { above: true, alignRight: true });
  });

  function applyUserPrefs(prefs) {
    if (!prefs) return;
    if (prefs.editorStyle && prefs.editorStyle !== edStyle) setEdStyle(prefs.editorStyle, false);
    if (prefs.liveStyle && prefs.liveStyle !== liveStyle) setLiveStyle(prefs.liveStyle, false);
    let changed = false;
    if (prefs.design === 'bento') { prefs = { ...prefs, design: 'klar', layout: prefs.layout || 'karten' }; }
    if (prefs.layout && prefs.layout !== currentLayout()) setLayout(prefs.layout);
    if (prefs.page && prefs.page !== currentPage()) setPage(prefs.page);
    if (prefs.width && prefs.width !== currentWidth()) setWidth(prefs.width);
    if (prefs.toc && prefs.toc !== currentToc()) setToc(prefs.toc);
    if (prefs.design && prefs.design !== currentDesign()) { setDesign(prefs.design); changed = true; }
    if (prefs.theme && prefs.theme !== document.documentElement.dataset.theme) { setTheme(prefs.theme); changed = true; }
    if (changed) rerenderDiagrams();
  }
  const designPreview = (d, theme) => `
    <button class="dz-card${d.id === currentDesign() ? ' on' : ''}" data-id="${d.id}" data-design="${d.id}" data-theme="${theme}" type="button">
      <span class="dz-shot">
        <span class="dz-rail"><i></i><i class="on"></i><i></i></span>
        <span class="dz-side"><i></i><i class="on"></i><i></i><i></i></span>
        <span class="dz-page">${tx('<b>Überschrift</b><i></i><i></i>')}<i class="s"></i><span class="dz-acc"></span><span class="dz-code"></span></span>
      </span>
      <span class="dz-meta"><strong>${esc(d.name)}</strong><small>${esc(d.desc)}</small></span>
      <span class="dz-check"><svg><use href="#i-check"/></svg></span>
    </button>`;
  function openDesigns() {
    let theme = document.documentElement.dataset.theme || 'light';
    const before = { design: currentDesign(), theme, layout: currentLayout(), page: currentPage(), width: currentWidth(), toc: currentToc(), ed: edStyle, live: liveStyle };
    const styleRow = (key, label, cur) => `<div class="dz-es-row" data-es="${key}"><span class="dz-es-lbl">${label}</span>
        <div class="dz-es-opts">${ED_STYLES.map(x => `<button class="dz-es${x.id === cur ? ' on' : ''}" data-es-id="${x.id}" type="button" title="${esc(x.desc)}">
          <span class="dz-es-pic es-${x.id}"><b class="h"><i class="mk">##</i> ${tx('Titel')}</b><b>${tx('Ein')} <i class="mk">**</i><i class="st">${tx('fett')}</i><i class="mk">**</i> <i class="ln">Link</i></b></span>
          <strong>${esc(x.label)}</strong><small>${esc(x.desc)}</small>
          <span class="dz-check"><svg><use href="#i-check"/></svg></span></button>`).join('')}</div></div>`;
    const layoutCard = l => `<button class="dz-lay${l.id === currentLayout() ? ' on' : ''}" data-layout-id="${l.id}" type="button">
        <span class="dz-lay-pic dz-lay-${l.id}"><i class="r"></i><i class="p"></i><i class="m"><b></b><b></b><b class="s"></b></i></span>
        <span class="dz-meta"><strong>${esc(l.name)}</strong><small>${esc(l.desc)}</small></span>
        <span class="dz-check"><svg><use href="#i-check"/></svg></span></button>`;
    const m = modal({
      title: tx('Design wählen'), wide: true,
      body: `<div class="dz-top"><span>${tx('Gilt nur für dich und wird in deinem Konto gespeichert.')}</span>
          <div class="seg dz-mode"><button data-mode="light">${tx('Hell')}</button><button data-mode="dark">${tx('Dunkel')}</button></div></div>
        <div class="dz-sec">${tx('Aufbau')}</div>
        <div class="dz-lays">${LAYOUTS.map(layoutCard).join('')}</div>
        <div class="dz-sec">${tx('Schreibfläche')}</div>
        <div class="dz-lays dz-pages">${PAGES.map(pg => `<button class="dz-lay${pg.id === currentPage() ? ' on' : ''}" data-page-id="${pg.id}" type="button">
          <span class="dz-lay-pic dz-page-${pg.id}"><i class="m"><b></b><b></b><b class="s"></b><b></b></i></span>
          <span class="dz-meta"><strong>${esc(pg.name)}</strong><small>${esc(pg.desc)}</small></span>
          <span class="dz-check"><svg><use href="#i-check"/></svg></span></button>`).join('')}</div>
        <div class="dz-sec">${tx('Seitenbreite')}</div>
        <div class="dz-widths">${WIDTHS.map(w => `<button class="dz-w${w.id === currentWidth() ? ' on' : ''}" data-width-id="${w.id}" type="button">
          <span class="dz-w-pic dz-w-${w.id}" aria-hidden="true">
            <span class="wp-bar"><i></i><i></i><i></i></span>
            <span class="wp-body">
              <span class="wp-area">
                <span class="wp-col" style="width:${w.pic}%"><b class="h"></b><b></b><b class="s"></b><b></b>
                  <span class="wp-tab"><i></i><i></i><i></i><i></i><i></i><i></i></span></span>
                <span class="wp-ruler" style="width:${w.pic}%"></span>
              </span>
              ${w.id === 'voll' ? '<span class="wp-mini"><i></i><i></i><i></i><i></i></span>' : '<span class="wp-toc"><i></i><i></i><i></i></span>'}
            </span>
          </span>
          <span><strong>${esc(w.name)}</strong><br><small>${esc(w.desc)}</small></span>
          <span class="dz-check"><svg><use href="#i-check"/></svg></span></button>`).join('')}</div>
        <div class="dz-toc"><span class="dz-toc-lbl"><svg><use href="#i-toc"/></svg>${tx('Inhaltsverzeichnis')}</span>
          <div class="seg dz-toc-seg">${TOCS.map(t => `<button type="button" data-toc="${t.id}">${esc(t.name)}</button>`).join('')}</div>
          <small class="dz-toc-note">${tx('Gilt für Schmal, Normal und Breit – bei „Volle Breite“ ist es immer eingeklappt.</small>')}</div>
        <div class="dz-sec">${tx('Darstellung beim Bearbeiten')}</div>
        <div class="dz-es-wrap">${styleRow('ed', tx('Text-Editor'), edStyle)}${styleRow('live', 'Live', liveStyle)}</div>
        <div class="dz-sec">${tx('Farben &amp; Stil')}</div>
        <div class="dz-grid"></div>`,
      foot: `<button class="btn" data-cancel>${tx('Abbrechen')}</button><button class="btn primary" data-save>${tx('Übernehmen')}</button>`,
      onClose: () => { if (!saved) { setDesign(before.design); setTheme(before.theme); setLayout(before.layout); setPage(before.page); setWidth(before.width); setToc(before.toc); setEdStyle(before.ed, false); setLiveStyle(before.live, false); rerenderDiagrams(); } },
    });
    let saved = false;
    m.box.classList.add('dz-modal');
    const draw = () => {
      m.box.querySelector('.dz-grid').innerHTML = DESIGNS.map(d => designPreview(d, theme)).join('');
      m.box.querySelectorAll('.dz-mode button').forEach(b => b.classList.toggle('on', b.dataset.mode === theme));
    };
    draw();
    m.box.querySelector('.dz-mode').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      theme = b.dataset.mode; setTheme(theme); draw();
    };
    m.box.querySelector('.dz-grid').onclick = e => {
      const c = e.target.closest('.dz-card'); if (!c) return;
      setDesign(c.dataset.id);   // sofort ansehen
      m.box.querySelectorAll('.dz-card').forEach(x => x.classList.toggle('on', x === c));
    };
    // Auswahl Inhaltsverzeichnis – bei „Volle Breite“ gesperrt (dort immer eingeklappt)
    const paintToc = () => {
      const full = currentWidth() === 'voll';
      m.box.querySelectorAll('.dz-toc-seg button').forEach(b => { b.classList.toggle('on', full ? b.dataset.toc === 'collapsed' : b.dataset.toc === currentToc()); b.disabled = full; });
      m.box.querySelector('.dz-toc').classList.toggle('locked', full);
    };
    paintToc();
    m.box.querySelector('.dz-toc-seg').onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; setToc(b.dataset.toc); paintToc(); };
    m.box.querySelector('.dz-widths').onclick = e => {
      const c = e.target.closest('.dz-w'); if (!c) return;
      setWidth(c.dataset.widthId);
      m.box.querySelectorAll('.dz-w').forEach(x => x.classList.toggle('on', x === c));
      paintToc();
    };
    m.box.querySelector('.dz-pages').onclick = e => {
      const c = e.target.closest('.dz-lay'); if (!c) return;
      setPage(c.dataset.pageId);
      m.box.querySelectorAll('.dz-pages .dz-lay').forEach(x => x.classList.toggle('on', x === c));
    };
    m.box.querySelector('.dz-lays:not(.dz-pages)').onclick = e => {
      const c = e.target.closest('.dz-lay'); if (!c) return;
      setLayout(c.dataset.layoutId);
      m.box.querySelectorAll('.dz-lays:not(.dz-pages) .dz-lay').forEach(x => x.classList.toggle('on', x === c));
    };
    m.box.querySelector('.dz-es-wrap').onclick = e => {
      const c = e.target.closest('.dz-es'); if (!c) return;
      const row = c.closest('.dz-es-row');
      (row.dataset.es === 'ed' ? setEdStyle : setLiveStyle)(c.dataset.esId, false);
      row.querySelectorAll('.dz-es').forEach(x => x.classList.toggle('on', x === c));
    };
    m.box.querySelector('[data-cancel]').onclick = m.close;
    m.box.querySelector('[data-save]').onclick = () => {
      saved = true;
      savePrefs({ design: currentDesign(), theme: document.documentElement.dataset.theme, layout: currentLayout(), page: currentPage(), width: currentWidth(), toc: currentToc(), editorStyle: edStyle, liveStyle });
      m.close(); rerenderDiagrams();
      toast(`${tx('Gespeichert:')} ` + DESIGNS.find(d => d.id === currentDesign()).name + ' · ' + LAYOUTS.find(l => l.id === currentLayout()).name + ' · ' + PAGES.find(x => x.id === currentPage()).name + ' · ' + WIDTHS.find(x => x.id === currentWidth()).name);
    };
  }
  $('#btnTheme').addEventListener('click', toggleTheme);
  setTheme(document.documentElement.dataset.theme || 'light');

  $('#btnMore').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect();
    const items = [
      { icon: 'i-focus', label: $('#app').classList.contains('focus') ? tx('Fokus-Modus beenden') : tx('Fokus-Modus (Strg+.)'), action: () => toggleFocus() },
    ];
    if (state.current && !canWrite()) {
      const p = state.current.path;
      items.push('-', { icon: 'i-download', label: tx('Als .md herunterladen'), action: () => download(p) });
    } else if (state.current) {
      const p = state.current.path;
      items.push('-',
        { icon: 'i-rename', label: tx('Umbenennen'), action: () => renamePrompt(p, 'file') },
        { icon: 'i-copy', label: tx('Duplizieren'), action: () => duplicate(p) },
        { icon: 'i-download', label: tx('Als .md herunterladen'), action: async () => { if (state.dirty) await save(); download(p); } },
        '-',
        { icon: 'i-trash', label: tx('Löschen'), danger: true, action: () => deletePath(p, 'file') });
    }
    showMenu(r.right - 200, r.bottom + 6, items);
  });

  // ---------- Absätze per Drag & Drop verschieben (Live-Ansicht) ----------
  const GRIP = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/></svg>';
  function addGrips() {
    if (!canWrite()) return;
    $$('#live .lv-block').forEach(b => {
      const blk = liveBlocks[+b.dataset.i];
      if (!blk || blk.type === 'frontmatter') return;
      const g = document.createElement('button');
      g.className = 'lv-grip';
      g.type = 'button';
      g.tabIndex = -1;
      g.title = tx('Ziehen zum Verschieben');
      g.setAttribute('aria-label', tx('Absatz verschieben'));
      g.innerHTML = GRIP;
      b.prepend(g);
    });
  }

  // Block si vor Block ti setzen (ti === liveBlocks.length = ans Ende).
  // Bewusst als zwei kleine Änderungen (ausschneiden + einfügen), damit Absätze dazwischen,
  // an denen gerade jemand anderes schreibt, nicht angefasst werden.
  function moveBlock(si, ti) {
    const B = liveBlocks, s = B[si];
    if (!s || ti === si || ti === si + 1) return false;
    const text = cm.getValue();
    const piece = text.slice(s.start, s.end);
    let cutFrom, cutTo;
    if (si < B.length - 1) { cutFrom = s.start; cutTo = B[si + 1].start; }
    else { cutFrom = si > 0 ? B[si - 1].end : s.start; cutTo = s.end; }
    let at, ins;
    if (ti >= B.length) { at = B[B.length - 1].end; ins = '\n\n' + piece; }
    else { at = B[ti].start; ins = piece + '\n\n'; }
    const del = (f, t) => cm.replaceRange('', cm.posFromIndex(f), cm.posFromIndex(t), '+move');
    const put = (p, str) => cm.replaceRange(str, cm.posFromIndex(p), cm.posFromIndex(p), '+move');
    collab.um && collab.um.stopCapturing();
    if (at <= cutFrom) { put(at, ins); del(cutFrom + ins.length, cutTo + ins.length); }
    else { del(cutFrom, cutTo); put(at - (cutTo - cutFrom), ins); }
    cm.changeGeneration(true);
    collab.um && collab.um.stopCapturing();
    renderLive();
    return true;
  }

  let drag = null;
  $('#live').addEventListener('pointerdown', e => {
    const g = e.target.closest('.lv-grip');
    if (!g || e.button > 0 || !canWrite()) return;
    e.preventDefault();
    let si = +g.closest('.lv-block').dataset.i;
    if (liveEdit) {
      const ei = liveEdit.i, before = liveBlocks.length;
      finishLiveEdit(true);
      if (si > ei) si += liveBlocks.length - before;
    }
    const el = $(`#live .lv-block[data-i="${si}"]`);
    if (!el) return;
    drag = { si, el, x: e.clientX, y: e.clientY, moved: false, target: null, ghost: null, line: null, raf: 0, dy: 0 };
    document.addEventListener('pointermove', onDragMove);
    document.addEventListener('pointerup', onDragEnd);
    document.addEventListener('pointercancel', onDragCancel);
  });
  function onDragMove(e) {
    if (!drag) return;
    drag.x = e.clientX; drag.y = e.clientY;
    if (!drag.moved) {
      const r = drag.el.getBoundingClientRect();
      drag.offY = e.clientY - r.top;
      drag.moved = true;
      const gh = drag.el.cloneNode(true);
      gh.classList.add('lv-ghost');
      gh.querySelector('.lv-grip')?.remove();
      gh.style.width = r.width + 'px';
      gh.style.left = r.left + 'px';
      $('#live').appendChild(gh);
      drag.ghost = gh;
      drag.el.classList.add('lv-dragging');
      drag.line = document.createElement('div');
      drag.line.className = 'lv-drop';
      $('#live').appendChild(drag.line);
      document.body.classList.add('dragging-block');
      const loop = () => { autoScroll(); placeDrag(); if (drag) drag.raf = requestAnimationFrame(loop); };
      drag.raf = requestAnimationFrame(loop);
    }
    drag.ghost.style.top = (e.clientY - drag.offY) + 'px';
  }
  function placeDrag() {
    const blocks = $$('#live > .lv-block:not(.lv-ghost)');
    const first = liveBlocks[0] && liveBlocks[0].type === 'frontmatter' ? 1 : 0;
    let target = liveBlocks.length;
    for (const b of blocks) {
      const i = +b.dataset.i;
      if (i < first) continue;
      const r = b.getBoundingClientRect();
      if (drag.y < r.top + r.height / 2) { target = i; break; }
    }
    drag.target = target;
    const noop = target === drag.si || target === drag.si + 1;
    drag.line.hidden = noop;
    if (noop) return;
    const host = $('#live').getBoundingClientRect();
    let y;
    if (target >= liveBlocks.length) { const last = blocks[blocks.length - 1]; y = last.getBoundingClientRect().bottom + 4; }
    else {
      const b = $(`#live .lv-block[data-i="${target}"]`), r = b.getBoundingClientRect();
      const prev = b.previousElementSibling && b.previousElementSibling.classList.contains('lv-block') ? b.previousElementSibling.getBoundingClientRect() : null;
      y = prev ? (prev.bottom + r.top) / 2 : r.top - 4;
    }
    drag.line.style.top = (y - host.top - 1.5) + 'px';
  }
  function autoScroll() {
    const pane = $('#livePane'), r = pane.getBoundingClientRect(), edge = 60;
    if (drag.y < r.top + edge) pane.scrollTop -= Math.ceil((r.top + edge - drag.y) / 4);
    else if (drag.y > r.bottom - edge) pane.scrollTop += Math.ceil((drag.y - (r.bottom - edge)) / 4);
  }
  function cleanupDrag() {
    if (!drag) return;
    cancelAnimationFrame(drag.raf);
    drag.ghost?.remove(); drag.line?.remove();
    drag.el.classList.remove('lv-dragging');
    document.body.classList.remove('dragging-block');
    document.removeEventListener('pointermove', onDragMove);
    document.removeEventListener('pointerup', onDragEnd);
    document.removeEventListener('pointercancel', onDragCancel);
  }
  function onDragEnd() {
    if (!drag) return;
    const d = drag;
    cleanupDrag();
    drag = null;
    if (d.moved && d.target !== null) moveBlock(d.si, d.target);
  }
  function onDragCancel() { cleanupDrag(); drag = null; }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && drag) { onDragCancel(); } }, true);

  // ---------- Gemeinsames Live-Bearbeiten ----------
  const collab = { session: null, binding: null, um: null, path: null, warned: false, fallbackTimer: null };
  function hexColor(name) {
    let h = 7; for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) % 360;
    const s = .62, l = .5, k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))).toString(16).padStart(2, '0');
    return '#' + f(0) + f(8) + f(4);
  }
  function startCollab(path) {
    stopCollab();
    if (!window.YCollab || !state.user) return;
    const u = state.user;
    collab.path = path;
    cm.setOption('readOnly', 'nocursor'); // bis zum ersten Abgleich nicht tippen
    const s = new YCollab.CollabSession({
      path,
      user: { id: u.id, name: u.name || u.username, username: u.username, color: hexColor(u.username), mode: state.view === 'preview' ? 'read' : 'edit' },
      onStatus: st => collabStatus(st),
      onControl: msg => collabControl(msg),
      onSynced: (restore, localText) => collabBind(restore, localText),
      onReset: () => collabUnbind(),
    });
    s.awareness.setLocalStateField('mode', state.view === 'preview' ? 'read' : 'edit');
    s.awareness.on('change', () => { renderPresence(); markLiveBlocksSoon(); });
    collab.session = s;
    // Kein WebSocket möglich (z. B. Proxy blockiert)? Dann normal per Speichern weiterarbeiten.
    collab.fallbackTimer = setTimeout(() => {
      if (collab.session === s && !collab.binding) {
        stopCollab();
        cm.setOption('readOnly', canWrite() ? false : 'nocursor');
        if (!collab.warned) { collab.warned = true; toast(tx('Live-Zusammenarbeit nicht verfügbar – es wird normal gespeichert. (WebSockets blockiert?)'), true); }
      }
    }, 6000);
  }
  function collabBind(restore, localText) {
    const s = collab.session;
    if (!s) return;
    if (!state.current || s.path !== state.current.path) { stopCollab(); return; } // Sicherheitsnetz
    clearTimeout(collab.fallbackTimer);
    if (collab.binding) { setSaveState(state.dirty ? 'dirty' : '', state.dirty ? tx('Wird übertragen…') : tx('Live verbunden')); return; }
    if (liveEdit) finishLiveEdit(false);
    const cursor = cm.getCursor(), top = cm.getScrollInfo().top, pvTop = activePane().scrollTop;
    state.loading = true;
    collab.binding = new YCollab.CodemirrorBinding(s.text, cm, s.awareness);
    state.loading = false;
    collab.um = new YCollab.Y.UndoManager(s.text, { trackedOrigins: new Set([collab.binding]), captureTimeout: 1000 });
    collab.um.on('stack-item-added', updateUndoButtons);
    collab.um.on('stack-item-popped', updateUndoButtons);
    cm.clearHistory();
    cm.setOption('readOnly', canWrite() && !s.readonly ? false : 'nocursor');
    cm.setCursor(cursor); cm.scrollTo(null, top);
    if (restore && typeof localText === 'string') {
      YCollab.applyText(s.text, localText, collab.binding);
      toast(tx('Verbindung wiederhergestellt – deine Änderungen wurden übernommen'));
    }
    state.dirty = false;
    setSaveState('', tx('Live verbunden'));
    updateUndoButtons();
    renderView();
    activePane().scrollTop = pvTop;
    renderPresence();
  }
  function collabUnbind() {
    if (liveEdit) finishLiveEdit(false);
    if (collab.binding) { collab.binding.destroy(); collab.binding = null; }
    if (collab.um) { collab.um.destroy(); collab.um = null; }
  }
  function stopCollab() {
    clearTimeout(collab.fallbackTimer);
    collabUnbind();
    if (collab.session) { collab.session.destroy(); collab.session = null; }
    collab.path = null;
    renderPresence();
  }
  let wasOffline = false;
  function collabStatus(st) {
    if (st === 'offline' && collab.binding) {
      setSaveState('error', tx('Offline – Änderungen werden später übertragen'));
      if (!wasOffline) toast(tx('Verbindung unterbrochen – du kannst weiterschreiben, alles wird nachgereicht.'), true);
      wasOffline = true;
    } else if (st === 'online' && wasOffline) {
      wasOffline = false;
      toast(tx('Wieder verbunden'));
    } else if (st === 'error') {
      stopCollab();
      cm.setOption('readOnly', canWrite() ? false : 'nocursor');
    }
  }
  function collabControl(msg) {
    if (msg.type === 'saved') {
      state.dirty = false;
      setSaveState('', tx('Gespeichert'));
      if (state.current && msg.lastEdit) { state.current.lastEdit = msg.lastEdit; renderLastEdit(); }
      if (msg.mtime && state.current) state.current.mtime = msg.mtime;
      refreshTagsSoon(); loadOverviewSoon();
    } else if (msg.type === 'renamed' && state.current) {
      state.current.path = msg.path;
      history.replaceState(null, '', '#/' + encPath(msg.path));
      document.title = stripMd(basename(msg.path)) + ' – MD Notes';
      renderCrumbs(); refreshTree();
    } else if (msg.type === 'gone') {
      toast(tx('Diese Notiz wurde in einen privaten Bereich verschoben und ist für dich nicht mehr sichtbar.'), true);
      showEmpty(); refreshTree();
    } else if (msg.type === 'deleted') {
      toast(tx('Diese Notiz wurde gelöscht und liegt jetzt im Papierkorb.'), true);
      showEmpty(); refreshTree();
    } else if (msg.type === 'external') {
      toast(msg.conflict ? tx('Die Datei wurde gleichzeitig außerhalb geändert – die Version auf dem Server wurde übernommen.') : tx('Änderung von außerhalb übernommen'), !!msg.conflict);
    } else if (msg.type === 'error') {
      toast(msg.message, true);
    }
  }
  // Eigene Anwesenheit (liest / bearbeitet / welcher Absatz)
  function setPresence(fields) {
    const s = collab.session;
    if (!s) return;
    const st = s.awareness.getLocalState() || {};
    const next = { ...st };
    if ('mode' in fields) next.mode = fields.mode;
    if ('live' in fields) {
      next.live = fields.live === null ? null
        : JSON.stringify(YCollab.Y.relativePositionToJSON(YCollab.Y.createRelativePositionFromTypeIndex(s.text, fields.live)));
    }
    s.awareness.setLocalState(next);
  }
  function remoteStates() {
    const s = collab.session;
    if (!s) return [];
    const out = [];
    s.awareness.getStates().forEach((st, id) => { if (id !== s.doc.clientID && st && st.user) out.push({ id, ...st }); });
    return out;
  }
  function absIndex(json) {
    if (!json || !collab.session) return null;
    try {
      const pos = YCollab.Y.createAbsolutePositionFromRelativePosition(YCollab.Y.createRelativePositionFromJSON(JSON.parse(json)), collab.session.doc);
      return pos ? pos.index : null;
    } catch { return null; }
  }
  function renderPresence() {
    const el = $('#presence');
    const others = remoteStates();
    const byUser = new Map();
    for (const o of others) {
      const k = o.user.id || o.user.name;
      const prev = byUser.get(k);
      if (!prev || o.mode === 'edit') byUser.set(k, o);
    }
    const list = [...byUser.values()];
    if (!list.length || !state.current) { el.innerHTML = ''; el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = list.slice(0, 5).map(o => `<span class="pr-av${o.mode === 'edit' ? ' editing' : ''}" style="--pc:${esc(o.user.color)}" title="${esc(o.user.name)} – ${o.mode === 'edit' ? tx('bearbeitet gerade') : tx('liest gerade')}">${esc(initialsOf(o.user.name))}</span>`).join('')
      + (list.length > 5 ? `<span class="pr-more">+${list.length - 5}</span>` : '');
  }
  // In der Live-Ansicht: Absätze markieren, an denen andere gerade arbeiten
  // Abstände in Live wie in der Lesen-Ansicht: jeder Absatz ist ein eigener Block, darum fallen die Außenabstände
  // der Elemente nicht mehr wie gewohnt zusammen. Hier wird je Blockgrenze der größere der beiden Abstände gesetzt.
  function spaceLiveBlocks(root) {
    const blocks = [...root.children].filter(b => b.classList.contains('lv-block'));
    const m = blocks.map(b => {
      const f = b.firstElementChild, l = b.lastElementChild;
      return { t: f ? parseFloat(getComputedStyle(f).marginTop) || 0 : 0, b: l ? parseFloat(getComputedStyle(l).marginBottom) || 0 : 0 };
    });
    blocks.forEach((b, i) => {
      b.classList.add('lv-spaced');
      if (b.firstElementChild) b.firstElementChild.style.marginTop = '0';
      if (b.lastElementChild) b.lastElementChild.style.marginBottom = '0';
      // der Block hat 1px Innenabstand oben und unten – den abziehen
      const gap = i === 0 ? m[0].t : Math.max(m[i - 1].b, m[i].t);
      b.style.marginTop = Math.max(0, gap - 2) + 'px';
    });
    if (blocks.length) blocks[blocks.length - 1].style.marginBottom = Math.max(0, m[m.length - 1].b - 1) + 'px';
  }
  function markLiveBlocks() {
    $$('#live .lv-block.lv-remote').forEach(b => { b.classList.remove('lv-remote'); b.style.removeProperty('--rc'); b.querySelector('.lv-who')?.remove(); });
    if (state.view !== 'live' || !collab.session) return;
    const seen = new Set();
    for (const o of remoteStates()) {
      let idx = absIndex(o.live);
      if (idx === null && o.cursor && o.cursor.head) idx = absIndex(o.cursor.head);
      if (idx === null) continue;
      const i = liveBlocks.findIndex(b => idx >= b.start && idx <= b.end + 1);
      if (i < 0) continue;
      const el = $(`#live .lv-block[data-i="${i}"]`);
      if (!el || el.classList.contains('editing') && liveEdit && liveEdit.i === i && false) continue;
      el.classList.add('lv-remote');
      el.style.setProperty('--rc', o.user.color);
      if (!seen.has(i)) {
        seen.add(i);
        el.insertAdjacentHTML('beforeend', `<span class="lv-who" style="--rc:${esc(o.user.color)}">${esc(o.user.name)}</span>`);
      } else {
        const w = el.querySelector('.lv-who'); if (w && !w.textContent.includes(o.user.name)) w.textContent += ', ' + o.user.name;
      }
    }
  }
  const markLiveBlocksSoon = debounce(markLiveBlocks, 60);

  // ---------- Papierkorb ----------
  async function openTrash() {
    const m = modal({ title: tx('Papierkorb'), wide: true, body: `<div class="h-empty">${tx('Lädt…')}</div>`, foot: `<button class="btn danger" data-empty>${tx('Papierkorb leeren')}</button>` });
    const emptyBtn = m.box.querySelector('[data-empty]');
    const load = async () => {
      let items;
      try { ({ items } = await api('GET', '/api/trash')); } catch (e) { m.box.querySelector('.m-body').innerHTML = `<div class="m-err">${esc(e.message)}</div>`; return; }
      emptyBtn.hidden = !items.length;
      m.box.querySelector('.m-body').innerHTML = items.length ? `<div class="trash-list">${items.map((it, i) => `
        <div class="trash-row" data-i="${i}"><svg><use href="#${it.dir ? 'i-folder' : /\.md$/i.test(it.path) ? 'i-file' : 'i-attach'}"/></svg>
          <div class="tr-main"><b>${esc(it.dir ? basename(it.path) : stripMd(basename(it.path)))}</b>
          <span>${tx`${esc(displayDir(it.path))} · gelöscht ${esc(it.time ? relTime(it.time) : '')}${it.by ? tx` von ${esc(it.by)}` : ''}`}</span></div>
          <button class="btn" data-restore><svg style="width:15px;height:15px;vertical-align:-3px;margin-right:4px"><use href="#i-restore"/></svg>${tx('Wiederherstellen')}</button>
          <button class="icon-btn" data-purge title="${tx('Endgültig löschen')}"><svg><use href="#i-trash"/></svg></button></div>`).join('')}</div>
          <p class="trash-note">${tx('Gelöschte Dateien liegen im versteckten Ordner <code>.trash</code> deines Notizen-Ordners. Ältere Versionen findest du zusätzlich im Git-Verlauf.')}</p>`
        : `<div class="trash-empty"><svg><use href="#i-trash"/></svg>${tx('Der Papierkorb ist leer.')}</div>`;
      m.box.querySelectorAll('.trash-row').forEach(row => {
        const it = items[+row.dataset.i];
        row.querySelector('[data-restore]').onclick = async () => {
          if (isPrivate(it.path) && !(await confirmPrivate('wiederherstellen'))) return;
          try {
            const r = await api('POST', '/api/trash/restore', { id: it.id });
            toast(tx`„${basename(r.path)}“ wiederhergestellt`);
            await refreshTree(); load();
            if (!it.dir) revealInTree(r.path);
          } catch (e) { toast(e.message, true); }
        };
        row.querySelector('[data-purge]').onclick = async () => {
          const ok = await dialog({ title: tx('Endgültig löschen?'), text: tx`„${basename(it.path)}“ wird unwiderruflich gelöscht.`, ok: tx('Endgültig löschen'), danger: true });
          if (!ok) return;
          try { await api('DELETE', '/api/trash?id=' + encodeURIComponent(it.id)); toast(tx('Endgültig gelöscht')); await refreshTree(); load(); } catch (e) { toast(e.message, true); }
        };
      });
    };
    emptyBtn.onclick = async () => {
      const ok = await dialog({ title: tx('Papierkorb leeren?'), text: tx('Alle Dateien im Papierkorb werden unwiderruflich gelöscht.'), ok: tx('Leeren'), danger: true });
      if (!ok) return;
      try { const r = await api('DELETE', '/api/trash?all=1'); toast(tx`${r.removed} ${r.removed === 1 ? tx('Eintrag') : tx('Einträge')} gelöscht`); await refreshTree(); load(); } catch (e) { toast(e.message, true); }
    };
    load();
  }
  $('#btnTrash').addEventListener('click', () => { closePanelMobile(); openTrash(); });

  // ---------- Fokus-Modus ----------
  function toggleFocus(on) {
    const app = $('#app');
    on = on ?? !app.classList.contains('focus');
    app.classList.toggle('focus', on);
    setTimeout(() => { cm.refresh(); updateOutlineMode(); }, 0);
    if (on) toast(tx('Fokus-Modus – Esc oder Strg+. zum Beenden'));
  }
  $('#focusExit').addEventListener('click', () => toggleFocus(false));

  // ---------- Mobil ----------
  const closeSidebarMobile = () => closePanelMobile();
  $('#btnMenu').addEventListener('click', () => openPanel('files', true));
  $('#sbBackdrop').addEventListener('click', () => closePanelMobile());

  // ---------- Buttons ----------
  $('#btnNewNote').addEventListener('click', () => newNotePrompt());
  $('#btnSave').addEventListener('click', async () => {
    if (!state.current) return;
    const wasDirty = state.dirty;
    await save(true);
    if (!state.dirty) toast(wasDirty ? tx('Gespeichert') : tx('Alles ist gespeichert'));
  });
  $('#btnNewFolder').addEventListener('click', () => newFolderPrompt());
  $('#btnRefresh').addEventListener('click', async () => { await refreshTree(); toast(tx('Aktualisiert')); });

  // ---------- Tastenkürzel ----------
  document.addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) {
      // Esc beendet den Fokus-Modus – aber nicht, wenn Esc gerade einen Live-Block oder ein Fenster schließt
      if (e.key === 'Escape' && $('#app').classList.contains('focus') && !liveEdit && !e.target.closest('.CodeMirror, input, textarea')
        && $('#dialog').hidden && $('#modal').hidden && $('#history').hidden && $('#palette').hidden) toggleFocus(false);
      return;
    }
    const k = e.key.toLowerCase();
    const inField = e.target.closest('.CodeMirror, input, textarea, select');
    if ((k === 'z' || k === 'y') && !inField && state.current && canWrite() && $('#history').hidden && $('#modal').hidden && $('#dialog').hidden) {
      e.preventDefault();
      if (k === 'y' || e.shiftKey) doRedo(); else doUndo();
      return;
    }
    if (k === 'f' && e.shiftKey) { e.preventDefault(); openPanel('search', true); return; }
    if (k === 's') { e.preventDefault(); save(true); }
    else if (k === 'k' || (k === 'p' && !e.shiftKey)) { e.preventDefault(); pal.el.hidden ? openPalette() : closePalette(); }
    else if (k === 'e') { e.preventDefault(); if (state.current && canWrite()) setView(state.view === 'preview' ? state.editView : 'preview'); }
    else if (k === 'n' && e.altKey) { e.preventDefault(); if (canWrite()) newNotePrompt(); }
    else if (k === '.' ) { e.preventDefault(); toggleFocus(); }
  });

  // Beim Zurückkehren zum Tab: externe Änderungen übernehmen
  window.addEventListener('focus', async () => {
    await refreshTree();
    loadOverview();
    if (!state.current || state.dirty || state.saving || liveEdit || collab.binding) return;
    const f = state.files.find(x => x.path === state.current.path);
    if (!f) return;
    if (Math.abs(f.mtime - state.current.mtime) > 1) {
      const cur = cm.getCursor();
      await openFile(state.current.path, { force: true });
      cm.setCursor(cur);
      toast(tx('Externe Änderungen geladen'));
    }
  });



  // ---------- Minimap (Überschriften am rechten Rand) ----------
  const ol = { closed: new Set(), heads: [], hideT: 0 };
  const activeRoot = () => state.view === 'live' ? $('#live') : $('#preview');
  const activePane = () => state.view === 'live' ? $('#livePane') : state.view === 'edit' ? cm.getScrollerElement() : $('#previewPane');
  // Text-Modus: Überschriften direkt aus dem Quelltext (H1–H3, ohne Codeblöcke, Front-Matter und Zitate)
  function sourceHeads() {
    const out = [], n = cm.lineCount();
    let i = 0, fence = null;
    if (cm.getLine(0) === '---') { for (i = 1; i < n && cm.getLine(i) !== '---'; i++); i++; }
    for (; i < n; i++) {
      const t = cm.getLine(i), f = t.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; continue; }
      const m = !fence && t.match(/^\s{0,3}(#{1,3})\s+(.*?)\s*#*\s*$/);
      if (!m) continue;
      const text = m[2].replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2').replace(/[*_`~]/g, '').replace(/:([a-z0-9_+-]+):/g, (x, k) => (window.EMOJI && EMOJI[k]) || x).trim();
      if (!text) continue;
      const line = i;
      out.push({ tagName: 'H' + m[1].length, id: 'src-' + line, textContent: text, line,
        getBoundingClientRect: () => ({ top: cm.heightAtLine(line, 'window') }) });   // bekannte Zeilenhöhen statt Messen – schnell auch bei tausenden Überschriften
    }
    return out;
  }

  function buildOutline() {
    const root = activeRoot();
    if (!state.current) { ol.heads = []; return updateOutlineMode(); }
    const heads = state.view === 'edit' ? sourceHeads()
      : [...root.querySelectorAll('h1, h2, h3')].filter(h => !h.closest('.spoiler-body, .cmt-box, .callout') && h.textContent.trim());
    ol.heads = heads;
    // Beim Tippen ändert sich die Gliederung meist nicht – dann nichts neu aufbauen
    const key = (state.current.path) + '\n' + heads.map(h => h.tagName + h.id + '\t' + h.textContent).join('\n');
    if (key === ol.key && $('#olTree').firstChild) { updateOutlineMode(); spy(); return; }
    ol.key = key;
    const minLevel = heads.length ? Math.min(...heads.map(h => +h.tagName[1])) : 1;
    // Striche: Länge nach Ebene
    $('#minimap').innerHTML = heads.map((h, i) => {
      const lv = +h.tagName[1] - minLevel;
      return `<button class="mm-tick l${lv}" data-id="${esc(h.id)}" title="${esc(h.textContent.trim())}" style="width:${[18, 12, 8, 6][lv] || 6}px"></button>`;
    }).join('');
    // verschachtelte Liste für die Hover-Ansicht
    const top = { level: 0, children: [] }, stack = [top];
    for (const h of heads) {
      const node = { level: +h.tagName[1], id: h.id, text: h.textContent.trim(), children: [] };
      while (stack.length > 1 && stack[stack.length - 1].level >= node.level) stack.pop();
      stack[stack.length - 1].children.push(node);
      stack.push(node);
    }
    const render = nodes => '<ul>' + nodes.map(n => `
      <li class="ol-node${ol.closed.has(n.id) ? ' closed' : ''}" data-id="${esc(n.id)}">
        <div class="ol-row">
          <button class="ol-tog${n.children.length ? '' : ' none'}" type="button" tabindex="-1" aria-label="${tx('Auf-/Zuklappen')}"><svg><use href="#i-chev"/></svg></button>
          <a class="ol-link l${n.level - minLevel + 1}" href="#" data-id="${esc(n.id)}" title="${esc(n.text)}">${esc(n.text) || '–'}</a>
        </div>
        ${n.children.length ? render(n.children) : ''}
      </li>`).join('') + '</ul>';
    $('#olTree').innerHTML = render(top.children);
    updateOutlineMode();
    spy();
  }

  function updateOutlineMode() {
    const ws = $('#workspace');
    const has = ol.heads.length > 1 && !!state.current;
    // genug Platz: Textspalte (je nach Seitenbreite) + Inhaltsverzeichnis (280px) + Ränder.
    // Bei „Volle Breite“ gehört der Platz dem Text: dort bleibt das Inhaltsverzeichnis eingeklappt (Minimap).
    // Text-Modus braucht etwas mehr Platz (Zeilennummern)
    // Text: Spaltenbreite (--edit-half × 2) + Zeilennummern + Ränder + Inhaltsverzeichnis
    const need = state.view === 'edit'
      ? 2 * (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--edit-half')) || 400) + 480
      : pageMaxPx() + 320;
    const docked = has && state.view !== 'split' && currentWidth() !== 'voll' && currentToc() !== 'collapsed' && ws.clientWidth >= need && !$('#app').classList.contains('focus');
    ws.classList.toggle('ol-docked', docked);
    $('#minimap').hidden = !has || docked;
    ws.classList.toggle('has-minimap', has && !docked);
    if (docked) { clearTimeout(ol.hideT); $('#outline').hidden = false; }
    else if (!has || !ws.classList.contains('ol-open')) hideOutline(true);
  }
  new ResizeObserver(() => updateOutlineMode()).observe($('#workspace'));
  function showOutline() { clearTimeout(ol.hideT); $('#outline').hidden = false; $('#workspace').classList.add('ol-open'); spy(); }
  function hideOutline(now) {
    if ($('#workspace').classList.contains('ol-docked')) return;
    clearTimeout(ol.hideT);
    const go = () => { $('#outline').hidden = true; $('#workspace').classList.remove('ol-open'); };
    if (now) go(); else ol.hideT = setTimeout(go, 280);
  }
  $('#minimap').addEventListener('mouseenter', showOutline);
  $('#minimap').addEventListener('mouseleave', () => hideOutline());
  $('#outline').addEventListener('mouseenter', showOutline);
  $('#outline').addEventListener('mouseleave', () => hideOutline());
  $('#minimap').addEventListener('click', e => {
    const t = e.target.closest('.mm-tick');
    if (t) scrollToHeading(t.dataset.id);
    else if (matchMedia('(hover: none)').matches) ($('#outline').hidden ? showOutline() : hideOutline(true));
  });

  // Zeile (0-basiert) der n-ten Überschrift im Quelltext – Codeblöcke werden übersprungen
  function headingLine(n) {
    let fence = null, k = 0;
    for (let i = 0; i < cm.lineCount(); i++) {
      const t = cm.getLine(i), f = t.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; continue; }
      if (!fence && /^\s{0,3}#{1,6}(\s|$)/.test(t)) { if (k === n) return i; k++; }
    }
    return -1;
  }
  function scrollToHeading(id) {
    if (state.view === 'edit') {
      const h = ol.heads.find(x => x.id === id);
      if (!h) return;
      cm.scrollTo(null, Math.max(0, cm.heightAtLine(h.line, 'local') - 16));
      cm.setCursor({ line: h.line, ch: 0 });
      setActive(id);
      return;
    }
    // Lesen und Live enthalten dieselben Überschriften-IDs – in der sichtbaren Ansicht suchen
    const pane = activePane();
    const el = pane.querySelector('#' + CSS.escape(id)) || document.getElementById(id);
    if (!el) return;
    const top = pane.scrollTop + el.getBoundingClientRect().top - pane.getBoundingClientRect().top - 16;
    if (state.view === 'split') {
      // Geteilt: beide Seiten direkt an die Überschrift setzen, ohne dass sich die Synchronisation einmischt
      clearTimeout(jumpLock); jumpLock = setTimeout(() => { jumpLock = 0; }, 250);
      pane.scrollTop = top;
      // alle Überschriften so zählen wie im Quelltext (in Zitaten/Hinweis-Boxen beginnen sie mit „>“ und zählen nicht)
      const all = [...pane.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter(h => !h.closest('blockquote, .callout'));
      const idx = all.indexOf(el), line = idx >= 0 ? headingLine(idx) : -1;
      if (line >= 0) {
        cm.scrollTo(null, Math.max(0, cm.heightAtLine(line, 'local') - 16));
        cm.setCursor({ line, ch: 0 });
      }
    } else pane.scrollTo({ top, behavior: 'smooth' });
    if (/^fn/.test(id)) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
    setActive(id);
  }
  function setActive(id) {
    $$('.ol-link.active, .mm-tick.active').forEach(a => a.classList.remove('active'));
    const a = $(`.ol-link[data-id="${CSS.escape(id)}"]`, $('#olTree'));
    const t = $(`.mm-tick[data-id="${CSS.escape(id)}"]`, $('#minimap'));
    if (t) t.classList.add('active');
    if (a) { a.classList.add('active'); if (a.offsetParent && !$('#outline').hidden) a.scrollIntoView({ block: 'nearest' }); }
  }
  let spyRaf = 0;
  function spy() {
    if (!ol.heads.length) return;
    const pane = activePane();
    const limit = pane.getBoundingClientRect().top + 90;
    let cur = ol.heads[0];
    for (const h of ol.heads) { if (h.getBoundingClientRect().top <= limit) cur = h; else break; }
    const si = state.view === 'edit' ? cm.getScrollInfo() : { top: pane.scrollTop, clientHeight: pane.clientHeight, height: pane.scrollHeight };
    if (si.top + si.clientHeight >= si.height - 4) cur = ol.heads[ol.heads.length - 1];
    setActive(cur.id);
  }
  cm.on('scroll', () => { if (state.view !== 'edit') return; cancelAnimationFrame(spyRaf); spyRaf = requestAnimationFrame(spy); });
  // Text-Modus: Inhaltsverzeichnis beim Tippen nachführen
  const outlineSoon = debounce(() => { if (state.view === 'edit') buildOutline(); }, 300);
  cm.on('change', outlineSoon);
  ['#livePane', '#previewPane'].forEach(s => $(s).addEventListener('scroll', () => {
    cancelAnimationFrame(spyRaf); spyRaf = requestAnimationFrame(spy);
  }, { passive: true }));

  $('#olTree').addEventListener('click', e => {
    const tog = e.target.closest('.ol-tog');
    if (tog) {
      const li = tog.closest('.ol-node');
      li.classList.toggle('closed');
      if (li.classList.contains('closed')) ol.closed.add(li.dataset.id); else ol.closed.delete(li.dataset.id);
      return;
    }
    const a = e.target.closest('.ol-link');
    if (!a) return;
    e.preventDefault();
    scrollToHeading(a.dataset.id);
    if (matchMedia('(hover: none)').matches) hideOutline(true);
  });

  // ---------- Icon-Leiste & Panels ----------
  const PANELS = ['files', 'search', 'tags', 'comments'];
  const isMobile = () => matchMedia('(max-width: 860px)').matches;
  state.panel = PANELS.includes(store.get('panel', 'files')) ? store.get('panel', 'files') : (store.get('panel', 'files') === null ? null : 'files');
  function setRailActive() {
    $$('.rail-btn[data-rail]').forEach(b => {
      const r = b.dataset.rail;
      if (r === 'home') { b.classList.toggle('here', !state.current && !(isMobile() && $('#app').classList.contains('pn-open'))); return; }
      b.classList.toggle('on', r === state.panel && (!isMobile() || $('#app').classList.contains('pn-open')));
    });
  }
  function applyPanel() {
    const open = !!state.panel;
    $('#app').classList.toggle('panel-closed', !open);
    $$('.pn').forEach(s => { s.hidden = s.dataset.pn !== state.panel; });
    setRailActive();
    setTimeout(() => { cm.refresh(); updateOutlineMode(); }, 0);
  }
  function openPanel(name, forceOpen) {
    if (isMobile()) {
      const open = $('#app').classList.contains('pn-open');
      if (open && state.panel === name && !forceOpen) return closePanelMobile();
      state.panel = name;
      $('#app').classList.add('pn-open');
    } else {
      state.panel = (state.panel === name && !forceOpen) ? null : name;
      store.set('panel', state.panel);
    }
    applyPanel();
    if (state.panel === 'search') setTimeout(() => $('#panelSearch').focus(), 30);
    if (state.panel === 'comments' || state.panel === 'tags') loadOverview();
  }
  function closePanelMobile() { if (isMobile()) { $('#app').classList.remove('pn-open'); setRailActive(); } }
  $('#rail').addEventListener('click', e => {
    const b = e.target.closest('[data-rail]');
    if (!b) return;
    if (b.dataset.rail === 'home') return showHome();
    openPanel(b.dataset.rail);
  });
  $('#railLogo').addEventListener('click', () => showHome());

  // Suche im Panel
  const panelSearch = debounce(async () => {
    const q = $('#panelSearch').value.trim();
    const box = $('#panelSearchResults');
    if (!q) { box.innerHTML = `<div class="pn-empty">${tx('Tippe, um alle Notizen zu durchsuchen.')}</div>`; return; }
    if (q.startsWith('#')) {
      const t = q.slice(1).toLowerCase();
      const hits = Object.entries(tags.files).filter(([, ts]) => ts.some(x => x.startsWith(t))).map(([p]) => p);
      box.innerHTML = hits.length ? hits.map(p => `<button class="pn-item" data-path="${esc(p)}"><b>${esc(stripMd(basename(p)))}</b><span>${esc((tags.files[p] || []).map(x => '#' + x).join(' '))}</span></button>`).join('') : `<div class="pn-empty">${tx('Keine Notiz mit diesem Tag.')}</div>`;
      return;
    }
    try {
      const { results } = await api('GET', '/api/search?q=' + encodeURIComponent(q));
      if ($('#panelSearch').value.trim() !== q) return;
      box.innerHTML = results.length ? results.map(r => `
        <div class="pn-group"><button class="pn-item" data-path="${esc(r.path)}"><b>${highlight(stripMd(basename(r.path)), q)}</b><span>${esc(displayPath(dirname(r.path)))}</span></button>
        ${r.hits.map(h => `<button class="pn-hit" data-path="${esc(r.path)}" data-line="${h.line}"><i>${h.line}</i>${highlight(h.text, q)}</button>`).join('')}</div>`).join('')
        : `<div class="pn-empty">${tx('Nichts gefunden.')}</div>`;
    } catch (e) { box.innerHTML = `<div class="pn-empty">${esc(e.message)}</div>`; }
  }, 200);
  $('#panelSearch').addEventListener('input', panelSearch);
  $('#panelSearchResults').addEventListener('click', e => {
    const b = e.target.closest('[data-path]');
    if (!b) return;
    closePanelMobile();
    openFile(b.dataset.path, b.dataset.line ? { line: +b.dataset.line } : {});
  });

  // ---------- Startseite (Dashboard) & offene Kommentare ----------
  let overview = null;
  async function loadOverview() {
    try { overview = await api('GET', '/api/dashboard'); } catch { return; }
    renderComments();
    if (!state.current) renderDashboard();
  }
  const loadOverviewSoon = debounce(loadOverview, 1500);

  function renderComments() {
    const c = overview ? overview.comments : [];
    $('#commentDot').hidden = !c.length;
    $('#commentTotal').textContent = c.length || '';
    $('#commentList').innerHTML = c.length ? c.map((k, i) => `
      <button class="pn-cmt" data-i="${i}"><span class="pn-cmt-meta">${esc(k.author || tx('Kommentar'))}${k.date ? ' · ' + esc(k.date) : ''}</span>
      <span class="pn-cmt-text">${esc(k.text) || tx('(leer)')}</span><span class="pn-cmt-note">${esc(stripMd(basename(k.path)))}</span></button>`).join('')
      : `<div class="pn-empty">${tx('Keine offenen Kommentare.')}</div>`;
  }
  async function openComment(k) {
    closePanelMobile();
    await openFile(k.path);
    if (state.view === 'edit') setView('preview');
    setTimeout(() => {
      const boxes = [...activeRoot().querySelectorAll('.cmt-box')];
      const box = boxes.find(b => b.querySelector('.cmt-body').textContent.trim().startsWith(k.text.slice(0, 40))) || boxes[0];
      if (!box) return;
      const pane = box.closest('.pane');
      pane.scrollTo({ top: pane.scrollTop + box.getBoundingClientRect().top - pane.getBoundingClientRect().top - 80, behavior: 'smooth' });
      box.classList.remove('flash'); void box.offsetWidth; box.classList.add('flash');
    }, 120);
  }
  $('#commentList').addEventListener('click', e => { const b = e.target.closest('.pn-cmt'); if (b) openComment(overview.comments[+b.dataset.i]); });

  function initialsOf(name) { return (name || '?').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(s => s[0].toUpperCase()).join('') || '?'; }

  function renderDashboard() {
    const d = $('#dashboard');
    if (!overview || !state.user) { d.innerHTML = ''; return; }
    const o = overview, u = state.user;
    const h = new Date().getHours();
    const greet = h < 5 ? tx('Gute Nacht') : h < 11 ? tx('Guten Morgen') : h < 18 ? tx('Guten Tag') : tx('Guten Abend');
    const first = (u.name || u.username).split(' ')[0];
    const date = new Date().toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' });
    const box = (title, count, body, cls = '') => `<section class="db-box ${cls}"><div class="db-title"><span>${title}</span>${count !== '' ? `<span>${count}</span>` : ''}</div>${body}</section>`;
    const recent = o.recent.length ? o.recent.map(r => {
      const le = r.lastEdit || {};
      const who = le.name || tx('extern');
      return `<button class="db-row" data-open="${esc(r.path)}"><svg class="db-ico"><use href="#i-file"/></svg>
        <span class="db-main"><b>${esc(stripMd(basename(r.path)))}</b><span>${isPrivate(r.path) ? '<svg class="db-lock"><use href="#i-lock"/></svg>' : ''}${esc(displayDir(r.path))}</span></span>
        <span class="avatar sm" style="background:${avatarColor(who)}" title="${esc(who)}">${esc(initialsOf(who))}</span>
        <span class="db-time" title="${esc(fmtDate(le.time || r.mtime))}">${esc(relTime(le.time || r.mtime))}</span></button>`;
    }).join('') : `<div class="pn-empty">${tx('Noch keine Notizen.')}</div>`;
    const tasks = o.tasks.length ? o.tasks.slice(0, 8).map((t, i) => `
      <div class="db-row db-task"><input type="checkbox" data-task="${i}" ${canWrite() ? '' : 'disabled'} aria-label="${tx('Erledigt')}">
        <span class="db-main"><b>${esc(t.text.replace(/[*_`~]/g, '').replace(/(^|\s)#[\p{L}\p{N}_][\p{L}\p{N}_\-/]*/gu, '').trim())}${(t.text.match(/(?:^|\s)#([\p{L}\p{N}_][\p{L}\p{N}_\-/]*)/gu) || []).map(m => { const k = m.trim().slice(1).toLowerCase(); return ` <span class="tag-pill" data-tag="${esc(k)}" style="--tag-h:${tagHue(k)}">${esc(k)}</span>`; }).join('')}</b></span><button class="db-src" data-open="${esc(t.path)}" data-line="${t.line + 1}">${esc(stripMd(basename(t.path)))}</button></div>`).join('')
      + (o.taskCount > 8 ? `<div class="db-more">${tx`+ ${o.taskCount - 8} weitere`}</div>` : '')
      : `<div class="pn-empty">${tx('Alles erledigt. 🎉')}</div>`;
    const comments = o.comments.length ? o.comments.slice(0, 4).map((k, i) => `
      <button class="db-cmt" data-cmt="${i}"><span>${esc(k.author || tx('Kommentar'))} · ${esc(stripMd(basename(k.path)))}</span><b>${esc(k.text.split('\n')[0]) || tx('(leer)')}</b></button>`).join('')
      : `<div class="pn-empty">${tx('Keine offenen Kommentare.')}</div>`;
    const tagsHtml = o.tags.length ? o.tags.slice(0, 30).map(t => `<button class="tag-chip" data-tag="${esc(t.tag)}" style="--tag-h:${tagHue(t.tag)}">${esc(t.tag)} <i>${t.n}</i></button>`).join('') : `<div class="pn-empty">${tx('Noch keine Tags.')}</div>`;
    d.innerHTML = `
      <div class="db-wrap">
        <header class="db-head">
          <div><h1>${greet}, ${esc(first)}</h1>
            <p>${tx`${esc(date)} · ${o.notes} ${o.notes === 1 ? tx('Notiz') : tx('Notizen')} · ${o.taskCount} offene ${o.taskCount === 1 ? tx('Aufgabe¦Anzahl') : tx('Aufgaben¦Anzahl')}`}</p></div>
          <div class="db-actions write-only">
            <button class="pill-btn" id="dbJournal"><svg><use href="#i-calendar"/></svg><span>${tx('Tagesnotiz')}</span></button>
            <button class="pill-btn primary" id="dbNew"><svg><use href="#i-plus"/></svg><span>${tx('Neue Notiz')}</span></button>
          </div>
        </header>
        <button class="db-search" id="dbSearch"><svg><use href="#i-search"/></svg><span>${tx('Notiz suchen, #tag eingeben oder neue Notiz anlegen…')}</span>${tx('<kbd>Strg K</kbd>')}</button>
        <div class="db-grid">
          ${box(tx('Zuletzt bearbeitet'), '', recent, 'db-recent')}
          <div class="db-col">
            ${box(tx('Offene Aufgaben'), o.taskCount, tasks)}
            ${box(tx('Offene Kommentare'), o.comments.length, comments)}
          </div>
          ${box('Tags', o.tags.length, `<div class="db-tags">${tagsHtml}</div>`, 'db-wide')}
        </div>
      </div>`;
  }
  $('#dashboard').addEventListener('click', async e => {
    const t = e.target;
    if (t.closest('#dbSearch')) return openPalette();
    if (t.closest('#dbNew')) return newNotePrompt('');
    if (t.closest('#dbJournal')) return openJournal();
    const tag = t.closest('[data-tag]'); if (tag) return openTag(tag.dataset.tag);
    const cmt = t.closest('[data-cmt]'); if (cmt) return openComment(overview.comments[+cmt.dataset.cmt]);
    const op = t.closest('[data-open]'); if (op) return openFile(op.dataset.open, op.dataset.line ? { line: +op.dataset.line } : {});
    const cb = t.closest('[data-task]');
    if (cb) {
      const task = overview.tasks[+cb.dataset.task];
      cb.disabled = true;
      try {
        await api('POST', '/api/task', { path: task.path, line: task.line, text: task.text, done: true });
        cb.closest('.db-task').classList.add('done');
        toast(`${tx('Erledigt:')} ` + task.text.slice(0, 40));
        setTimeout(loadOverview, 600);
      } catch (err) { toast(err.message, true); cb.checked = false; cb.disabled = false; }
    }
  });

  // Tagesnotiz: im privaten Bereich unter Privat/Journal/JJJJ-MM-TT.md (ohne privaten Bereich: Journal/…)
  async function openJournal() {
    const d = new Date();
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const p = state.privateRoot ? joinPath(state.privateRoot, `Journal/${iso}.md`) : `Journal/${iso}.md`;
    if (state.files.some(f => f.path === p)) return openFile(p);
    const title = d.toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    await createNote(p, `---\ntags: [journal]\n---\n# ${title}\n\n`);
  }

  // ---------- Tags ----------
  const tags = { files: {}, list: [] };
  async function refreshTags() {
    try {
      const r = await api('GET', '/api/tags');
      tags.files = r.files;
      const count = Object.create(null);   // auch Tags wie „constructor“ zählen
      for (const t of Object.values(r.files).flat()) count[t] = (count[t] || 0) + 1;
      tags.list = Object.entries(count).map(([tag, n]) => ({ tag, n })).sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag, LOC));
      renderTags();
    } catch {}
  }
  const refreshTagsSoon = debounce(refreshTags, 800);
  function renderTags() {
    $('#tagTotal').textContent = tags.list.length || '';
    const sort = store.get('tagSort', 'count');
    $$('#tagSort button').forEach(b => b.classList.toggle('on', b.dataset.sort === sort));
    if (!tags.list.length) { $('#tagCloud').innerHTML = `<div class="pn-empty">${tx('Noch keine Tags. Schreib einfach #tag in eine Notiz.')}</div>`; return; }
    // Gruppen: projekt, projekt/website, projekt/app …
    const groups = new Map();
    for (const t of tags.list) {
      const root = t.tag.split('/')[0];
      if (!groups.has(root)) groups.set(root, { tag: root, n: 0, own: 0, kids: [] });
      const g = groups.get(root);
      if (t.tag === root) g.own = t.n; else g.kids.push(t);
    }
    for (const g of groups.values()) g.n = Math.max(g.own, ...g.kids.map(k => k.n), 0) + (g.own ? 0 : 0);
    const cmpFn = sort === 'name' ? (a, b) => a.tag.localeCompare(b.tag, LOC) : (a, b) => b.n - a.n || a.tag.localeCompare(b.tag, LOC);
    const max = Math.max(...tags.list.map(t => t.n));
    const row = (t, child, label) => `<button class="tag-row${child ? ' child' : ''}" data-tag="${esc(t.tag)}" style="--tag-h:${tagHue(t.tag)}">
      <span class="td"></span><span class="tn">${label}</span><span class="tb"><i style="width:${Math.max(8, Math.round(t.n / max * 100))}%"></i></span><span class="tc">${t.n}</span></button>`;
    $('#tagCloud').innerHTML = [...groups.values()].sort(cmpFn).map(g =>
      row({ tag: g.tag, n: g.own || g.n }, false, esc(g.tag)) +
      g.kids.sort(cmpFn).map(k => row(k, true, `<em>${esc(g.tag)}/</em>${esc(k.tag.slice(g.tag.length + 1))}`)).join('')
    ).join('');
  }
  $('#tagSort').addEventListener('click', e => { const b = e.target.closest('[data-sort]'); if (b) { store.set('tagSort', b.dataset.sort); renderTags(); } });
  $('#tagCloud').addEventListener('click', e => { const b = e.target.closest('[data-tag]'); if (b) { closeSidebarMobile(); openTag(b.dataset.tag); } });
  const notesWithTag = t => Object.entries(tags.files).filter(([, ts]) => ts.some(x => x === t || x.startsWith(t + '/'))).map(([p]) => p);
  function openTag(tag) {
    openPalette('#' + tag);
  }

  // ---------- Versionen (Git) ----------
  const hist = { enabled: false, versions: [], sel: -1, mode: 'diff', cache: new Map(), path: null };
  const rtf = new Intl.RelativeTimeFormat(LOC, { numeric: 'auto' });
  function relTime(ms) {
    const s = (ms - Date.now()) / 1000;
    const steps = [[60, 'second'], [3600, 'minute', 60], [86400, 'hour', 3600], [604800, 'day', 86400], [2629800, 'week', 604800], [31557600, 'month', 2629800], [Infinity, 'year', 31557600]];
    for (const [lim, unit, div = 1] of steps) if (Math.abs(s) < lim) return rtf.format(Math.round(s / div), unit);
  }
  const fmtDate = ms => new Date(ms).toLocaleString(LOC, { dateStyle: 'medium', timeStyle: 'short' });

  async function checkGit() {
    try { const r = await api('GET', '/api/git'); hist.enabled = r.enabled; hist.delay = r.delay; } catch {}
    $('#btnHistory').hidden = !hist.enabled;
  }

  async function openHistory() {
    if (!state.current) return;
    if (state.dirty) await save();
    if (liveEdit) finishLiveEdit();
    hist.path = state.current.path;
    hist.cache.clear();
    $('#hTitle').textContent = tx`Versionen von „${stripMd(basename(hist.path))}“`;
    $('#history').hidden = false;
    await loadHistory();
  }
  async function loadHistory() {
    $('#hList').innerHTML = `<div class="h-empty">${tx('Lädt…')}</div>`;
    try {
      const r = await api('GET', '/api/history?path=' + encodeURIComponent(hist.path));
      hist.versions = r.versions;
      $('#hSub').textContent = r.pending
        ? tx`Neue Änderungen werden automatisch gespeichert (nach ${hist.delay} s ohne Änderung).`
        : tx`${r.versions.length} gespeicherte ${r.versions.length === 1 ? tx('Version¦Anzahl') : tx('Versionen¦Anzahl')} · automatisch per Git`;
      if (!r.versions.length) {
        $('#hList').innerHTML = `<div class="h-empty">${tx('Noch keine Version gespeichert.')}</div>`;
        $('#hContent').innerHTML = `<div class="h-empty">${tx`Die erste Version wird automatisch ${hist.delay} Sekunden nach der letzten Änderung angelegt – oder sofort mit „Jetzt Version speichern“.`}</div>`;
        $('#hRestore').disabled = true; $('#hInfo').textContent = '';
        return;
      }
      $('#hList').innerHTML = r.versions.map((v, i) => `<div class="h-item" data-i="${i}"><b>${esc(relTime(v.date))}${i === 0 ? ` ${tx('· aktuell')}` : ''}</b><span title="${esc(fmtDate(v.date) + ' · ' + v.subject)}">${esc(v.author)} · ${esc(fmtDate(v.date))}</span></div>`).join('');
      selectVersion(0);
    } catch (e) { $('#hList').innerHTML = `<div class="h-empty">${esc(e.message)}</div>`; }
  }
  async function versionContent(i) {
    const v = hist.versions[i];
    if (!v) return '';
    if (!hist.cache.has(v.hash)) {
      const r = await api('GET', `/api/version?path=${encodeURIComponent(v.path || hist.path)}&rev=${v.hash}`);
      hist.cache.set(v.hash, r.content);
    }
    return hist.cache.get(v.hash);
  }
  async function selectVersion(i) {
    hist.sel = i;
    $$('.h-item', $('#hList')).forEach(el => el.classList.toggle('sel', +el.dataset.i === i));
    const v = hist.versions[i];
    $('#hRestore').disabled = false;
    $('#hInfo').textContent = v.author + ' · ' + fmtDate(v.date) + (v.path && v.path !== hist.path ? ` ${tx`· damals: ${v.path}`}` : '');
    $('#hContent').innerHTML = `<div class="h-empty">${tx('Lädt…')}</div>`;
    try {
      const content = await versionContent(i);
      if (hist.sel !== i) return;
      if (hist.mode === 'content') {
        const fm = FM_RE.exec(content);
        scanFootnotes(content);
        $('#hContent').innerHTML = '<article class="md">' + sanitize((fm ? renderFM(fm[0]) : '') + marked.parse(fm ? content.slice(fm[0].length) : content)) + '</article>';
        highlightCode($('#hContent'));
      } else {
        const prev = i + 1 < hist.versions.length ? await versionContent(i + 1) : '';
        if (hist.sel !== i) return;
        $('#hContent').innerHTML = renderDiff(prev, content, i + 1 >= hist.versions.length);
      }
    } catch (e) { $('#hContent').innerHTML = `<div class="h-empty">${esc(e.message)}</div>`; }
  }

  // Zeilenweiser Vergleich (LCS) mit 3 Zeilen Kontext
  function renderDiff(a, b, first) {
    const A = a.split('\n'), B = b.split('\n');
    if (first) return `<div class="diff"><div class="gap">${tx('Erste Version dieser Notiz')}</div>${B.map((l, i) => `<div class="add" data-n="${i + 1}">${esc(l)}</div>`).join('')}</div>`;
    let s = 0;
    while (s < A.length && s < B.length && A[s] === B[s]) s++;
    let ea = A.length, eb = B.length;
    while (ea > s && eb > s && A[ea - 1] === B[eb - 1]) { ea--; eb--; }
    const a2 = A.slice(s, ea), b2 = B.slice(s, eb);
    const ops = [];
    for (let i = 0; i < s; i++) ops.push(['=', A[i], i + 1]);
    if (a2.length * b2.length > 4e6) {
      a2.forEach(l => ops.push(['-', l]));
      b2.forEach((l, k) => ops.push(['+', l, s + k + 1]));
    } else {
      const n = a2.length, m = b2.length;
      const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a2[i] === b2[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      let i = 0, j = 0;
      while (i < n || j < m) {
        if (i < n && j < m && a2[i] === b2[j]) { ops.push(['=', a2[i], s + j + 1]); i++; j++; }
        else if (i < n && (j >= m || dp[i + 1][j] >= dp[i][j + 1])) { ops.push(['-', a2[i]]); i++; }
        else { ops.push(['+', b2[j], s + j + 1]); j++; }
      }
    }
    for (let k = 0; k < A.length - ea; k++) ops.push(['=', B[eb + k], eb + k + 1]);
    if (!ops.some(o => o[0] !== '=')) return `<div class="h-empty">${tx('Keine Änderungen am Inhalt (z. B. nur umbenannt oder verschoben).')}</div>`;
    const show = new Array(ops.length).fill(false);
    ops.forEach((o, k) => { if (o[0] !== '=') for (let d = -3; d <= 3; d++) if (ops[k + d]) show[k + d] = true; });
    let html = '<div class="diff">', hidden = 0;
    ops.forEach((o, k) => {
      if (!show[k]) { hidden++; return; }
      if (hidden) { html += `<div class="gap">${tx`… ${hidden} unveränderte Zeilen`}</div>`; hidden = 0; }
      const cls = o[0] === '+' ? 'add' : o[0] === '-' ? 'del' : '';
      html += `<div class="${cls}" data-n="${o[2] || ''}">${esc(o[1]) || ' '}</div>`;
    });
    if (hidden) html += `<div class="gap">${tx`… ${hidden} unveränderte Zeilen`}</div>`;
    return html + '</div>';
  }

  async function restoreVersion() {
    const v = hist.versions[hist.sel];
    if (!v || hist.path !== state.current?.path) return;
    const content = await versionContent(hist.sel);
    $('#history').hidden = true;
    if (liveEdit) finishLiveEdit(false);
    cm.replaceRange(content, { line: 0, ch: 0 }, { line: cm.lastLine(), ch: cm.getLine(cm.lastLine()).length });
    renderView();
    await save();
    toast(tx`Version vom ${fmtDate(v.date)} wiederhergestellt (Strg+Z macht es rückgängig)`);
  }

  $('#btnHistory').addEventListener('click', openHistory);
  $('#hClose').addEventListener('click', () => { $('#history').hidden = true; });
  $('#history').addEventListener('mousedown', e => { if (e.target.id === 'history') $('#history').hidden = true; });
  $('#hList').addEventListener('click', e => { const it = e.target.closest('.h-item'); if (it) selectVersion(+it.dataset.i); });
  $('#hSeg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    hist.mode = b.dataset.mode;
    $$('#hSeg button').forEach(x => x.classList.toggle('on', x === b));
    if (hist.sel >= 0) selectVersion(hist.sel);
  });
  $('#hRestore').addEventListener('click', restoreVersion);
  $('#hSnapshot').addEventListener('click', async () => {
    const msg = await dialog({ title: tx('Version speichern'), text: tx('Optional: kurze Beschreibung dieser Version.'), value: '', ok: tx('Speichern') });
    if (msg === null) return;
    try {
      if (state.dirty) await save();
      const r = await api('POST', '/api/git/commit', { message: msg ? msg : tx`Manuell: ${stripMd(basename(hist.path))}` });
      toast(r.committed ? tx('Version gespeichert') : tx('Keine Änderungen seit der letzten Version'));
      loadHistory();
    } catch (e) { toast(e.message, true); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#history').hidden && $('#dialog').hidden) $('#history').hidden = true; });


  // ---------- Benutzer & Konto ----------
  const ROLE_LABEL = { admin: 'Administrator', editor: tx('Bearbeiter'), viewer: tx('Leser') };
  const initials = u => (u.name || u.username).split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(s => s[0].toUpperCase()).join('') || '?';
  function avatarColor(s) {
    let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
    return `hsl(${h} 55% 52%)`;
  }
  const avatarHtml = u => `<span class="avatar" style="background:${avatarColor(u.username)}">${esc(initials(u))}</span>`;

  async function loadMe() {
    const r = await api('GET', '/api/me');
    state.user = r.user;
    state.auth = r;
    applyUserPrefs(r.user.prefs);
    // Die Login-Seite kennt das Konto nicht: Sprachauswahl dort als Cookie hinterlegen
    const own = r.user.prefs?.lang;
    document.cookie = `mdn_lang=${own || ''}; Path=/; Max-Age=${own ? 31536000 : 0}; SameSite=Lax`;
    $('#userAvatar').textContent = initials(r.user);
    $('#userAvatar').style.background = avatarColor(r.user.username);
    $('#userName').textContent = r.user.name;
    $('#userRole').textContent = ROLE_LABEL[r.user.role];
    document.body.classList.toggle('readonly', !canWrite());
    cm.setOption('readOnly', canWrite() ? false : 'nocursor');
  }

  // Einfaches Fenster mit Kopf, Inhalt und Fuß
  function modal({ title, body, foot = '', wide = false, onClose }) {
    const ov = $('#modal'), box = $('#modalBox');
    box.className = 'modal' + (wide ? ' wide' : '');
    box.innerHTML = `<header class="m-head"><h3>${esc(title)}</h3><button class="icon-btn" data-close title="${tx('Schließen')}"><svg><use href="#i-x"/></svg></button></header>
      <div class="m-body">${body}</div>${foot ? `<div class="m-foot">${foot}</div>` : ''}`;
    ov.hidden = false;
    const close = () => { ov.hidden = true; document.removeEventListener('keydown', onKey, true); onClose && onClose(); };
    const onKey = e => { if (e.key === 'Escape' && $('#dialog').hidden && !$('.sudo')) { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    box.querySelector('[data-close]').onclick = close;
    ov.onmousedown = e => { if (e.target === ov) close(); };
    focusFirst(box, box.querySelector('input:not([readonly])'));
    return { box, close, err(msg) { const el = box.querySelector('.m-err'); if (el) { el.textContent = msg; el.hidden = !msg; } } };
  }

  $('#btnUser').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect();
    const items = [{ icon: 'i-user', label: tx('Mein Konto'), action: openProfile }, { icon: 'i-palette', label: tx('Design wählen …'), action: openDesigns }];
    if (state.user.role === 'admin') items.push({ icon: 'i-users', label: tx('Benutzerverwaltung'), action: openUsers }, { icon: 'i-shield', label: tx('Anmeldung und SSO'), action: openSso }, { icon: 'i-history', label: tx('Versionierung (Git)'), action: openGit }, { icon: 'i-server', label: tx('Server-Einstellungen'), action: openServer });
    items.push('-', { icon: 'i-logout', label: tx('Abmelden'), action: logout });
    showMenu(r.left, r.top - 8 - (items.length * 34 + 10), items);
  });

  async function logout() {
    if (state.dirty) await save();
    try { await api('POST', '/auth/logout'); } catch {}
    location.href = '/login';
  }

  async function openProfile() {
    // Anmeldewege frisch holen – sie können sich auf einem anderen Gerät geändert haben
    try { const r = await api('GET', '/api/me'); state.user = r.user; state.auth = r; } catch {}
    const u = state.user;
    const pw = u.hasPassword;   // SSO-Konten: ein Passwort vergibt nur der Administrator
    const m = modal({
      title: tx('Mein Konto'),
      body: `<div class="m-err" hidden></div>
        <div class="u-name" style="margin-bottom:16px">${avatarHtml(u)}<div><b>${esc(u.username)}</b><span>${esc(ROLE_LABEL[u.role])}${u.sso ? ` ${tx('· angemeldet über')} ` + esc(state.auth.oidc?.name || 'SSO') : ''}</span></div></div>
        <div class="row2">
          <div class="field"><label>${tx('Anzeigename')}</label><input id="pName" value="${esc(u.name)}"></div>
          <div class="field"><label>${tx('E-Mail')}</label><input id="pEmail" type="email" value="${esc(u.email)}"></div>
        </div>
        ${pw ? `<div class="section-label">${tx('Passwort ändern')}</div>
        <div class="field"><label>${tx('Aktuelles Passwort')}</label><input id="pCur" type="password" autocomplete="current-password"></div>
        <div class="row2">
          <div class="field"><label>${tx('Neues Passwort')}</label><input id="pNew" type="password" autocomplete="new-password" placeholder="${tx('mind. 8 Zeichen')}"></div>
          <div class="field"><label>${tx('Wiederholen')}</label><input id="pNew2" type="password" autocomplete="new-password"></div>
        </div>` : ''}
        <div class="help" style="font-size:12px;color:var(--text-3)">${tx('Name und E-Mail erscheinen als Autor in den Git-Versionen.')}</div>
        <div class="section-label">${tx('Sprache')}</div>
        <div class="field"><select id="pLang" aria-label="${tx('Sprache')}">${[['auto', tx('Automatisch (Sprache des Browsers)')], ['en', 'English'], ['de', 'Deutsch']].map(([id, label]) => `<option value="${id}"${id === (u.prefs?.lang || 'auto') ? ' selected' : ''}>${label}</option>`).join('')}</select></div>
        ${signInHtml(u)}
        <div class="section-label">${tx('Hinweise')}</div>
        <label class="pw-check pw-profile"><input type="checkbox" id="pPrivWarn" ${privWarnOn() ? 'checked' : ''}> ${tx('Hinweis anzeigen, bevor etwas im Bereich „Privat“ landet <small>(nicht verschlüsselt, versioniert)</small>')}</label>`,
      foot: `<button class="btn" data-cancel>${tx('Abbrechen')}</button><button class="btn primary" data-save>${tx('Speichern')}</button>`,
    });
    m.box.querySelector('[data-cancel]').onclick = m.close;
    const on = (sel, fn) => m.box.querySelectorAll(sel).forEach(b => { b.onclick = () => { m.close(); fn(b); }; });
    on('[data-2fa-new]', totpChange); on('[data-2fa-codes]', totpCodes); on('[data-2fa-off]', totpOff);
    on('[data-pk-add]', passkeyAdd); on('[data-pk-del]', b => passkeyRemove(u.passkeyList[+b.dataset.pkDel]));
    on('[data-pw-del]', passwordRemove); on('[data-pw-set]', passwordSet);
    $('#pPrivWarn').onchange = e => { savePrefs({ privateWarn: e.target.checked }); toast(e.target.checked ? tx('Der Hinweis zu privaten Notizen wird wieder angezeigt.') : tx('Der Hinweis zu privaten Notizen wird nicht mehr angezeigt.')); };
    m.box.querySelector('[data-save]').onclick = async () => {
      const body = { name: $('#pName').value, email: $('#pEmail').value }, lang = $('#pLang').value, newLang = lang !== (u.prefs?.lang || 'auto');
      if (newLang) body.prefs = { lang };
      const np = $('#pNew')?.value;
      if (np) {
        if (np !== $('#pNew2').value) return m.err(tx('Die neuen Passwörter stimmen nicht überein.'));
        body.newPassword = np; body.currentPassword = $('#pCur')?.value || '';
      }
      try {
        const r = await api('POST', '/api/me', body);
        m.close(); await loadMe();
        if (newLang) { if (state.dirty) await save(); return location.reload(); }   // alle Texte neu laden
        toast(np ? tx('Passwort geändert') : tx('Gespeichert'));
        void r;
      } catch (e) { m.err(e.message); }
    };
  }

  // ---------- Anmeldewege im eigenen Konto: Authenticator-App, Passkeys, Passwort ----------
  const passkeysHere = () => state.auth.passkeys && Passkey.supported();
  function signInHtml(u) {
    if (!state.auth.passwordLogin || !(u.hasPassword || u.passkeys)) return '';   // reine SSO-Konten verwalten das beim Anbieter
    const second = u.totp || u.passkeys > 0;
    const left = u.recoveryLeft ? tx`noch ${u.recoveryLeft} von 10 Wiederherstellungscodes` : tx('keine Wiederherstellungscodes mehr – bitte neue erzeugen');
    const info = second ? `${[u.totp && tx('Code aus der App'), u.passkeys && 'Passkey'].filter(Boolean).join(tx(' oder '))} · ${left}`
      : u.need2fa ? tx('Bei der nächsten Anmeldung mit Passwort ist sie Pflicht') : u.role === 'admin' ? tx('<b>Dringend empfohlen:</b> Ein gestohlenes Passwort reicht sonst für den vollen Zugriff auf alle Benutzer und Einstellungen')
      : tx('Freiwillig, aber empfohlen: Ein gestohlenes Passwort reicht dann nicht mehr');
    const rows = u.passkeyList.map((k, i) => `<div class="pk-row"><svg><use href="#i-passkey"/></svg><div><b>${esc(k.name)}</b>
        <span>${tx`${k.synced ? tx('synchronisiert') : tx('nur auf einem Gerät')} · angelegt ${esc(relTime(k.created))}${k.lastUsed ? ` ${tx`· benutzt ${esc(relTime(k.lastUsed))}`}` : ''}${k.here ? '' : ` ${tx`· gilt nur für ${esc(k.host)}`}`}`}</span></div>
        <button class="icon-btn" type="button" data-pk-del="${i}" title="${tx('Passkey entfernen')}" aria-label="${tx`Passkey „${esc(k.name)}“ entfernen`}"><svg><use href="#i-trash"/></svg></button></div>`).join('');
    return (u.hasPassword ? `<div class="section-label">${tx('Zwei-Faktor-Anmeldung')}</div>
        <div class="tf-status${second ? '' : ' open'}"><svg><use href="#i-shield"/></svg><div><b>${second ? tx('Aktiv') : tx('Nicht eingerichtet')}</b><span>${info}</span></div></div>
        <div class="tf-row"><button class="btn" type="button" data-2fa-new>${u.totp ? tx('Neues Gerät einrichten') : tx('App einrichten')}</button>${second ? `<button class="btn" type="button" data-2fa-codes>${tx('Neue Codes erzeugen')}</button>` : ''}${u.totp && (!u.need2fa || u.passkeys) ? `<button class="btn" type="button" data-2fa-off>${tx('App entfernen')}</button>` : ''}</div>` : '')
      + `<div class="section-label">Passkeys</div>
        ${rows || `<p class="tf-text">${tx('Melde dich mit Fingerabdruck, Gesicht, PIN oder Sicherheitsschlüssel an, ohne Passwort. Nach dem Passwort ersetzt ein Passkey außerdem den Code aus der App.')}</p>`}
        ${passkeysHere() ? '' : `<p class="tf-text">${tx('Anlegen und benutzen lassen sich Passkeys nur über HTTPS und einen Domainnamen, also nicht über eine IP-Adresse.')}</p>`}
        <div class="tf-row">${passkeysHere() ? `<button class="btn" type="button" data-pk-add>${tx('Passkey hinzufügen')}</button>` : ''}${!u.hasPassword ? `<button class="btn" type="button" data-pw-set>${tx('Passwort setzen')}</button>` : u.passkeys && passkeysHere() ? `<button class="btn danger" type="button" data-pw-del>${tx('Passwort löschen …')}</button>` : ''}</div>
        ${u.hasPassword ? '' : `<p class="tf-text pk-only">${tx('Dein Konto hat kein Passwort. Du meldest dich nur mit Passkey an.')}</p>`}`;
  }
  const secondField = id => `<div class="field"><label>${state.user.totp ? tx('Code aus der App <small>(oder ein Wiederherstellungscode)</small>') : tx('Wiederherstellungscode')}</label><input id="${id}" autocomplete="one-time-code" spellcheck="false"></div>`;
  function totpForm({ title, body, ok, run, danger = false }) {
    const m = modal({ title, body: `<div class="m-err" hidden></div>${body}`, foot: `<button class="btn" data-cancel>${tx('Abbrechen')}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${ok}</button>` });
    const btn = m.box.querySelector('[data-ok]');
    const go = async (fn = run) => { if (btn.disabled) return; btn.disabled = true; m.err(''); try { await fn(m); } catch (e) { m.err(e.message); } finally { btn.disabled = false; } };
    m.box.querySelector('[data-cancel]').onclick = m.close;
    btn.onclick = () => go();
    m.box.querySelectorAll('.m-body input').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } }));
    return { m, go };
  }
  // Fragt vor einer Änderung nach, ob es wirklich der Benutzer ist: Passwort (und zweiter Faktor) oder Passkey.
  // run(nachweis, fenster) bekommt, was der Server zur Prüfung braucht. check() kann vorher noch etwas verlangen.
  function identityForm({ title, text = '', extra = '', ok = tx('Weiter'), danger, onlyPasskey = false, askPassword = true, check = () => {}, run }) {
    const u = state.user, key = passkeysHere() && u.passkeyList.some(k => k.here), pw = u.hasPassword && !onlyPasskey;
    if (!pw && !key) return toast(tx`Das musst du mit deinem Passkey bestätigen. Er funktioniert nur unter ${u.passkeyList[0]?.host || tx('seiner Adresse')}.`, true);
    const viaKey = async m => { check(); await run({ passkey: await Passkey.get(await api('POST', '/api/me/passkeys/ask', {})) }, m); };
    const viaPw = async m => { check(); await run({ password: $('#idPw')?.value || '', code: $('#idCode')?.value || '' }, m); };
    const f = totpForm({
      title, danger, ok: pw ? ok : ok + ` ${tx('(mit Passkey)')}`, run: pw ? viaPw : viaKey,
      body: `${text ? `<p class="tf-text">${esc(text)}</p>` : ''}${extra}${pw ? `${askPassword ? `<div class="field"><label>${tx('Passwort')}</label><input id="idPw" type="password" autocomplete="current-password"></div>` : ''}${u.totp || u.passkeys ? secondField('idCode') : ''}` : ''}
        ${pw && key ? `<button class="btn pk-alt" type="button" data-viakey><svg><use href="#i-passkey"/></svg>${tx('Stattdessen mit Passkey bestätigen')}</button>` : ''}`,
    });
    const alt = f.m.box.querySelector('[data-viakey]');
    if (alt) alt.onclick = () => f.go(viaKey);
    return f;
  }
  // Benutzerverwaltung und Einstellungen verlangen eine frische Bestätigung, sie gilt danach 10 Minuten. Eigenes Fenster über allem
  // anderen, damit ein offenes Formular mit seinen Eingaben erhalten bleibt. Liefert true, wenn bestätigt wurde.
  let sudoOpen = null;
  const askSudo = () => (sudoOpen ||= sudoDialog().finally(() => { sudoOpen = null; }));
  async function sudoDialog() {
    const a = await api('GET', '/api/me'), u = a.user;
    const pw = a.passwordLogin && u.hasPassword, key = a.passkeys && Passkey.supported() && u.passkeyList.some(k => k.here), sso = u.sso && a.oidc;
    return new Promise(resolve => {
      const ov = document.createElement('div');
      ov.className = 'overlay priv-warn sudo';
      ov.innerHTML = `<form class="pw-box sudo-box" role="dialog" aria-modal="true" aria-labelledby="sudoTitle">
        <div class="pw-head"><span class="pw-ico"><svg><use href="#i-shield"/></svg></span><div><h3 id="sudoTitle">${tx('Bitte bestätige, dass du es bist')}</h3>
          <p>${tx('Das schützt Benutzer und Einstellungen, falls jemand deine Sitzung übernimmt. Es gilt danach 10 Minuten.')}</p></div></div>
        <div class="m-err" hidden></div>
        ${pw ? `<div class="field"><label for="suPw">${tx('Passwort')}</label><input id="suPw" type="password" autocomplete="current-password"></div>
          ${u.totp || u.passkeys ? `<div class="field"><label for="suCode">${u.totp ? tx('Code aus der App <small>(oder ein Wiederherstellungscode)</small>') : tx('Wiederherstellungscode')}</label><input id="suCode" autocomplete="one-time-code" spellcheck="false"></div>` : ''}` : ''}
        ${key ? `<button class="btn pk-alt${pw ? '' : ' primary'}" type="button" data-key><svg><use href="#i-passkey"/></svg>${tx('Mit Passkey bestätigen')}</button>` : ''}
        ${sso ? `<button class="btn pk-alt${pw || key ? '' : ' primary'}" type="button" data-sso><svg><use href="#i-shield"/></svg>${tx`Über ${esc(a.oidc.name)} bestätigen`}</button><p class="pw-tip">${tx('Dafür verlässt du kurz die Seite. Mach die Änderung danach noch einmal.')}</p>` : ''}
        ${pw || key || sso ? '' : `<p class="tf-text">${tx('Unter dieser Adresse geht das gerade nicht. Melde dich ab und wieder an.')}</p>`}
        <div class="pw-foot"><button class="btn" type="button" data-no>${tx('Abbrechen')}</button>${pw ? `<button class="btn primary" type="submit">${tx('Bestätigen')}</button>` : ''}</div>
      </form>`;
      document.body.appendChild(ov);
      const q = s => ov.querySelector(s), err = t => { q('.m-err').textContent = t; q('.m-err').hidden = !t; };
      const close = ok => { document.removeEventListener('keydown', onKey, true); ov.remove(); resolve(ok); };
      const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); } };
      document.addEventListener('keydown', onKey, true);
      let busy = false;
      const go = async proof => {
        if (busy) return;
        busy = true; err('');
        try { await api('POST', '/api/me/confirm', await proof()); close(true); }
        catch (e) { err(e.message); const c = q('#suCode'); if (c) c.value = ''; } finally { busy = false; }
      };
      q('form').onsubmit = e => { e.preventDefault(); if (pw) go(() => ({ password: q('#suPw').value, code: q('#suCode')?.value || '' })); };
      if (key) q('[data-key]').onclick = () => go(async () => ({ passkey: await Passkey.get(await api('POST', '/api/me/passkeys/ask', {})) }));
      if (sso) q('[data-sso]').onclick = async () => { if (state.dirty) await save(); location.href = '/auth/oidc/start?next=/'; };
      q('[data-no]').onclick = () => close(false);
      focusFirst(ov, q('#suPw') || q('.btn.primary'));
    });
  }
  function showRecovery(codes) {
    const m = modal({ title: tx('Wiederherstellungscodes'), body: TotpUI.recoveryHtml(codes), foot: `<button class="btn primary" data-ok>${tx('Fertig')}</button>`, onClose: () => loadMe().catch(() => {}) });
    $('#modal').onmousedown = null;   // nicht versehentlich durch einen Klick daneben schließen
    const ok = m.box.querySelector('[data-ok]');
    TotpUI.bindRecovery(m.box, codes, state.user.username, ok);
    ok.onclick = m.close;
  }
  // Nach einer Änderung: neue Wiederherstellungscodes zeigen oder zurück zu „Mein Konto“
  const signInDone = (m, msg, codes) => { m.close(); toast(msg); if (codes) showRecovery(codes); else openProfile(); };
  function totpChange() {
    const has = state.user.totp;
    identityForm({
      title: has ? tx('Neues Gerät einrichten') : tx('Authenticator-App einrichten'),
      text: has ? tx('Danach gilt nur noch das neue Gerät. Alte Wiederherstellungscodes werden ungültig, und andere angemeldete Geräte müssen sich neu anmelden.') : tx('Bestätige zuerst, dass du es bist. Andere angemeldete Geräte müssen sich danach neu anmelden.'),
      run: async (proof, m) => {
        const info = await api('POST', '/api/me/2fa/start', proof);
        m.close();
        const f = totpForm({ title: tx('Authenticator-App verbinden'), ok: tx('Einrichten'), body: TotpUI.setupHtml(info, 'tfNew'),
          run: async m2 => {
            try { const r = await api('POST', '/api/me/2fa/confirm', { token: info.token, code: $('#tfNew').value }); signInDone(m2, tx('Zwei-Faktor-Anmeldung eingerichtet'), r.recovery); }
            catch (e) { $('#tfNew').value = ''; $('#tfNew').focus(); throw e; }
          } });
        TotpUI.bindSetup(f.m.box, info); TotpUI.bindCode($('#tfNew'), () => f.go());
      },
    });
  }
  function totpCodes() {
    identityForm({ title: tx('Neue Wiederherstellungscodes'), ok: tx('Erzeugen'), text: tx('Die bisherigen Codes werden damit ungültig.'), askPassword: false,
      run: async (proof, m) => signInDone(m, tx('Neue Codes erzeugt'), (await api('POST', '/api/me/2fa/recovery', proof)).recovery) });
  }
  function totpOff() {
    identityForm({ title: tx('Authenticator-App entfernen?'), ok: tx('Entfernen'), danger: true,
      text: state.user.passkeys ? tx('Codes aus der App gelten danach nicht mehr. Nach dem Passwort bestätigst du die Anmeldung mit deinem Passkey.') : tx('Danach reicht zum Anmelden dein Passwort allein. Wiederherstellungscodes werden ungültig.'),
      run: async (proof, m) => { await api('POST', '/api/me/2fa/disable', proof); signInDone(m, tx('Authenticator-App entfernt')); } });
  }
  function passkeyAdd() {
    const first = !state.user.totp && !state.user.passkeys;
    identityForm({
      title: tx('Passkey hinzufügen'), text: tx('Bestätige zuerst, dass du es bist.') + (first ? ` ${tx('Danach verlangt die Anmeldung mit Passwort immer einen zweiten Schritt, und andere angemeldete Geräte müssen sich neu anmelden.')}` : ''),
      run: async (proof, m) => {
        const options = await api('POST', '/api/me/passkeys/start', proof);
        m.close();
        // eigener Schritt: Manche Browser öffnen das Passkey-Fenster nur direkt nach einem Klick
        totpForm({ title: tx('Passkey anlegen'), ok: tx('Passkey anlegen'),
          body: `<p class="tf-text">${tx`Dein Gerät fragt gleich nach Fingerabdruck, Gesicht, PIN oder Sicherheitsschlüssel. Der Passkey gilt für <b>${esc(options.rp.id)}</b>.`}</p>
            <div class="field"><label>${tx('Name <small>(damit du ihn später wiedererkennst)</small>')}</label><input id="pkName" maxlength="60" value="${esc(Passkey.deviceName())}"></div>`,
          run: async m2 => { const r = await api('POST', '/api/me/passkeys/add', { passkey: await Passkey.create(options), name: $('#pkName').value }); signInDone(m2, tx('Passkey eingerichtet'), r.recovery); } });
      },
    });
  }
  function passkeyRemove(k) {
    identityForm({ title: tx('Passkey entfernen?'), ok: tx('Entfernen'), danger: true,
      text: tx`Mit „${k.name}“ kann sich danach niemand mehr anmelden. Alle anderen Geräte werden abgemeldet. Den Eintrag auf dem Gerät selbst löschst du in dessen Passwortverwaltung.`,
      run: async (proof, m) => { await api('POST', '/api/me/passkeys/remove', { ...proof, id: k.id }); signInDone(m, tx('Passkey entfernt')); } });
  }
  function passwordRemove() {
    const u = state.user, here = u.passkeyList.filter(k => k.here);
    identityForm({
      title: tx('Passwort wirklich löschen?'), ok: tx('Passwort löschen'), danger: true, onlyPasskey: true,
      extra: `<div class="u-warn"><svg><use href="#i-key"/></svg><div>${tx('<b>Danach kommst du nur noch mit Passkey in dein Konto.</b>')}
          <ul class="pk-warn">
            <li>${tx('Passwort, Codes aus der App und Wiederherstellungscodes gelten nicht mehr.')}</li>
            <li>${tx`Deine Passkeys funktionieren nur unter <b>${esc(location.host)}</b>. Über eine andere Adresse oder die IP kommst du nicht hinein, auch nicht nach einem Umzug auf eine neue Domain.`}</li>
            <li>${tx`Verlierst du alle Passkeys, kann dir nur ${u.role === 'admin' ? tx('ein anderer Administrator oder jemand mit Zugriff auf den Server') : tx('ein Administrator')} helfen.`}</li>
            ${here.length < 2 ? `<li>${tx`<b>Du hast hier nur einen Passkey${here[0] && !here[0].synced ? tx(', und er liegt nur auf einem Gerät') : ''}.</b> Richte am besten vorher einen zweiten auf einem anderen Gerät ein.`}</li>` : ''}
            <li>${tx('Alle anderen Geräte werden abgemeldet.')}</li>
          </ul></div></div>
        <label class="tf-check"><input type="checkbox" id="pwGone"> ${tx('Ich habe das verstanden')}</label>`,
      check: () => { if (!$('#pwGone').checked) throw new Error(tx('Bitte bestätige zuerst, dass du die Hinweise verstanden hast.')); },
      run: async (proof, m) => { await api('POST', '/api/me/password/remove', proof); signInDone(m, tx('Passwort gelöscht – ab jetzt nur noch mit Passkey')); },
    });
  }
  function passwordSet() {
    identityForm({ title: tx('Passwort setzen'), ok: tx('Speichern'), onlyPasskey: true, text: tx('Danach kannst du dich auch wieder mit Passwort und einem zweiten Schritt anmelden.'),
      extra: `<div class="row2"><div class="field"><label>${tx('Neues Passwort')}</label><input id="pwA" type="password" autocomplete="new-password" placeholder="${tx('mind. 8 Zeichen')}"></div>
        <div class="field"><label>${tx('Wiederholen')}</label><input id="pwB" type="password" autocomplete="new-password"></div></div>`,
      check: () => { if ($('#pwA').value.length < 8) throw new Error(tx('Das Passwort muss mindestens 8 Zeichen haben.')); if ($('#pwA').value !== $('#pwB').value) throw new Error(tx('Die Passwörter stimmen nicht überein.')); },
      run: async (proof, m) => signInDone(m, tx('Passwort gesetzt'), (await api('POST', '/api/me/password/set', { ...proof, newPassword: $('#pwA').value })).recovery) });
  }
  // Nach der Anmeldung mit einem Wiederherstellungscode daran erinnern
  function recoveryReminder() {
    let left = null;
    try { left = sessionStorage.getItem('mdn-recovery-left'); sessionStorage.removeItem('mdn-recovery-left'); } catch {}
    if (left === null) return;
    dialog({ title: tx('Mit Wiederherstellungscode angemeldet'), ok: tx('Neues Gerät einrichten'), cancel: tx('Später'),
      text: tx`Dieser Code ist jetzt verbraucht, du hast noch ${+left}. Hast du dein Handy nicht mehr? Richte ein neues Gerät ein – dafür brauchst du noch einen weiteren Wiederherstellungscode. Hast du keinen mehr, kann ein Administrator deine 2FA zurücksetzen.` }).then(ok => { if (ok) totpChange(); });
  }

  // ---------- Anmeldung mit Passwort und SSO einstellen (nur Administratoren) ----------
  // Sind OIDC_…-Variablen gesetzt, bestimmt die Umgebung alles: Die Felder zeigen die Werte nur an.
  async function openSso() {
    let d;
    try { d = await api('GET', '/api/settings/oidc'); } catch (e) { return toast(e.message, true); }
    const v = d.values, locked = d.env.length > 0, dis = locked ? ' disabled' : '';
    // Herkunft eines gesperrten Werts: Variable oder Standard
    const from = k => locked ? ` <small>(${d.env.includes(d.vars[k]) ? esc(d.vars[k]) : tx('Standard')})</small>` : '';
    const text = (k, label, { ph = '', help = '', val = v[k] } = {}) => `<div class="field"><label for="so-${k}">${label}${from(k)}</label>
      <input id="so-${k}" value="${esc(val)}" placeholder="${esc(ph)}" autocomplete="off" autocapitalize="none" spellcheck="false"${locked ? ' readonly' : ''}>${help ? `<div class="help">${help}</div>` : ''}</div>`;
    const check = (k, label, on) => `<label class="pw-check so-check"><input type="checkbox" id="so-${k}"${on ? ' checked' : ''}${dis}> <span>${label}${d.vars[k] ? from(k) : ''}</span></label>`;
    const m = modal({
      title: tx('Anmeldung und SSO'), wide: true,
      body: `<div class="m-err" hidden></div>
        <div class="section-label so-first">${tx('Passwort und Passkey')}</div>
        <div id="so-pw"></div>
        <div class="section-label">SSO</div>
        ${locked ? `<div class="u-warn"><svg><use href="#i-lock"/></svg><div>${tx`<b>Über Umgebungsvariablen eingestellt, hier nur zum Ansehen.</b> Gesetzt: ${d.env.map(x => `<code>${esc(x)}</code>`).join(', ')}.
          Ändern kannst du sie z. B. in der <code>docker-compose.yml</code>. Entfernst du dort alle <code>OIDC_…</code>-Variablen, lässt sich SSO hier einstellen.`}</div></div>` : ''}
        ${d.secretUnreadable ? `<div class="u-warn"><svg><use href="#i-key"/></svg><div>${tx('<b>SSO ist aus:</b> Das gespeicherte Client-Secret passt nicht zum geheimen Schlüssel auf dem Server. Trag dort den bisherigen Schlüssel ein oder gib das Secret hier neu ein.')}</div></div>` : ''}
        ${locked ? '' : `<div class="u-warn" id="so-only"><svg><use href="#i-shield"/></svg><div>${tx('<b>SSO ist der einzige Weg in die App.</b> Stimmt hier etwas nicht, kommt niemand mehr hinein. Dann hilft nur, auf dem Server <code>PASSWORD_LOGIN=true</code> oder die richtigen <code>OIDC_…</code>-Variablen zu setzen.')}</div></div>`}
        ${check('on', tx('<b>Anmeldung per SSO aktiv</b>'), v.on)}
        <div class="section-label">${tx('Anbieter')}</div>
        ${text('issuer', tx('Issuer-URL'), { ph: 'https://auth.example.com/application/o/mdnotes', help: d.linked && !locked ? tx`${d.linked} ${d.linked === 1 ? tx('Konto ist') : tx('Konten sind')} schon mit einem Anbieter verknüpft. Nach einem Wechsel erkennt MD Notes verknüpfte Konten erst wieder, wenn du in der Benutzerverwaltung ihre SSO-Verknüpfung löst und dort eine E-Mail-Adresse steht, die der neue Anbieter bestätigt.` : '' })}
        <div class="row2">
          ${text('clientId', tx('Client-ID'))}
          <div class="field"><label for="so-secret">${tx`Client-Secret${from('clientSecret')}`}</label>
            <input id="so-secret" type="password" autocomplete="new-password" placeholder="${d.hasSecret ? `•••••••• (${locked ? tx('gesetzt') : tx('gespeichert')})` : locked ? tx('nicht gesetzt') : ''}"${locked ? ' readonly' : ''}>
            ${locked ? '' : `<div class="help">${d.hasSecret ? `${tx('Leer lassen, um es zu behalten.')} <button type="button" class="so-link" data-nosecret>${tx('Entfernen')}</button>` : tx('Wird verschlüsselt gespeichert und nie wieder angezeigt.')}</div>`}</div>
        </div>
        <div class="field"><label for="so-redirect">${tx('Redirect-URI <small>(beim Anbieter eintragen)</small>')}</label>
          <div class="so-copy"><input id="so-redirect" value="${esc(d.redirectUri)}" readonly><button class="btn" type="button" data-copyuri>${tx('Kopieren')}</button></div>
          ${d.baseUrl ? '' : `<div class="help">${tx('Abgeleitet von der Adresse, die du gerade benutzt. Setz auf dem Server <code>BASE_URL</code>, damit sie immer gleich ist.')}</div>`}</div>
        ${text('name', tx('Text auf dem Login-Button'), { ph: 'SSO' })}
        <div class="section-label">${tx('Benutzer und Rechte')}</div>
        <div class="row2">
          ${text('allowedGroups', tx('Erlaubte Gruppen'), { val: v.allowedGroups.join(', '), ph: tx('alle'), help: tx('Mit Komma getrennt. Leer: Jeder beim Anbieter darf sich anmelden.') })}
          ${text('adminGroup', tx('Gruppe für Administratoren'), { ph: tx('keine'), help: tx('Wird bei jeder SSO-Anmeldung abgeglichen: Wer nicht in der Gruppe ist, verliert die Rolle.') })}
        </div>
        <div class="field"><label for="so-defaultRole">${tx`Rolle neuer Benutzer${from('defaultRole')}`}</label><select id="so-defaultRole"${dis}>${(v.defaultRole === 'admin' ? ['admin'] : ['editor', 'viewer']).map(r => `<option value="${r}"${r === v.defaultRole ? ' selected' : ''}>${ROLE_LABEL[r]}</option>`).join('')}</select></div>
        ${check('autoCreate', tx('Neue Benutzer beim ersten SSO-Login automatisch anlegen'), v.autoCreate)}
        ${check('autoRedirect', tx('Login-Seite überspringen und direkt zum Anbieter leiten <small>(/login?local zeigt sie trotzdem)</small>'), v.autoRedirect)}
        <details class="so-more"><summary>${tx('Erweitert')}</summary>
          ${text('scopes', 'Scopes', { ph: 'openid profile email' })}
          <div class="row2">${text('usernameClaim', tx('Claim für den Benutzernamen'), { ph: 'preferred_username' })}${text('groupsClaim', tx('Claim mit den Gruppen'), { ph: 'groups', help: tx('Bei Keycloak z. B. <code>realm_access.roles</code>') })}</div>
        </details>`,
      foot: `<span class="so-state" aria-live="polite"></span><button class="btn" data-test>${tx('Verbindung testen')}</button><button class="btn${locked ? ' primary' : ''}" data-cancel>${locked ? tx('Schließen') : tx('Abbrechen')}</button>${locked ? '' : `<button class="btn primary" data-save>${tx('Speichern')}</button>`}`,
    });
    const q = s => m.box.querySelector(s), val = k => q('#so-' + k).value, on = k => q('#so-' + k).checked, say = t => { q('.so-state').textContent = t; };
    const fail = e => { say(''); m.err(e.message); q('.m-body').scrollTop = 0; };
    let noSecret = false, force = false;
    // Passwort-Anmeldung: eigener Schalter, der sofort wirkt – unabhängig vom Formular darunter
    const drawPw = () => {
      const can = d.passwordLogin ? d.enabled && d.ssoProven : true;
      const hint = d.passwordEnv ? tx('Über die Umgebungsvariable <code>PASSWORD_LOGIN</code> eingestellt, hier nur zum Ansehen.')
        : !d.passwordLogin ? tx('Alle melden sich über SSO an. Passwörter und Passkeys gelten nicht.')
        : can ? tx('Benutzer melden sich mit Passwort oder Passkey an. Du kannst das abschalten, dann geht nur noch SSO.')
        : d.enabled ? tx('Abschalten geht, sobald du selbst per SSO als Administrator angemeldet bist. So steht fest, dass danach noch jemand hineinkommt.')
        : tx('Abschalten geht erst, wenn SSO aktiv ist.');
      q('#so-pw').innerHTML = `<div class="tf-status${d.passwordLogin ? '' : ' open'}"><svg><use href="#i-key"/></svg><div><b>${d.passwordLogin ? tx('Erlaubt') : tx('Abgeschaltet – nur SSO')}</b><span>${hint}</span></div>
        ${d.passwordEnv ? '' : `<button class="btn" type="button" data-pwlogin${can ? '' : ' disabled'}>${d.passwordLogin ? tx('Abschalten …') : tx('Wieder erlauben')}</button>`}</div>`;
      const only = q('#so-only'); if (only) only.hidden = d.passwordLogin;
      const b = q('[data-pwlogin]');
      if (b) b.onclick = async () => {
        const allowed = !d.passwordLogin;
        if (!allowed && !(await dialog({ title: tx('Anmeldung mit Passwort abschalten?'), ok: tx('Abschalten'), danger: true,
          text: tx`Danach geht die Anmeldung nur noch über „${v.name}“. Passwörter und Passkeys gelten nicht mehr, und wer so angemeldet ist, wird sofort abgemeldet.`
            + (d.unlinked ? ` ${tx`${d.unlinked === 1 ? tx('Ein aktives Konto ist') : d.unlinked + ` ${tx('aktive Konten sind')}`} noch nicht mit SSO verknüpft. Verknüpft wird beim ersten SSO-Login über die E-Mail-Adresse, die ein Administrator eingetragen hat – ohne sie entsteht ein neues, leeres Konto.`}` : '')
            + ` ${tx('Fällt der Anbieter aus, hilft nur PASSWORD_LOGIN=true auf dem Server.')}` }))) return;
        b.disabled = true; m.err('');
        try {
          const r = await api('PUT', '/api/settings/password', { allowed });
          d.passwordLogin = r.passwordLogin; d.ssoProven = r.ssoProven; d.enabled = r.enabled; d.unlinked = r.unlinked;
          drawPw(); toast(allowed ? tx('Anmeldung mit Passwort ist wieder erlaubt') : tx('Anmeldung mit Passwort ist abgeschaltet')); loadMe().catch(() => {});
        } catch (e) { fail(e); b.disabled = false; }
      };
    };
    drawPw();
    q('[data-cancel]').onclick = m.close;
    q('[data-copyuri]').onclick = async () => toast(await copyText(d.redirectUri) ? tx('Kopiert') : tx('Kopieren nicht möglich'));
    q('[data-test]').onclick = async e => {
      const b = e.currentTarget; b.disabled = true; m.err(''); say(tx('Prüfe …'));
      try { const r = await api('POST', '/api/settings/oidc/test', { issuer: val('issuer') }); say(tx('Anbieter erreichbar')); q('.so-state').title = r.issuer; }
      catch (x) { fail(x); } finally { b.disabled = false; }
    };
    if (locked) return;
    const rm = q('[data-nosecret]');
    if (rm) rm.onclick = () => { noSecret = true; q('#so-secret').placeholder = tx('wird beim Speichern entfernt'); q('#so-secret').value = ''; rm.remove(); };
    const save = q('[data-save]');
    // Nach jeder Änderung wird wieder normal geprüft
    m.box.addEventListener('input', () => { if (force) { force = false; save.textContent = tx('Speichern'); } });
    save.onclick = async () => {
      save.disabled = true; m.err(''); say(tx('Speichert …'));
      try {
        const body = { on: on('on'), clientSecret: val('secret') || (noSecret ? null : ''), autoCreate: on('autoCreate'), autoRedirect: on('autoRedirect'), force };
        for (const k of ['issuer', 'clientId', 'name', 'allowedGroups', 'adminGroup', 'defaultRole', 'scopes', 'usernameClaim', 'groupsClaim']) body[k] = val(k);
        const r = await api('PUT', '/api/settings/oidc', body);
        m.close(); await loadMe();
        toast(r.enabled ? tx('SSO ist aktiv. Teste die Anmeldung am besten gleich in einem privaten Fenster.') : tx('Gespeichert – SSO ist aus'));
      } catch (e) {
        fail(e);
        if (e.status === 422 && d.passwordLogin) { force = true; save.textContent = tx('Trotzdem speichern'); }
      } finally { save.disabled = false; }
    };
  }

  // Bausteine für Einstellungen, bei denen jeder Wert einzeln gesperrt ist, wenn seine Umgebungsvariable gesetzt ist.
  // d: { env: gesperrte Werte, vars: Wert → Variable, values }
  function settingFields(d, prefix) {
    const locked = k => d.env.includes(k), keys = Object.keys(d.vars), all = keys.every(locked);
    const from = k => locked(k) ? ` <small>(${esc(d.vars[k])})</small>` : '';
    const field = (k, label, inner, help) => `<div class="field"><label for="${prefix}-${k}">${label}${from(k)}</label>${inner}${help ? `<div class="help">${help}</div>` : ''}</div>`;
    return {
      locked, keys, all,
      text: (k, label, { help = '', attr = '', ph = '' } = {}) => field(k, label, `<input id="${prefix}-${k}" value="${esc(d.values[k])}" placeholder="${esc(ph)}" autocomplete="off" autocapitalize="none" spellcheck="false" ${attr}${locked(k) ? ' readonly' : ''}>`, help),
      select: (k, label, options, help = '') => field(k, label, `<select id="${prefix}-${k}"${locked(k) ? ' disabled' : ''}>${options.map(([v, t]) => `<option value="${v}"${v === d.values[k] ? ' selected' : ''}>${t}</option>`).join('')}</select>`, help),
      check: (k, label, on, help = '') => `<label class="pw-check so-check"><input type="checkbox" id="${prefix}-${k}"${on ? ' checked' : ''}${locked(k) ? ' disabled' : ''}> <span>${label}${from(k)}${help ? `<small class="gi-help">${help}</small>` : ''}</span></label>`,
      banner: d.env.length ? `<div class="u-warn"><svg><use href="#i-lock"/></svg><div>${tx`<b>${all ? tx('Alles ist') : tx('Einige Werte sind')} über Umgebungsvariablen eingestellt und hier nur zum Ansehen:</b> ${d.env.map(k => `<code>${esc(d.vars[k])}</code>`).join(', ')}. Entfernst du eine Variable, z. B. aus der <code>docker-compose.yml</code>, lässt sich ihr Wert hier ändern.`}</div></div>` : '',
      buttons: `<button class="btn${all ? ' primary' : ''}" data-cancel>${all ? tx('Schließen') : tx('Abbrechen')}</button>${all ? '' : `<button class="btn primary" data-save>${tx('Speichern')}</button>`}`,
    };
  }

  // ---------- Server-Einstellungen (nur Administratoren) ----------
  async function openServer() {
    let d;
    try { d = await api('GET', '/api/settings/general'); } catch (e) { return toast(e.message, true); }
    const f = settingFields(d, 'sv');
    const SOURCE = { env: tx('Umgebungsvariable'), json: 'settings.json', default: tx('Standard') };
    const row = (name, value, source) => `<tr><td><code>${esc(name)}</code></td><td class="sv-val">${esc(value)}</td><td>${source}</td></tr>`;
    const m = modal({
      title: tx('Server-Einstellungen'), wide: true,
      body: `<div class="m-err" hidden></div>${f.banner}
        <div class="section-label${d.env.length ? '' : ' so-first'}">${tx('Adresse')}</div>
        ${f.text('baseUrl', tx('Öffentliche Adresse'), { ph: tx('automatisch'), help: tx('Nötig für SSO, empfohlen für Passkeys, z. B. <code>https://notes.example.com</code>. Beides funktioniert dann nur noch unter dieser Adresse. Leer: Es gilt die gerade benutzte.') })}
        <div class="row2">
          ${f.select('cookieSecure', tx('Anmelde-Cookie nur über HTTPS'), [['auto', tx('Automatisch')], ['true', tx('Immer')], ['false', tx('Nie')]], tx('Automatisch passt fast immer. Bei „Immer“ geht die Anmeldung über http:// nicht mehr. „Nie“ ist über https:// gesperrt.'))}
          ${f.select('trustProxy', tx('Reverse-Proxy meldet die Adresse der Besucher'), [['false', tx('Nein')], ['true', tx('Ja')], ['auto', tx('Nur aus dem eigenen Netz')]], tx('Betrifft die Sperre nach falschen Passwörtern. „Ja“ nur, wenn der Port ausschließlich über den Proxy erreichbar ist.'))}
        </div>
        ${d.viaProxy && d.values.trustProxy === 'false' ? `<div class="u-warn"><svg><use href="#i-shield"/></svg><div>${tx('<b>Diese Seite kommt über einen Reverse-Proxy.</b> Solange hier „Nein“ steht, zählen alle Besucher als eine Adresse: Fünf falsche Passwörter von irgendwem bremsen neue Geräte aller Benutzer. Stell auf „Ja“, wenn der Port nur über den Proxy erreichbar ist.')}</div></div>` : ''}
        <div class="section-label">${tx('Anmeldung')}</div>
        <div class="row2">
          ${f.select('require2fa', tx('Zwei-Faktor-Anmeldung ist Pflicht für'), [['admin', tx('Administratoren')], ['all', tx('Alle')], ['off', tx('Niemanden (nicht empfohlen)')]], tx('Wer sie noch nicht hat, muss sich neu anmelden und richtet sie dabei ein.'))}
          ${f.text('sessionDays', tx('Angemeldet bleiben (Tage)'), { attr: 'type="number" min="1" max="365" step="1"', help: tx('Eine kürzere Dauer gilt auch für laufende Anmeldungen.') })}
        </div>
        <div class="u-warn sv-no2fa" id="sv-no2fa"><svg><use href="#i-shield"/></svg><div>${tx`<b>Nicht empfohlen: Auch Administratoren brauchen dann keinen zweiten Schritt.</b> Ein erratenes oder gestohlenes Passwort reicht für den vollen Zugriff:
          alle gemeinsamen Notizen, alle Benutzer, alle Einstellungen. Besonders gefährlich ist das, wenn MD Notes aus dem Internet erreichbar ist. Bequemer und trotzdem sicher ist ein Passkey.<br>
          Bereits eingerichtete Zwei-Faktor-Anmeldungen bleiben aktiv, bis jemand sie unter „Mein Konto“ selbst entfernt.`}</div></div>
        ${f.text('totpIssuer', tx('Name in Authenticator-App und Passkey'), { attr: 'maxlength="40"', ph: 'MD Notes', help: tx('Gilt für neu eingerichtete Geräte.') })}
        <div class="section-label">${tx('Sprache')}</div>
        ${f.select('serverLang', tx('Sprache des Servers'), [['en', 'English'], ['de', 'Deutsch']], tx('Gilt für das Log und die automatischen Git-Versionen. Die Oberfläche richtet sich nach dem Browser, jeder kann sie unter „Mein Konto“ umstellen.'))}
        <div class="section-label">${tx('Nur auf dem Server änderbar')}</div>
        <p class="tf-text">${tx('Diese Werte lassen sich nur per <b>Umgebungsvariable</b> oder in der <b>settings.json</b> ändern und gelten nach einem Neustart.')}</p>
        <table class="users-table sv-table"><thead><tr><th>${tx('Einstellung')}</th><th>${tx('Wert')}</th><th>${tx('Kommt aus')}</th></tr></thead><tbody>
          ${d.server.map(x => row(x.name, x.value, `${SOURCE[x.source]}${x.source === 'env' ? '' : ` <small>(in settings.json: <code>${esc(x.key)}</code>)</small>`}`)).join('')}
          ${d.docker.map(x => row(x.name, x.value, tx('Umgebungsvariable <small>(nur Docker)</small>'))).join('')}
        </tbody></table>
        <p class="tf-text sv-file">${tx`Datei: <code>${esc(d.file)}</code>`}</p>`,
      foot: `<span class="so-state" aria-live="polite"></span>${f.buttons}`,
    });
    const q = s => m.box.querySelector(s), el = k => q('#sv-' + k), say = t => { q('.so-state').textContent = t; };
    q('[data-cancel]').onclick = m.close;
    const warn2fa = () => { q('#sv-no2fa').hidden = el('require2fa').value !== 'off'; };
    el('require2fa').addEventListener('change', warn2fa); warn2fa();
    const save = q('[data-save]');
    if (!save) return;
    let force = false;
    m.box.addEventListener('input', () => { if (force) { force = false; save.textContent = tx('Speichern'); } });
    save.onclick = async () => {
      const now = { force };
      for (const k of f.keys) if (!f.locked(k)) now[k] = k === 'sessionDays' ? Number(el(k).value) : el(k).value;
      if (now.require2fa === 'off' && d.values.require2fa !== 'off' && !force && !(await dialog({ title: tx('Zwei-Faktor-Pflicht wirklich abschalten?'), ok: tx('Trotzdem abschalten'), cancel: tx('Pflicht behalten'), danger: true,
        text: tx('Das ist nicht empfohlen. Danach kommt man auch in Administrator-Konten allein mit dem Passwort. Wer eines errät oder stiehlt, kann alle gemeinsamen Notizen lesen und löschen, Benutzer anlegen, Passwörter zurücksetzen und Einstellungen ändern.') }))) return;
      save.disabled = true; m.err(''); say(tx('Speichert …'));
      try { await api('PUT', '/api/settings/general', now); m.close(); toast(tx('Gespeichert')); loadMe().catch(() => {}); }
      catch (e) {
        say(''); m.err(e.message); q('.m-body').scrollTop = 0;
        if (e.status === 422) { force = true; save.textContent = tx('Trotzdem speichern'); }
      } finally { save.disabled = false; }
    };
  }

  // ---------- Git-Einstellungen (nur Administratoren) ----------
  async function openGit() {
    let d;
    try { d = await api('GET', '/api/settings/git'); } catch (e) { return toast(e.message, true); }
    const v = d.values, { locked, keys, text, check, banner, buttons } = settingFields(d, 'gi');
    const status = d.error ? ['open', tx('Nicht aktiv'), esc(d.error)] : !d.enabled ? ['open', tx('Aus'), tx('Änderungen werden nicht versioniert. Vorhandene Versionen bleiben erhalten.')]
      : ['', tx('Aktiv'), tx`Jede Änderung wird automatisch als Version gespeichert.${d.values.push ? (d.pushError ? ` ${tx('<b>Die letzte Übertragung ist fehlgeschlagen.</b>')}` : ` ${tx('Übertragung ist eingeschaltet.')}`) : ''}`];
    const m = modal({
      title: tx('Versionierung (Git)'), wide: true,
      body: `<div class="m-err" hidden></div>
        ${banner}
        <div class="tf-status ${status[0]}"><svg><use href="#i-history"/></svg><div><b>${status[1]}</b><span>${status[2]}</span></div></div>
        <div class="section-label">${tx('Automatische Versionen')}</div>
        ${check('mode', tx('<b>Notizen mit Git versionieren</b>'), v.mode !== 'off')}
        ${check('private', tx('Private Notizen mitversionieren'), v.private, v.private && d.enabled && !d.privateVersioned ? tx('Zurzeit ausgeschlossen, weil <code>.private/</code> von Hand in der <code>.gitignore</code> steht.') : tx('Ausgeschaltet haben private Notizen keinen Verlauf. Bereits gespeicherte Versionen bleiben im Repository.'))}
        <div class="row2">
          ${text('delay', tx('Wartezeit in Sekunden'), { attr: `type="number" min="5" max="${d.maxDelay}" step="1"`, help: tx('So lange ohne Änderung, dann entsteht eine Version. Spätestens nach 5 Minuten.') })}
          <div></div>
          ${text('name', tx('Name für automatische Commits'))}${text('email', tx('E-Mail für automatische Commits'))}
        </div>
        <div class="help gi-note">${tx('Änderungen von Benutzern tragen immer deren eigenen Namen.')}</div>
        <div class="section-label">${tx('Übertragung (Push)')}</div>
        ${check('push', tx('Nach jeder Version an ein entferntes Repository übertragen'), v.push)}
        <div class="u-warn" id="gi-privwarn"><svg><use href="#i-lock"/></svg><div></div></div>
        <div class="field"><label>${tx('Entferntes Repository')}</label><div class="gi-remote">${d.remote ? `<code>${esc(d.remote)}</code>` : tx('Keins eingetragen. Das geht nur auf dem Server im Notizen-Ordner: <code>git remote add origin …</code>, danach einmal <code>git push -u origin HEAD</code>.')}</div></div>
        ${d.pushError ? `<div class="field"><label>${tx('Letzter Fehler')}</label><pre class="gi-err">${esc(d.pushError)}</pre></div>` : ''}`,
      foot: `<span class="so-state" aria-live="polite"></span>${d.enabled ? `<button class="btn" data-test>${tx('Übertragung testen')}</button>` : ''}${buttons}`,
    });
    const q = s => m.box.querySelector(s), el = k => q('#gi-' + k), say = t => { q('.so-state').textContent = t; };
    const fail = e => { say(''); m.err(e.message); q('.m-body').scrollTop = 0; };
    // Vor dem Einschalten der Übertragung sagen, was von privaten Notizen mitgeht
    const warn = () => {
      const now = el('private').checked;
      q('#gi-privwarn').hidden = !(el('push').checked && el('mode').checked && (now || d.privateHistory));
      q('#gi-privwarn > div').innerHTML = (now ? tx('<b>Auch private Notizen aller Benutzer werden übertragen.</b> Schalte oben „Private Notizen mitversionieren“ aus, wenn das nicht gewollt ist.')
        : tx('<b>Im Verlauf stehen noch ältere Versionen privater Notizen, und die werden mit übertragen.</b> Neue kommen nicht mehr dazu.'))
        + ` ${tx('Wer das entfernte Repository lesen darf, kann sie dort lesen.')}` + (d.privateHistory ? ` ${tx('Ganz vermeiden lässt sich das nur mit einem neuen Repository ohne den bisherigen Verlauf.')}` : '');
    };
    m.box.addEventListener('change', warn); warn();
    q('[data-cancel]').onclick = m.close;
    const t = q('[data-test]');
    if (t) t.onclick = async () => {
      t.disabled = true; m.err(''); say(tx('Prüfe …'));
      try { await api('POST', '/api/settings/git/test', {}); say(tx('Übertragung möglich')); } catch (e) { fail(e); } finally { t.disabled = false; }
    };
    const save = q('[data-save]');
    if (save) save.onclick = async () => {
      const now = { mode: el('mode').checked ? 'auto' : 'off', private: el('private').checked, push: el('push').checked, delay: Number(el('delay').value), name: el('name').value, email: el('email').value };
      for (const k of keys) if (locked(k)) delete now[k];
      save.disabled = true; m.err(''); say(tx('Speichert …'));
      try {
        const r = await api('PUT', '/api/settings/git', now);
        m.close(); toast(r.error || (r.enabled ? tx('Gespeichert – Versionierung ist aktiv') : tx('Gespeichert – Versionierung ist aus')), !!r.error);
        checkGit(); refreshTree();
      } catch (e) { fail(e); } finally { save.disabled = false; }
    };
  }

  async function openUsers() {
    const m = modal({ title: tx('Benutzerverwaltung'), wide: true, body: `<div class="h-empty">${tx('Lädt…')}</div>`,
      foot: `<button class="btn primary" data-add>${tx('＋ Benutzer anlegen')}</button>` });
    m.box.querySelector('[data-add]').onclick = () => userForm(null, () => openUsers());
    let data;
    try { data = await api('GET', '/api/users'); } catch (e) { m.box.querySelector('.m-body').innerHTML = `<div class="m-err">${esc(e.message)}</div>`; return; }
    const rows = data.users.sort((a, b) => a.username.localeCompare(b.username, LOC)).map(u => `
      <tr data-id="${u.id}" class="${u.disabled ? 'off' : ''}">
        <td><div class="u-name">${avatarHtml(u)}<div><b>${esc(u.name)}${u.id === state.user.id ? ` <span class="badge">${tx('Du')}</span>` : ''}</b><span>${esc(u.username)}${u.email ? ' · ' + esc(u.email) : ''}</span></div></div></td>
        <td><select class="u-role" data-role ${u.id === state.user.id ? tx('disabled title="Die eigene Rolle kannst du nicht ändern"') : ''}>
          ${data.roles.map(r => `<option value="${r}" ${r === u.role ? 'selected' : ''}>${ROLE_LABEL[r]}</option>`).join('')}</select></td>
        <td><div class="u-badges">${u.sso ? `<span class="badge sso"><svg><use href="#i-shield"/></svg>${esc(data.oidc?.name || 'SSO')}</span>` : ''}${u.hasPassword ? `<span class="badge"><svg><use href="#i-key"/></svg>${tx('Passwort')}</span>` + (u.totp ? '<span class="badge ok"><svg><use href="#i-shield"/></svg>2FA</span>' : u.need2fa && !u.passkeys ? `<span class="badge" title="${tx('Wird bei der nächsten Anmeldung mit Passwort eingerichtet')}">${tx('2FA offen')}</span>` : '') : ''}${u.passkeys ? `<span class="badge ok"><svg><use href="#i-passkey"/></svg>${u.passkeys > 1 ? u.passkeys + ' Passkeys' : 'Passkey'}</span>` : ''}${u.disabled ? `<span class="badge off">${tx('deaktiviert')}</span>` : ''}</div></td>
        <td class="u-last">${u.lastLogin ? esc(relTime(u.lastLogin)) : tx('noch nie')}</td>
        <td style="text-align:right"><button class="icon-btn" data-more title="${tx('Aktionen')}"><svg><use href="#i-dots"/></svg></button></td>
      </tr>`).join('');
    m.box.querySelector('.m-body').innerHTML = `
      <p style="margin:0 0 14px;color:var(--text-2);font-size:13px">${tx`<b>Administratoren</b> verwalten Benutzer, <b>Bearbeiter</b> dürfen Notizen anlegen und ändern, <b>Leser</b> dürfen nur lesen.${data.oidc?.adminGroup ? ` ${tx`Mitglieder der Gruppe <code>${esc(data.oidc.adminGroup)}</code> werden beim ${esc(data.oidc.name)}-Login automatisch Administrator.`}` : ''}`}</p>
      ${data.totpUnreadable ? `<div class="u-warn"><svg><use href="#i-shield"/></svg><div>${tx`<b>Der geheime Schlüssel auf dem Server passt nicht zu ${data.totpUnreadable} ${data.totpUnreadable === 1 ? tx('Konto¦Anzahl') : tx('Konten¦Anzahl')}.</b> Codes aus der App funktionieren dort nicht, nur Wiederherstellungscodes. Trag den bisherigen Schlüssel wieder ein. Ist er verloren, setz die 2FA dieser Konten zurück.`}</div></div>` : ''}
      <table class="users-table"><thead><tr><th>${tx('Benutzer')}</th><th>${tx('Rolle')}</th><th>${tx('Anmeldung')}</th><th>${tx('Zuletzt aktiv')}</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
    const byId = id => data.users.find(u => u.id === id);
    m.box.querySelectorAll('[data-role]').forEach(sel => sel.onchange = async () => {
      const id = sel.closest('tr').dataset.id;
      try { await api('PATCH', '/api/users/' + id, { role: sel.value }); toast(tx('Rolle geändert')); }
      catch (e) { toast(e.message, true); sel.value = byId(id).role; }
    });
    m.box.querySelectorAll('[data-more]').forEach(btn => btn.onclick = () => {
      const u = byId(btn.closest('tr').dataset.id);
      const r = btn.getBoundingClientRect();
      const items = [
        { icon: 'i-rename', label: tx('Bearbeiten'), action: () => userForm(u, () => openUsers()) },
      ];
      // Konto ohne Passwort: neues Passwort und Passkeys entfernen gehören zusammen, sonst käme man mit dem Passwort allein nicht hinein
      const onlyKeys = !u.hasPassword && u.passkeys > 0;
      if (!onlyKeys) items.push({ icon: 'i-key', label: u.hasPassword ? tx('Passwort zurücksetzen') : tx('Passwort vergeben'), action: () => setUserPassword(u) });
      else if (u.id !== state.user.id) items.push({ icon: 'i-key', label: tx('Zugang zurücksetzen'), action: async () => {
        const pw = await dialog({ title: tx('Zugang zurücksetzen?'), text: tx`„${u.name}“ meldet sich nur mit Passkey an. Alle Passkeys werden entfernt, und es gilt das Passwort, das du hier vergibst (mindestens 8 Zeichen). Mach das nur, wenn du sicher bist, dass die Anfrage wirklich von dieser Person kommt.`, value: '', ok: tx('Zurücksetzen'), danger: true, type: 'password' });
        if (pw) patchUser(u, { password: pw, reset2fa: true }, tx('Zugang zurückgesetzt'));
      } });
      if ((u.totp || u.passkeys) && !onlyKeys && u.id !== state.user.id) items.push({ icon: 'i-shield', label: tx('2FA zurücksetzen'), action: async () => {
        const ok = await dialog({ title: tx('2FA zurücksetzen?'), text: tx`„${u.name}“ wird überall abgemeldet. Authenticator-App, Passkeys und Wiederherstellungscodes werden entfernt. ${u.need2fa ? tx('Beim nächsten Login wird die Zwei-Faktor-Anmeldung neu eingerichtet, bis dahin') : tx('Danach')} schützt nur das Passwort das Konto. Mach das nur, wenn du sicher bist, dass die Anfrage wirklich von dieser Person kommt.`, ok: tx('Zurücksetzen'), danger: true });
        if (ok) patchUser(u, { reset2fa: true }, tx('2FA zurückgesetzt'));
      } });
      if (u.sso) items.push({ icon: 'i-shield', label: tx('SSO-Verknüpfung lösen'), action: () => patchUser(u, { unlinkSso: true }, tx('SSO-Verknüpfung gelöst')) });
      if (u.id !== state.user.id) {
        items.push(u.disabled
          ? { icon: 'i-user', label: tx('Aktivieren'), action: () => patchUser(u, { disabled: false }, tx('Aktiviert')) }
          : { icon: 'i-user', label: tx('Deaktivieren'), action: () => patchUser(u, { disabled: true }, tx('Deaktiviert und abgemeldet')) });
        items.push('-', { icon: 'i-trash', label: tx('Löschen'), danger: true, action: async () => {
          const ok = await dialog({ title: tx('Benutzer löschen?'), text: tx`„${u.name}“ (${u.username}) wird gelöscht und sofort abgemeldet. Seine privaten Notizen werden dabei endgültig gelöscht – das lässt sich nicht rückgängig machen. Gemeinsame Notizen bleiben erhalten.`, ok: tx('Endgültig löschen'), danger: true });
          if (!ok) return;
          try {
            const r = await api('DELETE', '/api/users/' + u.id);
            toast(r.privateError ? tx('Benutzer gelöscht – seine privaten Notizen konnten aber nicht entfernt werden (siehe Server-Log).') : tx('Benutzer und seine privaten Notizen gelöscht'), !!r.privateError);
            openUsers();
          } catch (e) { toast(e.message, true); }
        } });
      }
      showMenu(r.right - 220, r.bottom + 4, items);
    });
  }
  async function patchUser(u, body, msg) {
    try { await api('PATCH', '/api/users/' + u.id, body); toast(msg); openUsers(); if (u.id === state.user.id) loadMe(); }
    catch (e) { toast(e.message, true); }
  }
  async function setUserPassword(u) {
    const pw = await dialog({ title: tx('Neues Passwort'), text: tx`Für „${u.name}“. Mindestens 8 Zeichen. Bestehende Anmeldungen werden beendet.`, value: '', ok: tx('Speichern'), type: 'password' });
    if (pw) patchUser(u, { password: pw }, tx('Passwort gesetzt'));
  }

  function userForm(u, done) {
    const sso = state.auth.oidc;
    const m = modal({
      title: u ? tx('Benutzer bearbeiten') : tx('Benutzer anlegen'),
      body: `<div class="m-err" hidden></div>
        <div class="row2">
          <div class="field"><label>${tx('Benutzername')}</label><input id="uUser" value="${esc(u?.username || '')}" autocapitalize="none" spellcheck="false"></div>
          <div class="field"><label>${tx('Anzeigename')}</label><input id="uName" value="${esc(u?.name || '')}"></div>
        </div>
        <div class="row2">
          <div class="field"><label>${tx('E-Mail')}</label><input id="uEmail" type="email" value="${esc(u?.email || '')}">
            ${sso && !u ? `<div class="help">${tx`Meldet sich die Person per ${esc(sso.name)} mit dieser (bestätigten) E-Mail an, wird das Konto automatisch verknüpft.`}</div>` : ''}</div>
          <div class="field"><label>${tx('Rolle')}</label><select id="uRole">${['editor', 'viewer', 'admin'].map(r => `<option value="${r}" ${(u?.role || 'editor') === r ? 'selected' : ''}>${ROLE_LABEL[r]}</option>`).join('')}</select></div>
        </div>
        ${u ? '' : `<div class="field"><label>${tx`Passwort${sso ? ` ${tx('(optional, wenn nur')} ` + esc(sso.name) + ` ${tx('genutzt wird)')}` : ''}`}</label><input id="uPass" type="password" autocomplete="new-password" placeholder="${tx('mind. 8 Zeichen')}"><div class="help">${state.auth.require2fa === 'all' ? tx('Beim ersten Login richtet die Person ihre Zwei-Faktor-Anmeldung ein.') : state.auth.require2fa === 'off' ? tx('Die Zwei-Faktor-Anmeldung ist für alle freiwillig, auch für Administratoren.') : tx('Administratoren richten beim ersten Login eine Zwei-Faktor-Anmeldung ein, für andere ist sie freiwillig.')}</div></div>`}`,
      foot: `<button class="btn" data-cancel>${tx('Abbrechen')}</button><button class="btn primary" data-save>${u ? tx('Speichern') : tx('Anlegen')}</button>`,
    });
    if (u && u.id === state.user.id) $('#uRole').disabled = true;
    m.box.querySelector('[data-cancel]').onclick = () => { m.close(); done(); };
    m.box.querySelector('[data-save]').onclick = async () => {
      const body = { username: $('#uUser').value.trim(), name: $('#uName').value.trim(), email: $('#uEmail').value.trim() };
      if (!(u && u.id === state.user.id)) body.role = $('#uRole').value;
      try {
        if (u) await api('PATCH', '/api/users/' + u.id, body);
        else await api('POST', '/api/users', { ...body, password: $('#uPass').value });
        m.close(); toast(u ? tx('Gespeichert') : tx('Benutzer angelegt')); done();
        if (u && u.id === state.user.id) loadMe();
      } catch (e) { m.err(e.message); }
    };
  }

  // ---------- Start ----------
  (async () => {
    try { await loadMe(); } catch { return; }
    setView('preview');
    $('#app').classList.add('no-file');
    $('#workspace').classList.add('no-file');
    checkGit();
    applyPanel();
    await refreshTree();
    const fromHash = safeDecode(location.hash.slice(2));
    if (fromHash && state.files.some(f => f.path === fromHash)) openFile(fromHash);
    else showEmpty();
    recoveryReminder();
  })();
})();
