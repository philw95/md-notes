<p align="center"><img src="public/favicon.svg" width="96" height="96" alt="MD Notes logo"></p>

<h1 align="center">MD Notes</h1>

<p align="center">
  A lean, self-hosted Markdown editor with a tidy interface.<br>
  Every note is a normal <code>.md</code> file on your server, without a database and without a format of its own.
</p>

<p align="center"><b>English</b> · <a href="README.de.md">Deutsch</a></p>

<div align="center">

[![Version](https://img.shields.io/badge/Version-1.5.0-5b5bd6)](../../tags)
[![Checks](../../actions/workflows/checks.yml/badge.svg)](../../actions/workflows/checks.yml)
[![Docker image](../../actions/workflows/docker-image.yml/badge.svg)](../../actions/workflows/docker-image.yml)
[![Platforms](https://img.shields.io/badge/Docker-amd64%20%7C%20arm64-2496ed?logo=docker&logoColor=white)](#installation-with-docker-recommended)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2018-5fa04e?logo=nodedotjs&logoColor=white)](#installation-without-docker)
[![License](https://img.shields.io/badge/License-MIT-6b7280)](LICENSE)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/live-editor-dark.png">
  <img src="docs/live-editor-light.png" alt="Live view: Anna edits a paragraph while Jonas works on the callout below it. The file tree is on the left, the table of contents on the right.">
</picture>

<p align="center"><em>Live view: the paragraph you click turns into Markdown, the rest stays formatted. Jonas is writing along.</em></p>

## Features

- **Edit together live** (like Google Docs): several people write in the same note at the same time – even in the same paragraph.
  You see the others’ cursors with their names, in the live view the paragraph someone is working on, and at the top who has the
  note open. Undo only takes back your *own* changes.
- **English and German:** the interface follows the language of your browser and can be changed in your account (see [Language](#language))
- **Layout:** a narrow icon bar on the left (home, tasks, files, search, tags, comments, light/dark, account) with a fold-out panel;
  clicking the active icon again closes it. On a phone, the bar becomes the navigation at the bottom of the screen.
- **Home page:** greeting, search, recently edited notes (with author), open tasks (what is due first, tick them right there),
  open comments and tags
- **Tasks:** a page with all tasks from all notes – open or done, grouped by due date (overdue, today, next 7 days, later), with filters for folders and tags.
  You choose the date in a small calendar, there or in the note (see [Tasks and due dates](#tasks-and-due-dates))
- **Favourites:** the star in the header (or in the menu of a note) puts a note at the top of the file tree and on the home page. Everyone has their own, nobody else can see them
- **Print or save as PDF** (⋯ menu in the top right): the whole note, always light, without anything of the interface. Spoilers are opened, comments and buttons are left out
- **Install as an app** on the phone and computer, with an icon of its own and without the browser bar (see [Installing as an app](#installing-as-an-app))
- **Pull down to reload** on the phone: at the very top of the home page or of a note you are reading
- **Trash:** view deleted files at the bottom of the files panel, restore them or delete them forever – also automatically after some time if you like (`TRASH_DAYS`)
- **Coloured tags:** every tag has a fixed colour; the tag panel shows how often tags are used and nested tags (`#tech/docker`)
- **Inline code** (`like this`) is copied to the clipboard with a click
- **New note:** in the dialog you choose **Shared** or **Only for me** (private area); your last choice is preselected
- **Daily note:** one click creates or opens `Private/Journal/YYYY-MM-DD.md` in your own private area – only you can see it
- **Templates:** every note in the folder `Templates` can be chosen when creating a new note, with placeholders such as `{{title}}` and `{{date}}` – for the daily note too
  (see [Templates](#templates))
- **Table of contents** on the right as a card if there is enough room – otherwise as a **minimap** (one line per heading, a click
  jumps there, hovering shows the table of contents) – in Read, Live, Split and in the text editor
- **Live view:** the note is shown formatted. A click on a paragraph, heading, list or table turns exactly that part into Markdown text.
  `Esc` or a click next to it formats it again, ↑/↓ takes you to the next block. Pressing Enter twice at the end of a paragraph
  finishes it and starts a new one below.
  **Insert a paragraph in between:** move the mouse into the gap between two paragraphs – a line with (+) appears, a click creates a
  new paragraph there. If it stays empty, it disappears again (without a trace in the undo history).
  **Move paragraphs:** hovering shows a handle (⋮⋮) to the left of every block – use it to drag the paragraph, heading, list or box
  to a new place with the mouse or your finger. Undo also takes back a move.
- **Tags:** `#tag` in the text (nested too, like `#project/website`) or in the front matter (`tags: [a, b]`).
  All tags are in the side panel, a click shows the matching notes. In the search, enter `#tag`.
- **Automatic versioning with Git:** a commit is created automatically after every change (by default 60 seconds after the last change,
  every 5 minutes at the latest). The clock symbol shows all versions of a note with a coloured comparison, and you can restore any
  version. Renames are followed.
- **Syntax highlighting** in code blocks (highlight.js, ~40 languages, bundled locally)
- **Callouts** in the GitHub/Obsidian format (`> [!NOTE]`, `> [!TIP]`, `> [!WARNING]` …, collapsible too)
- **Footnotes** (`[^1]`)
- **Formulas** in LaTeX notation: `$a^2+b^2=c^2$` inline, `$$ … $$` as a block (KaTeX, bundled locally, only loaded when needed)
- **Emoji codes** such as `:rocket:` 🚀 (the GitHub list with ~1,900 emoji); typing `:` + name shows suggestions, and the one you choose
  is inserted as a real emoji so that every other app can read it
- **Diagrams with Mermaid** (flowcharts, sequence, Gantt, state and ER diagrams, mind maps, timelines, pie charts …)
- **Spoiler boxes** (expandable) and **comment boxes** with a “Done” button
- **Copy button and line numbers** on every code block (the numbers are not copied), line numbers in the text and split views too
- Undo/redo via button and shortcut, save button
- File tree with folders: create, rename, duplicate, delete, move by drag & drop
- **Import files, folders and archives** (⬆ button in the files panel, right-click a folder or simply drag from your computer onto the
  file tree – whole folders too):
  - **`.md`** (also `.markdown`) and **`.txt`** become notes; text is saved as UTF-8 (old Windows encoding, BOM and Windows line endings
    are converted)
  - **Images** (PNG, JPG, GIF, WebP, SVG, AVIF, BMP) go into the folder
  - **iPhone photos (HEIC/HEIF)** are converted to JPG automatically
  - **HTML pages** are converted to Markdown notes (headings, lists, tables, links, code); embedded images are stored as separate files,
    links to other imported pages then point to the notes
  - **Whole folders and ZIP archives** are imported with all subfolders; system folders such as `.obsidian`, `.git` or `__MACOSX` are skipped
  - At the end, a summary shows what was imported, converted or skipped. Files with the same name are not overwritten but numbered.
    Limits: 25 MB per file, 5000 files or 500 MB per import.
  - Conversion happens in the browser; the server only accepts `.md`, `.txt` and images and also checks their content.
    Uploaded files are served with a strict security policy – scripts, e.g. in SVG images, never run.
- **Download a folder as ZIP** (right-click a folder) – or all notes at once (right-click empty space in the file tree).
  The archive is created while downloading; `.git` and the trash are not included. Viewers can do this too.
- Editor with a toolbar and automatic saving. The **appearance while editing** (the **Aa** button in the bottom right of the status bar in Live, Text and
  Split, or under *Appearance*) can be set to **Plain text** (everything the same size in monospace, without colours), **Colours only**
  (Markdown characters subtly coloured) or **Formatted** (with colours, large headings and visible bold/italic). The text editor and Live
  each have their own setting (default: text editor *Plain text*, Live *Formatted*). Your choice is saved in your account.
- **Folding as in VS Code** (Text and Split): the arrow next to the line number folds headings with their section, code blocks, front matter and
  quotes/callouts; ⋯ unfolds them again. Shortcuts Ctrl+Shift+[ / ], and in the right-click menu “Fold all headings” and “Unfold all”.
  Folding only changes the view, not the file.
- Notes open for **reading**. **Edit** takes you to the mode you used last: **Live**, **Text** (plain Markdown) or **Split** (with synchronised scrolling)
- The top right shows **who edited the note last and when**
- **Find and replace** in Text and Split (**Ctrl+F**, **Ctrl+H**): all matches are marked and counted, with options for upper and lower case (**Alt+C**), whole words (**Alt+W**) and
  regular expressions (**Alt+R**) as in VS Code. With these, `(\d{2})\.(\d{2})\.(\d{4})` and the replacement `$3-$2-$1` turn 02.01.2027 into 2027-01-02. "Replace all" can be undone in one step.
  In Read and Live, Ctrl+F is the search of the browser
- Selected text shows its **spaces as dots and its tabs as arrows**, as in VS Code. They are only drawn and never end up in the note
- Undo/redo works in sensible steps (pause, end of sentence, new line) instead of character by character
- **Status bar** at the bottom of the editor (Live, Text, Split): words, characters and reading time, on the left the line/column of the cursor or
  the words and characters of the selection. A button there switches whether **long lines in code blocks** are wrapped or stay on one line
  (when reading and on the phone it is in the **⋯** menu in the top right). The choice is saved in your account
- Wiki links `[[Note]]` or `[[Note|display text]]`; missing notes are created with a click. `[[Note#Heading]]` leads straight to a heading, `[[#Heading]]` to one in the same note.
  Typing `[[` suggests notes, and after `#` the headings of the note. Private notes are only suggested in private ones
- **Links stay intact:** if you rename or move a note, an image or a folder, all links to it are adapted – wiki links and Markdown links, in all notes. Notes that are open right now
  are changed without disturbing anyone writing in them. Private notes stay private: shared notes never learn where one is (or was moved to)
- Backlinks: below every note you can see which other notes link to it, with wiki links or Markdown links
- Task lists `- [ ]`: tick boxes directly in the preview
- **Insert images** with the image button: **upload** (goes to `attachments/`), choose an existing image **from your notes** (with thumbnails
  and search) or embed one from a web address **by link** (with preview); also via **Ctrl+V** and drag & drop from your computer or the file tree
- **Videos from YouTube, Vimeo and PeerTube:** `![Title](https://youtu.be/…)` becomes a link with a play sign. Nothing is loaded from the platform before a click, then the video runs in a small window
  while you go on reading and writing (see [Videos](#videos))
- Quick search **Ctrl+K** across file names and full text, including “create new note”. Finds notes that contain all the words, no matter where. Words in quotes (`"new hose"`) have to be next to each other
- **Choose your own look** (account menu → “Appearance”):
  - **Layout:** *Seamless* (all areas flush, classic and space-saving) or *Cards* (every area floats as its own card with spacing and shadow –
    the note itself is a card too in Read, Live and Text)
  - **Writing surface:** *Soft surface* (default – a slightly lighter background behind the text) or *Sheet of paper* (the note lies on a darker
    background like a sheet with a border and shadow); applies to Read, Live and Text, not to Split
  - **Page width:** *Narrow* (640 px), *Normal* (760 px, default), *Wide* (1000 px – room for tables and code) or *Full width*; applies to Read,
    Live and the text editor together. With *Full width* the table of contents stays collapsed (bar on the right, opens on hover)
  - **Table of contents:** *Dock when there is room* or *Always collapsed* (for Narrow/Normal/Wide) – there or in the status bar while editing
  - **Colours & style:** 13 designs, each in light and dark – Warm, Clear, Nord, Glass, Paper, Mono, Brutal, Terminal, Solarized, Neon, Pastel, Forest, Ocean
  - **Long lines in code blocks:** on one line or wrapped
  - **Tab key:** writes a real tab (default) or 4 spaces. Lists and code blocks that are already indented go on as they are, and YAML always gets spaces. Also in the status bar
  - **Line numbers** (Text and Split): with a dividing line to the text (default) or without. The current line is highlighted in both cases, and thin lines show what an indented line belongs to

  Everything can be combined freely, only applies to the individual user and is saved in the account (all devices).
- **Version number** at the bottom of the icon bar (can be hidden under “Appearance”). A click, or “About MD Notes” in the account menu, shows the links to the
  GitHub repository and to what is new in this version
- **Toolbar ordered by origin:**
  - **Markdown** (CommonMark standard, works everywhere): headings H1–H6 as a drop-down menu, bold, italic, code, lists, quote, link, image, code block, divider
  - **GitHub** (displayed correctly on GitHub, in Obsidian and in many other apps): strikethrough, tasks, tables (official GFM) as well as callouts,
    footnotes, Mermaid diagrams, formulas and emoji (GitHub extensions)
  - **Extras** (only in this app, wiki links also in Obsidian): wiki links, spoilers, comments
- **Right-click menu:** in the editor all formatting options and elements (with submenus, e.g. Insert → Callout → Tip), cut/copy/paste; in the live view
  on a paragraph: edit, new paragraph above/below, duplicate, move up/down, delete. **Shift + right-click** opens the normal browser menu
  (e.g. for spelling suggestions).
- **Right-click the toolbar:** run the function or jump straight to the matching entry of the Markdown help
- **Drag files from the tree into the document:** inserts the right Markdown – notes as a wiki link `[[Note]]`, images as `![Name](path)`, other files
  as a link; in the live view a line shows where it will go
- Scroll bars in the style of the chosen design
- **Markdown help** (“Help” button on the right of the toolbar): all features with an example, preview and further options (e.g. table alignment,
  collapsible callouts, types of diagrams), searchable; every example can be copied or inserted into the note directly
- Tables: column alignment with `:---` / `:---:` / `---:` and zebra stripes as on GitHub
- `~~Text~~` is not shown struck through while editing, only in Read/Live
- Light and dark mode, focus mode, mobile view
- Conflict detection: if a file was changed on the server, you are asked instead of it being overwritten
- Deleting moves files to the hidden folder `.trash` (can be restored)
- **Users & roles:** administrator, editor, viewer – with user management in the browser
- **Passkeys:** sign in with your fingerprint, face, PIN or security key, without any password if you like
- **Two-factor authentication** with an authenticator app or passkey, required for administrators or for everyone (can be turned off, but this is not recommended)
- **Login with a password and/or OIDC/SSO** (Authentik, Keycloak, Authelia, Zitadel, Pocket ID, Entra ID, Google …), configurable in the app or with
  environment variables
- Git versions carry the real author (name + email of the user)

## Installation with Docker (recommended)

You only need the file [`docker-compose.yml`](docker-compose.yml). It uses the ready-made image `ghcr.io/philw95/md-notes:latest`, i.e. always the version published last.
The image is available for Intel/AMD and ARM (e.g. Raspberry Pi).

**1. Create a folder and download the file**

```bash
mkdir -p md-notes && cd md-notes
```

```bash
curl -fsSLO https://raw.githubusercontent.com/philw95/md-notes/main/docker-compose.yml
```

If you like, adjust the port and folders in it. Most other things can be set in the app later.

**2. Create SECRET_KEY** (goes into the file `.env`)

```bash
grep -qs '^SECRET_KEY=.' .env || echo "SECRET_KEY=$(openssl rand -base64 60 | tr -d '\n')" >> .env
chmod 600 .env
```

Also store the key in your password manager (more about it: [Secret key](#secret-key-secret_key)).

**3. Start**

```bash
docker compose up -d
```

The editor is then available at `http://<server>:3000`. On your first visit you create the **first administrator** (or sign in directly via SSO –
whoever comes first becomes the admin, unless `OIDC_ADMIN_GROUP` is set: then only members of that group do).

Everything is stored next to `docker-compose.yml`:

| Path | Content |
| ---- | ------- |
| `./notes` | your notes as `.md` files, images and the Git history |
| `./data` | users (`users.json`), sessions (`sessions.json`) and settings from the app (`settings.json`) |
| `.env` | the secret key |

A note on file permissions: at startup, the container adjusts the ownership of `/notes` and `/data` and then runs as `PUID`/`PGID` (default `1000:1000`).
If the files should belong to another user on the host, enter that user’s IDs (`id -u` and `id -g`). With `FIX_PERMISSIONS=false`, nothing is changed automatically.

### Updating

In the folder with `docker-compose.yml`. Notes, users and settings are kept:

```bash
docker compose pull && docker compose up -d
```

If you would rather decide yourself when a new version is installed, enter a fixed version in `docker-compose.yml` instead of `latest`, e.g. `ghcr.io/philw95/md-notes:1.0.2`.
All versions are listed under [Releases](https://github.com/philw95/md-notes/releases), and the [changelog](CHANGELOG.md) says what changed.

**Have you built the image yourself so far?** Then replace the line `build: .` in your `docker-compose.yml` with `image: ghcr.io/philw95/md-notes:latest` and run the command above.

### Building the image yourself

Only needed if you want to change the source code:

```bash
git clone https://github.com/philw95/md-notes.git && cd md-notes
```

In `docker-compose.yml`, delete the line `image: …` and enable `build: .`. Create the key as in step 2, then:

```bash
docker compose up -d --build
```

## Installation without Docker

Requires Node.js 18 or later.

```bash
git clone https://github.com/philw95/md-notes.git && cd md-notes
npm ci --omit=dev        # once: installs ws and Yjs (for live editing)
SECRET_KEY=<your key> NOTES_DIR=/path/to/notes DATA_DIR=/path/to/data node server.js
```

To run it permanently, e.g. as a systemd service (`/etc/systemd/system/mdnotes.service`):

```ini
[Unit]
Description=MD Notes
After=network.target

[Service]
WorkingDirectory=/opt/md-notes
ExecStart=/usr/bin/node server.js
# contains the line SECRET_KEY=…  (chmod 600 /etc/mdnotes.env)
EnvironmentFile=/etc/mdnotes.env
Environment=PORT=3000 NOTES_DIR=/srv/notes DATA_DIR=/srv/mdnotes-data BASE_URL=https://notes.example.com
Restart=always
User=www-data

[Install]
WantedBy=multi-user.target
```

## Settings

**Only `SECRET_KEY` is required.** Everything else has a default value, and as an administrator you can set most of it conveniently in the app
(user menu in the bottom left).

Where a value comes from is decided in this order:

1. **Environment variable** – always takes precedence
2. **`settings.json`** in the data folder – this is where the app saves its settings
3. **Default value**

> **Variables always win, even if you add them later.** If you set a variable for a value that has already been set in the app, the variable applies from the
> next start on, and the app only displays the value. The value from the app is kept and applies again as soon as you remove the variable.
> An empty variable counts as not set.

### Required

| Variable | Meaning | Can be set via |
| -------- | ------- | -------------- |
| `SECRET_KEY` | Key that encrypts the 2FA keys and the SSO secret saved in the app. Create it with `openssl rand -base64 60 \| tr -d '\n'`. Only dispensable if nothing but SSO is allowed (`LOGIN_METHODS=sso`) | variable only (or `SECRET_KEY_FILE`) |

### Environment variable only

The app never shows these values. They don’t belong in `settings.json` either.

| Variable | Default | Meaning |
| -------- | ------- | ------- |
| `SECRET_KEY_OLD` | *(empty)* | Previous key, only while changing the key |
| `SECRET_KEY_FILE` / `SECRET_KEY_OLD_FILE` | *(empty)* | Alternative for Docker secrets: file that contains the key |
| `ADMIN_USER` / `ADMIN_PASS` | *(empty)* | Creates an administrator at the first start |

Only in the Docker container, visible in the app but not changeable:

| Variable | Default | Meaning |
| -------- | ------- | ------- |
| `PUID` / `PGID` | `1000` / `1000` | User and group that own the files on the host |
| `FIX_PERMISSIONS` | `true` | `false`: don’t adjust ownership at startup |

### Environment variable or settings.json only

The app shows these values, but they can’t be changed there. They apply after a restart.

| Variable | In `settings.json` | Default | Meaning |
| -------- | ------------------ | ------- | ------- |
| `PORT` | `port` | `3000` | Port of the web server |
| `HOST` | `host` | `0.0.0.0` | Address to listen on |
| `NOTES_DIR` | `notesDir` | `./notes` | Folder with the Markdown files |
| `DATA_DIR` | `dataDir` | `./data` | Folder for users, sessions and settings |

- **With Docker**, `NOTES_DIR` and `DATA_DIR` are fixed to `/notes` and `/data` in the image, so entries in `settings.json` have no effect there.
  Use `volumes` for other folders and `ports` for another port.
- **`dataDir`** moves all data except `settings.json` itself, which stays in the original folder. Move the files by hand first. If `users.json` is missing in the
  new place, MD Notes does not start.
- In `settings.json`, folders must be given as a full path, e.g. `/srv/notes`.

### Also changeable in the app

As long as the variable is **not set**, you change these values in the app, and they apply immediately. If it is set, the app only shows the value.

| Variable | In `settings.json` | Default | Meaning | In the app under |
| -------- | ------------------ | ------- | ------- | ---------------- |
| `BASE_URL` | `baseUrl` | *(automatic)* | Public address, e.g. `https://notes.example.com` – required for OIDC/SSO, recommended for passkeys | Server |
| `COOKIE_SECURE` | `cookieSecure` | `auto` | Send the sign-in cookie over HTTPS only. `auto` detects this for each request (also behind a reverse proxy via `X-Forwarded-Proto`). `true` only if the page is opened exclusively over https://. Never use `false` together with HTTPS, the cookie would then also be sent unencrypted | Server |
| `TRUST_PROXY` | `trustProxy` | `false` | Whether `X-Forwarded-For` counts for the login throttle. `true` behind a reverse proxy if the port can only be reached through it. `auto` trusts all senders in the local network | Server |
| `REQUIRE_2FA` | `require2fa` | `admin` | Who has to use two-factor authentication: `admin` administrators only, `all` everyone, `false` nobody – ⚠️ **not recommended**, see [Two-factor authentication](#two-factor-authentication) | Sign-in |
| `SESSION_DAYS` | `sessionDays` | `30` | How many days you stay signed in | Sign-in |
| `TOTP_ISSUER` | `totpIssuer` | `MD Notes` | Name under which the account appears in the authenticator app and for the passkey | Sign-in |
| `SERVER_LANG` | `serverLang` | `en` | Language of the log and the automatic Git versions: `en` or `de`. Does not affect the interface, see [Language](#language) | Server |
| `VIDEO_EMBEDS` | `videoEmbeds` | `youtube,vimeo` | Where [videos](#videos) in notes may come from: `youtube`, `vimeo` and the names of PeerTube servers, e.g. `youtube,video.example.org`, or `off` | Server |
| `TRASH_DAYS` | `trashDays` | `0` | After how many days something in the trash is deleted forever, `0` = never. Applies to the private notes of all users too, and to what is already in the trash. Older versions stay in the Git history | Server |
| `LOGIN_METHODS` | `loginMethods` | `password,passkey,sso` | [Allowed ways to sign in](#allowed-ways-to-sign-in-login_methods), e.g. `sso` or `passkey` | Sign-in |
| `OIDC_…` | `oidc` | *(empty)* | Access to the SSO provider, see [Login via OIDC / SSO](#login-via-oidc--sso). Here, a **single** variable already locks all fields | SSO |
| `GIT` | `git.mode` | `auto` | `auto`: use Git if installed · `on` · `off` | Versioning (Git) |
| `GIT_DELAY` | `git.delay` | `60` | Seconds without changes until the automatic commit | Versioning (Git) |
| `GIT_PUSH` | `git.push` | `false` | `true`: run `git push` after every commit | Versioning (Git) |
| `GIT_PRIVATE` | `git.private` | `true` | `false`: don’t version private notes in Git (recommended with `GIT_PUSH`) | Versioning (Git) |
| `GIT_NAME` / `GIT_EMAIL` | `git.name` / `git.email` | `MD Notes` / `mdnotes@localhost` | Author of the automatic commits | Versioning (Git) |

### Editing settings.json by hand

It is in the data folder (`./data/settings.json`, in the container `/data/settings.json`) and only contains values that have been changed, for example:

```json
{
  "port": 8080,
  "notesDir": "/srv/notes",
  "baseUrl": "https://notes.example.com",
  "sessionDays": 14,
  "loginMethods": "passkey,sso",
  "git": { "delay": 120, "push": false }
}
```

Changes made by hand apply after a restart. If the file is not valid JSON, MD Notes does not start and states the reason in the log. The SSO secret is stored in it
encrypted (`oidc.secret`) and can only be changed in the app or with `OIDC_CLIENT_SECRET`.

### Behind a reverse proxy

If the editor can be reached from the internet, put it behind a reverse proxy with HTTPS (e.g. Caddy, Traefik, Nginx Proxy Manager).
Then set two things under *Server* (or with a variable):

- **Public address** (`BASE_URL`): the address used to open MD Notes in the browser.
- **Reverse proxy reports the visitors’ address** (`TRUST_PROXY=true`): otherwise all visitors count as one address for the login lock. In that case, only open the
  port for the proxy, e.g. with `"127.0.0.1:3000:3000"` if it runs on the same server. Otherwise someone could bypass the proxy, state a false address and get around the lock.

Example with Caddy:

```
notes.example.com {
    reverse_proxy localhost:3000
}
```

## Language

MD Notes is available in English and German.

- **Automatic:** the interface uses the language of your browser. If it is neither German nor English, English is used. This also applies to the login page and all messages.
- **Choose yourself:** *My account → Language*. Your choice is saved in your account and applies on all devices.
- **Server:** the log, messages at startup and the automatic Git versions are the same for everyone. They are in English by default; set another language with `SERVER_LANG` or under *Server*.

Notes are never translated. The welcome note is created in the language of the first person to open the app.

## Security

- **Sign-in:** passwords with scrypt (16 MB, 5 passes, as recommended by OWASP), sessions with HttpOnly cookies (SameSite=Lax, `Secure` over HTTPS).
  After 5 failed attempts, sign-in is locked for increasingly longer periods per username and address (up to 15 minutes) – even if many attempts arrive at the same time.
  A browser you have already fully signed in with counts separately, so strangers can’t lock you out of your account with wrong passwords.
  Redirects after the login only go to pages of this app.
- **Second factor:** required for administrators, with `REQUIRE_2FA=all` for everyone. `REQUIRE_2FA=false` removes the requirement completely, which we advise against
  (see [Two-factor authentication](#two-factor-authentication)). Every code works only once, wrong codes are throttled per account – even across many addresses.
  Recovery codes are only stored as a hash, the 2FA keys are encrypted. More about it: [Secret key](#secret-key-secret_key).
- **Passkeys:** the server only stores the public key. Every sign-in requires confirmation on the device (fingerprint, face or PIN), is only valid for your own address and
  only once. Changes to passkeys, 2FA or the password always need a fresh confirmation – a stolen session is not enough.
- **Administration:** administrators can only change users and settings shortly after signing in. Once 10 minutes have passed, the app asks for the password and second
  step, a passkey or another SSO sign-in. The confirmation is then valid for another 10 minutes.
- **Requests:** requests that change something need a special header (protection against CSRF), live connections only work from the app’s own page. The app can’t be embedded
  in other pages (clickjacking). Internal errors don’t reveal server paths.
- **Permissions:** viewers can’t change anything – not via the live connection either. If someone loses write access or is deactivated or deleted, this also takes effect on
  open live connections within a few seconds. The name shown while editing together is set by the server. Nobody can give themselves the same name as another account
  (administrators may assign identical names in case two people really share one).
- **Files:** paths are checked strictly (no `..`, no hidden folders such as `.git`, other people’s private areas “don’t exist”). Only `.md` files can be written through the
  note interface, and renaming keeps the file extension. The content of uploaded files is checked, and they are served in a way that nothing in them is executed.
- **History:** if a private note is shared with everyone, others only see the history from that moment on.
- **Stability:** even very large or deliberately odd notes don’t slow down the server. Invalid addresses or broken live messages only end the connection concerned, never the server.
- **Content:** HTML in notes is sanitised (DOMPurify). Scripts, forms, `<style>`, embedded pages, elements covering the whole page and IDs of the app are not possible in notes.
  As a second layer of protection, the browser only runs scripts of this app (Content Security Policy). If a service in front of it changes the page, e.g. Cloudflare
  “Rocket Loader”, turn that feature off there.
- **Videos:** the player is not part of the note. The app checks the address, takes only the ID of the video and the start time from it and puts the address of the player together itself.
  The browser may only load the players of the allowed platforms and PeerTube servers, locked in so that they can’t access notes or the session and can’t replace the page. It closes as soon as someone
  goes to a password field.
- **SSO:** existing accounts are only linked via a one-time link or via an email address entered by an administrator (not one entered by the user or not confirmed by the provider).
  If people can change their address at the provider themselves, turn off linking by email address (`OIDC_LINK_EMAIL=false`). SSO accounts can’t
  give themselves a password, only an administrator can. If you block someone at the provider, their open session in MD Notes stays valid (at most `SESSION_DAYS` after signing in).
  To make it effective immediately, also deactivate them in the user management.
- **Initial setup:** as long as there is no user, the first visitor can create the administrator. So set `ADMIN_USER`/`ADMIN_PASS` or complete the setup right after the start,
  before the page is public. If `users.json` is damaged or unreadable, the server does not start instead of opening the setup again.

## Private notes

Every user has a **🔒 Private** area at the top of the file tree. **Only this user** can see the notes, folders and images in it – no other users, not even administrators.
The server checks this for every request: file tree, opening, saving, search, tags, home page, backlinks, versions, trash, images, ZIP download and editing together.
For others, private notes simply don’t exist (the answer is “not found”).

- Before something goes into the “Private” area (creating, moving, uploading, inserting an image, restoring), a **notice** explains that private notes are not encrypted and –
  depending on the server settings – are versioned. It appears every time until you turn it off with the checkbox; you can turn it back on under “My account”.
- Images inserted into a private note go to `Private/attachments/` and therefore stay private too.
- New private note: right-click “Private” → “New note here” (or subfolder, upload, ZIP)
- Make an existing note/folder private: right-click → **“Move to ‘Private’”**; back again with **“Share with everyone”**.
  If others have the note open, they are disconnected and see a message – without the private location.
- They are still stored as normal `.md` files, in `.private/<user ID>/` inside the notes folder.

**Please note:** the files are not encrypted. Anyone with direct access to the server or the notes folder (e.g. via SSH or a Docker volume) can read them.
Private notes are versioned too; commit messages don’t contain private file names (“Automatic: a private note”). If **`GIT_PUSH`** is active, they would be pushed to the
remote repository as well – in that case it is best to set **`GIT_PRIVATE=off`** or turn off *Version private notes too* in the app so that they never get into Git.
Do this **before** turning on pushing: a push always transfers the whole history, including older versions of private notes.
If a user is **deleted**, their private notes are deleted permanently as well (including private entries in the trash); a user who is only **deactivated** keeps them.
Older versions stay in the Git history, however, as long as private notes are versioned – if you don’t want that, set `GIT_PRIVATE=off`.

Files and folders starting with a dot (`.git`, `.trash`, `.gitignore` …) can never be accessed through the interface or the API.

## Users and roles

| Role          | May                                                          |
| ------------- | ------------------------------------------------------------ |
| Administrator | do everything, including user management                     |
| Editor        | create, change and delete notes, folders and images, restore versions |
| Viewer        | only read, search, view versions, download                   |

Open the user management in the bottom left via your name → **Users**. There you can create users, change roles, reset passwords, create [one-time links for SSO](#login-via-oidc--sso), and deactivate or delete accounts.
Every user can change their name, email, password, language, two-factor authentication and passkeys under **My account**.
Every email address can only belong to one account.

### Two-factor authentication

Whoever signs in with a username and password confirms the sign-in in a second step: with a 6-digit code from an authenticator app (TOTP – e.g. Aegis, 2FAS, Google/Microsoft
Authenticator or a password manager) **or** with a [passkey](#passkeys).

- **Required for administrators.** It is optional for editors and viewers, who turn it on under *My account*.
  Under *Sign-in* or with **`REQUIRE_2FA=all`** it becomes required for everyone.
- **SSO** is not affected by this, there the provider is responsible for the second factor.

> [!WARNING]
> **Turning off the 2FA requirement for administrators is not recommended!**
>
> With **`REQUIRE_2FA=false`** or in the app under *Sign-in → Two-factor authentication → Nobody*, 2FA is no longer required for anyone, not even for
> administrators. **We advise against this.** A guessed, reused or stolen password is then enough for full access: all shared notes, all users, all settings.
> At most this is acceptable for testing or in a network nobody else can get into – never if MD Notes can be reached from the internet.
>
> If only typing the codes bothers you, use a [passkey](#passkeys) instead: it is more convenient and still secure.

Turning it off leaves two-factor authentication active where it is already set up. Whoever no longer wants it removes it under *My account* afterwards. As long as the requirement is
turned off, a warning appears in the log at every start.

If 2FA becomes required (new role or `REQUIRE_2FA=all`) for someone who has only used a password so far, they have to sign in again and set it up then.

- **Setting it up:** if it is required, this happens at the next sign-in, and also right when creating the first administrator. You can’t get into the app before that.
  Otherwise under *My account*. The QR code is created in the browser, the key is not sent to any third-party service.
- **Recovery codes:** when setting it up, you get 10 codes for emergencies. They replace the second step, each works once. Create new ones under *My account*, which makes the old
  ones invalid.
- **New phone:** *My account → Set up a new device* (requires your password and a current code, recovery code or passkey).
- **Phone and codes lost:** an administrator resets the 2FA (*Users → ⋯ → Reset 2FA*). This also removes the passkeys.
- **Only administrator locked out:** whoever has access to the server creates the file `reset-2fa` with the username in the data folder. At the next sign-in attempt, 2FA and passkeys are
  removed and the file is deleted:

  ```bash
  docker exec mdnotes sh -c 'echo USERNAME > /data/reset-2fa'
  ```

  If the account has no password, write a new one after it and change it once you are signed in:

  ```bash
  docker exec mdnotes sh -c 'echo "USERNAME new-password" > /data/reset-2fa'
  ```
- **Time:** the codes depend on the time. The clocks of the server and phone must match to within about 30 seconds.

### Passkeys

A passkey signs you in with your fingerprint, face, PIN or security key. It works in two ways:

- **Without a password:** *Sign in with a passkey* on the login page. No username, password or code needed.
- **As the second step** after the password, instead of the code from the app.

Create passkeys under *My account → Add passkey*, ideally on two devices. Administrators can set up a passkey instead of the app right at their first sign-in.

- **Requirement:** HTTPS and a domain name. Browsers don’t offer passkeys over `http://` or an IP address (exception: `http://localhost`). Enter the domain as the public address
  under *Server* (`BASE_URL`).
- **Fixed address:** a passkey is only valid for the domain name it was created under. After moving to another domain, everyone has to create new ones. Plan for this before
  anyone deletes their password.
- **Deleting the password:** whoever has a passkey can delete their password under *My account* and then signs in **only with a passkey**. A warning appears first, and the
  passkey has to work once. Codes from the app and recovery codes become invalid. With the passkey you can set a password again at any time.
- **All passkeys lost, no password:** *Users → ⋯ → Reset access* assigns a new password. For the only administrator, the `reset-2fa` file helps (see above).
- **SSO-only accounts** can’t create passkeys, otherwise people could still get in after being blocked at the provider.

### Allowed ways to sign in (LOGIN_METHODS)

By default, everyone can sign in with a password, a passkey or – if it is set up – via SSO. You can limit this in the app under *Sign-in* or with the
variable `LOGIN_METHODS`. The variable takes precedence, the choice in the app is then locked.

| `LOGIN_METHODS` | Meaning |
| --------------- | ------- |
| *(not set)* | everything: `password,passkey,sso` |
| `sso` | SSO only |
| `passkey` | passkeys only, no passwords |
| `passkey,sso` | passkey or SSO, no passwords |
| `password,sso` | no direct sign-in with a passkey. It still works as the second step after the password |

Whoever is signed in a way that is no longer allowed is signed out. In the app you can only turn off ways you are not using yourself right now, so that someone can certainly still get in
afterwards. If the variable contains a typo, MD Notes does not start and names the mistake in the log.

**Without passwords** (`passkey` or `passkey,sso`):

- **Requirement:** HTTPS and a domain name, see [Passkeys](#passkeys). Set `BASE_URL`. At any other address nobody can sign in with a passkey.
- **Whoever has no passkey yet** chooses *No passkey yet? Set one up with your password* on the login page. The password (and the code from the app, if it is set up) then only leads to
  setting up the first passkey. After that, the password, codes from the app and recovery codes are deleted.
- **New users** get a password from the administrator just for that.
- **Passkey lost:** *Users → ⋯ → Reset access*. For the only administrator, the `reset-2fa` file with a new password helps (see [Two-factor authentication](#two-factor-authentication)).

**Nobody can get in any more** (SSO provider down, wrong address): allow everything on the server again and restart. There are two ways:

  1. Change the value `"loginMethods"` in `data/settings.json`. The choice in the app can still be used afterwards:

     ```bash
     docker exec mdnotes sed -i 's/"loginMethods": "[^"]*"/"loginMethods": "password,passkey,sso"/' /data/settings.json
     ```

     ```bash
     docker restart mdnotes
     ```

  2. Set the environment variable `LOGIN_METHODS=password,passkey,sso`. If `LOGIN_METHODS` was already set as a variable, only this way helps.

  Whoever no longer has a password gets a new one with the `reset-2fa` file.

**`PASSWORD_LOGIN` is deprecated.** It still works, but the log points it out at every start. `PASSWORD_LOGIN=false` is now `LOGIN_METHODS=sso`. If both are set, only `LOGIN_METHODS` counts.
What was set in the app is taken over automatically.

### Secret key (SECRET_KEY)

The `SECRET_KEY` is used to store the following encrypted (AES-256-GCM):

- the users’ 2FA keys (`data/users.json`)
- the client secret for SSO entered in the app (`data/settings.json`)

**Create it:** run this in the folder with `docker-compose.yml`. The command writes the key to the file `.env` and leaves an existing one unchanged:

```bash
grep -qs '^SECRET_KEY=.' .env || echo "SECRET_KEY=$(openssl rand -base64 60 | tr -d '\n')" >> .env
chmod 600 .env
```

In a `docker-compose.yml` of your own, add this under `environment`:

```yaml
      - SECRET_KEY=${SECRET_KEY}
```

**Keep it safe:** also store the key in your password manager. Don’t delete `.env` when updating, and back it up separately from `data/`.

**Change it:**

1. In `.env`, enter the previous key as `SECRET_KEY_OLD` and the new one as `SECRET_KEY`.
2. In `docker-compose.yml`, enable the line with `SECRET_KEY_OLD` and restart.
3. Once the log says that the data was encrypted again, remove `SECRET_KEY_OLD` in both places.

**Lost it:**

1. Create a new key and restart. Codes from the authenticator app are then no longer valid, recovery codes and passkeys still are.
2. Reset the 2FA of the users concerned (user management or the `reset-2fa` file).
3. Enter the client secret for SSO again in the app.

## Login via OIDC / SSO

1. Create an **OIDC application** at your identity provider (type “confidential”, authorization code).
2. Enter this as the **redirect URI**: `https://notes.example.com/auth/oidc/callback` (that is `BASE_URL` + `/auth/oidc/callback`).
3. Scopes: `openid profile email` – for groups possibly also `groups` (then `OIDC_SCOPES="openid profile email groups"`).
4. Enter the data – **in the app** or as **environment variables**:

- **In the app:** as an administrator in the bottom left via your name → **SSO**. Applies immediately, without a restart. Whether SSO may be used is set under **Sign-in**. The redirect URI to copy is there too, and
  *Test connection* checks whether a provider responds at the issuer URL. It is saved in `data/settings.json`, the client secret encrypted with the `SECRET_KEY`.
  It is never shown again.
- **As environment variables:** as soon as one of the `OIDC_…` variables from the table is set, **only the environment** counts. The app then shows the values, but they can’t be
  changed there. Data saved in the app is kept but not used.

Test the sign-in in a private window afterwards while you are still signed in.

**Allow SSO only:** see [Allowed ways to sign in](#allowed-ways-to-sign-in-login_methods). In the app this is only possible once you are signed in as an administrator with the current SSO
settings yourself.

- **Link an existing account with SSO:** in the user management, an administrator chooses **⋯ → Create one-time link** and sends the link to the person. They open it, sign in via SSO,
  and from then on the account with its role and private notes belongs to them. The link works once and for 7 days, and a new one replaces it. For new users without a password, it appears
  right after creating them. Whoever already got an account of their own through SSO needs that one to be deleted first.
- **Link via the email address:** this also works without a link if an administrator has entered the address that the provider knows and confirms (not under *My account*). It relies on
  the provider really checking addresses. If you don’t need it, turn it off under **SSO** or with `OIDC_LINK_EMAIL=false`. Authentik reports addresses as not confirmed by default since
  version 2025.10, so only the one-time link works there. Without either of them, a new account is created.
  If another account already has the address (e.g. because its user entered it), the new account has no email address. An administrator can change that in the user management.
- **Nobody can get in any more** (provider down, wrong SSO data): allow the other ways on the server again, see [Allowed ways to sign in](#allowed-ways-to-sign-in-login_methods).

| Variable              | Meaning                                                            |
| --------------------- | ------------------------------------------------------------------ |
| `OIDC_ISSUER`         | Issuer URL (without `/.well-known/...`). Must exactly match the issuer the provider names in its OIDC description |
| `OIDC_CLIENT_ID`      | Client ID                                                          |
| `OIDC_CLIENT_SECRET`  | Client secret                                                      |
| `OIDC_NAME`           | Text on the button, e.g. `Authentik` (default: `SSO`)              |
| `OIDC_SCOPES`         | Default `openid profile email`                                     |
| `OIDC_USERNAME_CLAIM` | Claim for the username (default `preferred_username`)              |
| `OIDC_GROUPS_CLAIM`   | Claim with the groups (default `groups`, e.g. `realm_access.roles` for Keycloak) |
| `OIDC_ADMIN_GROUP`    | Members of this group become administrators (checked at every login). Without it, the first SSO user of a new installation becomes the administrator |
| `OIDC_ALLOWED_GROUPS` | Comma-separated: only these groups may sign in                     |
| `OIDC_DEFAULT_ROLE`   | Role for new SSO users: `editor` (default) or `viewer`             |
| `OIDC_AUTO_CREATE`    | `false`: only users created by the admin may sign in via SSO       |
| `OIDC_LINK_EMAIL`     | `false`: don’t link existing accounts via the email address, only with one-time links (default `true`) |
| `OIDC_AUTO_REDIRECT`  | `true`: skip the login page and go straight to SSO (`/login?local` still shows it) |

How accounts are matched: at the first SSO sign-in a user is created – or an existing one is linked if the person uses a one-time link, or if an admin has already created a user with the same
email address, confirmed by the provider.
After that, MD Notes permanently recognises the person by their provider ID, even if the name or email changes.

Technically: authorization code flow with PKCE; the ID token is checked by JWKS signature, issuer, audience, expiry and nonce.

## Editing together live

If several people open the same note, they are connected live automatically. Technically this uses [Yjs](https://yjs.dev) (merging simultaneous changes without conflicts) and a
WebSocket connection at `/collab`.

- **Saving** is done by the server: shortly after every change, the text is written to the `.md` file. The dot on the disk symbol shows the state (orange = being sent, green = saved,
  red = offline).
- **Offline / lost connection:** you can keep writing; everything is sent as soon as the connection is back – even after the server was restarted. Keep the page open until then.
  If others have written something in the meantime, everything is merged. If two people changed the same line, both versions are kept one below the other.
- **Changes from outside** (e.g. text editor, `git pull`) are detected every 2 seconds and applied for everyone, without losing simultaneous live changes elsewhere.
- **Viewers** see changes live but can’t change anything (this is also checked on the server).
- **Git:** if several people contributed to a version, the others are listed as `Co-authored-by` in the commit.
- If WebSockets don’t work (e.g. because of a misconfigured proxy), MD Notes automatically continues without live editing (saving per browser) and shows a message.

**Reverse proxy:** Caddy and Traefik forward WebSockets automatically. For **Nginx**, the `location` block needs:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;   # otherwise all visitors count as one address
    proxy_read_timeout 1h;
}
```

In **Nginx Proxy Manager**, the “Websockets Support” switch is enough.

## Versioning in detail

Administrators **configure** versioning in the app (bottom left via your name → **Versioning (Git)**) or with the environment variables `GIT`, `GIT_DELAY`, `GIT_PUSH`, `GIT_PRIVATE`,
`GIT_NAME` and `GIT_EMAIL`. Changes in the app apply immediately. If a variable is set, it counts, and the app only shows that one value. Turning it off keeps existing versions.

- If the notes folder is not a Git repository yet, one is created automatically at the first start (including a `.gitignore` that excludes the trash `.trash`). An existing repository
  is simply used.
- Without Docker, `git` must be installed on the server (`apt install git`), otherwise the editor runs without versioning.
- **Backup to GitHub/Gitea/GitLab:** in the notes folder, run `git remote add origin <url>` and `git push -u origin HEAD` once (with an SSH key or token), then turn on *Push* in the app or
  set `GIT_PUSH=true`. *Test push* checks the connection and permissions without transferring anything. In the Docker container, the user `node` needs access to the key for this, e.g. with an
  additional volume `- ~/.ssh:/home/node/.ssh:ro`.
- Every version has the user as its author. If two people work at the same time, their changes are saved separately so that every version clearly belongs to one person.
- “Restore” puts the content into the editor and saves it as a new version. Nothing is lost, and `Ctrl+Z` undoes it immediately.

## Callouts and footnotes

```markdown
> [!NOTE]
> A normal note.

> [!WARNING] Your own title
> A warning with its own title.

> [!TIP]- Collapsed
> With `-` the box starts collapsed, with `+` expanded (but collapsible).

A sentence with a footnote[^1].

[^1]: The explanation of the footnote.
```

Types: `NOTE`, `INFO`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`, `DANGER`, `SUCCESS`, `QUESTION`, `EXAMPLE`, `QUOTE`, `BUG`, `ABSTRACT`, `TODO`.
Both work the same way on GitHub and in Obsidian.

## Diagrams (Mermaid)

A code block with the language `mermaid` is drawn as a diagram – the diagram button in the toolbar has templates:

````markdown
```mermaid
flowchart LR
  A[Idea] --> B{Good?}
  B -->|Yes| C[Build it]
  B -->|No| D[Drop it]
```
````

The library (about 1 MB compressed) is part of the project and is only loaded if a note contains a diagram. After that it stays in the browser cache. Errors in the diagram syntax are
shown directly with the line number. Formulas (`$$ … $$`) are not typeset inside diagrams but appear as text.
Syntax reference: https://mermaid.js.org/intro/

## Videos

```markdown
![Title](https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=1m30s)
![Title](https://vimeo.com/1084537#t=90s)
![Title](https://video.example.org/w/kkGMgK9ZtnKfYAgnEtQxbv?start=1m30s)
```

Written like an image, as in Obsidian. The note shows a link with a play sign, right-clicking it also offers to open the video on the platform. Only when someone clicks it is the video loaded, on YouTube via the variant with fewer cookies
(`youtube-nocookie.com`), on Vimeo with “Do not track” and on PeerTube without peer-to-peer (viewers would otherwise see each other’s IP address). It plays in a small window that stays open while you edit or open another note.

After the click, the platform learns the visitor’s IP address, which video it is and the address of your server (without the name of the note, YouTube requires it). If you don’t want
that, turn videos off under *Server* or with `VIDEO_EMBEDS=off`. Notes then show a normal link. Pages that are already open notice the change after reloading.

**PeerTube:** anyone can run a server, so an administrator has to enter the servers whose videos may be played, under *Server* or as `VIDEO_EMBEDS=youtube,vimeo,video.example.org`.
Only enter servers you trust: whoever runs one decides what the player shows. Videos from all others appear as a normal link. Administrators see a hint behind it that leads to the setting.

## Templates

Templates are normal notes in a folder called `Templates` (or `Vorlagen`). In the main folder everyone can use them, in *Private* only you. The easiest way to create one: right-click a note →
*Save as template*. As soon as there is one, the window for a new note has a menu *Template*.

These placeholders are filled in when the note is created:

| Placeholder | Becomes |
| ----------- | ------- |
| `{{title}}` | name of the new note |
| `{{date}}` | date, e.g. `2026-12-29` |
| `{{time}}` | time, e.g. `08:05` |
| `{{user}}` | your display name |
| `{{date:DD.MM.YYYY}}` | date in your own format: `YYYY` `YY` · `MMMM` `MMM` `MM` `M` · `dddd` `ddd` (weekday) `DD` `D` · `WW` `W` (calendar week) · `HH` `H` `mm` `m` `ss`. Text in `[square brackets]` stays as it is |

The names of the placeholders and formats are the same as in Obsidian. Everything else in curly brackets is left alone.

**Daily note:** if there is a template called `Daily note` (or `Tagesnotiz`), new daily notes are made from it. Your own private one goes before a shared one.

Open tasks and comments in templates don’t appear on the home page, only those in the notes made from them.

## Tasks and due dates

Tasks are normal Markdown, and a date is part of the line:

```markdown
- [ ] Water the tomatoes #garden 📅 2027-01-10
```

This is the format of the plugin “Tasks” for Obsidian, so both understand it. You don’t have to type it: click the date of a task (or the small calendar next to a task without one) on the
page *Tasks* or in the note. While editing, there is a button in the toolbar (*Extras*) and *List & quote → Due date …* in the right-click menu.

- If you type the date, it may also look like this: `📅 10.01.2027`, `10.1.2027`, `10.1.27` or `2027/1/10`. Under “Appearance” you choose how the calendar writes dates: `2027-01-10` (default), `10.01.2027` or `10.01.27`.
  The plugin for Obsidian only understands `2027-01-10`. `10/1/2027` is not supported, because this is January in some countries and October in others.
- A date only counts with the calendar sign in front of it. Otherwise, “Reply to the letter of 12.12.2026” would be overdue.
- The page *Tasks* and the home page show what is overdue or due today first. A dot on the symbol in the icon bar says that there is something like that.
- The filter for tags finds tags in the task itself and those in the front matter of its note.
- Other details of that plugin (repeating tasks, priorities, start dates) stay in the text but have no function here.
- There are no reminders.

## Installing as an app

MD Notes then has its own icon and window. Nothing changes otherwise: you are still using your server, so a connection to it is required.

- **Android, Windows, macOS, Linux** (Chrome, Edge and similar): account menu → *Install as an app*, or the install icon in the address bar.
  Chrome sometimes holds back its offer, e.g. after the app was removed. The browser menu (⋮ → *Add to Home screen*) still works then
- **iPhone, iPad** (Safari): share button → *Add to Home Screen*
- **macOS** (Safari): *File → Add to Dock*

This only works if MD Notes is opened over **https://** (or on the same computer via `http://localhost`).

**Android:** the bar at the very bottom of the screen gets the colour of the design you have chosen under *Appearance*. Android remembers it when installing. If you change the design or
switch between light and dark later, the bar only follows when Chrome updates the app, usually within a day or so. Installing it again makes it immediate.

## Spoilers and comments

Both are normal Markdown constructs and stay readable or invisible in other apps:

```markdown
:::spoiler Show solution
Hidden content – **Markdown** works here too.
:::

<!-- @Jane Doe · 20 Dec 2026
Please check the figures again.
-->
```

Comments are HTML comments, so other Markdown apps simply hide them. The first line `@Name · Date` is optional. “Done” removes the comment from the file, which you can undo with Ctrl+Z or
via the versions. Both can also be inserted with the toolbar.

## Keyboard shortcuts

| Action                    | Shortcut          |
| ------------------------- | ----------------- |
| Search / open             | Ctrl + K          |
| Search panel (full text)  | Ctrl + Shift + F  |
| New note                  | Ctrl + Alt + N    |
| Save                      | Ctrl + S          |
| Find in the note (Text, Split) | Ctrl + F     |
| Find and replace (Text, Split) | Ctrl + H (Mac: ⌥ ⌘ F) |
| Next / previous match     | F3 / Shift + F3   |
| Undo                      | Ctrl + Z          |
| Redo                      | Ctrl + Y / Ctrl + Shift + Z |
| Edit / read               | Ctrl + E          |
| Focus mode on/off         | Ctrl + . (Esc also leaves it) |
| Leave a live block        | Esc / Ctrl + Enter |
| Bold / italic / link      | Ctrl + B / I / L  |
| Indent with a tab or 4 spaces (your choice) / back. In a list: make the item part of the one above / move it out | Tab / Shift + Tab |
| Rename (in the file tree) | F2                |

On a Mac, use ⌘ instead of Ctrl.

## Publishing a new version

The image is created as soon as a version tag such as `v1.0.1` arrives on GitHub. Normal pushes without a tag don’t build anything.

Before that, replace “Unreleased” in [CHANGELOG.md](CHANGELOG.md) with the version and date. The section is also the text for the release on GitHub.

**On your computer** (commit all changes first). The first command increases the version in `package.json` and creates a commit and tag:

```bash
npm version patch -m "Version %s"
```

```bash
git push --follow-tags
```

`patch` turns 1.0.0 into 1.0.1, `minor` into 1.1.0 and `major` into 2.0.0. The version badge at the top of the READMEs is updated at the same time.

**Or in the browser:** on GitHub, *Releases → Draft a new release*, enter a new tag such as `v1.0.1` under *Choose a tag* and publish. GitHub then enters the version in `package.json` and the
READMEs itself. Get this commit with `git pull` before your next change.

You can follow the progress under *Actions*. First, all [checks](#checks-and-tests) run. Only if they are green does the image appear under *Packages*:

| Tag | Meaning |
| --- | ------- |
| `1.0.1` | exactly this version (without `v`) |
| `latest` | always the version published last. Pre-releases such as `v1.1.0-beta.1` don’t get `latest` |

No access key is needed for this, GitHub takes care of it. It is configured in `.github/workflows/docker-image.yml`.

If you publish versions in your own fork: new packages on GitHub are **private** at first. Either make the package public (*Package → Package settings → Change visibility*), or sign in once
on the server (`docker login ghcr.io`, with a GitHub token that has the `read:packages` permission as the password). In `docker-compose.yml`, enter the address of your own image.

## Checks and tests

GitHub checks the code automatically on every push and every pull request (`.github/workflows/checks.yml`). The result appears as a green tick or red cross on the commit, details are under
*Actions*.

| Check | What it covers | Run it yourself |
| ----- | -------------- | --------------- |
| Server tests | sign-in, 2FA, passkeys, SSO, permissions, private notes, live editing, settings, Git, both languages – with Node 18, 22 and 24 | `npm test` |
| Browser tests | the most important workflows in Chromium, and that malicious code in notes does not run | `npm run test:browser` |
| Docker image | can be built, starts and does not run as root | `npm run test:docker` |
| Packages | known vulnerabilities (`npm audit`), bundled file matches the source | `npm audit --omit=dev` |

Prepare your own computer once:

```bash
npm ci && npx playwright install chromium
```

The tests start their own servers in temporary folders and don’t touch your notes and data. For failed browser tests, GitHub provides a picture of the page
(*Actions → open the run → Artifacts*).

## Structure

```
settings.js      Settings: environment variable → settings.json → default
server.js        Node.js server (REST API, Git, serving the interface)
auth.js          Users, sessions, password and OIDC login
totp.js          Two-factor codes and recovery codes (no extra packages)
passkey.js       Verification of passkeys (WebAuthn, no extra packages)
vault.js         Encryption of the 2FA keys and the SSO secret
collab.js        Editing together live (Yjs over WebSocket)
notefile.js      Reads and writes notes (line endings, old encodings, never half a file)
links.js         Keeps links intact when notes are renamed or moved
zip.js           ZIP archive for downloading folders (no extra packages)
i18n.js          Languages: chooses the language of a request and translates texts
lang/            Translations (de.json: English text → German text)
client/          Source of the browser part for live editing (npm run build → public/vendor/collab.js)
public/          Interface (HTML, CSS, JS; designs.css = designs, mdhelp.js and mdhelp.de.js = contents of the Markdown help,
                 video.js = platforms for videos, tasks.js = due dates)
public/vendor/   CodeMirror 5, marked, DOMPurify, highlight.js, Mermaid, KaTeX, emoji list, import (fflate, Turndown, heic2any), QR code (qrcode-generator)
                 – all local, no CDN needed
welcome.md       Welcome note, created when the app is first opened and the folder is empty (welcome.de.md = German)
CHANGELOG.md     What changed in which version
docs/            Images for this README and the script for the version badge
test/            Tests (npm test), test/browser/ = tests in the browser
.github/         Checks on every push, Docker image for new versions
```

**Changing texts:** in the code, texts are written in English inside `tx('…')`, the German version goes into `lang/de.json`. `npm test` reports missing and unused translations.
