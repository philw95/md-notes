---
tags: [guide, start]
---
# Welcome to MD Notes 👋

Every note is a perfectly normal **Markdown file** on your server. You can open it in other apps, back it up or pass it on at any time – nothing is locked away in a database. This note shows you everything important. Feel free to edit or delete it.

> [!TIP] The fastest way to learn
> Click **Edit** in the top right – then you can see how everything in this note is written.

## Quick start

| What | Shortcut |
| --- | --- |
| New note | `Ctrl + Alt + N` or the ＋ in the files panel – choose *Shared* or *Only for me* |
| Open a note quickly | `Ctrl + K` |
| Search all notes | `Ctrl + Shift + F` |
| Read ↔ edit | `Ctrl + E` |
| Save | automatic – or `Ctrl + S` |
| Undo / redo | `Ctrl + Z` / `Ctrl + Y` |
| Focus mode (just the text) | `Ctrl + .` |
| Bold / italic / link | `Ctrl + B` / `Ctrl + I` / `Ctrl + L` |

On a Mac, use `Cmd` instead of `Ctrl`.

## Layout

On the far left is the **bar** with home page, files, search, tags and open comments. Next to it is the matching panel, and on the right your note.

- **Home page:** recently edited notes, open tasks from all notes, your tags – and **Daily note** creates today’s note with one click – in your private area under `Private/Journal`, only you can see it.
- **Files:** the folder tree. Your private area is at the top, the **trash** at the bottom. Right-click notes and folders to see all actions (rename, move, duplicate, download …).
- **Table of contents:** to the right of the note if there is enough room – otherwise a narrow bar with one line per heading. Hover over it to open it; a click jumps to the heading.
- **Status bar** at the bottom while editing: line and column, selected words, words, characters and reading time.

## The four views

Notes open for **reading**. **Edit** takes you to the view you used last:

- **Live** – the note stays formatted. Click a paragraph, a heading or a list: exactly this part turns into Markdown text. Press `Esc` or click next to it and it is formatted again.
- **Text** – the plain Markdown text with line numbers.
- **Split** – the text on the left, the preview on the right; both scroll together.
- **Read** – just look. You can still tick task boxes directly.

### Working in Live

- Pressing `Enter` twice at the end of a paragraph starts a new one below; the arrow keys take you to the previous or next block.
- Move the mouse into the gap **between two paragraphs** and a line with **(+)** appears – a click inserts a new paragraph there.
- Drag a paragraph to another place with the **⋮⋮** handle on its left.
- **Right-click** a paragraph: insert above or below, duplicate, move or delete.

### Working in the text editor

- As in VS Code, you can **fold** sections: the arrow next to the line number folds a heading with its section, a code block, the properties at the top or a callout, `⋯` unfolds it again. Shortcuts: `Ctrl + Shift + [` and `Ctrl + Shift + ]`. This only changes the view, not the file.
- **Right-click** in the editor shows all formatting options, “Fold all headings” and “Unfold all”. `Shift` + right-click opens the normal browser menu.
- In the bottom right of the status bar, use **Aa** to choose how the text looks while editing: *Plain text*, *Colours only* or *Formatted* – separately for the text editor and for Live.

## Toolbar & help

The toolbar is ordered by where your note will be displayed correctly:

- **Markdown** – the standard, works everywhere. Headings H1–H6 are in the drop-down menu.
- **GitHub** – strikethrough, tasks, tables, callouts, footnotes, diagrams, formulas and emoji. Works on GitHub, in Obsidian and many other apps.
- **Extras** – set apart by colour, only available here: wiki links, spoilers and comments.

On the far right, **Help** opens a window with examples of all features – to copy or insert directly. Right-clicking a toolbar button jumps straight to the matching help entry.

## Writing together

Several people can write **in the same note at the same time**. At the top you can see who is there; in the text you see the others’ cursors and selections in their colour, and in Live also which paragraph they are working on. Everyone has their own undo – so you never undo someone else’s change by accident. The top right shows who edited the note last.

## Appearance

In the account menu (your initials in the bottom left) you will find **Appearance**. Everything there only applies to you:

- **Layout:** *Seamless* or *Cards* – with cards, the areas and the note itself float as separate cards.
- **Writing surface:** *Soft surface* or *Sheet of paper*.
- **Page width:** *Narrow*, *Normal*, *Wide* or *Full width* (the table of contents stays collapsed there).
- **Table of contents:** *Dock when there is room* or *Always collapsed* – can also be switched in the status bar while editing.
- **Appearance while editing** for the text editor and Live, and whether long lines in code blocks are wrapped.
- **Colours & style:** 13 designs, each in light and dark. You can also switch between light and dark with the symbol in the bottom left of the bar.

