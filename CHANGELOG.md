# Changelog

All notable changes to MD Notes, newest version first. Images and downloads are under [Releases](https://github.com/philw95/md-notes/releases).

## [1.5.0](https://github.com/philw95/md-notes/releases/tag/v1.5.0) – 2027-01-02

**New**

- Typing `[[` suggests notes, the ones edited last first. After `[[Note#`, it suggests the headings of this note. If there are several notes with the same name, the folder is added. Private notes are only suggested in private notes, because others would read their names in shared ones
- Find and replace in the text editor and in Split: `Ctrl+F` and `Ctrl+H` (on a Mac `⌘F` and `⌥⌘F`), also in the right-click and ⋯ menus. As in VS Code, there are options for upper and lower case (`Alt+C`), whole words (`Alt+W`) and regular expressions (`Alt+R`, with `$1` for groups in the replacement). The search of the browser only found what was near the visible lines in long notes. "Replace all" can be undone in one step
- Page with all tasks (new symbol in the icon bar): open and done ones, ordered by due date, with filters for folders and tags
- Due dates for tasks: chosen in a small calendar on the task page, in the note or with the new button in the toolbar. In the file, the date is written as `📅 2027-01-10`, as in the plugin "Tasks" for Obsidian. Typed dates such as `📅 10.01.2027` or `📅 10.1.27` are understood too, and "Appearance" sets which of these ways the calendar uses
- The trash can be emptied automatically: "Server" or `TRASH_DAYS` sets after how many days something in it is deleted forever. Off by default, nothing changes with the update

**Changed**

- Home page: overdue tasks and those due today come first, "+ 12 more" leads to the page with all tasks
- Phone: the switch for light and dark is now in the account menu, its place in the bar belongs to the tasks
- Text editor and Split: a dividing line between the line numbers and the text, the current line is highlighted, and thin lines show what an indented line belongs to. Long list items go on below their text when they are wrapped. The dividing line can be turned off under "Appearance → Line numbers"
- Selected text shows its spaces as dots and its tabs as arrows, as in VS Code
- The Tab key writes a real tab instead of 2 spaces, in text, lists and code. The status bar or "Appearance" switches to 4 spaces. Shift+Tab takes it back, now also in normal text. Lists and code blocks that are already indented go on as they are, and YAML always gets spaces. Existing notes are not changed

**Fixed**

- Tab in a list: the item now really becomes part of the one above it. The 2 spaces used until now were not enough for numbered lists in Markdown. The numbers are adapted. If there are already items on this level that are indented in another way or with tabs, the new one is indented like them
- Code blocks that are indented with tabs (e.g. Makefiles) get tabs with Tab and Enter. Until now, these were always spaces. The reading view and the copy button keep the tabs as well
- Tags of tasks on the home page no longer stretch over the whole line
- When reloading, all areas, toolbars and a white text field flashed up for a moment
- The bar at the top could be cut off by 18 pixels, and reloading didn't help. The page was a little taller than the window
- Quick search opened right after the start: file names and tags were missing until you went on typing

## [1.4.1](https://github.com/philw95/md-notes/releases/tag/v1.4.1) – 2027-01-02

**New**

- Links to headings: `[[Note#Heading]]`, and `[[#Heading]]` for the same note, as in Obsidian. Until now, they counted as missing notes. In Markdown links, `Note.md#heading` and `#heading` work too. When a note is renamed, these links are adapted as well

**Changed**

- The search finds notes that contain all the words, no matter where they are. Until now, they had to be next to each other. For that, put them in quotes: `"new hose"`

**Fixed**

- Backlinks also show Markdown links such as `[Plan](Plan.md)`, no longer count examples in code blocks, and tell notes with the same name in different folders apart
- Home page: all open tasks can be shown ("+ 12 more" can be clicked), and the count no longer stops at 100

## [1.4.0](https://github.com/philw95/md-notes/releases/tag/v1.4.0) – 2026-12-29

**New**

- Videos from YouTube, Vimeo and PeerTube in notes: `![Title](https://youtu.be/…)` becomes a link with a play sign. Nothing is loaded from the platform before a click, then the video plays in a small window while you go on writing
- `VIDEO_EMBEDS` (or "Server" in the app) sets where videos may come from: `youtube`, `vimeo`, names of PeerTube servers (none by default) or `off`
- Links stay intact when notes, images or folders are renamed or moved: wiki links and Markdown links in all notes are adapted, also in notes that are open right now
- Templates: notes in the folder "Templates" can be chosen when creating a new note, with placeholders for title, date, time and name. A template called "Daily note" is used for the daily note
- Favourites: the star puts a note at the top of the file tree and on the home page, separately for every account
- "Print or save as PDF" in the ⋯ menu: the note without the interface, always light
- MD Notes can be installed as an app on phones and computers (requires HTTPS)
- Pull down to reload on the phone, on the home page and when reading

## [1.3.1](https://github.com/philw95/md-notes/releases/tag/v1.3.1) – 2026-12-28

**New**

- The version number is shown at the bottom of the icon bar. It can be hidden under "Appearance"
- "About MD Notes" in the account menu links to the GitHub repository and to what is new in the installed version

## [1.3.0](https://github.com/philw95/md-notes/releases/tag/v1.3.0) – 2026-12-28

Security fixes, updating is recommended.

**Security**

- SSO: on a new installation, the first person to sign in became administrator even if `OIDC_ADMIN_GROUP` was set and they were not in that group. Now only the group decides. If you set up MD Notes via SSO, please check who is an administrator in the user management
- Versions: signed-in users could potentially read versioned private notes of others. This is fixed, also for versions that already exist

Thanks to [DunklerPhoenix](https://github.com/DunklerPhoenix) for reporting the security issues.

**New**

- One-time links for SSO: administrators can create a link that connects an existing account with SSO ("⋯" in the user management). It works once and for 7 days, and no email address has to be trusted
- `OIDC_LINK_EMAIL=false` (or the tick under "SSO") turns off linking via the email address. Recommended if people can change their address at the provider themselves

## [1.2.0](https://github.com/philw95/md-notes/releases/tag/v1.2.0) – 2026-12-22

**New**

- `LOGIN_METHODS` (or "Sign-in" in the app) sets the allowed ways to sign in: password, passkey, sso and any combination, e.g. `LOGIN_METHODS=passkey`
- Passkeys without passwords: the password only serves to set up the first passkey and is then deleted

**Changed**

- `PASSWORD_LOGIN` is deprecated. It still works, the log says what to use instead (`PASSWORD_LOGIN=false` is now `LOGIN_METHODS=sso`)
- "Sign-in" contains everything about signing in, SSO has its own window
- "Appearance" (formerly "Choose design") starts with the colours and also contains the wrapping of code blocks
- Windows with unsaved changes ask before closing

**Fixed**

- Password sessions stayed valid after setting `PASSWORD_LOGIN=false`. Sessions now end as soon as their way to sign in is no longer allowed
- Changes in "My account" were lost when opening a passkey or 2FA window

## [1.1.0](https://github.com/philw95/md-notes/releases/tag/v1.1.0) – 2026-12-22

**New**

- Code blocks have line numbers. They are not copied and stay in place when scrolling sideways
- Long lines in code blocks can be wrapped: button in the status bar while editing, "⋯" menu when reading (also for viewers and on the phone). Saved per account

**Changed**

- `docker-compose.yml` and the guide use the ready-made image by default

## [1.0.2](https://github.com/philw95/md-notes/releases/tag/v1.0.2) – 2026-12-22

Fixes from a full code review. Updating is recommended.

**Fixed**

- Ticking a task could tick a different one (notes with tasks in callouts, quotes or comments)
- Files with Windows line endings: live editing put text in the wrong place
- Changes could be lost after delete + restore, after a server restart or when switching notes while offline
- Simultaneous uploads, deletions and task ticks no longer overwrite each other
- Rejected account changes are no longer partly applied
- Failed saving and failed Git versions are now shown and retried
- Every email address can only belong to one account. Existing duplicates are shown in the user management

## [1.0.1](https://github.com/philw95/md-notes/releases/tag/v1.0.1) – 2026-12-22

**Security**

- A crafted request could block the server for a moment, even without signing in. This is fixed

## [1.0.0](https://github.com/philw95/md-notes/releases/tag/v1.0.0) – 2026-12-22

First release of MD Notes, a lean, self-hosted Markdown editor. Every note is a normal .md file on your server.

- Edit together live, with a formatted live view
- Private notes, users and roles
- Passkeys, two-factor authentication and SSO (OIDC)
- Automatic versions with Git
- English and German
