/* Contents of the Markdown help. The German version is mdhelp.de.js (same entries, same order) */
window.MDN_HELP = [
 {
  "group": "Markdown",
  "id": "headings",
  "title": "Headings",
  "desc": "One to six hash signs at the start of the line, followed by a space.",
  "md": "# Heading 1\n## Heading 2\n### Heading 3\n#### Heading 4\n##### Heading 5\n###### Heading 6",
  "tips": [
   "H1 and H2 can also be underlined: a line of `===` or `---` below the text.",
   "The table of contents on the right shows H1 to H3."
  ],
  "insert": "# Heading 1\n## Heading 2\n### Heading 3\n#### Heading 4\n##### Heading 5\n###### Heading 6"
 },
 {
  "group": "Markdown",
  "id": "emphasis",
  "title": "Bold, italic, code",
  "desc": "Asterisks or underscores around a word or phrase.",
  "md": "**bold** or __bold__\n*italic* or _italic_\n***bold and italic***\n`inline code`",
  "tips": [
   "Within a word, only asterisks work: `door**bell**`.",
   "Code containing a backtick: two backticks around it, e.g. ``` ``a`b`` ```.",
   "In Read/Live, a click copies inline code."
  ],
  "insert": "**bold** or __bold__\n*italic* or _italic_\n***bold and italic***\n`inline code`"
 },
 {
  "group": "Markdown",
  "id": "paragraphs",
  "title": "Paragraphs and line breaks",
  "desc": "An empty line starts a new paragraph. A single line break is joined.",
  "md": "First line\ndirectly after it (same paragraph).\n\nNew paragraph.\\\nWith a backslash at the end: hard line break.",
  "tips": [
   "Two spaces at the end of the line also make a hard break – but you can’t see them, so `\\` is better."
  ],
  "insert": "First line\ndirectly after it (same paragraph).\n\nNew paragraph.\\\nWith a backslash at the end: hard line break."
 },
 {
  "group": "Markdown",
  "id": "lists",
  "title": "Lists",
  "desc": "A dash, asterisk or plus for bullet lists, a number with a dot for numbered lists.",
  "md": "- Apples\n- Pears\n  - Williams\n  - Conference\n- Cherries\n\n1. First step\n2. Second step\n   1. Sub-item\n3. Third step",
  "tips": [
   "Indenting (Tab) makes a sub-item, Shift+Tab takes it back.",
   "Enter at the end of a list continues it, pressing Enter twice ends it.",
   "A numbered list can start at any number, e.g. `5.` – the numbers after that don’t matter, they are counted up."
  ],
  "insert": "- Apples\n- Pears\n  - Williams\n  - Conference\n- Cherries\n\n1. First step\n2. Second step\n   1. Sub-item\n3. Third step"
 },
 {
  "group": "Markdown",
  "id": "quote",
  "title": "Quotes",
  "desc": "A `>` at the start of the line.",
  "md": "> This is a quote.\n> It can have several lines.\n>\n> > And it can be nested.",
  "tips": [
   "Lists, bold, links and so on also work inside quotes."
  ],
  "insert": "> This is a quote.\n> It can have several lines.\n>\n> > And it can be nested."
 },
 {
  "group": "Markdown",
  "id": "links",
  "title": "Links",
  "desc": "Text in square brackets, address in round ones.",
  "md": "[Markdown guide](https://commonmark.org/help/)\n[With tooltip](https://github.com \"Appears on hover\")\n<https://example.com>\n\nReusable: [GitHub][gh] and once more [here][gh].\n\n[gh]: https://github.com",
  "tips": [
   "The easiest way to link to other notes is `[[Note]]` (see Extras).",
   "Ctrl+L turns selected text into a link."
  ],
  "insert": "[Markdown guide](https://commonmark.org/help/)\n[With tooltip](https://github.com \"Appears on hover\")\n<https://example.com>\n\nReusable: [GitHub][gh] and once more [here][gh].\n\n[gh]: https://github.com"
 },
 {
  "group": "Markdown",
  "id": "images",
  "title": "Images",
  "desc": "Like a link, with an exclamation mark in front. The text in brackets is the description.",
  "md": "![MD Notes logo](/favicon.svg \"Optional title – appears on hover\")",
  "tips": [
   "The image button offers three ways: **upload** (goes to `attachments/`), choose an image **from your notes** or embed one from the internet **by link**. iPhone photos (HEIC) are converted to JPG automatically.",
   "Faster: paste an image with Ctrl+V, drag it in from your computer – or drag an image file from the file tree on the left into the document.",
   "An image added by link is not copied: if it disappears from its address, it is missing from the note too.",
   "Image as a link: `[![Image](image.png)](https://example.com)`."
  ],
  "insert": "![Description](attachments/image.png)"
 },
 {
  "group": "Markdown",
  "id": "code",
  "title": "Code blocks",
  "desc": "Three backticks before and after. Put the language after the first ones to get colours.",
  "md": "```js\nfunction hello(name) {\n  return `Hello ${name}!`;\n}\n```\n\n```bash\ndocker compose up -d\n```",
  "tips": [
   "About 40 languages are coloured, e.g. `js`, `ts`, `python`, `bash`, `json`, `yaml`, `sql`, `html`, `css`, `go`, `rust`, `java`, `php`.",
   "Without a language: just three backticks.",
   "Three tildes `~~~` work instead of backticks too.",
   "In Read/Live, every code block has line numbers and a copy button.",
   "Long lines: switch between one line and wrapping in the status bar while editing, or in the ⋯ menu when reading."
  ],
  "insert": "```js\nfunction hello(name) {\n  return `Hello ${name}!`;\n}\n```\n\n```bash\ndocker compose up -d\n```"
 },
 {
  "group": "Markdown",
  "id": "hr",
  "title": "Divider",
  "desc": "Three dashes, asterisks or underscores alone on a line.",
  "md": "Above\n\n---\n\nBelow",
  "tips": [
   "Leave an empty line before `---` – otherwise the line above becomes a heading."
  ],
  "insert": "Above\n\n---\n\nBelow"
 },
 {
  "group": "Markdown",
  "id": "escape",
  "title": "Showing special characters",
  "desc": "A backslash before a character shows it as it is.",
  "md": "\\*not italic\\*\n\\# not a heading\n1\\. not a list\nPrice: 5 \\$ instead of a formula",
  "tips": [
   "This works with: `\\ ` `` ` `` `* _ { } [ ] ( ) # + - . ! | $ ~ =` and other punctuation."
  ],
  "insert": "\\*not italic\\*\n\\# not a heading\n1\\. not a list\nPrice: 5 \\$ instead of a formula"
 },
 {
  "group": "Markdown",
  "id": "html",
  "title": "HTML snippets",
  "desc": "Simple HTML tags are allowed in the text.",
  "md": "Press <kbd>Ctrl</kbd> + <kbd>K</kbd> to search.\nH<sub>2</sub>O and E = mc<sup>2</sup>\n<u>underlined</u> and <small>small</small>",
  "tips": [
   "Dangerous HTML (scripts, iframes …) is removed for security reasons."
  ],
  "insert": "Press <kbd>Ctrl</kbd> + <kbd>K</kbd> to search.\nH<sub>2</sub>O and E = mc<sup>2</sup>\n<u>underlined</u> and <small>small</small>"
 },
 {
  "group": "GitHub",
  "id": "strike",
  "title": "Strikethrough",
  "desc": "Two tildes before and after the text.",
  "md": "~~no longer valid~~",
  "tips": [
   "While editing, the text is not shown struck through, only in Read and Live."
  ],
  "insert": "~~no longer valid~~"
 },
 {
  "group": "GitHub",
  "id": "tasks",
  "title": "Tasks",
  "desc": "A list with `[ ]` (open) or `[x]` (done).",
  "md": "- [x] Write concept\n- [ ] Agree on draft\n  - [ ] with Anna\n  - [x] with Ben\n- [ ] Publish",
  "tips": [
   "You can tick boxes directly in Read/Live – this changes the file.",
   "The page “Tasks” in the icon bar shows all tasks from all notes, with filters.",
   "Due date: with the calendar button in the toolbar or a click on the date. In the text, it is written as `📅 2027-01-10`, and `📅 10.01.2027` works as well."
  ],
  "insert": "- [x] Write concept\n- [ ] Agree on draft\n  - [ ] with Anna\n  - [x] with Ben\n- [ ] Publish"
 },
 {
  "group": "GitHub",
  "id": "tables",
  "title": "Tables",
  "desc": "Columns are separated with `|`. The second line with dashes separates the header from the content.",
  "md": "| Left          | Centred       | Right  |\n| :------------ | :-----------: | -----: |\n| Apples        | red           | € 1.20 |\n| Bananas       | **yellow**    | € 0.99 |\n| Cherries      | `dark red`    | € 12.50 |",
  "tips": [
   "**Alignment** with colons in the dash line: `:---` left, `:---:` centred, `---:` right.",
   "The columns don’t have to line up – `|a|b|` is enough.",
   "Bold, italic, code, links and emoji work inside cells. Write a `|` in the text as `\\|`.",
   "Line break inside a cell: `<br>`.",
   "The header row is required; without the dash line it is not a table."
  ],
  "insert": "| Left          | Centred       | Right  |\n| :------------ | :-----------: | -----: |\n| Apples        | red           | € 1.20 |\n| Bananas       | **yellow**    | € 0.99 |\n| Cherries      | `dark red`    | € 12.50 |"
 },
 {
  "group": "GitHub",
  "id": "autolink",
  "title": "Automatic links",
  "desc": "Web and email addresses become links by themselves.",
  "md": "More at https://github.com or www.example.com\nWrite to hello@example.com",
  "tips": [],
  "insert": "More at https://github.com or www.example.com\nWrite to hello@example.com"
 },
 {
  "group": "GitHub",
  "id": "callouts",
  "title": "Callouts",
  "desc": "A quote whose first line contains `[!TYPE]`.",
  "md": "> [!NOTE]\n> Useful information, even when skimming.\n\n> [!TIP]\n> A hint on how to do it better.\n\n> [!IMPORTANT]\n> Something important.\n\n> [!WARNING]\n> Be careful here.\n\n> [!CAUTION]\n> Possible negative consequences.",
  "tips": [
   "The five above are the GitHub types. In addition (as in Obsidian): `SUCCESS`, `QUESTION`, `EXAMPLE`, `QUOTE`, `BUG`, `DANGER`, `INFO`, `TODO`, `ABSTRACT` and more.",
   "Your own title: `> [!TIP] My title`.",
   "Collapsible: `> [!TIP]- Title` (closed) or `> [!TIP]+ Title` (open).",
   "Upper and lower case don’t matter: `[!note]` works too."
  ],
  "insert": "> [!TIP]\n> Text"
 },
 {
  "group": "GitHub",
  "id": "callouts2",
  "title": "Callouts: titles and collapsing",
  "desc": "Examples of the additional options.",
  "md": "> [!SUCCESS] Done it!\n> With its own title.\n\n> [!QUESTION]- Click me – I am collapsed\n> Hidden content, e.g. a **solution**.",
  "tips": [],
  "insert": "> [!SUCCESS] Done it!\n> With its own title.\n\n> [!QUESTION]- Click me – I am collapsed\n> Hidden content, e.g. a **solution**."
 },
 {
  "group": "GitHub",
  "id": "footnotes",
  "title": "Footnotes",
  "desc": "`[^1]` in the text, the explanation somewhere below with `[^1]:`.",
  "md": "Markdown was invented in 2004.[^1] Footnotes can also have names.[^source]\n\n[^1]: By John Gruber and Aaron Swartz.\n[^source]: Names are numbered automatically.",
  "tips": [
   "The numbers follow the order in the text – you don’t have to count yourself.",
   "A click on the number jumps to the explanation and back."
  ],
  "insert": "Markdown was invented in 2004.[^1] Footnotes can also have names.[^source]\n\n[^1]: By John Gruber and Aaron Swartz.\n[^source]: Names are numbered automatically."
 },
 {
  "group": "GitHub",
  "id": "mermaid",
  "title": "Diagrams (Mermaid)",
  "desc": "A code block with the language `mermaid`. The diagram is drawn from the text.",
  "md": "```mermaid\nflowchart LR\n  A[Idea] --> B{Good?}\n  B -->|Yes| C[Build it]\n  B -->|No| A\n```",
  "tips": [
   "Other types: `sequenceDiagram` (sequences), `gantt` (project plan), `pie` (pie chart), `classDiagram`, `stateDiagram-v2`, `erDiagram`, `mindmap`, `timeline`, `journey`.",
   "Direction of flowcharts: `TD` (top→bottom), `LR` (left→right), `BT`, `RL`.",
   "Shapes: `[square]`, `(round)`, `{diamond}`, `((circle))`, `[(database)]`.",
   "The diagram button in the toolbar has ready-made templates."
  ],
  "insert": "```mermaid\nflowchart LR\n  A[Idea] --> B{Good?}\n  B -->|Yes| C[Build it]\n  B -->|No| A\n```"
 },
 {
  "group": "GitHub",
  "id": "mermaid2",
  "title": "Diagrams: sequence and pie",
  "desc": "Two more types of diagram.",
  "md": "```mermaid\nsequenceDiagram\n  Browser->>Server: Save note\n  Server-->>Browser: OK\n```\n\n```mermaid\npie title Time per week\n  \"Writing\" : 45\n  \"Reading\" : 30\n  \"Meetings\" : 25\n```",
  "tips": [],
  "insert": "```mermaid\nsequenceDiagram\n  Browser->>Server: Save note\n  Server-->>Browser: OK\n```\n\n```mermaid\npie title Time per week\n  \"Writing\" : 45\n  \"Reading\" : 30\n  \"Meetings\" : 25\n```"
 },
 {
  "group": "GitHub",
  "id": "math",
  "title": "Formulas",
  "desc": "LaTeX notation: inline between `$`, as a separate block between `$$`.",
  "md": "Pythagoras: $a^2 + b^2 = c^2$\n\n$$\n\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}\n$$",
  "tips": [
   "Superscript/subscript: `x^2`, `x_i`, several characters in braces: `x^{10}`.",
   "Fractions `\\frac{a}{b}`, root `\\sqrt{x}`, `\\sqrt[3]{x}`, sum `\\sum`, integral `\\int`, limit `\\lim_{x \\to 0}`.",
   "Greek: `\\alpha \\beta \\pi \\Omega`, symbols: `\\le \\ge \\ne \\approx \\infty \\cdot \\times \\rightarrow`.",
   "Text in formulas: `\\text{if } x > 0`.",
   "Amounts such as “5$ to 10$” stay text. To force a dollar sign: `\\$`."
  ],
  "insert": "Pythagoras: $a^2 + b^2 = c^2$\n\n$$\n\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}\n$$"
 },
 {
  "group": "GitHub",
  "id": "math2",
  "title": "Formulas: matrix and cases",
  "desc": "Formulas with several lines.",
  "md": "$$\nA = \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}\n\\qquad\n|x| = \\begin{cases} x & x \\ge 0 \\\\ -x & x < 0 \\end{cases}\n$$",
  "tips": [
   "`&` separates columns, `\\\\` starts a new line.",
   "Brackets: `pmatrix` ( ), `bmatrix` [ ], `vmatrix` | |."
  ],
  "insert": "$$\nA = \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}\n\\qquad\n|x| = \\begin{cases} x & x \\ge 0 \\\\ -x & x < 0 \\end{cases}\n$$"
 },
 {
  "group": "GitHub",
  "id": "emoji",
  "title": "Emoji",
  "desc": "Colon, name, colon.",
  "md": "Great :+1: :tada: :rocket: :heart: :white_check_mark: :warning: :bulb:",
  "tips": [
   "Typing `:` and two letters shows suggestions – Enter inserts the emoji directly.",
   "The names are those of GitHub, e.g. `:smile:`, `:fire:`, `:eyes:`, `:memo:`, `:calendar:`, `:bug:`."
  ],
  "insert": "Great :+1: :tada: :rocket: :heart: :white_check_mark: :warning: :bulb:"
 },
 {
  "group": "Extras",
  "id": "wikilinks",
  "title": "Wiki links",
  "desc": "Double square brackets with the name of a note.",
  "md": "See [[Welcome]] and [[Welcome|with your own text]].\nA click on [[a note that does not exist yet]] creates it.",
  "tips": [
   "Just type `[[`: a list of your notes appears. After `#`, it shows the headings of the note.",
   "You can include the folder: `[[Projects/Website]]`.",
   "Straight to a heading: `[[Welcome#Heading]]`, or `[[#Heading]]` in the same note.",
   "Below every note you can see which other notes link to it (backlinks)."
  ],
  "insert": "See [[Welcome]] and [[Welcome|with your own text]].\nA click on [[a note that does not exist yet]] creates it."
 },
 {
  "group": "Extras",
  "id": "tags",
  "title": "Tags",
  "desc": "A hash sign directly before a word – anywhere in the text.",
  "md": "Belongs to #project and #idea/later",
  "tips": [
   "Nested with a slash: `#tech/docker`.",
   "Also possible in the properties block: `tags: [a, b]`.",
   "All tags are in the tags panel on the left; enter `#tag` in the search.",
   "A hash sign followed by a space at the start of a line is a heading, not a tag."
  ],
  "insert": "Belongs to #project and #idea/later"
 },
 {
  "group": "Extras",
  "id": "highlight",
  "title": "Highlight",
  "desc": "Two equals signs before and after the text – like a highlighter pen.",
  "md": "This is ==especially important== in the sentence.",
  "tips": [
   "Also works in Obsidian."
  ],
  "insert": "This is ==especially important== in the sentence."
 },
 {
  "group": "Extras",
  "id": "videos",
  "title": "Videos",
  "desc": "Like an image, with the address of a video on YouTube, Vimeo or PeerTube. It becomes a link with a play sign. Nothing is loaded from there until someone clicks it.",
  "md": "![Big Buck Bunny](https://www.youtube.com/watch?v=aqz-KE-bpKQ)",
  "tips": [
   "The video plays in a small window, so you can go on reading and writing. Right-clicking the link also offers to open it on the platform. Here in the help it opens in a new tab.",
   "Starting later: `&t=1m30s` at the end on YouTube, `#t=90s` on Vimeo, `?start=1m30s` on PeerTube.",
   "Also works in Obsidian (YouTube). Under “Server”, an administrator enters the allowed PeerTube servers and can turn videos off. If something is not allowed, a normal link is shown."
  ],
  "insert": "![Title](https://www.youtube.com/watch?v=aqz-KE-bpKQ)"
 },
 {
  "group": "Extras",
  "id": "spoiler",
  "title": "Spoiler box",
  "desc": "An expandable section between `:::spoiler Title` and `:::`.",
  "md": ":::spoiler Show solution\nThe answer is **42**.\n:::",
  "tips": [
   "Everything works inside it: lists, code, images, tables."
  ],
  "insert": ":::spoiler Show solution\nThe answer is **42**.\n:::"
 },
 {
  "group": "Extras",
  "id": "comments",
  "title": "Comments",
  "desc": "An HTML comment as its own paragraph is shown as a comment box.",
  "md": "<!-- @Anna · 21 Dec 2026\nPlease add the figures here.\n-->",
  "tips": [
   "The first line `@Name · Date` is optional.",
   "“Done” removes the comment from the file.",
   "You will find the open comments of all notes in the comments panel on the left and on the home page.",
   "Comments are invisible in other apps."
  ],
  "insert": "<!-- @Anna · 21 Dec 2026\nPlease add the figures here.\n-->"
 },
 {
  "group": "Extras",
  "id": "templates",
  "title": "Templates",
  "desc": "Every note in the folder `Templates` can be chosen when you create a new note. These placeholders are filled in then:",
  "md": "# {{title}}\n\n{{date:DD/MM/YYYY}} at {{time}}, written by {{user}}\n\n- [ ] First task",
  "tips": [
   "Shared templates are in the folder `Templates`, your own in `Private/Templates`. The easiest way: right-click a note → “Save as template”.",
   "Dates as you like: `{{date:dddd, D MMMM YYYY}}`, `{{date:YYYY-MM-DD}}` or the week with `{{date:[Week] WW}}`. Text in square brackets stays as it is.",
   "A template called `Daily note` is used for the daily note.",
   "Open tasks in templates don’t appear on the home page."
  ],
  "insert": "# {{title}}\n\n{{date:DD/MM/YYYY}} at {{time}}, written by {{user}}\n\n- [ ] First task"
 },
 {
  "group": "Extras",
  "id": "frontmatter",
  "title": "Properties",
  "desc": "A block at the very top between two `---` lines (YAML).",
  "md": "---\ntitle: Project plan\nstatus: in progress\ntags: [project, 2026]\n---\n# Project plan",
  "tips": [
   "Shown as a properties box; `tags` are added to the tag list.",
   "Also works in Obsidian, Jekyll, Hugo and many other apps."
  ],
  "insert": "---\ntitle: Project plan\nstatus: in progress\ntags: [project, 2026]\n---\n# Project plan"
 }
];
