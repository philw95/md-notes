// Links between notes stay intact when files are renamed or moved
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const links = require('../links');
const { startServer, connect, until } = require('./helpers');

const enc = encodeURIComponent;
const write = (s, user, path, content) => s.put('/api/file', { path, content, force: true }, user.cookie);
const read = async (s, user, path) => (await s.get('/api/file?path=' + enc(path), user.cookie)).body.content;
const rename = async (s, user, from, to) => { const r = await s.post('/api/rename', { from, to }, user.cookie); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.links; };

// files: before renaming · note: path of the note with the text
function run(text, { files, from, to, note = 'note.md' }) {
  const moved = p => (p === from ? to : p.startsWith(from + '/') ? to + p.slice(from.length) : p), all = [note, ...files];
  return links.apply(text, links.changes(text, { from: note, to: moved(note), before: links.index(all.sort()), after: links.index(all.map(moved).sort()), moved, allowed: () => true }));
}

test('Renamed note: every way to write a link, texts and everything else stay', () => {
  const o = { files: ['Old.md', 'Other.md'], from: 'Old.md', to: 'New name.md' };
  for (const [before, after] of [
    ['See [[Old]] and [[old]].', 'See [[New name]] and [[New name]].'], ['[[Old|my text]] [[Old.md]]', '[[New name|my text]] [[New name.md]]'],
    ['[a](Old.md) [b](Old.md#part "Title") [c](<Old.md>)', '[a](New%20name.md) [b](New%20name.md#part "Title") [c](<New%20name.md>)'], ['[r]: Old.md "x"', '[r]: New%20name.md "x"'],
    ['> - [ ] [[Old]] ==x== #tag', '> - [ ] [[New name]] ==x== #tag'], ['---\nup: "[[Old]]"\n---', '---\nup: "[[New name]]"\n---'], ['[![i](x.png)](Old.md)', '[![i](x.png)](New%20name.md)'],
  ]) assert.equal(run(before, o), after);
  for (const same of ['[[Other]] [[Missing]] [[Old', '`[[Old]]` and ``a ` [[Old]]``', '```\n[[Old]]\n```', '~~~~md\n```\n[[Old]]\n~~~~', 'Old, Old.md, [Old], [^1]: Old.md', '[x](https://example.com/Old.md) [y](/Old.md) [z](#Old.md)', '[[#Old]]', '[[Old #1]] [[Old#]]', '[[|Old]] [[Old|]] [[]]'])
    assert.equal(run(same, o), same);
  assert.equal(run('```\n[[Old]]\n```\n[[Old]]', o), '```\n[[Old]]\n```\n[[New name]]', 'after a code block, it goes on');
});

test('Moving: links in the note itself, folders, images, names that occur twice', () => {
  const files = ['a/Note.md', 'a/pic (1).png', 'b/Other.md', 'b/Same.md', 'c/Same.md'];
  assert.equal(run('![p](pic%20%281%29.png) [o](../b/Other.md) [[Other]] [[b/Other]]', { files, note: 'a/Note.md', from: 'a/Note.md', to: 'x/y/Note.md' }), '![p](../../a/pic%20%281%29.png) [o](../../b/Other.md) [[Other]] [[b/Other]]');
  assert.equal(run('![p](a/pic%20%281%29.png) [[a/Note]] [[Note]]', { files, from: 'a', to: 'z' }), '![p](z/pic%20%281%29.png) [[z/Note]] [[Note]]');
  assert.equal(run('[o](Other.md) [[Other]]', { files, note: 'b/In.md', from: 'b', to: 'q/b' }), '[o](Other.md) [[Other]]', 'moved together');
  assert.equal(run('![p](a/pic%20%281%29.png)', { files, from: 'a/pic (1).png', to: 'a/\u00e4 b.png' }), '![p](a/%C3%A4%20b.png)');
  // [[Same]] means b/Same. If a note in front of it gets the same name, the path is added – the visible text stays
  assert.equal(run('[[Same]] [[c/Same]]', { files, from: 'a/Note.md', to: 'a/Same.md' }), '[[b/Same|Same]] [[c/Same]]');
  assert.equal(run('[[Same|text]]', { files, from: 'b/Same.md', to: 'd/Same.md' }), '[[d/Same|text]]');
  assert.equal(run('[[Other]] [o](b/Other.md)', { files, from: 'b/Other.md', to: 'b/a]b.md' }), '[[Other]] [o](b/a%5Db.md)', 'can not be written as a wiki link');
});

