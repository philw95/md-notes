/* German version of mdhelp.js (same entries, same order) */
window.MDN_HELP = [
 {
  "group": "Markdown",
  "id": "headings",
  "title": "Überschriften",
  "desc": "Eine bis sechs Rauten am Zeilenanfang, danach ein Leerzeichen.",
  "md": "# Überschrift 1\n## Überschrift 2\n### Überschrift 3\n#### Überschrift 4\n##### Überschrift 5\n###### Überschrift 6",
  "tips": [
   "Für H1 und H2 geht auch Unterstreichen: eine Zeile `===` bzw. `---` unter dem Text.",
   "Das Inhaltsverzeichnis rechts zeigt H1 bis H3."
  ],
  "insert": "# Überschrift 1\n## Überschrift 2\n### Überschrift 3\n#### Überschrift 4\n##### Überschrift 5\n###### Überschrift 6"
 },
 {
  "group": "Markdown",
  "id": "emphasis",
  "title": "Fett, kursiv, Code",
  "desc": "Sterne oder Unterstriche um ein Wort oder einen Satzteil.",
  "md": "**fett** oder __fett__\n*kursiv* oder _kursiv_\n***fett und kursiv***\n`Code im Text`",
  "tips": [
   "Innerhalb eines Wortes nur mit Sternen: `Haus**tür**`.",
   "Code mit einem Backtick darin: zwei Backticks außen herum, z. B. ``` ``a`b`` ```.",
   "Inline-Code lässt sich in Lesen/Live per Klick kopieren."
  ],
  "insert": "**fett** oder __fett__\n*kursiv* oder _kursiv_\n***fett und kursiv***\n`Code im Text`"
 },
 {
  "group": "Markdown",
  "id": "paragraphs",
  "title": "Absätze und Zeilenumbrüche",
  "desc": "Eine Leerzeile beginnt einen neuen Absatz. Ein einfacher Zeilenwechsel wird zusammengezogen.",
  "md": "Erste Zeile\ndirekt dahinter (gleicher Absatz).\n\nNeuer Absatz.\\\nMit Backslash am Ende: harter Zeilenumbruch.",
  "tips": [
   "Ein harter Umbruch geht auch mit zwei Leerzeichen am Zeilenende – die sieht man aber nicht, deshalb ist `\\` besser."
  ],
  "insert": "Erste Zeile\ndirekt dahinter (gleicher Absatz).\n\nNeuer Absatz.\\\nMit Backslash am Ende: harter Zeilenumbruch."
 },
 {
  "group": "Markdown",
  "id": "lists",
  "title": "Listen",
  "desc": "Strich, Stern oder Plus für Aufzählungen, Zahl mit Punkt für nummerierte Listen.",
  "md": "- Äpfel\n- Birnen\n  - Williams\n  - Abate\n- Kirschen\n\n1. Erster Schritt\n2. Zweiter Schritt\n   1. Unterpunkt\n3. Dritter Schritt",
  "tips": [
   "Einrücken (Tab) macht einen Unterpunkt, Umschalt+Tab nimmt ihn zurück.",
   "Enter am Listenende setzt die Liste fort, zweimal Enter beendet sie.",
   "Eine nummerierte Liste kann bei jeder Zahl beginnen, z. B. `5.` – die folgenden Zahlen sind egal, sie werden fortlaufend gezählt."
  ],
  "insert": "- Äpfel\n- Birnen\n  - Williams\n  - Abate\n- Kirschen\n\n1. Erster Schritt\n2. Zweiter Schritt\n   1. Unterpunkt\n3. Dritter Schritt"
 },
 {
  "group": "Markdown",
  "id": "quote",
  "title": "Zitate",
  "desc": "Ein `>` am Zeilenanfang.",
  "md": "> Das ist ein Zitat.\n> Es kann mehrere Zeilen haben.\n>\n> > Und verschachtelt werden.",
  "tips": [
   "In Zitaten funktionieren auch Listen, Fett, Links usw."
  ],
  "insert": "> Das ist ein Zitat.\n> Es kann mehrere Zeilen haben.\n>\n> > Und verschachtelt werden."
 },
 {
  "group": "Markdown",
  "id": "links",
  "title": "Links",
  "desc": "Text in eckigen Klammern, Adresse in runden.",
  "md": "[Markdown-Anleitung](https://commonmark.org/help/)\n[Mit Tooltip](https://github.com \"Erscheint beim Überfahren\")\n<https://example.com>\n\nMehrfach nutzbar: [GitHub][gh] und nochmal [hier][gh].\n\n[gh]: https://github.com",
  "tips": [
   "Auf andere Notizen verlinkst du am einfachsten mit `[[Notiz]]` (siehe Extras).",
   "Strg+L macht aus markiertem Text einen Link."
  ],
  "insert": "[Markdown-Anleitung](https://commonmark.org/help/)\n[Mit Tooltip](https://github.com \"Erscheint beim Überfahren\")\n<https://example.com>\n\nMehrfach nutzbar: [GitHub][gh] und nochmal [hier][gh].\n\n[gh]: https://github.com"
 },
 {
  "group": "Markdown",
  "id": "images",
  "title": "Bilder",
  "desc": "Wie ein Link, mit Ausrufezeichen davor. Der Text in Klammern ist die Beschreibung.",
  "md": "![Logo von MD Notes](/favicon.svg \"Optionaler Titel – erscheint beim Überfahren\")",
  "tips": [
   "Der Bild-Knopf bietet drei Wege: **hochladen** (landet in `attachments/`), ein Bild **aus deinen Notizen** wählen oder eins **per Link** aus dem Internet einbinden. iPhone-Fotos (HEIC) werden dabei automatisch in JPG umgewandelt.",
   "Schneller: Bild mit Strg+V einfügen, vom Rechner hineinziehen – oder eine Bilddatei aus dem Dateibaum links ins Dokument ziehen.",
   "Ein Bild per Link wird nicht kopiert: Verschwindet es an der Adresse, fehlt es auch in der Notiz.",
   "Bild als Link: `[![Bild](bild.png)](https://example.com)`."
  ],
  "insert": "![Beschreibung](attachments/bild.png)"
 },
 {
  "group": "Markdown",
  "id": "code",
  "title": "Code-Blöcke",
  "desc": "Drei Backticks davor und danach. Hinter die ersten kommt die Sprache für die Farben.",
  "md": "```js\nfunction hallo(name) {\n  return `Hallo ${name}!`;\n}\n```\n\n```bash\ndocker compose up -d\n```",
  "tips": [
   "Rund 40 Sprachen werden eingefärbt, z. B. `js`, `ts`, `python`, `bash`, `json`, `yaml`, `sql`, `html`, `css`, `go`, `rust`, `java`, `php`.",
   "Ohne Sprache: einfach nur drei Backticks.",
   "Statt Backticks gehen auch drei Tilden `~~~`.",
   "Jeder Code-Block hat in Lesen/Live Zeilennummern und einen Kopieren-Knopf.",
   "Lange Zeilen: Beim Bearbeiten in der Statusleiste, beim Lesen im Menü ⋯ zwischen einzeilig und umbrochen umschalten."
  ],
  "insert": "```js\nfunction hallo(name) {\n  return `Hallo ${name}!`;\n}\n```\n\n```bash\ndocker compose up -d\n```"
 },
 {
  "group": "Markdown",
  "id": "hr",
  "title": "Trennlinie",
  "desc": "Drei Striche, Sterne oder Unterstriche allein in einer Zeile.",
  "md": "Oben\n\n---\n\nUnten",
  "tips": [
   "Vor `---` gehört eine Leerzeile – sonst wird die Zeile darüber zur Überschrift."
  ],
  "insert": "Oben\n\n---\n\nUnten"
 },
 {
  "group": "Markdown",
  "id": "escape",
  "title": "Sonderzeichen anzeigen",
  "desc": "Ein Backslash vor einem Zeichen zeigt es so an, wie es ist.",
  "md": "\\*keine Kursivschrift\\*\n\\# keine Überschrift\n1\\. keine Liste\nPreis: 5 \\$ statt Formel",
  "tips": [
   "Das geht mit: `\\ ` `` ` `` `* _ { } [ ] ( ) # + - . ! | $ ~ =` und weiteren Satzzeichen."
  ],
  "insert": "\\*keine Kursivschrift\\*\n\\# keine Überschrift\n1\\. keine Liste\nPreis: 5 \\$ statt Formel"
 },
 {
  "group": "Markdown",
  "id": "html",
  "title": "HTML-Schnipsel",
  "desc": "Einfache HTML-Tags dürfen im Text stehen.",
  "md": "Drücke <kbd>Strg</kbd> + <kbd>K</kbd> zum Suchen.\nH<sub>2</sub>O und E = mc<sup>2</sup>\n<u>unterstrichen</u> und <small>klein</small>",
  "tips": [
   "Gefährliches HTML (Skripte, iframes …) wird aus Sicherheitsgründen entfernt."
  ],
  "insert": "Drücke <kbd>Strg</kbd> + <kbd>K</kbd> zum Suchen.\nH<sub>2</sub>O und E = mc<sup>2</sup>\n<u>unterstrichen</u> und <small>klein</small>"
 },
 {
  "group": "GitHub",
  "id": "strike",
  "title": "Durchgestrichen",
  "desc": "Zwei Tilden vor und nach dem Text.",
  "md": "~~nicht mehr gültig~~",
  "tips": [
   "Beim Bearbeiten wird der Text nicht durchgestrichen dargestellt, erst in Lesen und Live."
  ],
  "insert": "~~nicht mehr gültig~~"
 },
 {
  "group": "GitHub",
  "id": "tasks",
  "title": "Aufgaben",
  "desc": "Eine Liste mit `[ ]` (offen) oder `[x]` (erledigt).",
  "md": "- [x] Konzept schreiben\n- [ ] Entwurf abstimmen\n  - [ ] mit Anna\n  - [x] mit Ben\n- [ ] Veröffentlichen",
  "tips": [
   "Häkchen lassen sich in Lesen/Live direkt anklicken – die Datei wird dabei geändert.",
   "Die Seite „Aufgaben“ in der Icon-Leiste zeigt alle Aufgaben aus allen Notizen, mit Filtern.",
   "Fälligkeit: mit dem Kalender-Knopf in der Werkzeugleiste oder per Klick auf das Datum. Im Text steht sie als `📅 2027-01-10`, `📅 10.01.2027` geht auch."
  ],
  "insert": "- [x] Konzept schreiben\n- [ ] Entwurf abstimmen\n  - [ ] mit Anna\n  - [x] mit Ben\n- [ ] Veröffentlichen"
 },
 {
  "group": "GitHub",
  "id": "tables",
  "title": "Tabellen",
  "desc": "Spalten werden mit `|` getrennt. Die zweite Zeile mit Strichen trennt den Kopf vom Inhalt.",
  "md": "| Links         | Zentriert     | Rechts |\n| :------------ | :-----------: | -----: |\n| Äpfel         | rot           |  1,20 € |\n| Bananen       | **gelb**      |  0,99 € |\n| Kirschen      | `dunkelrot`   | 12,50 € |",
  "tips": [
   "**Ausrichtung** über Doppelpunkte in der Strichzeile: `:---` links, `:---:` zentriert, `---:` rechts.",
   "Die Spalten müssen nicht bündig untereinander stehen – `|a|b|` reicht.",
   "In Zellen gehen Fett, Kursiv, Code, Links und Emoji. Ein `|` im Text schreibst du als `\\|`.",
   "Zeilenumbruch in einer Zelle: `<br>`.",
   "Die Kopfzeile ist Pflicht; ohne Strichzeile ist es keine Tabelle."
  ],
  "insert": "| Links         | Zentriert     | Rechts |\n| :------------ | :-----------: | -----: |\n| Äpfel         | rot           |  1,20 € |\n| Bananen       | **gelb**      |  0,99 € |\n| Kirschen      | `dunkelrot`   | 12,50 € |"
 },
 {
  "group": "GitHub",
  "id": "autolink",
  "title": "Automatische Links",
  "desc": "Webadressen und E-Mail-Adressen werden von selbst zu Links.",
  "md": "Mehr unter https://github.com oder www.example.com\nSchreib an hallo@example.com",
  "tips": [],
  "insert": "Mehr unter https://github.com oder www.example.com\nSchreib an hallo@example.com"
 },
 {
  "group": "GitHub",
  "id": "callouts",
  "title": "Hinweis-Boxen",
  "desc": "Ein Zitat, dessen erste Zeile `[!TYP]` enthält.",
  "md": "> [!NOTE]\n> Nützliche Information, auch beim Überfliegen.\n\n> [!TIP]\n> Ein Tipp, wie es besser geht.\n\n> [!IMPORTANT]\n> Etwas Wichtiges.\n\n> [!WARNING]\n> Hier ist Vorsicht geboten.\n\n> [!CAUTION]\n> Mögliche negative Folgen.",
  "tips": [
   "Die fünf oben sind die GitHub-Typen. Zusätzlich (wie in Obsidian): `SUCCESS`, `QUESTION`, `EXAMPLE`, `QUOTE`, `BUG`, `DANGER`, `INFO`, `TODO`, `ABSTRACT` u. a.",
   "Eigener Titel: `> [!TIP] Mein Titel`.",
   "Einklappbar: `> [!TIP]- Titel` (zu) oder `> [!TIP]+ Titel` (offen).",
   "Groß-/Kleinschreibung ist egal: `[!note]` geht auch."
  ],
  "insert": "> [!TIP]\n> Text"
 },
 {
  "group": "GitHub",
  "id": "callouts2",
  "title": "Hinweis-Boxen: Titel und Einklappen",
  "desc": "Beispiele für die Zusatzmöglichkeiten.",
  "md": "> [!SUCCESS] Geschafft!\n> Mit eigenem Titel.\n\n> [!QUESTION]- Klick mich – ich bin eingeklappt\n> Versteckter Inhalt, z. B. eine **Lösung**.",
  "tips": [],
  "insert": "> [!SUCCESS] Geschafft!\n> Mit eigenem Titel.\n\n> [!QUESTION]- Klick mich – ich bin eingeklappt\n> Versteckter Inhalt, z. B. eine **Lösung**."
 },
 {
  "group": "GitHub",
  "id": "footnotes",
  "title": "Fußnoten",
  "desc": "Im Text `[^1]`, die Erklärung irgendwo darunter mit `[^1]:`.",
  "md": "Markdown wurde 2004 erfunden.[^1] Fußnoten können auch Namen haben.[^quelle]\n\n[^1]: Von John Gruber und Aaron Swartz.\n[^quelle]: Namen werden automatisch durchnummeriert.",
  "tips": [
   "Die Nummern ergeben sich aus der Reihenfolge im Text – du musst nicht selbst zählen.",
   "Ein Klick auf die Nummer springt zur Erklärung und zurück."
  ],
  "insert": "Markdown wurde 2004 erfunden.[^1] Fußnoten können auch Namen haben.[^quelle]\n\n[^1]: Von John Gruber und Aaron Swartz.\n[^quelle]: Namen werden automatisch durchnummeriert."
 },
 {
  "group": "GitHub",
  "id": "mermaid",
  "title": "Diagramme (Mermaid)",
  "desc": "Ein Code-Block mit der Sprache `mermaid`. Das Diagramm wird aus dem Text gezeichnet.",
  "md": "```mermaid\nflowchart LR\n  A[Idee] --> B{Gut?}\n  B -->|Ja| C[Umsetzen]\n  B -->|Nein| A\n```",
  "tips": [
   "Weitere Arten: `sequenceDiagram` (Abläufe), `gantt` (Projektplan), `pie` (Torte), `classDiagram`, `stateDiagram-v2`, `erDiagram`, `mindmap`, `timeline`, `journey`.",
   "Richtung bei Flussdiagrammen: `TD` (oben→unten), `LR` (links→rechts), `BT`, `RL`.",
   "Formen: `[eckig]`, `(rund)`, `{Raute}`, `((Kreis))`, `[(Datenbank)]`.",
   "Der Diagramm-Knopf in der Toolbar hat fertige Vorlagen."
  ],
  "insert": "```mermaid\nflowchart LR\n  A[Idee] --> B{Gut?}\n  B -->|Ja| C[Umsetzen]\n  B -->|Nein| A\n```"
 },
 {
  "group": "GitHub",
  "id": "mermaid2",
  "title": "Diagramme: Ablauf und Torte",
  "desc": "Zwei weitere Diagrammarten.",
  "md": "```mermaid\nsequenceDiagram\n  Browser->>Server: Notiz speichern\n  Server-->>Browser: OK\n```\n\n```mermaid\npie title Zeit pro Woche\n  \"Schreiben\" : 45\n  \"Lesen\" : 30\n  \"Meetings\" : 25\n```",
  "tips": [],
  "insert": "```mermaid\nsequenceDiagram\n  Browser->>Server: Notiz speichern\n  Server-->>Browser: OK\n```\n\n```mermaid\npie title Zeit pro Woche\n  \"Schreiben\" : 45\n  \"Lesen\" : 30\n  \"Meetings\" : 25\n```"
 },
 {
  "group": "GitHub",
  "id": "math",
  "title": "Formeln",
  "desc": "LaTeX-Schreibweise: im Text zwischen `$`, als eigener Block zwischen `$$`.",
  "md": "Pythagoras: $a^2 + b^2 = c^2$\n\n$$\n\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}\n$$",
  "tips": [
   "Hoch/tief: `x^2`, `x_i`, mehrere Zeichen in Klammern: `x^{10}`.",
   "Brüche `\\frac{a}{b}`, Wurzel `\\sqrt{x}`, `\\sqrt[3]{x}`, Summe `\\sum`, Integral `\\int`, Grenzwert `\\lim_{x \\to 0}`.",
   "Griechisch: `\\alpha \\beta \\pi \\Omega`, Zeichen: `\\le \\ge \\ne \\approx \\infty \\cdot \\times \\rightarrow`.",
   "Text in Formeln: `\\text{falls } x > 0`.",
   "Geldbeträge wie „5$ bis 10$“ bleiben Text. Ein Dollarzeichen erzwingen: `\\$`."
  ],
  "insert": "Pythagoras: $a^2 + b^2 = c^2$\n\n$$\n\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}\n$$"
 },
 {
  "group": "GitHub",
  "id": "math2",
  "title": "Formeln: Matrix und Fallunterscheidung",
  "desc": "Mehrzeilige Formeln.",
  "md": "$$\nA = \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}\n\\qquad\n|x| = \\begin{cases} x & x \\ge 0 \\\\ -x & x < 0 \\end{cases}\n$$",
  "tips": [
   "`&` trennt Spalten, `\\\\` beginnt eine neue Zeile.",
   "Klammern: `pmatrix` ( ), `bmatrix` [ ], `vmatrix` | |."
  ],
  "insert": "$$\nA = \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}\n\\qquad\n|x| = \\begin{cases} x & x \\ge 0 \\\\ -x & x < 0 \\end{cases}\n$$"
 },
 {
  "group": "GitHub",
  "id": "emoji",
  "title": "Emoji",
  "desc": "Doppelpunkt, englischer Name, Doppelpunkt.",
  "md": "Super :+1: :tada: :rocket: :heart: :white_check_mark: :warning: :bulb:",
  "tips": [
   "Beim Tippen von `:` und zwei Buchstaben erscheinen Vorschläge – Enter fügt das Emoji direkt ein.",
   "Die Namen sind die von GitHub, z. B. `:smile:`, `:fire:`, `:eyes:`, `:memo:`, `:calendar:`, `:bug:`."
  ],
  "insert": "Super :+1: :tada: :rocket: :heart: :white_check_mark: :warning: :bulb:"
 },
 {
  "group": "Extras",
  "id": "wikilinks",
  "title": "Wiki-Links",
  "desc": "Doppelte eckige Klammern mit dem Namen einer Notiz.",
  "md": "Siehe [[Willkommen]] und [[Willkommen|mit eigenem Text]].\nEine [[Notiz die es noch nicht gibt]] wird per Klick angelegt.",
  "tips": [
   "Einfach `[[` tippen: Es erscheint eine Liste deiner Notizen. Nach `#` zeigt sie die Überschriften der Notiz.",
   "Der Ordner kann mit angegeben werden: `[[Projekte/Website]]`.",
   "Direkt zu einer Überschrift: `[[Willkommen#Überschrift]]` oder `[[#Überschrift]]` in derselben Notiz.",
   "Unter jeder Notiz steht, welche anderen auf sie verlinken (Rückverweise)."
  ],
  "insert": "Siehe [[Willkommen]] und [[Willkommen|mit eigenem Text]].\nEine [[Notiz die es noch nicht gibt]] wird per Klick angelegt."
 },
 {
  "group": "Extras",
  "id": "tags",
  "title": "Tags",
  "desc": "Eine Raute direkt vor einem Wort – überall im Text.",
  "md": "Gehört zu #projekt und #idee/später",
  "tips": [
   "Verschachtelt mit Schrägstrich: `#technik/docker`.",
   "Auch im Eigenschaften-Block möglich: `tags: [a, b]`.",
   "Alle Tags stehen links im Tag-Bereich; in der Suche `#tag` eingeben.",
   "Eine Raute mit Leerzeichen dahinter am Zeilenanfang ist eine Überschrift, kein Tag."
  ],
  "insert": "Gehört zu #projekt und #idee/später"
 },
 {
  "group": "Extras",
  "id": "highlight",
  "title": "Hervorheben",
  "desc": "Zwei Gleichheitszeichen vor und nach dem Text – wie ein Textmarker.",
  "md": "Das ist ==besonders wichtig== im Satz.",
  "tips": [
   "Funktioniert auch in Obsidian."
  ],
  "insert": "Das ist ==besonders wichtig== im Satz."
 },
 {
  "group": "Extras",
  "id": "videos",
  "title": "Videos",
  "desc": "Wie ein Bild, mit der Adresse eines Videos auf YouTube, Vimeo oder PeerTube. Daraus wird ein Link mit Abspielzeichen. Von dort wird nichts geladen, bis jemand darauf klickt.",
  "md": "![Big Buck Bunny](https://www.youtube.com/watch?v=aqz-KE-bpKQ)",
  "tips": [
   "Das Video läuft in einem kleinen Fenster, du kannst also weiterlesen und weiterschreiben. Per Rechtsklick auf den Link öffnest du es auch direkt auf der Plattform. Hier in der Hilfe öffnet es sich in einem neuen Tab.",
   "Später beginnen: `&t=1m30s` am Ende bei YouTube, `#t=90s` bei Vimeo, `?start=1m30s` bei PeerTube.",
   "Funktioniert auch in Obsidian (YouTube). Unter „Server“ trägt ein Administrator die erlaubten PeerTube-Server ein und kann Videos ausschalten. Was nicht erlaubt ist, erscheint als normaler Link."
  ],
  "insert": "![Titel](https://www.youtube.com/watch?v=aqz-KE-bpKQ)"
 },
 {
  "group": "Extras",
  "id": "spoiler",
  "title": "Spoiler-Box",
  "desc": "Aufklappbarer Bereich zwischen `:::spoiler Titel` und `:::`.",
  "md": ":::spoiler Lösung anzeigen\nDie Antwort ist **42**.\n:::",
  "tips": [
   "Darin funktioniert alles: Listen, Code, Bilder, Tabellen."
  ],
  "insert": ":::spoiler Lösung anzeigen\nDie Antwort ist **42**.\n:::"
 },
 {
  "group": "Extras",
  "id": "comments",
  "title": "Kommentare",
  "desc": "Ein HTML-Kommentar als eigener Absatz wird als Kommentar-Box angezeigt.",
  "md": "<!-- @Anna · 21.12.2026\nBitte hier noch Zahlen ergänzen.\n-->",
  "tips": [
   "Die erste Zeile `@Name · Datum` ist optional.",
   "„Erledigt“ entfernt den Kommentar aus der Datei.",
   "Offene Kommentare aller Notizen findest du links im Kommentar-Bereich und auf der Startseite.",
   "In anderen Programmen sind Kommentare unsichtbar."
  ],
  "insert": "<!-- @Anna · 21.12.2026\nBitte hier noch Zahlen ergänzen.\n-->"
 },
 {
  "group": "Extras",
  "id": "templates",
  "title": "Vorlagen",
  "desc": "Jede Notiz im Ordner `Vorlagen` lässt sich beim Anlegen einer neuen Notiz auswählen. Diese Platzhalter werden dabei ausgefüllt:",
  "md": "# {{title}}\n\n{{date:DD.MM.YYYY}} um {{time}}, geschrieben von {{user}}\n\n- [ ] Erste Aufgabe",
  "tips": [
   "Gemeinsame Vorlagen liegen im Ordner `Vorlagen`, deine eigenen in `Privat/Vorlagen`. Am einfachsten: Rechtsklick auf eine Notiz → „Als Vorlage speichern“.",
   "Datum nach Wunsch: `{{date:dddd, D. MMMM YYYY}}`, `{{date:YYYY-MM-DD}}` oder die Woche mit `{{date:[KW] WW}}`. Text in eckigen Klammern bleibt, wie er ist.",
   "Eine Vorlage namens `Tagesnotiz` wird für die Tagesnotiz benutzt.",
   "Offene Aufgaben in Vorlagen erscheinen nicht auf der Startseite."
  ],
  "insert": "# {{title}}\n\n{{date:DD.MM.YYYY}} um {{time}}, geschrieben von {{user}}\n\n- [ ] Erste Aufgabe"
 },
 {
  "group": "Extras",
  "id": "frontmatter",
  "title": "Eigenschaften",
  "desc": "Ein Block ganz oben zwischen zwei `---`-Zeilen (YAML).",
  "md": "---\ntitel: Projektplan\nstatus: in Arbeit\ntags: [projekt, 2026]\n---\n# Projektplan",
  "tips": [
   "Wird als Eigenschaften-Kasten angezeigt; `tags` fließen in die Tag-Liste ein.",
   "Funktioniert auch in Obsidian, Jekyll, Hugo und vielen anderen Programmen."
  ],
  "insert": "---\ntitel: Projektplan\nstatus: in Arbeit\ntags: [projekt, 2026]\n---\n# Projektplan"
 }
];
