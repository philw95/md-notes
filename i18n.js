// MD Notes – languages. All texts are written in English in the code, tx('…') or tx`… ${value} …` returns them in the requested language.
// Translations: lang/de.json (English text → German text, {0} {1} … are the inserted values). If one is missing, the text stays English.
// Same word, different translation: suffix after “¦”, e.g. tx('Create¦codes') – it is never displayed.
'use strict';
const { AsyncLocalStorage } = require('async_hooks');

const LANGS = ['en', 'de'];
const DICT = { en: {}, de: require('./lang/de.json') };

// Also runs unchanged in the browser (see script), so it must not use anything from outside
const makeTx = dict => (key, ...values) => {
  const plain = typeof key === 'string', k = plain ? key : key.reduce((all, part, i) => `${all}{${i - 1}}${part}`);
  const text = Object.prototype.hasOwnProperty.call(dict, k) ? dict[k] : k.replace(/¦.*$/, '');
  return plain ? text : text.replace(/\{(\d+)\}/g, (_, i) => values[i]);
};
const TX = { en: makeTx(DICT.en), de: makeTx(DICT.de) };

// Language of a request: choice in the account (on the login page: in the cookie) → browser → English
function pick(req, user) {
  const chosen = user ? user.prefs && user.prefs.lang : (/(?:^|;\s*)mdn_lang=(\w+)/.exec(req.headers.cookie || '') || [])[1];
  if (LANGS.includes(chosen)) return chosen;
  // Anyone can send this header, even without signing in: only look at the beginning and take it apart without a pattern
  // that searches again and again (long runs of spaces would otherwise block the server)
  const wanted = String(req.headers['accept-language'] || '').slice(0, 500).toLowerCase().split(',').map(part => {
    const [tag, ...params] = part.split(';').map(x => x.trim()), q = params.find(x => x.startsWith('q='));
    return { lang: tag.split('-')[0], q: q === undefined ? 1 : parseFloat(q.slice(2)) || 0 };
  }).filter(x => x.q > 0 && LANGS.includes(x.lang)).sort((a, b) => b.q - a.q);
  return wanted.length ? wanted[0].lang : 'en';
}

// The language applies to everything that happens during a request. Outside of one (startup, log, automatic commits) the server's applies.
let serverLang = /^de/i.test((process.env.SERVER_LANG || '').trim()) ? 'de' : 'en';
const setServerLang = l => { serverLang = l; };
const current = new AsyncLocalStorage();
const lang = () => current.getStore() || serverLang;
const run = (l, fn) => current.run(l, fn);
const tx = (...a) => TX[lang()](...a);
const txLog = (...a) => TX[serverLang](...a);
const txKey = key => key;   // marks a text that is displayed with tx(…) later

// ---------- For the browser ----------
// Loaded as /lang.js
const script = l => `window.MDN_I18N = (() => {
  const lang = ${JSON.stringify(l)}, own = (navigator.languages || []).find(x => x.toLowerCase().split('-')[0] === lang);
  return { lang, locale: lang === 'de' ? 'de' : own || 'en-GB', tx: (${makeTx})(${JSON.stringify(DICT[l])}) };
})();\n`;

// Translates the fixed texts of an HTML page: pieces of text between tags and the attributes people can see
function html(page, l) {
  if (l === 'en') return page;
  const swap = text => text.replace(/\S(?:[\s\S]*\S)?/, TX[l]);
  return page.split(/(<!--[\s\S]*?-->|<(?:script|style)\b[\s\S]*?<\/(?:script|style)>)/).map((part, i) => (i % 2 ? part : part
    .replace(/<html lang="en">/, `<html lang="${l}">`)
    .replace(/(>)([^<]+)(?=<)/g, (_, a, text) => a + swap(text))
    .replace(/(\s(?:title|placeholder|aria-label|alt)=")([^"]+)(?=")/g, (_, a, text) => a + swap(text)))).join('');
}

module.exports = { LANGS, DICT, pick, run, lang, setServerLang, tx, txLog, txKey, script, html };