test('Links to headings: the note is adapted, the heading stays', () => {
  const o = { files: ['Old.md', 'Other.md'], from: 'Old.md', to: 'dir/New.md' };
  assert.equal(run('[[Old#Part]] [[Old#A#B|text]] [[old.md#Pro/Contra]] [a](Old.md#part)', o), '[[New#Part]] [[New#A#B|text]] [[New.md#Pro/Contra]] [a](dir/New.md#part)');
  // The path is added because the name alone would lead to another note
  assert.equal(run('[[Same#Part]]', { files: ['a/Note.md', 'b/Same.md'], from: 'a/Note.md', to: 'a/Same.md' }), '[[b/Same#Part|Same#Part]]');
  // Names with a “#” of their own
  assert.equal(run('[[C#]] [[C#Tips]] [[C#Tips#Part]]', { files: ['C.md', 'C#.md', 'C#Tips.md'], from: 'C#Tips.md', to: 'Tricks.md' }), '[[C#]] [[Tricks]] [[Tricks#Part]]');
  const at = (target, ...files) => { const r = links.index(files).wiki(target, ''); return r && [r.path, r.heading]; };
  assert.deepEqual(at('Plan#Pro/Contra', 'Contra.md', 'x/Plan.md'), ['x/Plan.md', 'Pro/Contra'], 'the “/” belongs to the heading');
  assert.deepEqual(at('C#/Basics', 'C#/Basics.md', 'C.md'), ['C#/Basics.md', '']);
  assert.equal(at('Ticket #12', 'Ticket.md'), null, 'a name, not a heading');
  assert.equal(at('#Part', 'Part.md'), null, 'a place in the same note');
});

test('Deliberately odd notes do not slow anything down', () => {
  const start = Date.now();
  for (const x of ['a#', '#', 'a/#b', '[[a#b]]']) links.lineTo(`[[${x.repeat(200000)}]]`, { from: 'n.md', to: 'x.md', files: links.index(['a.md']) });
  for (const x of ['[', '[[', '](<', '](', '](( ', '[[a|', '> ', '` `` ', '[a]', '\\', '[x]: ', '~~~\n', '[[a]]', '[a](b)']) links.find(x.repeat(200000));
  assert.ok(Date.now() - start < 3000, `${Date.now() - start} ms`);
});

test('Server: all notes are adapted, the result says how many', async () => {
  const s = await startServer(), alice = await s.addUser(await s.setupAdmin(), 'alice'), win = path.join(s.notes, 'win.md');
  await write(s, alice, 'Plan.md', '# Plan\n![p](attachments/p.png)');
  fs.mkdirSync(path.join(s.notes, 'attachments')); fs.writeFileSync(path.join(s.notes, 'attachments/p.png'), 'x');
  await write(s, alice, 'a.md', '[[Plan]] and [Plan](Plan.md)');
  await write(s, alice, 'sub/b.md', '[x](../Plan.md)');
  await write(s, alice, 'c.md', 'no link');
  fs.writeFileSync(win, 'one\r\n[[Plan]]\r\n');
  const untouched = fs.statSync(path.join(s.notes, 'c.md')).mtimeMs;
  assert.deepEqual(await rename(s, alice, 'Plan.md', 'Projects/Big plan.md'), { notes: 4, links: 5, failed: 0 });
  assert.equal(await read(s, alice, 'a.md'), '[[Big plan]] and [Plan](Projects/Big%20plan.md)');
  assert.equal(await read(s, alice, 'sub/b.md'), '[x](../Projects/Big%20plan.md)');
  assert.equal(await read(s, alice, 'Projects/Big plan.md'), '# Plan\n![p](../attachments/p.png)');
  assert.equal(fs.readFileSync(win, 'utf8'), 'one\r\n[[Big plan]]\r\n');
  assert.equal(fs.statSync(path.join(s.notes, 'c.md')).mtimeMs, untouched, 'other notes are not written');
  assert.deepEqual((await s.get('/api/backlinks?path=' + enc('Projects/Big plan.md'), alice.cookie)).body.results.map(r => r.path).sort(), ['a.md', 'sub/b.md', 'win.md']);
});

