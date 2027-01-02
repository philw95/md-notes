/* MD Notes – frontend */
(() => {
  'use strict';

  // Texts are written in English in the code: tx() returns them in the language of the browser or account (see i18n.js)
  const { tx, locale: LOC } = window.MDN_I18N;

  // ---------- Small helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Put the cursor into a new window – but never take it away from a field someone is already typing in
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
  const safeDecode = s => { try { return decodeURIComponent(s); } catch { return s; } };   // don't treat “%zz” and the like as an error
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
      throw new Error(tx('Please sign in'));
    }
    // Sensitive change: confirm first, then send the same request again
    if (res.status === 403 && data && data.confirm && !again) {
      if (!(await askSudo())) throw new Error(tx('Not confirmed – nothing was changed.'));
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
  // choice: optional selection above the input field – { options: [{ id, label, icon }], value, text: id => hint text }
  // list: optional drop-down menu below it – { label, options: [{ id, label }], value }
  // With choice or list, the dialog returns { value, choice, list } instead of just the text.
  function dialog({ title, text = '', value, ok = 'OK', danger = false, cancel = tx('Cancel'), select, type = 'text', choice = null, list = null }) {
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
      const li = $('#dialogList'), sel = li.querySelector('select');
      li.hidden = !list;
      sel.innerHTML = list ? list.options.map(o => `<option value="${esc(o.id)}"${o.id === list.value ? ' selected' : ''}>${esc(o.label)}</option>`).join('') : '';
      li.querySelector('span').textContent = list ? list.label : '';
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
      form.onsubmit = e => { e.preventDefault(); const v = !hasInput || (type === 'password' ? input.value : input.value.trim()); done(choice || list ? (v ? { value: v, choice: picked, list: sel.value } : null) : v); };
      $('#dialogCancel').onclick = () => done(null);
      ov.onmousedown = e => { if (e.target === ov) done(null); };
    });
  }

  // ---------- Context menu ----------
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
    if (opt.alignRight) x -= r.width;          // right edge at the button
    if (opt.above) y -= r.height;              // open upwards (e.g. from the status bar)
    m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
  }
  function hideMenu() { $('#menu').hidden = true; }
  document.addEventListener('mousedown', e => { if (!e.target.closest('#menu')) hideMenu(); });
  // Clicks in the menu don't take the focus away from the editor (e.g. an open live paragraph)
  $('#menu').addEventListener('mousedown', e => e.preventDefault());

  // ---------- State ----------
  const state = {
    tree: [],
    files: [],          // flat list of all files
    favorites: [],      // paths of the own favourites
    current: null,      // { path, mtime }
    page: 'home',       // without an open note: 'home' or 'tasks'
    dirty: false,
    saving: false,
    loading: false,
    view: 'preview',
    editView: ['live', 'edit', 'split'].includes(store.get('editView', 'live')) ? store.get('editView', 'live') : 'live',
    open: new Set(store.get('openFolders', [])),
    user: null,
  };
  const canWrite = () => state.user && state.user.role !== 'viewer';
  // Private notes are stored under .private/<user ID>/ – displayed as “Private”
  const PRIV_RE = /^\.private\/[^/]+(?=\/|$)/;
  const isPrivate = p => PRIV_RE.test(p || '');
  const displayPath = p => (p || '').replace(PRIV_RE, tx('Private'));
  const displayDir = p => displayPath(dirname(p)) || tx('Main folder');

  // ---------- Emoji codes (GitHub list) ----------
  const EMOJI_LIST = (window.MDN_EMOJI || []).map(([names, emoji, kw]) => ({ names, emoji, kw }));
  const EMOJI_MAP = new Map();
  for (const e of EMOJI_LIST) for (const n of e.names) EMOJI_MAP.set(n, e.emoji);
  const EMOJI_POPULAR = ['+1', 'smile', 'joy', 'heart', 'tada', 'rocket', 'fire', 'white_check_mark', 'x', 'warning', 'bulb', 'eyes', 'thinking', 'star', 'pushpin', 'memo'];
  // Suggest frequently used ones first
  const EMOJI_RANK = new Map(['+1', '-1', 'heart', 'smile', 'grinning', 'joy', 'laughing', 'wink', 'blush', 'heart_eyes', 'sob', 'cry', 'thinking', 'tada', 'rocket', 'fire', 'sparkles', 'star', 'white_check_mark', 'heavy_check_mark', 'x', 'warning', 'bulb', 'eyes', 'pray', 'clap', 'muscle', 'wave', 'ok_hand', 'raised_hands', 'point_right', 'pushpin', 'memo', 'calendar', 'books', 'book', 'bug', 'wrench', 'hammer', 'gear', 'lock', 'key', 'link', 'mag', 'bell', 'zap', 'sunny', 'coffee', 'beer', 'pizza', 'house', 'computer', 'phone', 'email', 'moneybag', 'chart_with_upwards_trend', 'hourglass', 'alarm_clock', 'question', 'exclamation', 'construction', 'stop_sign', 'green_heart', 'blue_heart', 'broken_heart', 'smiley', 'sunglasses', 'stuck_out_tongue', 'rofl', 'slightly_smiling_face', 'upside_down_face', 'confused', 'scream', 'rage', 'see_no_evil', 'hugs', 'party_popper', 'rainbow', 'snowflake', 'christmas_tree', 'gift', 'checkered_flag', 'trophy', 'medal_sports', 'dart', 'brain', 'robot', 'ghost', 'skull', 'poop', 'unicorn', 'dog', 'cat', 'heavy_plus_sign', 'arrow_right', 'arrow_up', 'arrow_down', 'recycle', 'new', 'information_source'].map((n, i) => [n, i]));

  // ---------- Editor ----------
  CodeMirror.defineMode('mdnotes', (config) => {
    const base = CodeMirror.getMode(config, { name: 'yaml-frontmatter', base: { name: 'gfm', highlightFormatting: true, fencedCodeBlockHighlighting: true, taskLists: true, strikethrough: true, emoji: false } });
    return CodeMirror.overlayMode(base, {
      startState: () => ({ c: false, m: false, f: null }),
      copyState: s => ({ c: s.c, m: s.m, f: s.f }),
      token(stream, st) {
        // Don't colour code blocks (``` / ~~~) and `inline code`
        if (stream.sol()) {
          const fm = stream.match(/^\s{0,3}(`{3,}|~{3,})/, false);
          if (fm && (!st.f || fm[1][0] === st.f[0] && fm[1].length >= st.f.length)) { st.f = st.f ? null : fm[1]; stream.skipToEnd(); return null; }
        }
        if (st.f) { stream.skipToEnd(); return null; }
        if (st.m) {   // $$ formula block with several lines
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

  // ---------- Folding as in VS Code: headings, code blocks, front matter, quotes/callouts ----------
  const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/, HEAD_RE = /^\s{0,3}(#{1,6})(\s|$)/;
  // Which lines are inside a code block? Calculated once per text state instead of anew for every line (important for long notes)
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
    // Front matter
    if (start.line === 0 && first === '---') { for (let i = 1; i < n; i++) if (L(i) === '---' || L(i) === '...') return range(0, i); return; }
    // is the line inside a code block? (then only its beginning can be folded)
    const f = first.match(FENCE_RE);
    if (!f && !HEAD_RE.test(first) && !/^\s{0,3}>/.test(first)) return;   // most lines can't be folded
    const inFence = fencedLines(ed)[start.line];
    if (f && !inFence) { for (let i = start.line + 1; i < n; i++) { const g = L(i).match(FENCE_RE); if (g && g[1][0] === f[1][0] && g[1].length >= f[1].length) return range(start.line, i); } return; }
    if (inFence) return;
    // Heading: up to the next heading of the same or a higher level
    const h = first.match(HEAD_RE);
    if (h) {
      const lvl = h[1].length; let end = n - 1, fence = null;
      for (let i = start.line + 1; i < n; i++) {
        const t = L(i), g = t.match(FENCE_RE);
        if (g) { fence = fence ? (g[1][0] === fence ? null : fence) : g[1][0]; continue; }
        const m = !fence && t.match(HEAD_RE);
        if (m && m[1].length <= lvl) { end = i - 1; break; }
      }
      while (end > start.line && !L(end).trim()) end--;   // keep empty lines at the end visible
      return range(start.line, end);
    }
    // Quote / callout: consecutive “>” lines
    if (/^\s{0,3}>/.test(first) && !(start.line > 0 && /^\s{0,3}>/.test(L(start.line - 1)))) {
      let end = start.line; while (end + 1 < n && /^\s{0,3}>/.test(L(end + 1))) end++;
      return range(start.line, end);
    }
  });
  const foldWidget = () => { const w = document.createElement('span'); w.className = 'cm-fold-dots'; w.textContent = '⋯'; w.title = tx('Expand'); return w; };

  const cm = CodeMirror.fromTextArea($('#editor'), {
    foldOptions: { rangeFinder: CodeMirror.fold.mdnotes, widget: foldWidget, minFoldSize: 1, scanUp: false },
    gutters: ['CodeMirror-linenumbers', 'CodeMirror-foldgutter', 'cm-gap'],   // cm-gap: room between the dividing line and the text
    mode: 'mdnotes',
    lineWrapping: true,
    autoCloseBrackets: { pairs: '()[]{}``**', explode: '' },
    placeholder: tx('Start writing…'),
    indentUnit: 4, tabSize: 4, indentWithTabs: false,
    viewportMargin: 50,
    historyEventDelay: 1000,
    spellcheck: true, inputStyle: 'contenteditable',
    extraKeys: {
      Enter: c => enterKey(c),
      Tab: c => tabKey(c, 1),
      'Shift-Tab': c => tabKey(c, -1),
      'Ctrl-B': () => cmd.bold(), 'Cmd-B': () => cmd.bold(),
      'Ctrl-I': () => cmd.italic(), 'Cmd-I': () => cmd.italic(),
      'Ctrl-L': () => cmd.link(), 'Cmd-L': () => cmd.link(),
      // Run undo only after the current editor action (see undoSoon)
      'Ctrl-Z': () => undoSoon(), 'Cmd-Z': () => undoSoon(),
      'Ctrl-Y': () => redoSoon(), 'Shift-Ctrl-Z': () => redoSoon(), 'Shift-Cmd-Z': () => redoSoon(),
      // as in VS Code: Ctrl+Shift+[ folds, Ctrl+Shift+] unfolds
      'Shift-Ctrl-[': c => c.foldCode(c.getCursor(), null, 'fold'), 'Shift-Cmd-[': c => c.foldCode(c.getCursor(), null, 'fold'),
      'Shift-Ctrl-]': c => c.foldCode(c.getCursor(), null, 'unfold'), 'Shift-Cmd-]': c => c.foldCode(c.getCursor(), null, 'unfold'),
    },
  });
  cm.on('change', () => { const c = fenceCache.get(cm.getDoc()); if (c) c.dirty = true; });
  cm.on('fold', () => requestAnimationFrame(() => typeof updatePageArea === 'function' && updatePageArea()));
  cm.on('unfold', () => requestAnimationFrame(() => typeof updatePageArea === 'function' && updatePageArea()));

  // ---------- Tab, Shift+Tab and Enter: lists and code ----------
  // Width on the screen: in Markdown, a tab goes up to the next multiple of 4
  const widthOf = s => { let n = 0; for (const ch of s) n += ch === '\t' ? 4 - n % 4 : 1; return n; };
  // “  2. text” → where it starts (col) and where its text starts (inner). What is to be below it has to be indented as far as inner
  function listItem(text) {
    const m = /^(\s*)([-*+]|\d+[.)])(\s+)/.exec(text);
    if (!m) return null;
    const col = widthOf(m[1]), marker = col + m[2].length, inner = widthOf(m[0]);
    return { ws: m[1], col, inner: inner - marker > 4 ? marker + 1 : inner, num: parseInt(m[2], 10) };   // num: NaN without a number
  }
  // Items above a line, the nearest first, up to the first one that starts at column max or further left
  function itemsAbove(c, line, max) {
    const out = [];
    let text = false;   // text at the start of a line still belongs to an item right above it, but not after an empty line
    for (let i = line - 1; i >= 0; i--) {
      const t = c.getLine(i), it = listItem(t);
      if (it) { out.push(it); text = false; if (it.col <= max) break; }
      else if (!t.trim()) { if (text) break; }
      else if (/^(#{1,6}\s|```|~~~)/.test(t)) break;
      else if (!/^\s/.test(t)) text = true;
    }
    return out;
  }
  const setNumber = (c, line, num) => { const m = /^(\s*)(\d+)/.exec(c.getLine(line)); if (m && +m[2] !== num) c.replaceRange(String(num), { line, ch: m[1].length }, { line, ch: m[0].length }, '+input'); };
  // Numbers of the items that follow in column col, as long as they go on counting from “from”
  function renumber(c, line, col, from, add) {
    for (; line < c.lineCount(); line++) {
      const t = c.getLine(line), it = listItem(t);
      if (!t.trim() || (it ? it.col : widthOf(/^\s*/.exec(t)[0])) > col) continue;
      if (!it || it.col < col || it.num !== from++) return;
      setNumber(c, line, it.num + add);
    }
  }
  // Makes list items part of the item above them (dir 1) or moves them out of it (-1). Returns false if the first line isn't an item
  function listIndent(c, dir, first, last) {
    const it = listItem(c.getLine(first));
    if (!it) return false;
    if (dir < 0 && !it.col) return true;
    const above = itemsAbove(c, first, dir > 0 ? it.col : it.col - 1), used = [it, ...above].map(x => x.ws).join('');
    const tabs = used ? used.includes('\t') : tabUnit() === '\t';   // like the items that are already there
    let next = above[above.length - 1], ws, num = 1, count = true;
    if (next && (next.col > it.col || (dir > 0 && it.col >= next.inner))) next = null;
    if (dir > 0 && next) {
      // Below the item before it. If that one already has others below it, exactly as far as those. Otherwise a tab or four spaces:
      // enough for every kind of list up to 99. (Two spaces are only enough for “- ”, three up to 9.)
      const child = above[above.length - 2];
      if (child && child.col >= next.inner) ws = child.ws;
      else if (tabs) { ws = next.ws; do ws += '\t'; while (widthOf(ws) < next.inner); }
      else ws = next.ws + ' '.repeat(Math.max(4, next.inner - next.col));
      const before = above.find(x => x.col === widthOf(ws));
      if (before?.num >= 0) num = before.num + 1;
    } else if (next) { ws = next.ws; if (next.num >= 0) num = next.num + 1; }
    else if (dir > 0) return true;   // there is nothing it could belong to. Further to the right, it would be code or part of the text above
    else { ws = it.ws.replace(/\t$| {1,4}$/, ''); count = false; }
    c.operation(() => {
      let n = 0, old = it.num;
      for (let i = first; i <= last; i++) {
        const t = c.getLine(i), x = listItem(t), lead = /^\s*/.exec(t)[0];
        if (!t.trim()) continue;
        const now = lead.startsWith(it.ws) ? ws + lead.slice(it.ws.length) : dir > 0 ? ws : '';
        c.replaceRange(now, { line: i, ch: 0 }, { line: i, ch: lead.length }, '+input');
        if (count && x && x.col === it.col && x.num >= 0) { old = x.num; setNumber(c, i, num + n++); }
      }
      if (!n) return;
      // The others keep counting without a gap
      if (dir > 0) renumber(c, last + 1, it.col, old + 1, -n);
      else { renumber(c, last + 1, it.col, old + 1, -old); renumber(c, last + 1, widthOf(ws), num, n); }
    });
    return true;
  }
  const inFence = (c, line) => !!fencedLines(c)[line] && !FENCE_RE.test(c.getLine(line));
  // What the Tab key writes: a real tab (default) or four spaces, see setTabKey
  const tabUnit = () => (document.documentElement.dataset.tabkey === 'spaces' ? '    ' : '\t');
  // Front matter at the start of the note. A “---” without a second one is only a divider
  const FM_END = /^(?:---|\.\.\.)\s*$/;
  function inFrontMatter(c, line) {
    if (line < 1 || c.getLine(0) !== '---') return false;
    for (let i = 1; i <= line; i++) if (FM_END.test(c.getLine(i))) return false;
    for (let i = line + 1; i < Math.min(c.lineCount(), line + 200); i++) if (FM_END.test(c.getLine(i))) return true;
    return false;
  }
  // In code, what is already used there goes on: tabs, two or four spaces. A Makefile needs tabs, and in YAML (so also in the front matter) they are forbidden
  function codeIndent(c, line) {
    const front = inFrontMatter(c, line), inside = front ? i => i > 0 && i < c.lineCount() && !FM_END.test(c.getLine(i)) : i => inFence(c, i);
    let top = line; while (inside(top) && line - top < 2000) top--;
    const lang = front ? 'yaml' : /^\s*(?:`{3,}|~{3,})\s*([\w+-]*)/.exec(c.getLine(top))?.[1].toLowerCase(), yaml = /^ya?ml$/.test(lang);
    if (/^(make|makefile|mk)$/.test(lang)) return '\t';
    let spaces = 0;
    for (const step of [-1, 1]) for (let i = line; inside(i) && Math.abs(i - line) < 200; i += step) {
      const lead = /^\s*(?=\S)/.exec(c.getLine(i))?.[0] || '';
      if (lead.includes('\t') && !yaml) return '\t';
      if (lead) spaces = lead.length === 2 || spaces === 2 ? 2 : 4;
    }
    return spaces ? ' '.repeat(spaces) : yaml ? '    ' : tabUnit();
  }
  // The editor itself indents, too, e.g. when “}” is typed. It has to do it in the same way
  const followIndent = ed => ed.on('cursorActivity', c => { const { line } = c.getCursor(); c.options.indentWithTabs = inFence(c, line) && codeIndent(c, line) === '\t'; });
  followIndent(cm);
  function tabKey(c, dir) {
    const from = c.getCursor('from'), to = c.getCursor('to'), many = c.somethingSelected();
    const first = from.line, last = many && to.ch === 0 && to.line > first ? to.line - 1 : to.line;   // a line that is only touched doesn't count
    const code = inFence(c, first) || inFrontMatter(c, first), unit = code ? codeIndent(c, first) : tabUnit();
    if (!code && listIndent(c, dir, first, last)) return;
    if (dir > 0 && !many && !(code && listItem(c.getLine(first)))) return c.replaceSelection(unit);
    const back = unit === '  ' ? /^(?:\t| {0,2})/ : /^(?:\t| {0,4})/;
    c.operation(() => {
      for (let i = first; i <= last; i++) {
        const t = c.getLine(i);
        if (dir < 0) c.replaceRange('', { line: i, ch: 0 }, { line: i, ch: back.exec(t)[0].length }, '+input');
        else if (t.trim() || !many) c.replaceRange(unit, { line: i, ch: 0 }, null, '+input');
      }
    });
  }
  function enterKey(c) {
    const p = c.getCursor(), t = c.getLine(p.line), ws = /^\s*/.exec(t)[0].slice(0, p.ch), one = !c.somethingSelected() && c.listSelections().length === 1;
    if (one && inFence(c, p.line)) {
      // The editor knows from the language whether the next line is further in, but not how far lines are indented here
      const unit = codeIndent(c, p.line);
      return c.operation(() => {
        c.execCommand('newlineAndIndent');
        const line = c.getCursor().line, lead = s => /^\s*/.exec(s)[0], above = lead(c.getLine(line - 1)), now = lead(c.getLine(line));
        const diff = widthOf(now) - widthOf(above), want = diff > 0 ? above + unit : diff === 0 ? above : unit === '\t' ? '\t'.repeat(widthOf(now) / 4) : now;
        if (want === now) return;
        c.replaceRange(want, { line, ch: 0 }, { line, ch: now.length }, '+input');
        c.setCursor({ line, ch: want.length });
      });
    }
    // Tabs at the start of a line stay tabs
    if (one && ws.includes('\t') && !listItem(t)) return c.replaceSelection('\n' + ws, null, '+input');
    return c.execCommand('newlineAndIndentContinueMarkdownList');
  }

  // ---------- Text editor: current line and indentation lines ----------
  // Line with the cursor: its number is brighter, and it has a background as long as nothing is selected
  const current = { line: null, back: false };
  function markCurrentLine() {
    const line = cm.getLineHandle(cm.getCursor().line), back = !cm.somethingSelected();
    if (line === current.line && back === current.back) return;
    if (current.line) { cm.removeLineClass(current.line, 'wrap', 'cm-current'); cm.removeLineClass(current.line, 'background', 'cm-current-back'); }
    cm.addLineClass(line, 'wrap', 'cm-current');
    if (back) cm.addLineClass(line, 'background', 'cm-current-back');
    Object.assign(current, { line, back });
  }
  cm.on('cursorActivity', markCurrentLine);
  markCurrentLine();

  // For every line from … to: where the lines start that it belongs to. “- a”, “  - b”, “    - c” → [], [0], [0, 2].
  // Other than lines at fixed distances, this is also right for lists and code with two or three spaces
  function indentGuides(from, to) {
    const lead = t => widthOf(/^\s*/.exec(t)[0]), out = new Map(), above = [];
    let i = from, empty = [];
    for (let n = 0; i > 0 && n < 1000 && /^(\s|$)/.test(cm.getLine(i)); n++) i--;   // back to the last line that isn't indented
    for (; i < cm.lineCount() && (i <= to || (empty.length && i < to + 200)); i++) {
      const t = cm.getLine(i);
      if (!t.trim()) { empty.push(i); continue; }
      const col = lead(t);
      while (above.length && above[above.length - 1] >= col) above.pop();
      for (const e of [...empty, i]) out.set(e, [...above]);   // empty lines belong to what goes on below them
      empty = [];
      above.push(col);
    }
    return out;
  }
  // Width of a text at the start of a line. Code has a font of its own if the editor is formatted
  const fontWidths = new Map(), ruler = document.createElement('canvas').getContext('2d'), codeProbe = document.createElement('div');
  codeProbe.className = 'cm-codeline'; codeProbe.style.cssText = 'position: absolute; visibility: hidden';
  cm.getWrapperElement().append(codeProbe);
  let fonts = {};   // only valid until the next update, the design or the appearance may change
  function startWidth(line, text) {
    const code = !!line.wrapClass?.includes('cm-codeline');
    const font = fonts[code] ??= (c => `${c.fontStyle} ${c.fontWeight} ${c.fontSize} ${c.fontFamily}`)(getComputedStyle(code ? codeProbe : cm.getWrapperElement()));
    const key = font + '\n' + text;
    if (!fontWidths.has(key)) { if (fontWidths.size > 500) fontWidths.clear(); ruler.font = font; fontWidths.set(key, ruler.measureText(text).width); }
    return fontWidths.get(key);
  }
  // Long lines that are wrapped go on below the text of the list item, not at the very left
  cm.on('renderLine', (ed, line, el) => {
    const m = /^\s*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/.exec(line.text)[0];
    if (!m || m === line.text) return;
    const lead = /^\s*/.exec(m)[0], off = Math.round(startWidth(line, ' '.repeat(Math.min(40, widthOf(lead))) + m.slice(lead.length).replace(/\t/g, ' ')));
    el.style.paddingLeft = off + 'px'; el.style.textIndent = -off + 'px';
  });
  const drawn = new WeakMap();   // element of a line → what is drawn there
  // The lines are drawn as a background, so they have no gaps, also if a long line is wrapped. Only the lines that are on the page right now
  function drawGuides() {
    const view = cm.display.view.filter(v => v.text);
    if (!view.length || !cm.getWrapperElement().offsetParent) return;
    const guides = indentGuides(cm.getLineNumber(view[0].line), cm.getLineNumber(view[view.length - 1].line));
    for (const v of view) {
      const cols = guides.get(cm.getLineNumber(v.line)) || [], el = v.text;
      const lines = cols.map(c => `linear-gradient(var(--guide), var(--guide)) ${Math.round(startWidth(v.line, ' '.repeat(c)))}px 0 / 1px 100% no-repeat`).join();
      if ((drawn.get(el) || '') === lines) continue;
      el.style.background = lines; drawn.set(el, lines);
    }
    fonts = {};
  }
  cm.on('update', drawGuides);

  // Selected text shows its spaces as dots and its tabs as arrows, as in VS Code. They are drawn on top of the text and never part of it
  function showWhitespace(ed) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'ws-marks'); svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = '<path class="ws-dots" d=""/><path class="ws-tabs" d=""/>';
    ed.display.lineSpace.append(svg);
    const [dotPath, tabPath] = svg.children, n = x => x.toFixed(1);
    let frame = 0;
    const draw = () => {
      frame = 0;
      let dots = '', tabs = '';
      if (ed.somethingSelected() && svg.isConnected) for (const v of ed.display.view) {   // only the lines that are on the page right now
        if (!v.text) continue;
        const line = ed.getLineNumber(v.line), { text } = v.line, at = ch => ed.charCoords({ line, ch }, 'div');
        for (const range of ed.listSelections()) {
          const from = range.from(), to = range.to();
          if (line < from.line || line > to.line) continue;
          const start = line === from.line ? from.ch : 0, end = line === to.line ? to.ch : text.length;
          for (const m of text.slice(start, end).matchAll(/ +|\t/g)) {
            const ch = start + m.index, len = m[0].length, a = at(ch), y = (a.top + a.bottom) / 2 + 1;
            if (m[0] === '\t') {
              const x = a.left + 2, tip = Math.max(x + 3, Math.min(a.right - 3, x + 14));
              tabs += `M${n(x)} ${n(y)}H${n(tip)}M${n(tip - 3)} ${n(y - 3)}L${n(tip)} ${n(y)}L${n(tip - 3)} ${n(y + 3)}`;
              continue;
            }
            // Several spaces in one row: all of them are equally wide, so the first and the last one are enough
            const b = len > 1 ? at(ch + len - 1) : a, step = len > 1 && b.top === a.top ? (b.left - a.left) / (len - 1) : 0;
            for (let i = 0; i < len; i++) {
              const c = i && !step ? at(ch + i) : a, x = step ? a.left + step * (i + .5) : (c.left + c.right) / 2;
              dots += `M${n(x)} ${n(step ? y : (c.top + c.bottom) / 2 + 1)}h0`;
            }
          }
        }
      }
      if (dotPath.getAttribute('d') !== dots) dotPath.setAttribute('d', dots);
      if (tabPath.getAttribute('d') !== tabs) tabPath.setAttribute('d', tabs);
    };
    const soon = () => { frame ||= requestAnimationFrame(draw); };
    ed.on('cursorActivity', soon); ed.on('update', soon);
  }
  showWhitespace(cm);

  // ---------- Toolbar commands ----------
  // They act on the editor that is currently active: main editor or live block
  let liveEd = null;
  const E = () => liveEd || cm;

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
  // ---------- Suggestions while typing: emoji after “:”, notes and headings after “[[” ----------
  // The window is the same for both. kind: who opened it · items: [{ html, pick }]
  let hint = null; // { kind, ed, from, items, sel, el, keys, foot }
  function closeHint(kind) {
    if (!hint || (kind && hint.kind !== kind)) return;
    hint.ed.removeKeyMap(hint.keys); hint.el.remove(); hint = null;
  }
  function showHint(kind, ed, from, items, foot) {
    if (!items.length) return closeHint(kind);
    if (!hint || hint.ed !== ed || hint.kind !== kind) {
      closeHint();
      const el = document.createElement('div');
      el.className = 'type-hint ' + kind + '-hint';
      el.addEventListener('mousedown', e => { e.preventDefault(); const b = e.target.closest('[data-i]'); if (b) pickHint(+b.dataset.i); });
      document.body.appendChild(el);
      const keys = {
        Up: () => moveHint(-1), Down: () => moveHint(1),
        Enter: () => pickHint(hint.sel), Tab: () => pickHint(hint.sel), Esc: () => closeHint(),
      };
      ed.addKeyMap(keys);
      hint = { kind, ed, el, keys };
    }
    Object.assign(hint, { from, items, foot, sel: 0 });
    drawHint();
  }
  function drawHint() {
    const { ed, el, items, from, foot } = hint;
    el.innerHTML = items.map((x, i) => `<button type="button" data-i="${i}" class="${i === hint.sel ? 'on' : ''}">${x.html}</button>`).join('') + `<div class="eh-foot">${foot}</div>`;
    const p = ed.cursorCoords(from, 'window');
    el.style.left = Math.max(6, Math.min(p.left, innerWidth - el.offsetWidth - 10)) + 'px';
    const below = p.bottom + 6, h = el.offsetHeight;
    el.style.top = (below + h > innerHeight - 8 ? Math.max(6, p.top - h - 6) : below) + 'px';
    el.querySelector('.on').scrollIntoView({ block: 'nearest' });
  }
  function moveHint(d) { hint.sel = (hint.sel + d + hint.items.length) % hint.items.length; drawHint(); }
  function pickHint(i) {
    if (!hint) return;
    const { ed, from, items } = hint;
    closeHint();
    items[i].pick(ed, from);
    ed.focus();
  }
  function emojiHint(ed, force) {
    const c = ed.getCursor(), before = ed.getLine(c.line).slice(0, c.ch);
    const m = (force ? /()(:([a-z0-9_+\-]*))$/ : /(^|[\s(\[>*_~])(:([a-z0-9_+\-]*))$/).exec(before);
    if (!m || (!force && m[3].length < 2) || inCode(ed, c)) return closeHint('emoji');
    showHint('emoji', ed, { line: c.line, ch: c.ch - m[2].length }, emojiMatches(m[3]).map(x => ({
      html: `<span class="eh-e">${x.emoji}</span><span class="eh-n">:${esc(x.name)}:</span>`,
      pick: (ed, from) => ed.replaceRange(x.emoji, from, ed.getCursor(), '+input'),   // the emoji itself – this way every other app can read it too
    })), tx('↑↓ select · Enter insert · Esc close'));
  }
  const inCode = (ed, pos) => /\bcomment\b/.test(ed.getTokenTypeAt(pos) || '');

  // Headings of a text: [{ level, text, link }]. link: what comes after the “#” in a link
  function headingsOf(text) {
    const out = [], lines = text.replace(FM_RE, '').split('\n'), seen = new Set(), above = [];
    let fence = null;
    for (const t of lines) {
      const f = t.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; continue; }
      const m = !fence && t.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/), name = m && headingText(m[2]);
      if (!name) continue;
      const level = m[1].length, plain = name.replace(/[[\]|#]+/g, ' ').replace(/\s+/g, ' ').trim(), slug = headingSlug(plain);   // these characters can't be part of a link
      while (above.length && above[above.length - 1].level >= level) above.pop();
      // The same heading once more: the one above it says which one is meant
      if (slug) out.push({ level, text: name, link: seen.has(slug) && above.length ? above[above.length - 1].plain + '#' + plain : plain });
      seen.add(slug);
      above.push({ level, plain });
    }
    return out;
  }
  let hintNote = null;   // headings of the note that was asked for last: { path, mtime, heads }
  async function headingsIn(file) {
    if (file.path === state.current?.path) return headingsOf(cm.getValue());
    if (hintNote?.path !== file.path || hintNote.mtime !== file.mtime) hintNote = { path: file.path, mtime: file.mtime, heads: headingsOf((await api('GET', '/api/file?path=' + encodeURIComponent(file.path))).content) };
    return hintNote.heads;
  }
  // Notes for “[[text”. Private notes are not suggested in shared ones: others would read their names there
  function noteMatches(q) {
    const here = state.current?.path || '';
    let files = state.files.filter(f => f.md && f.path !== here && !/[[\]|]/.test(stripMd(f.path)) && (!isPrivate(f.path) || isPrivate(here)));
    if (!q) return files.sort((a, b) => b.mtime - a.mtime).slice(0, 8);
    const score = f => { const n = fuzzyScore(q, stripMd(f.name)); return n >= 300 ? n + 100 : fuzzyScore(q, stripMd(displayPath(f.path))); };
    return files.map(f => ({ f, s: score(f) })).filter(x => x.s >= 300)   // only whole words or parts of them, not single letters in the right order
      .sort((a, b) => b.s - a.s || b.f.mtime - a.f.mtime).slice(0, 8).map(x => x.f);
  }
  let noteHintTurn = 0;
  async function noteHint(ed) {
    const turn = ++noteHintTurn, c = ed.getCursor(), line = ed.getLine(c.line), m = /\[\[([^[\]|]*)$/.exec(line.slice(0, c.ch));
    if (!m || ed.somethingSelected() || inCode(ed, c)) return closeHint('note');
    const q = m[1], from = { line: c.line, ch: c.ch - q.length };
    // Replaces what is there up to the “]]” or “|”, and continues after the link
    const pick = text => (ed, from) => {
      const rest = ed.getLine(from.line).slice(ed.getCursor().ch), old = /^[^[\]|]*(?=\]\]|\|)/.exec(rest), closed = old && rest[old[0].length] === ']';
      const to = { line: from.line, ch: ed.getCursor().ch + (old ? old[0].length : 0) };
      ed.replaceRange(text + (old ? '' : ']]'), from, to, '+input');
      ed.setCursor({ line: from.line, ch: from.ch + text.length + (closed || !old ? 2 : 0) });
    };
    const notes = q.startsWith('#') ? [] : noteMatches(q);
    // “[[Note#”: headings of this note, unless the “#” is part of a name
    const hash = q.indexOf('#'), file = hash > 0 ? resolveWiki(q.slice(0, hash)) : hash === 0 ? state.files.find(f => f.path === state.current?.path) : null;
    if (file && !notes.some(f => stripMd(f.name).toLowerCase().startsWith(q.toLowerCase()))) {
      let heads; try { heads = await headingsIn(file); } catch { heads = []; }
      if (turn !== noteHintTurn) return;   // someone went on typing in the meantime
      const words = searchWords(q.slice(hash + 1));
      return showHint('note', ed, from, heads.filter(h => words.every(w => h.text.toLowerCase().includes(w))).slice(0, 50).map(h => ({
        html: `<span class="eh-l">H${h.level}</span><span class="eh-t">${highlight(h.text, q.slice(hash + 1))}</span>`, pick: pick(q.slice(0, hash + 1) + h.link),
      })), tx('↑↓ select · Enter insert · Esc close'));
    }
    showHint('note', ed, from, notes.map(f => {
      const short = stripMd(f.name), dir = displayPath(dirname(f.path));
      return { html: `<svg><use href="#${isPrivate(f.path) ? 'i-lock' : 'i-file'}"/></svg><span class="eh-t">${highlight(short, q)}</span>${dir ? `<span class="eh-d">${esc(dir)}</span>` : ''}`, pick: pick(wikiNameOf(f.path)) };
    }), tx('↑↓ select · Enter insert · # heading · Esc close'));
  }
  // How a link names a note: with the folder if its name alone leads to another one
  const wikiNameOf = path => { const short = stripMd(basename(path)); return resolveWiki(short)?.path === path ? short : stripMd(path); };

  function attachHints(ed) {
    ed.on('inputRead', (c, ch) => { if (ch.origin === '+input' || ch.origin === '*compose') emojiHint(c, false); });
    ed.on('change', (c, ch) => { if (hint?.kind === 'emoji' && hint.ed === c && ch.origin === '+delete') emojiHint(c, false); });
    // The second “[” is added together with the closing brackets, this is not reported as input
    ed.on('changes', (c, list) => { if (c.hasFocus() && list.some(x => ['+input', '*compose', '+delete'].includes(x.origin))) noteHint(c); });
    ed.on('cursorActivity', c => { if (hint && hint.ed === c) { const p = c.getCursor(); if (p.line !== hint.from.line || p.ch < hint.from.ch || (hint.kind === 'note' && /[\]|]/.test(c.getLine(p.line).slice(hint.from.ch, p.ch)))) closeHint(); } });
    ed.on('blur', () => { noteHintTurn++; setTimeout(() => { if (hint && hint.ed === ed && !ed.hasFocus()) closeHint(); }, 120); });
  }
  attachHints(cm);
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
  // Set a fixed heading level (0 = normal text) – for the drop-down menu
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
  // Insert TeX at the cursor – outside a formula automatically in $ … $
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
    const opts = [[0, tx('Normal text')], [1, tx('Heading 1')], [2, tx('Heading 2')], [3, tx('Heading 3')], [4, tx('Heading 4')], [5, tx('Heading 5')], [6, tx('Heading 6')]];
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
    if (el) el.textContent = n ? `${tx('Heading')} ` + n : tx('Heading');
    $('#tbHead')?.classList.toggle('active', !!n);
  }
  const cmd = {
    headmenu: () => openHeadMenu(),
    h1: () => heading(1), h2: () => heading(2), h3: () => heading(3), h4: () => heading(4), h5: () => heading(5), h6: () => heading(6), p: () => setHeading(0),
    bold: () => wrap('**', '**', tx('bold')),
    italic: () => wrap('*', '*', tx('italic')),
    strike: () => wrap('~~', '~~', tx('strikethrough')),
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
      const text = sel || tx('Link text');
      ed.replaceSelection(`[${text}](https://)`);
      const start = c.ch + text.length + 3;
      ed.setSelection({ line: c.line, ch: start }, { line: c.line, ch: start + 8 });
      ed.focus();
    },
    due: async () => {
      const ed = E(), line = ed.getCursor().line, c = ed.cursorCoords(true, 'window');
      const due = await pickDate({ left: c.left, top: c.top, bottom: c.bottom }, MDN_TASKS.dueOf(ed.getLine(line)));
      ed.focus();
      if (due === undefined || !ed.getWrapperElement().isConnected) return;
      const text = ed.getLine(line), m = TASK_RE.exec(text);
      ed.replaceRange(m ? m[1] + MDN_TASKS.withDue(m[2], due, dueFormat()) : MDN_TASKS.withDue(text.replace(/^(\s*)(?:(?:[-*+]|\d+[.)])\s+)?/, '$1- [ ] '), due, dueFormat()), { line, ch: 0 }, { line, ch: text.length }, '+input');
      ed.setCursor({ line, ch: ed.getLine(line).length });
    },
    wikilink: () => {
      const ed = E(), hinted = !ed.somethingSelected() && noteMatches('').length;
      wrap('[[', ']]', hinted ? '' : tx('note'));
      if (hinted) noteHint(ed);
    },
    image: () => openImageDialog(),
    table: () => insertBlock(`${tx('| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |')}\n`, 2, 10),
    codeblock: () => { const ed = E(); const sel = ed.getSelection(); if (sel) { ed.replaceSelection('```\n' + sel + '\n```'); ed.focus(); } else insertBlock('```\n\n```\n', 4); },
    hr: () => insertBlock('---\n\n', 5),
    spoiler: () => {
      const ed = E(), sel = ed.getSelection();
      if (sel) { ed.replaceSelection(`:::spoiler Spoiler\n${sel}\n:::`); ed.focus(); }
      else insertBlock(`${tx(':::spoiler Spoiler\nHidden content\n:::')}\n`, 11, 18);
    },
    comment: () => {
      const who = state.user ? state.user.name : '';
      const head = `<!-- @${who} · ${new Date().toLocaleDateString(LOC, LOC === 'de' ? {} : { dateStyle: 'medium' })}\n`, text = tx('Comment');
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
        { icon: 'i-math', label: tx('Inline formula   $ … $'), action: () => {
          const sel = ed.getSelection();
          if (sel) { ed.replaceSelection('$' + sel + '$'); return ed.focus(); }
          const c = ed.getCursor(); ed.replaceRange('$a^2 + b^2 = c^2$', c);
          ed.setSelection({ line: c.line, ch: c.ch + 1 }, { line: c.line, ch: c.ch + 16 }); ed.focus();
        } },
        { icon: 'i-math', label: tx('Formula block   $$ … $$'), action: () => {
          const sel = ed.getSelection(), body = sel || '\\int_0^1 x^2 \\, dx = \\frac{1}{3}';
          if (sel) { ed.replaceSelection('$$\n' + sel + '\n$$'); return ed.focus(); }
          insertBlock('$$\n' + body + '\n$$\n', 3, 3 + body.length);
        } },
        '-',
        { icon: 'i-math', label: tx('Fraction   \\frac{a}{b}'), action: () => insertTex('\\frac{a}{b}') },
        { icon: 'i-math', label: tx('Root   \\sqrt{x}'), action: () => insertTex('\\sqrt{x}') },
        { icon: 'i-math', label: tx('Sum   \\sum_{i=1}^{n}'), action: () => insertTex('\\sum_{i=1}^{n} i') },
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
      ed.setCursor(ed.getCursor('to')); // don't replace selected text
      ed.replaceSelection(`[^${n}]`);
      const t = cm.getValue();
      const tail = /\n\[\^[^\]]+\]:[^\n]*\n?$/.test(t) ? (t.endsWith('\n') ? '' : '\n') : (t.endsWith('\n\n') ? '' : t.endsWith('\n') ? '\n' : '\n\n');
      cm.replaceRange(`${tx`${tail}[^${n}]: Footnote text`}\n`, cm.posFromIndex(t.length));
      ed.focus();
      toast(tx`Footnote ${n} created – its text is at the end of the note`);
    },
  };
  const DIAGRAMS = {
    [tx('Flowchart')]: tx('flowchart TD\n  A[Start] --> B{Decision?}\n  B -->|Yes| C[Continue]\n  B -->|No| D[Stop]'),
    [tx('Sequence')]: tx('sequenceDiagram\n  participant User\n  participant Server\n  User->>Server: Request\n  Server-->>User: Response'),
    [tx('Project plan (Gantt)')]: tx`gantt\n  title Project plan\n  dateFormat YYYY-MM-DD\n  section Phase 1\n  Planning  :a1, ${new Date().toISOString().slice(0, 10)}, 7d\n  Build     :after a1, 14d`,
    [tx('Timeline')]: tx('timeline\n  title Milestones\n  2025 : Idea\n  2026 : Launch : First version'),
    [tx('Mind map')]: tx('mindmap\n  root((Topic))\n    Idea A\n      Detail\n    Idea B'),
    [tx('Pie chart')]: tx('pie title Distribution\n  "A" : 45\n  "B" : 30\n  "C" : 25'),
    [tx('States')]: tx('stateDiagram-v2\n  [*] --> Draft\n  Draft --> Review\n  Review --> Done\n  Done --> [*]'),
    [tx('Database (ER)')]: tx('erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  ORDER ||--|{ ITEM : contains'),
  };
  const CALLOUT_MENU = {
    NOTE: [tx('Note'), 'ci-note'], TIP: [tx('Tip'), 'ci-tip'], IMPORTANT: [tx('Important'), 'ci-important'],
    WARNING: [tx('Warning'), 'ci-warning'], CAUTION: [tx('Caution'), 'ci-caution'], SUCCESS: [tx('Done'), 'ci-success'],
    QUESTION: [tx('Question'), 'ci-question'], EXAMPLE: [tx('Example'), 'ci-example'], QUOTE: [tx('Quote'), 'ci-quote'],
  };

  // ---------- Undo / redo ----------
  // There is only one history (in the main editor). Typing is grouped into steps:
  // new step after a pause, a line break, the end of a sentence or when switching between typing and deleting.
  let groupLen = 0;
  cm.on('change', (c, ch) => {
    if (!ch.origin || !/^\+(input|live|delete)$/.test(ch.origin)) { groupLen = 0; return; }
    const t = ch.text.join('\n');
    groupLen += t.length;
    const before = c.getRange({ line: ch.from.line, ch: Math.max(0, ch.from.ch - 1) }, ch.from);
    if (groupLen > 2 && (t.includes('\n') || (/^\s$/.test(t) && /[.!?:;]/.test(before)))) { c.changeGeneration(true); collab.um && collab.um.stopCapturing(); groupLen = 0; }
  });

  // What happens in fn can be undone on its own, in one step
  function undoStep(fn) {
    collab.um && collab.um.stopCapturing();
    cm.changeGeneration(true);
    cm.operation(fn);
    cm.changeGeneration(true);
    collab.um && collab.um.stopCapturing();
  }
  function historyStep(kind) {
    const um = collab.um;
    if (um) { if (!(kind === 'undo' ? um.undoStack.length : um.redoStack.length)) return; }
    else { const size = cm.historySize(); if (!(kind === 'undo' ? size.undo : size.redo)) return; }
    const before = cm.getValue();
    state.historyStep = true;
    try { if (um) um[kind](); else cm[kind](); } finally { state.historyStep = false; }
    const after = cm.getValue();
    if (um && !liveEdit) {
      // Put the cursor where the change was undone
      let p = 0; while (p < before.length && p < after.length && before[p] === after[p]) p++;
      if (state.view === 'edit' || state.view === 'split') cm.setCursor(cm.posFromIndex(p));
    }
    if (liveEdit) {
      // determine the changed range by comparing the texts
      // (with repeated text the range is ambiguous – so check both alignments)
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
  // Shortcuts run inside a CodeMirror operation. There, CodeMirror reports changes with a delay –
  // the live connection would then take the undone change for a new one and apply it to the shared
  // document a second time. So run undo/redo right after the operation.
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

  // ---------- Allowed files (the server also checks the content) ----------
  const UP_IMG = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;
  const UP_TEXT = /\.(md|markdown|mdown|mkdn?|txt)$/i;
  const UP_HINT = tx('Allowed are .md, .txt and images (PNG, JPG, GIF, WebP, SVG, AVIF, BMP).');
  const fileExtOk = (f, imagesOnly) => UP_IMG.test(f.name || '') || /\.(heic|heif)$/i.test(f.name || '') || (!f.name || f.name === 'image.png') && /^image\/(png|jpeg|gif|webp|svg\+xml|avif|bmp)$/.test(f.type) || !imagesOnly && UP_TEXT.test(f.name || '');
  function filterUploads(files, imagesOnly) {
    const ok = files.filter(f => fileExtOk(f, imagesOnly)), bad = files.filter(f => !ok.includes(f));
    if (bad.length) toast(tx`${bad.length === 1 ? tx`“${bad[0].name}” was` : tx`${bad.length} files were`} not uploaded. ${imagesOnly ? tx('Only images work here (PNG, JPG, GIF, WebP, SVG, AVIF, BMP, HEIC) – upload notes and folders via the file tree.') : UP_HINT}`, true);
    return ok;
  }

  // ---------- Upload images (paste, drag, button) ----------
  async function uploadFiles(files, imagesOnly = 'doc') {
    if (!state.current) return;
    files = filterUploads(files, imagesOnly);
    if (!files.length) return;
    // Images of a private note go to the private area (not to the shared attachments/)
    const attachDir = isPrivate(state.current.path) ? joinPath(state.privateRoot, 'attachments') : 'attachments';
    if (isPrivate(attachDir) && !(await confirmPrivate('upload'))) return;
    // Convert iPhone photos (HEIC) to JPG first
    for (let k = 0; k < files.length; k++) {
      const f = files[k];
      if (!/\.(heic|heif)$/i.test(f.name || '')) continue;
      try {
        const h = await libHeic(); let out = await h({ blob: f, toType: 'image/jpeg', quality: 0.9 }); if (Array.isArray(out)) out = out[0];
        files[k] = new File([out], f.name.replace(/\.(heic|heif)$/i, '.jpg'), { type: 'image/jpeg' });
      } catch { toast(tx`“${f.name}” could not be converted.`, true); files.splice(k--, 1); }
    }
    for (const f of files) {
      const ext = (f.name.match(/\.[^.]+$/) || ['.' + ((f.type.split('/')[1] || 'bin').replace('jpeg', 'jpg'))])[0];
      const base = (f.name && f.name !== 'image.png') ? f.name.replace(/\.[^.]+$/, '') : tx`image-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}`;
      try {
        const r = await api('POST', `/api/upload?dir=${encodeURIComponent(attachDir)}&name=${encodeURIComponent(base + ext)}`, undefined, f);
        const rel = relativePath(dirname(state.current.path), r.path);
        const isImg = f.type.startsWith('image/') || UP_IMG.test(r.path);
        const md = `${isImg ? '!' : ''}[${base}](${encPath(rel).replace(/%2F/g, '/')})`;
        const ed = E(), c = ed.getCursor('from'), line = ed.getLine(c.line), before = line.slice(0, c.ch), after = line.slice(ed.getCursor('to').ch);
        // Images on a line of their own; links at the start of a line too, separated with spaces within text
        if (isImg || !before.trim() && after.trim()) ed.replaceSelection((before.trim() ? '\n' : '') + md + (after.trim() || isImg ? '\n' : ''));
        else ed.replaceSelection((before && !/\s$/.test(before) ? ' ' : '') + md + (after && !/^\s/.test(after) ? ' ' : ''));
        refreshTree();
      } catch (e) { toast(`${tx('Upload failed:')} ` + e.message, true); }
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

  // ---------- Insert image: upload · from your notes · by link ----------
  let imgUploadHook = null;
  const IMG_RE = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;
  function openImageDialog() {
    if (!state.current) return;
    const ed = E(), sels = ed.listSelections(), selText = ed.getSelection();
    let tab = ['upload', 'intern', 'link'].includes(store.get('imgTab')) ? store.get('imgTab') : 'upload';
    const images = state.files.filter(f => IMG_RE.test(f.path)).sort((a, b) => (b.mtime || 0) - (a.mtime || 0) || a.path.localeCompare(b.path));
    let done = false;
    const m = modal({
      title: tx('Insert image'), wide: true,
      body: `<div class="seg img-tabs" role="tablist">
          <button data-tab="upload" role="tab"><svg><use href="#i-upload"/></svg>${tx('Upload')}</button>
          <button data-tab="intern" role="tab"><svg><use href="#i-files"/></svg>${tx('From your notes')} <span class="img-count">${images.length}</span></button>
          <button data-tab="link" role="tab"><svg><use href="#i-link"/></svg>${tx('By link')}</button>
        </div>
        <section class="img-pane" data-pane="upload">
          <label class="img-drop" tabindex="0">
            <svg><use href="#i-upload"/></svg>
            ${tx('<b>Drag an image here or click to choose one</b>')}
            <span>${tx`PNG, JPG, GIF, WebP, SVG, AVIF or BMP · saved in <code>attachments/</code>. You can add several images at once – or paste them with ${esc(MOD)}V.`}</span>
          </label>
        </section>
        <section class="img-pane" data-pane="intern">
          <div class="img-search"><svg><use href="#i-search"/></svg><input id="imgQ" placeholder="${tx('Search images …')}" autocomplete="off"></div>
          <div class="img-grid">${images.map(f => `
            <button class="img-tile" data-path="${esc(f.path)}" title="${esc(f.path)}">
              <span class="img-thumb"><img loading="lazy" src="/files/${esc(encPath(f.path))}" alt=""></span>
              <span class="img-name">${esc(basename(f.path))}</span><span class="img-dir">${esc(displayDir(f.path))}</span>
            </button>`).join('') || ''}</div>
          <div class="img-empty"${images.length ? ' hidden' : ''}>${images.length ? tx('No image found.') : tx('No images in your notes yet – upload one in the “Upload” tab.')}</div>
        </section>
        <section class="img-pane" data-pane="link">
          <div class="field"><label for="imgUrl">${tx('Address of the image or of a video (YouTube, Vimeo, PeerTube)')}</label><input id="imgUrl" type="url" placeholder="https://example.com/${tx('image.png')}" autocomplete="off"></div>
          <div class="row2">
            <div class="field"><label for="imgAlt">${tx('Description')}</label><input id="imgAlt" placeholder="${tx('What does it show?')}" value="${esc(selText.split('\n')[0])}"></div>
            <div class="field"><label for="imgTitle">${tx('Title <small>(optional, shown on hover)</small>')}</label><input id="imgTitle"></div>
          </div>
          <div class="img-preview"><span>${tx('The preview appears as soon as you enter an address.')}</span></div>
          <div class="m-err" hidden></div>
          <div class="img-note">${tx('The image is not copied but loaded from this address every time. If it disappears there, it is missing from the note too.')}</div>
        </section>`,
      foot: `<span class="img-foot-hint"></span><button class="btn" data-cancel>${tx('Cancel')}</button><button class="btn primary" data-insert hidden>${tx('Insert')}</button>`,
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
      box.querySelector('.img-foot-hint').textContent = t === 'intern' ? tx('Click an image to insert it.') : '';
      setTimeout(() => (t === 'link' ? $('#imgUrl') : t === 'intern' ? $('#imgQ') : box.querySelector('.img-drop'))?.focus(), 20);
    };
    box.querySelector('.img-tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab); };
    box.querySelector('[data-cancel]').onclick = m.close;
    // Upload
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
      const info = isTreeDrag(e) && treeDragInfo(e);   // Image dragged here from the file tree
      if (info && IMG_RE.test(info.path)) insert(markdownForPath(info.path, 'file'));
    };
    // From your notes
    const imgMd = path => {
      const rel = encPath(relativePath(dirname(state.current.path), path)).replace(/%2F/g, '/');
      return `![${selText.split('\n')[0] || basename(path).replace(/\.[^.]+$/, '')}](${rel})`;
    };
    box.querySelector('.img-grid').onclick = e => { const t = e.target.closest('.img-tile'); if (t) insert(imgMd(t.dataset.path)); };
    $('#imgQ').oninput = e => {
      const q = e.target.value.trim().toLowerCase(); let n = 0;
      box.querySelectorAll('.img-tile').forEach(t => { const hit = !q || t.dataset.path.toLowerCase().includes(q); t.hidden = !hit; n += hit; });
      const empty = box.querySelector('.img-empty'); empty.hidden = !!n || !images.length; empty.textContent = tx('No image found.');
    };
    // By link
    const pv = box.querySelector('.img-preview');
    const urlOk = u => /^https?:\/\/\S+$/i.test(u);
    $('#imgUrl').oninput = debounce(() => {
      const u = $('#imgUrl').value.trim(); m.err('');
      if (!u) { pv.innerHTML = `<span>${tx('The preview appears as soon as you enter an address.')}</span>`; return; }
      if (!urlOk(u)) { pv.innerHTML = `<span>${tx('The address must start with https:// or http://.')}</span>`; return; }
      const v = MDN_VIDEO.parse(u);
      if (v) { pv.innerHTML = `<span>${videoAllowed(v) ? tx`Video on ${v.name}. In the note, it is only loaded after a click.` : tx`Videos from ${v.name} are turned off on this server. The note will show a link.`}</span>`; return; }
      pv.innerHTML = `<span>${tx('Loading preview …')}</span>`;
      const img = new Image();
      img.onload = () => { pv.innerHTML = ''; pv.appendChild(img); };
      img.onerror = () => { pv.innerHTML = `<span class="warn">${tx('No image was found at this address – you can insert it anyway.')}</span>`; };
      img.referrerPolicy = 'no-referrer';
      img.src = u;
    }, 350);
    const doLink = () => {
      const u = $('#imgUrl').value.trim();
      if (!urlOk(u)) { m.err(tx('Please enter a full address starting with https://.')); return $('#imgUrl').focus(); }
      const alt = $('#imgAlt').value.trim().replace(/[\[\]]/g, '') || (MDN_VIDEO.parse(u) ? 'Video' : tx('Image'));
      const title = $('#imgTitle').value.trim().replace(/"/g, '“');
      insert(`![${alt}](${u.replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29')}${title ? ` "${title}"` : ''})`);
    };
    box.querySelector('[data-insert]').onclick = doLink;
    box.querySelectorAll('[data-pane="link"] input').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doLink(); } }));
    show(tab);
  }

  // ---------- Markdown preview ----------
  // [[Note#Heading]] → [['Note#Heading', ''], ['Note', 'Heading']]. Names may contain a “#” themselves, so the longest one comes first.
  // A “#” next to a space or at the end belongs to the name (“Ticket #12”, “C#”). The same as splitHeading in links.js
  function splitHeading(target) {
    const out = [[target, '']];
    for (let i = target.indexOf('#', 1); i > 0 && out.length <= 10; i = target.indexOf('#', i + 1)) {
      if (!/[\s#]/.test(target[i - 1]) && /[^\s#/]/.test(target[i + 1] || ' ')) out.splice(1, 0, [target.slice(0, i), target.slice(i + 1)]);
    }
    return out;
  }
  // Note and heading that a wiki link leads to. The server finds them in the same way (links.js)
  function findWiki(target) {
    const md = state.files.filter(f => f.md), parts = splitHeading(target.trim()), shortest = parts[parts.length - 1][0].length;
    for (const [note, heading] of parts) {
      const t = stripMd(note).toLowerCase();
      const file = md.find(f => stripMd(f.path).toLowerCase() === t)
        || (state.current && md.find(f => stripMd(f.path).toLowerCase() === joinPath(dirname(state.current.path), t).toLowerCase()))
        || (t.lastIndexOf('/') <= shortest && md.find(f => stripMd(f.name).toLowerCase() === basename(t)));   // not with a “/” in the heading
      if (file) return { file, heading };
    }
    return null;
  }
  const resolveWiki = target => findWiki(target)?.file;
  // [[#Heading]]: a place in the same note
  const ownHeading = target => (/^#[^\s#]/.test(target.trim()) ? target.trim().slice(1) : '');

  // marked turns tabs at the start of a line into spaces, in code blocks as well. There, they have to stay (also for copying, e.g. a Makefile).
  // So they are hidden behind another character while it reads the text. Not for diagrams: Mermaid wants spaces
  const HIDDEN_TAB = '\uE0F9';
  function hideTabs(src) {
    if (!src.includes('\t') || !/```|~~~/.test(src)) return src;
    let fence = '', lead = '', keep = false;
    return src.split('\n').map(line => {
      const m = /^([ \t]*)(`{3,}|~{3,})(.*)$/.exec(line);
      if (!fence) { if (m && !(m[2][0] === '`' && m[3].includes('`'))) { [, lead, fence] = m; keep = !/^\s*mermaid\b/i.test(m[3]); } return line; }
      if (m && m[2].startsWith(fence) && !m[3].trim()) { fence = ''; return line; }
      return keep && line.startsWith(lead) ? lead + line.slice(lead.length).replace(/^[ \t]+/, x => x.replace(/\t/g, HIDDEN_TAB)) : line;
    }).join('\n');
  }
  const readBlocks = marked.Lexer.prototype.blockTokens;
  marked.Lexer.prototype.blockTokens = function (src, tokens = [], ...more) {
    const from = tokens.length, out = readBlocks.call(this, hideTabs(src), tokens, ...more);
    for (const t of out.slice(from)) for (const k of ['raw', 'text']) if (t[k]?.includes(HIDDEN_TAB)) t[k] = t[k].replaceAll(HIDDEN_TAB, '\t');
    return out;
  };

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
        const hit = resolveWiki(t.target), own = !hit && ownHeading(t.target);
        if (own) return `<a href="#" class="wikilink" data-heading="${esc(own)}">${esc(t.label)}</a>`;
        return `<a href="#" class="wikilink${hit ? '' : ' missing'}" data-wiki="${esc(t.target)}" title="${hit ? esc(hit.path) : tx('Create new note')}">${esc(t.label)}</a>`;
      },
    }, {
      // Due date of a task: 📅 2027-01-10 or 10.01.2027. decorate() turns it into a button, outside of tasks it stays as it is
      name: 'due', level: 'inline',
      start: src => MDN_TASKS.findDue(src)?.at,
      tokenizer(src) { const d = MDN_TASKS.findDue(src); if (d && !d.at && d.due) return { type: 'due', raw: d.raw, due: d.due }; },
      renderer: t => `<span class="due-raw" data-due="${t.due}">${esc(t.raw)}</span>`,
    }, {
      name: 'hashtag', level: 'inline',
      start(src) { const m = src.match(/(^|[\s(])#[\p{L}\p{N}_]/u); return m ? m.index + m[1].length : undefined; },
      tokenizer(src) {
        const m = /^#([\p{L}\p{N}_][\p{L}\p{N}_\-/]*)/u.exec(src);
        if (m && !/^\d+$/.test(m[1])) return { type: 'hashtag', raw: m[0], tag: m[1] };
      },
      renderer(t) { const k = t.tag.toLowerCase().replace(/[-/]+$/, ''); return `<a href="#" class="hashtag" data-tag="${esc(k)}" style="--tag-h:${tagHue(k)}">${esc(t.tag)}</a>`; },
    }, {
      // Callouts: > [!NOTE] Title   (collapsible with - or +: > [!TIP]- Title)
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
      // Footnote definition: [^1]: Text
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
          + `<a href="#" class="fn-back" data-anchor="fnref-${esc(t.id)}" title="${tx('Back to the text')}">↩</a></div>`;
      },
    }, {
      // Footnote reference: [^1]
      name: 'fnref', level: 'inline',
      start(src) { const i = src.indexOf('[^'); return i < 0 ? undefined : i; },
      tokenizer(src) {
        const m = /^\[\^([^\]\s]+)\](?!:)/.exec(src);
        if (m) return { type: 'fnref', raw: m[0], id: m[1] };
      },
      renderer(t) {
        const n = fn.map.get(t.id) || '?';
        const first = !fn.seen.has(t.id); fn.seen.add(t.id);
        const tip = fn.defs.get(t.id) || tx('Footnote missing');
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
        return `<details class="spoiler"><summary><span>${esc(t.title || 'Spoiler')}</span><span class="sp-hint">${tx('Click to show')}</span></summary><div class="spoiler-body">${this.parser.parse(t.tokens)}</div></details>`;
      },
    }, {
      // Formula as a block: $$ … $$ (also on several lines)
      name: 'mathblock', level: 'block',
      start(src) { const m = src.match(/^ {0,3}\$\$/m); return m ? m.index : undefined; },
      tokenizer(src) {
        const m = /^ {0,3}\$\$([\s\S]+?)\$\$[ \t]*(?:\n+|$)/.exec(src);
        if (m) return { type: 'mathblock', raw: m[0], tex: m[1].trim() };
      },
      renderer(t) { return `<div class="math math-block" data-tex="${esc(encodeURIComponent(t.tex))}">${esc(t.tex)}</div>\n`; },
    }, {
      // Inline formula: $ … $ (not for amounts such as “5$ and 10$”)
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
      // Emoji codes such as :rocket: (GitHub names)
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

  // Every tag gets a fixed colour (calculated from its name)
  function tagHue(tag) {
    const t = String(tag).toLowerCase().split('/')[0];
    let h = 7;
    for (const ch of t) h = (h * 31 + ch.codePointAt(0)) % 3600;
    return Math.round(h / 10);
  }

  // Callout types (GitHub + Obsidian)
  function calloutType(k) {
    const map = {
      note: ['note', tx('Note')], info: ['note', 'Info'], abstract: ['note', tx('Summary')], summary: ['note', tx('Summary')], tldr: ['note', tx('TL;DR')], todo: ['note', tx('To do')],
      tip: ['tip', tx('Tip')], hint: ['tip', tx('Tip')],
      important: ['important', tx('Important')],
      warning: ['warning', tx('Warning')], attention: ['warning', tx('Caution')],
      caution: ['caution', tx('Caution')], danger: ['caution', tx('Danger')], error: ['caution', tx('Error')], failure: ['caution', tx('Failed')], fail: ['caution', tx('Failed')], missing: ['caution', tx('Missing')],
      success: ['success', tx('Done')], check: ['success', tx('Done')], done: ['success', tx('Done')],
      question: ['question', tx('Question')], help: ['question', tx('Help')], faq: ['question', 'FAQ'],
      example: ['example', tx('Example')], quote: ['quote', tx('Quote')], cite: ['quote', tx('Quote')], bug: ['bug', 'Bug'],
    };
    return map[k] || ['note', k.charAt(0).toUpperCase() + k.slice(1)];
  }

  // Footnotes: numbers in the order of the first reference (determined before rendering)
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

  // ---------- Videos from other platforms: ![Title](https://youtu.be/…) ----------
  // The note only contains a normal link with a play sign. Nothing is loaded from the platform before someone clicks it.
  // Never from our own address: the player is only locked in because it is another website
  const videoAllowed = v => (state.auth?.videoEmbeds || '').split(',').includes(v.platform) && new URL(v.embed).hostname !== location.hostname;
  const clock = s => [s / 3600, s / 60 % 60, s % 60].map(Math.floor).filter((n, i) => i || n).map((n, i) => (i ? String(n).padStart(2, '0') : n)).join(':');
  const isAdmin = () => state.user?.role === 'admin';
  // title is already escaped HTML
  function videoLink(v, title) {
    title ||= tx`Video on ${v.name}`;
    if (!videoAllowed(v)) {
      // PeerTube servers have to be entered first, which is easy to overlook. YouTube and Vimeo are only off on purpose
      const hint = isAdmin() && !MDN_VIDEO.PLATFORMS[v.platform] ? ` <a class="video-hint" href="#" title="${tx('Open the server settings')}">${tx`${v.name} is not allowed`}</a>` : '';
      return `<a href="${esc(v.page)}">${title}</a>${hint}`;
    }
    const info = v.start ? tx`${v.name} · from ${clock(v.start)}` : v.name;
    return `<a class="video-link" href="${esc(v.page)}" title="${tx`${info} – only loaded after a click`}"><svg><use href="#i-play"/></svg>${title}</a>`;
  }
  // The player has a small window of its own outside the note: it keeps playing while the note is edited or another one is opened,
  // and pages from outside stay impossible inside notes.
  const closeVideo = () => $('#videoBox')?.remove();
  function openVideo(v, title) {
    closeVideo();
    const box = document.createElement('section');
    box.id = 'videoBox'; box.className = 'video-box'; box.setAttribute('aria-label', 'Video');
    box.innerHTML = `<header><b>${esc(title)}</b><a class="icon-btn" href="${esc(v.page)}" target="_blank" rel="noopener noreferrer" title="${tx`Open on ${v.name}`}"><svg><use href="#i-link"/></svg></a>
      <button class="icon-btn" type="button" title="${tx('Close')}"><svg><use href="#i-x"/></svg></button></header>`;
    const f = document.createElement('iframe');
    f.title = title;
    // Without allow-top-navigation: the player can't replace this page by another one
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
    f.setAttribute('allow', 'autoplay; encrypted-media; fullscreen; picture-in-picture');
    f.referrerPolicy = 'strict-origin-when-cross-origin';   // YouTube refuses to play without it. It only learns the domain, not the note
    f.src = v.embed;
    box.append(f);
    const close = box.querySelector('button');
    close.onclick = closeVideo;
    box.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); closeVideo(); } };
    document.body.append(box);
    close.focus();
  }
  // Which video belongs to a clicked place? This is decided by the checked address, no matter which HTML is in the note.
  // In windows (help, versions), which would cover the player, it stays a normal link
  function videoAt(el) {
    const a = el.closest?.('a.video-link'), v = a && !a.closest('.overlay') && MDN_VIDEO.parse(a.href);
    return v && videoAllowed(v) ? { v, title: a.textContent.trim() || v.name } : null;
  }
  document.addEventListener('click', e => {
    // Only opens the settings: which server is allowed is typed in there, a note can't suggest anything
    if (e.target.closest?.('a.video-hint')) { e.preventDefault(); if (isAdmin()) openServer('videoEmbeds'); return; }
    const x = !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && videoAt(e.target);
    if (!x) return;
    e.preventDefault();
    openVideo(x.v, x.title);
  });
  const videoCtxItems = ({ v, title }) => [
    { icon: 'i-play', label: tx('Open in the player'), kbd: tx('Click'), action: () => openVideo(v, title) },
    { icon: 'i-link', label: tx`Open on ${v.name}`, action: () => window.open(v.page, '_blank', 'noopener,noreferrer') },
    { icon: 'i-copy', label: tx('Copy address'), action: async () => { if (await copyText(v.page)) toast(tx('Copied')); } },
  ];
  // In the live view, the menu of the paragraph is added (see there). Shift + right-click: browser menu
  document.addEventListener('contextmenu', e => {
    const x = !e.defaultPrevented && !e.shiftKey && videoAt(e.target);
    if (x) { e.preventDefault(); openCtx(e.clientX, e.clientY, videoCtxItems(x)); }
  });
  // A page from outside could take the cursor away: nobody should type a password or code while one is open
  document.addEventListener('focusin', e => { if (e.target.matches?.('input[type=password], input[autocomplete=one-time-code]')) closeVideo(); });

  // HTML comments as a block (<!-- ... -->) are shown as a comment box
  marked.use({
    renderer: {
      image(href, title, text) {
        const v = MDN_VIDEO.parse(href);
        return v ? videoLink(v, text) : false;   // false: a normal image
      },
      checkbox(checked) {
        const line = taskQueue.shift();
        return `<input type="checkbox" disabled${checked ? ' checked' : ''}${line === undefined ? '' : ` data-line="${line}"`}>`;
      },
      html(html, block) {
        const src = typeof html === 'object' ? html.text : html;
        const m = /^\s*<!--([\s\S]*?)-->\s*$/.exec(src);
        if (!m || (typeof html === 'object' ? !html.block : !block)) return src;
        let body = m[1].replace(/^[ \t]*\n/, '').replace(/\n[ \t]*$/, '');
        let who = '', when = '';
        // Header line “@Name · Date”
        const nl = body.indexOf('\n'), line = (nl < 0 ? body : body.slice(0, nl)).trimStart(), dot = line.indexOf('·');
        if (line[0] === '@' && line.slice(1, dot < 0 ? undefined : dot)) {
          who = line.slice(1, dot < 0 ? undefined : dot).trim(); when = dot < 0 ? '' : line.slice(dot + 1).trim(); body = nl < 0 ? '' : body.slice(nl + 1);
        }
        body = body.replace(/^\s+|\s+$/g, '');
        return `<div class="cmt-box" data-raw="${esc(encodeURIComponent(src.trim()))}"><div class="cmt-head"><svg><use href="#i-comment"/></svg><span>${esc(who || tx('Comment'))}</span>${when ? `<span class="cmt-date">· ${esc(when)}</span>` : ''}</div>`
          + `<div class="cmt-body">${esc(body)}</div><div class="cmt-foot"><button class="cmt-resolve" type="button" title="${tx('Remove comment as done')}"><svg><use href="#i-done"/></svg>${tx('Done')}</button></div></div>`;
      },
    },
  });

  // In which line is each task? Counted along the parsed text (incl. lists in quotes and boxes), so that a tick never ends up in
  // another line. The checkboxes take the lines in the same order when they are drawn (see renderer.checkbox).
  let taskQueue = [];
  const breaks = s => (s.match(/\n/g) || []).length;
  function taskLines(tokens, line = 0, out = []) {
    for (const t of tokens || []) {
      if (t.type === 'list') {
        let at = line;
        for (const it of t.items) { if (it.task) out.push(at); taskLines(it.tokens, at, out); at += breaks(it.raw); }
      } else if (t.type === 'blockquote') taskLines(t.tokens, line, out);
      else if (t.type === 'callout' || t.type === 'spoiler') taskLines(t.tokens, line + 1, out);   // the first line is the title
      line += breaks(t.raw);
    }
    return out;
  }

  // Front matter (--- ... ---) at the start of the file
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

  // Heading as it is shown, without the characters of Markdown
  const headingText = raw => raw.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2').replace(/[*_`~]/g, '').replace(/:([a-z0-9_+-]+):/g, (x, k) => EMOJI_MAP.get(k) || x).trim();
  const headingSlug = text => text.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

  // Post-processing of rendered Markdown (images, links, tasks)
  function decorate(root) {
    const noteDir = state.current ? dirname(state.current.path) : '';
    renderMath(root);
    prepareMermaid(root);
    highlightCode(root);
    frameCode(root);
    root.querySelectorAll(':not(pre) > code').forEach(c => { c.title = tx('Click to copy'); });
    // Headings: anchor IDs
    const used = new Map();
    root.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach(h => {
      let id = 'h-' + (headingSlug(h.textContent) || 'abschnitt');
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
      if (href.startsWith('#')) { if (!a.dataset.anchor && href.length > 1) a.dataset.heading = safeDecode(href.slice(1)); return; }
      const cut = href.indexOf('#'), target = normalizePath(joinPath(noteDir, safeDecode(cut < 0 ? href : href.slice(0, cut))));
      if (/\.md$/i.test(target)) { a.dataset.note = target; if (cut >= 0) a.dataset.heading = safeDecode(href.slice(cut + 1)); }
      else { a.href = '/files/' + encPath(target); a.target = '_blank'; }
    });
    root.querySelectorAll('input[type=checkbox]').forEach(cb => {
      cb.disabled = false;
      const li = cb.closest('li');
      if (li) {
        li.classList.add('task');
        if (cb.checked) li.classList.add('done');
        const span = document.createElement('span');
        while (cb.nextSibling) span.appendChild(cb.nextSibling);
        cb.parentNode.appendChild(span);
        // The first date in the task itself, not one of a task below it
        const due = [...li.querySelectorAll('.due-raw')].find(d => d.closest('li') === li);
        if (due) due.outerHTML = dueChip(due.dataset.due, { done: cb.checked });
      }
    });
  }
  // ---------- Mermaid diagrams (the library is only loaded when needed) ----------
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
      s.onerror = () => { katexLoad = null; reject(new Error(tx('KaTeX could not be loaded'))); };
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
          el.title = `${tx('Formula error:')} ` + String(e.message || e).replace(/^KaTeX parse error: /, '');
        }
      }
    };
    if (window.katex) draw(window.katex);   // already loaded → immediately (no flicker in the live view)
    else loadKatex().then(draw).catch(() => els.forEach(el => el.classList.add('math-error')));
  }
  function loadMermaid() {
    if (window.mermaid) return Promise.resolve(window.mermaid);
    if (!mermaidLoad) mermaidLoad = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/mermaid.min.js';
      s.onload = () => resolve(window.mermaid);
      s.onerror = () => { mermaidLoad = null; reject(new Error(tx('Mermaid could not be loaded'))); };
      document.head.appendChild(s);
    });
    return mermaidLoad;
  }
  function mermaidConfig(dark, at) {
    const v = dark
      ? { primaryColor: '#2a2a40', primaryBorderColor: '#8b8bff', primaryTextColor: '#e8e6e3', lineColor: '#9a98a6', secondaryColor: '#23302b', tertiaryColor: '#24242a', textColor: '#e8e6e3', mainBkg: '#2a2a40', noteBkgColor: '#3a3420', noteTextColor: '#e8e6e3', edgeLabelBackground: '#1e1e22' }
      : { primaryColor: '#eeeefc', primaryBorderColor: '#5b5bd6', primaryTextColor: '#24221f', lineColor: '#8a857c', secondaryColor: '#e8f5ee', tertiaryColor: '#f6f4f0', textColor: '#24221f', mainBkg: '#eeeefc', noteBkgColor: '#fff6d6', noteTextColor: '#24221f', edgeLabelBackground: '#ffffff' };
    // Use the colours of the chosen design (opaque colours only – Mermaid calculates with them)
    const cs = getComputedStyle(at), solid = k => { const x = cs.getPropertyValue(k).trim(); return /^#[0-9a-f]{3,8}$/i.test(x) ? x : null; };
    const pick = (key, cssVar) => { const c = solid(cssVar); if (c) v[key] = c; };
    pick('primaryBorderColor', '--accent'); pick('primaryTextColor', '--text'); pick('textColor', '--text'); pick('noteTextColor', '--text');
    pick('lineColor', '--text-3'); pick('primaryColor', '--code-bg'); pick('mainBkg', '--code-bg'); pick('tertiaryColor', '--sidebar'); pick('edgeLabelBackground', '--bg-elev');
    // look/layout explicitly: since Mermaid 12 the defaults are different, existing diagrams would otherwise look different
    return { startOnLoad: false, securityLevel: 'strict', look: 'classic', layout: 'dagre', theme: 'base', darkMode: dark,
      fontFamily: getComputedStyle(document.body).fontFamily, themeVariables: { ...v, darkMode: dark, fontSize: '14px' } };
  }
  // Replaces ```mermaid blocks with placeholders and draws them afterwards
  function prepareMermaid(root) {
    const codes = [...root.querySelectorAll('pre > code.language-mermaid')];
    if (!codes.length) return;
    const at = root.closest('[data-theme]') || document.documentElement;   // printing is always light
    const theme = (at.dataset.theme === 'dark' ? 'dark' : 'light') + ':' + (document.documentElement.dataset.design || 'standard');
    const jobs = [];
    for (const code of codes) {
      const src = code.textContent.replace(/\n$/, '');
      const box = document.createElement('div');
      box.className = 'mermaid-box';
      const cached = mermaidCache.get(theme + '\n' + src);
      if (cached) box.innerHTML = cached;
      else { box.innerHTML = `<div class="mermaid-loading">${tx('Drawing diagram…')}</div>`; jobs.push({ box, src }); }
      code.parentNode.replaceWith(box);
    }
    if (!jobs.length) return;
    loadMermaid().then(async mm => {
      if (mermaidTheme !== theme) { mm.initialize(mermaidConfig(theme.startsWith('dark'), at)); mermaidTheme = theme; }
      for (const { box, src } of jobs) {
        try {
          const { svg } = await mm.render('mmd-' + (++mermaidSeq), src);
          mermaidCache.set(theme + '\n' + src, svg);
          if (mermaidCache.size > 200) mermaidCache.delete(mermaidCache.keys().next().value);
          box.innerHTML = svg;
        } catch (e) {
          const msg = String(e && (e.message || e.str) || e).split('\n').slice(0, 4).join('\n');
          box.innerHTML = `<div class="mermaid-error">${tx('<b>The diagram could not be drawn</b>')}<pre>${esc(msg)}</pre></div>`;
          document.getElementById('dmmd-' + mermaidSeq)?.remove();
        }
      }
    }).catch(e => jobs.forEach(j => { j.box.innerHTML = `<div class="mermaid-error">${esc(e.message)}</div>`; }));
  }

  // Code blocks: language, line numbers, copy button
  function frameCode(root) {
    root.querySelectorAll('pre > code').forEach(code => {
      const pre = code.parentNode;
      if (pre.parentNode.classList.contains('code-wrap')) return;
      const wrap = document.createElement('div');
      wrap.className = 'code-wrap';
      const lang = ([...code.classList].find(c => c.startsWith('language-')) || '').slice(9);
      if (lang) { wrap.classList.add('has-lang'); wrap.insertAdjacentHTML('afterbegin', `<span class="code-lang">${esc(lang)}</span>`); }
      pre.replaceWith(wrap);
      wrap.appendChild(pre);
      numberLines(code);
      wrap.insertAdjacentHTML('beforeend', `<button class="copy-btn" type="button" title="${tx('Copy code')}"><svg><use href="#i-copy2"/></svg><span>${tx('Copy')}</span></button>`);
    });
  }
  // Puts every line into an element of its own. The number itself is drawn by CSS, so it is never part of the text that is copied.
  function numberLines(code) {
    const lines = [], open = [];   // open: elements around the current place, e.g. a comment over several lines
    let at = null;                 // where the next text goes, null = a new line starts with the next text
    const begin = () => {
      at = document.createElement('span');
      at.className = 'cl';
      lines.push(at);
      for (const el of open) { const c = el.cloneNode(false); at.append(c); at = c; }
    };
    const walk = parent => {
      for (const n of parent.childNodes) {
        if (n.nodeType === Node.TEXT_NODE) {
          n.data.split('\n').forEach((part, i, all) => {
            const last = i === all.length - 1;
            if (last && !part) return;
            if (!at) begin();
            at.append(last ? part : part + '\n');
            if (!last) at = null;
          });
        } else if (n.nodeType === Node.ELEMENT_NODE) {
          if (!at && !n.firstChild) begin();
          if (at) { const c = n.cloneNode(false); at.append(c); at = c; }
          open.push(n); walk(n); open.pop();
          if (at) at = at.parentNode;
        }
      }
    };
    walk(code);
    code.replaceChildren(...lines);
    code.style.setProperty('--digits', String(lines.length).length);
  }

  // Syntax highlighting (highlight.js, bundled locally)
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
  // Sanitise HTML from notes. In addition to DOMPurify: notes must not imitate or cover the app
  // (no forms, no <style>, no fixed elements) and must not use IDs of the app.
  const SAFE_ID = /^(fn|fnref)-\S+$/;   // Footnotes may also have umlauts, dots etc. in their name
  // What is checked is what the browser understands, not the raw text: “pos\\69tion” and “position/**/:” mean the same.
  // In addition, “contain: layout” (app.css) keeps everything inside the note.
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
    const tokens = marked.lexer(body);
    taskQueue = taskLines(tokens, fm ? breaks(fm[0]) : 0);
    pv.innerHTML = sanitize((fm ? renderFM(fm[0]) : '') + marked.parser(tokens));
    taskQueue = [];
    decorate(pv);
    buildOutline();
    updateStats(text);
  }

  // ---------- Our own right-click menu (with submenus) ----------
  // Shift + right-click still opens the normal browser menu (e.g. for spelling suggestions).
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
      b.addEventListener('mousedown', e => e.preventDefault()); // Keep focus/selection in the editor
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
    // also remove the submenus of a closed branch
    const obs = new MutationObserver(() => { if (!ul.isConnected) { ul.querySelectorAll('.ctx-item.open').forEach(x => x._sub?.remove()); obs.disconnect(); } });
    setTimeout(() => ctxEl && obs.observe(ctxEl, { childList: true }), 0);
    return ul;
  }
  let ctxOpenedAt = 0;
  // Scrolling closes the menu – but not a late scroll event right after opening it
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

  const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform), MOD = IS_MAC ? '⌘' : tx('Ctrl+');
  function insertCalloutType(type, label) {
    const ed = E(), sel = ed.getSelection();
    if (sel) { ed.replaceSelection(`> [!${type}] ${label}\n` + sel.split('\n').map(l => '> ' + l).join('\n')); ed.focus(); }
    else insertBlock(`> [!${type}] ${label}\n> Text\n`, `> [!${type}] ${label}\n> `.length, `> [!${type}] ${label}\n> Text`.length);
  }
  function editorCtxItems(ed) {
    const sel = ed.somethingSelected(), live = ed === liveEd;
    const run = c => () => { ed.focus(); cmd[c](); };
    const items = [
      { icon: 'i-cut', label: tx('Cut'), kbd: MOD + 'X', disabled: !sel, action: async () => { if (await copyText(ed.getSelection())) { ed.replaceSelection(''); ed.focus(); } } },
      { icon: 'i-copy', label: tx('Copy'), kbd: MOD + 'C', disabled: !sel, action: async () => { await copyText(ed.getSelection()); ed.focus(); } },
      { icon: 'i-paste', label: tx('Paste'), kbd: MOD + 'V', action: async () => {
        try { const t = await navigator.clipboard.readText(); ed.replaceSelection(t); ed.focus(); }
        catch { ed.focus(); toast(tx`The browser doesn’t allow pasting here – please use ${MOD}V instead.`); }
      } },
      ...(live ? [] : [{ icon: 'i-search', label: tx('Find and replace'), kbd: MOD + 'F', action: () => openFind() }]),
      '-',
      { icon: 'i-bold', label: tx('Bold'), kbd: MOD + 'B', action: run('bold') },
      { icon: 'i-italic', label: tx('Italic'), kbd: MOD + 'I', action: run('italic') },
      { icon: 'i-code', label: 'Code', action: run('code') },
      { icon: 'i-strike', label: tx('Strikethrough'), action: run('strike') },
      { icon: 'i-mark', label: tx('Highlight'), action: () => { ed.focus(); wrap('==', '==', tx('highlighted')); } },
      { icon: 'i-link', label: 'Link', kbd: MOD + 'L', action: run('link') },
      '-',
      { glyph: 'H', label: tx('Heading'), sub: [[0, tx('Normal text')], [1, tx('Heading 1')], [2, tx('Heading 2')], [3, tx('Heading 3')], [4, tx('Heading 4')], [5, tx('Heading 5')], [6, tx('Heading 6')]]
        .map(([n, t]) => ({ glyph: n ? 'H' + n : '¶', label: t, action: () => { ed.focus(); setHeading(n); updateHeadLabel(); } })) },
      { icon: 'i-list', label: tx('List & quote'), sub: [
        { icon: 'i-list', label: tx('Bullet list'), action: run('ul') },
        { icon: 'i-olist', label: tx('Numbered list'), action: run('ol') },
        { icon: 'i-check', label: tx('To do'), action: run('task') },
        { icon: 'i-calendar', label: tx('Due date …'), action: run('due') },
        { icon: 'i-quote', label: tx('Quote'), action: run('quote') },
      ] },
      { icon: 'i-plus', label: tx('Insert¦menu'), sub: [
        { head: 'Markdown' },
        { icon: 'i-image', label: tx('Image …'), action: run('image') },
        { icon: 'i-codeblock', label: tx('Code block'), action: run('codeblock') },
        { icon: 'i-hr', label: tx('Divider'), action: run('hr') },
        { head: 'GitHub' },
        { icon: 'i-table', label: tx('Table'), action: run('table') },
        { icon: 'i-callout', label: tx('Callout'), sub: Object.entries(CALLOUT_MENU).map(([type, [label, icon]]) => ({ icon, label, action: () => { ed.focus(); insertCalloutType(type, label); } })) },
        { icon: 'i-footnote', label: tx('Footnote'), action: run('footnote') },
        { icon: 'i-diagram', label: tx('Diagram'), sub: Object.entries(DIAGRAMS).map(([label, code]) => ({ icon: 'i-diagram', label, action: () => { ed.focus(); insertBlock('```mermaid\n' + code + '\n```\n', 11, 11 + code.length); } })) },
        { icon: 'i-math', label: tx('Formula'), sub: [
          { icon: 'i-math', label: tx('Inline   $ … $'), action: () => { ed.focus(); const s0 = ed.getSelection(); if (s0) ed.replaceSelection('$' + s0 + '$'); else { const c = ed.getCursor(); ed.replaceRange('$x^2$', c); ed.setSelection({ line: c.line, ch: c.ch + 1 }, { line: c.line, ch: c.ch + 4 }); } } },
          { icon: 'i-math', label: tx('As a block   $$ … $$'), action: () => { ed.focus(); insertBlock('$$\nx^2\n$$\n', 3, 6); } },
          { icon: 'i-math', label: tx('Fraction'), action: () => { ed.focus(); insertTex('\\frac{a}{b}'); } },
          { icon: 'i-math', label: tx('Root'), action: () => { ed.focus(); insertTex('\\sqrt{x}'); } },
        ] },
        { icon: 'i-emoji', label: 'Emoji …', action: run('emoji') },
        { head: 'Extras' },
        { icon: 'i-brackets', label: tx('Wiki link'), action: run('wikilink') },
        { icon: 'i-spoiler', label: tx('Spoiler box'), action: run('spoiler') },
        { icon: 'i-comment', label: tx('Comment'), action: run('comment') },
      ] },
      '-',
      { icon: 'i-select', label: tx('Select all'), kbd: MOD + 'A', action: () => { ed.focus(); ed.execCommand('selectAll'); } },
    ];
    if (!live) items.push('-',
      { icon: 'i-chev', label: tx('Fold / unfold here'), kbd: MOD + '⇧[', action: () => { ed.foldCode(ed.getCursor()); ed.focus(); } },
      { icon: 'i-chev', label: tx('Fold all headings'), action: () => { foldAllHeads(ed); ed.focus(); } },
      { icon: 'i-chev', label: tx('Unfold all'), action: () => { unfoldAll(ed); ed.focus(); } });
    if (live) items.push({ icon: 'i-check', label: tx('Stop editing'), kbd: 'Esc', action: () => finishLiveEdit() });
    items.push({ icon: 'i-help', label: tx('Markdown help …'), action: () => openHelp() });
    return items;
  }
  // Fold all sections – a single title heading at the very top stays open so that the outline is visible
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
    if (e.shiftKey || !canWrite()) return;   // Shift = normal browser menu
    e.preventDefault();
    // Put the cursor where the click was if it was outside the selection
    const pos = ed.coordsChar({ left: e.clientX, top: e.clientY }, 'window');
    if (!ed.somethingSelected() || !ed.listSelections().some(r => {
      const a = ed.indexFromPos(r.from()), b = ed.indexFromPos(r.to()), p = ed.indexFromPos(pos); return p >= a && p <= b;
    })) ed.setCursor(pos);
    ed.focus();
    openCtx(e.clientX, e.clientY, editorCtxItems(ed));
  }
  cm.on('contextmenu', editorContextMenu);

  // Right-click on a block of the live view (not being edited)
  function blockCtxItems(i) {
    const b = liveBlocks[i], n = liveBlocks.length;
    const isFm = b.type === 'frontmatter';
    const firstMovable = liveBlocks[0]?.type === 'frontmatter' ? 1 : 0;
    const piece = () => cm.getValue().slice(liveBlocks[i].start, liveBlocks[i].end);
    const items = [
      { icon: 'i-edit', label: tx('Edit'), kbd: tx('Click'), action: () => startLiveEdit(i) },
    ];
    if (!isFm) items.push(
      '-',
      { icon: 'i-insert-above', label: tx('New paragraph above'), action: () => startLiveEdit(-1, { beforeBlock: i }) },
      { icon: 'i-insert-below', label: tx('New paragraph below'), action: () => startLiveEdit(-1, { afterBlock: i }) },
      { icon: 'i-copy', label: tx('Duplicate'), action: () => {
        const t = piece(); cm.replaceRange('\n\n' + t, cm.posFromIndex(liveBlocks[i].end), null, '+move'); cm.changeGeneration(true); renderLive();
      } },
      '-',
      { icon: 'i-up', label: tx('Move up'), disabled: i <= firstMovable, action: () => moveBlock(i, i - 1) },
      { icon: 'i-down', label: tx('Move down'), disabled: i >= n - 1, action: () => moveBlock(i, i + 2) },
      '-',
      { icon: 'i-copy', label: tx('Copy Markdown'), action: async () => { if (await copyText(piece())) toast(tx('Markdown copied')); } },
      { icon: 'i-trash', label: tx('Delete paragraph'), danger: true, action: () => deleteBlock(i) },
    );
    items.push('-', { icon: 'i-help', label: tx('Markdown help …'), action: () => openHelp() });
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
    toast(tx`Paragraph deleted – ${MOD}Z to undo`);
  }
  $('#live').addEventListener('contextmenu', e => {
    if (e.defaultPrevented || e.shiftKey || !canWrite()) return;
    if (e.target.closest('.lv-block.editing')) return;      // the editor menu applies there
    const video = videoAt(e.target);
    if (!video && e.target.closest('a[href]:not(.wikilink):not(.hashtag), img')) return; // Links/images: browser menu
    const bl = e.target.closest('.lv-block');
    if (!bl || !liveBlocks[+bl.dataset.i]) return;
    e.preventDefault();
    if (liveEdit) finishLiveEdit(true);
    const i = +bl.dataset.i;
    openCtx(e.clientX, e.clientY, [...(video ? [...videoCtxItems(video), '-'] : []), ...blockCtxItems(i)]);
  });

  // ---------- Right-click on the toolbar: help for that item ----------
  const CMD_HELP = {
    headmenu: 'headings', bold: 'emphasis', italic: 'emphasis', code: 'emphasis', ul: 'lists', ol: 'lists', quote: 'quote',
    link: 'links', image: 'images', codeblock: 'code', hr: 'hr', strike: 'strike', task: 'tasks', due: 'tasks', table: 'tables',
    callout: 'callouts', footnote: 'footnotes', diagram: 'mermaid', math: 'math', emoji: 'emoji',
    wikilink: 'wikilinks', spoiler: 'spoiler', comment: 'comments',
  };
  $('#toolbar').addEventListener('contextmenu', e => {
    if (e.shiftKey) return;
    const b = e.target.closest('[data-cmd]'), grp = e.target.closest('.tb-group');
    const items = [];
    const helpItem = (window.MDN_HELP || []).find(x => x.id === CMD_HELP[b?.dataset.cmd]);
    const label = b ? (b.title || '').split(' · ')[0].replace(/\s*\(.*\)$/, '') : '';
    if (b && b.dataset.cmd !== 'help' && !b.disabled && cmd[b.dataset.cmd]) items.push({ icon: 'i-check', label: label || tx('Run'), action: () => b.click() });
    if (helpItem) items.push({ icon: 'i-help', label: tx`Help for “${helpItem.title}”`, action: () => openHelp(helpItem.id) });
    else if (grp && !b) {
      const g = grp.classList.contains('tb-gfm') ? 'GitHub' : grp.classList.contains('tb-ext') ? 'Extras' : 'Markdown';
      items.push({ icon: 'i-help', label: tx`Help for “${g}”`, action: () => openHelp('g:' + g) });
    }
    items.push('-', { icon: 'i-help', label: tx('All Markdown help …'), action: () => openHelp() });
    e.preventDefault();
    openCtx(e.clientX, e.clientY, items);
  });

  // ---------- Plus line between two paragraphs (live view) ----------
  const insLine = document.createElement('button');
  insLine.type = 'button';
  insLine.className = 'lv-insert';
  insLine.hidden = true;
  insLine.title = tx('Insert a new paragraph here');
  insLine.setAttribute('aria-label', tx('Insert new paragraph'));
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
  // Click: create a new paragraph after block “insAfter” (must trigger neither a block click nor dragging)
  ['pointerdown', 'mousedown'].forEach(t => insLine.addEventListener(t, e => { e.stopPropagation(); e.preventDefault(); }));
  insLine.addEventListener('click', e => {
    e.stopPropagation();
    const i = insAfter;
    hideIns();
    if (i === null || !liveBlocks[i]) return;
    startLiveEdit(-1, { afterBlock: i });
  });

  // ---------- Printing and saving as PDF ----------
  // Prints a separate sheet with the whole note, always light and without anything of the interface. What is on the screen stays as it is.
  let sheet = null;
  function makeSheet() {
    const text = cm.getValue(), html = document.documentElement;
    sheet?.el.remove();
    const el = document.createElement('article');
    el.id = 'printSheet'; el.className = 'md'; el.dataset.theme = 'light'; el.dataset.design = html.dataset.design || 'standard';
    document.body.append(el);
    renderSnippet(text, el);
    el.querySelectorAll('img').forEach(i => { i.loading = 'eager'; });
    el.querySelectorAll('details').forEach(d => { d.open = true; });   // nothing can be opened on paper
    sheet = { el, theme: null, title: null };
  }
  async function printNote() {
    if (!state.current) return;
    if (liveEdit) finishLiveEdit(false);
    makeSheet();
    const { el } = sheet;
    const busy = () => el.querySelector('.mermaid-loading, .math[data-tex]:not(.math-done):not(.math-error)') || [...el.querySelectorAll('img')].some(i => !i.complete);
    for (const end = Date.now() + 10000; el.isConnected && busy() && Date.now() < end;) await new Promise(r => setTimeout(r, 50));
    if (el.isConnected) window.print();
  }
  // The browser's own menu leads here too. There is no time to wait then: diagrams come from the screen if they aren't drawn yet
  window.addEventListener('beforeprint', () => {
    if (!state.current) return;
    if (!sheet) {
      makeSheet();
      const shown = activeRoot().querySelectorAll('.mermaid-box');
      sheet.el.querySelectorAll('.mermaid-box').forEach((b, i) => { if (b.querySelector('.mermaid-loading') && shown[i]) b.replaceChildren(...[...shown[i].childNodes].map(n => n.cloneNode(true))); });
    }
    const html = document.documentElement;
    sheet.theme = html.dataset.theme; sheet.title = document.title;
    html.dataset.theme = 'light';
    document.title = stripMd(basename(state.current.path));   // suggested as the file name
  });
  const endPrint = () => {
    if (!sheet || sheet.theme === null) return;
    document.documentElement.dataset.theme = sheet.theme; document.title = sheet.title;
    sheet.el.remove(); sheet = null;
  };
  window.addEventListener('afterprint', endPrint);
  window.addEventListener('pointerdown', endPrint, true);   // in case a browser doesn't report the end

  // ---------- Markdown help: examples of all features ----------
  function renderSnippet(md, el) {
    const saved = fn;
    scanFootnotes(md);
    const fm = FM_RE.exec(md);
    el.innerHTML = sanitize((fm ? renderFM(fm[0]) : '') + marked.parse(fm ? md.slice(fm[0].length) : md));
    decorate(el);
    fn = saved;
  }
  const HELP_GROUPS = {
    Markdown: tx('The standard (CommonMark) – works in every Markdown app.'),
    GitHub: tx('Works on GitHub and in most apps such as Obsidian, VS Code or Typora.'),
    Extras: tx('Only available in this app (some of it also in Obsidian). Elsewhere it appears as plain text.'),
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
            <div class="hp-src"><div class="hp-cap">${tx('How to write it')}</div><pre><code>${esc(x.md)}</code></pre>
              <div class="hp-btns"><button class="btn sm" data-copy="${x.id}"><svg><use href="#i-copy"/></svg>${tx('Copy')}</button>
              ${state.current && canWrite() ? `<button class="btn sm primary" data-ins="${x.id}"><svg><use href="#i-plus"/></svg>${tx('Insert into note')}</button>` : ''}</div></div>
            <div class="hp-out"><div class="hp-cap">${tx('How it looks')}</div><div class="md hp-md" data-render="${x.id}"></div></div>
          </div>
          ${x.tips.length ? `<div class="hp-tips"><div class="hp-cap">${tx('Also possible')}</div><ul>${x.tips.map(t => `<li>${renderInline(t)}</li>`).join('')}</ul></div>` : ''}
        </article>`).join('') + '</section>').join('');
    const m = modal({
      title: tx('Markdown help'), wide: true,
      body: `<div class="hp-wrap"><nav class="hp-nav"><div class="hp-search"><svg><use href="#i-search"/></svg><input id="hpQ" placeholder="${tx('Search, e.g. table, formula …')}" autocomplete="off"></div>${nav}</nav>
        <div class="hp-main">${body}<div class="hp-none" hidden>${tx('Nothing found.')}</div></div></div>`,
    });
    m.box.classList.add('help-modal');
    const main = m.box.querySelector('.hp-main');
    // Only draw examples once they become visible (otherwise diagrams/formulas load needlessly)
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return;
      const el = e.target, it = items.find(x => x.id === el.dataset.render);
      io.unobserve(el);
      try { renderSnippet(it.md, el); } catch (err) { el.textContent = String(err); }
    }), { root: main, rootMargin: '300px' });
    main.querySelectorAll('[data-render]').forEach(el => io.observe(el));
    // Don't follow links in the examples
    main.addEventListener('click', e => {
      const a = e.target.closest('.hp-md a'); if (a) { e.preventDefault(); return; }
      if (e.target.closest('.hp-md input[type=checkbox]')) { e.preventDefault(); return; }
      const cp = e.target.closest('[data-copy]');
      if (cp) { navigator.clipboard?.writeText(items.find(x => x.id === cp.dataset.copy).md).then(() => toast(tx('Copied'))); return; }
      const ins = e.target.closest('[data-ins]');
      if (ins) {
        const it = items.find(x => x.id === ins.dataset.ins);
        m.close();
        if (state.view === 'preview') setView(state.editView);
        setTimeout(() => { insertBlock(it.insert + '\n'); toast(tx`“${it.title}” inserted`); }, 60);
      }
    });
    // Navigation + active entry while scrolling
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
    // Search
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
    if (target && start.startsWith('g:')) {   // Group: highlight its first entry
      const first = target.querySelector('.hp-item')?.dataset.id;
      links.forEach(l => l.classList.toggle('on', l.dataset.go === first));
      skipMark = true;   // don't let the following scroll event override it
    }
  }
  // Short text with `code` and **bold** for the tips
  const renderInline = t => sanitize(marked.parseInline(t));

  // ---------- Writing surface: background exactly behind the text column (Read, Live, Text) ----------
  // The column is measured and passed to the surface as CSS variables – this way it fits at any width,
  // with line numbers, outline and minimap, and always covers the full height.
  // Line numbers and fold arrows are drawn directly to the left of the text (the text column is indented).
  // The actual gutter – which CodeMirror uses to detect clicks – is moved exactly there
  // so that display and click area match (number = just the number, arrow = fold, text = text).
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
    if (pad) {   // Text editor: column = text width plus margin; the line numbers (directly to the left of the text) are on the sheet too
      const cs = getComputedStyle(col), pl = parseFloat(cs.paddingLeft), pr = parseFloat(cs.paddingRight);
      const textL = left + pl, textW = width - pl - pr;
      const ln = cm.getOption('lineNumbers') && host.querySelector('.CodeMirror-code .CodeMirror-linenumber');
      let air = Math.min(32, pl, pr);
      if (ln && ln.offsetWidth) air = Math.max(air, textL - (ln.getBoundingClientRect().left - hr.left) + 14);
      air = Math.min(air, textL);   // not beyond the left edge
      left = textL - air; width = textW + 2 * air;
      // Extend a column that almost reaches the edge all the way to the edge (no dark stripe)
      const vs = host.querySelector('.CodeMirror-vscrollbar');
      const visW = host.clientWidth - (vs && getComputedStyle(vs).display !== 'none' ? vs.offsetWidth : 0);
      if (left < 48) { width += left; left = 0; }
      if (visW - (left + width) < 48) width = visW - left;
    }
    host.style.setProperty('--pg-l', Math.round(left) + 'px');
    host.style.setProperty('--pg-w', Math.round(width) + 'px');
    placePageCard(v, host, left, width);
  }
  // Layout “Cards”: the note is a card of its own (round corners, shadow) in the view.
  // The card is a separate element behind the text that scrolls along and grows with the content.
  const PG_GAP = 12;   // Spacing all around the card – the same at the top, bottom and sides
  function placePageCard(v, host, left, width) {
    const on = currentLayout() === 'karten' && currentDesign() !== 'glas' && innerWidth > 860;
    const scroller = v === 'edit' ? cm.getScrollerElement() : host;
    document.querySelectorAll('.pg-sheet').forEach(el => { if (!on || el.parentNode !== scroller) el.remove(); });
    if (!on) return;
    let sheet = scroller.querySelector(':scope > .pg-sheet');
    if (!sheet) { sheet = document.createElement('div'); sheet.className = 'pg-sheet'; sheet.setAttribute('aria-hidden', 'true'); scroller.prepend(sheet); }
    const visible = v === 'edit' ? cm.getWrapperElement().clientHeight : host.clientHeight;
    const content = v === 'edit' ? scroller.querySelector('.CodeMirror-sizer').offsetHeight : [...host.children].filter(c => c !== sheet && !c.matches('.lv-insert, .pg-sheet')).reduce((h, c) => Math.max(h, c.offsetTop + c.offsetHeight), 0);
    // Never right up to the edge: at least PG_GAP on the left and right – as much as at the top (important at full width).
    // Text editor: internally, CodeMirror extends 50px beyond the visible edge (hidden browser scroll bar)
    // and draws its own scroll bar – so use the editor's visible width here.
    let paneW = scroller.clientWidth, cmBar = 0;
    if (v === 'edit') {
      const wrap = cm.getWrapperElement(), vs = wrap.querySelector('.CodeMirror-vscrollbar');
      cmBar = vs && getComputedStyle(vs).display !== 'none' ? vs.offsetWidth : 0;
      paneW = wrap.clientWidth - cmBar;
    }
    let l = Math.max(PG_GAP, left), r = Math.min(paneW - PG_GAP, left + width);
    // Snap small remaining gaps (e.g. in the text editor at full width) to the same spacing as at the top.
    const snapR = paneW - r < 3 * PG_GAP, snapL = l < 3 * PG_GAP;
    // If one side snaps, take the other one along if little is left – otherwise the sheet looks crooked
    if (snapL || (snapR && l < 6 * PG_GAP)) l = PG_GAP;
    if (snapR || (snapL && paneW - r < 6 * PG_GAP)) {
      // The scroll bar is almost transparent and visually counts as margin: leave that much less space.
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

  // ---------- Live view: read formatted text, click a block = edit Markdown ----------
  let liveBlocks = [];
  let liveEdit = null; // { i, start, el }

  // Splits the text into blocks (paragraph, heading, list, table …) with character offsets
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
        const en = st + text.slice(st, lineEnd(last)).replace(/\s+$/, '').length; // Empty lines at the end don't belong to the block
        blocks.push({ type: t.type, token: t, start: st, end: en });
      }
      line += n;
    }
    blocks.links = tokens.links;
    blocks.tasks = taskLines(tokens, fm ? breaks(fm[0]) : 0);
    return blocks;
  }

  function renderLive() {
    if (!state.current || liveEdit) return;
    const text = cm.getValue();
    scanFootnotes(text);
    liveBlocks = splitBlocks(text);
    let html = '';
    taskQueue = liveBlocks.tasks;
    liveBlocks.forEach((b, i) => {
      let inner;
      if (b.type === 'frontmatter') inner = renderFM(text.slice(b.start, b.end)) || `<p class="lv-empty">${tx('Properties (empty)')}</p>`;
      else { const arr = [b.token]; arr.links = liveBlocks.links; inner = marked.parser(arr); }
      html += `<div class="lv-block" data-i="${i}">${inner}</div>`;
    });
    taskQueue = [];
    if (!liveBlocks.length) html = `<div class="lv-block lv-empty" data-i="-1"><p>${tx('Empty note – click to start writing')}</p></div>`;
    const lv = $('#live');
    lv.innerHTML = sanitize(html);
    decorate(lv);
    spaceLiveBlocks(lv);
    addGrips();
    buildOutline();
    markLiveBlocks();
    updateStats(text);
  }

  // i refers to the blocks as they are currently displayed
  function startLiveEdit(i, { atEnd = false, ratio = null, cursorAt = null, afterBlock = null, beforeBlock = null } = {}) {
    if (!canWrite()) return;
    if (beforeBlock !== null) {
      if (beforeBlock > 0) afterBlock = beforeBlock - 1;   // “before block b” = “after block b-1”
      else {
        if (liveEdit) finishLiveEdit(true);
        const before = snapHistory();
        // at the very start of the note
        state.liveSync = true;
        cm.replaceRange('\n\n', cm.posFromIndex(0), cm.posFromIndex(0), '+live');
        state.liveSync = false;
        renderLive();
        $$('#live .lv-block').forEach(b => { b.dataset.i = +b.dataset.i + 1; });
        liveBlocks.splice(0, 0, { type: 'paragraph', start: 0, end: 0 });
        const nb = document.createElement('div');
        nb.className = 'lv-block'; nb.dataset.i = 0;
        $('#live').prepend(nb);
        return startLiveEdit(0, { _created: true, _hist: before });
      }
    }
    let created = !!arguments[1]?._created, hist = arguments[1]?._hist || null;   // new, still empty paragraph and the history before it
    if (liveEdit) {
      const ei = liveEdit.i, oldCount = liveBlocks.length;
      finishLiveEdit(true);
      if (i > ei) i += liveBlocks.length - oldCount;
    }
    let text = cm.getValue();
    let start, end;
    if (afterBlock !== null && liveBlocks[afterBlock]) {
      // create a new, empty paragraph right after block “afterBlock”
      hist = snapHistory();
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
      created = true;
    } else if (i < 0 || i >= liveBlocks.length) {
      // create a new paragraph at the end
      hist = snapHistory();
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
      created = !!trimmed;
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
      autoCloseBrackets: { pairs: '()[]{}``**', explode: '' }, indentUnit: 4, tabSize: 4,
      spellcheck: true, inputStyle: 'contenteditable', undoDepth: 1,
      extraKeys: {
        Enter: c => {
          // Enter on an empty last line: finish the block and start a new paragraph below
          const cur = c.getCursor(), last = c.lastLine();
          if (!c.somethingSelected() && cur.line === last && cur.line > 0 && !c.getLine(last).trim() && c.getValue().trim()) {
            splitLiveBlock(); // immediately, so that characters typed quickly end up in the new paragraph too
            return;
          }
          return enterKey(c);
        },
        Tab: c => tabKey(c, 1),
        'Shift-Tab': c => tabKey(c, -1),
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
    liveEdit = { i, start, el, created, hist };
    updateUndoButtons();
    setPresence({ live: start });
    setTimeout(updateCursorInfo, 0);
    const presenceAtCursor = debounce(() => { if (liveEd === ed && liveEdit) setPresence({ live: liveEdit.start + ed.indexFromPos(ed.getCursor()) }); }, 150);
    ed.on('cursorActivity', presenceAtCursor);
    ed.on('cursorActivity', updateHeadLabel);
    ed.on('cursorActivity', updateCursorSoon);
    attachHints(ed); followIndent(ed); showWhitespace(ed);
    ed.on('contextmenu', editorContextMenu);
    // Every change in the block is transferred to the main text directly (-> autosave, shared history)
    ed.on('change', (c, ch) => {
      if (state.fromMain || ch.origin === 'setValue' || ch.origin === 'remote') return; // don't mirror back other people's changes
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

  // Finish the current block (remove empty lines at the end) and continue writing below
  function splitLiveBlock() {
    if (!liveEdit) return;
    const v = liveEd.getValue(), trimmed = v.replace(/\s+$/, ''), a = liveEdit.start;
    // Remove empty lines at the end of the block directly in the main text (not via the block editor)
    if (trimmed.length < v.length && cm.getValue().slice(a, a + v.length) === v) {
      state.liveSync = true;
      cm.replaceRange('', cm.posFromIndex(a + trimmed.length), cm.posFromIndex(a + v.length), '+live');
      state.liveSync = false;
    }
    const lastIdx = a + Math.max(0, trimmed.length - 1);
    liveEdit.created = false; // don't remove it again as an empty paragraph
    finishLiveEdit(true);
    // Find the block that now contains the end of the previous text (in case it split into several paragraphs)
    let j = liveBlocks.findIndex(b => lastIdx >= b.start && lastIdx <= b.end);
    if (j < 0) j = liveBlocks.length - 1;
    startLiveEdit(-2, { afterBlock: j });
  }

  // Remember/restore the history (for new paragraphs that stayed empty)
  function snapHistory() {
    return collab.um ? { um: collab.um.undoStack.length } : { cm: cm.getHistory() };
  }
  function restoreHistory(h) {
    if (!h) return;
    if (h.um !== undefined && collab.um) {
      // The change only reaches the shared history after the current pass
      const um = collab.um;
      setTimeout(() => { if (collab.um === um && um.undoStack.length > h.um) um.undoStack.splice(h.um); um.stopCapturing(); updateUndoButtons(); }, 0);
    } else if (h.cm && !collab.um) { cm.setHistory(h.cm); updateUndoButtons(); }
  }
  function finishLiveEdit(render = true) {
    if (!liveEdit) return;
    // newly created paragraph that stayed empty: remove the inserted empty lines again
    if (liveEdit.created && liveEd && !liveEd.getValue().trim()) {
      const a = liveEdit.start, len = liveEd.getValue().length, t = cm.getValue();
      if (a >= 2 && t.slice(a - 2, a) === '\n\n' || a === 0 && t.slice(len, len + 2) === '\n\n') {
        state.liveSync = true;
        if (a >= 2) cm.replaceRange('', cm.posFromIndex(a - 2), cm.posFromIndex(a + len), '+live');
        else cm.replaceRange('', cm.posFromIndex(0), cm.posFromIndex(len + 2), '+live');
        state.liveSync = false;
        // Creating + removing leave no undo step behind
        restoreHistory(liveEdit.hist);
      }
    }
    cm.changeGeneration(true); // new edit = new undo step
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
    if (liveEdit.el.contains(e.target) || e.target.closest('#toolbar, #btnEdStyle, #btnToc, #btnCodeWrap, .overlay, #menu, .type-hint, .date-pop, .video-box')) return;
    if (e.target.closest('.lv-block, #liveAdd')) return; // handled in the click handler
    finishLiveEdit();
  });

  $('#livePane').addEventListener('click', e => {
    if (handleContentClick(e)) return;
    const blk = e.target.closest('.lv-block');
    if (blk) {
      if (blk.classList.contains('editing')) return;
      if (e.target.closest('a, input, button') ) return;
      if (window.getSelection().toString()) return; // text is being selected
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

  // Clicks on checkboxes, wiki links, tags and internal links (preview + live)
  function handleContentClick(e) {
    const copy = e.target.closest('.copy-btn');
    if (copy) { copyCode(copy); return true; }
    const res = e.target.closest('.cmt-resolve');
    if (res) { resolveComment(res.closest('.cmt-box')); return true; }
    if (e.target.closest('summary')) return true; // Open/close spoilers
    const ic = e.target.closest('code');
    if (ic && !ic.closest('pre') && !e.target.closest('a')) {
      e.preventDefault();
      copyText(ic.textContent).then(ok => {
        if (!ok) return toast(tx('Copying is not possible'), true);
        ic.classList.remove('copied'); void ic.offsetWidth; ic.classList.add('copied');
        clearTimeout(ic._t); ic._t = setTimeout(() => ic.classList.remove('copied'), 1200);
      });
      return true;
    }
    const anchor = e.target.closest('a[data-anchor]');
    if (anchor) { e.preventDefault(); scrollToHeading(anchor.dataset.anchor); return true; }
    const chip = e.target.closest('button.due'), box = chip?.closest('li')?.querySelector('input[data-line]');
    if (chip) { e.preventDefault(); if (box && canWrite()) { if (liveEdit) finishLiveEdit(false); askDue(chip, +box.dataset.line); } return true; }
    const cb = e.target.closest('input[type=checkbox]');
    if (cb && !canWrite()) { e.preventDefault(); return true; }
    if (cb && cb.dataset.line !== undefined) {
      const ln = +cb.dataset.line;
      const m = (cm.getLine(ln) || '').match(/^([\s>]*(?:(?:[-*+]|\d+[.)])\s+)+\[)([ xX])\]/);
      if (m) {
        if (liveEdit) finishLiveEdit(false);
        cm.replaceRange(m[2] === ' ' ? 'x' : ' ', { line: ln, ch: m[1].length }, { line: ln, ch: m[1].length + 1 });
        if (state.view === 'live') renderLive();
      } else e.preventDefault();   // the note has just changed
      return true;
    }
    const a = e.target.closest('a');
    if (!a) return false;
    if (a.dataset.tag) { e.preventDefault(); openTag(a.dataset.tag); return true; }
    if (a.dataset.wiki) { e.preventDefault(); openWiki(a.dataset.wiki); return true; }
    if (a.dataset.note) { e.preventDefault(); const hit = state.files.find(f => f.path === a.dataset.note); hit ? openFile(hit.path, { heading: a.dataset.heading }) : createNote(a.dataset.note); return true; }
    if (a.dataset.heading) { e.preventDefault(); goToHeading(a.dataset.heading); return true; }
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
    label.textContent = ok ? tx('Copied') : tx('Error');
    clearTimeout(btn._t);
    btn._t = setTimeout(() => { btn.classList.remove('done'); btn.querySelector('use').setAttribute('href', '#i-copy2'); label.textContent = tx('Copy'); }, 1600);
  }

  // Comment “done”: remove it from the text (Ctrl+Z / versions undo this)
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
    if (pos < 0) return toast(tx('Comment not found'), true);
    let s = pos, e = pos + raw.length;
    while (s > 0 && (text[s - 1] === ' ' || text[s - 1] === '\t')) s--;
    while (e < text.length && (text[e] === ' ' || text[e] === '\t')) e++;
    if (text[e] === '\n') e++;
    // avoid double empty lines
    if ((s === 0 || text[s - 1] === '\n') && (s < 2 || text[s - 2] === '\n') && text[e] === '\n') e++;
    cm.replaceRange('', cm.posFromIndex(s), cm.posFromIndex(e));
    renderView();
    toast(tx('Comment done – Ctrl+Z to undo'));
  }


  async function openWiki(target) {
    const hit = findWiki(target);
    if (hit) return openFile(hit.file.path, { heading: hit.heading });
    if (!canWrite()) return toast(tx('This note does not exist yet.'));
    const note = splitHeading(target).pop()[0];   // [[New#Heading]] creates “New”
    const dir = note.includes('/') ? '' : dirname(state.current?.path || '');
    await createNote(joinPath(dir, note));
  }

  // ---------- Find and replace (Text and Split) ----------
  // The editor only has the lines around the visible ones on the page, so the search of the browser doesn't find the others.
  // In Read and Live, the whole note is on the page. There, Ctrl+F stays the search of the browser.
  // matches: [{ from, to, m }], m: result of the regular expression · marks: only for matches that go over several lines
  const find = { el: $('#find'), text: $('#findText'), matches: [], re: null, bad: false, overlay: null, marks: [], mark: null, start: null };
  const canFind = () => !!state.current && (state.view === 'edit' || state.view === 'split');
  const findOption = id => $(id).getAttribute('aria-pressed') === 'true';   // '#findCase', '#findWord', '#findRegex'
  const plainRe = text => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  // First match that starts at pos or later
  function matchFrom(pos) {
    let a = 0, b = find.matches.length;
    while (a < b) { const m = (a + b) >> 1; if (CodeMirror.cmpPos(find.matches[m].from, pos) < 0) a = m + 1; else b = m; }
    return a;
  }
  // Number of the match that is selected, otherwise -1
  function selectedMatch() {
    const from = cm.getCursor('from'), i = matchFrom(from), m = find.matches[i];
    return m && !CodeMirror.cmpPos(m.from, from) && !CodeMirror.cmpPos(m.to, cm.getCursor('to')) ? i : -1;
  }
  function collectMatches() {
    const out = [], re = find.re;
    for (const m of find.marks) m.clear();
    find.marks = [];
    if (re?.multiline) {
      // With “\n” in the pattern: search the whole text. The matches come in order, so the line only ever goes up
      let line = 0, start = 0;
      const pos = i => { for (let end; i > (end = start + cm.getLine(line).length); line++) start = end + 1; return CodeMirror.Pos(line, i - start); };
      for (const m of cm.getValue().matchAll(re)) out.push({ from: pos(m.index), to: pos(m.index + m[0].length), m });
      cm.operation(() => { find.marks = out.slice(0, 500).map(x => cm.markText(x.from, x.to, { className: 'cm-searching' })); });
    } else if (re) for (let line = 0; line < cm.lineCount(); line++) {
      for (const m of cm.getLine(line).matchAll(re)) out.push({ from: CodeMirror.Pos(line, m.index), to: CodeMirror.Pos(line, m.index + m[0].length), m });
    }
    find.matches = out;
  }
  // What a match is replaced with. With a regular expression: $1, $2 … and $<name> are its groups, $0 and $& the whole match, \n and \t as usual
  function replacementFor(m) {
    const text = $('#findWith').value;
    if (!findOption('#findRegex')) return text;
    return text.replace(/\$(?:([$&])|(\d{1,2})|<([^>]+)>)|\\([nt\\])/g, (all, sign, num, name, esc) => {
      if (esc) return { n: '\n', t: '\t', '\\': '\\' }[esc];
      if (sign) return sign === '$' ? '$' : m[0];
      if (name) return m.groups && name in m.groups ? m.groups[name] ?? '' : all;
      if (+num < m.length) return m[+num] ?? '';
      return +num[0] < m.length ? (m[+num[0]] ?? '') + num.slice(1) : all;   // “$12” with only a few groups: $1 and a 2
    });
  }
  function drawFind() {
    if (find.el.hidden) return;
    const n = find.matches.length, i = selectedMatch(), m = find.matches[i];
    find.mark?.clear();
    find.mark = m ? cm.markText(m.from, m.to, { className: 'find-now' }) : null;
    $('#findCount').textContent = find.bad ? tx('Invalid pattern') : !find.re ? '' : !n ? tx('No results') : i < 0 ? tx`${n} found` : tx`${i + 1} of ${n}`;
    find.el.classList.toggle('none', find.bad || (!!find.re && !n));
    for (const id of ['#findPrev', '#findNext', '#findOne', '#findAll']) $(id).setAttribute('aria-disabled', !n);   // not “disabled”: the focus would be lost, and Esc with it
  }
  // New search text or other options: mark all matches, go to the first one from the place where the search began
  function runFind(jump = true) {
    const q = find.text.value;
    if (find.overlay) cm.removeOverlay(find.overlay);
    find.overlay = null;
    const regex = findOption('#findRegex'), flags = 'gu' + (findOption('#findCase') ? '' : 'i') + (regex && /\\n/.test(q) ? 'm' : '');
    let source = regex ? q : plainRe(q);
    find.re = null; find.bad = false;
    if (q) try {
      new RegExp(source, flags);   // has to be valid on its own, before something is added
      // Whole words: no letter or digit next to the match. An end that isn't a letter itself, e.g. “(x)”, may be next to anything
      const letter = '[\\p{L}\\p{M}\\p{N}_]';
      if (findOption('#findWord')) source = `(?:(?<!${letter})|(?!${letter}))(?:${source})(?:(?!${letter})|(?<!${letter}))`;
      find.re = new RegExp(source, flags);
    } catch { find.bad = true; }
    if (find.re && !find.re.multiline) {
      const re = new RegExp(find.re);
      find.overlay = { token(stream) {
        re.lastIndex = stream.pos;
        let m;
        while ((m = re.exec(stream.string)) && !m[0]) re.lastIndex++;   // e.g. “^”: found, but there is nothing to mark
        if (!m) return void stream.skipToEnd();
        if (m.index > stream.pos) { stream.pos = m.index; return; }
        stream.pos += m[0].length;
        return 'searching';
      } };
      cm.addOverlay(find.overlay);
    }
    collectMatches();
    if (jump && find.matches.length) goToMatch(matchFrom(find.start) % find.matches.length); else drawFind();
  }
  function goToMatch(i) {
    const { from, to } = find.matches[i];
    for (const m of cm.findMarksAt(to)) if (m.__isFold) m.clear();
    cm.setSelection(from, to, { scroll: false });
    cm.scrollIntoView({ from, to }, 110);   // not below the search bar
    drawFind();
  }
  function findNext(dir) {
    collectMatches();
    const n = find.matches.length;
    if (!n) return drawFind();
    const i = matchFrom(cm.getCursor('from')), on = selectedMatch() >= 0;
    goToMatch(dir > 0 ? (on ? i + 1 : i) % n : (i - 1 + n) % n);
    find.start = cm.getCursor('from');
  }
  function replaceOne() {
    collectMatches();
    const m = find.matches[selectedMatch()];
    if (!m || !canWrite()) return findNext(1);
    undoStep(() => {
      const text = replacementFor(m.m), at = cm.indexFromPos(m.from);
      cm.replaceRange(text, m.from, m.to, 'replace');
      cm.setCursor(cm.posFromIndex(at + text.length));
    });
    findNext(1);
  }
  function replaceAll() {
    collectMatches();
    const n = find.matches.length;
    if (!n || !canWrite()) return;
    undoStep(() => {
      // One change per line, from the bottom up: the places further up stay right
      for (let i = n - 1; i >= 0;) {
        const { to, m } = find.matches[i];
        let { from } = find.matches[i], text = replacementFor(m);
        for (i--; i >= 0 && find.matches[i].to.line === from.line; i--) {
          const before = find.matches[i];
          text = replacementFor(before.m) + cm.getRange(before.to, from) + text;
          from = before.from;
        }
        cm.replaceRange(text, from, to, 'replace');
      }
    });
    collectMatches(); drawFind();
    toast(n === 1 ? tx('1 match replaced') : tx`${n} matches replaced`);
  }
  // As long as the bar is open, there is room for it above the text. Otherwise, it would cover matches in the first lines
  function findRoom() {
    const pane = $('#editorPane'), lines = cm.getWrapperElement().querySelector('.CodeMirror-lines'), room = () => parseFloat(getComputedStyle(lines).paddingTop);
    const before = room(), scroll = cm.getScrollInfo().top, need = find.el.hidden ? 0 : find.el.offsetTop + find.el.offsetHeight + 12;
    pane.classList.remove('finding');
    if (need > room()) { pane.style.setProperty('--find-room', need + 'px'); pane.classList.add('finding'); }
    if (room() === before) return;
    cm.refresh();
    if (scroll) cm.scrollTo(null, scroll + room() - before);   // the visible text stays where it is
  }
  function showReplace(on) {
    $('#findReplace').hidden = !on;
    $('#findMore').setAttribute('aria-expanded', on);
    findRoom();
  }
  function openFind(replace = false) {
    if (!canFind()) return;
    const sel = cm.getSelection();
    if (find.el.hidden || cm.hasFocus()) {
      if (sel && !sel.includes('\n') && sel.length <= 200) find.text.value = findOption('#findRegex') ? plainRe(sel) : sel;
      find.start = cm.getCursor('from');
    }
    find.el.hidden = false;
    showReplace(replace || !$('#findReplace').hidden);
    runFind(!!find.text.value);
    find.text.focus(); find.text.select();
  }
  function closeFind(focus = true) {
    if (find.el.hidden) return;
    find.el.hidden = true;
    find.mark?.clear(); find.mark = null;
    for (const m of find.marks) m.clear();
    find.marks = [];
    if (find.overlay) cm.removeOverlay(find.overlay);
    find.overlay = find.re = null; find.matches = [];
    findRoom();
    if (focus) cm.focus();
  }
  find.text.addEventListener('input', () => runFind());
  find.el.addEventListener('keydown', e => {
    if (e.isComposing) return;
    // As in VS Code. On a Mac, Alt turns the letters into other characters, so look at the key itself as well
    const option = e.altKey && !e.ctrlKey && !e.metaKey && { c: '#findCase', w: '#findWord', r: '#findRegex' }[/^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.slice(3).toLowerCase()];
    if (option) { e.preventDefault(); toggleFind(option); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(); }
    else if (e.key === 'Enter' && e.target === find.text) { e.preventDefault(); findNext(e.shiftKey ? -1 : 1); }
    else if (e.key === 'Enter' && e.target === $('#findWith')) { e.preventDefault(); replaceOne(); }
  });
  $('#findNext').addEventListener('click', () => findNext(1));
  $('#findPrev').addEventListener('click', () => findNext(-1));
  $('#findOne').addEventListener('click', replaceOne);
  $('#findAll').addEventListener('click', replaceAll);
  $('#findClose').addEventListener('click', () => closeFind());
  $('#findMore').addEventListener('click', () => { showReplace($('#findReplace').hidden); (($('#findReplace').hidden || !find.text.value) ? find.text : $('#findWith')).focus(); });
  const toggleFind = id => { $(id).setAttribute('aria-pressed', !findOption(id)); runFind(); };
  for (const id of ['#findCase', '#findWord', '#findRegex']) $(id).addEventListener('click', () => toggleFind(id));
  // Someone writes: the matches are somewhere else now
  cm.on('changes', () => { if (!find.el.hidden) { collectMatches(); drawFind(); } });
  cm.on('cursorActivity', () => {
    if (find.el.hidden) return;
    if (cm.hasFocus()) find.start = cm.getCursor('from');   // someone clicked into the text: the next search begins there
    if (find.re) drawFind();
  });

  const countWords = t => (t.match(/[\p{L}\p{N}]+/gu) || []).length;
  function updateStats(text) {
    const words = countWords(text);
    const mins = Math.max(1, Math.round(words / 220));
    $('#stats').innerHTML = tx`<b>${words.toLocaleString(LOC)}</b> words<i>·</i><b>${text.length.toLocaleString(LOC)}</b> characters<i>·</i>about ${mins} min read`;
    $('#stats').title = tx`${words.toLocaleString(LOC)} words, ${text.length.toLocaleString(LOC)} characters (with spaces), ${text.replace(/\s/g, '').length.toLocaleString(LOC)} without spaces`;
  }
  // Left side of the status bar: position of the cursor or size of the selection
  function updateCursorInfo() {
    const el = $('#cursorPos');
    if (!el || !state.current) return;
    const ed = liveEd || cm;
    if (state.view === 'preview' || (state.view === 'live' && !liveEd)) { el.textContent = ''; return; }
    const sel = ed.getSelection();
    if (sel) {
      el.innerHTML = tx`Selected: <b>${countWords(sel).toLocaleString(LOC)}</b> words<i>·</i><b>${sel.length.toLocaleString(LOC)}</b> characters`;
      return;
    }
    let pos = ed.getCursor();
    if (ed === liveEd && liveEdit) pos = cm.posFromIndex(liveEdit.start + liveEd.indexFromPos(pos));   // line within the whole note
    el.innerHTML = tx`Line <b>${pos.line + 1}</b>, column <b>${pos.ch + 1}</b>`;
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
      el.innerHTML = `<h4>${tx`Linked from ${results.length} ${results.length === 1 ? tx('note') : tx('notes')}`}</h4>` +
        results.map(r => `<div class="backlink" data-path="${esc(r.path)}"><b>${esc(stripMd(basename(r.path)))}</b><span>${esc(r.text)}</span></div>`).join('');
    } catch {}
  }
  $('#backlinks').addEventListener('click', e => { const b = e.target.closest('.backlink'); if (b) openFile(b.dataset.path); });

  // ---------- Scroll synchronisation (split view) ----------
  let syncLock = 0;
  const pvPane = $('#previewPane');
  let jumpLock = 0;   // no counter-synchronisation during a jump from the table of contents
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

  // ---------- Saving ----------
  function setSaveState(cls, label) {
    const dot = $('#saveDot');
    dot.className = 'save-dot ' + (cls || (label ? '' : 'clean'));
    $('#btnSave').title = (label ? label + ' – ' : '') + tx('Save (Ctrl+S)');
  }

  // “Last edited by … · … ago”
  function renderLastEdit() {
    const el = $('#lastEdit');
    const le = state.current && state.current.lastEdit;
    if (!le) { el.textContent = ''; return; }
    const who = le.name ? esc(le.name) : tx('outside MD Notes');
    el.innerHTML = `<b>${who}</b> · ${esc(relTime(le.time))}`;
    el.title = tx`Last edited: ${le.name || tx('outside MD Notes')}, ${fmtDate(le.time)}`;
  }
  setInterval(renderLastEdit, 30000);

  async function save(force = false) {
    if (collab.binding) {
      if (!collab.session.online) { if (force) toast(tx('Offline – changes will be sent as soon as the connection is back')); return; }
      if (state.dirty || force) { setSaveState('saving', tx('Saving…')); collab.session.flush(); }
      return;
    }
    if (!state.current || (!state.dirty && !force) || state.saving || !canWrite()) return;
    state.saving = true;
    const p = state.current.path;
    const content = cm.getValue();
    setSaveState('saving', tx('Saving…'));
    try {
      const r = await api('PUT', '/api/file', { path: p, content, mtime: state.current.mtime, force });
      if (state.current?.path === p) {
        state.current.mtime = r.mtime;
        if (r.lastEdit) { state.current.lastEdit = r.lastEdit; renderLastEdit(); }
        if (cm.getValue() === content) { state.dirty = false; setSaveState('', tx('Saved')); }
        refreshTagsSoon();
        loadOverviewSoon();
      }
    } catch (e) {
      if (e.status === 409) {
        setSaveState('error', tx('Conflict'));
        state.saving = false;
        const ok = await dialog({
          title: tx('The file was changed elsewhere'),
          text: tx`“${basename(p)}” was edited outside the editor (e.g. on the server). Overwrite it with your version or load the server version?`,
          ok: tx('Keep my version'), cancel: tx('Load server version'),
        });
        if (ok) return save(true);
        state.dirty = false;
        return openFile(p, { force: true });
      }
      setSaveState('error', tx('Error while saving'));
      toast(`${tx('Saving failed:')} ` + e.message, true);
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
      // Live mode: the server saves; only show the status locally
      if (!remote && !state.historyStep && !state.dirty) { state.dirty = true; setSaveState('dirty', tx('Sending…')); }
      if (state.historyStep && !state.dirty) { state.dirty = true; setSaveState('dirty', tx('Sending…')); }
    } else {
      if (!state.dirty) { state.dirty = true; setSaveState('dirty', tx('Unsaved')); }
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
    // Insertions exactly at the block boundary are ambiguous:
    // “\n…” at the end = new paragraph after it, “…\n” at the start = new paragraph before it.
    const beforeBlock = to < a || (to === a && from < a) || (pureInsert && from === a && ins.endsWith('\n'));
    // Deleting from the end of the block is clearly after it; inserting at the end of the block only if it starts with a line break
    const afterBlock = from > a + len || (from === a + len && (!pureInsert || ins.startsWith('\n')));
    if (beforeBlock) {
      liveEdit.start += ins.length - (to - from);           // before: the block moves
    } else if (afterBlock) {
      // after: nothing to do
    } else if (from >= a && to <= a + len) {
      state.fromMain = true;                                  // in the same block: apply it to the block editor
      liveEd.replaceRange(ins, liveEd.posFromIndex(from - a), liveEd.posFromIndex(to - a), 'remote');
      state.fromMain = false;
    } else {
      setTimeout(() => finishLiveEdit(true), 0);              // overlaps the edge of the block: rebuild the block
    }
  });

  // Mark lines in code blocks (for monospace display in the editor)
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
    if (unsent.size) { e.preventDefault(); e.returnValue = ''; }
    if (collab.binding) { if (collab.session.unsynced && (!collab.session.online || collab.saveFailed)) { e.preventDefault(); e.returnValue = ''; } return; }
    if (state.dirty) { save(); e.preventDefault(); e.returnValue = ''; }
  });

  // ---------- Open files ----------
  let openTurn = 0;
  async function openFile(p, { force = false, line, heading, keepView = false } = {}) {
    const turn = ++openTurn;   // several notes clicked quickly: the last one counts, no matter which answer arrives first
    if (!force && state.current?.path === p) { if (line) jumpTo(line); else if (heading) goToHeading(heading); return; }
    if (liveEdit) finishLiveEdit(false);
    if (state.dirty) await save();
    const file = state.files.find(f => f.path === p);
    if (file && !file.md) { window.open('/files/' + encPath(p), '_blank'); return; }
    if (force && collab.binding && state.current?.path === p) return; // a live note is always up to date
    try {
      const r = await api('GET', '/api/file?path=' + encodeURIComponent(p));
      if (turn !== openTurn) return;
      if (liveEdit) finishLiveEdit(false);
      if (state.dirty && !force) await save();   // written while the new note was loading
      if (turn !== openTurn) return;
      // Disconnect the live connection of the previous note BEFORE the editor is filled again –
      // otherwise the new content would be transferred to the old note.
      stopCollab();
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
      updatePageArea();   // right away, otherwise the sheet would have the wrong width for a moment
      document.title = stripMd(basename(r.path)) + ' – MD Notes';
      closeSidebarMobile();
      if (line) jumpTo(line);
      else if (heading) goToHeading(heading, false);
      else if ((state.view === 'edit' || state.view === 'split') && !matchMedia('(pointer: coarse)').matches) setTimeout(() => cm.focus(), 0);
      setTimeout(() => cm.refresh(), 0);
    } catch (e) {
      state.loading = false;
      if (turn !== openTurn) return;
      if (e.status === 404) { toast(tx('Note not found'), true); store.set('last', null); showEmpty(); }
      else toast(`${tx('Opening failed:')} ` + e.message, true);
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

  // Without an open note: the home page or the page with all tasks (#/tasks – paths of notes always end with .md)
  function showEmpty(page = 'home') {
    openTurn++;
    state.page = page;
    $('#app').classList.toggle('page-tasks', page === 'tasks');
    if (liveEdit) finishLiveEdit(false);
    closeFind(false);
    stopCollab();
    state.current = null; state.dirty = false;
    $('#app').classList.add('no-file');
    renderLastEdit();
    $('#workspace').classList.add('no-file');
    $('#crumbs').innerHTML = '';
    setSaveState('', '');
    $('#stats').textContent = '';
    document.title = page === 'tasks' ? `${tx('Tasks')} – MD Notes` : 'MD Notes';
    const hash = page === 'tasks' ? '#/tasks' : '#/';
    if (location.hash !== hash && (location.hash || page === 'tasks')) history.pushState(null, '', location.pathname + hash);
    markActive();
    setRailActive();
    loadOverview();
  }
  const leaveNote = async page => { if (state.dirty) await save(); showEmpty(page); closePanelMobile(); };
  const showHome = () => leaveNote('home');

  window.addEventListener('popstate', () => {
    const p = safeDecode(location.hash.slice(2));
    const page = p === 'tasks' ? 'tasks' : 'home';
    if (p && p !== 'tasks') openFile(p); else if (state.current || state.page !== page) showEmpty(page);
  });

  // ---------- Breadcrumbs + rename the title ----------
  function renderCrumbs() {
    renderFavButton();
    const c = $('#crumbs');
    if (!state.current) { c.innerHTML = ''; return; }
    const parts = state.current.path.split('/');
    const name = stripMd(parts.pop());
    const shown = isPrivate(state.current.path) ? ['\u0000', ...parts.slice(2)] : parts;
    $('#app').classList.toggle('note-private', isPrivate(state.current.path));
    c.innerHTML = shown.map(p => p === '\u0000'
      ? `<span class="path priv-crumb" title="${tx('Only visible to you')}"><svg><use href="#i-lock"/></svg>${tx('Private')}</span><span class="sep path">/</span>`
      : `<span class="path">${esc(p)}</span><span class="sep path">/</span>`).join('') +
      `<input class="title" id="titleInput" value="${esc(name)}" spellcheck="false" title="${canWrite() ? tx('Click to rename') : ''}"${canWrite() ? '' : ' readonly'}>`;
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

  // ---------- File tree ----------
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
      const favs = state.favorites.join('\n');
      state.favorites = r.favorites || [];
      state.privateInfo = r.privateInfo || { versioned: true, pushed: false };
      state.files = flatten(tree);
      renderTree(); renderFavButton();
      if (favs !== state.favorites.join('\n')) renderDashboard();
      refreshTags();
      $('#trashCount').hidden = !r.trash; $('#trashCount').textContent = r.trash || '';
      const n = state.files.filter(f => f.md).length;
      $('#noteCount').textContent = n;
    } catch (e) { toast(`${tx('The file list could not be loaded:')} ` + e.message, true); }
  }

  // ---------- Favourites (saved per account on the server) ----------
  const isFav = p => state.favorites.includes(p);
  async function setFav(p, on) {
    try {
      state.favorites = (await api('POST', '/api/favorites', { path: p, on })).favorites;
      renderTree(); renderFavButton(); renderDashboard();
      toast(on ? tx('Added to favourites') : tx('Removed from favourites'));
    } catch (e) { toast(e.message, true); }
  }
  const favMenuItem = p => ({ icon: 'i-star', label: isFav(p) ? tx('Remove from favourites') : tx('Add to favourites'), action: () => setFav(p, !isFav(p)) });
  function renderFavButton() {
    const b = $('#btnFav'), p = state.current?.path, on = !!p && isFav(p);
    b.hidden = !p;
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    b.title = on ? tx('Remove from favourites') : tx('Add to favourites');
  }
  $('#btnFav').addEventListener('click', () => { const p = state.current?.path; if (p) setFav(p, !isFav(p)); });
  function favSection() {
    const box = document.createElement('div');
    box.className = 'tree-favs';
    box.innerHTML = `<div class="tree-section"><svg><use href="#i-star"/></svg><span>${tx('Favourites')}</span></div>`
      + state.favorites.map(p => `<div class="tree-item fav" data-path="${esc(p)}" data-type="file" draggable="true" tabindex="0" title="${esc(displayPath(p))}"><svg><use href="#i-star"/></svg><span class="name">${esc(stripMd(basename(p)))}</span>`
        + `${isPrivate(p) ? '<svg class="fav-lock"><use href="#i-lock"/></svg>' : ''}<span class="more"><svg><use href="#i-dots"/></svg></span></div>`).join('')
      + '<div class="tree-sep" role="separator"></div>';
    return box;
  }

  function renderTree() {
    const root = $('#tree');
    root.innerHTML = '';
    if (!state.tree.length) { root.innerHTML = `<div class="tree-empty">${tx('No notes yet. Create the first one with ＋.')}</div>`; return; }
    if (state.favorites.length) root.appendChild(favSection());
    const priv = state.tree.find(n => n.private);
    if (!priv) { root.appendChild(buildNodes(state.tree)); markActive(); return; }
    // Two areas: “Private” at the top, then a divider and “Shared” – both expandable
    root.appendChild(buildNodes([priv]));
    const sep = document.createElement('div'); sep.className = 'tree-sep'; sep.setAttribute('role', 'separator'); root.appendChild(sep);
    // “Shared” as a heading, the notes directly below
    const rest = state.tree.filter(n => n !== priv);
    const head = document.createElement('div');
    head.className = 'tree-section';
    head.title = tx('Everyone with access can see these notes.');
    head.innerHTML = `<svg><use href="#i-users"/></svg><span>${tx('Shared')}</span><span class="priv-count">${countFiles(rest) || ''}</span>`;
    root.appendChild(head);
    if (rest.length) root.appendChild(buildNodes(rest));
    else root.insertAdjacentHTML('beforeend', `<div class="tree-hint">${tx('No shared notes yet.')}</div>`);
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
          item.title = tx('Only visible to you – no other user can see these notes, not even administrators.');
        }
        item.innerHTML = `<svg class="chev"><use href="#i-chev"/></svg><svg><use href="#${n.private ? 'i-lock' : 'i-folder'}"/></svg><span class="name">${esc(n.name)}</span>`
          + (n.private ? `<span class="priv-count">${countFiles(n.children) || ''}</span>` : '') + `<span class="more"><svg><use href="#i-dots"/></svg></span>`;
        frag.appendChild(item);
        const kids = document.createElement('div');
        kids.className = 'tree-children';
        kids.hidden = !open;
        if (n.private && !n.children.length) kids.innerHTML = `<div class="tree-hint">${tx('Still empty – only you can see what you put here.')}</div>`;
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
    $$(`.tree-item[data-path="${CSS.escape(state.current.path)}"]`).forEach(el => el.classList.add('active'));
  }

  function revealInTree(p) {
    const parts = p.split('/');
    let changed = false;
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join('/');
      if (!state.open.has(dir)) { state.open.add(dir); changed = true; }
    }
    if (changed) { store.set('openFolders', [...state.open]); renderTree(); }
    const el = $(`.tree-item:not(.fav)[data-path="${CSS.escape(p)}"]`);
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
    // In the favourites, “Delete” only removes the star, never the note
    if (item?.classList.contains('fav') && (e.key === 'Delete' || e.key === 'Backspace')) return e.repeat || setFav(item.dataset.path, false);
    if (!canWrite()) return;
    const fixed = item && item.dataset.path === state.privateRoot;   // don't delete/rename “Private” itself
    if (item && !fixed && (e.key === 'Delete' || e.key === 'Backspace') && !e.repeat) deletePath(item.dataset.path, item.dataset.type);
    if (item && !fixed && e.key === 'F2') renamePrompt(item.dataset.path, item.dataset.type);
  });
  const rootMenu = (x, y) => showMenu(x, y, [
      ...(canWrite() ? [
        { icon: 'i-note-plus', label: tx('New note'), action: () => newNotePrompt('') },
        { icon: 'i-folder-plus', label: tx('New folder'), action: () => newFolderPrompt('') },
        { icon: 'i-upload', label: tx('Upload files …'), action: () => pickUpload('') },
        { icon: 'i-folder', label: tx('Upload folder …'), action: () => pickFolderUpload('') },
        '-'] : []),
      { icon: 'i-archive', label: tx('All notes as ZIP'), action: () => downloadZip('') },
    ]);
  tree.addEventListener('contextmenu', e => {
    const item = e.target.closest('.tree-item');
    e.preventDefault();
    if (item) itemMenu(item, e.clientX, e.clientY);
    else rootMenu(e.clientX, e.clientY);
  });

  function itemMenu(item, x, y) {
    const p = item.dataset.path, type = item.dataset.type;
    const items = type === 'file' && /\.md$/i.test(p) ? [favMenuItem(p), '-'] : [];
    if (!canWrite()) {
      showMenu(x, y, [...items, type === 'file'
        ? { icon: 'i-download', label: tx('Download'), action: () => download(p) }
        : { icon: 'i-archive', label: tx('Download as ZIP'), action: () => downloadZip(p) }]);
      return;
    }
    if (type === 'dir') {
      items.push({ icon: 'i-note-plus', label: tx('New note here'), action: () => newNotePrompt(p) });
      items.push({ icon: 'i-folder-plus', label: tx('New subfolder'), action: () => newFolderPrompt(p) });
      items.push({ icon: 'i-upload', label: tx('Upload files here …'), action: () => pickUpload(p) });
      items.push({ icon: 'i-folder', label: tx('Upload folder here …'), action: () => pickFolderUpload(p) });
      items.push({ icon: 'i-archive', label: tx('Download as ZIP'), action: () => downloadZip(p) });
      items.push('-');
    } else {
      if (inTemplates(p) && /\.md$/i.test(p)) items.push({ icon: 'i-note-plus', label: tx('New note from this template'), action: () => newNotePrompt('', p) }, '-');
      items.push({ icon: 'i-copy', label: tx('Duplicate'), action: () => duplicate(p) });
      if (!inTemplates(p) && /\.md$/i.test(p)) items.push({ icon: 'i-template', label: tx('Save as template'), action: () => saveAsTemplate(p) });
      items.push({ icon: 'i-download', label: tx('Download'), action: () => download(p) });
    }
    const privRoot = state.privateRoot;
    if (p === privRoot) { items.pop(); return showMenu(x, y, items); }   // “Private” itself: don't rename/delete
    items.push({ icon: 'i-rename', label: tx('Rename'), action: () => renamePrompt(p, type) });
    if (privRoot) {
      if (isPrivate(p)) items.push({ icon: 'i-unlock', label: tx('Share with everyone (into the main folder)'), action: () => moveVisibility(p, false) });
      else items.push({ icon: 'i-lock', label: tx('Move to “Private”'), action: () => moveVisibility(p, true) });
    }
    items.push('-');
    items.push({ icon: 'i-trash', label: tx('Delete'), danger: true, action: () => deletePath(p, type) });
    showMenu(x, y, items);
  }

  // Drag & drop to move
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
    $$('.tree-item.drop, .tree-favs.drop').forEach(el => el.classList.remove('drop'));
    const item = e.target.closest('.tree-item[data-type="dir"]') || (/\.md$/i.test(dragPath) && !isFav(dragPath) && e.target.closest('.tree-favs'));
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
    // Dropped on the favourites: add it there, don't move the note
    if (e.target.closest('.tree-favs')) { $$('.tree-favs.drop').forEach(el => el.classList.remove('drop')); if (/\.md$/i.test(from) && !isFav(from)) setFav(from, true); return; }
    if (destDir === from || destDir.startsWith(from + '/') || dirname(from) === destDir) return;
    await renamePath(from, joinPath(destDir, basename(from)));
    if (destDir) { state.open.add(destDir); store.set('openFolders', [...state.open]); renderTree(); }
  });
  tree.addEventListener('dragend', () => { dragPath = null; hideIns(); });

  // ---------- Drag a file from the tree into the document → matching Markdown ----------
  const IMG_EXT = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;
  const isTreeDrag = e => [...(e.dataTransfer?.types || [])].includes('application/x-mdnotes-path');
  function treeDragInfo(e) {
    try { return JSON.parse(e.dataTransfer.getData('application/x-mdnotes-path')); } catch { return null; }
  }
  function markdownForPath(path, type) {
    if (!state.current || type === 'dir') return null;
    if (/\.md$/i.test(path)) {
      // Note → wiki link; with the folder if several notes have the same name, so that the link is unambiguous
      return `[[${wikiNameOf(path)}]]`;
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
    if (!md) { toast(info?.type === 'dir' ? tx('Folders can’t be linked – drag a file in.') : tx('Nothing can be inserted here.')); return true; }
    const pos = ed.coordsChar({ left: e.clientX, top: e.clientY }, 'window');
    ed.focus();
    ed.setCursor(pos);
    const line = ed.getLine(pos.line), before = line.slice(0, pos.ch), after = line.slice(pos.ch);
    // Separate with spaces within text; on an empty line it stands on its own
    let text = md;
    if (before && !/\s$/.test(before)) text = ' ' + text;
    if (after && !/^\s/.test(after)) text += ' ';
    ed.replaceRange(text, pos, pos, '+input');
    cm.changeGeneration(true);
    toast(`${tx('Inserted:')} ` + md);
    return true;
  }
  // Live view without an open block: drop it as a new paragraph at the plus line
  let dropAt = null;
  $('#livePane').addEventListener('dragover', e => {
    if (!isTreeDrag(e) || !canWrite() || e.target.closest('.lv-block.editing')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const els = [...$('#live').querySelectorAll(':scope > .lv-block')];
    if (!els.length) { dropAt = { after: -1 }; return; }
    const pane = $('#livePane'), pr = pane.getBoundingClientRect();
    // nearest boundary between two blocks (or before the first / after the last one)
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
    if (!md) { toast(tx('Folders can’t be linked – drag a file in.')); return; }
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
    toast(`${tx('Inserted:')} ` + md);
  });

  // ---------- File actions ----------
  function contextDir() {
    return state.current ? dirname(state.current.path) : '';
  }

  // ---------- Templates: notes in the folder “Templates” (German: “Vorlagen”), shared or private ----------
  const TEMPLATE_RE = /^(?:templates|vorlagen)\//i;   // the server knows it too (open tasks in templates don't count)
  const DAILY_RE = /^(?:daily note|tagesnotiz)$/i;    // the template with this name is used for the daily note
  const inTemplates = p => TEMPLATE_RE.test(p.replace(PRIV_RE, '').replace(/^\//, ''));
  const templateName = p => stripMd(p.replace(PRIV_RE, '').replace(/^\//, '').replace(TEMPLATE_RE, ''));
  const templates = () => state.files.filter(f => f.md && inTemplates(f.path)).map(f => ({ path: f.path, name: templateName(f.path) }))
    .sort((a, b) => a.name.localeCompare(b.name, LOC) || isPrivate(b.path) - isPrivate(a.path));
  // Drop-down menu for the dialog, null = there are no templates
  const templateList = chosen => { const l = templates(); return l.length ? { label: tx('Template'), value: chosen || '', options: [{ id: '', label: tx('Empty note') }, ...l.map(t => ({ id: t.path, label: isPrivate(t.path) ? tx`${t.name} (only for me)` : t.name }))] } : null; };

  // “DD.MM.YYYY” → 29.12.2026. Text in [square brackets] stays as it is
  function formatDate(d, format) {
    const two = n => String(n).padStart(2, '0'), name = o => d.toLocaleDateString(LOC, o);
    const week = () => { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7); };
    const parts = {
      YYYY: () => d.getFullYear(), YY: () => two(d.getFullYear() % 100), MMMM: () => name({ month: 'long' }), MMM: () => name({ month: 'short' }), MM: () => two(d.getMonth() + 1), M: () => d.getMonth() + 1,
      DD: () => two(d.getDate()), D: () => d.getDate(), dddd: () => name({ weekday: 'long' }), ddd: () => name({ weekday: 'short' }), WW: () => two(week()), W: week,
      HH: () => two(d.getHours()), H: () => d.getHours(), mm: () => two(d.getMinutes()), m: () => d.getMinutes(), ss: () => two(d.getSeconds()),
    };
    return format.replace(/\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|WW|W|HH|H|mm|m|ss/g, (m, text) => (text !== undefined ? text : parts[m]()));
  }
  // {{title}}, {{date}}, {{time}}, {{user}} and {{date:DD.MM.YYYY}} as in Obsidian. Everything else in curly brackets stays
  function fillTemplate(text, title, now = new Date()) {
    return text.replace(/\{\{[ \t]*(title|date|time|user)[ \t]*(?::([^{}\n]{1,80}))?\}\}/gi, (m, key, format) => {
      key = key.toLowerCase();
      if (key === 'title') return title;
      if (key === 'user') return state.user.name || state.user.username;
      return formatDate(now, format ? format.trim() : key === 'date' ? 'YYYY-MM-DD' : 'HH:mm');
    });
  }
  // Creates a note, from a template if one is given
  async function createFrom(template, p) {
    let content;
    if (template) {
      try { content = fillTemplate((await api('GET', '/api/file?path=' + encodeURIComponent(template))).content, stripMd(basename(p))); }
      catch (e) { return toast(`${tx('The template could not be read:')} ` + e.message, true); }
    }
    await createNote(p, content);
  }
  async function saveAsTemplate(p) {
    const priv = state.privateRoot, name = stripMd(basename(p));
    const res = await dialog({
      title: tx('Save as template'), value: name, ok: tx('Save'), text: tx('A copy is stored. You can choose it when you create a new note.'),
      ...(priv ? { choice: { value: isPrivate(p) ? 'me' : 'all', options: [{ id: 'all', label: tx('Shared'), icon: 'i-users' }, { id: 'me', label: tx('Only for me'), icon: 'i-lock' }],
        text: sc => `${tx('A copy is stored. You can choose it when you create a new note.')} ${sc === 'me' ? tx('Only you can see it – it is stored in your private area.') : tx('Everyone with access can see it.')}` } } : {}),
    });
    if (!res) return;
    const base = priv && res.choice === 'me' ? priv : '';
    // A folder that is already there is used, whatever language its name is in
    const nodes = base ? state.tree.find(n => n.private)?.children || [] : state.tree;
    const folder = nodes.find(n => n.type === 'dir' && !n.private && TEMPLATE_RE.test(n.name + '/'))?.path || joinPath(base, tx('Templates'));
    const target = joinPath(folder, (priv ? res.value : res) + '.md');
    if (isPrivate(target) && !(await confirmPrivate('create'))) return;
    try {
      if (state.current?.path === p && state.dirty) await save();
      const r = await api('GET', '/api/file?path=' + encodeURIComponent(p));
      await api('POST', '/api/file', { path: target, content: r.content });
      await refreshTree();
      toast(tx('Saved as template'));
    } catch (e) { toast(e.message, true); }
  }

  // template: preselected
  async function newNotePrompt(dir = contextDir(), template = '') {
    const priv = state.privateRoot, list = templateList(template);
    if (!priv) {   // no private area available: as before
      const res = await dialog({ title: tx('New note'), text: dir ? tx`In folder “${displayPath(dir)}”. Use “/” for subfolders, a “/” at the start puts it in the main folder.` : tx('Use “/” for folders, e.g. Projects/Idea.'), value: '', ok: tx('Create'), list });
      const name = list ? res?.value : res;
      if (name) await createFrom(list && res.list, name.startsWith('/') ? normalizePath(name) : joinPath(dir, name));
      return;
    }
    // Shared or only for me? In the private folder “only for me” is preselected, otherwise the last choice.
    const inPriv = !!dir && isPrivate(dir);
    const start = inPriv ? 'me' : (dir ? 'all' : store.get('newNoteScope', 'all'));
    // Target folder for each choice: the current folder if it matches the area – otherwise the top level of the area
    const baseFor = sc => sc === 'me' ? (inPriv ? dir : priv) : (inPriv ? '' : dir);
    const where = sc => { const b = baseFor(sc); return b ? tx`“${displayPath(b)}”` : tx('the main folder'); };
    const res = await dialog({
      title: tx('New note'), value: '', ok: tx('Create'), list,
      choice: {
        value: start,
        options: [{ id: 'all', label: tx('Shared'), icon: 'i-users' }, { id: 'me', label: tx('Only for me'), icon: 'i-lock' }],
        text: sc => (sc === 'me' ? `${tx('Only you can see it – it is stored in your private area.')} ` : `${tx('Everyone with access can see it.')} `)
          + tx`Goes into ${where(sc)}. Use “/” for subfolders, e.g. Projects/Idea.`,
      },
    });
    if (!res) return;
    if (!dir || inPriv === (res.choice === 'me')) store.set('newNoteScope', res.choice);
    const base = res.choice === 'me' ? (res.value.startsWith('/') ? priv : baseFor('me')) : (res.value.startsWith('/') ? '' : baseFor('all'));
    await createFrom(res.list, joinPath(base, res.value.replace(/^\/+/, '')));
  }

  async function createNote(p, content) {
    if (isPrivate(p) && !(await confirmPrivate('create'))) return;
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
    const name = await dialog({ title: tx('New folder'), text: dir ? tx`In “${displayPath(dir)}” – a “/” at the start puts it in the main folder.` : '', value: '', ok: tx('Create') });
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
    const name = await dialog({ title: tx('Rename'), value: cur, ok: tx('Rename'), select: [0, type === 'file' && !isMd && cur.includes('.') ? cur.lastIndexOf('.') : cur.length] });
    if (!name || name === cur) return;
    await renamePath(p, joinPath(dirname(p), isMd ? name + '.md' : name));
  }

  // ---------- Notice before something goes into the private area ----------
  const privWarnOn = () => state.user?.prefs?.privateWarn !== false;
  function confirmPrivate(action = 'save') {
    if (!privWarnOn()) return Promise.resolve(true);
    const info = state.privateInfo || { versioned: true, pushed: false };
    const labels = { create: tx('Got it, create privately'), move: tx('Got it, move to “Private”'), upload: tx('Got it, upload privately'), restore: tx('Got it, restore'), save: tx('Got it, continue') };
    return new Promise(resolve => {
      const ov = document.createElement('div');
      ov.className = 'overlay priv-warn';
      ov.innerHTML = `<div class="pw-box" role="alertdialog" aria-labelledby="pwTitle" aria-describedby="pwBody">
        <div class="pw-head"><span class="pw-ico"><svg><use href="#i-lock"/></svg></span>
          <div><h3 id="pwTitle">${tx('Good to know: how private are private notes?')}</h3><p>${tx('Before you put something into your “Private” area:')}</p></div></div>
        <ul class="pw-list" id="pwBody">
          <li class="ok"><svg><use href="#i-check"/></svg><div>${tx('<b>In MD Notes, only you can see them.</b> Other users won’t find them in the file tree, in search, in tags or on the home page – and neither will administrators.')}</div></li>
          <li class="warn"><svg><use href="#i-unlock"/></svg><div>${tx('<b>Not encrypted.</b> The notes are normal text files on the server. Anyone with direct access to the server or the notes folder (e.g. via SSH, a backup or a Docker volume) can read them.')}</div></li>
          ${info.versioned
            ? `<li class="warn"><svg><use href="#i-history"/></svg><div>${tx`<b>Versioned.</b> Every change is saved in the Git history. Old versions stay there – even if you change or delete the note later.${info.pushed ? ` ${tx('<b>The history is also pushed to a remote Git repository.</b>')}` : ''}`}</div></li>`
            : `<li class="ok"><svg><use href="#i-history"/></svg><div>${tx('<b>Not versioned.</b> On this server, private notes are not saved in the Git history – so there are no older versions of them either.')}</div></li>`}
        </ul>
        <p class="pw-tip">${tx('For truly confidential things such as passwords, credentials or health data, better use a password manager or encrypted storage.')}</p>
        <label class="pw-check"><input type="checkbox" id="pwHide"> ${tx('Don’t show this again <small>(turn it back on under “My account”)</small>')}</label>
        <div class="pw-foot"><button class="btn" data-no>${tx('Cancel')}</button><button class="btn primary" data-yes>${esc(labels[action] || labels.save)}</button></div>
      </div>`;
      document.body.appendChild(ov);
      const close = ok => {
        if (ok && ov.querySelector('#pwHide').checked) { savePrefs({ privateWarn: false }); toast(tx('This notice will not be shown again – you can turn it back on under “My account”.')); }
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

  // Move between “Private” and the shared area (the folder structure is kept)
  async function moveVisibility(p, toPrivate) {
    const rest = isPrivate(p) ? p.replace(PRIV_RE, '').replace(/^\//, '') : p;
    const target = toPrivate ? joinPath(state.privateRoot, rest) : rest;
    const name = stripMd(basename(p));
    if (!toPrivate) {
      const ok = await dialog({ title: tx('Share with everyone?'), text: tx`“${name}” will be moved to the shared area and will then be visible to all users.`, ok: tx('Share') });
      if (ok === null || ok === false) return;
    }
    if (state.files.some(f => f.path === target || f.path.startsWith(target + '/'))) return toast(tx`“${displayPath(target)}” already exists there.`, true);
    if (await renamePath(p, target) === false) return;
    const dir = dirname(target);
    if (dir) { state.open.add(dir); if (toPrivate) state.open.add(state.privateRoot); store.set('openFolders', [...state.open]); renderTree(); }
    toast(toPrivate ? tx`“${name}” is now private – only you can see it.` : tx`“${name}” is now visible to everyone.`);
  }
  async function renamePath(from, to) {
    if (from === to) return;
    if (isPrivate(to) && !isPrivate(from) && !(await confirmPrivate('move'))) return false;
    if (state.current && (state.current.path === from || state.current.path.startsWith(from + '/')) && state.dirty) await save();
    try {
      const r = await api('POST', '/api/rename', { from, to });
      // take open folders along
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
      const l = r.links;
      toast(!l.links ? tx('Renamed') : l.links === 1 ? tx('Renamed – 1 link adapted') : l.notes === 1 ? tx`Renamed – ${l.links} links in one note adapted` : tx`Renamed – ${l.links} links in ${l.notes} notes adapted`);
      if (l.failed) toast(tx('Not all links could be adapted. The reason is in the server log.'), true);
    } catch (e) {
      toast(e.message, true);
      renderCrumbs();
    }
  }

  async function deletePath(p, type) {
    const ok = await dialog({
      title: type === 'dir' ? tx('Delete folder?') : tx('Delete note?'),
      text: tx`“${basename(p)}”${type === 'dir' ? tx(' and all of its contents will be') : tx(' will be')} moved to the trash (.trash).`,
      ok: tx('Delete'), danger: true,
    });
    if (!ok) return;
    try {
      if (state.current && (state.current.path === p || state.current.path.startsWith(p + '/'))) { state.dirty = false; showEmpty(); }
      await api('DELETE', '/api/file?path=' + encodeURIComponent(p));
      await refreshTree();
      toast(tx('Moved to the trash'));
    } catch (e) { toast(e.message, true); }
  }

  async function duplicate(p) {
    try {
      if (state.current?.path === p && state.dirty) await save();
      const r = await api('GET', '/api/file?path=' + encodeURIComponent(p));
      let i = 1, target;
      const base = stripMd(p);
      do { target = tx`${base} copy${i > 1 ? ' ' + i : ''}.md`; i++; } while (state.files.some(f => f.path === target));
      await createNote(target, r.content);
    } catch (e) { toast(e.message, true); }
  }

  // ---------- Upload files into a folder (.md becomes a note) ----------
  let uploadDir = '';
  function pickUpload(dir) { uploadDir = dir; $('#treeUpload').click(); }
  function pickFolderUpload(dir) { uploadDir = dir; $('#treeUploadDir').click(); }
  const fromInput = input => [...input.files].map(f => ({ path: f.webkitRelativePath || f.name, file: f }));
  $('#treeUpload').addEventListener('change', e => { const s = fromInput(e.target); e.target.value = ''; if (s.length) importFiles(s, uploadDir); });
  $('#treeUploadDir').addEventListener('change', e => { const s = fromInput(e.target); e.target.value = ''; if (s.length) importFiles(s, uploadDir); });
  $('#btnUpload').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect();
    showMenu(r.left, r.bottom + 4, [
      { icon: 'i-upload', label: tx('Upload files …'), action: () => pickUpload('') },
      { icon: 'i-folder', label: tx('Upload folder …'), action: () => pickFolderUpload('') },
    ]);
  });
  // ---------- Import: files, folders, ZIP archives, HTML, HEIC ----------
  // All conversion happens in the browser; only allowed files go to the server (which checks them as well).
  const IMP = {
    text: /\.(md|markdown|mdown|mkdn?|txt)$/i, img: /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i,
    html: /\.html?$/i, heic: /\.(heic|heif)$/i, zip: /\.zip$/i,
  };
  const IMP_MAX_FILE = 25 * 1024 * 1024, IMP_MAX_TOTAL = 500 * 1024 * 1024, IMP_MAX_COUNT = 5000;
  const scriptCache = {};
  const loadScript = (src, global) => window[global] ? Promise.resolve(window[global]) : (scriptCache[src] ||= new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src;
    s.onload = () => res(window[global]); s.onerror = () => { delete scriptCache[src]; rej(new Error(tx`Could not load ${src}`)); };
    document.head.appendChild(s);
  }));
  const libFflate = () => loadScript('vendor/import/fflate.js', 'fflate');
  const libTurndown = async () => { await loadScript('vendor/import/turndown.js', 'TurndownService'); await loadScript('vendor/import/turndown-gfm.js', 'turndownPluginGfm'); return window.TurndownService; };
  const libHeic = () => loadScript('vendor/import/heic2any.js', 'heic2any');

  // Clean up file/folder names the way the server accepts them
  const cleanSeg = s => s.normalize('NFC').replace(/[^\w.\-äöüÄÖÜß ()]/g, '_').replace(/^\.+/, '_').trim() || '_';
  const skipPath = p => p.split('/').some(s => s.startsWith('.') || s === '__MACOSX' || /^(thumbs\.db|desktop\.ini)$/i.test(s));

  // Folders dragged from the computer: read entries recursively (has to start within the drop event)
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

  // Progress display
  function importProgress() {
    let el = $('#impProg');
    if (!el) { el = document.createElement('div'); el.id = 'impProg'; el.className = 'imp-prog'; el.innerHTML = '<div class="imp-txt"></div><div class="imp-bar"><i></i></div>'; document.body.appendChild(el); }
    el.hidden = false;
    return {
      set(text, frac) { el.querySelector('.imp-txt').textContent = text; el.querySelector('.imp-bar i').style.width = Math.round((frac || 0) * 100) + '%'; },
      done() { el.hidden = true; },
    };
  }

  // HTML → Markdown (embedded images are stored as separate files)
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
      const imgName = tx`${stem}-image-${++n}.${ext}`;
      extra.push({ path: joinPath(dir, tx`${stem}-images/${imgName}`), file: new Blob([u8], { type: 'image/' + m[1] }), from: 'html' });
      img.setAttribute('src', tx`${encodeURI(stem)}-images/${encodeURI(imgName)}`);
    }
    // Links to other HTML pages of the import then point to the .md notes
    doc.querySelectorAll('a[href]').forEach(a => {
      const h = a.getAttribute('href');
      if (!/^[a-z]+:|^#|^\/\//i.test(h) && /\.html?(#|$)/i.test(h)) a.setAttribute('href', h.replace(/\.html?(?=#|$)/i, '.md'));
    });
    const td = new TD({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*', hr: '---' });
    td.use(window.turndownPluginGfm.gfm);
    td.remove(['head']);
    // Compact lists: “- item” instead of “-   item” (sub-items indented to match)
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

  // Collect sources, unpack ZIPs, convert → list of finished files
  async function prepareImport(sources, prog) {
    const files = [], skipped = [], conv = { html: 0, heic: 0, txt: 0, zip: 0 };
    const queue = [...sources];
    while (queue.length) {
      const { path: p0, file } = queue.shift();
      const p = p0.replace(/\\/g, '/').replace(/^\/+/, '');
      const name = basename(p);
      if (skipPath(p)) continue;   // .obsidian, .git, __MACOSX …: skip silently
      if (files.length >= IMP_MAX_COUNT) { skipped.push({ path: p, why: tx`more than ${IMP_MAX_COUNT} files` }); continue; }
      if (IMP.zip.test(name)) {
        prog.set(tx`Unpacking ${name} …`, 0);
        const fflate = await libFflate();
        let entries;
        try {
          let size = 0;
          entries = fflate.unzipSync(new Uint8Array(await file.arrayBuffer()), {
            filter: f => { if (f.name.endsWith('/') || skipPath(f.name)) return false; if (f.originalSize > IMP_MAX_FILE) { skipped.push({ path: f.name, why: tx('larger than 25 MB') }); return false; } if (size + f.originalSize > IMP_MAX_TOTAL) { skipped.push({ path: f.name, why: tx('the archive has more than 500 MB unpacked') }); return false; } size += f.originalSize; return true; },
          });
        } catch (e) { skipped.push({ path: p, why: tx('The ZIP archive is damaged or encrypted') }); continue; }
        const names = Object.keys(entries).map(n => n.replace(/\\/g, '/'));
        // If the archive has exactly one top-level folder, it is used – otherwise a folder with the name of the archive
        const tops = new Set(names.map(n => n.split('/')[0]));
        const single = tops.size === 1 && names.every(n => n.includes('/'));
        const base = joinPath(dirname(p), single ? '' : name.replace(/\.zip$/i, ''));
        Object.keys(entries).forEach((n, i) => queue.push({ path: joinPath(base, names[i]), file: new Blob([entries[n]]) }));
        conv.zip++;
        continue;
      }
      if (file.size > IMP_MAX_FILE) { skipped.push({ path: p, why: tx('larger than 25 MB') }); continue; }
      if (IMP.text.test(name) || IMP.img.test(name)) {
        if (/\.txt$/i.test(name)) conv.txt++;
        files.push({ path: p, file });
      } else if (IMP.html.test(name)) {
        try {
          const extra = [];
          const md = await htmlToMarkdown(await file.text(), p, extra);
          files.push({ path: p.replace(/\.html?$/i, '.md'), file: new Blob([md], { type: 'text/markdown' }) }, ...extra);
          conv.html++;
        } catch (e) { skipped.push({ path: p, why: tx('The HTML could not be converted') }); }
      } else if (IMP.heic.test(name)) {
        prog.set(tx`Converting ${name} …`, 0);
        try {
          const heic2any = await libHeic();
          let out = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.9 });
          if (Array.isArray(out)) out = out[0];
          files.push({ path: p.replace(/\.(heic|heif)$/i, '.jpg'), file: out });
          conv.heic++;
        } catch (e) { skipped.push({ path: p, why: tx('The HEIC photo could not be converted') }); }
      } else skipped.push({ path: p, why: tx('File type is not supported') });
    }
    return { files, skipped, conv };
  }

  // Upload into a target folder (subfolders from the import are kept)
  async function importFiles(sources, targetDir = '') {
    if (!canWrite() || !sources.length) return;
    if (isPrivate(targetDir) && !(await confirmPrivate('upload'))) return;
    const prog = importProgress();
    prog.set(tx('Preparing import …'), 0);
    let prep;
    try { prep = await prepareImport(sources, prog); }
    catch (e) { prog.done(); return toast(`${tx('Import failed:')} ` + e.message, true); }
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
        prog.set(tx`Uploading … ${finished} of ${files.length}`, finished / files.length);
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
    // A single document: open it directly with a short message
    if (sources.length === 1 && done.length === 1 && !skipped.length && !errors.length) {
      toast(tx`“${basename(done[0])}” uploaded` + (conv.html ? ` ${tx('(converted from HTML)')}` : conv.heic ? ` ${tx('(converted from HEIC to JPG)')}` : conv.txt ? ` ${tx('(as a note)')}` : '') + (renamed.length ? ` ${tx('– renamed because it already existed')}` : ''));
      if (notes.length === 1) openFile(notes[0]);
      return;
    }
    if (done.length && !skipped.length && !errors.length && !Object.values(conv).some(Boolean) && files.length <= 5) {
      toast(tx`${done.length} ${done.length === 1 ? tx('file') : tx('files')} uploaded` + (notes.length ? ` (${notes.length} ${notes.length === 1 ? tx('note') : tx('notes')})` : ''));
      if (notes.length === 1) openFile(notes[0]);
      return;
    }
    importSummary({ done, renamed, errors, skipped, conv, targetDir });
  }

  function importSummary({ done, renamed, errors, skipped, conv, targetDir }) {
    const count = re => done.filter(p => re.test(p)).length;
    const notes = count(/\.md$/i), imgs = count(IMP.img);
    const convList = [conv.zip && (conv.zip > 1 ? tx`${conv.zip} ZIP archives unpacked` : tx('1 ZIP archive unpacked')), conv.html && (conv.html > 1 ? tx`${conv.html} HTML pages → note` : tx('1 HTML page → note')),
      conv.heic && (conv.heic > 1 ? tx`${conv.heic} HEIC photos → JPG` : tx('1 HEIC photo → JPG')), conv.txt && (conv.txt > 1 ? tx`${conv.txt} text files → note` : tx('1 text file → note'))].filter(Boolean);
    const list = (arr, cls) => `<ul class="imp-list ${cls}">${arr.slice(0, 40).map(x => `<li><span>${esc(displayPath(x.path))}</span><em>${esc(x.why)}</em></li>`).join('')}${arr.length > 40 ? `<li>${tx`<em>… and ${arr.length - 40} more</em>`}</li>` : ''}</ul>`;
    const m = modal({
      title: done.length ? tx('Import finished') : tx('Nothing imported'), wide: true,
      body: `<div class="imp-stats">
          <div><b>${notes}</b><span>${tx('notes')}</span></div><div><b>${imgs}</b><span>${tx('images')}</span></div>
          <div class="${skipped.length + errors.length ? 'warn' : ''}"><b>${skipped.length + errors.length}</b><span>${tx('skipped')}</span></div>
        </div>
        ${done.length ? `<p class="imp-where">${tx`Saved in <b>${esc(displayPath(targetDir) || tx('Main folder'))}</b>${renamed.length ? ` ${tx`· ${renamed.length} renamed because the name was already taken`}` : ''}.`}</p>` : ''}
        ${convList.length ? `<div class="imp-conv"><svg><use href="#i-check"/></svg>${esc(convList.join(' · '))}</div>` : ''}
        ${errors.length ? `<h4>${tx('Rejected by the server')}</h4>${list(errors, 'err')}` : ''}
        ${skipped.length ? `<h4>${tx('Skipped')}</h4>${list(skipped, 'skip')}` : ''}`,
      foot: `<button class="btn primary" data-close-ok>${tx('Done¦button')}</button>`,
    });
    m.box.querySelector('[data-close-ok]').onclick = m.close;
  }

  // Folder as ZIP: the server packs the archive while downloading
  async function downloadZip(p) {
    if (state.dirty) await save();
    const a = document.createElement('a');
    a.href = '/api/zip?path=' + encodeURIComponent(p);
    a.download = '';
    document.body.appendChild(a); a.click(); a.remove();
    toast(tx`“${p ? basename(p) : tx('All notes')}” is being downloaded as a ZIP …`);
  }
  function download(p) {
    const a = document.createElement('a');
    a.href = '/files/' + encPath(p);
    a.download = basename(p);
    document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------- Quick search (Ctrl+K) ----------
  const pal = { el: $('#palette'), input: $('#paletteInput'), list: $('#paletteList'), items: [], sel: 0, seq: 0 };

  function fuzzyScore(q, s) {
    q = q.toLowerCase(); s = s.toLowerCase();
    const words = searchWords(q), idx = s.indexOf(q);
    if (idx >= 0) return 1000 - idx - s.length * .1 + (s.lastIndexOf('/') < idx ? 200 : 0);
    if (words.length && words.every(w => s.includes(w))) return 500 - s.length * .1;   // all words, in any order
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

  // Words of a search, all of them have to be in the note. Words in quotes belong together. The same as in server.js
  const searchWords = q => [...new Set([...q.toLowerCase().matchAll(/["\u201c-\u201e]([^"\u201c-\u201e]+)["\u201c-\u201e]|\S+/g)].map(m => (m[1] || m[0]).trim()).filter(Boolean))].slice(0, 20);
  // Marks the whole search text or, if it isn't there, every word of it
  function highlight(text, q) {
    const low = text.toLowerCase(), whole = q.trim().toLowerCase();
    const marks = (whole && low.includes(whole) ? [whole] : searchWords(q)).sort((a, b) => b.length - a.length);
    if (!marks.length) return esc(text);
    const re = new RegExp('(' + marks.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
    return text.split(re).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join('');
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
    pal.list.innerHTML = html || `<div class="p-empty">${tx('No results')}</div>`;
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
        items.push({ icon: 'i-search', title: esc(stripMd(basename(r.path))) + `<span style="color:var(--text-3);font-weight:400"> ${tx`· line ${h.line}`}</span>`, sub: highlight(h.text, q), run: () => openFile(r.path, { line: h.line }) });
        if (items.length >= 20) break;
      }
      drawPalette([...base, { title: tx('In the text'), items }]);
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
        icon: 'i-tag', title: '#' + highlight(x.tag, t), sub: `${x.n} ${x.n === 1 ? tx('note') : tx('notes')}`, keep: true,
        run: () => { pal.input.value = '#' + x.tag; updatePalette(); },
      }));
      drawPalette([{ title: exact ? tx`Notes with #${t}` : '', items: notes }, { title: 'Tags', items: others }]);
      return;
    }
    const groups = [{ title: q ? tx('notes') : tx('Recently edited'), items: fileItems(q) }];
    if (q && canWrite() && !state.files.some(f => stripMd(f.path).toLowerCase() === q.toLowerCase())) {
      groups.push({ title: '', items: [{ icon: 'i-note-plus', create: true, title: tx`Create new note “${esc(q)}”`, sub: '', run: () => createNote(q) }] });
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

  // ---------- View & theme ----------
  function setView(v, { render = true } = {}) {
    if (liveEdit) finishLiveEdit(false);
    if (v !== 'edit' && v !== 'split') closeFind(false);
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
    $('#btnCodeWrap').hidden = v === 'edit';
    const ws = $('#workspace');
    ws.classList.remove('view-edit', 'view-split', 'view-preview', 'view-live');
    ws.classList.add('view-' + v);
    $('#toolbar').hidden = v === 'preview';
    $$('#viewSeg button').forEach(b => b.classList.toggle('on', b.dataset.view === v));
    const bl = $('#backlinks');
    // Live: first “Click to continue writing”, the backlinks below it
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
    paintTitleBar();
  }
  // Title bar of the installed app (and of some phone browsers) in the colour of the page
  function paintTitleBar() {
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    $$('meta[name=theme-color]').forEach(m => { m.content = bg; });
  }
  const rerenderDiagrams = () => { if (state.current && document.querySelector('.mermaid-box') && !liveEdit) renderView(); };
  const toggleTheme = () => {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    savePrefs({ theme: document.documentElement.dataset.theme });
    rerenderDiagrams();
  };

  // ---------- Designs (each user can choose) ----------
  const DESIGNS = [{"id": "standard", "name": "Warm", "desc": tx('The original design: warm paper white, indigo accent')}, {"id": "klar", "name": tx('Clear'), "desc": tx('Bright white with a strong blue, very tidy')}, {"id": "nord", "name": "Nord", "desc": tx('Cool blue-grey, calm and clear')}, {"id": "glas", "name": tx('Glass'), "desc": tx('Frosted glass surfaces over a soft gradient')}, {"id": "papier", "name": tx('Paper'), "desc": tx('Like a printed book: serif font, cream-coloured')}, {"id": "mono", "name": "Mono", "desc": tx('Pure black and white without colour, as reduced as possible')}, {"id": "brutal", "name": "Brutal", "desc": tx('Neo-brutalism: thick borders, hard shadows, strong colours')}, {"id": "terminal", "name": "Terminal", "desc": tx('Monospace font and phosphor green like in a terminal')}, {"id": "solar", "name": "Solarized", "desc": tx('The classic among developers: balanced contrasts')}, {"id": "neon", "name": "Neon", "desc": tx('Cyberpunk with glowing pink and violet')}, {"id": "pastell", "name": tx('Pastel'), "desc": tx('Soft and friendly: round corners, gentle colours')}, {"id": "wald", "name": tx('Forest'), "desc": tx('Earthy green and wood tones, relaxing')}, {"id": "ozean", "name": tx('Ocean'), "desc": tx('Teal and turquoise, fresh like seawater')}];
  const LAYOUTS = [
    { id: 'nahtlos', name: tx('Seamless'), desc: tx('All areas blend into each other – classic and space-saving.') },
    { id: 'karten', name: tx('Cards'), desc: tx('Every area floats as its own card with spacing and shadow – airy and modern.') },
  ];
  const currentLayout = () => document.documentElement.dataset.layout || 'nahtlos';
  const PAGES = [
    { id: 'sanft', name: tx('Soft surface'), desc: tx('A slightly lighter background behind the text – calm and unobtrusive. (Default)') },
    { id: 'blatt', name: tx('Sheet of paper'), desc: tx('The note lies on a darker background like a sheet of paper, with a fine border and shadow.') },
  ];
  const currentPage = () => document.documentElement.dataset.page || 'sanft';
  const WIDTHS = [
    { id: 'schmal', name: tx('Narrow'), desc: tx('640 px – like a book'), pic: 36 },
    { id: 'normal', name: 'Normal', desc: tx('760 px – pleasant to read (default)'), pic: 54 },
    { id: 'breit', name: tx('Wide'), desc: tx('1000 px – room for tables and code'), pic: 86 },
    { id: 'voll', name: tx('Full width'), desc: tx('uses all the space, table of contents collapsed'), pic: 94 },
  ];
  const currentWidth = () => document.documentElement.dataset.width || 'normal';
  const pageMaxPx = () => ({ schmal: 640, normal: 760, breit: 1000, voll: 760 })[currentWidth()] || 760;
  // Table of contents: “auto” = dock when there is room · “collapsed” = always collapsed (always collapsed at full width)
  const TOCS = [
    { id: 'auto', name: tx('Dock when there is room'), short: tx('docked') },
    { id: 'collapsed', name: tx('Always collapsed'), short: tx('collapsed') },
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
    el.textContent = `${tx('Contents')} ` + (full ? tx('collapsed') : TOCS.find(x => x.id === currentToc()).short);
    $('#btnToc').classList.toggle('locked', full);
    $('#btnToc').title = full ? tx('With “Full width” the table of contents is always collapsed') : tx('Table of contents: docked when there is room, or always collapsed');
  }
  $('#btnToc').addEventListener('mousedown', e => e.preventDefault());   // an open live paragraph stays open
  $('#btnToc').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect(), full = currentWidth() === 'voll';
    showMenu(r.right, r.top - 6, [
      { title: tx('Table of contents') },
      ...TOCS.map(x => ({ icon: (full ? x.id === 'collapsed' : x.id === currentToc()) ? 'i-check' : 'i-none', label: x.name + (full && x.id === 'auto' ? ` ${tx('– not with “Full width”')}` : ''),
        action: () => { if (full && x.id === 'auto') return toast(tx('With “Full width” the table of contents stays collapsed – choose another page width under “Appearance”.')); setToc(x.id, true); } })),
    ], { above: true, alignRight: true });
  });
  // Long lines in code blocks: on one line and scrollable (default) or wrapped as in the editor
  const currentCodeWrap = () => document.documentElement.dataset.codewrap === 'on';
  function setCodeWrap(on, save = false) {
    document.documentElement.dataset.codewrap = on ? 'on' : 'off';
    try { localStorage.setItem('mdn-codewrap', on ? 'on' : 'off'); } catch {}
    if (save) savePrefs({ codeWrap: on });
    const b = $('#btnCodeWrap');
    b.setAttribute('aria-pressed', on);
    b.setAttribute('aria-label', tx('Wrap long lines in code blocks'));
    b.title = on ? tx('Long lines in code blocks are wrapped – click to show them on one line') : tx('Long lines in code blocks stay on one line – click to wrap them');
    requestAnimationFrame(updatePageArea);
  }
  // What the Tab key writes. Lists and code that are already indented go on as they are
  const TAB_KEYS = [{ id: 'tab', name: tx('Tab') }, { id: 'spaces', name: tx('4 spaces') }];
  const currentTabKey = () => (document.documentElement.dataset.tabkey === 'spaces' ? 'spaces' : 'tab');
  function setTabKey(id, save = false) {
    document.documentElement.dataset.tabkey = id === 'spaces' ? 'spaces' : 'tab';
    try { localStorage.setItem('mdn-tabkey', currentTabKey()); } catch {}
    if (save) savePrefs({ tabKey: currentTabKey() });
    $('#tabKeyLabel').textContent = TAB_KEYS.find(x => x.id === currentTabKey()).name;
  }
  setTabKey((() => { try { return localStorage.getItem('mdn-tabkey'); } catch { return 'tab'; } })());
  $('#btnTabKey').addEventListener('mousedown', e => e.preventDefault());   // an open live paragraph stays open
  $('#btnTabKey').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect();
    showMenu(r.right, r.top - 6, [{ title: tx('The Tab key writes') },
      ...TAB_KEYS.map(x => ({ icon: x.id === currentTabKey() ? 'i-check' : 'i-none', label: x.name, action: () => setTabKey(x.id, true) }))], { above: true, alignRight: true });
  });
  // How a due date is written that is chosen in the calendar
  const dueFormat = () => { const f = store.get('dueFormat', 'iso'); return MDN_TASKS.FORMATS.includes(f) ? f : 'iso'; };
  const setDueFormat = (f, save = false) => { store.set('dueFormat', f); if (save) savePrefs({ dueFormat: f }); };
  // Dividing line between the line numbers and the text (Text and Split)
  const gutterLine = () => document.documentElement.dataset.gutter !== 'plain';
  function setGutterLine(on) {
    document.documentElement.dataset.gutter = on ? 'line' : 'plain';
    try { localStorage.setItem('mdn-gutter', on ? 'line' : 'plain'); } catch {}
  }
  setGutterLine((() => { try { return localStorage.getItem('mdn-gutter') !== 'plain'; } catch { return true; } })());
  $('#btnCodeWrap').addEventListener('mousedown', e => e.preventDefault());   // an open live paragraph stays open
  $('#btnCodeWrap').addEventListener('click', () => setCodeWrap(!currentCodeWrap(), true));
  setCodeWrap((() => { try { return localStorage.getItem('mdn-codewrap') === 'on'; } catch { return false; } })());
  // Version number in the icon bar (on by default). The number itself comes from the server with /api/me
  let versionOn = true;
  function setVersionShown(on) {
    const b = $('#btnVersion'), v = state.auth?.version;
    versionOn = on;
    store.set('version', on && v ? 'v' + v : '');   // for the next start, see index.html
    b.hidden = !on || !v;
    b.textContent = v ? 'v' + v : '';
  }
  $('#btnVersion').addEventListener('click', () => openAbout());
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
    paintTitleBar();
    try { localStorage.setItem('mdn-design', id); } catch {}
    requestAnimationFrame(() => typeof updatePageArea === 'function' && updatePageArea());
    // the editor measures font widths again (Terminal/Paper use other fonts)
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
  // ---------- Appearance in the text editor ----------
  const ED_STYLES = [
    { id: 'plain', label: tx('Plain text'), desc: tx('Everything the same size, without colours or emphasis') },
    { id: 'color', label: tx('Colours only'), desc: tx('Plain text, Markdown characters subtly coloured') },
    { id: 'styled', label: tx('Formatted'), desc: tx('With colours, large headings and visible bold/italic') },
  ];
  const lsGet = (k, def) => { try { const v = localStorage.getItem(k); return ED_STYLES.some(x => x.id === v) ? v : def; } catch { return def; } };
  // two separate settings: text editor (default “Plain text”) and editing paragraphs in Live (default “Formatted”)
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
  // The status bar shows the appearance of the current view
  function updateEdStyleLabel() {
    const id = state.view === 'live' ? liveStyle : edStyle;
    const el = $('#edStyleLabel'); if (el) el.textContent = ED_STYLES.find(x => x.id === id).label;
  }
  setEdStyle(edStyle, false);
  setLiveStyle(liveStyle, false);
  $('#btnEdStyle').addEventListener('mousedown', e => e.preventDefault());   // the live paragraph stays open when clicking
  $('#btnEdStyle').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect();
    const live = state.view === 'live', cur = live ? liveStyle : edStyle;
    showMenu(r.right, r.top - 6, [
      { title: live ? tx('When editing in Live') : tx('In the text editor') },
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
    if (typeof prefs.codeWrap === 'boolean' && prefs.codeWrap !== currentCodeWrap()) setCodeWrap(prefs.codeWrap);
    if (typeof prefs.gutterLine === 'boolean') setGutterLine(prefs.gutterLine);
    if (prefs.tabKey && prefs.tabKey !== currentTabKey()) setTabKey(prefs.tabKey);
    if (prefs.dueFormat) setDueFormat(prefs.dueFormat);
    if (prefs.design && prefs.design !== currentDesign()) { setDesign(prefs.design); changed = true; }
    if (prefs.theme && prefs.theme !== document.documentElement.dataset.theme) { setTheme(prefs.theme); changed = true; }
    if (changed) rerenderDiagrams();
  }
  const designPreview = (d, theme) => `
    <button class="dz-card${d.id === currentDesign() ? ' on' : ''}" title="${esc(d.desc)}" data-id="${d.id}" data-design="${d.id}" data-theme="${theme}" type="button">
      <span class="dz-shot">
        <span class="dz-rail"><i></i><i class="on"></i><i></i></span>
        <span class="dz-side"><i></i><i class="on"></i><i></i><i></i></span>
        <span class="dz-page">${tx('<b>Heading</b><i></i><i></i>')}<i class="s"></i><span class="dz-acc"></span><span class="dz-code"></span></span>
      </span>
      <span class="dz-meta"><strong>${esc(d.name)}</strong></span>
      <span class="dz-check"><svg><use href="#i-check"/></svg></span>
    </button>`;
  function openDesigns() {
    let theme = document.documentElement.dataset.theme || 'light';
    const before = { design: currentDesign(), theme, layout: currentLayout(), page: currentPage(), width: currentWidth(), toc: currentToc(), ed: edStyle, live: liveStyle, wrap: currentCodeWrap(), gutter: gutterLine(), tab: currentTabKey(), due: dueFormat(), version: versionOn };
    const styleRow = (key, label, cur) => `<div class="dz-es-row" data-es="${key}"><span class="dz-es-lbl">${label}</span>
        <div class="dz-es-opts">${ED_STYLES.map(x => `<button class="dz-es${x.id === cur ? ' on' : ''}" data-es-id="${x.id}" type="button" title="${esc(x.desc)}">
          <span class="dz-es-pic es-${x.id}"><b class="h"><i class="mk">##</i> ${tx('Title')}</b><b>${tx('Some')} <i class="mk">**</i><i class="st">${tx('bold')}</i><i class="mk">**</i> <i class="ln">Link</i></b></span>
          <strong>${esc(x.label)}</strong><small>${esc(x.desc)}</small>
          <span class="dz-check"><svg><use href="#i-check"/></svg></span></button>`).join('')}</div></div>`;
    const layoutCard = l => `<button class="dz-lay${l.id === currentLayout() ? ' on' : ''}" data-layout-id="${l.id}" type="button">
        <span class="dz-lay-pic dz-lay-${l.id}"><i class="r"></i><i class="p"></i><i class="m"><b></b><b></b><b class="s"></b></i></span>
        <span class="dz-meta"><strong>${esc(l.name)}</strong><small>${esc(l.desc)}</small></span>
        <span class="dz-check"><svg><use href="#i-check"/></svg></span></button>`;
    const m = modal({
      title: tx('Appearance'), wide: true,
      body: `<div class="dz-top"><span>${tx('Only applies to you and is saved in your account.')}</span>
          <div class="seg dz-mode"><button data-mode="light">${tx('Light')}</button><button data-mode="dark">${tx('Dark')}</button></div></div>
        <div class="dz-sec">${tx('Colours &amp; style')}</div>
        <div class="dz-grid"></div>
        <div class="dz-sec">${tx('Layout')}</div>
        <div class="dz-lays">${LAYOUTS.map(layoutCard).join('')}</div>
        <div class="dz-toc"><span class="dz-toc-lbl"><svg><use href="#i-info"/></svg>${tx('Version number in the icon bar')}</span>
          <div class="seg dz-toc-seg dz-version-seg"><button type="button" data-version="on">${tx('Show')}</button><button type="button" data-version="off">${tx('Hide')}</button></div></div>
        <div class="dz-sec">${tx('Writing surface')}</div>
        <div class="dz-lays dz-pages">${PAGES.map(pg => `<button class="dz-lay${pg.id === currentPage() ? ' on' : ''}" data-page-id="${pg.id}" type="button">
          <span class="dz-lay-pic dz-page-${pg.id}"><i class="m"><b></b><b></b><b class="s"></b><b></b></i></span>
          <span class="dz-meta"><strong>${esc(pg.name)}</strong><small>${esc(pg.desc)}</small></span>
          <span class="dz-check"><svg><use href="#i-check"/></svg></span></button>`).join('')}</div>
        <div class="dz-sec">${tx('Page width')}</div>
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
        <div class="dz-toc dz-tocrow"><span class="dz-toc-lbl"><svg><use href="#i-toc"/></svg>${tx('Table of contents')}</span>
          <div class="seg dz-toc-seg">${TOCS.map(t => `<button type="button" data-toc="${t.id}">${esc(t.name)}</button>`).join('')}</div>
          <small class="dz-toc-note">${tx('Applies to Narrow, Normal and Wide – with “Full width” it is always collapsed.</small>')}</div>
        <div class="dz-sec">${tx('Appearance while editing')}</div>
        <div class="dz-es-wrap">${styleRow('ed', tx('Text editor'), edStyle)}${styleRow('live', 'Live', liveStyle)}</div>
        <div class="dz-toc dz-wraprow"><span class="dz-toc-lbl"><svg><use href="#i-olist"/></svg>${tx('Line numbers')}</span>
          <div class="seg dz-toc-seg dz-gutter-seg"><button type="button" data-gutter-line="on">${tx('With a dividing line')}</button><button type="button" data-gutter-line="off">${tx('Without a line')}</button></div>
          <small class="dz-toc-note">${tx('Applies to Text and Split.')}</small></div>
        <div class="dz-toc dz-wraprow"><span class="dz-toc-lbl"><svg><use href="#i-tab"/></svg>${tx('The Tab key writes')}</span>
          <div class="seg dz-toc-seg dz-tab-seg">${TAB_KEYS.map(x => `<button type="button" data-tab-key="${x.id}">${esc(x.name)}</button>`).join('')}</div>
          <small class="dz-toc-note">${tx('Lists and code blocks that are already indented go on as they are. In YAML, it is always spaces.')}</small></div>
        <div class="dz-toc dz-wraprow"><span class="dz-toc-lbl"><svg><use href="#i-calendar"/></svg>${tx('The calendar writes due dates as')}</span>
          <div class="seg dz-toc-seg dz-due-seg">${MDN_TASKS.FORMATS.map(f => `<button type="button" data-due-format="${f}">${MDN_TASKS.writeDay('2027-01-31', f)}</button>`).join('')}</div>
          <small class="dz-toc-note">${tx('Typed dates are understood in every one of these ways. The plugin “Tasks” for Obsidian only understands the first one.')}</small></div>
        <div class="dz-toc dz-wraprow"><span class="dz-toc-lbl"><svg><use href="#i-wrap"/></svg>${tx('Long lines in code blocks')}</span>
          <div class="seg dz-toc-seg dz-wrap-seg"><button type="button" data-wrap="off">${tx('On one line')}</button><button type="button" data-wrap="on">${tx('Wrapped')}</button></div></div>`,
      foot: `<button class="btn" data-cancel>${tx('Cancel')}</button><button class="btn primary" data-save>${tx('Apply')}</button>`,
      onClose: () => { if (!saved) { setDesign(before.design); setTheme(before.theme); setLayout(before.layout); setPage(before.page); setWidth(before.width); setToc(before.toc); setEdStyle(before.ed, false); setLiveStyle(before.live, false); setCodeWrap(before.wrap); setGutterLine(before.gutter); setTabKey(before.tab); setDueFormat(before.due); setVersionShown(before.version); rerenderDiagrams(); } },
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
      setDesign(c.dataset.id);   // see it right away
      m.box.querySelectorAll('.dz-card').forEach(x => x.classList.toggle('on', x === c));
    };
    // Table of contents setting – locked with “Full width” (always collapsed there)
    const paintToc = () => {
      const full = currentWidth() === 'voll';
      m.box.querySelectorAll('[data-toc]').forEach(b => { b.classList.toggle('on', full ? b.dataset.toc === 'collapsed' : b.dataset.toc === currentToc()); b.disabled = full; });
      m.box.querySelector('.dz-tocrow').classList.toggle('locked', full);
    };
    paintToc();
    m.box.querySelector('.dz-tocrow .dz-toc-seg').onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; setToc(b.dataset.toc); paintToc(); };
    const paintWrap = () => m.box.querySelectorAll('[data-wrap]').forEach(b => b.classList.toggle('on', b.dataset.wrap === (currentCodeWrap() ? 'on' : 'off')));
    paintWrap();
    m.box.querySelector('.dz-wrap-seg').onclick = e => { const b = e.target.closest('button'); if (!b) return; setCodeWrap(b.dataset.wrap === 'on'); paintWrap(); };
    const paintGutter = () => m.box.querySelectorAll('[data-gutter-line]').forEach(b => b.classList.toggle('on', b.dataset.gutterLine === (gutterLine() ? 'on' : 'off')));
    paintGutter();
    m.box.querySelector('.dz-gutter-seg').onclick = e => { const b = e.target.closest('button'); if (!b) return; setGutterLine(b.dataset.gutterLine === 'on'); paintGutter(); };
    const paintTab = () => m.box.querySelectorAll('[data-tab-key]').forEach(b => b.classList.toggle('on', b.dataset.tabKey === currentTabKey()));
    paintTab();
    m.box.querySelector('.dz-tab-seg').onclick = e => { const b = e.target.closest('button'); if (!b) return; setTabKey(b.dataset.tabKey); paintTab(); };
    const paintDue = () => m.box.querySelectorAll('[data-due-format]').forEach(b => b.classList.toggle('on', b.dataset.dueFormat === dueFormat()));
    paintDue();
    m.box.querySelector('.dz-due-seg').onclick = e => { const b = e.target.closest('button'); if (!b) return; setDueFormat(b.dataset.dueFormat); paintDue(); };
    const paintVersion = () => m.box.querySelectorAll('[data-version]').forEach(b => b.classList.toggle('on', b.dataset.version === (versionOn ? 'on' : 'off')));
    paintVersion();
    m.box.querySelector('.dz-version-seg').onclick = e => { const b = e.target.closest('button'); if (!b) return; setVersionShown(b.dataset.version === 'on'); paintVersion(); };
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
      savePrefs({ design: currentDesign(), theme: document.documentElement.dataset.theme, layout: currentLayout(), page: currentPage(), width: currentWidth(), toc: currentToc(), editorStyle: edStyle, liveStyle, codeWrap: currentCodeWrap(), gutterLine: gutterLine(), tabKey: currentTabKey(), dueFormat: dueFormat(), showVersion: versionOn });
      m.close(); rerenderDiagrams();
      toast(`${tx('Saved:')} ` + DESIGNS.find(d => d.id === currentDesign()).name + ' · ' + LAYOUTS.find(l => l.id === currentLayout()).name + ' · ' + PAGES.find(x => x.id === currentPage()).name + ' · ' + WIDTHS.find(x => x.id === currentWidth()).name);
    };
  }
  $('#btnTheme').addEventListener('click', toggleTheme);
  setTheme(document.documentElement.dataset.theme || 'light');

  $('#btnMore').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect();
    const items = [
      { icon: 'i-focus', label: $('#app').classList.contains('focus') ? tx('Leave focus mode') : tx('Focus mode (Ctrl+.)'), action: () => toggleFocus() },
    ];
    if (canFind()) items.push({ icon: 'i-search', label: tx('Find and replace'), action: () => openFind() });
    // Without the status bar (reading, viewers, phone) its switch is here
    if (state.current && state.view !== 'edit' && !$('#statusbar').offsetParent)
      items.push({ icon: 'i-wrap', label: currentCodeWrap() ? tx('Don’t wrap long lines in code blocks') : tx('Wrap long lines in code blocks'), action: () => setCodeWrap(!currentCodeWrap(), true) });
    if (state.current) items.push({ icon: 'i-print', label: tx('Print or save as PDF'), action: printNote });
    if (state.current && !canWrite()) {
      const p = state.current.path;
      items.push('-', { icon: 'i-download', label: tx('Download as .md'), action: () => download(p) });
    } else if (state.current) {
      const p = state.current.path;
      items.push('-',
        { icon: 'i-rename', label: tx('Rename'), action: () => renamePrompt(p, 'file') },
        ...(inTemplates(p) ? [] : [{ icon: 'i-template', label: tx('Save as template'), action: () => saveAsTemplate(p) }]),
        { icon: 'i-copy', label: tx('Duplicate'), action: () => duplicate(p) },
        { icon: 'i-download', label: tx('Download as .md'), action: async () => { if (state.dirty) await save(); download(p); } },
        '-',
        { icon: 'i-trash', label: tx('Delete'), danger: true, action: () => deletePath(p, 'file') });
    }
    showMenu(r.right - 200, r.bottom + 6, items);
  });

  // ---------- Move paragraphs by drag & drop (live view) ----------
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
      g.title = tx('Drag to move');
      g.setAttribute('aria-label', tx('Move paragraph'));
      g.innerHTML = GRIP;
      b.prepend(g);
    });
  }

  // Put block si before block ti (ti === liveBlocks.length = at the end).
  // Deliberately two small changes (cut + insert) so that paragraphs in between
  // which someone else is writing in right now are not touched.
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

  // ---------- Editing together live ----------
  const collab = { session: null, binding: null, um: null, path: null, warned: false, saveFailed: false, fallbackTimer: null };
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
    cm.setOption('readOnly', 'nocursor'); // no typing until the first sync
    const s = new YCollab.CollabSession({
      path,
      user: { id: u.id, name: u.name || u.username, username: u.username, color: hexColor(u.username), mode: state.view === 'preview' ? 'read' : 'edit' },
      onStatus: st => collabStatus(st),
      onControl: msg => collabControl(msg),
      onSynced: restore => collabBind(restore),
      onReset: () => collabUnbind(),
    });
    s.awareness.setLocalStateField('mode', state.view === 'preview' ? 'read' : 'edit');
    s.awareness.on('change', () => { renderPresence(); markLiveBlocksSoon(); });
    collab.session = s;
    // WebSocket not possible (e.g. blocked by a proxy)? Then continue normally by saving.
    collab.fallbackTimer = setTimeout(() => {
      if (collab.session === s && !collab.binding) {
        stopCollab();
        cm.setOption('readOnly', canWrite() ? false : 'nocursor');
        if (!collab.warned) { collab.warned = true; toast(tx('Live collaboration is not available – notes are saved the normal way. (WebSockets blocked?)'), true); }
      }
    }, 6000);
  }
  // restore(origin, text): applies unsaved changes again after a server restart
  function collabBind(restore) {
    const s = collab.session;
    if (!s) return;
    if (!state.current || s.path !== state.current.path) { stopCollab(); return; } // safety net
    clearTimeout(collab.fallbackTimer);
    if (collab.binding) { setSaveState(state.dirty ? 'dirty' : '', state.dirty ? tx('Sending…') : tx('Connected live')); return; }
    if (liveEdit) finishLiveEdit(false);
    const cursor = cm.getCursor(), typed = cm.getValue(), at = cm.indexFromPos(cursor), top = cm.getScrollInfo().top, pvTop = activePane().scrollTop;
    state.loading = true;
    collab.binding = new YCollab.CodemirrorBinding(s.text, cm, s.awareness);
    state.loading = false;
    collab.um = new YCollab.Y.UndoManager(s.text, { trackedOrigins: new Set([collab.binding]), captureTimeout: 1000 });
    collab.um.on('stack-item-added', updateUndoButtons);
    collab.um.on('stack-item-popped', updateUndoButtons);
    cm.clearHistory();
    cm.setOption('readOnly', canWrite() && !s.readonly ? false : 'nocursor');
    cm.setCursor(cursor); cm.scrollTo(null, top);
    const restored = !!restore && restore(collab.binding, typed);
    if (restored) {
      // Keep the cursor at its place in the text, even if others have written something before it
      const now = cm.getValue();
      let same = 0; while (same < at && typed[same] === now[same]) same++;
      cm.setCursor(cm.posFromIndex(same === at ? at : Math.max(0, at + now.length - typed.length)));
      toast(tx('Connection restored – your changes were applied'));
    }
    state.dirty = restored;
    setSaveState(restored ? 'dirty' : '', restored ? tx('Sending…') : tx('Connected live'));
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
  // Notes that were closed while offline: their changes are still being sent in the background
  const unsent = new Set();
  function sendLater(s) {
    const name = stripMd(basename(s.path));
    unsent.add(s);
    s.finishInBackground(async (ok, text) => {
      unsent.delete(s);
      if (ok) { toast(tx`Your offline changes to “${name}” are saved now.`); refreshTagsSoon(); return loadOverviewSoon(); }
      const get = await dialog({ title: tx('Your offline changes could not be saved'), text: tx`“${name}” no longer exists at its previous place. You can download your version.`, ok: tx('Download'), cancel: tx('Discard') });
      if (get) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' })); a.download = name + '.md'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
    });
    toast(tx`Your changes to “${name}” will be sent as soon as the connection is back. Please keep this page open until then.`, true);
  }
  function stopCollab({ discard = false } = {}) {
    clearTimeout(collab.fallbackTimer);
    const s = collab.session;
    collabUnbind();
    if (s && s.unsynced && !s.online && !s.closed && !discard) sendLater(s);
    else if (s) s.destroy();
    collab.session = null; collab.saveFailed = false;
    collab.path = null;
    renderPresence();
  }
  let wasOffline = false;
  function collabStatus(st) {
    if (st === 'offline' && collab.binding) {
      setSaveState('error', tx('Offline – changes will be sent later'));
      if (!wasOffline) toast(tx('Connection lost – you can keep writing, everything will be sent later.'), true);
      wasOffline = true;
    } else if (st === 'online' && wasOffline) {
      wasOffline = false;
      toast(tx('Connected again'));
    } else if (st === 'error') {
      stopCollab({ discard: true });   // the text stays in the editor and is saved the normal way
      cm.setOption('readOnly', canWrite() ? false : 'nocursor');
    }
  }
  function collabControl(msg) {
    if (msg.type === 'savefailed') {
      collab.saveFailed = true;
      setSaveState('error', tx('Error while saving'));
      toast(tx('The server can’t save this note right now (disk full?). It keeps trying – please don’t close this page yet.'), true);
    } else if (msg.type === 'saved') {
      collab.saveFailed = false;
      state.dirty = !!collab.session?.unsynced;   // something was written in the meantime? Then another message follows
      if (!state.dirty) setSaveState('', tx('Saved'));
      if (state.current && msg.lastEdit) { state.current.lastEdit = msg.lastEdit; renderLastEdit(); }
      if (msg.mtime && state.current) state.current.mtime = msg.mtime;
      refreshTagsSoon(); loadOverviewSoon();
    } else if (msg.type === 'renamed' && state.current) {
      state.current.path = msg.path;
      history.replaceState(null, '', '#/' + encPath(msg.path));
      document.title = stripMd(basename(msg.path)) + ' – MD Notes';
      renderCrumbs(); refreshTree();
    } else if (msg.type === 'gone') {
      toast(tx('This note was moved to a private area and is no longer visible to you.'), true);
      showEmpty(); refreshTree();
    } else if (msg.type === 'deleted') {
      toast(tx('This note was deleted and is now in the trash.'), true);
      showEmpty(); refreshTree();
    } else if (msg.type === 'external') {
      toast(msg.conflict ? tx('The file was changed elsewhere at the same time – the version on the server was used.') : tx('Applied a change from elsewhere'), !!msg.conflict);
    } else if (msg.type === 'error') {
      toast(msg.message, true);
    }
  }
  // Your own presence (reading / editing / which paragraph)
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
    el.innerHTML = list.slice(0, 5).map(o => `<span class="pr-av${o.mode === 'edit' ? ' editing' : ''}" style="--pc:${esc(o.user.color)}" title="${esc(o.user.name)} – ${o.mode === 'edit' ? tx('is editing') : tx('is reading')}">${esc(initialsOf(o.user.name))}</span>`).join('')
      + (list.length > 5 ? `<span class="pr-more">+${list.length - 5}</span>` : '');
  }
  // In the live view: mark paragraphs others are working on
  // Spacing in Live as in the reading view: every paragraph is a block of its own, so the margins of the elements
  // no longer collapse as usual. Here, the larger of the two margins is set for each block boundary.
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
      // the block has 1px of padding at the top and bottom – subtract it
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

  // ---------- Trash ----------
  async function openTrash() {
    const m = modal({ title: tx('Trash'), wide: true, body: `<div class="h-empty">${tx('Loading…')}</div>`, foot: `<button class="btn danger" data-empty>${tx('Empty trash')}</button>` });
    const emptyBtn = m.box.querySelector('[data-empty]');
    const load = async () => {
      let items, days;
      try { ({ items, days } = await api('GET', '/api/trash')); } catch (e) { m.box.querySelector('.m-body').innerHTML = `<div class="m-err">${esc(e.message)}</div>`; return; }
      emptyBtn.hidden = !items.length;
      m.box.querySelector('.m-body').innerHTML = items.length ? `<div class="trash-list">${items.map((it, i) => `
        <div class="trash-row" data-i="${i}"><svg><use href="#${it.dir ? 'i-folder' : /\.md$/i.test(it.path) ? 'i-file' : 'i-attach'}"/></svg>
          <div class="tr-main"><b>${esc(it.dir ? basename(it.path) : stripMd(basename(it.path)))}</b>
          <span>${tx`${esc(displayDir(it.path))} · deleted ${esc(it.time ? relTime(it.time) : '')}${it.by ? tx` by ${esc(it.by)}` : ''}`}</span></div>
          <button class="btn" data-restore><svg style="width:15px;height:15px;vertical-align:-3px;margin-right:4px"><use href="#i-restore"/></svg>${tx('Restore')}</button>
          <button class="icon-btn" data-purge title="${tx('Delete forever')}"><svg><use href="#i-trash"/></svg></button></div>`).join('')}</div>
          <p class="trash-note">${days ? `${days === 1 ? tx('After one day in the trash, files are deleted forever.') : tx`After ${days} days in the trash, files are deleted forever.`} ` : ''}${tx('Deleted files are in the hidden folder <code>.trash</code> of your notes folder. You can also find older versions in the Git history.')}</p>`
        : `<div class="trash-empty"><svg><use href="#i-trash"/></svg>${tx('The trash is empty.')}</div>`;
      m.box.querySelectorAll('.trash-row').forEach(row => {
        const it = items[+row.dataset.i];
        row.querySelector('[data-restore]').onclick = async () => {
          if (isPrivate(it.path) && !(await confirmPrivate('restore'))) return;
          try {
            const r = await api('POST', '/api/trash/restore', { id: it.id });
            toast(tx`“${basename(r.path)}” restored`);
            await refreshTree(); load();
            if (!it.dir) revealInTree(r.path);
          } catch (e) { toast(e.message, true); }
        };
        row.querySelector('[data-purge]').onclick = async () => {
          const ok = await dialog({ title: tx('Delete forever?'), text: tx`“${basename(it.path)}” will be deleted permanently.`, ok: tx('Delete forever'), danger: true });
          if (!ok) return;
          try { await api('DELETE', '/api/trash?id=' + encodeURIComponent(it.id)); toast(tx('Deleted forever')); await refreshTree(); load(); } catch (e) { toast(e.message, true); }
        };
      });
    };
    emptyBtn.onclick = async () => {
      const ok = await dialog({ title: tx('Empty the trash?'), text: tx('All files in the trash will be deleted permanently.'), ok: tx('Empty'), danger: true });
      if (!ok) return;
      try { const r = await api('DELETE', '/api/trash?all=1'); toast(tx`${r.removed} ${r.removed === 1 ? tx('item') : tx('items')} deleted`); await refreshTree(); load(); } catch (e) { toast(e.message, true); }
    };
    load();
  }
  $('#btnTrash').addEventListener('click', () => { closePanelMobile(); openTrash(); });

  // ---------- Focus mode ----------
  function toggleFocus(on) {
    const app = $('#app');
    on = on ?? !app.classList.contains('focus');
    app.classList.toggle('focus', on);
    setTimeout(() => { cm.refresh(); updateOutlineMode(); }, 0);
    if (on) toast(tx('Focus mode – Esc or Ctrl+. to leave'));
  }
  $('#focusExit').addEventListener('click', () => toggleFocus(false));

  // ---------- Mobile ----------
  const closeSidebarMobile = () => closePanelMobile();
  $('#btnMenu').addEventListener('click', () => openPanel('files', true));
  $('#sbBackdrop').addEventListener('click', () => closePanelMobile());

  // ---------- Buttons ----------
  $('#btnNewNote').addEventListener('click', () => newNotePrompt());
  $('#btnSave').addEventListener('click', async () => {
    if (!state.current) return;
    const wasDirty = state.dirty;
    await save(true);
    if (!state.dirty) toast(wasDirty ? tx('Saved') : tx('Everything is saved'));
  });
  $('#btnNewFolder').addEventListener('click', () => newFolderPrompt());
  $('#btnRefresh').addEventListener('click', async () => { await refreshTree(); toast(tx('Refreshed')); });

  // ---------- Keyboard shortcuts ----------
  document.addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey, free = $('#dialog').hidden && $('#modal').hidden && $('#history').hidden && $('#palette').hidden;
    if (!find.el.hidden && free && (e.key === 'F3' || (mod && e.key.toLowerCase() === 'g'))) { e.preventDefault(); findNext(e.shiftKey ? -1 : 1); return; }
    if (!mod) {
      // Esc leaves focus mode – but not if Esc is currently closing a live block or a window
      if (e.key === 'Escape' && $('#app').classList.contains('focus') && !liveEdit && !e.target.closest('.CodeMirror, input, textarea')
        && free) toggleFocus(false);
      return;
    }
    const k = e.key.toLowerCase();
    const inField = e.target.closest('.CodeMirror, input, textarea, select');
    if ((k === 'z' || k === 'y') && !inField && state.current && canWrite() && $('#history').hidden && $('#modal').hidden && $('#dialog').hidden) {
      e.preventDefault();
      if (k === 'y' || e.shiftKey) doRedo(); else doUndo();
      return;
    }
    // Ctrl+H deletes a character on a Mac, ⌘H hides the app – there, it is ⌥⌘F
    if (canFind() && free && !e.shiftKey && (e.code === 'KeyF' || k === 'f' || (k === 'h' && !IS_MAC))) { e.preventDefault(); openFind(k === 'h' || e.altKey); return; }
    if (k === 'f' && e.shiftKey) { e.preventDefault(); openPanel('search', true); return; }
    if (k === 's') { e.preventDefault(); save(true); }
    else if (k === 'k' || (k === 'p' && !e.shiftKey)) { e.preventDefault(); pal.el.hidden ? openPalette() : closePalette(); }
    else if (k === 'e') { e.preventDefault(); if (state.current && canWrite()) setView(state.view === 'preview' ? state.editView : 'preview'); }
    else if (k === 'n' && e.altKey) { e.preventDefault(); if (canWrite()) newNotePrompt(); }
    else if (k === '.' ) { e.preventDefault(); toggleFocus(); }
  });

  // When returning to the tab: apply external changes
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
      toast(tx('Loaded changes from elsewhere'));
    }
  });



  // ---------- Minimap (headings on the right edge) ----------
  const ol = { closed: new Set(), heads: [], hideT: 0 };
  const activeRoot = () => state.view === 'live' ? $('#live') : $('#preview');
  const activePane = () => state.view === 'live' ? $('#livePane') : state.view === 'edit' ? cm.getScrollerElement() : $('#previewPane');
  // Text mode: headings directly from the source text (H1–H3, without code blocks, front matter and quotes)
  function sourceHeads() {
    const out = [], n = cm.lineCount();
    let i = 0, fence = null;
    if (cm.getLine(0) === '---') { for (i = 1; i < n && cm.getLine(i) !== '---'; i++); i++; }
    for (; i < n; i++) {
      const t = cm.getLine(i), f = t.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; continue; }
      const m = !fence && t.match(/^\s{0,3}(#{1,3})\s+(.*?)\s*#*\s*$/);
      if (!m) continue;
      const text = headingText(m[2]);
      if (!text) continue;
      const line = i;
      out.push({ tagName: 'H' + m[1].length, id: 'src-' + line, textContent: text, line,
        getBoundingClientRect: () => ({ top: cm.heightAtLine(line, 'window') }) });   // known line heights instead of measuring – fast even with thousands of headings
    }
    return out;
  }

  function buildOutline() {
    const root = activeRoot();
    if (!state.current) { ol.heads = []; return updateOutlineMode(); }
    const heads = state.view === 'edit' ? sourceHeads()
      : [...root.querySelectorAll('h1, h2, h3')].filter(h => !h.closest('.spoiler-body, .cmt-box, .callout') && h.textContent.trim());
    ol.heads = heads;
    // While typing, the outline usually doesn't change – then don't rebuild anything
    const key = (state.current.path) + '\n' + heads.map(h => h.tagName + h.id + '\t' + h.textContent).join('\n');
    if (key === ol.key && $('#olTree').firstChild) { updateOutlineMode(); spy(); return; }
    ol.key = key;
    const minLevel = heads.length ? Math.min(...heads.map(h => +h.tagName[1])) : 1;
    // Lines: length depends on the level
    $('#minimap').innerHTML = heads.map((h, i) => {
      const lv = +h.tagName[1] - minLevel;
      return `<button class="mm-tick l${lv}" data-id="${esc(h.id)}" title="${esc(h.textContent.trim())}" style="width:${[18, 12, 8, 6][lv] || 6}px"></button>`;
    }).join('');
    // nested list for the hover view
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
          <button class="ol-tog${n.children.length ? '' : ' none'}" type="button" tabindex="-1" aria-label="${tx('Expand/collapse')}"><svg><use href="#i-chev"/></svg></button>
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
    // enough room: text column (depending on the page width) + table of contents (280px) + margins.
    // With “Full width” the room belongs to the text: the table of contents stays collapsed there (minimap).
    // Text mode needs a bit more room (line numbers)
    // Text: column width (--edit-half × 2) + line numbers + margins + table of contents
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

  // Line (0-based) of the nth heading in the source text – code blocks are skipped
  function headingLine(n) {
    let fence = null, k = 0;
    for (let i = 0; i < cm.lineCount(); i++) {
      const t = cm.getLine(i), f = t.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; continue; }
      if (!fence && /^\s{0,3}#{1,6}(\s|$)/.test(t)) { if (k === n) return i; k++; }
    }
    return -1;
  }
  // Target of a link such as [[Note#Heading]], [[Note#Heading#Heading below it]] or [text](Note.md#heading)
  function goToHeading(heading, smooth = true) {
    const all = [...activeRoot().querySelectorAll('h1, h2, h3, h4, h5, h6')].filter(h => h.id);
    const bare = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');   // other apps and GitHub leave out some characters
    let at = -1;
    for (const part of heading.split('#').filter(s => s.trim())) {
      const slug = headingSlug(part), next = all.slice(at + 1);
      let i = next.findIndex(h => h.id === part || headingSlug(h.textContent) === slug);
      if (i < 0) i = next.findIndex(h => h.id === 'h-' + slug);   // the second heading with the same text ends with “-2”
      if (i < 0) i = next.findIndex(h => bare(h.textContent) === bare(part));
      if (i < 0) { at = -1; break; }
      at += i + 1;
    }
    if (at >= 0) scrollToHeading(all[at].id, smooth);
    else if (activeRoot().querySelector('#' + CSS.escape(heading))) scrollToHeading(heading, smooth);
    else toast(tx`This note has no heading “${heading}”.`);
  }
  function scrollToHeading(id, smooth = true) {
    if (state.view === 'edit') {
      const h = ol.heads.find(x => x.id === id);
      if (!h) return;
      cm.scrollTo(null, Math.max(0, cm.heightAtLine(h.line, 'local') - 16));
      cm.setCursor({ line: h.line, ch: 0 });
      setActive(id);
      return;
    }
    // Read and Live contain the same heading IDs – search in the visible view
    const pane = activePane();
    const el = pane.querySelector('#' + CSS.escape(id)) || document.getElementById(id);
    if (!el) return;
    const top = pane.scrollTop + el.getBoundingClientRect().top - pane.getBoundingClientRect().top - 16;
    if (state.view === 'split') {
      // Split: set both sides directly to the heading without the synchronisation interfering
      clearTimeout(jumpLock); jumpLock = setTimeout(() => { jumpLock = 0; }, 250);
      pane.scrollTop = top;
      // count all headings as in the source text (in quotes/callouts they start with “>” and don't count)
      const all = [...pane.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter(h => !h.closest('blockquote, .callout'));
      const idx = all.indexOf(el), line = idx >= 0 ? headingLine(idx) : -1;
      if (line >= 0) {
        cm.scrollTo(null, Math.max(0, cm.heightAtLine(line, 'local') - 16));
        cm.setCursor({ line, ch: 0 });
      }
    } else pane.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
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
  // Text mode: update the table of contents while typing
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

  // ---------- Icon bar & panels ----------
  const PANELS = ['files', 'search', 'tags', 'comments'];
  const isMobile = () => matchMedia('(max-width: 860px)').matches;
  state.panel = PANELS.includes(store.get('panel', 'files')) ? store.get('panel', 'files') : (store.get('panel', 'files') === null ? null : 'files');
  function setRailActive() {
    $$('.rail-btn[data-rail]').forEach(b => {
      const r = b.dataset.rail;
      if (r === 'home' || r === 'tasks') { b.classList.toggle('here', !state.current && state.page === r && !(isMobile() && $('#app').classList.contains('pn-open'))); return; }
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
    if (b.dataset.rail === 'tasks') return showTasks();
    openPanel(b.dataset.rail);
  });
  $('#railLogo').addEventListener('click', () => showHome());

  // Search in the panel
  const panelSearch = debounce(async () => {
    const q = $('#panelSearch').value.trim();
    const box = $('#panelSearchResults');
    if (!q) { box.innerHTML = `<div class="pn-empty">${tx('Type to search all notes.')}</div>`; return; }
    if (q.startsWith('#')) {
      const t = q.slice(1).toLowerCase();
      const hits = Object.entries(tags.files).filter(([, ts]) => ts.some(x => x.startsWith(t))).map(([p]) => p);
      box.innerHTML = hits.length ? hits.map(p => `<button class="pn-item" data-path="${esc(p)}"><b>${esc(stripMd(basename(p)))}</b><span>${esc((tags.files[p] || []).map(x => '#' + x).join(' '))}</span></button>`).join('') : `<div class="pn-empty">${tx('No note with this tag.')}</div>`;
      return;
    }
    try {
      const { results } = await api('GET', '/api/search?q=' + encodeURIComponent(q));
      if ($('#panelSearch').value.trim() !== q) return;
      box.innerHTML = results.length ? results.map(r => `
        <div class="pn-group"><button class="pn-item" data-path="${esc(r.path)}"><b>${highlight(stripMd(basename(r.path)), q)}</b><span>${esc(displayPath(dirname(r.path)))}</span></button>
        ${r.hits.map(h => `<button class="pn-hit" data-path="${esc(r.path)}" data-line="${h.line}"><i>${h.line}</i>${highlight(h.text, q)}</button>`).join('')}</div>`).join('')
        : `<div class="pn-empty">${tx('Nothing found.')}</div>`;
    } catch (e) { box.innerHTML = `<div class="pn-empty">${esc(e.message)}</div>`; }
  }, 200);
  $('#panelSearch').addEventListener('input', panelSearch);
  $('#panelSearchResults').addEventListener('click', e => {
    const b = e.target.closest('[data-path]');
    if (!b) return;
    closePanelMobile();
    openFile(b.dataset.path, b.dataset.line ? { line: +b.dataset.line } : {});
  });

  // ---------- Home page (dashboard) & open comments ----------
  let overview = null;
  async function loadOverview() {
    const onTasks = !state.current && state.page === 'tasks' ? loadTasks() : null;
    try { overview = await api('GET', '/api/dashboard?today=' + today()); } catch { return; }
    renderComments();
    $('#taskDot').hidden = !overview.dueCount;
    if (!state.current) renderDashboard();
    await onTasks;
  }
  const loadOverviewSoon = debounce(loadOverview, 1500);

  function renderComments() {
    const c = overview ? overview.comments : [];
    $('#commentDot').hidden = !c.length;
    $('#commentTotal').textContent = c.length || '';
    $('#commentList').innerHTML = c.length ? c.map((k, i) => `
      <button class="pn-cmt" data-i="${i}"><span class="pn-cmt-meta">${esc(k.author || tx('Comment'))}${k.date ? ' · ' + esc(k.date) : ''}</span>
      <span class="pn-cmt-text">${esc(k.text) || tx('(empty)')}</span><span class="pn-cmt-note">${esc(stripMd(basename(k.path)))}</span></button>`).join('')
      : `<div class="pn-empty">${tx('No open comments.')}</div>`;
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
    const greet = h < 5 ? tx('Good night') : h < 11 ? tx('Good morning') : h < 18 ? tx('Hello') : tx('Good evening');
    const first = (u.name || u.username).split(' ')[0];
    const date = new Date().toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' });
    const box = (title, count, body, cls = '') => `<section class="db-box ${cls}"><div class="db-title"><span>${title}</span>${count !== '' ? `<span>${count}</span>` : ''}</div>${body}</section>`;
    const recent = o.recent.length ? o.recent.map(r => {
      const le = r.lastEdit || {};
      const who = le.name || tx('elsewhere');
      return `<button class="db-row" data-open="${esc(r.path)}"><svg class="db-ico"><use href="#i-file"/></svg>
        <span class="db-main"><b>${esc(stripMd(basename(r.path)))}</b><span>${isPrivate(r.path) ? '<svg class="db-lock"><use href="#i-lock"/></svg>' : ''}${esc(displayDir(r.path))}</span></span>
        <span class="avatar sm" style="background:${avatarColor(who)}" title="${esc(who)}">${esc(initialsOf(who))}</span>
        <span class="db-time" title="${esc(fmtDate(le.time || r.mtime))}">${esc(relTime(le.time || r.mtime))}</span></button>`;
    }).join('') : `<div class="pn-empty">${tx('No notes yet.')}</div>`;
    const tasks = o.tasks.length ? o.tasks.map((t, i) => taskRow(t, i)).join('')
      + (o.taskCount > o.tasks.length ? `<div class="db-more"><button type="button" data-all-tasks>${tx`+ ${o.taskCount - o.tasks.length} more`}</button></div>` : '')
      : `<div class="pn-empty">${tx('All done. 🎉')}</div>`;
    const comments = o.comments.length ? o.comments.slice(0, 4).map((k, i) => `
      <button class="db-cmt" data-cmt="${i}"><span>${esc(k.author || tx('Comment'))} · ${esc(stripMd(basename(k.path)))}</span><b>${esc(k.text.split('\n')[0]) || tx('(empty)')}</b></button>`).join('')
      : `<div class="pn-empty">${tx('No open comments.')}</div>`;
    const tagsHtml = o.tags.length ? o.tags.slice(0, 30).map(t => `<button class="tag-chip" data-tag="${esc(t.tag)}" style="--tag-h:${tagHue(t.tag)}">${esc(t.tag)} <i>${t.n}</i></button>`).join('') : `<div class="pn-empty">${tx('No tags yet.')}</div>`;
    const favs = state.favorites.map(p => `<button class="db-fav" data-open="${esc(p)}" title="${esc(displayPath(p))}"><svg><use href="#i-star"/></svg><span class="db-main"><b>${esc(stripMd(basename(p)))}</b><span>${isPrivate(p) ? '<svg class="db-lock"><use href="#i-lock"/></svg>' : ''}${esc(displayDir(p))}</span></span></button>`).join('');
    d.innerHTML = `
      <div class="db-wrap">
        <header class="db-head">
          <div><h1>${greet}, ${esc(first)}</h1>
            <p>${tx`${esc(date)} · ${o.notes} ${o.notes === 1 ? tx('note') : tx('notes')} · ${o.taskCount} open ${o.taskCount === 1 ? tx('task') : tx('tasks')}`}</p></div>
          <div class="db-actions write-only">
            <button class="pill-btn" id="dbJournal"><svg><use href="#i-calendar"/></svg><span>${tx('Daily note')}</span></button>
            <button class="pill-btn primary" id="dbNew"><svg><use href="#i-plus"/></svg><span>${tx('New note')}</span></button>
          </div>
        </header>
        <button class="db-search" id="dbSearch"><svg><use href="#i-search"/></svg><span>${tx('Search notes, enter #tag or create a new note…')}</span>${tx('<kbd>Ctrl K</kbd>')}</button>
        <div class="db-grid">
          ${favs ? box(tx('Favourites'), state.favorites.length, `<div class="db-favs">${favs}</div>`, 'db-wide') : ''}
          ${box(tx('Recently edited'), '', recent, 'db-recent')}
          <div class="db-col">
            ${box(`<button type="button" class="db-link" data-all-tasks>${tx('Open tasks')}</button>`, o.taskCount, tasks)}
            ${box(tx('Open comments'), o.comments.length, comments)}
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
    if (t.closest('[data-all-tasks]')) return showTasks();
    const tag = t.closest('[data-tag]'); if (tag) return openTag(tag.dataset.tag);
    const cmt = t.closest('[data-cmt]'); if (cmt) return openComment(overview.comments[+cmt.dataset.cmt]);
    const op = t.closest('[data-open]'); if (op) return openFile(op.dataset.open, op.dataset.line ? { line: +op.dataset.line } : {});
    taskClick(t, overview.tasks, true);
  });

  // ---------- Tasks: due dates and the page with all tasks ----------
  const TASK_RE = /^([\s>]*(?:(?:[-*+]|\d+[.)])\s+)+\[[ xX]\]\s+)(.*)$/;   // also in quotes and callouts
  const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = () => isoDay(new Date());
  const dayOf = (iso, plus = 0) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d + plus); };
  const plusDays = (iso, n) => isoDay(dayOf(iso, n));
  function dayLabel(iso) {
    const t = today();
    if (iso === t) return tx('Today');
    if (iso === plusDays(t, 1)) return tx('Tomorrow');
    if (iso === plusDays(t, -1)) return tx('Yesterday');
    const near = iso > plusDays(t, -180) && iso < plusDays(t, 180);   // further away, the year belongs to it
    return dayOf(iso).toLocaleDateString(LOC, { day: 'numeric', month: 'short', ...(near ? {} : { year: 'numeric' }) });
  }
  // Date as a small button, without one only the calendar. Viewers only see the date
  function dueChip(due, { done = false, empty = false } = {}) {
    const cls = !due ? ' none' : done ? '' : due < today() ? ' over' : due === today() ? ' today' : '';
    const title = due ? dayOf(due).toLocaleDateString(LOC, { dateStyle: 'full' }) + (canWrite() ? ` – ${tx('change date')}` : '') : tx('Set a due date');
    if (!due && (!empty || !canWrite())) return '';
    return `<button type="button" class="due${cls}" title="${esc(title)}"${canWrite() ? '' : ' disabled'}><svg><use href="#i-calendar"/></svg>${due ? `<span>${esc(dayLabel(due))}</span>` : ''}</button>`;
  }
  // Date of a task in the open note. line: from 0
  async function askDue(at, line) {
    const text = cm.getLine(line), m = TASK_RE.exec(text || '');
    if (!m) return;
    const due = await pickDate(at.getBoundingClientRect(), MDN_TASKS.dueOf(m[2]));
    if (due === undefined) return;
    if (cm.getLine(line) !== text) return toast(tx('The task was changed in the meantime. Please reload.'), true);
    undoStep(() => cm.replaceRange(m[1] + MDN_TASKS.withDue(m[2], due, dueFormat()), { line, ch: 0 }, { line, ch: text.length }, 'due'));
    renderView();
  }

  // Small calendar. r: place on the screen. Returns the day, '' to remove the date, undefined if it was closed
  function pickDate(r, current) {
    $('.date-pop')?.dispatchEvent(new Event('leave'));
    return new Promise(resolve => {
      const el = document.createElement('div'), before = document.activeElement, t = today();
      let day = current || t;
      el.className = 'date-pop';
      el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', tx('Due date'));
      const nextMonday = plusDays(t, (8 - dayOf(t).getDay()) % 7 || 7);
      const quick = [[t, tx('Today')], [plusDays(t, 1), tx('Tomorrow')], [nextMonday, tx('Next Monday')]];
      const weekdays = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i));   // a Monday and the days after it
      const draw = focus => {
        const d = dayOf(day), first = new Date(d.getFullYear(), d.getMonth(), 1), start = isoDay(new Date(d.getFullYear(), d.getMonth(), 1 - (first.getDay() + 6) % 7));
        el.innerHTML = `<div class="dp-quick">${quick.map(([v, l]) => `<button type="button" data-day="${v}">${esc(l)}</button>`).join('')}</div>
          <div class="dp-head"><button type="button" class="icon-btn sm" data-month="-1" title="${tx('Previous month')}"><svg><use href="#i-chev"/></svg></button>
            <b aria-live="polite">${esc(first.toLocaleDateString(LOC, { month: 'long', year: 'numeric' }))}</b>
            <button type="button" class="icon-btn sm" data-month="1" title="${tx('Next month')}"><svg><use href="#i-chev"/></svg></button></div>
          <div class="dp-grid">${weekdays.map(w => `<span>${esc(w.toLocaleDateString(LOC, { weekday: 'short' }).slice(0, 2))}</span>`).join('')}${Array.from({ length: 42 }, (_, i) => plusDays(start, i)).map(v =>
            `<button type="button" data-day="${v}" tabindex="${v === day ? 0 : -1}" class="${[v.slice(0, 7) !== day.slice(0, 7) && 'other', v === t && 'today', v === current && 'on'].filter(Boolean).join(' ')}" aria-label="${esc(dayOf(v).toLocaleDateString(LOC, { dateStyle: 'full' }))}">${+v.slice(8)}</button>`).join('')}</div>
          ${current ? `<button type="button" class="dp-none" data-day="">${tx('Remove date')}</button>` : ''}`;
        if (focus) el.querySelector(`.dp-grid [data-day="${day}"]`).focus();
      };
      const done = v => {
        document.removeEventListener('mousedown', outside, true); window.removeEventListener('resize', leave);
        el.remove(); before?.focus?.({ preventScroll: true }); resolve(v);
      };
      const leave = () => done(undefined), outside = e => { if (!el.contains(e.target)) leave(); };
      const month = n => { const d = dayOf(day); day = isoDay(new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate()))); draw(true); };
      el.addEventListener('leave', leave);
      el.addEventListener('click', e => {
        const b = e.target.closest('button');
        if (b?.dataset.month) month(+b.dataset.month); else if (b) done(b.dataset.day);
      });
      el.addEventListener('keydown', e => {
        e.stopPropagation();
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
        if (e.key === 'Escape') { e.preventDefault(); leave(); }
        else if (step && e.target.closest('.dp-grid')) { e.preventDefault(); day = plusDays(day, step); draw(true); }
        else if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); month(e.key === 'PageUp' ? -1 : 1); }
      });
      document.body.appendChild(el);
      draw();
      el.style.left = Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8)) + 'px';
      el.style.top = (r.bottom + 6 + el.offsetHeight > innerHeight - 8 ? Math.max(8, r.top - el.offsetHeight - 6) : r.bottom + 6) + 'px';
      draw(true);
      document.addEventListener('mousedown', outside, true); window.addEventListener('resize', leave);
    });
  }

  const INLINE_TAG = /(^|\s)#([\p{L}\p{N}_][\p{L}\p{N}_\-/]*)/gu;
  // Row with a task, on the home page and on the page with all tasks. i: number in the list
  function taskRow(t, i, { done = false, empty = false } = {}) {
    const text = MDN_TASKS.withDue(t.text, ''), tags = [...text.matchAll(INLINE_TAG)].map(m => m[2].toLowerCase());
    return `<div class="db-row db-task${done ? ' done' : ''}"><input type="checkbox" data-task="${i}" ${canWrite() ? '' : 'disabled'} ${done ? 'checked' : ''} aria-label="${tx('Done')}">
      <span class="db-main"><b>${esc(text.replace(/[*_`~]/g, '').replace(INLINE_TAG, '').trim())}${tags.map(k => ` <span class="tag-pill" data-tag="${esc(k)}" style="--tag-h:${tagHue(k)}">${esc(k)}</span>`).join('')}</b></span>
      <span class="db-due" data-due-of="${i}">${dueChip(t.due, { done, empty })}</span><button class="db-src" data-open="${esc(t.path)}" data-line="${t.line + 1}" title="${esc(displayPath(t.path))}">${esc(stripMd(basename(t.path)))}</button></div>`;
  }
  // Click in such a list: tick, or change the date
  async function taskClick(t, list, done) {
    const cb = t.closest('[data-task]'), chip = t.closest('.due');
    if (cb) {
      const task = list[+cb.dataset.task];
      cb.disabled = true;
      try {
        await api('POST', '/api/task', { path: task.path, line: task.line, text: task.text, done });
        cb.closest('.db-task').classList.toggle('done', done);
        toast(`${done ? tx('Done:') : tx('Open again:')} ` + MDN_TASKS.withDue(task.text, '').slice(0, 40));
        setTimeout(loadOverview, 600);
      } catch (err) { toast(err.message, true); cb.checked = !done; cb.disabled = false; }
    } else if (chip) {
      const task = list[+chip.parentNode.dataset.dueOf], due = await pickDate(chip.getBoundingClientRect(), task.due);
      if (due === undefined || due === task.due) return;
      try { await api('POST', '/api/task', { path: task.path, line: task.line, text: task.text, due, format: dueFormat() }); } catch (err) { toast(err.message, true); }
      loadOverview();
    }
  }

  const ROWS = 200;   // tasks that are drawn at once
  const tk = { list: [], turn: 0, done: false, rows: ROWS, loaded: false, ...store.get('taskFilter', { folder: '', tag: '' }) };
  async function loadTasks() {
    const turn = ++tk.turn;
    let r; try { r = await api('GET', '/api/tasks?done=' + (tk.done ? 1 : 0)); } catch (e) { if (!tk.loaded) $('#tasksPage').innerHTML = `<div class="db-wrap"><div class="pn-empty">${esc(e.message)}</div></div>`; return; }
    if (turn !== tk.turn) return;
    tk.list = r.tasks; tk.loaded = true;
    renderTasks();
  }
  const inFolder = (p, dir) => !dir || p.startsWith(dir + '/');
  const hasTag = (t, tag) => !tag || t.tags.some(x => x === tag || x.startsWith(tag + '/'));
  function renderTasks() {
    const t = today(), week = plusDays(t, 7), shown = tk.list.filter(x => inFolder(x.path, tk.folder) && hasTag(x, tk.tag));
    // What can be chosen: folders and tags that have tasks. The chosen one stays in the list even if there are none left
    const dirs = new Set(tk.folder ? [tk.folder] : []), tagSet = new Set(tk.tag ? [tk.tag] : []);
    for (const x of tk.list) { for (let d = dirname(x.path); d && d !== '.private'; d = dirname(d)) dirs.add(d); x.tags.forEach(k => tagSet.add(k)); }
    const option = (v, label, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(label)}</option>`, byName = (a, b) => a.localeCompare(b, LOC, { numeric: true });
    const groups = tk.done ? [[tx('Done'), shown]] : [
      [tx('Overdue'), shown.filter(x => x.due && x.due < t), 'over'], [tx('Today'), shown.filter(x => x.due === t), 'today'], [tx('Next 7 days'), shown.filter(x => x.due > t && x.due <= week)],
      [tx('Later'), shown.filter(x => x.due > week)], [tx('Without a date'), shown.filter(x => !x.due)]];
    if (!tk.done) for (const [, g] of groups.slice(0, 4)) g.sort((a, b) => a.due.localeCompare(b.due));
    let left = tk.rows;
    const html = groups.map(([title, g, cls = '']) => {
      const part = g.slice(0, left); left -= part.length;
      return part.length ? `<section class="db-box tk-group ${cls}"><div class="db-title"><span>${title}</span><span>${g.length}</span></div>${part.map(x => taskRow(x, tk.list.indexOf(x), { done: tk.done, empty: !tk.done })).join('')}</section>` : '';
    }).join('');
    const page = $('#tasksPage'), focus = page.contains(document.activeElement) && document.activeElement.id;
    page.innerHTML = `<div class="db-wrap tk-wrap">
        <header class="db-head"><div><h1>${tx('Tasks')}</h1></div>
          <div class="seg" role="group" aria-label="${tx('Which tasks')}"><button type="button" id="tkOpen" class="${tk.done ? '' : 'on'}" aria-pressed="${!tk.done}">${tx('Open¦tasks')}</button><button type="button" id="tkDone" class="${tk.done ? 'on' : ''}" aria-pressed="${tk.done}">${tx('Done')}</button></div></header>
        <div class="tk-filter">
          <label><svg><use href="#i-folder"/></svg><select id="tkFolder" aria-label="${tx('Folder')}">${option('', tx('All folders'), !tk.folder)}${[...dirs].map(d => [d, displayPath(d)]).sort((a, b) => byName(a[1], b[1])).map(([d, l]) => option(d, l, d === tk.folder)).join('')}</select></label>
          <label><svg><use href="#i-tag"/></svg><select id="tkTag" aria-label="Tag">${option('', tx('All tags'), !tk.tag)}${[...tagSet].sort(byName).map(k => option(k, '#' + k, k === tk.tag)).join('')}</select></label>
          <span>${shown.length === 1 ? tx('1 task') : tx`${shown.length} tasks`}</span>
        </div>
        ${html || `<div class="db-box"><div class="pn-empty">${tk.folder || tk.tag ? tx('No tasks with this selection.') : tk.done ? tx('Nothing is done yet.') : tx('All done. 🎉')}</div></div>`}
        ${shown.length > tk.rows ? `<div class="db-more"><button type="button" id="tkMore">${tx`+ ${shown.length - tk.rows} more`}</button></div>` : ''}
      </div>`;
    if (focus) document.getElementById(focus)?.focus();
  }
  function showTasks() {
    tk.rows = ROWS;
    return leaveNote('tasks');
  }
  $('#tasksPage').addEventListener('click', e => {
    const t = e.target, seg = t.closest('#tkOpen, #tkDone');
    if (seg) { const done = seg.id === 'tkDone'; if (done !== tk.done) { tk.done = done; tk.rows = ROWS; loadTasks(); } return; }
    if (t.closest('#tkMore')) { tk.rows += ROWS; return renderTasks(); }
    const tag = t.closest('[data-tag]'); if (tag) return setTaskFilter({ tag: tag.dataset.tag });
    const op = t.closest('[data-open]'); if (op) return openFile(op.dataset.open, { line: +op.dataset.line });
    taskClick(t, tk.list, !tk.done);
  });
  function setTaskFilter(f) { Object.assign(tk, f, { rows: ROWS }); store.set('taskFilter', { folder: tk.folder, tag: tk.tag }); renderTasks(); }
  $('#tasksPage').addEventListener('change', e => {
    if (e.target.id === 'tkFolder') setTaskFilter({ folder: e.target.value });
    else if (e.target.id === 'tkTag') setTaskFilter({ tag: e.target.value });
  });

  // Daily note: in the private area under Private/Journal/YYYY-MM-DD.md (without a private area: Journal/…)
  // Its content comes from the template “Daily note” (or “Tagesnotiz”) if there is one – an own private one goes first
  async function openJournal() {
    const d = new Date();
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const p = state.privateRoot ? joinPath(state.privateRoot, `Journal/${iso}.md`) : `Journal/${iso}.md`;
    if (state.files.some(f => f.path === p)) return openFile(p);
    const own = templates().filter(t => DAILY_RE.test(t.name)).sort((a, b) => isPrivate(b.path) - isPrivate(a.path))[0];
    if (own) return createFrom(own.path, p);
    const title = d.toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    await createNote(p, `---\ntags: [journal]\n---\n# ${title}\n\n`);
  }

  // ---------- Tags ----------
  const tags = { files: {}, list: [] };
  async function refreshTags() {
    try {
      const r = await api('GET', '/api/tags');
      tags.files = r.files;
      const count = Object.create(null);   // count tags such as “constructor” too
      for (const t of Object.values(r.files).flat()) count[t] = (count[t] || 0) + 1;
      const first = !tags.list.length;
      tags.list = Object.entries(count).map(([tag, n]) => ({ tag, n })).sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag, LOC));
      if (first && !pal.el.hidden && pal.input.value.trim().startsWith('#')) updatePalette();
      renderTags();
    } catch {}
  }
  const refreshTagsSoon = debounce(refreshTags, 800);
  function renderTags() {
    $('#tagTotal').textContent = tags.list.length || '';
    const sort = store.get('tagSort', 'count');
    $$('#tagSort button').forEach(b => b.classList.toggle('on', b.dataset.sort === sort));
    if (!tags.list.length) { $('#tagCloud').innerHTML = `<div class="pn-empty">${tx('No tags yet. Just write #tag in a note.')}</div>`; return; }
    // Groups: project, project/website, project/app …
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

  // ---------- Versions (Git) ----------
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
    $('#hTitle').textContent = tx`Versions of “${stripMd(basename(hist.path))}”`;
    $('#history').hidden = false;
    await loadHistory();
  }
  async function loadHistory() {
    $('#hList').innerHTML = `<div class="h-empty">${tx('Loading…')}</div>`;
    try {
      const r = await api('GET', '/api/history?path=' + encodeURIComponent(hist.path));
      hist.versions = r.versions;
      $('#hSub').textContent = r.pending
        ? tx`New changes are saved automatically (after ${hist.delay} s without changes).`
        : tx`${r.versions.length} saved ${r.versions.length === 1 ? tx('version') : tx('versions')} · automatic via Git`;
      if (!r.versions.length) {
        $('#hList').innerHTML = `<div class="h-empty">${tx('No version saved yet.')}</div>`;
        $('#hContent').innerHTML = `<div class="h-empty">${tx`The first version is created automatically ${hist.delay} seconds after the last change – or right away with “Save version now”.`}</div>`;
        $('#hRestore').disabled = true; $('#hInfo').textContent = '';
        return;
      }
      $('#hList').innerHTML = r.versions.map((v, i) => `<div class="h-item" data-i="${i}"><b>${esc(relTime(v.date))}${i === 0 ? ` ${tx('· current')}` : ''}</b><span title="${esc(fmtDate(v.date) + ' · ' + v.subject)}">${esc(v.author)} · ${esc(fmtDate(v.date))}</span></div>`).join('');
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
    $('#hInfo').textContent = v.author + ' · ' + fmtDate(v.date) + (v.path && v.path !== hist.path ? ` ${tx`· then: ${v.path}`}` : '');
    $('#hContent').innerHTML = `<div class="h-empty">${tx('Loading…')}</div>`;
    try {
      const content = await versionContent(i);
      if (hist.sel !== i) return;
      if (hist.mode === 'content') {
        const fm = FM_RE.exec(content);
        scanFootnotes(content);
        $('#hContent').innerHTML = '<article class="md">' + sanitize((fm ? renderFM(fm[0]) : '') + marked.parse(fm ? content.slice(fm[0].length) : content)) + '</article>';
        highlightCode($('#hContent'));
        frameCode($('#hContent'));
      } else {
        const prev = i + 1 < hist.versions.length ? await versionContent(i + 1) : '';
        if (hist.sel !== i) return;
        $('#hContent').innerHTML = renderDiff(prev, content, i + 1 >= hist.versions.length);
      }
    } catch (e) { $('#hContent').innerHTML = `<div class="h-empty">${esc(e.message)}</div>`; }
  }

  // Line-by-line comparison (LCS) with 3 lines of context
  function renderDiff(a, b, first) {
    const A = a.split('\n'), B = b.split('\n');
    if (first) return `<div class="diff"><div class="gap">${tx('First version of this note')}</div>${B.map((l, i) => `<div class="add" data-n="${i + 1}">${esc(l)}</div>`).join('')}</div>`;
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
    if (!ops.some(o => o[0] !== '=')) return `<div class="h-empty">${tx('No changes to the content (e.g. only renamed or moved).')}</div>`;
    const show = new Array(ops.length).fill(false);
    ops.forEach((o, k) => { if (o[0] !== '=') for (let d = -3; d <= 3; d++) if (ops[k + d]) show[k + d] = true; });
    let html = '<div class="diff">', hidden = 0;
    ops.forEach((o, k) => {
      if (!show[k]) { hidden++; return; }
      if (hidden) { html += `<div class="gap">${tx`… ${hidden} unchanged lines`}</div>`; hidden = 0; }
      const cls = o[0] === '+' ? 'add' : o[0] === '-' ? 'del' : '';
      html += `<div class="${cls}" data-n="${o[2] || ''}">${esc(o[1]) || ' '}</div>`;
    });
    if (hidden) html += `<div class="gap">${tx`… ${hidden} unchanged lines`}</div>`;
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
    toast(tx`Version from ${fmtDate(v.date)} restored (Ctrl+Z to undo)`);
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
    const msg = await dialog({ title: tx('Save version'), text: tx('Optional: a short description of this version.'), value: '', ok: tx('Save') });
    if (msg === null) return;
    try {
      if (state.dirty) await save();
      const r = await api('POST', '/api/git/commit', { message: msg ? msg : tx`Manual: ${stripMd(basename(hist.path))}` });
      toast(r.committed ? tx('Version saved') : tx('No changes since the last version'));
      loadHistory();
    } catch (e) { toast(e.message, true); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#history').hidden && $('#dialog').hidden) $('#history').hidden = true; });


  // ---------- Users & account ----------
  const ROLE_LABEL = { admin: 'Administrator', editor: tx('Editor'), viewer: tx('Viewer') };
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
    setVersionShown(r.user.prefs?.showVersion !== false);
    // The login page doesn't know the account: store the chosen language as a cookie for it
    const own = r.user.prefs?.lang;
    document.cookie = `mdn_lang=${own || ''}; Path=/; Max-Age=${own ? 31536000 : 0}; SameSite=Lax`;
    $('#userAvatar').textContent = initials(r.user);
    $('#userAvatar').style.background = avatarColor(r.user.username);
    $('#userName').textContent = r.user.name;
    $('#userRole').textContent = ROLE_LABEL[r.user.role];
    document.body.classList.toggle('readonly', !canWrite());
    cm.setOption('readOnly', canWrite() ? false : 'nocursor');
  }

  // Simple window with header, content and footer
  // ask: it has settings to save – whoever closes it with changes in it (✕, Esc, click beside it) is asked first
  function modal({ title, body, foot = '', wide = false, onClose, ask = false }) {
    const ov = $('#modal'), box = $('#modalBox');
    delete box.dataset.changed;
    box.className = 'modal' + (wide ? ' wide' : '');
    box.innerHTML = `<header class="m-head"><h3>${esc(title)}</h3><button class="icon-btn" data-close title="${tx('Close')}"><svg><use href="#i-x"/></svg></button></header>
      <div class="m-body">${body}</div>${foot ? `<div class="m-foot">${foot}</div>` : ''}`;
    ov.hidden = false;
    const close = () => { ov.hidden = true; document.removeEventListener('keydown', onKey, true); onClose && onClose(); };
    // What browsers fill in on their own (the current password) is not a change
    const values = () => [...box.querySelectorAll('.m-body :is(input, select, textarea):not([readonly], [autocomplete="current-password"])')].map(x => (x.type === 'checkbox' ? x.checked : x.value)).join('\n');
    let start = null;
    setTimeout(() => { start = values(); }, 0);   // once the window is completely filled
    const dirty = () => start !== null && (!!box.dataset.changed || values() !== start);
    const leave = async () => {
      if (ask && dirty() && !(await dialog({ title: tx('Discard changes?'), text: tx('Your changes in this window are not saved yet.'), ok: tx('Discard'), cancel: tx('Keep editing'), danger: true }))) return false;
      close(); return true;
    };
    const onKey = e => { if (e.key === 'Escape' && $('#dialog').hidden && !$('.sudo')) { e.stopPropagation(); leave(); } };
    document.addEventListener('keydown', onKey, true);
    box.querySelector('[data-close]').onclick = leave;
    ov.onmousedown = e => { if (e.target === ov) leave(); };
    focusFirst(box, box.querySelector('input:not([readonly])'));
    // body is new for every window, box is always the same: listeners belong on body, otherwise they would live on in the next window
    return { box, body: box.querySelector('.m-body'), close, leave, dirty, err(msg) { const el = box.querySelector('.m-err'); if (el) { el.textContent = msg; el.hidden = !msg; } } };
  }

  $('#btnUser').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect();
    const items = [{ icon: 'i-user', label: tx('My account'), action: openProfile }, { icon: 'i-palette', label: tx('Appearance'), action: openDesigns },
      ...(isMobile() ? [{ icon: document.documentElement.dataset.theme === 'dark' ? 'i-sun' : 'i-moon', label: tx('Light / dark'), action: toggleTheme }] : [])];   // no room for it in the bar there
    if (state.user.role === 'admin') items.push('-', { title: 'Administration' }, { icon: 'i-users', label: tx('Users'), action: openUsers }, { icon: 'i-key', label: tx('Sign-in'), action: openLogin },
      { icon: 'i-shield', label: 'SSO', action: openSso }, { icon: 'i-history', label: tx('Versioning (Git)'), action: openGit }, { icon: 'i-server', label: 'Server', action: openServer });
    items.push('-', ...installItems(), { icon: 'i-info', label: tx('About MD Notes'), action: openAbout }, { icon: 'i-logout', label: tx('Sign out'), action: logout });
    showMenu(r.left, r.top - 8, items, { above: true });
  });

  // ---------- Installing as an app ----------
  // Chrome, Edge and similar browsers offer it with an event, but hold it back for a while, e.g. after the app was removed or the offer
  // was dismissed. iPhone and iPad never offer it. On phones, the entry is therefore always there and explains how to do it by hand
  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });
  window.addEventListener('appinstalled', () => { installPrompt = null; });
  const isApple = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/.test(navigator.userAgent);
  function installItems() {
    const label = tx('Install as an app'), icon = 'i-download';
    if (installPrompt) return [{ icon, label, action: () => { const p = installPrompt; installPrompt = null; p.prompt(); } }];
    if (!isApple && !isAndroid || navigator.standalone || matchMedia('(display-mode: standalone)').matches) return [];
    const how = !isSecureContext ? tx`This is only possible if MD Notes is opened over <b>https://</b>. You are using <code>${esc(location.origin)}</code>.`
      : isApple ? tx('Tap the share button in Safari and choose “Add to Home Screen”.')
        : tx('Open the browser menu (⋮) and choose “Add to Home screen” or “Install app”. If it says “Open MD Notes” there, the app is still installed.');
    return [{ icon, label, action: () => modal({ title: label, body: `<p class="tf-text">${how}</p>` }) }];
  }

  const REPO = 'https://github.com/philw95/md-notes';
  function openAbout() {
    const v = state.auth.version;
    const link = (icon, url, title) => `<a class="pk-row" href="${esc(url)}" target="_blank" rel="noopener noreferrer"><svg><use href="#${icon}"/></svg><div><b>${title}</b><span>${esc(url.replace('https://', ''))}</span></div></a>`;
    modal({
      title: tx('About MD Notes'),
      body: `<div class="ab-head">${$('#railLogo').innerHTML}<div><b>MD Notes</b><span>${tx`Version ${esc(v)}`}</span></div></div>
        <p class="tf-text">${tx('A lean, self-hosted Markdown editor. Every note is a normal .md file on your server.')}</p>
        ${link('i-code', REPO, tx('GitHub repository'))}
        ${link('i-tag', `${REPO}/releases/tag/v${v}`, tx('What’s new in this version'))}
        <p class="ab-note">${tx('Free software under the MIT License')}</p>`,
    });
  }

  async function logout() {
    if (state.dirty) await save();
    try { await api('POST', '/auth/logout'); } catch {}
    location.href = '/login';
  }

  async function openProfile() {
    // Fetch the ways to sign in again – they may have changed on another device
    try { const r = await api('GET', '/api/me'); state.user = r.user; state.auth = r; } catch {}
    const u = state.user;
    const pw = u.hasPassword;   // SSO accounts: only the administrator assigns a password
    const m = modal({
      title: tx('My account'), ask: true,
      body: `<div class="m-err" hidden></div>
        <div class="u-name" style="margin-bottom:16px">${avatarHtml(u)}<div><b>${esc(u.username)}</b><span>${esc(ROLE_LABEL[u.role])}${u.sso ? ` ${tx('· signed in via')} ` + esc(state.auth.oidc?.name || 'SSO') : ''}</span></div></div>
        <div class="row2">
          <div class="field"><label>${tx('Display name')}</label><input id="pName" value="${esc(u.name)}"></div>
          <div class="field"><label>${tx('Email')}</label><input id="pEmail" type="email" value="${esc(u.email)}"></div>
        </div>
        <div class="help" style="font-size:12px;color:var(--text-3)">${tx('Your name and email appear as the author in the Git versions.')}</div>
        <div class="section-label">${tx('Language')}</div>
        <div class="field"><select id="pLang" aria-label="${tx('Language')}">${[['auto', tx('Automatic (browser language)')], ['en', 'English'], ['de', 'Deutsch']].map(([id, label]) => `<option value="${id}"${id === (u.prefs?.lang || 'auto') ? ' selected' : ''}>${label}</option>`).join('')}</select></div>
        ${pw ? `<div class="section-label">${tx('Change password')}</div>
        <div class="field"><label>${tx('Current password')}</label><input id="pCur" type="password" autocomplete="current-password"></div>
        <div class="row2">
          <div class="field"><label>${tx('New password')}</label><input id="pNew" type="password" autocomplete="new-password" placeholder="${tx('at least 8 characters')}"></div>
          <div class="field"><label>${tx('Repeat')}</label><input id="pNew2" type="password" autocomplete="new-password"></div>
        </div>` : ''}
        ${signInHtml(u)}
        <div class="section-label">${tx('Notices')}</div>
        <label class="pw-check pw-profile"><input type="checkbox" id="pPrivWarn" ${privWarnOn() ? 'checked' : ''}> ${tx('Show a notice before something goes into the “Private” area <small>(not encrypted, versioned)</small>')}</label>`,
      foot: `<button class="btn" data-cancel>${tx('Cancel')}</button><button class="btn primary" data-save>${tx('Save')}</button>`,
    });
    m.box.querySelector('[data-cancel]').onclick = m.close;
    // Saves everything in the window. Returns false if that was not possible.
    const store = async () => {
      m.err('');
      const body = { name: $('#pName').value, email: $('#pEmail').value }, lang = $('#pLang').value, newLang = lang !== (u.prefs?.lang || 'auto'), warn = $('#pPrivWarn').checked, np = $('#pNew')?.value;
      if (newLang || warn !== privWarnOn()) body.prefs = { ...(newLang ? { lang } : {}), privateWarn: warn };
      if (np || $('#pNew2')?.value) {
        if (np !== $('#pNew2').value) { m.err(tx('The new passwords do not match.')); return false; }
        body.newPassword = np; body.currentPassword = $('#pCur')?.value || '';
      }
      try { await api('POST', '/api/me', body); } catch (e) { m.err(e.message); return false; }
      m.close(); await loadMe();
      if (newLang) { if (state.dirty) await save(); location.reload(); return false; }   // reload all texts
      toast(np ? tx('Password changed') : tx('Saved'));
      return true;
    };
    m.box.querySelector('[data-save]').onclick = store;
    // These continue in a window of their own – don't lose what was entered here
    const on = (sel, fn) => m.box.querySelectorAll(sel).forEach(b => { b.onclick = async () => {
      if (!m.dirty()) m.close();
      else if (!(await dialog({ title: tx('Save changes first?'), text: tx('Your changes in this window are not saved yet.'), ok: tx('Save and continue'), cancel: tx('Back') })) || !(await store())) return;
      fn(b);
    }; });
    on('[data-2fa-new]', totpChange); on('[data-2fa-codes]', totpCodes); on('[data-2fa-off]', totpOff);
    on('[data-pk-add]', passkeyAdd); on('[data-pk-del]', b => passkeyRemove(u.passkeyList[+b.dataset.pkDel]));
    on('[data-pw-del]', passwordRemove); on('[data-pw-set]', passwordSet);
  }

  // ---------- Ways to sign in for your own account: authenticator app, passkeys, password ----------
  const passkeysHere = () => state.auth.passkeys && Passkey.supported();
  const loginAllows = way => state.auth.loginMethods.includes(way);   // password, passkey, sso
  function signInHtml(u) {
    if (!(loginAllows('password') || loginAllows('passkey')) || !(u.hasPassword || u.passkeys)) return '';   // SSO-only accounts manage this at the provider
    const second = u.totp || u.passkeys > 0;
    const left = u.recoveryLeft ? tx`${u.recoveryLeft} of 10 recovery codes left` : tx('no recovery codes left – please create new ones');
    const info = second ? `${[u.totp && tx('Code from the app'), u.passkeys && 'Passkey'].filter(Boolean).join(tx(' or '))} · ${left}`
      : u.need2fa ? tx('Required the next time you sign in with your password') : u.role === 'admin' ? tx('<b>Strongly recommended:</b> Otherwise a stolen password is enough for full access to all users and settings')
      : tx('Optional, but recommended: a stolen password is then no longer enough');
    const rows = u.passkeyList.map((k, i) => `<div class="pk-row"><svg><use href="#i-passkey"/></svg><div><b>${esc(k.name)}</b>
        <span>${tx`${k.synced ? tx('synced') : tx('on one device only')} · created ${esc(relTime(k.created))}${k.lastUsed ? ` ${tx`· used ${esc(relTime(k.lastUsed))}`}` : ''}${k.here ? '' : ` ${tx`· only valid for ${esc(k.host)}`}`}`}</span></div>
        <button class="icon-btn" type="button" data-pk-del="${i}" title="${tx('Remove passkey')}" aria-label="${tx`Remove passkey “${esc(k.name)}”`}"><svg><use href="#i-trash"/></svg></button></div>`).join('');
    return (u.hasPassword ? `<div class="section-label">${tx('Two-factor authentication')}</div>
        <div class="tf-status${second ? '' : ' open'}"><svg><use href="#i-shield"/></svg><div><b>${second ? tx('Active') : tx('Not set up')}</b><span>${info}</span></div></div>
        <div class="tf-row"><button class="btn" type="button" data-2fa-new>${u.totp ? tx('Set up a new device') : tx('Set up the app')}</button>${second ? `<button class="btn" type="button" data-2fa-codes>${tx('Create new codes')}</button>` : ''}${u.totp && (!u.need2fa || u.passkeys) ? `<button class="btn" type="button" data-2fa-off>${tx('Remove the app')}</button>` : ''}</div>` : '')
      + `<div class="section-label">Passkeys</div>
        ${rows || `<p class="tf-text">${loginAllows('passkey') ? tx('Sign in with your fingerprint, face, PIN or security key, without a password. After the password, a passkey also replaces the code from the app.') : tx('After the password, a passkey replaces the code from the app.')}</p>`}
        ${passkeysHere() ? '' : `<p class="tf-text">${tx('Passkeys can only be created and used over HTTPS with a domain name, not via an IP address.')}</p>`}
        <div class="tf-row">${passkeysHere() ? `<button class="btn" type="button" data-pk-add>${tx('Add passkey')}</button>` : ''}${!u.hasPassword ? (loginAllows('password') ? `<button class="btn" type="button" data-pw-set>${tx('Set password')}</button>` : '') : u.passkeys && passkeysHere() && loginAllows('passkey') ? `<button class="btn danger" type="button" data-pw-del>${tx('Delete password …')}</button>` : ''}</div>
        ${u.hasPassword ? '' : `<p class="tf-text pk-only">${tx('Your account has no password. You only sign in with a passkey.')}</p>`}`;
  }
  const secondField = id => `<div class="field"><label>${state.user.totp ? tx('Code from the app <small>(or a recovery code)</small>') : tx('Recovery code')}</label><input id="${id}" autocomplete="one-time-code" spellcheck="false"></div>`;
  function totpForm({ title, body, ok, run, danger = false }) {
    const m = modal({ title, body: `<div class="m-err" hidden></div>${body}`, foot: `<button class="btn" data-cancel>${tx('Cancel')}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${ok}</button>` });
    const btn = m.box.querySelector('[data-ok]');
    const go = async (fn = run) => { if (btn.disabled) return; btn.disabled = true; m.err(''); try { await fn(m); } catch (e) { m.err(e.message); } finally { btn.disabled = false; } };
    m.box.querySelector('[data-cancel]').onclick = m.close;
    btn.onclick = () => go();
    m.box.querySelectorAll('.m-body input').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } }));
    return { m, go };
  }
  // Asks before a change whether it is really the user: password (and second factor) or passkey.
  // run(proof, window) receives what the server needs for the check. check() can demand something before that.
  function identityForm({ title, text = '', extra = '', ok = tx('Continue'), danger, onlyPasskey = false, askPassword = true, check = () => {}, run }) {
    const u = state.user, key = passkeysHere() && u.passkeyList.some(k => k.here), pw = u.hasPassword && !onlyPasskey;
    if (!pw && !key) return toast(tx`You have to confirm this with your passkey. It only works at ${u.passkeyList[0]?.host || tx('its address')}.`, true);
    const viaKey = async m => { check(); await run({ passkey: await Passkey.get(await api('POST', '/api/me/passkeys/ask', {})) }, m); };
    const viaPw = async m => { check(); await run({ password: $('#idPw')?.value || '', code: $('#idCode')?.value || '' }, m); };
    const f = totpForm({
      title, danger, ok: pw ? ok : ok + ` ${tx('(with passkey)')}`, run: pw ? viaPw : viaKey,
      body: `${text ? `<p class="tf-text">${esc(text)}</p>` : ''}${extra}${pw ? `${askPassword ? `<div class="field"><label>${tx('Password')}</label><input id="idPw" type="password" autocomplete="current-password"></div>` : ''}${u.totp || u.passkeys ? secondField('idCode') : ''}` : ''}
        ${pw && key ? `<button class="btn pk-alt" type="button" data-viakey><svg><use href="#i-passkey"/></svg>${tx('Confirm with a passkey instead')}</button>` : ''}`,
    });
    const alt = f.m.box.querySelector('[data-viakey]');
    if (alt) alt.onclick = () => f.go(viaKey);
    return f;
  }
  // User management and settings require a fresh confirmation, which is then valid for 10 minutes. A separate window above all
  // others so that an open form keeps its input. Returns true if confirmed.
  let sudoOpen = null;
  const askSudo = () => (sudoOpen ||= sudoDialog().finally(() => { sudoOpen = null; }));
  async function sudoDialog() {
    const a = await api('GET', '/api/me'), u = a.user;
    const pw = u.hasPassword, key = a.passkeys && Passkey.supported() && u.passkeyList.some(k => k.here), sso = u.sso && a.oidc;
    return new Promise(resolve => {
      const ov = document.createElement('div');
      ov.className = 'overlay priv-warn sudo';
      ov.innerHTML = `<form class="pw-box sudo-box" role="dialog" aria-modal="true" aria-labelledby="sudoTitle">
        <div class="pw-head"><span class="pw-ico"><svg><use href="#i-shield"/></svg></span><div><h3 id="sudoTitle">${tx('Please confirm that it’s you')}</h3>
          <p>${tx('This protects users and settings in case someone takes over your session. It is valid for 10 minutes.')}</p></div></div>
        <div class="m-err" hidden></div>
        ${pw ? `<div class="field"><label for="suPw">${tx('Password')}</label><input id="suPw" type="password" autocomplete="current-password"></div>
          ${u.totp || u.passkeys ? `<div class="field"><label for="suCode">${u.totp ? tx('Code from the app <small>(or a recovery code)</small>') : tx('Recovery code')}</label><input id="suCode" autocomplete="one-time-code" spellcheck="false"></div>` : ''}` : ''}
        ${key ? `<button class="btn pk-alt${pw ? '' : ' primary'}" type="button" data-key><svg><use href="#i-passkey"/></svg>${tx('Confirm with passkey')}</button>` : ''}
        ${sso ? `<button class="btn pk-alt${pw || key ? '' : ' primary'}" type="button" data-sso><svg><use href="#i-shield"/></svg>${tx`Confirm via ${esc(a.oidc.name)}`}</button><p class="pw-tip">${tx('This briefly takes you away from this page. Make the change again afterwards.')}</p>` : ''}
        ${pw || key || sso ? '' : `<p class="tf-text">${tx('This is not possible at this address right now. Sign out and in again.')}</p>`}
        <div class="pw-foot"><button class="btn" type="button" data-no>${tx('Cancel')}</button>${pw ? `<button class="btn primary" type="submit">${tx('Confirm')}</button>` : ''}</div>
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
    const m = modal({ title: tx('Recovery codes'), body: TotpUI.recoveryHtml(codes), foot: `<button class="btn primary" data-ok>${tx('Done¦button')}</button>`, onClose: () => loadMe().catch(() => {}) });
    $('#modal').onmousedown = null;   // don't close it by accidentally clicking next to it
    const ok = m.box.querySelector('[data-ok]');
    TotpUI.bindRecovery(m.box, codes, state.user.username, ok);
    ok.onclick = m.close;
  }
  // After a change: show new recovery codes or go back to “My account”
  const signInDone = (m, msg, codes) => { m.close(); toast(msg); if (codes) showRecovery(codes); else openProfile(); };
  function totpChange() {
    const has = state.user.totp;
    identityForm({
      title: has ? tx('Set up a new device') : tx('Set up an authenticator app'),
      text: has ? tx('After that, only the new device is valid. Old recovery codes become invalid, and other signed-in devices have to sign in again.') : tx('First confirm that it’s you. Other signed-in devices will have to sign in again afterwards.'),
      run: async (proof, m) => {
        const info = await api('POST', '/api/me/2fa/start', proof);
        m.close();
        const f = totpForm({ title: tx('Connect the authenticator app'), ok: tx('Set up'), body: TotpUI.setupHtml(info, 'tfNew'),
          run: async m2 => {
            try { const r = await api('POST', '/api/me/2fa/confirm', { token: info.token, code: $('#tfNew').value }); signInDone(m2, tx('Two-factor authentication is set up'), r.recovery); }
            catch (e) { $('#tfNew').value = ''; $('#tfNew').focus(); throw e; }
          } });
        TotpUI.bindSetup(f.m.box, info); TotpUI.bindCode($('#tfNew'), () => f.go());
      },
    });
  }
  function totpCodes() {
    identityForm({ title: tx('New recovery codes'), ok: tx('Create¦codes'), text: tx('This makes the previous codes invalid.'), askPassword: false,
      run: async (proof, m) => signInDone(m, tx('New codes created'), (await api('POST', '/api/me/2fa/recovery', proof)).recovery) });
  }
  function totpOff() {
    identityForm({ title: tx('Remove the authenticator app?'), ok: tx('Remove'), danger: true,
      text: state.user.passkeys ? tx('Codes from the app are no longer valid after this. After the password, you confirm the sign-in with your passkey.') : tx('After this, your password alone is enough to sign in. Recovery codes become invalid.'),
      run: async (proof, m) => { await api('POST', '/api/me/2fa/disable', proof); signInDone(m, tx('Authenticator app removed')); } });
  }
  function passkeyAdd() {
    const first = !state.user.totp && !state.user.passkeys;
    identityForm({
      title: tx('Add passkey'), text: tx('First confirm that it’s you.') + (first ? ` ${tx('After this, signing in with a password always requires a second step, and other signed-in devices have to sign in again.')}` : ''),
      run: async (proof, m) => {
        const options = await api('POST', '/api/me/passkeys/start', proof);
        m.close();
        // a separate step: some browsers only open the passkey window right after a click
        totpForm({ title: tx('Create passkey'), ok: tx('Create passkey'),
          body: `<p class="tf-text">${tx`Your device will ask for your fingerprint, face, PIN or security key. The passkey is valid for <b>${esc(options.rp.id)}</b>.`}</p>
            <div class="field"><label>${tx('Name <small>(so you recognise it later)</small>')}</label><input id="pkName" maxlength="60" value="${esc(Passkey.deviceName())}"></div>`,
          run: async m2 => { const r = await api('POST', '/api/me/passkeys/add', { passkey: await Passkey.create(options), name: $('#pkName').value }); signInDone(m2, tx('Passkey set up'), r.recovery); } });
      },
    });
  }
  function passkeyRemove(k) {
    identityForm({ title: tx('Remove passkey?'), ok: tx('Remove'), danger: true,
      text: tx`After this, nobody can sign in with “${k.name}” any more. All other devices are signed out. Delete the entry on the device itself in its password manager.`,
      run: async (proof, m) => { await api('POST', '/api/me/passkeys/remove', { ...proof, id: k.id }); signInDone(m, tx('Passkey removed')); } });
  }
  function passwordRemove() {
    const u = state.user, here = u.passkeyList.filter(k => k.here);
    identityForm({
      title: tx('Really delete the password?'), ok: tx('Delete password'), danger: true, onlyPasskey: true,
      extra: `<div class="u-warn"><svg><use href="#i-key"/></svg><div>${tx('<b>After this, you can only get into your account with a passkey.</b>')}
          <ul class="pk-warn">
            <li>${tx('Your password, codes from the app and recovery codes are no longer valid.')}</li>
            <li>${tx`Your passkeys only work at <b>${esc(location.host)}</b>. You can’t get in via another address or the IP, not even after moving to a new domain.`}</li>
            <li>${tx`If you lose all passkeys, only ${u.role === 'admin' ? tx('another administrator or someone with access to the server') : tx('an administrator')} can help you.`}</li>
            ${here.length < 2 ? `<li>${tx`<b>You only have one passkey here${here[0] && !here[0].synced ? tx(', and it is stored on one device only') : ''}.</b> Better set up a second one on another device first.`}</li>` : ''}
            <li>${tx('All other devices are signed out.')}</li>
          </ul></div></div>
        <label class="tf-check"><input type="checkbox" id="pwGone"> ${tx('I have understood this')}</label>`,
      check: () => { if (!$('#pwGone').checked) throw new Error(tx('Please confirm first that you have understood the notes.')); },
      run: async (proof, m) => { await api('POST', '/api/me/password/remove', proof); signInDone(m, tx('Password deleted – from now on only with a passkey')); },
    });
  }
  function passwordSet() {
    identityForm({ title: tx('Set password'), ok: tx('Save'), onlyPasskey: true, text: tx('After this, you can also sign in with a password and a second step again.'),
      extra: `<div class="row2"><div class="field"><label>${tx('New password')}</label><input id="pwA" type="password" autocomplete="new-password" placeholder="${tx('at least 8 characters')}"></div>
        <div class="field"><label>${tx('Repeat')}</label><input id="pwB" type="password" autocomplete="new-password"></div></div>`,
      check: () => { if ($('#pwA').value.length < 8) throw new Error(tx('The password must have at least 8 characters.')); if ($('#pwA').value !== $('#pwB').value) throw new Error(tx('The passwords do not match.')); },
      run: async (proof, m) => signInDone(m, tx('Password set'), (await api('POST', '/api/me/password/set', { ...proof, newPassword: $('#pwA').value })).recovery) });
  }
  // Remind the user after signing in with a recovery code
  function recoveryReminder() {
    let left = null;
    try { left = sessionStorage.getItem('mdn-recovery-left'); sessionStorage.removeItem('mdn-recovery-left'); } catch {}
    if (left === null) return;
    dialog({ title: tx('Signed in with a recovery code'), ok: tx('Set up a new device'), cancel: tx('Later'),
      text: tx`This code is now used up, you have ${+left} left. Don’t have your phone any more? Set up a new device – you need another recovery code for that. If you have none left, an administrator can reset your 2FA.` }).then(ok => { if (ok) totpChange(); });
  }

  // ---------- Sign-in: allowed ways, 2FA, session length (administrators only) ----------
  const LOGIN_WAYS = ['password', 'passkey', 'sso'];
  async function openLogin() {
    let d;
    try { d = await api('GET', '/api/settings/login'); } catch (e) { return toast(e.message, true); }
    const label = { password: tx('Password'), passkey: 'Passkey', sso: 'SSO' }, usable = w => w !== 'sso' || d.configured, fixed = !!d.waysEnv;
    const f = settingFields({ env: [...(fixed ? ['methods'] : []), ...d.env], vars: { methods: d.waysEnv || 'LOGIN_METHODS', ...d.vars }, values: d.values }, 'lo');
    const help = {
      password: tx('With a second step, if it is set up or required.'), passkey: tx('Directly with fingerprint, face, PIN or security key, without a password.'),
      sso: d.configured ? tx`Via “${esc(d.ssoName)}”.` : `${tx('Not set up yet.')} <button type="button" class="so-link" data-tosso>${tx('Set up SSO')}</button>`,
    };
    const way = w => `<label class="pw-check so-check"><input type="checkbox" data-way="${w}"${d.methods.includes(w) && usable(w) ? ' checked' : ''}${fixed || !usable(w) || d.mine === w ? ' disabled' : ''}>
      <span><b>${label[w]}</b><small class="gi-help">${help[w]}${!fixed && d.mine === w && d.methods.length > 1 ? ` ${tx('You are signed in this way right now. To turn it off, first sign in another way.')}` : ''}</small></span></label>`;
    const m = modal({
      title: tx('Sign-in'), wide: true, ask: true,
      body: `<div class="m-err" hidden></div>${f.banner}
        ${d.waysEnv === 'PASSWORD_LOGIN' ? `<div class="u-warn"><svg><use href="#i-lock"/></svg><div>${tx('<code>PASSWORD_LOGIN</code> is deprecated, please use <code>LOGIN_METHODS</code> instead.')}</div></div>` : ''}
        <div class="section-label${f.banner ? '' : ' so-first'}">${tx('Allowed ways to sign in')}${fixed ? ` <small>(${esc(d.waysEnv)})</small>` : ''}</div>
        ${LOGIN_WAYS.map(way).join('')}
        <div class="u-warn" id="lo-nopw" hidden><svg><use href="#i-passkey"/></svg><div>${tx('<b>Without passwords:</b> whoever has no passkey yet signs in with their password one last time and sets one up. After that, the password is deleted. New users get a password from you just for that.')}</div></div>
        <div id="lo-2fa"><div class="section-label">${tx('Two-factor authentication')}</div>
          ${f.select('require2fa', tx('Required for'), [['admin', tx('Administrators')], ['all', tx('Everyone')], ['off', tx('Nobody (not recommended)')]], tx('Applies to signing in with a password. Whoever doesn’t have it yet has to sign in again and sets it up then.'))}
          <div class="u-warn" id="lo-no2fa"><svg><use href="#i-shield"/></svg><div>${tx`<b>Not recommended: even administrators then don’t need a second step.</b> A guessed or stolen password is enough for full access:
          all shared notes, all users, all settings. This is especially dangerous if MD Notes can be reached from the internet. A passkey is more convenient and still secure.<br>
          Two-factor authentication that is already set up stays active until the person removes it under “My account”.`}</div></div></div>
        <div class="section-label">${tx('Sessions and devices')}</div>
        <div class="row2">
          ${f.text('sessionDays', tx('Stay signed in (days)'), { attr: 'type="number" min="1" max="365" step="1"', help: tx('A shorter time also applies to existing sessions.') })}
          ${f.text('totpIssuer', tx('Name in the authenticator app and passkey'), { attr: 'maxlength="40"', ph: 'MD Notes', help: tx('Applies to newly set up devices.') })}
        </div>`,
      foot: `<span class="so-state" aria-live="polite"></span>${f.buttons}`,
    });
    const q = s => m.box.querySelector(s), el = k => q('#lo-' + k), say = t => { q('.so-state').textContent = t; };
    q('[data-cancel]').onclick = m.close;
    const toSso = q('[data-tosso]'); if (toSso) toSso.onclick = async e => { e.preventDefault(); if (await m.leave()) openSso(); };
    // A way that can't be chosen right now keeps its setting
    const chosen = () => LOGIN_WAYS.filter(w => (usable(w) ? q(`[data-way="${w}"]`).checked : d.methods.includes(w)));
    const paint = () => {
      const c = chosen();
      q('#lo-nopw').hidden = !(c.includes('passkey') && !c.includes('password'));
      q('#lo-2fa').hidden = !c.includes('password');
      q('#lo-no2fa').hidden = el('require2fa').value !== 'off';
    };
    m.body.addEventListener('change', paint); paint();
    const save = q('[data-save]');
    if (save) save.onclick = async () => {
      const now = {}, next = chosen(), has = w => next.includes(w) && usable(w), gone = d.methods.filter(w => usable(w) && !next.includes(w));
      if (!next.some(usable)) return m.err(tx('At least one way to sign in has to stay allowed.'));
      if (!fixed) now.methods = next;
      for (const k of ['require2fa', 'sessionDays', 'totpIssuer']) if (!f.locked(k)) now[k] = k === 'sessionDays' ? Number(el(k).value) : el(k).value;
      // Accounts that would have no way in after this (a password still counts as long as it can set up a passkey)
      const stuck = d.accounts.filter(x => !(x.includes('p') && (has('password') || has('passkey')) || x.includes('k') && has('passkey') || x.includes('s') && has('sso'))).length;
      if (gone.length && !(await dialog({ title: tx`Turn off signing in with ${gone.map(w => label[w]).join(', ')}?`, ok: tx('Turn off'), danger: true,
        text: tx`After this, signing in is only possible with: ${next.filter(usable).map(w => label[w]).join(', ')}. Anyone who is signed in another way is signed out immediately.`
          + (!stuck ? '' : has('sso') ? ` ${tx`${stuck === 1 ? tx('One active account is') : stuck + ` ${tx('active accounts are')}`} not linked to SSO yet. Accounts are linked at the first SSO sign-in via the email address entered by an administrator – without it, a new, empty account is created.`}`
            : ` ${tx`${stuck === 1 ? tx('One active account') : stuck + ` ${tx('active accounts')}`} could then no longer get in until you assign a password in the user management.`}`)
          + ` ${tx('If nobody can get in any more, only the variable LOGIN_METHODS on the server helps.')}` }))) return;
      if (has('password') && now.require2fa === 'off' && d.values.require2fa !== 'off' && !(await dialog({ title: tx('Really turn off the two-factor requirement?'), ok: tx('Turn off anyway'), cancel: tx('Keep it required'), danger: true,
        text: tx('This is not recommended. After this, the password alone is enough to get into administrator accounts too. Anyone who guesses or steals one can read and delete all shared notes, create users, reset passwords and change settings.') }))) return;
      save.disabled = true; m.err(''); say(tx('Saving …'));
      try { await api('PUT', '/api/settings/login', now); m.close(); toast(tx('Saved')); loadMe().catch(() => {}); }
      catch (e) { say(''); m.err(e.message); q('.m-body').scrollTop = 0; } finally { save.disabled = false; }
    };
  }

  // ---------- SSO: provider, groups and roles (administrators only) ----------
  // Whether SSO may be used is decided in the window “Sign-in”.
  // If OIDC_… variables are set, the environment decides everything: the fields only show the values.
  async function openSso() {
    let d;
    try { d = await api('GET', '/api/settings/oidc'); } catch (e) { return toast(e.message, true); }
    const v = d.values, locked = d.env.length > 0, dis = locked ? ' disabled' : '';
    // Origin of a locked value: variable or default
    const from = k => locked ? ` <small>(${d.env.includes(d.vars[k]) ? esc(d.vars[k]) : tx('Default')})</small>` : '';
    const text = (k, label, { ph = '', help = '', val = v[k] } = {}) => `<div class="field"><label for="so-${k}">${label}${from(k)}</label>
      <input id="so-${k}" value="${esc(val)}" placeholder="${esc(ph)}" autocomplete="off" autocapitalize="none" spellcheck="false"${locked ? ' readonly' : ''}>${help ? `<div class="help">${help}</div>` : ''}</div>`;
    const check = (k, label, on) => `<label class="pw-check so-check"><input type="checkbox" id="so-${k}"${on ? ' checked' : ''}${dis}> <span>${label}${d.vars[k] ? from(k) : ''}</span></label>`;
    const allowed = d.login.methods.includes('sso'), onlySso = d.login.methods.join() === 'sso', complete = !!(v.issuer && v.clientId);
    const status = d.enabled ? ['', tx('Active'), tx`Users can sign in via “${esc(v.name)}”.`]
      : d.secretUnreadable ? null
      : !complete ? ['open', tx('Not set up yet'), locked ? tx('Issuer URL and client ID are required.') : allowed ? tx('Enter the data of your provider and save. After that, SSO is active right away.') : tx('Enter the data of your provider and save. Then allow SSO under “Sign-in”.')]
      : !allowed ? ['open', tx('Turned off'), tx('SSO is set up. Allow it under “Sign-in” to use it.')]
      : ['open', tx('Turned off'), tx('Save to turn SSO on.')];
    const m = modal({
      title: 'SSO', wide: true, ask: !locked,
      body: `<div class="m-err" hidden></div>
        ${status ? `<div class="tf-status so-status ${status[0]}"><svg><use href="#i-shield"/></svg><div><b>${status[1]}</b><span>${status[2]}</span></div><button class="btn" type="button" data-tologin>${tx('Go to “Sign-in”')}</button></div>` : ''}
        ${locked ? `<div class="u-warn"><svg><use href="#i-lock"/></svg><div>${tx`<b>Set by environment variables, shown here for information only.</b> Set: ${d.env.map(x => `<code>${esc(x)}</code>`).join(', ')}.
          You can change them e.g. in <code>docker-compose.yml</code>. If you remove all <code>OIDC_…</code> variables there, SSO can be configured here.`}</div></div>` : ''}
        ${d.secretUnreadable ? `<div class="u-warn"><svg><use href="#i-key"/></svg><div>${tx('<b>SSO is off:</b> The saved client secret does not match the secret key on the server. Enter the previous key there or enter the secret again here.')}</div></div>` : ''}
        ${locked || !onlySso ? '' : `<div class="u-warn"><svg><use href="#i-shield"/></svg><div>${tx('<b>SSO is the only way into the app.</b> If something is wrong here, nobody can get in any more. Then the only fix is to set <code>LOGIN_METHODS=password,passkey,sso</code> or the correct <code>OIDC_…</code> variables on the server.')}</div></div>`}
        <div class="section-label">${tx('Provider')}</div>
        ${text('issuer', tx('Issuer URL'), { ph: 'https://auth.example.com/application/o/mdnotes', help: d.linked && !locked ? tx`${d.linked} ${d.linked === 1 ? tx('account is') : tx('accounts are')} already linked to a provider. After a change, MD Notes only recognises linked accounts again once you remove their SSO link in the user management and create a one-time link for them there.` : '' })}
        <div class="row2">
          ${text('clientId', tx('Client ID'))}
          <div class="field"><label for="so-secret">${tx`Client secret${from('clientSecret')}`}</label>
            <input id="so-secret" type="password" autocomplete="new-password" placeholder="${d.hasSecret ? `•••••••• (${locked ? tx('set') : tx('saved')})` : locked ? tx('not set') : ''}"${locked ? ' readonly' : ''}>
            ${locked ? '' : `<div class="help">${d.hasSecret ? `${tx('Leave empty to keep it.')} <button type="button" class="so-link" data-nosecret>${tx('Remove')}</button>` : tx('Stored encrypted and never shown again.')}</div>`}</div>
        </div>
        <div class="field"><label for="so-redirect">${tx('Redirect URI <small>(enter it at the provider)</small>')}</label>
          <div class="so-copy"><input id="so-redirect" value="${esc(d.redirectUri)}" readonly><button class="btn" type="button" data-copyuri>${tx('Copy')}</button></div>
          ${d.baseUrl ? '' : `<div class="help">${tx('Derived from the address you are using right now. Enter the public address under “Server” so that it is always the same.')}</div>`}</div>
        <div class="section-label">${tx('Users and permissions')}</div>
        <div class="row2">
          ${text('allowedGroups', tx('Allowed groups'), { val: v.allowedGroups.join(', '), ph: tx('all'), help: tx('Separated by commas. Empty: everyone at the provider may sign in.') })}
          ${text('adminGroup', tx('Group for administrators'), { ph: tx('none'), help: tx('Checked at every SSO sign-in: whoever is not in the group loses the role.') })}
        </div>
        <div class="field"><label for="so-defaultRole">${tx`Role of new users${from('defaultRole')}`}</label><select id="so-defaultRole"${dis}>${(v.defaultRole === 'admin' ? ['admin'] : ['editor', 'viewer']).map(r => `<option value="${r}"${r === v.defaultRole ? ' selected' : ''}>${ROLE_LABEL[r]}</option>`).join('')}</select></div>
        ${check('autoCreate', tx('Create new users automatically at their first SSO sign-in'), v.autoCreate)}
        ${check('linkEmail', `${tx('Also link existing accounts via the email address')}<small class="gi-help">${tx('Turn this off if people can change their address at the provider themselves. One-time links from the user management always work.')}</small>`, v.linkEmail)}
        <div class="section-label">${tx('Login page')}</div>
        ${text('name', tx('Text on the login button'), { ph: 'SSO' })}
        ${check('autoRedirect', tx('Skip the login page and go straight to the provider <small>(/login?local still shows it)</small>'), v.autoRedirect)}
        <details class="so-more"><summary>${tx('Advanced')}</summary>
          ${text('scopes', 'Scopes', { ph: 'openid profile email' })}
          <div class="row2">${text('usernameClaim', tx('Claim for the username'), { ph: 'preferred_username' })}${text('groupsClaim', tx('Claim with the groups'), { ph: 'groups', help: tx('For Keycloak e.g. <code>realm_access.roles</code>') })}</div>
        </details>`,
      foot: `<span class="so-state" aria-live="polite"></span><button class="btn" data-test>${tx('Test connection')}</button><button class="btn${locked ? ' primary' : ''}" data-cancel>${locked ? tx('Close') : tx('Cancel')}</button>${locked ? '' : `<button class="btn primary" data-save>${tx('Save')}</button>`}`,
    });
    const q = s => m.box.querySelector(s), val = k => q('#so-' + k).value, on = k => q('#so-' + k).checked, say = t => { q('.so-state').textContent = t; };
    const fail = e => { say(''); m.err(e.message); q('.m-body').scrollTop = 0; };
    let noSecret = false, force = false;
    const toLogin = q('[data-tologin]'); if (toLogin) toLogin.onclick = async () => { if (await m.leave()) openLogin(); };
    q('[data-cancel]').onclick = m.close;
    q('[data-copyuri]').onclick = async () => toast(await copyText(d.redirectUri) ? tx('Copied') : tx('Copying is not possible'));
    q('[data-test]').onclick = async e => {
      const b = e.currentTarget; b.disabled = true; m.err(''); say(tx('Checking …'));
      try { const r = await api('POST', '/api/settings/oidc/test', { issuer: val('issuer') }); say(tx('Provider reachable')); q('.so-state').title = r.issuer; }
      catch (x) { fail(x); } finally { b.disabled = false; }
    };
    if (locked) return;
    const rm = q('[data-nosecret]');
    if (rm) rm.onclick = () => { noSecret = true; m.box.dataset.changed = '1'; q('#so-secret').placeholder = tx('will be removed on saving'); q('#so-secret').value = ''; rm.remove(); };
    const save = q('[data-save]');
    // After every change, the normal check applies again
    m.body.addEventListener('input', () => { if (force) { force = false; save.textContent = tx('Save'); } });
    save.onclick = async () => {
      save.disabled = true; m.err(''); say(tx('Saving …'));
      try {
        const body = { clientSecret: val('secret') || (noSecret ? null : ''), autoCreate: on('autoCreate'), linkEmail: on('linkEmail'), autoRedirect: on('autoRedirect'), force };
        for (const k of ['issuer', 'clientId', 'name', 'allowedGroups', 'adminGroup', 'defaultRole', 'scopes', 'usernameClaim', 'groupsClaim']) body[k] = val(k);
        const r = await api('PUT', '/api/settings/oidc', body);
        m.close(); await loadMe();
        toast(r.enabled ? tx('SSO is active. Best test the sign-in right away in a private window.') : r.configured ? tx('Saved. To use SSO, allow it under “Sign-in”.') : tx('Saved – SSO is off'));
      } catch (e) {
        fail(e);
        if (e.status === 422 && !onlySso) { force = true; save.textContent = tx('Save anyway'); }
      } finally { save.disabled = false; }
    };
  }

  // Building blocks for settings where each value is locked individually if its environment variable is set.
  // d: { env: locked values, vars: value → variable, values }
  function settingFields(d, prefix) {
    const locked = k => d.env.includes(k), keys = Object.keys(d.vars), all = keys.every(locked);
    const from = k => locked(k) ? ` <small>(${esc(d.vars[k])})</small>` : '';
    const field = (k, label, inner, help) => `<div class="field"><label for="${prefix}-${k}">${label}${from(k)}</label>${inner}${help ? `<div class="help">${help}</div>` : ''}</div>`;
    return {
      locked, keys, all,
      text: (k, label, { help = '', attr = '', ph = '' } = {}) => field(k, label, `<input id="${prefix}-${k}" value="${esc(d.values[k])}" placeholder="${esc(ph)}" autocomplete="off" autocapitalize="none" spellcheck="false" ${attr}${locked(k) ? ' readonly' : ''}>`, help),
      select: (k, label, options, help = '') => field(k, label, `<select id="${prefix}-${k}"${locked(k) ? ' disabled' : ''}>${options.map(([v, t]) => `<option value="${v}"${v === d.values[k] ? ' selected' : ''}>${t}</option>`).join('')}</select>`, help),
      check: (k, label, on, help = '') => `<label class="pw-check so-check"><input type="checkbox" id="${prefix}-${k}"${on ? ' checked' : ''}${locked(k) ? ' disabled' : ''}> <span>${label}${from(k)}${help ? `<small class="gi-help">${help}</small>` : ''}</span></label>`,
      banner: d.env.length ? `<div class="u-warn"><svg><use href="#i-lock"/></svg><div>${tx`<b>${all ? tx('Everything is') : tx('Some values are')} set by environment variables and shown here for information only:</b> ${d.env.map(k => `<code>${esc(d.vars[k])}</code>`).join(', ')}. If you remove a variable, e.g. from <code>docker-compose.yml</code>, its value can be changed here.`}</div></div>` : '',
      buttons: `<button class="btn${all ? ' primary' : ''}" data-cancel>${all ? tx('Close') : tx('Cancel')}</button>${all ? '' : `<button class="btn primary" data-save>${tx('Save')}</button>`}`,
    };
  }

  // ---------- Server settings (administrators only) ----------
  async function reloadApp() { if (state.dirty) await save(); location.reload(); }
  // field: gets the cursor
  async function openServer(field) {
    let d;
    try { d = await api('GET', '/api/settings/general'); } catch (e) { return toast(e.message, true); }
    // 2FA, session length and the name in the app are in the window “Sign-in”
    const KEYS = ['baseUrl', 'cookieSecure', 'trustProxy', 'videoEmbeds', 'trashDays', 'serverLang'], trash = String(d.values.trashDays);
    const f = settingFields({ env: d.env.filter(k => KEYS.includes(k)), vars: Object.fromEntries(KEYS.map(k => [k, d.vars[k]])), values: { ...d.values, trashDays: trash } }, 'sv');
    // One value for all platforms: “youtube,vimeo,video.example.org”
    const videos = d.values.videoEmbeds.split(','), videoLocked = f.locked('videoEmbeds'), dis = videoLocked ? ' disabled' : '';
    const videoCheck = (k, p) => `<label class="pw-check so-check"><input type="checkbox" data-video="${k}"${videos.includes(k) ? ' checked' : ''}${dis}> <span>${p.name}</span></label>`;
    const SOURCE = { env: tx('environment variable'), json: 'settings.json', default: tx('Default') };
    const row = (name, value, source) => `<tr><td><code>${esc(name)}</code></td><td class="sv-val">${esc(value)}</td><td>${source}</td></tr>`;
    const m = modal({
      title: 'Server', wide: true, ask: true,
      body: `<div class="m-err" hidden></div>${f.banner}
        <div class="section-label${f.banner ? '' : ' so-first'}">${tx('Address')}</div>
        ${f.text('baseUrl', tx('Public address'), { ph: tx('automatic'), help: tx('Required for SSO, recommended for passkeys, e.g. <code>https://notes.example.com</code>. Both then only work at this address. Empty: the address currently in use applies.') })}
        <div class="row2">
          ${f.select('cookieSecure', tx('Sign-in cookie over HTTPS only'), [['auto', tx('Automatic')], ['true', tx('Always')], ['false', tx('Never')]], tx('Automatic is almost always right. With “Always”, signing in over http:// no longer works. “Never” is blocked over https://.'))}
          ${f.select('trustProxy', tx('Reverse proxy reports the visitors’ address'), [['false', tx('No')], ['true', tx('Yes')], ['auto', tx('Only from the local network')]], tx('Affects the lock after wrong passwords. “Yes” only if the port can be reached exclusively through the proxy.'))}
        </div>
        ${d.viaProxy && d.values.trustProxy === 'false' ? `<div class="u-warn"><svg><use href="#i-shield"/></svg><div>${tx('<b>This page is served through a reverse proxy.</b> As long as this is set to “No”, all visitors count as one address: five wrong passwords from anyone slow down new devices of all users. Choose “Yes” if the port can only be reached through the proxy.')}</div></div>` : ''}
        <div class="section-label">${tx('Videos in notes')}</div>
        <p class="tf-text">${tx('For <code>![Title](address)</code>. A video is only loaded after a click. Its server then learns the IP address of the visitor and the address of MD Notes. Notes only show a link to anything that is not allowed here.')}</p>
        ${Object.entries(MDN_VIDEO.PLATFORMS).map(([k, p]) => videoCheck(k, p)).join('')}
        <div class="field"><label for="sv-videoEmbeds">${tx('PeerTube servers')}${videoLocked ? ` <small>(${esc(d.vars.videoEmbeds)})</small>` : ''}</label>
          <input id="sv-videoEmbeds" value="${esc(videos.filter(k => k !== 'off' && !MDN_VIDEO.PLATFORMS[k]).join(', '))}" placeholder="video.example.org, tube.example.com" autocomplete="off" autocapitalize="none" spellcheck="false"${videoLocked ? ' readonly' : ''}>
          <div class="help">${tx('Separated by commas. Only enter servers you trust: whoever runs one decides what the player shows.')}</div></div>
        <div class="section-label">${tx('Trash')}</div>
        ${f.select('trashDays', tx('Delete forever'), [...new Set(['0', '7', '30', '90', '180', '365', trash])].sort((a, b) => a - b).map(n => [n, n === '0' ? tx('Never') : n === '1' ? tx('after 1 day') : tx`after ${n} days`]),
          tx('Applies to everything in the trash, also to what is already in it and to the private notes of all users. Older versions of notes stay in the Git history.'))}
        <div class="section-label">${tx('Language')}</div>
        ${f.select('serverLang', tx('Server language'), [['en', 'English'], ['de', 'Deutsch']], tx('Applies to the log and the automatic Git versions. The interface follows the browser; everyone can change it under “My account”.'))}
        <div class="section-label">${tx('Can only be changed on the server')}</div>
        <p class="tf-text">${tx('These values can only be changed via an <b>environment variable</b> or in <b>settings.json</b> and apply after a restart.')}</p>
        <table class="users-table sv-table"><thead><tr><th>${tx('Setting')}</th><th>${tx('Value')}</th><th>${tx('Comes from')}</th></tr></thead><tbody>
          ${d.server.map(x => row(x.name, x.value, `${SOURCE[x.source]}${x.source === 'env' ? '' : ` <small>(in settings.json: <code>${esc(x.key)}</code>)</small>`}`)).join('')}
          ${d.docker.map(x => row(x.name, x.value, tx('Environment variable <small>(Docker only)</small>'))).join('')}
        </tbody></table>
        <p class="tf-text sv-file">${tx`File: <code>${esc(d.file)}</code>`}</p>`,
      foot: `<span class="so-state" aria-live="polite"></span>${f.buttons}`,
    });
    const q = s => m.box.querySelector(s), el = k => q('#sv-' + k), say = t => { q('.so-state').textContent = t; };
    if (field) el(field).focus();
    q('[data-cancel]').onclick = m.close;
    const save = q('[data-save]');
    if (!save) return;
    let force = false;
    m.body.addEventListener('input', () => { if (force) { force = false; save.textContent = tx('Save'); } });
    save.onclick = async () => {
      const now = { force };
      for (const k of f.keys) if (!f.locked(k)) now[k] = el(k).value;
      if (now.trashDays !== undefined) now.trashDays = Number(now.trashDays);
      if (!videoLocked) now.videoEmbeds = [...m.box.querySelectorAll('[data-video]:checked')].map(x => x.dataset.video).concat(el('videoEmbeds').value).filter(x => x.trim()).join() || 'off';
      save.disabled = true; m.err(''); say(tx('Saving …'));
      try {
        await api('PUT', '/api/settings/general', now); m.close(); toast(tx('Saved'));
        if (now.videoEmbeds && now.videoEmbeds !== d.values.videoEmbeds) return await reloadApp();   // the security policy of an open page can't change
        loadMe().catch(() => {});
      } catch (e) {
        say(''); m.err(e.message); q('.m-body').scrollTop = 0;
        if (e.status === 422) { force = true; save.textContent = tx('Save anyway'); }
      } finally { save.disabled = false; }
    };
  }

  // ---------- Git settings (administrators only) ----------
  async function openGit() {
    let d;
    try { d = await api('GET', '/api/settings/git'); } catch (e) { return toast(e.message, true); }
    const v = d.values, { locked, keys, text, check, banner, buttons } = settingFields(d, 'gi');
    const status = d.error ? ['open', tx('Not active'), esc(d.error)] : d.enabled && d.commitError ? ['open', tx('No versions can be saved right now'), tx('It is tried again automatically. Git reports the error shown below.')] : !d.enabled ? ['open', tx('Off'), tx('Changes are not versioned. Existing versions are kept.')]
      : ['', tx('Active'), tx`Every change is saved as a version automatically.${d.values.push ? (d.pushError ? ` ${tx('<b>The last push failed.</b>')}` : ` ${tx('Pushing is turned on.')}`) : ''}`];
    const m = modal({
      title: tx('Versioning (Git)'), wide: true, ask: true,
      body: `<div class="m-err" hidden></div>
        ${banner}
        <div class="tf-status ${status[0]}"><svg><use href="#i-history"/></svg><div><b>${status[1]}</b><span>${status[2]}</span></div></div>
        <div class="section-label">${tx('Automatic versions')}</div>
        ${check('mode', tx('<b>Version notes with Git</b>'), v.mode !== 'off')}
        ${check('private', tx('Version private notes too'), v.private, v.private && d.enabled && !d.privateVersioned ? tx('Currently excluded because <code>.private/</code> was added to <code>.gitignore</code> by hand.') : tx('When turned off, private notes have no history. Versions already saved stay in the repository.'))}
        <div class="row2">
          ${text('delay', tx('Waiting time in seconds'), { attr: `type="number" min="5" max="${d.maxDelay}" step="1"`, help: tx('A version is created after this long without changes. After 5 minutes at the latest.') })}
          <div></div>
          ${text('name', tx('Name for automatic commits'))}${text('email', tx('Email for automatic commits'))}
        </div>
        <div class="help gi-note">${tx('Changes made by users always carry their own name.')}</div>
        <div class="section-label">${tx('Push')}</div>
        ${check('push', tx('Push to a remote repository after every version'), v.push)}
        <div class="u-warn" id="gi-privwarn"><svg><use href="#i-lock"/></svg><div></div></div>
        <div class="field"><label>${tx('Remote repository')}</label><div class="gi-remote">${d.remote ? `<code>${esc(d.remote)}</code>` : tx('None configured. This can only be done on the server in the notes folder: <code>git remote add origin …</code>, then once <code>git push -u origin HEAD</code>.')}</div></div>
        ${d.commitError || d.pushError ? `<div class="field"><label>${tx('Last error')}</label><pre class="gi-err">${esc(d.commitError || d.pushError)}</pre></div>` : ''}`,
      foot: `<span class="so-state" aria-live="polite"></span>${d.enabled ? `<button class="btn" data-test>${tx('Test push')}</button>` : ''}${buttons}`,
    });
    const q = s => m.box.querySelector(s), el = k => q('#gi-' + k), say = t => { q('.so-state').textContent = t; };
    const fail = e => { say(''); m.err(e.message); q('.m-body').scrollTop = 0; };
    // Before turning on pushing, say which private notes would go along
    const warn = () => {
      const now = el('private').checked;
      q('#gi-privwarn').hidden = !(el('push').checked && el('mode').checked && (now || d.privateHistory));
      q('#gi-privwarn > div').innerHTML = (now ? tx('<b>Private notes of all users are pushed too.</b> Turn off “Version private notes too” above if you don’t want that.')
        : tx('<b>The history still contains older versions of private notes, and they are pushed too.</b> No new ones are added.'))
        + ` ${tx('Anyone who can read the remote repository can read them there.')}` + (d.privateHistory ? ` ${tx('The only way to avoid this completely is a new repository without the existing history.')}` : '');
    };
    m.body.addEventListener('change', warn); warn();
    q('[data-cancel]').onclick = m.close;
    const t = q('[data-test]');
    if (t) t.onclick = async () => {
      t.disabled = true; m.err(''); say(tx('Checking …'));
      try { await api('POST', '/api/settings/git/test', {}); say(tx('Push possible')); } catch (e) { fail(e); } finally { t.disabled = false; }
    };
    const save = q('[data-save]');
    if (save) save.onclick = async () => {
      const now = { mode: el('mode').checked ? 'auto' : 'off', private: el('private').checked, push: el('push').checked, delay: Number(el('delay').value), name: el('name').value, email: el('email').value };
      for (const k of keys) if (locked(k)) delete now[k];
      save.disabled = true; m.err(''); say(tx('Saving …'));
      try {
        const r = await api('PUT', '/api/settings/git', now);
        m.close(); toast(r.error || (r.enabled ? tx('Saved – versioning is active') : tx('Saved – versioning is off')), !!r.error);
        checkGit(); refreshTree();
      } catch (e) { fail(e); } finally { save.disabled = false; }
    };
  }

  async function openUsers() {
    const m = modal({ title: tx('Users'), wide: true, body: `<div class="h-empty">${tx('Loading…')}</div>`,
      foot: `<button class="btn primary" data-add>${tx('＋ Create user')}</button>` });
    m.box.querySelector('[data-add]').onclick = () => userForm(null, () => openUsers());
    let data;
    try { data = await api('GET', '/api/users'); } catch (e) { m.box.querySelector('.m-body').innerHTML = `<div class="m-err">${esc(e.message)}</div>`; return; }
    const rows = data.users.sort((a, b) => a.username.localeCompare(b.username, LOC)).map(u => `
      <tr data-id="${u.id}" class="${u.disabled ? 'off' : ''}">
        <td><div class="u-name">${avatarHtml(u)}<div><b>${esc(u.name)}${u.id === state.user.id ? ` <span class="badge">${tx('You')}</span>` : ''}</b><span>${esc(u.username)}${u.email ? ' · ' + esc(u.email) : ''}</span></div></div></td>
        <td><select class="u-role" data-role ${u.id === state.user.id ? tx('disabled title="You can’t change your own role"') : ''}>
          ${data.roles.map(r => `<option value="${r}" ${r === u.role ? 'selected' : ''}>${ROLE_LABEL[r]}</option>`).join('')}</select></td>
        <td><div class="u-badges">${u.sso ? `<span class="badge sso"><svg><use href="#i-shield"/></svg>${esc(data.oidc?.name || 'SSO')}</span>` : ''}${u.hasPassword ? `<span class="badge"><svg><use href="#i-key"/></svg>${tx('Password')}</span>` + (u.totp ? '<span class="badge ok"><svg><use href="#i-shield"/></svg>2FA</span>' : u.need2fa && !u.passkeys ? `<span class="badge" title="${tx('Will be set up the next time they sign in with a password')}">${tx('2FA pending')}</span>` : '') : ''}${u.startPassword ? `<span class="badge" title="${tx('The password only serves to set up the first passkey')}"><svg><use href="#i-key"/></svg>${tx('Passkey pending')}</span>` : ''}${u.passkeys ? `<span class="badge ok"><svg><use href="#i-passkey"/></svg>${u.passkeys > 1 ? u.passkeys + ' Passkeys' : 'Passkey'}</span>` : ''}${u.linkUntil ? `<span class="badge" title="${tx`Valid until ${esc(fmtDate(u.linkUntil))}`}"><svg><use href="#i-link"/></svg>${tx('Link pending')}</span>` : ''}${u.disabled ? `<span class="badge off">${tx('deactivated')}</span>` : ''}</div></td>
        <td class="u-last">${u.lastLogin ? esc(relTime(u.lastLogin)) : tx('never')}</td>
        <td style="text-align:right"><button class="icon-btn" data-more title="${tx('Actions')}"><svg><use href="#i-dots"/></svg></button></td>
      </tr>`).join('');
    m.box.querySelector('.m-body').innerHTML = `
      <p style="margin:0 0 14px;color:var(--text-2);font-size:13px">${tx`<b>Administrators</b> manage users, <b>editors</b> can create and change notes, <b>viewers</b> can only read.${data.oidc?.adminGroup ? ` ${tx`Members of the group <code>${esc(data.oidc.adminGroup)}</code> automatically become administrators when signing in with ${esc(data.oidc.name)}.`}` : ''}`}</p>
      ${data.sharedMails.map(names => `<div class="u-warn"><svg><use href="#i-users"/></svg><div>${tx`<b>These accounts share an email address: ${names.map(esc).join(', ')}.</b> Every address may only belong to one account. Please edit the accounts so that signing in via SSO finds the right one.`}</div></div>`).join('')}
      ${data.totpUnreadable ? `<div class="u-warn"><svg><use href="#i-shield"/></svg><div>${tx`<b>The secret key on the server does not match ${data.totpUnreadable} ${data.totpUnreadable === 1 ? tx('account') : tx('accounts')}.</b> Codes from the app don’t work there, only recovery codes. Enter the previous key again. If it is lost, reset the 2FA of these accounts.`}</div></div>` : ''}
      <table class="users-table"><thead><tr><th>${tx('User')}</th><th>${tx('Role')}</th><th>${tx('Sign-in')}</th><th>${tx('Last active')}</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
    const byId = id => data.users.find(u => u.id === id);
    m.box.querySelectorAll('[data-role]').forEach(sel => sel.onchange = async () => {
      const id = sel.closest('tr').dataset.id;
      try { await api('PATCH', '/api/users/' + id, { role: sel.value }); toast(tx('Role changed')); }
      catch (e) { toast(e.message, true); sel.value = byId(id).role; }
    });
    m.box.querySelectorAll('[data-more]').forEach(btn => btn.onclick = () => {
      const u = byId(btn.closest('tr').dataset.id);
      const r = btn.getBoundingClientRect();
      const items = [
        { icon: 'i-rename', label: tx('Edit'), action: () => userForm(u, () => openUsers()) },
      ];
      // Account without a password: a new password and removing the passkeys belong together, otherwise the password alone would not be enough to get in
      const onlyKeys = !u.hasPassword && u.passkeys > 0;
      if (!onlyKeys) items.push({ icon: 'i-key', label: u.hasPassword ? tx('Reset password') : tx('Assign password'), action: () => setUserPassword(u) });
      else if (u.id !== state.user.id) items.push({ icon: 'i-key', label: tx('Reset access'), action: async () => {
        const pw = await dialog({ title: tx('Reset access?'), text: tx`“${u.name}” only signs in with a passkey. All passkeys are removed, and the password you assign here applies (at least 8 characters). Only do this if you are sure that the request really comes from this person.`, value: '', ok: tx('Reset'), danger: true, type: 'password' });
        if (pw) patchUser(u, { password: pw, reset2fa: true }, tx('Access reset'));
      } });
      if ((u.totp || u.passkeys) && !onlyKeys && u.id !== state.user.id) items.push({ icon: 'i-shield', label: tx('Reset 2FA'), action: async () => {
        const ok = await dialog({ title: tx('Reset 2FA?'), text: tx`“${u.name}” is signed out everywhere. Authenticator app, passkeys and recovery codes are removed. ${u.need2fa ? tx('Two-factor authentication is set up again at the next sign-in; until then') : tx('After that')} only the password protects the account. Only do this if you are sure that the request really comes from this person.`, ok: tx('Reset'), danger: true });
        if (ok) patchUser(u, { reset2fa: true }, tx('2FA reset'));
      } });
      if (data.oidc && !u.sso && !u.disabled) items.push({ icon: 'i-link', label: u.linkUntil ? tx('New one-time link') : tx('Create one-time link'), action: () => ssoLink(u, data.oidc.name, () => openUsers()) });
      if (u.linkUntil) items.push({ icon: 'i-x', label: tx('Withdraw one-time link'), action: async () => {
        try { await api('DELETE', `/api/users/${u.id}/link`); toast(tx('The link is no longer valid')); openUsers(); } catch (e) { toast(e.message, true); }
      } });
      if (u.sso) items.push({ icon: 'i-shield', label: tx('Remove SSO link'), action: () => patchUser(u, { unlinkSso: true }, tx('SSO link removed')) });
      if (u.id !== state.user.id) {
        items.push(u.disabled
          ? { icon: 'i-user', label: tx('Activate'), action: () => patchUser(u, { disabled: false }, tx('Activated')) }
          : { icon: 'i-user', label: tx('Deactivate'), action: () => patchUser(u, { disabled: true }, tx('Deactivated and signed out')) });
        items.push('-', { icon: 'i-trash', label: tx('Delete'), danger: true, action: async () => {
          const ok = await dialog({ title: tx('Delete user?'), text: tx`“${u.name}” (${u.username}) is deleted and signed out immediately. Their private notes are deleted permanently – this can’t be undone. Shared notes are kept.`, ok: tx('Delete forever'), danger: true });
          if (!ok) return;
          try {
            const r = await api('DELETE', '/api/users/' + u.id);
            toast(r.privateError ? tx('User deleted – but their private notes could not be removed (see the server log).') : tx('User and their private notes deleted'), !!r.privateError);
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
    const pw = await dialog({ title: tx('New password'), text: tx`For “${u.name}”. At least 8 characters. Existing sessions are ended.`, value: '', ok: tx('Save'), type: 'password' });
    if (pw) patchUser(u, { password: pw }, tx('Password set'));
  }

  // One-time link: whoever opens it and signs in via SSO gets this account. The server can't show it a second time.
  async function ssoLink(u, sso, done) {
    let r;
    try { r = await api('POST', `/api/users/${u.id}/link`); } catch (e) { toast(e.message, true); return done(); }
    const m = modal({
      title: tx`One-time link for “${u.name}”`, onClose: done,
      body: `<div class="field"><div class="so-copy"><input id="ulUrl" value="${esc(r.url)}" readonly aria-label="${tx('One-time link')}"><button class="btn" type="button" data-copy>${tx('Copy')}</button></div>
          <div class="help">${tx`Send this link to the person. They open it and sign in with ${esc(sso)}, and from then on the account belongs to them. It works once and until ${esc(fmtDate(r.exp))}.`}</div></div>
        <div class="u-warn"><svg><use href="#i-key"/></svg><div>${tx('<b>Whoever uses the link first gets the account.</b> So only send it to the person directly. It is not shown again, but you can create a new one at any time.')}</div></div>`,
      foot: `<button class="btn primary" data-ok>${tx('Close')}</button>`,
    });
    const q = s => m.box.querySelector(s);
    q('#ulUrl').onfocus = e => e.target.select();
    q('[data-copy]').onclick = async () => toast(await copyText(r.url) ? tx('Copied') : tx('Copying is not possible'));
    q('[data-ok]').onclick = m.close;
  }

  function userForm(u, done) {
    const sso = state.auth.oidc, noPw = loginAllows('passkey') && !loginAllows('password');
    const m = modal({
      title: u ? tx('Edit user') : tx('Create user'), ask: true,
      body: `<div class="m-err" hidden></div>
        <div class="row2">
          <div class="field"><label>${tx('Username')}</label><input id="uUser" value="${esc(u?.username || '')}" autocapitalize="none" spellcheck="false"></div>
          <div class="field"><label>${tx('Display name')}</label><input id="uName" value="${esc(u?.name || '')}"></div>
        </div>
        <div class="row2">
          <div class="field"><label>${tx('Email')}</label><input id="uEmail" type="email" value="${esc(u?.email || '')}">
            ${sso?.linkEmail && !u ? `<div class="help">${tx`If the person signs in via ${esc(sso.name)} with this (confirmed) email, the account is linked automatically.`}</div>` : ''}</div>
          <div class="field"><label>${tx('Role')}</label><select id="uRole">${['editor', 'viewer', 'admin'].map(r => `<option value="${r}" ${(u?.role || 'editor') === r ? 'selected' : ''}>${ROLE_LABEL[r]}</option>`).join('')}</select></div>
        </div>
        ${u ? '' : `<div class="field"><label>${noPw ? tx('Password for the first sign-in') : tx('Password')}${sso ? ` ${tx`(optional – otherwise you get a one-time link for ${esc(sso.name)})`}` : ''}</label><input id="uPass" type="password" autocomplete="new-password" placeholder="${tx('at least 8 characters')}"><div class="help">${noPw ? tx('The person sets up their first passkey with it. After that, it is deleted.') : state.auth.require2fa === 'all' ? tx('The person sets up two-factor authentication at their first sign-in.') : state.auth.require2fa === 'off' ? tx('Two-factor authentication is optional for everyone, including administrators.') : tx('Administrators set up two-factor authentication at their first sign-in; for others it is optional.')}</div></div>`}`,
      foot: `<button class="btn" data-cancel>${tx('Cancel')}</button><button class="btn primary" data-save>${u ? tx('Save') : tx('Create')}</button>`,
    });
    if (u && u.id === state.user.id) $('#uRole').disabled = true;
    m.box.querySelector('[data-cancel]').onclick = () => { m.close(); done(); };
    m.box.querySelector('[data-save]').onclick = async () => {
      const body = { username: $('#uUser').value.trim(), name: $('#uName').value.trim(), email: $('#uEmail').value.trim() };
      if (!(u && u.id === state.user.id)) body.role = $('#uRole').value;
      try {
        if (u) await api('PATCH', '/api/users/' + u.id, body);
        else {
          const password = $('#uPass').value, r = await api('POST', '/api/users', { ...body, password });
          if (sso && !password) { m.close(); toast(tx('User created')); return ssoLink(r.user, sso.name, done); }   // otherwise there is no way in yet
        }
        m.close(); toast(u ? tx('Saved') : tx('User created')); done();
        if (u && u.id === state.user.id) loadMe();
      } catch (e) { m.err(e.message); }
    };
  }

  // ---------- Pull down to reload (touch) ----------
  // Browsers only offer this if the page itself scrolls, here it is the areas in it. Works on the home page and when reading –
  // not while editing, where a finger selects text or moves paragraphs
  {
    const PULL = 80, HOLD = 250;   // px the hint has to come down, and ms it has to stay there: a quick swipe is not enough
    const way = () => Math.min(300, Math.max(180, innerHeight / 3));   // px for the finger, about a third of the screen
    const hint = document.createElement('div');
    hint.className = 'pull-hint'; hint.innerHTML = '<svg><use href="#i-refresh"/></svg>';
    let from = null, busy = false, timer = null;
    const ready = () => hint.classList.contains('ready');
    const show = px => {
      if (px && !hint.isConnected) document.body.append(hint);
      if (px < PULL) { clearTimeout(timer); timer = null; hint.classList.remove('ready'); }
      else timer ||= setTimeout(() => hint.classList.add('ready'), HOLD);
      hint.style.setProperty('--pull', px + 'px'); hint.style.setProperty('--turn', px * 3 + 'deg');
    };
    const stop = () => { from = null; hint.classList.remove('busy'); show(0); };
    const reload = async () => {
      busy = true; hint.classList.add('busy');
      // Without a connection, an installed app would only show an error page afterwards
      try { await fetch('/api/me', { cache: 'no-store' }); await reloadApp(); }
      catch { busy = false; stop(); toast(tx('The server can’t be reached right now.'), true); }
    };
    // Something inside that is scrolled itself (e.g. a long box) goes first
    const atTop = (el, pane) => { for (; el && el !== pane; el = el.parentElement) if (el.scrollTop > 0) return false; return pane.scrollTop <= 0; };
    for (const pane of [$('#dashboard'), $('#tasksPage'), $('#previewPane')]) {
      pane.addEventListener('touchstart', e => {
        const t = e.touches[0], free = !busy && e.touches.length === 1 && (!state.current || state.view === 'preview') && !(window.visualViewport?.scale > 1.01) && !String(getSelection());
        from = free && atTop(e.target, pane) ? { x: t.clientX, y: t.clientY, on: false } : null;
      }, { passive: true });
      pane.addEventListener('touchmove', e => {
        if (!from) return;
        const dx = e.touches[0].clientX - from.x, dy = e.touches[0].clientY - from.y;
        if (!from.on) {
          if (e.touches.length > 1 || dy < 0 || Math.abs(dx) > Math.abs(dy)) { from = null; return; }   // scrolling, swiping, zooming
          if (dy < 8) return;
          from.on = true;
        }
        if (e.cancelable) e.preventDefault();
        show(Math.min(PULL * 1.25, Math.max(0, dy - 8) / way() * PULL));
      }, { passive: false });
      pane.addEventListener('touchend', () => { if (!from || busy) return; from = null; if (ready()) reload(); else stop(); });
      pane.addEventListener('touchcancel', () => { if (!busy) stop(); });
    }
  }

  // ---------- Start ----------
  (async () => {
    try { await loadMe(); } catch { return; }
    paintTitleBar();
    setView('preview');
    $('#app').classList.add('no-file');
    $('#workspace').classList.add('no-file');
    checkGit();
    const start = location.hash.slice(2);
    state.page = !start ? 'home' : start === 'tasks' ? 'tasks' : '';   // a note is about to be opened: no page is marked until then
    applyPanel();
    await refreshTree();
    if (!pal.el.hidden) updatePalette();   // opened right after the start, before the notes were known
    const fromHash = safeDecode(location.hash.slice(2));
    if (fromHash && state.files.some(f => f.path === fromHash)) openFile(fromHash);
    else showEmpty(fromHash === 'tasks' ? 'tasks' : 'home');
    recoveryReminder();
  })();
})();