You can change the **language** under **My account**. By default, MD Notes uses the language of your browser.

## Private notes 🔒

At the very top of the file tree is **Private**: only you can see what is in there – nobody else, not even an administrator in the app. Right-click a note to move it **to “Private”** or to **share it with everyone** again later. Images in private notes are stored in the private area too.

> [!WARNING] Private does not mean encrypted
> The files are stored unencrypted on the server and – depending on the settings – are versioned too. Anyone with direct access to the server can read them.

## Upload & download

Use the upload button in the files panel – or simply drag from your computer onto the file tree – to add notes (`.md`, `.txt`), images, **whole folders** and **ZIP archives**. **HTML pages** are turned into notes automatically and **iPhone photos (HEIC)** into JPG. You can also add images with `Ctrl + V` or the image button – upload, choose from your notes or use a link.

To download: right-click a note to get it as `.md`, right-click a folder to get a **ZIP archive**.

## Links

Use double square brackets to link other notes: [[Welcome]]. If the note does not exist yet, a click creates it – for example [[Ideas]]. Below every note you can see which other notes link to it.

The easiest way: drag a note or an image from the file tree into your document – the right link is inserted automatically.

## Tags

Just write #ideas or #project/website anywhere in the text, or at the top in the properties (`tags: [a, b]`). You will find all tags on the left under **Tags**, with sub-levels such as `project/website`. A click shows all notes with that tag.

## Versions & trash

Every change is versioned automatically with **Git**. The clock symbol in the top right shows all versions of a note and what changed, and lets you restore any old version.

Deleted notes and folders go to the **trash** at the bottom of the files panel. From there you can restore them or delete them forever.

## Users & roles

- **Administrator** – can do everything, including creating and managing users.
- **Editor** – can read, write, upload and delete notes.
- **Viewer** – can only read.

You sign in with a username and password or – if configured – with your company login (OIDC). Under **My account** you can change your name and password and protect your account with an **authenticator app** or a **passkey** (fingerprint, face or PIN). For administrators, such a second step is usually required. With a passkey you can also sign in without any password.

> [!IMPORTANT] Keep your recovery codes safe
> They get you into your account if your phone is gone. If you have none left, an administrator can reset your two-factor authentication.

---

# What Markdown looks like

Everything from here on is for trying things out. Open the note in **Live** or **Text** to see how it is written.

## Text

**Bold**, *italic*, ~~strikethrough~~, ==highlighted== and `inline code`. Clicking inline code copies it.

## Tasks

- [x] Install MD Notes
- [ ] Write your first note
- [ ] Insert an image with Ctrl + V

## Spoilers & comments

:::spoiler Show solution
Here is the **hidden** content – it only becomes visible after a click.
:::

<!-- @MD Notes · Tip
This is a comment box for remarks within the team. “Done” removes it from the note. You will find all open comments in the bar on the left.
-->

Spoiler: the line `:::spoiler Title`, then the content, then `:::`.
Comment: `<!-- @Name · Date` … `-->` – or simply use the buttons under **Extras**.

## Callouts

> [!NOTE]
> Callouts are written as on GitHub: `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]` or `> [!CAUTION]`.

> [!WARNING]- Collapsible
> With a `-` after the bracket, the box starts collapsed, with `+` expanded.

## Footnotes

Add a footnote with `[^1]` in the text[^1] and write the explanation somewhere below.

## Diagrams

Use a `mermaid` code block to draw diagrams from text – or the diagram button in the toolbar:

```mermaid
flowchart LR
  A[Write note] --> B{Done?}
  B -->|Yes| C[Save]
  B -->|No| A
```

## Formulas

Formulas are written in LaTeX: inline between single dollar signs such as $E = mc^2$, as a separate block between double ones:

$$
\sum_{k=1}^{n} k = \frac{n(n+1)}{2}
$$

The Σ button inserts formulas, fractions, roots and matrices. Amounts such as 5$ stay normal text.

## Emoji

Type a colon and the beginning of the name, for example `:rock` or `:hea` – suggestions appear 🚀 ❤️. The names are the same as on GitHub. Written-out codes such as `:tada:` are displayed too :tada:

## Code

Code blocks are coloured to match the language and have line numbers and a copy button. Whether long lines are wrapped can be switched in the status bar while editing, or in the **⋯** menu when reading:

```js
function hello(name) {
  return `Hello ${name}!`;
}
```

## Table

| Left | Centre | Right |
| :--- | :---: | ---: |
| Text | Text | 12.50 € |
| Colons in the separator row | align | the column |

[^1]: This is what a footnote looks like. Click ↩ to jump back.