test('Backlinks: exactly the notes where a click leads to this one', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), bob = await s.addUser(admin, 'bob'), A = `.private/${alice.id}/`;
  const back = async (user, p) => (await s.get('/api/backlinks?path=' + enc(p), user.cookie)).body.results.map(r => r.path).sort();
  for (const [p, text] of Object.entries({
    'A/Plan.md': '[[Plan]] [self](Plan.md)', 'B/Plan.md': '', 'wiki.md': 'x\n- see [[A/Plan|the plan]] today', 'heading.md': '[[A/Plan#Goal]]', 'md.md': '[Plan](A/Plan.md "Title") and [[Missing]]', 'B/up.md': '[x](../A/Plan.md#goal)',
    'name.md': '[[Plan]]', 'B/near.md': '[[Plan]]', 'code.md': '```\n[[A/Plan]]\n```\n`[[A/Plan]]` [x](https://example.com/A/Plan.md)', [A + 'mine.md']: '[[A/Plan]]',
  })) await write(s, alice, p, text);
  // [[Plan]] in folder B means the note next to it, elsewhere the first one
  assert.deepEqual(await back(bob, 'A/Plan.md'), ['B/up.md', 'heading.md', 'md.md', 'name.md', 'wiki.md']);
  assert.deepEqual(await back(alice, 'A/Plan.md'), [A + 'mine.md', 'B/up.md', 'heading.md', 'md.md', 'name.md', 'wiki.md']);
  assert.deepEqual(await back(bob, 'B/Plan.md'), ['B/near.md']);
  const { results } = (await s.get('/api/backlinks?path=A/Plan.md', bob.cookie)).body;
  assert.equal(results.find(r => r.path === 'wiki.md').text, '- see [[A/Plan|the plan]] today');
});

test('Private notes: adapted as well, but nobody learns anything about them', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), bob = await s.addUser(admin, 'bob'), A = `.private/${alice.id}/`, B = `.private/${bob.id}/`;
  await write(s, alice, 'Team.md', 'x'); await write(s, alice, 'shared.md', '[[Team]] [[Diary]] [t](Team.md)');
  await write(s, alice, A + 'Diary.md', '[[Team]] [t](../../Team.md)'); await write(s, alice, A + 'More.md', '[[Diary]]');
  await write(s, bob, B + 'bob.md', '[[Team]]');
  // shared note renamed: bob's private note is right afterwards, alice's result does not mention it
  assert.deepEqual(await rename(s, alice, 'Team.md', 'Crew.md'), { notes: 2, links: 4, failed: 0 });
  assert.equal(await read(s, bob, B + 'bob.md'), '[[Crew]]');
  assert.equal(await read(s, alice, A + 'Diary.md'), '[[Crew]] [t](../../Crew.md)');
  // private note renamed: the shared note must not reveal the new name
  assert.deepEqual(await rename(s, alice, A + 'Diary.md', A + 'Secret title.md'), { notes: 1, links: 1, failed: 0 });
  assert.equal(await read(s, alice, A + 'More.md'), '[[Secret title]]');
  assert.equal(await read(s, bob, 'shared.md'), '[[Crew]] [[Diary]] [t](Crew.md)');
  // moved to “Private”: shared and other people's notes don't name the private place
  await rename(s, alice, 'Crew.md', A + 'Hidden.md');
  assert.equal(await read(s, bob, 'shared.md'), '[[Crew]] [[Diary]] [t](Crew.md)');
  assert.equal(await read(s, bob, B + 'bob.md'), '[[Crew]]');
  assert.equal(await read(s, alice, A + 'Secret title.md'), '[[Hidden]] [t](Hidden.md)');
  // shared again, together with a link to something that stays private
  await write(s, alice, A + 'Out.md', '[[Hidden]] [h](Hidden.md)');
  await rename(s, alice, A + 'Out.md', 'Out.md');
  assert.ok(!(await read(s, bob, 'Out.md')).includes('.private'));
});

test('Notes that are open live: nobody loses what they are writing', async () => {
  const s = await startServer(), admin = await s.setupAdmin(), alice = await s.addUser(admin, 'alice'), bob = await s.addUser(admin, 'bob');
  await write(s, alice, 'Old.md', '[self](Old.md)'); await write(s, alice, 'open.md', 'start [[Old]] middle [x](Old.md) end');
  const b = await connect(s, bob, 'open.md'), o = await connect(s, bob, 'Old.md');
  b.insert('typing 1 ');
  const done = rename(s, alice, 'Old.md', 'dir/New.md');
  b.insert('typing 2 ');
  assert.equal((await done).links, 3);
  b.insert('typing 3 ');
  const want = 'typing 3 typing 2 typing 1 start [[New]] middle [x](dir/New.md) end';
  await until(() => b.text() === want, 'links arrive in the open note');
  await until(() => fs.readFileSync(path.join(s.notes, 'open.md'), 'utf8') === want, 'saved');
  await until(() => o.text() === '[self](New.md)', 'link in the renamed note itself');
  for (const c of [b, o]) c.close();
});
