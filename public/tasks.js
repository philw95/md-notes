/* MD Notes – due dates of tasks: “- [ ] Water the tomatoes 📅 2027-01-10”. Written as in the plugin “Tasks” for Obsidian.
   Used by the interface and by the server, so both always find and write the date in the same way. */
(root => {
  'use strict';

  // The calendar emoji may be followed by an invisible character that only says “show as a picture”
  const DUE = /(?:\u{1F4C5}|\u{1F4C6}|\u{1F5D3})\uFE0F?[ \t]*(\d{4}-\d{2}-\d{2})(?!\d)/u;
  const ICON = '\u{1F4C5}';

  // Is “2027-02-30” a day that exists?
  const isDay = s => {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = new Date(s + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
  };
  // '' = no date
  const dueOf = text => { const m = DUE.exec(text); return m && isDay(m[1]) ? m[1] : ''; };
  // Text of a task with another date, or without one if due is empty. Spaces at the end stay (two of them are a line break)
  const withDue = (text, due) => {
    if (dueOf(text) === due) return text;   // also keeps the way it was written
    const m = DUE.exec(text);
    if (m) return (due ? text.slice(0, m.index) + `${ICON} ${due}` : text.slice(0, m.index).trimEnd()) + text.slice(m.index + m[0].length);
    if (!due) return text;
    const body = text.trimEnd();
    return `${body}${body ? ' ' : ''}${ICON} ${due}${text.slice(body.length)}`;
  };

  const api = { DUE, isDay, dueOf, withDue };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.MDN_TASKS = api;
})(this);
