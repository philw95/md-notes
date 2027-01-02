/* MD Notes – due dates of tasks: “- [ ] Water the tomatoes 📅 2027-01-10”. Written as in the plugin “Tasks” for Obsidian,
   typed dates may also look like 10.01.2027, 10.1.2027, 10.1.27 or 2027/1/10. Not 10/1/2027: that is another day in the USA.
   Used by the interface and by the server, so both always find and write the date in the same way. */
(root => {
  'use strict';

  // The calendar emoji may be followed by an invisible character that only says “show as a picture”.
  // Year first: 1 year, 3 month, 4 day · day first: 5 day, 6 month, 7 year · short year: 8 day, 9 month, 10 year (without spaces, “10.1. 12 o’clock” is no year)
  const DUE = new RegExp('(?:\\u{1F4C5}|\\u{1F4C6}|\\u{1F5D3})\\uFE0F?[ \\t]*(?:'
    + '(\\d{4})([-/.])(\\d{1,2})\\2(\\d{1,2})|(\\d{1,2})\\. ?(\\d{1,2})\\. ?((?:19|20)\\d{2})|(\\d{1,2})\\.(\\d{1,2})\\.(\\d{2}))(?!\\d)', 'u');
  const ICON = '\u{1F4C5}';

  // Is “2027-02-30” a day that exists?
  const isDay = s => {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = new Date(s + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
  };
  // First date in a text: { at, raw, due } or null. due: always like 2027-01-10, '' if this day doesn't exist
  const findDue = text => {
    const m = DUE.exec(text);
    if (!m) return null;
    const [y, mo, d] = m[1] ? [m[1], m[3], m[4]] : m[5] ? [m[7], m[6], m[5]] : ['20' + m[10], m[9], m[8]];
    const day = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
    return { at: m.index, raw: m[0], due: isDay(day) ? day : '' };
  };
  // '' = no date
  const dueOf = text => findDue(text)?.due || '';
  // Ways to write a date that is chosen in the calendar. findDue understands all of them, the plugin for Obsidian only the first
  const FORMATS = ['iso', 'dots', 'short'];   // 2027-01-10 · 10.01.2027 · 10.01.27
  const writeDay = (day, format) => {
    const [y, m, d] = day.split('-');
    if (!/^(?:19|20)/.test(y)) return day;   // with dots, other years would not be found again
    return format === 'dots' || (format === 'short' && !y.startsWith('20')) ? `${d}.${m}.${y}` : format === 'short' ? `${d}.${m}.${y.slice(2)}` : day;
  };
  // Text of a task with another date, or without one if due is empty. Spaces at the end stay (two of them are a line break)
  const withDue = (text, due, format = 'iso') => {
    const old = findDue(text);
    if ((old?.due || '') === due) return text;   // also keeps the way it was written
    const date = due && `${ICON} ${writeDay(due, format)}`;
    if (old) return (due ? text.slice(0, old.at) + date : text.slice(0, old.at).trimEnd()) + text.slice(old.at + old.raw.length);
    const body = text.trimEnd();
    return `${body}${body ? ' ' : ''}${date}${text.slice(body.length)}`;
  };

  const api = { FORMATS, isDay, writeDay, findDue, dueOf, withDue };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.MDN_TASKS = api;
})(this);
