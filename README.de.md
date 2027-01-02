<p align="center"><img src="public/favicon.svg" width="96" height="96" alt="Logo von MD Notes"></p>

<h1 align="center">MD Notes</h1>

<p align="center">
  Ein schlanker, selbst gehosteter Markdown-Editor mit aufgeräumter Oberfläche.<br>
  Jede Notiz ist eine normale <code>.md</code>-Datei auf deinem Server, ohne Datenbank und ohne eigenes Format.
</p>

<p align="center"><a href="README.md">English</a> · <b>Deutsch</b></p>

<div align="center">

[![Version](https://img.shields.io/badge/Version-1.5.0-5b5bd6)](../../tags)
[![Prüfungen](../../actions/workflows/checks.yml/badge.svg)](../../actions/workflows/checks.yml)
[![Docker-Image](../../actions/workflows/docker-image.yml/badge.svg)](../../actions/workflows/docker-image.yml)
[![Plattformen](https://img.shields.io/badge/Docker-amd64%20%7C%20arm64-2496ed?logo=docker&logoColor=white)](#installation-mit-docker-empfohlen)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A5%2018-5fa04e?logo=nodedotjs&logoColor=white)](#installation-ohne-docker)
[![Lizenz](https://img.shields.io/badge/Lizenz-MIT-6b7280)](LICENSE)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/live-editor-dunkel.png">
  <img src="docs/live-editor-hell.png" alt="Live-Ansicht: Anna bearbeitet einen Absatz, während Jonas an der Hinweis-Box darunter arbeitet. Links der Dateibaum, rechts das Inhaltsverzeichnis.">
</picture>

<p align="center"><em>Live-Ansicht: Der angeklickte Absatz wird zu Markdown, der Rest bleibt formatiert. Jonas schreibt gerade mit.</em></p>

## Funktionen

- **Gemeinsam live bearbeiten** (wie Google Docs): Mehrere Personen schreiben gleichzeitig in derselben Notiz –
  auch im selben Absatz. Man sieht die Cursor der anderen mit Namen, in der Live-Ansicht den Absatz, an dem jemand
  arbeitet, und oben, wer die Notiz gerade offen hat. Rückgängig nimmt nur die *eigenen* Änderungen zurück.
- **Deutsch und Englisch:** Die Oberfläche richtet sich nach der Sprache deines Browsers und lässt sich im Konto umstellen (siehe [Sprache](#sprache))
- **Aufbau:** schmale Icon-Leiste links (Start, Aufgaben, Dateien, Suche, Tags, Kommentare, Hell/Dunkel, Konto) mit ausklappbarem Panel;
  ein erneuter Klick aufs aktive Icon klappt es zu. Auf dem Handy wird die Leiste zur Navigation am unteren Rand.
- **Startseite:** Begrüßung, Suche, zuletzt bearbeitete Notizen (mit Autor), offene Aufgaben (Fälliges zuerst,
  direkt abhakbar), offene Kommentare und Tags
- **Aufgaben:** eine Seite mit allen Aufgaben aus allen Notizen – offen oder erledigt, nach Fälligkeit geordnet (überfällig, heute, nächste 7 Tage, später),
  mit Filtern für Ordner und Tags. Das Datum wählst du in einem kleinen Kalender, dort oder in der Notiz (siehe [Aufgaben und Fälligkeit](#aufgaben-und-fälligkeit))
- **Favoriten:** Der Stern oben rechts (oder im Menü einer Notiz) heftet eine Notiz oben im Dateibaum und auf der Startseite an. Jeder hat seine eigenen,
  niemand sonst kann sie sehen
- **Drucken oder als PDF speichern** (⋯-Menü oben rechts): die ganze Notiz, immer hell und ohne Bedienelemente. Spoiler sind aufgeklappt,
  Kommentare und Knöpfe fehlen
- **Als App installieren** auf Handy und Computer, mit eigenem Symbol und ohne Browserleiste (siehe [Als App installieren](#als-app-installieren))
- **Zum Neuladen herunterziehen** auf dem Handy: ganz oben auf der Startseite oder in einer Notiz, die du gerade liest
- **Papierkorb:** gelöschte Dateien unten im Dateien-Panel ansehen, wiederherstellen oder endgültig löschen – auf Wunsch auch automatisch nach einiger Zeit (`TRASH_DAYS`)
- **Farbige Tags:** jeder Tag hat eine feste Farbe; das Tag-Panel zeigt Häufigkeit und verschachtelte Tags (`#technik/docker`)
- **Inline-Code** (`so etwas`) wird per Klick in die Zwischenablage kopiert
- **Neue Notiz:** im Dialog wählst du **Für alle** oder **Nur für mich** (privater Bereich); die letzte Wahl wird vorausgewählt
- **Tagesnotiz:** ein Klick legt `Privat/Journal/JJJJ-MM-TT.md` im eigenen privaten Bereich an oder öffnet sie – nur du siehst sie
- **Vorlagen:** Jede Notiz im Ordner `Vorlagen` lässt sich beim Anlegen einer neuen Notiz auswählen, mit Platzhaltern wie `{{title}}` und `{{date}}` –
  auch für die Tagesnotiz (siehe [Vorlagen](#vorlagen))
- **Inhaltsverzeichnis** rechts als Karte, wenn genug Platz ist – sonst als **Minimap** (ein Strich pro Überschrift,
  Klick springt hin, beim Überfahren erscheint das Inhaltsverzeichnis) – in Lesen, Live, Geteilt und im Text-Editor

- **Live-Ansicht:** Die Notiz wird formatiert angezeigt. Ein Klick auf einen Absatz, eine Überschrift, Liste oder Tabelle
  macht genau diesen Teil zum Markdown-Text. `Esc` oder ein Klick daneben formatiert ihn wieder, mit ↑/↓ springst du zum nächsten Block.
  Zweimal Enter am Ende eines Absatzes schließt ihn ab und beginnt darunter einen neuen.
  **Absatz dazwischen einfügen:** Mit der Maus in den Spalt zwischen zwei Absätzen fahren – es erscheint eine Linie mit (+),
  ein Klick legt dort einen neuen Absatz an. Bleibt er leer, verschwindet er wieder (ohne Spur im Rückgängig-Verlauf).
  **Absätze verschieben:** Links neben jedem Block erscheint beim Überfahren ein Griff (⋮⋮) – daran den Absatz, die
  Überschrift, Liste oder Box mit Maus oder Finger an eine neue Stelle ziehen. Rückgängig macht das Verschieben wieder rückgängig.
- **Tags:** `#tag` im Text (auch verschachtelt wie `#projekt/website`) oder im Frontmatter (`tags: [a, b]`).
  Alle Tags stehen in der Seitenleiste, ein Klick zeigt die passenden Notizen. In der Suche: `#tag` eingeben.
- **Automatische Versionierung per Git:** Nach jeder Änderung wird automatisch ein Commit angelegt (standardmäßig
  60 Sekunden nach der letzten Änderung, spätestens alle 5 Minuten). Über das Uhr-Symbol siehst du alle Versionen
  einer Notiz mit farbigem Vergleich und kannst jede Version wiederherstellen. Umbenennungen werden mitverfolgt.
- **Syntax-Hervorhebung** in Code-Blöcken (highlight.js, ~40 Sprachen, lokal eingebunden)
- **Hinweis-Boxen** im GitHub/Obsidian-Format (`> [!NOTE]`, `> [!TIP]`, `> [!WARNING]` …, auch einklappbar)
- **Fußnoten** (`[^1]`)
- **Formeln** in LaTeX-Schreibweise: `$a^2+b^2=c^2$` im Text, `$$ … $$` als Block (KaTeX, lokal eingebunden, wird nur bei Bedarf geladen)
- **Emoji-Kürzel** wie `:rocket:` 🚀 (die GitHub-Liste mit ~1.900 Emoji); beim Tippen von `:` + Name erscheinen Vorschläge,
  die gewählte Auswahl wird als echtes Emoji eingefügt, damit es auch in jedem anderen Programm lesbar ist
- **Diagramme mit Mermaid** (Fluss-, Sequenz-, Gantt-, Zustands-, ER-Diagramme, Mindmaps, Zeitstrahl, Torte …)
- **Spoiler-Boxen** (aufklappbar) und **Kommentar-Boxen** mit „Erledigt“-Button
- **Kopieren-Button und Zeilennummern** an jedem Code-Block (die Nummern werden nicht mitkopiert), Zeilennummern auch in Text- und geteilter Ansicht
- Rückgängig/Wiederholen per Button und Tastenkürzel, Speichern-Button
- Dateibaum mit Ordnern: anlegen, umbenennen, duplizieren, löschen, per Drag & Drop verschieben
- **Dateien, Ordner und Archive importieren** (Knopf ⬆ im Dateien-Bereich, Rechtsklick auf einen Ordner oder einfach vom
  Rechner auf den Dateibaum ziehen – auch ganze Ordner):
  - **`.md`** (auch `.markdown`) und **`.txt`** werden zu Notizen; Text wird als UTF-8 gespeichert (alte Windows-Kodierung,
    BOM und Windows-Zeilenenden werden umgewandelt)
  - **Bilder** (PNG, JPG, GIF, WebP, SVG, AVIF, BMP) landen im Ordner
  - **iPhone-Fotos (HEIC/HEIF)** werden automatisch in JPG umgewandelt
  - **HTML-Seiten** werden in Markdown-Notizen umgewandelt (Überschriften, Listen, Tabellen, Links, Code); eingebettete Bilder
    werden als eigene Dateien abgelegt, Links auf andere importierte Seiten zeigen danach auf die Notizen
  - **Ganze Ordner und ZIP-Archive** werden mit allen Unterordnern übernommen;
    Systemordner wie `.obsidian`, `.git` oder `__MACOSX` werden übersprungen
  - Am Ende zeigt eine Zusammenfassung, was übernommen, umgewandelt oder übersprungen wurde. Gleichnamige Dateien werden nicht
    überschrieben, sondern durchnummeriert. Grenzen: 25 MB pro Datei, 5000 Dateien bzw. 500 MB pro Import.
  - Umgewandelt wird im Browser; der Server nimmt nur `.md`, `.txt` und Bilder an und prüft dabei auch den Inhalt.
    Hochgeladene Dateien werden mit einer strengen Sicherheitsrichtlinie ausgeliefert – Skripte z. B. in SVG-Bildern laufen nie.
- **Ordner als ZIP herunterladen** (Rechtsklick auf einen Ordner) – oder alle Notizen auf einmal (Rechtsklick auf freie Fläche
  im Dateibaum). Das Archiv wird beim Herunterladen erzeugt; `.git` und Papierkorb sind nicht enthalten. Geht auch für Leser.
- Editor mit Toolbar und automatischem Speichern. Die **Darstellung beim Bearbeiten** (Knopf **Aa** unten rechts in der Statusleiste von Live, Text und Geteilt
  oder unter *Darstellung*) ist wählbar: **Reiner Text** (alles gleich groß in Monospace, ohne Farben), **Nur Farben**
  (Markdown-Zeichen dezent eingefärbt) oder **Formatiert** (mit Farben, dazu Überschriften groß und Fett/Kursiv sichtbar). Text-Editor und Live
  haben je eine eigene Einstellung (Standard: Text-Editor *Reiner Text*, Live *Formatiert*). Die Wahl wird im Benutzerkonto gespeichert.
- **Zuklappen wie in VS Code** (Text und Geteilt): Pfeil neben der Zeilennummer klappt Überschriften samt Abschnitt,
  Codeblöcke, Front-Matter und Zitate/Hinweis-Boxen zu; ⋯ klappt wieder auf. Kürzel Strg+Umschalt+[ / ], im Rechtsklick-Menü
  „Alle Überschriften zuklappen“ und „Alles aufklappen“. Zuklappen ändert nur die Ansicht, nicht die Datei.
- Notizen öffnen sich zum **Lesen**. Über **Bearbeiten** geht es in den zuletzt genutzten Modus:
  **Live**, **Text** (reines Markdown) oder **Geteilt** (mit synchronem Scrollen)
- Oben rechts steht, **wer die Notiz wann zuletzt bearbeitet** hat
- **Suchen und ersetzen** in Text und Geteilt (**Strg+F**, **Strg+H**): alle Treffer werden markiert und gezählt, mit Optionen für Groß- und Kleinschreibung (**Alt+C**),
  ganze Wörter (**Alt+W**) und reguläre Ausdrücke (**Alt+R**) wie in VS Code. Damit machen `(\d{2})\.(\d{2})\.(\d{4})` und die Ersetzung `$3-$2-$1` aus 02.01.2027 ein 2027-01-02.
  „Alle ersetzen“ ist in einem Schritt rückgängig zu machen. In Lesen und Live ist Strg+F die Suche des Browsers
- Markierter Text zeigt **Leerzeichen als Punkte und Tabs als Pfeile**, wie in VS Code. Sie sind nur gezeichnet und landen nie in der Notiz
- Rückgängig/Wiederholen arbeitet in sinnvollen Schritten (Pause, Satzende, neue Zeile) statt Zeichen für Zeichen
- **Statusleiste** unten im Editor (Live, Text, Geteilt): Wörter, Zeichen und Lesezeit, links Zeile/Spalte des Cursors bzw.
  Wörter und Zeichen der Markierung. Ein Knopf dort schaltet um, ob **lange Zeilen in Code-Blöcken** umbrochen werden oder einzeilig bleiben
  (beim Lesen und auf dem Handy im Menü **⋯** oben rechts). Die Wahl wird im Konto gespeichert
- Wiki-Links `[[Notiz]]` bzw. `[[Notiz|Anzeigetext]]`; fehlende Notizen werden per Klick angelegt. `[[Notiz#Überschrift]]` führt direkt zu einer Überschrift,
  `[[#Überschrift]]` zu einer in derselben Notiz. Beim Tippen von `[[` werden Notizen vorgeschlagen, nach `#` die Überschriften der Notiz.
  Private Notizen werden nur in privaten vorgeschlagen
- **Links bleiben heil:** Benennst du eine Notiz, ein Bild oder einen Ordner um oder verschiebst sie, werden alle Links darauf angepasst – Wiki-Links
  und Markdown-Links, in allen Notizen. Gerade geöffnete Notizen werden geändert, ohne jemanden beim Schreiben zu stören. Privates bleibt privat:
  Freigegebene Notizen erfahren nie, wo eine private liegt (oder hin verschoben wurde)
- Rückverweise: unter jeder Notiz steht, welche anderen Notizen auf sie verlinken, ob mit Wiki-Links oder Markdown-Links
- Aufgabenlisten `- [ ]`: Häkchen lassen sich direkt in der Vorschau setzen
- **Bilder einfügen** über den Bild-Knopf: **hochladen** (landet in `attachments/`), ein vorhandenes Bild **aus den Notizen**
  auswählen (mit Vorschaubildern und Suche) oder **per Link** von einer Webadresse einbinden (mit Vorschau);
  außerdem per **Strg+V**, Drag & Drop vom Rechner oder aus dem Dateibaum
- **Videos von YouTube, Vimeo und PeerTube:** `![Titel](https://youtu.be/…)` wird zu einem Link mit Play-Zeichen. Vor einem Klick wird nichts von der Plattform geladen,
  danach läuft das Video in einem kleinen Fenster, während du weiterliest und weiterschreibst (siehe [Videos](#videos))
- Schnellsuche **Strg+K** über Dateinamen und Volltext, inklusive „neue Notiz anlegen“. Findet Notizen, in denen alle Wörter vorkommen, egal wo.
  Wörter in Anführungszeichen (`"neuer Schlauch"`) müssen nebeneinander stehen
- **Aussehen frei wählbar** (Konto-Menü → „Darstellung“):
  - **Aufbau:** *Nahtlos* (alle Bereiche bündig, klassisch und platzsparend) oder
    *Karten* (jeder Bereich schwebt als eigene Karte mit Abstand und Schatten – auch die Notiz selbst liegt in Lesen, Live und Text als eigene Karte)
  - **Schreibfläche:** *Sanfte Fläche* (Standard – ein Hauch hellerer Hintergrund hinter dem Text) oder *Papierblatt*
    (die Notiz liegt wie ein Blatt mit Rand und Schatten auf dunklerem Grund); gilt in Lesen, Live und Text, nicht in Geteilt
  - **Seitenbreite:** *Schmal* (640 px), *Normal* (760 px, Standard), *Breit* (1000 px – Platz für Tabellen und Code) oder
    *Volle Breite*; gilt gemeinsam für Lesen, Live und den Text-Editor. Bei *Volle Breite* bleibt das Inhaltsverzeichnis eingeklappt (Leiste rechts, klappt beim Darüberfahren auf)
  - **Inhaltsverzeichnis:** *Andocken, wenn Platz ist* oder *Immer eingeklappt* (für Schmal/Normal/Breit) – dort oder
    beim Bearbeiten unten in der Statusleiste
  - **Farben & Stil:** 13 Designs, jeweils hell und dunkel – Warm, Klar, Nord, Glas, Papier, Mono, Brutal,
    Terminal, Solarized, Neon, Pastell, Wald, Ozean
  - **Lange Zeilen in Code-Blöcken:** einzeilig oder umbrochen
  - **Tab-Taste:** schreibt einen echten Tab (Standard) oder 4 Leerzeichen. Listen und Codeblöcke, die schon eingerückt sind, gehen so weiter wie bisher, und YAML bekommt immer Leerzeichen.
    Auch in der Statusleiste
  - **Zeilennummern** (Text und Geteilt): mit Trennlinie zum Text (Standard) oder ohne. Die aktuelle Zeile ist in beiden Fällen hervorgehoben, und feine Linien zeigen,
    wozu eine eingerückte Zeile gehört
  Alles lässt sich frei kombinieren, gilt nur für den jeweiligen Benutzer und wird im Konto gespeichert (alle Geräte).
- **Versionsnummer** unten in der Icon-Leiste (unter „Darstellung“ ausblendbar). Ein Klick darauf oder „Über MD Notes“ im Konto-Menü zeigt die Links zum
  GitHub-Repository und zu den Neuerungen dieser Version
- **Toolbar nach Herkunft geordnet:**
  - **Markdown** (CommonMark-Standard, funktioniert überall): Überschriften H1–H6 als Auswahlmenü, Fett, Kursiv,
    Code, Listen, Zitat, Link, Bild, Code-Block, Trennlinie
  - **GitHub** (wird auf GitHub richtig angezeigt, ebenso in Obsidian und vielen anderen Programmen):
    Durchgestrichen, Aufgaben, Tabellen (offizielles GFM) sowie Hinweis-Boxen, Fußnoten, Mermaid-Diagramme,
    Formeln und Emoji (GitHub-Erweiterungen)
  - **Extras** (nur in dieser App, Wiki-Links auch in Obsidian): Wiki-Links, Spoiler, Kommentare
- **Rechtsklick-Menü:** im Editor alle Formatierungen und Elemente (mit Untermenüs, z. B. Hinzufügen → Hinweis-Box → Tipp),
  Ausschneiden/Kopieren/Einfügen; in der Live-Ansicht auf einem Absatz: bearbeiten, neuer Absatz darüber/darunter,
  duplizieren, nach oben/unten, löschen. **Umschalt + Rechtsklick** öffnet das normale Browser-Menü (z. B. für Rechtschreibvorschläge).
- **Rechtsklick auf die Toolbar:** Funktion ausführen oder direkt zum passenden Eintrag der Markdown-Hilfe springen
- **Dateien aus dem Baum ins Dokument ziehen:** fügt das passende Markdown ein – Notizen als Wiki-Link `[[Notiz]]`,
  Bilder als `![Name](pfad)`, andere Dateien als Link; in der Live-Ansicht zeigt eine Linie, wo es landet
- Scrollleisten im Stil des gewählten Designs
- **Markdown-Hilfe** (Knopf „Hilfe“ rechts in der Toolbar): alle Funktionen mit Beispiel, Vorschau und
  Zusatzmöglichkeiten (z. B. Tabellen-Ausrichtung, einklappbare Hinweis-Boxen, Diagrammarten), durchsuchbar;
  jedes Beispiel lässt sich kopieren oder direkt in die Notiz einfügen
- Tabellen: Spaltenausrichtung per `:---` / `:---:` / `---:` und Zebrastreifen wie auf GitHub
- `~~Text~~` wird beim Bearbeiten nicht durchgestrichen dargestellt, erst in Lesen/Live
- Hell- und Dunkelmodus, Fokus-Modus, mobile Ansicht
- Konflikterkennung: Wurde eine Datei auf dem Server geändert, wirst du gefragt, statt dass sie überschrieben wird
- Löschen verschiebt Dateien in den versteckten Ordner `.trash` (wiederherstellbar)
- **Benutzer & Rollen:** Administrator, Bearbeiter, Leser – mit Benutzerverwaltung im Browser
- **Passkeys:** Anmeldung mit Fingerabdruck, Gesicht, PIN oder Sicherheitsschlüssel, auf Wunsch ganz ohne Passwort
- **Zwei-Faktor-Anmeldung** per Authenticator-App oder Passkey, Pflicht für Administratoren oder für alle (abschaltbar, aber nicht empfohlen)
- **Login per Passwort und/oder OIDC/SSO** (Authentik, Keycloak, Authelia, Zitadel, Pocket ID, Entra ID, Google …),
  in der App oder per Umgebungsvariablen einstellbar
- Git-Versionen tragen den echten Autor (Name + E-Mail des Benutzers)

## Installation mit Docker (empfohlen)

Du brauchst nur die Datei [`docker-compose.yml`](docker-compose.yml). Sie verwendet das fertige Image `ghcr.io/philw95/md-notes:latest`, also immer die zuletzt
veröffentlichte Version. Das Image gibt es für Intel/AMD und ARM (z. B. Raspberry Pi).

**1. Ordner anlegen und Datei herunterladen**

```bash
mkdir -p md-notes && cd md-notes
```

```bash
curl -fsSLO https://raw.githubusercontent.com/philw95/md-notes/main/docker-compose.yml
```

Wenn du möchtest, passe darin Port und Ordner an. Das meiste andere stellst du später in der App ein.

**2. SECRET_KEY erzeugen** (landet in der Datei `.env`)

```bash
grep -qs '^SECRET_KEY=.' .env || echo "SECRET_KEY=$(openssl rand -base64 60 | tr -d '\n')" >> .env
chmod 600 .env
```

Leg den Schlüssel zusätzlich in deinen Passwortmanager (mehr dazu: [Geheimer Schlüssel](#geheimer-schlüssel-secret_key)).

**3. Starten**

```bash
docker compose up -d
```

Danach ist der Editor unter `http://<server>:3000` erreichbar. Beim ersten Aufruf legst du den
**ersten Administrator** an (oder meldest dich direkt per SSO an – wer zuerst kommt, wird Admin,
außer `OIDC_ADMIN_GROUP` ist gesetzt: dann nur Mitglieder dieser Gruppe).

Alles liegt neben der `docker-compose.yml`:

| Pfad | Inhalt |
| ---- | ------ |
| `./notes` | deine Notizen als `.md`-Dateien, Bilder und die Git-Historie |
| `./data` | Benutzer (`users.json`), Sitzungen (`sessions.json`) und Einstellungen aus der App (`settings.json`) |
| `.env` | der geheime Schlüssel |

Hinweis zu Dateirechten: Der Container passt beim Start die Besitzrechte von `/notes` und `/data` an und
läuft danach als `PUID`/`PGID` (Standard `1000:1000`). Sollen die Dateien einem anderen Benutzer auf dem Host gehören,
trag dessen IDs ein (`id -u` und `id -g`). Mit `FIX_PERMISSIONS=false` wird nichts automatisch geändert.

### Aktualisieren

Im Ordner mit der `docker-compose.yml`. Notizen, Benutzer und Einstellungen bleiben erhalten:

```bash
docker compose pull && docker compose up -d
```

Willst du selbst entscheiden, wann eine neue Version installiert wird, trag in der `docker-compose.yml` statt `latest` eine feste Version ein,
z. B. `ghcr.io/philw95/md-notes:1.0.2`. Alle Versionen stehen unter [Releases](https://github.com/philw95/md-notes/releases),
und was sich geändert hat, steht im [Changelog](CHANGELOG.md) (auf Englisch).

**Hast du das Image bisher selbst gebaut?** Dann ersetze in deiner `docker-compose.yml` die Zeile `build: .` durch `image: ghcr.io/philw95/md-notes:latest` und führe
den Befehl oben aus.

### Image selbst bauen

Nur nötig, wenn du den Quelltext ändern willst:

```bash
git clone https://github.com/philw95/md-notes.git && cd md-notes
```

In der `docker-compose.yml` löschst du die Zeile `image: …` und aktivierst `build: .`. Den Schlüssel erzeugst du wie in Schritt 2, danach:

```bash
docker compose up -d --build
```

## Installation ohne Docker

Benötigt Node.js ab Version 18.

```bash
git clone https://github.com/philw95/md-notes.git && cd md-notes
npm ci --omit=dev        # einmalig: installiert ws und Yjs (für das Live-Bearbeiten)
SECRET_KEY=<dein Schlüssel> NOTES_DIR=/pfad/zu/notizen DATA_DIR=/pfad/zu/daten node server.js
```

Für den Dauerbetrieb z. B. als systemd-Dienst (`/etc/systemd/system/mdnotes.service`):

```ini
[Unit]
Description=MD Notes
After=network.target

[Service]
WorkingDirectory=/opt/md-notes
ExecStart=/usr/bin/node server.js
# enthält die Zeile SECRET_KEY=…  (chmod 600 /etc/mdnotes.env)
EnvironmentFile=/etc/mdnotes.env
Environment=PORT=3000 NOTES_DIR=/srv/notes DATA_DIR=/srv/mdnotes-data BASE_URL=https://notes.example.com
Restart=always
User=www-data

[Install]
WantedBy=multi-user.target
```

## Einstellungen

**Notwendig ist nur `SECRET_KEY`.** Alles andere hat einen Standardwert, und das meiste stellst du als Administrator bequem in der App ein
(Benutzermenü unten links).

Woher ein Wert kommt, entscheidet sich in dieser Reihenfolge:

1. **Umgebungsvariable** – hat immer Vorrang
2. **`settings.json`** im Daten-Ordner – dort speichert die App ihre Einstellungen
3. **Standardwert**

> **Variablen gewinnen immer, auch wenn du sie erst später anlegst.** Setzt du eine Variable für einen Wert, der schon in der App eingestellt
> ist, gilt ab dem nächsten Start die Variable, und die App zeigt den Wert nur noch an. Der Wert aus der App bleibt gespeichert und gilt wieder,
> sobald du die Variable entfernst. Eine leere Variable zählt als nicht gesetzt.

### Notwendig

| Variable | Bedeutung | Einstellbar über |
| -------- | --------- | ---------------- |
| `SECRET_KEY` | Schlüssel, der die 2FA-Schlüssel und das in der App gespeicherte SSO-Secret verschlüsselt. Erzeugen mit `openssl rand -base64 60 \| tr -d '\n'`. Entbehrlich nur, wenn ausschließlich SSO erlaubt ist (`LOGIN_METHODS=sso`) | nur Variable (oder `SECRET_KEY_FILE`) |

### Nur als Umgebungsvariable

Diese Werte zeigt die App nie an. Sie gehören auch nicht in die `settings.json`.

| Variable | Standard | Bedeutung |
| -------- | -------- | --------- |
| `SECRET_KEY_OLD` | *(leer)* | Bisheriger Schlüssel, nur während eines Schlüsselwechsels |
| `SECRET_KEY_FILE` / `SECRET_KEY_OLD_FILE` | *(leer)* | Alternative für Docker Secrets: Datei, in der der Schlüssel steht |
| `ADMIN_USER` / `ADMIN_PASS` | *(leer)* | Legt beim ersten Start einen Administrator an |

Nur im Docker-Container, in der App sichtbar, aber nicht änderbar:

| Variable | Standard | Bedeutung |
| -------- | -------- | --------- |
| `PUID` / `PGID` | `1000` / `1000` | Benutzer und Gruppe, denen die Dateien auf dem Host gehören |
| `FIX_PERMISSIONS` | `true` | `false`: Besitzrechte beim Start nicht anpassen |

### Nur als Umgebungsvariable oder in der settings.json

Die App zeigt diese Werte an, ändern lassen sie sich dort nicht. Sie gelten nach einem Neustart.

| Variable | In `settings.json` | Standard | Bedeutung |
| -------- | ------------------ | -------- | --------- |
| `PORT` | `port` | `3000` | Port des Webservers |
| `HOST` | `host` | `0.0.0.0` | Adresse, auf der gelauscht wird |
| `NOTES_DIR` | `notesDir` | `./notes` | Ordner mit den Markdown-Dateien |
| `DATA_DIR` | `dataDir` | `./data` | Ordner für Benutzer, Sitzungen und Einstellungen |

- **Mit Docker** sind `NOTES_DIR` und `DATA_DIR` im Image fest auf `/notes` und `/data` gesetzt, Einträge in der `settings.json` haben dort also keine
  Wirkung. Andere Ordner bindest du über `volumes` ein, einen anderen Port über `ports`.
- **`dataDir`** verlegt alle Daten außer der `settings.json` selbst, die bleibt im ursprünglichen Ordner. Verschieb die Dateien vorher von Hand. Fehlt am
  neuen Ort die `users.json`, startet MD Notes nicht.
- In der `settings.json` müssen Ordner als vollständiger Pfad stehen, z. B. `/srv/notes`.

### Auch in der App änderbar

Solange die Variable **nicht gesetzt** ist, änderst du diese Werte in der App, und sie gelten sofort. Ist sie gesetzt, zeigt die App den Wert nur an.

| Variable | In `settings.json` | Standard | Bedeutung | In der App unter |
| -------- | ------------------ | -------- | --------- | ---------------- |
| `BASE_URL` | `baseUrl` | *(automatisch)* | Öffentliche Adresse, z. B. `https://notes.example.com` – nötig für OIDC/SSO, empfohlen für Passkeys | Server |
| `COOKIE_SECURE` | `cookieSecure` | `auto` | Anmelde-Cookie nur über HTTPS senden. `auto` erkennt das pro Aufruf (auch hinter Reverse-Proxy über `X-Forwarded-Proto`). `true` nur, wenn die Seite ausschließlich per https:// aufgerufen wird. `false` nie zusammen mit HTTPS benutzen, das Cookie würde sonst auch unverschlüsselt gesendet | Server |
| `TRUST_PROXY` | `trustProxy` | `false` | Ob `X-Forwarded-For` für die Login-Bremse gilt. `true` hinter einem Reverse-Proxy, wenn der Port nur über ihn erreichbar ist. `auto` glaubt allen Absendern im eigenen Netz | Server |
| `REQUIRE_2FA` | `require2fa` | `admin` | Für wen die Zwei-Faktor-Anmeldung Pflicht ist: `admin` nur für Administratoren, `all` für alle, `false` für niemanden – ⚠️ **nicht empfohlen**, siehe [Zwei-Faktor-Anmeldung](#zwei-faktor-anmeldung) | Anmeldung |
| `SESSION_DAYS` | `sessionDays` | `30` | Wie viele Tage man angemeldet bleibt | Anmeldung |
| `TOTP_ISSUER` | `totpIssuer` | `MD Notes` | Name, unter dem das Konto in der Authenticator-App und beim Passkey erscheint | Anmeldung |
| `SERVER_LANG` | `serverLang` | `en` | Sprache für das Log und die automatischen Git-Versionen: `en` oder `de`. Wirkt nicht auf die Oberfläche, siehe [Sprache](#sprache) | Server |
| `VIDEO_EMBEDS` | `videoEmbeds` | `youtube,vimeo` | Woher [Videos](#videos) in Notizen kommen dürfen: `youtube`, `vimeo` und die Namen von PeerTube-Servern, z. B. `youtube,video.example.org`, oder `off` | Server |
| `TRASH_DAYS` | `trashDays` | `0` | Nach wie vielen Tagen etwas im Papierkorb endgültig gelöscht wird, `0` = nie. Gilt auch für private Notizen aller Benutzer und für das, was schon im Papierkorb liegt. Ältere Versionen bleiben in der Git-Historie | Server |
| `LOGIN_METHODS` | `loginMethods` | `password,passkey,sso` | [Erlaubte Anmeldewege](#erlaubte-anmeldewege-login_methods), z. B. `sso` oder `passkey` | Anmeldung |
| `OIDC_…` | `oidc` | *(leer)* | Zugang zum SSO-Anbieter, siehe [Login per OIDC / SSO](#login-per-oidc--sso). Hier sperrt schon **eine** gesetzte Variable alle Felder | SSO |
| `GIT` | `git.mode` | `auto` | `auto`: Git nutzen, wenn installiert · `on` · `off` | Versionierung (Git) |
| `GIT_DELAY` | `git.delay` | `60` | Sekunden ohne Änderung bis zum automatischen Commit | Versionierung (Git) |
| `GIT_PUSH` | `git.push` | `false` | `true`: nach jedem Commit `git push` ausführen | Versionierung (Git) |
| `GIT_PRIVATE` | `git.private` | `true` | `false`: private Notizen nicht in Git versionieren (empfohlen bei `GIT_PUSH`) | Versionierung (Git) |
| `GIT_NAME` / `GIT_EMAIL` | `git.name` / `git.email` | `MD Notes` / `mdnotes@localhost` | Autor der automatischen Commits | Versionierung (Git) |

### Die settings.json von Hand bearbeiten

Sie liegt im Daten-Ordner (`./data/settings.json`, im Container `/data/settings.json`) und enthält nur Werte, die schon einmal geändert wurden, zum Beispiel:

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

Änderungen von Hand gelten nach einem Neustart. Ist die Datei kein gültiges JSON, startet MD Notes nicht und nennt den Grund im Log. Das SSO-Secret steht darin
verschlüsselt (`oidc.secret`) und lässt sich nur in der App oder über `OIDC_CLIENT_SECRET` ändern.

### Hinter einem Reverse-Proxy

Wenn der Editor aus dem Internet erreichbar ist, setz ihn hinter einen Reverse-Proxy mit HTTPS
(z. B. Caddy, Traefik, Nginx Proxy Manager). Dann stellst du unter *Server* (oder per Variable) zwei Dinge ein:

- **Öffentliche Adresse** (`BASE_URL`): die Adresse, unter der man MD Notes im Browser öffnet.
- **Reverse-Proxy meldet die Adresse der Besucher** (`TRUST_PROXY=true`): Sonst zählen für die Login-Sperre alle Besucher als eine Adresse. Öffne den
  Port dann nur für den Proxy, z. B. mit `"127.0.0.1:3000:3000"`, wenn er auf demselben Server läuft. Sonst könnte jemand am Proxy vorbei eine
  falsche Adresse angeben und die Sperre umgehen.

Beispiel mit Caddy:

```
notes.example.com {
    reverse_proxy localhost:3000
}
```

## Sprache

MD Notes gibt es auf Deutsch und Englisch.

- **Automatisch:** Die Oberfläche nimmt die Sprache deines Browsers. Ist es weder Deutsch noch Englisch, gilt Englisch. Das betrifft auch die Login-Seite und alle Meldungen.
- **Selbst wählen:** *Mein Konto → Sprache*. Die Auswahl steht in deinem Konto und gilt auf allen Geräten.
- **Server:** Log, Meldungen beim Start und die automatischen Git-Versionen sind für alle gleich und standardmäßig auf Englisch. Auf Deutsch stellst du sie mit `SERVER_LANG=de` oder unter *Server* um.

Notizen werden nie übersetzt. Die Start-Notiz entsteht in der Sprache der Person, die die App als Erste öffnet.

## Sicherheit

- **Anmeldung:** Passwörter mit scrypt (16 MB, 5 Durchgänge, wie von OWASP empfohlen), Sitzungen über HttpOnly-Cookies (SameSite=Lax, über HTTPS mit `Secure`).
  Nach 5 Fehlversuchen wird je Benutzername und Adresse zunehmend länger gesperrt (bis 15 Minuten) – auch wenn
  viele Versuche gleichzeitig kommen. Ein Browser, mit dem du dich schon einmal vollständig angemeldet hast, zählt für sich:
  Fremde können dich mit falschen Passwörtern also nicht aus deinem Konto aussperren.
  Weiterleitungen nach dem Login gehen nur auf Seiten dieser App.
- **Zweiter Faktor:** Pflicht für Administratoren, mit `REQUIRE_2FA=all` für alle. Mit `REQUIRE_2FA=false` entfällt die Pflicht ganz, davon raten wir ab
  (siehe [Zwei-Faktor-Anmeldung](#zwei-faktor-anmeldung)). Jeder Code gilt nur einmal, falsche Codes werden je Konto gebremst –
  auch über viele Adressen hinweg. Wiederherstellungscodes sind nur als Hash gespeichert, die 2FA-Schlüssel verschlüsselt.
  Mehr dazu: [Geheimer Schlüssel](#geheimer-schlüssel-secret_key).
- **Passkeys:** Der Server speichert nur den öffentlichen Schlüssel. Jede Anmeldung verlangt die Bestätigung am Gerät (Fingerabdruck,
  Gesicht oder PIN), gilt nur für die eigene Adresse und nur einmal. Änderungen an Passkeys, 2FA oder Passwort brauchen immer eine
  frische Bestätigung – eine gestohlene Sitzung reicht dafür nicht.
- **Verwaltung:** Benutzer und Einstellungen ändern Administratoren nur kurz nach einer Anmeldung. Sind seitdem 10 Minuten vergangen, fragt die App nach
  Passwort und zweitem Schritt, Passkey oder einer erneuten SSO-Anmeldung. Die Bestätigung gilt wieder 10 Minuten.
- **Anfragen:** Schreibende Anfragen brauchen eine eigene Kopfzeile (Schutz gegen CSRF), Live-Verbindungen nur von der
  eigenen Seite. Die App lässt sich nicht in fremde Seiten einbetten (Clickjacking). Interne Fehler zeigen keine Serverpfade.
- **Rechte:** Leser können nichts ändern – auch nicht über die Live-Verbindung. Wird jemandem das Schreibrecht entzogen,
  er deaktiviert oder gelöscht, wirkt das auch auf schon offene Live-Verbindungen innerhalb weniger Sekunden.
  Den angezeigten Namen beim gemeinsamen Bearbeiten legt der Server fest. Niemand kann sich selbst so nennen wie ein anderes
  Konto (Administratoren dürfen gleiche Namen vergeben, falls zwei Personen wirklich gleich heißen).
- **Dateien:** Pfade werden streng geprüft (kein `..`, keine versteckten Ordner wie `.git`, fremde private Bereiche
  „gibt es nicht“). Über die Notiz-Schnittstelle lassen sich nur `.md`-Dateien schreiben, beim Umbenennen bleibt die
  Dateiendung. Hochgeladene Dateien werden am Inhalt geprüft und so ausgeliefert, dass darin nichts ausgeführt wird.
- **Verlauf:** Wird eine private Notiz für alle freigegeben, sehen andere nur den Verlauf ab der Freigabe.
- **Stabilität:** Auch sehr große oder absichtlich ungewöhnlich aufgebaute Notizen bremsen den Server nicht aus. Ungültige Adressen oder kaputte Live-Nachrichten beenden nur die jeweilige Verbindung, nie den Server.
- **Inhalte:** HTML in Notizen wird bereinigt (DOMPurify). Skripte, Formulare, `<style>`, eingebettete Seiten,
  über die ganze Seite gelegte Elemente und IDs der App sind in Notizen nicht möglich. Als zweite Schutzschicht führt der Browser
  nur Skripte dieser App aus (Content Security Policy). Verändert ein vorgeschalteter Dienst die Seite, z. B. Cloudflare
  „Rocket Loader“, schalte diese Funktion dort ab.
- **Videos:** Der Player gehört nicht zur Notiz. Die App prüft die Adresse, übernimmt daraus nur die ID des Videos und die Startzeit und setzt
  die Adresse des Players selbst zusammen. Der Browser darf nur die Player der erlaubten Plattformen und PeerTube-Server laden, und zwar so eingesperrt, dass sie
  weder an Notizen noch an die Sitzung kommen und die Seite nicht austauschen können. Er schließt sich, sobald jemand in ein Passwortfeld geht.
- **SSO:** Bestehende Konten werden nur über einen Einmal-Link verknüpft oder über eine E-Mail-Adresse, die ein Administrator eingetragen hat
  (nicht über eine selbst eingetragene oder vom Anbieter nicht bestätigte). Kann man seine Adresse beim Anbieter selbst ändern, schalte die
  Verknüpfung per E-Mail aus (`OIDC_LINK_EMAIL=false`). SSO-Konten können sich nicht selbst ein Passwort geben,
  das kann nur ein Administrator. Sperrst du jemanden beim Anbieter, bleibt seine offene Sitzung in MD Notes noch gültig (höchstens
  `SESSION_DAYS` nach der Anmeldung). Damit es sofort wirkt, deaktiviere ihn zusätzlich in der Benutzerverwaltung.
- **Ersteinrichtung:** Solange es keinen Benutzer gibt, kann der erste Besucher den Administrator anlegen. Darum
  `ADMIN_USER`/`ADMIN_PASS` setzen oder die Einrichtung direkt nach dem Start erledigen, bevor die Seite öffentlich ist.
  Ist `users.json` beschädigt oder nicht lesbar, startet der Server nicht, statt die Einrichtung erneut zu öffnen.

## Private Notizen

Jeder Benutzer hat oben im Dateibaum einen Bereich **🔒 Privat**. Notizen, Ordner und Bilder darin sieht **nur dieser Benutzer** –
keine anderen Benutzer, auch keine Administratoren. Das prüft der Server bei jeder Anfrage: Dateibaum, Öffnen, Speichern, Suche,
Tags, Startseite, Rückverweise, Versionen, Papierkorb, Bilder, ZIP-Download und gemeinsames Bearbeiten. Für andere existieren
private Notizen schlicht nicht (Antwort „nicht gefunden“).

- Bevor etwas im Bereich „Privat“ landet (neu anlegen, verschieben, hochladen, Bild einfügen, wiederherstellen), erklärt
  ein **Hinweis**, dass private Notizen nicht verschlüsselt und – je nach Server-Einstellung – versioniert sind. Er erscheint
  jedes Mal, bis man ihn per Checkbox abschaltet; unter „Mein Konto“ lässt er sich wieder einschalten.
- Bilder, die in eine private Notiz eingefügt werden, landen in `Privat/attachments/` und bleiben damit ebenfalls privat.
- Neue private Notiz: Rechtsklick auf „Privat“ → „Neue Notiz hier“ (oder Unterordner, Upload, ZIP)
- Vorhandene Notiz/Ordner privat machen: Rechtsklick → **„In ‚Privat‘ verschieben“**; zurück mit **„Für alle freigeben“**.
  Haben andere die Notiz gerade offen, werden sie getrennt und sehen einen Hinweis – ohne den privaten Speicherort.
- Gespeichert wird weiterhin als normale `.md`-Datei, und zwar unter `.private/<Benutzer-ID>/` im Notizen-Ordner.

**Bitte beachten:** Die Dateien sind nicht verschlüsselt. Wer direkten Zugriff auf den Server bzw. den Notizen-Ordner hat
(z. B. per SSH oder Docker-Volume), kann sie lesen. Private Notizen werden mitversioniert; Commit-Nachrichten enthalten dabei
keine privaten Dateinamen („Automatic: a private note“). Ist **`GIT_PUSH`** aktiv, würden sie mit ins entfernte
Repository übertragen – dann am besten **`GIT_PRIVATE=off`** setzen oder in der App *Private Notizen mitversionieren* ausschalten, damit sie gar nicht in Git landen.
Tu das, **bevor** du die Übertragung einschaltest: Ein Push überträgt immer den ganzen Verlauf, also auch ältere Versionen privater Notizen.
Wird ein Benutzer **gelöscht**, werden seine privaten Notizen endgültig mitgelöscht (samt privaten Papierkorb-Einträgen);
ein nur **deaktivierter** Benutzer behält sie. Ältere Versionen bleiben allerdings im Git-Verlauf erhalten, solange private
Notizen versioniert werden – wer das nicht möchte, setzt `GIT_PRIVATE=off`.

Dateien und Ordner, die mit einem Punkt beginnen (`.git`, `.trash`, `.gitignore` …), sind über die Oberfläche und die API
grundsätzlich nicht abrufbar.

## Benutzer und Rollen

| Rolle          | Darf                                                         |
| -------------- | ------------------------------------------------------------ |
| Administrator  | alles, inklusive Benutzerverwaltung                          |
| Bearbeiter     | Notizen, Ordner und Bilder anlegen, ändern, löschen, Versionen wiederherstellen |
| Leser          | nur lesen, suchen, Versionen ansehen, herunterladen          |

Die Benutzerverwaltung öffnest du unten links über deinen Namen → **Benutzer**. Dort kannst du
Benutzer anlegen, Rollen ändern, Passwörter zurücksetzen, Konten deaktivieren oder löschen.
Jeder Benutzer kann unter **Mein Konto** Namen, E-Mail, Passwort, Sprache, Zwei-Faktor-Anmeldung und Passkeys ändern.
Jede E-Mail-Adresse kann nur zu einem Konto gehören.

### Zwei-Faktor-Anmeldung

Wer sich mit Benutzername und Passwort anmeldet, bestätigt die Anmeldung in einem zweiten Schritt: mit einem 6-stelligen Code aus
einer Authenticator-App (TOTP – z. B. Aegis, 2FAS, Google/Microsoft Authenticator oder ein Passwortmanager) **oder** mit einem
[Passkey](#passkeys).

- **Pflicht für Administratoren.** Für Bearbeiter und Leser ist sie freiwillig, sie schalten sie unter *Mein Konto* ein.
  Unter *Anmeldung* oder mit **`REQUIRE_2FA=all`** wird sie für alle Pflicht.
- **SSO** ist davon nicht betroffen, dort ist der Anbieter für den zweiten Faktor zuständig.

> [!WARNING]
> **Die 2FA-Pflicht für Administratoren abzuschalten ist nicht empfohlen!**
>
> Mit **`REQUIRE_2FA=false`** oder in der App unter *Anmeldung → Zwei-Faktor-Anmeldung → Niemanden* ist die 2FA für niemanden mehr
> Pflicht, auch nicht für Administratoren. **Wir raten davon ab.** Ein erratenes, wiederverwendetes oder gestohlenes Passwort reicht dann für den vollen
> Zugriff: alle gemeinsamen Notizen, alle Benutzer, alle Einstellungen. Vertretbar ist das höchstens zum Testen oder in einem Netz, in das niemand
> sonst hineinkommt – nie, wenn MD Notes aus dem Internet erreichbar ist.
>
> Stört nur das Eintippen der Codes, nimm lieber einen [Passkey](#passkeys): Er ist bequemer und trotzdem sicher.

Beim Abschalten bleiben bereits eingerichtete Zwei-Faktor-Anmeldungen aktiv. Wer seine nicht mehr will, entfernt sie danach unter *Mein Konto*. Solange die
Pflicht abgeschaltet ist, steht bei jedem Start eine Warnung im Log.

Wird die 2FA für jemanden zur Pflicht (neue Rolle oder `REQUIRE_2FA=all`), der bisher nur sein Passwort benutzt, muss er sich neu
anmelden und richtet sie dabei ein.

- **Einrichten:** Ist sie Pflicht, passiert das bei der nächsten Anmeldung, auch gleich beim Anlegen des ersten Administrators. Vorher kommt man nicht in die App. Sonst unter *Mein Konto*.
  Der QR-Code entsteht im Browser, der Schlüssel geht an keinen fremden Dienst.
- **Wiederherstellungscodes:** Beim Einrichten gibt es 10 Codes für den Notfall. Sie ersetzen den zweiten Schritt, jeder gilt einmal.
  Neue erzeugst du unter *Mein Konto*, die alten sind dann ungültig.
- **Neues Handy:** *Mein Konto → Neues Gerät einrichten* (Passwort und bisheriger Code, Wiederherstellungscode oder Passkey nötig).
- **Handy und Codes verloren:** Ein Administrator setzt die 2FA zurück (*Benutzer → ⋯ → 2FA zurücksetzen*). Dabei werden
  auch die Passkeys entfernt.
- **Einziger Administrator ausgesperrt:** Wer Zugriff auf den Server hat, legt im Daten-Ordner die Datei `reset-2fa` mit dem
  Benutzernamen an. Beim nächsten Anmeldeversuch werden 2FA und Passkeys entfernt und die Datei gelöscht:

  ```bash
  docker exec mdnotes sh -c 'echo BENUTZERNAME > /data/reset-2fa'
  ```

  Hat das Konto kein Passwort, schreib ein neues dahinter und ändere es nach der Anmeldung:

  ```bash
  docker exec mdnotes sh -c 'echo "BENUTZERNAME neues-passwort" > /data/reset-2fa'
  ```
- **Uhrzeit:** Die Codes hängen von der Uhrzeit ab. Server und Handy müssen auf etwa 30 Sekunden genau gehen.

### Passkeys

Ein Passkey meldet dich mit Fingerabdruck, Gesicht, PIN oder Sicherheitsschlüssel an. Er funktioniert auf zwei Arten:

- **Ohne Passwort:** auf der Login-Seite *Mit Passkey anmelden*. Benutzername, Passwort und Code entfallen.
- **Als zweiter Schritt** nach dem Passwort, anstelle des Codes aus der App.

Passkeys legst du unter *Mein Konto → Passkey hinzufügen* an, am besten auf zwei Geräten. Administratoren können bei der ersten
Anmeldung direkt einen Passkey statt der App einrichten.

- **Voraussetzung:** HTTPS und ein Domainname. Über `http://` oder eine IP-Adresse bieten Browser keine Passkeys an (Ausnahme:
  `http://localhost`). Trag sie unter *Server* als öffentliche Adresse ein (`BASE_URL`).
- **Feste Adresse:** Ein Passkey gilt nur für den Domainnamen, unter dem er angelegt wurde. Nach einem Umzug auf eine andere Domain
  müssen alle neue anlegen. Plane das ein, bevor jemand sein Passwort löscht.
- **Passwort löschen:** Wer einen Passkey hat, kann unter *Mein Konto* sein Passwort löschen und meldet sich dann **nur noch mit Passkey**
  an. Vorher erscheint eine Warnung, und der Passkey muss einmal funktionieren. Codes aus der App und Wiederherstellungscodes werden dabei
  ungültig. Mit dem Passkey lässt sich jederzeit wieder ein Passwort setzen.
- **Alle Passkeys verloren, kein Passwort:** *Benutzer → ⋯ → Zugang zurücksetzen* vergibt ein neues Passwort. Beim einzigen
  Administrator hilft die Datei `reset-2fa` (siehe oben).
- **Reine SSO-Konten** können keine Passkeys anlegen, sonst käme man nach einer Sperre beim Anbieter weiter hinein.

### Erlaubte Anmeldewege (LOGIN_METHODS)

Standardmäßig kann man sich mit Passwort, mit Passkey oder – falls eingerichtet – über SSO anmelden. Einschränken lässt sich das in der App unter
*Anmeldung* oder mit der Variable `LOGIN_METHODS`. Die Variable hat Vorrang, die Auswahl in der App ist dann gesperrt.

| `LOGIN_METHODS` | Bedeutung |
| --------------- | --------- |
| *(nicht gesetzt)* | alles: `password,passkey,sso` |
| `sso` | nur SSO |
| `passkey` | nur Passkeys, keine Passwörter |
| `passkey,sso` | Passkey oder SSO, keine Passwörter |
| `password,sso` | keine direkte Anmeldung mit Passkey. Als zweiter Schritt nach dem Passwort geht er weiter |

Wer auf einem Weg angemeldet ist, der nicht mehr erlaubt ist, wird abgemeldet. In der App lassen sich nur Wege abschalten, die du selbst gerade nicht
benutzt. So kommt danach sicher noch jemand hinein. Steht in der Variable ein Tippfehler, startet MD Notes nicht und nennt ihn im Log.

**Ohne Passwörter** (`passkey` oder `passkey,sso`):

- **Voraussetzung:** HTTPS und ein Domainname, siehe [Passkeys](#passkeys). Setze `BASE_URL`. Unter anderen Adressen kann sich niemand mit Passkey anmelden.
- **Wer noch keinen Passkey hat,** wählt auf der Login-Seite *Noch kein Passkey? Mit deinem Passwort einrichten*. Das Passwort (und der Code aus der App,
  falls eingerichtet) führt dann nur noch zum Einrichten des ersten Passkeys. Danach werden Passwort, Codes aus der App und Wiederherstellungscodes gelöscht.
- **Neue Benutzer** bekommen vom Administrator nur dafür ein Passwort.
- **Passkey verloren:** *Benutzer → ⋯ → Zugang zurücksetzen*. Beim einzigen Administrator hilft die Datei `reset-2fa` mit einem neuen Passwort
  (siehe [Zwei-Faktor-Anmeldung](#zwei-faktor-anmeldung)).

**Niemand kommt mehr hinein** (SSO-Anbieter ausgefallen, falsche Adresse): Erlaube auf dem Server wieder alles und starte neu. Dafür gibt es zwei Wege:

  1. In `data/settings.json` den Wert `"loginMethods"` ändern. Danach ist die Auswahl in der App weiter bedienbar:

     ```bash
     docker exec mdnotes sed -i 's/"loginMethods": "[^"]*"/"loginMethods": "password,passkey,sso"/' /data/settings.json
     ```

     ```bash
     docker restart mdnotes
     ```

  2. Die Umgebungsvariable `LOGIN_METHODS=password,passkey,sso` setzen. War `LOGIN_METHODS` schon als Variable gesetzt, hilft nur dieser Weg.

  Wer kein Passwort mehr hat, bekommt mit der Datei `reset-2fa` ein neues.

**`PASSWORD_LOGIN` ist veraltet.** Es funktioniert weiter, das Log weist aber bei jedem Start darauf hin. Aus `PASSWORD_LOGIN=false` wird `LOGIN_METHODS=sso`.
Sind beide gesetzt, gilt nur `LOGIN_METHODS`. Was in der App eingestellt war, wird automatisch übernommen.

### Geheimer Schlüssel (SECRET_KEY)

Mit dem `SECRET_KEY` werden verschlüsselt gespeichert (AES-256-GCM):

- die 2FA-Schlüssel der Benutzer (`data/users.json`)
- das in der App eingetragene Client-Secret für SSO (`data/settings.json`)

**Erzeugen:** Im Ordner mit der `docker-compose.yml` ausführen. Der Befehl schreibt den Schlüssel in die Datei `.env` und lässt einen vorhandenen unverändert:

```bash
grep -qs '^SECRET_KEY=.' .env || echo "SECRET_KEY=$(openssl rand -base64 60 | tr -d '\n')" >> .env
chmod 600 .env
```

In einer eigenen `docker-compose.yml` ergänzt du unter `environment`:

```yaml
      - SECRET_KEY=${SECRET_KEY}
```

**Aufbewahren:** Leg den Schlüssel zusätzlich in deinen Passwortmanager. Lösch die `.env` bei Updates nicht und sichere sie getrennt von `data/`.

**Wechseln:**

1. In der `.env` den bisherigen Schlüssel als `SECRET_KEY_OLD` und den neuen als `SECRET_KEY` eintragen.
2. In der `docker-compose.yml` die Zeile mit `SECRET_KEY_OLD` aktivieren und neu starten.
3. Steht im Log, dass die Daten neu verschlüsselt wurden, `SECRET_KEY_OLD` an beiden Stellen wieder entfernen.

**Verloren:**

1. Einen neuen Schlüssel erzeugen und neu starten. Codes aus der Authenticator-App gelten dann nicht mehr, Wiederherstellungscodes und Passkeys schon.
2. Die 2FA der betroffenen Benutzer zurücksetzen (Benutzerverwaltung oder Datei `reset-2fa`).
3. Das Client-Secret für SSO in der App neu eingeben.

## Login per OIDC / SSO

1. Beim Identity-Provider eine **OIDC-Anwendung** (Typ „vertraulich“ / „confidential“, Authorization Code) anlegen.
2. Als **Redirect-URI** eintragen: `https://notes.example.com/auth/oidc/callback` (also `BASE_URL` + `/auth/oidc/callback`).
3. Scopes: `openid profile email` – für Gruppen ggf. zusätzlich `groups` (dann `OIDC_SCOPES="openid profile email groups"`).
4. Die Daten eintragen – **in der App** oder als **Umgebungsvariablen**:

- **In der App:** als Administrator unten links über deinen Namen → **SSO**. Gilt sofort, ohne Neustart. Ob SSO genutzt werden darf, stellst du unter **Anmeldung** ein. Dort steht auch die
  Redirect-URI zum Kopieren, und *Verbindung testen* prüft, ob unter der Issuer-URL ein Anbieter antwortet. Gespeichert wird in
  `data/settings.json`, das Client-Secret verschlüsselt mit dem `SECRET_KEY`. Angezeigt wird es nie wieder.
- **Als Umgebungsvariablen:** Sobald eine der `OIDC_…`-Variablen aus der Tabelle gesetzt ist, gilt **nur noch die Umgebung**. Die App zeigt
  die Werte dann an, ändern lassen sie sich dort nicht. In der App gespeicherte Daten bleiben erhalten, werden aber nicht benutzt.

Teste die Anmeldung danach in einem privaten Fenster, solange du noch angemeldet bist.

**Nur noch SSO erlauben:** siehe [Erlaubte Anmeldewege](#erlaubte-anmeldewege-login_methods). In der App geht das erst, wenn du selbst mit den aktuellen SSO-Einstellungen als
Administrator angemeldet bist.

- **Bestehendes Konto mit SSO verknüpfen:** Ein Administrator wählt in der Benutzerverwaltung **⋯ → Einmal-Link erstellen** und schickt der Person den Link. Sie öffnet ihn, meldet
  sich per SSO an, und ab dann gehört ihr das Konto samt Rolle und privaten Notizen. Der Link gilt einmal und 7 Tage lang, ein neuer ersetzt ihn. Bei neuen Benutzern ohne Passwort
  erscheint er direkt nach dem Anlegen. Hat jemand per SSO schon ein eigenes Konto bekommen, muss das vorher gelöscht werden.
- **Über die E-Mail-Adresse verknüpfen:** Das geht auch ohne Link, wenn ein Administrator die Adresse eingetragen hat, die der Anbieter kennt und bestätigt (nicht unter *Mein Konto*).
  Dabei verlässt sich MD Notes darauf, dass der Anbieter Adressen wirklich prüft. Brauchst du das nicht, schalte es unter **SSO** oder mit `OIDC_LINK_EMAIL=false` aus. Authentik meldet
  Adressen seit Version 2025.10 standardmäßig als nicht bestätigt, dort klappt also nur der Einmal-Link. Ohne beides entsteht ein neues Konto.
  Hat ein anderes Konto die Adresse schon (z. B. weil dessen Benutzer sie eingetragen hat), bekommt das neue Konto keine E-Mail-Adresse. Ein Administrator kann das in der
  Benutzerverwaltung ändern.
- **Niemand kommt mehr hinein** (Anbieter ausgefallen, falsche SSO-Daten): Erlaube auf dem Server wieder die anderen Wege, siehe
  [Erlaubte Anmeldewege](#erlaubte-anmeldewege-login_methods).

| Variable              | Bedeutung                                                         |
| --------------------- | ----------------------------------------------------------------- |
| `OIDC_ISSUER`         | Issuer-URL (ohne `/.well-known/...`). Muss genau dem Issuer entsprechen, den der Anbieter in seiner OIDC-Beschreibung nennt |
| `OIDC_CLIENT_ID`      | Client-ID                                                          |
| `OIDC_CLIENT_SECRET`  | Client-Secret                                                      |
| `OIDC_NAME`           | Text auf dem Button, z. B. `Authentik` (Standard: `SSO`)           |
| `OIDC_SCOPES`         | Standard `openid profile email`                                    |
| `OIDC_USERNAME_CLAIM` | Claim für den Benutzernamen (Standard `preferred_username`)         |
| `OIDC_GROUPS_CLAIM`   | Claim mit den Gruppen (Standard `groups`, z. B. `realm_access.roles` bei Keycloak) |
| `OIDC_ADMIN_GROUP`    | Mitglieder dieser Gruppe werden Administrator (wird bei jedem Login abgeglichen). Ohne sie wird bei einer neuen Installation der erste SSO-Benutzer Administrator |
| `OIDC_ALLOWED_GROUPS` | Kommagetrennt: nur diese Gruppen dürfen sich anmelden              |
| `OIDC_DEFAULT_ROLE`   | Rolle für neue SSO-Benutzer: `editor` (Standard) oder `viewer`     |
| `OIDC_AUTO_CREATE`    | `false`: nur vom Admin angelegte Benutzer dürfen sich per SSO anmelden |
| `OIDC_LINK_EMAIL`     | `false`: bestehende Konten nicht über die E-Mail-Adresse verknüpfen, nur per Einmal-Link (Standard `true`) |
| `OIDC_AUTO_REDIRECT`  | `true`: Login-Seite überspringen und direkt zum SSO weiterleiten (`/login?local` zeigt sie trotzdem) |

Wie Konten zugeordnet werden: Beim ersten SSO-Login wird ein Benutzer angelegt. Ein bestehender wird verknüpft, wenn die
Person einen Einmal-Link benutzt oder ein Admin vorher einen Benutzer mit derselben, vom Provider bestätigten E-Mail angelegt hat.
Danach erkennt MD Notes die Person dauerhaft an ihrer Provider-ID, auch wenn sich Name oder E-Mail ändern.

Technisch: Authorization Code Flow mit PKCE; das ID-Token wird per JWKS-Signatur, Issuer, Audience,
Ablaufzeit und Nonce geprüft.

## Gemeinsames Live-Bearbeiten

Öffnen mehrere Personen dieselbe Notiz, sind sie automatisch live verbunden. Technisch läuft das über
[Yjs](https://yjs.dev) (konfliktfreies Zusammenführen gleichzeitiger Änderungen) und eine WebSocket-Verbindung
unter `/collab`.

- **Speichern** übernimmt der Server: kurz nach jeder Änderung landet der Text in der `.md`-Datei.
  Der Punkt auf der Diskette zeigt den Stand (orange = wird übertragen, grün = gespeichert, rot = offline).
- **Offline / Verbindungsabbruch:** Man kann weiterschreiben; alles wird nachgereicht, sobald die Verbindung wieder steht –
  auch nach einem Neustart des Servers. Die Seite muss so lange offen bleiben. Haben andere inzwischen etwas geschrieben, wird
  alles zusammengeführt. Haben zwei Personen dieselbe Zeile geändert, bleiben beide Fassungen untereinander stehen.
- **Änderungen von außen** (z. B. Texteditor, `git pull`) werden alle 2 Sekunden erkannt und bei allen
  eingespielt, ohne gleichzeitige Live-Änderungen an anderer Stelle zu verlieren.
- **Leser** sehen Änderungen live, können aber nichts ändern (wird auch auf dem Server geprüft).
- **Git:** Haben mehrere an einer Version mitgeschrieben, stehen die anderen als `Co-authored-by` im Commit.
- Funktionieren WebSockets nicht (z. B. falsch eingestellter Proxy), arbeitet MD Notes automatisch ohne Live-Bearbeiten weiter
  (Speichern pro Browser) und zeigt einen Hinweis.

**Reverse-Proxy:** Caddy und Traefik leiten WebSockets automatisch weiter. Bei **Nginx** braucht der `location`-Block:

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;   # sonst zählen alle Besucher als eine Adresse
    proxy_read_timeout 1h;
}
```

Beim **Nginx Proxy Manager** reicht der Schalter „Websockets Support“.

## Versionierung im Detail

**Einstellen** können Administratoren die Versionierung in der App (unten links über den Namen → **Versionierung (Git)**) oder über die
Umgebungsvariablen `GIT`, `GIT_DELAY`, `GIT_PUSH`, `GIT_PRIVATE`, `GIT_NAME` und `GIT_EMAIL`. Änderungen in der App gelten sofort. Ist eine
Variable gesetzt, gilt sie, und die App zeigt diesen einen Wert nur an. Beim Ausschalten bleiben vorhandene Versionen erhalten.

- Ist der Notizen-Ordner noch kein Git-Repository, wird beim ersten Start automatisch eines angelegt
  (inklusive `.gitignore`, die den Papierkorb `.trash` ausschließt). Ein bestehendes Repository wird einfach weiterbenutzt.
- Ohne Docker muss `git` auf dem Server installiert sein (`apt install git`), sonst läuft der Editor ohne Versionierung.
- **Backup auf GitHub/Gitea/GitLab:** Im Notizen-Ordner einmal `git remote add origin <url>` und
  `git push -u origin HEAD` ausführen (mit SSH-Key oder Token), dann in der App
  *Übertragung* einschalten oder `GIT_PUSH=true` setzen. *Übertragung testen* prüft Verbindung und Rechte, ohne etwas zu übertragen.
  Im Docker-Container braucht der Benutzer `node` dafür Zugriff auf den Schlüssel, z. B. per zusätzlichem Volume
  `- ~/.ssh:/home/node/.ssh:ro`.
- Jede Version trägt den Benutzer als Autor. Arbeiten zwei Personen gleichzeitig, werden ihre Änderungen
  getrennt gespeichert, damit jede Version eindeutig einer Person zugeordnet ist.
- „Wiederherstellen“ setzt den Inhalt in den Editor ein und speichert ihn als neue Version. Nichts geht verloren,
  und `Strg+Z` macht es sofort rückgängig.

## Hinweis-Boxen und Fußnoten

```markdown
> [!NOTE]
> Normaler Hinweis.

> [!WARNING] Eigener Titel
> Warnung mit eigenem Titel.

> [!TIP]- Zugeklappt
> Mit `-` startet die Box zugeklappt, mit `+` aufgeklappt (aber einklappbar).

Ein Satz mit Fußnote[^1].

[^1]: Die Erklärung zur Fußnote.
```

Typen: `NOTE`, `INFO`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`, `DANGER`, `SUCCESS`, `QUESTION`, `EXAMPLE`, `QUOTE`, `BUG`, `ABSTRACT`, `TODO`.
Beides funktioniert genauso auf GitHub bzw. in Obsidian.

## Diagramme (Mermaid)

Ein Codeblock mit der Sprache `mermaid` wird als Diagramm gezeichnet – Vorlagen gibt es über den Diagramm-Button in der Toolbar:

````markdown
```mermaid
flowchart LR
  A[Idee] --> B{Gut?}
  B -->|Ja| C[Umsetzen]
  B -->|Nein| D[Verwerfen]
```
````

Die Bibliothek (ca. 1 MB komprimiert) liegt lokal im Projekt und wird nur geladen, wenn eine Notiz ein Diagramm enthält.
Danach bleibt sie im Browser-Cache. Fehler in der Diagramm-Syntax werden direkt mit Zeilenangabe angezeigt.
Formeln (`$$ … $$`) werden innerhalb von Diagrammen nicht gesetzt, sondern erscheinen dort als Text.
Syntax-Referenz: https://mermaid.js.org/intro/

## Videos

```markdown
![Titel](https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=1m30s)
![Titel](https://vimeo.com/1084537#t=90s)
![Titel](https://video.example.org/w/kkGMgK9ZtnKfYAgnEtQxbv?start=1m30s)
```

Geschrieben wie ein Bild, so wie in Obsidian. Die Notiz zeigt einen Link mit Play-Zeichen, per Rechtsklick lässt sich das Video auch
direkt auf der Plattform öffnen. Erst wenn jemand auf den Link klickt, wird das Video geladen,
bei YouTube über die Variante mit weniger Cookies (`youtube-nocookie.com`), bei Vimeo mit „Do not track“ und bei PeerTube ohne
Peer-to-Peer (Zuschauer sähen sonst gegenseitig ihre IP-Adressen). Es läuft in einem kleinen Fenster, das offen
bleibt, während du schreibst oder eine andere Notiz öffnest.

Nach dem Klick erfährt die Plattform die IP-Adresse des Besuchers, um welches Video es geht und die Adresse deines Servers (ohne den Namen der Notiz,
YouTube verlangt das). Willst du das nicht, schalte Videos unter *Server* oder mit `VIDEO_EMBEDS=off` aus. Notizen zeigen dann einen normalen Link.
Schon geöffnete Seiten bemerken die Änderung nach dem Neuladen.

**PeerTube:** Jeder kann einen Server betreiben. Darum trägt ein Administrator die Server ein, deren Videos abgespielt werden dürfen, unter *Server*
oder als `VIDEO_EMBEDS=youtube,vimeo,video.example.org`. Trage nur Server ein, denen du vertraust: Wer einen betreibt, bestimmt, was im Player erscheint.
Videos von allen anderen erscheinen als normaler Link. Administratoren sehen dahinter einen Hinweis, der zur Einstellung führt.

## Vorlagen

Vorlagen sind normale Notizen in einem Ordner namens `Vorlagen` (oder `Templates`). Im Hauptordner können sie alle benutzen, in *Privat* nur du.
Am einfachsten legst du eine so an: Rechtsklick auf eine Notiz → *Als Vorlage speichern*. Sobald es eine gibt, hat das Fenster für eine neue Notiz
ein Menü *Vorlage*.

Diese Platzhalter werden beim Anlegen ausgefüllt:

| Platzhalter | Wird zu |
| ----------- | ------- |
| `{{title}}` | Name der neuen Notiz |
| `{{date}}` | Datum, z. B. `2026-12-29` |
| `{{time}}` | Uhrzeit, z. B. `08:05` |
| `{{user}}` | dein Anzeigename |
| `{{date:DD.MM.YYYY}}` | Datum im eigenen Format: `YYYY` `YY` · `MMMM` `MMM` `MM` `M` · `dddd` `ddd` (Wochentag) `DD` `D` · `WW` `W` (Kalenderwoche) · `HH` `H` `mm` `m` `ss`. Text in `[eckigen Klammern]` bleibt, wie er ist |

Platzhalter und Formate heißen wie in Obsidian. Alles andere in geschweiften Klammern bleibt unverändert.

**Tagesnotiz:** Gibt es eine Vorlage namens `Tagesnotiz` (oder `Daily note`), entstehen neue Tagesnotizen daraus. Deine eigene private geht einer gemeinsamen vor.

Offene Aufgaben und Kommentare in Vorlagen erscheinen nicht auf der Startseite, nur die in den daraus angelegten Notizen.

## Aufgaben und Fälligkeit

Aufgaben sind normales Markdown, und ein Datum gehört mit zur Zeile:

```markdown
- [ ] Tomaten gießen #garten 📅 2027-01-10
```

Das ist das Format des Plugins „Tasks“ für Obsidian, beide verstehen es also. Tippen musst du es nicht: Klicke auf das Datum einer Aufgabe (oder auf den kleinen Kalender neben einer
Aufgabe ohne Datum), auf der Seite *Aufgaben* oder in der Notiz. Beim Bearbeiten gibt es dafür einen Knopf in der Werkzeugleiste (*Extras*) und im Rechtsklick-Menü
*Liste & Zitat → Fälligkeit …*.

- Tippst du das Datum selbst, darf es auch so aussehen: `📅 10.01.2027`, `10.1.2027`, `10.1.27` oder `2027/1/10`. Wie der Kalender ein Datum schreibt, wählst du unter „Darstellung“:
  `2027-01-10` (Standard), `10.01.2027` oder `10.01.27`. Das Plugin für Obsidian versteht nur `2027-01-10`. `10/1/2027` geht nicht, weil das je nach Land Januar oder Oktober bedeutet.
- Ein Datum zählt nur mit dem Kalenderzeichen davor. Sonst wäre „Brief vom 12.12.2026 beantworten“ überfällig.
- Die Seite *Aufgaben* und die Startseite zeigen zuerst, was überfällig oder heute fällig ist. Ein Punkt am Symbol in der Icon-Leiste weist darauf hin.
- Der Filter für Tags findet Tags in der Aufgabe selbst und solche im Kopfbereich (Front Matter) ihrer Notiz.
- Weitere Angaben dieses Plugins (wiederkehrende Aufgaben, Prioritäten, Startdatum) bleiben im Text stehen, haben hier aber keine Funktion.
- Erinnerungen gibt es nicht.

## Als App installieren

MD Notes bekommt dann ein eigenes Symbol und ein eigenes Fenster. Sonst ändert sich nichts: Du benutzt weiterhin deinen Server, eine Verbindung dorthin
ist also nötig.

- **Android, Windows, macOS, Linux** (Chrome, Edge und ähnliche): Konto-Menü → *Als App installieren* oder das Installieren-Symbol in der Adressleiste.
  Chrome hält sein Angebot manchmal zurück, z. B. nachdem die App entfernt wurde. Über das Browser-Menü (⋮ → *Zum Startbildschirm hinzufügen*) geht es dann trotzdem
- **iPhone, iPad** (Safari): Teilen-Knopf → *Zum Home-Bildschirm*
- **macOS** (Safari): *Ablage → Zum Dock hinzufügen*

Das geht nur, wenn MD Notes über **https://** geöffnet ist (oder auf demselben Computer über `http://localhost`).

**Android:** Die Leiste ganz unten am Bildschirm bekommt die Farbe des Designs, das du unter *Darstellung* gewählt hast. Android merkt sie sich beim
Installieren. Änderst du später das Design oder wechselst zwischen hell und dunkel, zieht die Leiste erst nach, wenn Chrome die App aktualisiert, meist
innerhalb von etwa einem Tag. Mit einer Neuinstallation geht es sofort.

## Spoiler und Kommentare

Beides sind normale Markdown-Konstrukte und bleiben in anderen Programmen lesbar bzw. unsichtbar:

```markdown
:::spoiler Lösung anzeigen
Versteckter Inhalt – **Markdown** funktioniert hier auch.
:::

<!-- @Max Mustermann · 20.12.2026
Bitte die Zahlen nochmal prüfen.
-->
```

Kommentare sind HTML-Kommentare, andere Markdown-Programme blenden sie also einfach aus. Die erste Zeile
`@Name · Datum` ist optional. „Erledigt“ entfernt den Kommentar aus der Datei, rückgängig geht das
mit Strg+Z oder über die Versionen. Beide lassen sich auch über die Toolbar einfügen.

## Tastenkürzel

| Aktion                    | Kürzel            |
| ------------------------- | ----------------- |
| Suchen / öffnen           | Strg + K          |
| Suchpanel (Volltext)      | Strg + Umschalt + F |
| Neue Notiz                | Strg + Alt + N    |
| Speichern                 | Strg + S          |
| In der Notiz suchen (Text, Geteilt) | Strg + F |
| Suchen und ersetzen (Text, Geteilt) | Strg + H (Mac: ⌥ ⌘ F) |
| Nächster / vorheriger Treffer | F3 / Umschalt + F3 |
| Rückgängig                | Strg + Z          |
| Wiederholen               | Strg + Y / Strg + Umschalt + Z |
| Bearbeiten / Lesen        | Strg + E          |
| Fokus-Modus an/aus        | Strg + . (beenden auch mit Esc) |
| Live-Block verlassen      | Esc / Strg + Enter |
| Fokus-Modus               | Strg + .          |
| Fett / Kursiv / Link      | Strg + B / I / L  |
| Mit einem Tab oder 4 Leerzeichen einrücken (nach Wahl) / zurück. In einer Liste: Punkt dem darüber unterordnen / wieder herausrücken | Tab / Umschalt + Tab |
| Umbenennen (im Dateibaum) | F2                |

Auf dem Mac gilt jeweils ⌘ statt Strg.

## Neue Version veröffentlichen

Das Image entsteht, sobald ein Versions-Tag wie `v1.0.1` auf GitHub ankommt. Normale Pushes ohne Tag bauen nichts.

Ersetze vorher in der [CHANGELOG.md](CHANGELOG.md) „Unreleased“ durch Version und Datum. Der Abschnitt ist auch gleich der Text für das Release auf GitHub.

**Am Rechner** (alle Änderungen vorher committen). Der erste Befehl erhöht die Version in der `package.json` und legt Commit und Tag an:

```bash
npm version patch -m "Version %s"
```

```bash
git push --follow-tags
```

`patch` macht aus 1.0.0 die 1.0.1, `minor` die 1.1.0 und `major` die 2.0.0. Das Versions-Badge oben in den README-Dateien wird dabei gleich mit angepasst.

**Oder im Browser:** auf GitHub *Releases → Draft a new release*, bei *Choose a tag* einen neuen Tag wie `v1.0.1` eintragen und veröffentlichen.
GitHub trägt die Version danach selbst in `package.json` und die README-Dateien ein. Hol dir diesen Commit vor der nächsten Änderung mit `git pull`.

Den Fortschritt siehst du unter *Actions*. Zuerst laufen alle [Prüfungen](#prüfungen-und-tests). Nur wenn sie grün sind, erscheint das Image unter *Packages*:

| Tag | Bedeutung |
| --- | --------- |
| `1.0.1` | genau diese Version (ohne `v`) |
| `latest` | immer die zuletzt veröffentlichte Version. Vorabversionen wie `v1.1.0-beta.1` bekommen `latest` nicht |

Ein Zugangsschlüssel ist dafür nicht nötig, das regelt GitHub selbst. Eingestellt ist das in `.github/workflows/docker-image.yml`.

Falls du Versionen in deinem eigenen Fork veröffentlichst: Neue Packages sind bei GitHub zuerst **privat**. Entweder stellst du das Package auf öffentlich (*Package → Package settings →
Change visibility*), oder du meldest den Server einmal an (`docker login ghcr.io`, als Passwort ein GitHub-Token mit dem Recht `read:packages`). In der `docker-compose.yml` trägst du dann die
Adresse deines eigenen Images ein.

## Prüfungen und Tests

Bei jedem Push und jedem Pull Request prüft GitHub den Code automatisch (`.github/workflows/checks.yml`). Das Ergebnis steht als grüner Haken oder rotes Kreuz
am Commit, Einzelheiten unter *Actions*.

| Prüfung | Was sie abdeckt | Selbst ausführen |
| ------- | --------------- | ---------------- |
| Server-Tests | Anmeldung, 2FA, Passkeys, SSO, Rechte, private Notizen, Live-Bearbeiten, Einstellungen, Git, beide Sprachen – mit Node 18, 22 und 24 | `npm test` |
| Browser-Tests | die wichtigsten Abläufe in Chromium, und dass Schadcode in Notizen nicht läuft | `npm run test:browser` |
| Docker-Image | lässt sich bauen, startet und läuft nicht als root | `npm run test:docker` |
| Pakete | bekannte Sicherheitslücken (`npm audit`), gebündelte Datei passt zum Quelltext | `npm audit --omit=dev` |

Am eigenen Rechner einmal vorbereiten:

```bash
npm ci && npx playwright install chromium
```

Die Tests starten eigene Server in temporären Ordnern und rühren deine Notizen und Daten nicht an. Auf GitHub findest du zu fehlgeschlagenen Browser-Tests ein Bild
der Seite (*Actions → Lauf öffnen → Artifacts*).

## Aufbau

```
settings.js      Einstellungen: Umgebungsvariable → settings.json → Standard
server.js        Node.js-Server (REST-API, Git, Auslieferung der Oberfläche)
auth.js          Benutzer, Sitzungen, Passwort- und OIDC-Login
totp.js          Zwei-Faktor-Codes und Wiederherstellungscodes (ohne Zusatzpakete)
passkey.js       Prüfung der Passkeys (WebAuthn, ohne Zusatzpakete)
vault.js         Verschlüsselung der 2FA-Schlüssel und des SSO-Secrets
collab.js        Gemeinsames Live-Bearbeiten (Yjs über WebSocket)
notefile.js      Liest und schreibt Notizen (Zeilenenden, alte Zeichensätze, nie halbe Dateien)
links.js         Hält Links heil, wenn Notizen umbenannt oder verschoben werden
zip.js           ZIP-Archiv für den Ordner-Download (ohne Zusatzpakete)
i18n.js          Sprachen: wählt die Sprache einer Anfrage und übersetzt Texte
lang/            Übersetzungen (de.json: englischer Text → deutscher Text)
client/          Quelltext des Browser-Teils fürs Live-Bearbeiten (npm run build → public/vendor/collab.js)
public/          Oberfläche (HTML, CSS, JS; designs.css = Designs, mdhelp.js und mdhelp.de.js = Inhalte der Markdown-Hilfe,
                 video.js = Plattformen für Videos, tasks.js = Fälligkeiten)
public/vendor/   CodeMirror 5, marked, DOMPurify, highlight.js, Mermaid, KaTeX, Emoji-Liste, Import (fflate, Turndown, heic2any), QR-Code (qrcode-generator)
                 – alles lokal, kein CDN nötig
welcome.md       Start-Notiz, entsteht beim ersten Öffnen der App, wenn der Ordner leer ist (welcome.de.md = Deutsch)
CHANGELOG.md     Was sich in welcher Version geändert hat (auf Englisch)
docs/            Bilder für diese README und das Skript für das Versions-Badge
test/            Tests (npm test), test/browser/ = Tests im Browser
.github/         Prüfungen bei jedem Push, Docker-Image bei neuen Versionen
```

**Texte ändern:** Im Code stehen sie auf Englisch in `tx('…')`, die deutsche Fassung kommt in `lang/de.json`. `npm test` meldet fehlende und überflüssige Übersetzungen.
