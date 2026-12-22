// MD Notes – Sprachen. Alle Texte stehen auf Deutsch im Code, tx('…') oder tx`… ${wert} …` liefert sie in der gewünschten Sprache.
// Übersetzungen: lang/en.json (deutscher Text → englischer Text, {0} {1} … sind die eingesetzten Werte). Fehlt eine, bleibt es bei Deutsch.
// Gleiches Wort, andere Übersetzung: Zusatz hinter „¦“, z. B. tx('Einfügen¦Zwischenablage') – angezeigt wird er nie.
'use strict';
const { AsyncLocalStorage } = require('async_hooks');

const LANGS = ['de', 'en'];
const DICT = { de: {}, en: require('./lang/en.json') };

// Läuft unverändert auch im Browser (siehe script), darf darum nichts von außen benutzen
const makeTx = dict => (key, ...values) => {
  const plain = typeof key === 'string', k = plain ? key : key.reduce((all, part, i) => `${all}{${i - 1}}${part}`);
  const text = Object.prototype.hasOwnProperty.call(dict, k) ? dict[k] : k.replace(/¦.*$/, '');
  return plain ? text : text.replace(/\{(\d+)\}/g, (_, i) => values[i]);
};
const TX = { de: makeTx(DICT.de), en: makeTx(DICT.en) };

// Sprache einer Anfrage: Auswahl im Konto (auf der Login-Seite: im Cookie) → Browser → Englisch
function pick(req, user) {
  const chosen = user ? user.prefs && user.prefs.lang : (/(?:^|;\s*)mdn_lang=(\w+)/.exec(req.headers.cookie || '') || [])[1];
  if (LANGS.includes(chosen)) return chosen;
  const wanted = String(req.headers['accept-language'] || '').toLowerCase().split(',').map(part => {
    const [tag, q] = part.trim().split(/\s*;\s*q=/);
    return { lang: tag.split('-')[0], q: q === undefined ? 1 : parseFloat(q) || 0 };
  }).filter(x => x.q > 0 && LANGS.includes(x.lang)).sort((a, b) => b.q - a.q);
  return wanted.length ? wanted[0].lang : 'en';
}

// Die Sprache gilt für alles, was während einer Anfrage passiert. Außerhalb (Start, Log, automatische Commits) gilt die des Servers.
let serverLang = /^en/i.test((process.env.SERVER_LANG || '').trim()) ? 'en' : 'de';
const setServerLang = l => { serverLang = l; };
const current = new AsyncLocalStorage();
const lang = () => current.getStore() || serverLang;
const run = (l, fn) => current.run(l, fn);
const tx = (...a) => TX[lang()](...a);
const txLog = (...a) => TX[serverLang](...a);
const txKey = key => key;   // merkt einen Text vor, der erst später mit tx(…) angezeigt wird

// ---------- Für den Browser ----------
// Wird als /lang.js geladen
const script = l => `window.MDN_I18N = (() => {
  const lang = ${JSON.stringify(l)}, own = (navigator.languages || []).find(x => x.toLowerCase().split('-')[0] === lang);
  return { lang, locale: lang === 'de' ? 'de' : own || 'en-GB', tx: (${makeTx})(${JSON.stringify(DICT[l])}) };
})();\n`;

// Übersetzt die festen Texte einer HTML-Seite: Textstücke zwischen Tags und die Attribute, die man sieht
function html(page, l) {
  if (l === 'de') return page;
  const swap = text => text.replace(/\S(?:[\s\S]*\S)?/, TX[l]);
  return page.split(/(<!--[\s\S]*?-->|<(?:script|style)\b[\s\S]*?<\/(?:script|style)>)/).map((part, i) => (i % 2 ? part : part
    .replace(/<html lang="de">/, `<html lang="${l}">`)
    .replace(/(>)([^<]+)(?=<)/g, (_, a, text) => a + swap(text))
    .replace(/(\s(?:title|placeholder|aria-label|alt)=")([^"]+)(?=")/g, (_, a, text) => a + swap(text)))).join('');
}

module.exports = { LANGS, DICT, pick, run, lang, setServerLang, tx, txLog, txKey, script, html };
