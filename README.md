# MD Notes

Ein schlanker, selbst gehosteter Markdown-Editor mit aufgeräumter Oberfläche.
Jede Notiz ist eine normale `.md`-Datei auf deinem Server, ohne Datenbank und ohne eigenes Format.

## Funktionen

- **Gemeinsam live bearbeiten** (wie Google Docs): Mehrere Personen schreiben gleichzeitig in derselben Notiz –
  auch im selben Absatz. Man sieht die Cursor der anderen mit Namen, in der Live-Ansicht den Absatz, an dem jemand
  arbeitet, und oben, wer die Notiz gerade offen hat. Rückgängig nimmt nur die *eigenen* Änderungen zurück.

- **Aufbau:** schmale Icon-Leiste links (Start, Dateien, Suche, Tags, Kommentare, Hell/Dunkel, Konto) mit ausklappbarem Panel;
  ein erneuter Klick aufs aktive Icon klappt es zu. Auf dem Handy wird die Leiste zur Navigation am unteren Rand.
- **Startseite:** Begrüßung, Suche, zuletzt bearbeitete Notizen (mit Autor), alle offenen Aufgaben aus allen Notizen
  (direkt abhakbar), offene Kommentare und Tags
- **Papierkorb:** gelöschte Dateien unten im Dateien-Panel ansehen, wiederherstellen oder endgültig löschen
- **Farbige Tags:** jeder Tag hat eine feste Farbe; das Tag-Panel zeigt Häufigkeit und verschachtelte Tags (`#technik/docker`)
- **Inline-Code** (`so etwas`) wird per Klick in die Zwischenablage kopiert
- **Neue Notiz:** im Dialog wählst du **Für alle** oder **Nur für mich** (privater Bereich); die letzte Wahl wird vorausgewählt
- **Tagesnotiz:** ein Klick legt `Privat/Journal/JJJJ-MM-TT.md` im eigenen privaten Bereich an oder öffnet sie – nur du siehst sie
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
- **Kopieren-Button** an jedem Code-Block, Zeilennummern in Text- und geteilter Ansicht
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
  - **Ganze Ordner und ZIP-Archive** (z. B. ein SilverBullet- oder Obsidian-Ordner) werden mit allen Unterordnern übernommen;
    Systemordner wie `.obsidian`, `.git` oder `__MACOSX` werden übersprungen
  - Am Ende zeigt eine Zusammenfassung, was übernommen, umgewandelt oder übersprungen wurde. Gleichnamige Dateien werden nicht
    überschrieben, sondern durchnummeriert. Grenzen: 25 MB pro Datei, 5000 Dateien bzw. 500 MB pro Import.
  - Umgewandelt wird im Browser; der Server nimmt nur `.md`, `.txt` und Bilder an und prüft dabei auch den Inhalt.
    Hochgeladene Dateien werden mit einer strengen Sicherheitsrichtlinie ausgeliefert – Skripte z. B. in SVG-Bildern laufen nie.
- **Ordner als ZIP herunterladen** (Rechtsklick auf einen Ordner) – oder alle Notizen auf einmal (Rechtsklick auf freie Fläche
  im Dateibaum). Das Archiv wird beim Herunterladen erzeugt; `.git` und Papierkorb sind nicht enthalten. Geht auch für Leser.
- Editor mit Toolbar und automatischem Speichern. Die **Darstellung beim Bearbeiten** (Knopf **Aa** unten rechts in der Statusleiste von Live, Text und Geteilt
  oder unter *Design wählen …*) ist wählbar: **Reiner Text** (alles gleich groß in Monospace, ohne Farben), **Nur Farben**
  (Markdown-Zeichen dezent eingefärbt) oder **Formatiert** (mit Farben, dazu Überschriften groß und Fett/Kursiv sichtbar). Text-Editor und Live
  haben je eine eigene Einstellung (Standard: Text-Editor *Reiner Text*, Live *Formatiert*). Die Wahl wird im Benutzerkonto gespeichert.
- **Zuklappen wie in VS Code** (Text und Geteilt): Pfeil neben der Zeilennummer klappt Überschriften samt Abschnitt,
  Codeblöcke, Front-Matter und Zitate/Hinweis-Boxen zu; ⋯ klappt wieder auf. Kürzel Strg+Umschalt+[ / ], im Rechtsklick-Menü
  „Alle Überschriften zuklappen“ und „Alles aufklappen“. Zuklappen ändert nur die Ansicht, nicht die Datei.
- Notizen öffnen sich zum **Lesen**. Über **Bearbeiten** geht es in den zuletzt genutzten Modus:
  **Live**, **Text** (reines Markdown) oder **Geteilt** (mit synchronem Scrollen)
- Oben rechts steht, **wer die Notiz wann zuletzt bearbeitet** hat
- Rückgängig/Wiederholen arbeitet in sinnvollen Schritten (Pause, Satzende, neue Zeile) statt Zeichen für Zeichen
- **Statusleiste** unten im Editor (Live, Text, Geteilt): Wörter, Zeichen und Lesezeit, links Zeile/Spalte des Cursors bzw.
  Wörter und Zeichen der Markierung
- Wiki-Links `[[Notiz]]` bzw. `[[Notiz|Anzeigetext]]`; fehlende Notizen werden per Klick angelegt
- Rückverweise: unter jeder Notiz steht, welche anderen Notizen auf sie verlinken
- Aufgabenlisten `- [ ]`: Häkchen lassen sich direkt in der Vorschau setzen
- **Bilder einfügen** über den Bild-Knopf: **hochladen** (landet in `attachments/`), ein vorhandenes Bild **aus den Notizen**
  auswählen (mit Vorschaubildern und Suche) oder **per Link** von einer Webadresse einbinden (mit Vorschau);
  außerdem per **Strg+V**, Drag & Drop vom Rechner oder aus dem Dateibaum
- Schnellsuche **Strg+K** über Dateinamen und Volltext, inklusive „neue Notiz anlegen“
- **Aussehen frei wählbar** (Konto-Menü → „Design wählen …“), getrennt in zwei Einstellungen:
  - **Aufbau:** *Nahtlos* (alle Bereiche bündig, klassisch und platzsparend) oder
    *Karten* (jeder Bereich schwebt als eigene Karte mit Abstand und Schatten – auch die Notiz selbst liegt in Lesen, Live und Text als eigene Karte)
  - **Schreibfläche:** *Sanfte Fläche* (Standard – ein Hauch hellerer Hintergrund hinter dem Text) oder *Papierblatt*
    (die Notiz liegt wie ein Blatt mit Rand und Schatten auf dunklerem Grund); gilt in Lesen, Live und Text, nicht in Geteilt
  - **Seitenbreite:** *Schmal* (640 px), *Normal* (760 px, Standard), *Breit* (1000 px – Platz für Tabellen und Code) oder
    *Volle Breite*; gilt gemeinsam für Lesen, Live und den Text-Editor. Bei *Volle Breite* bleibt das Inhaltsverzeichnis eingeklappt (Leiste rechts, klappt beim Darüberfahren auf)
  - **Inhaltsverzeichnis:** *Andocken, wenn Platz ist* oder *Immer eingeklappt* (für Schmal/Normal/Breit) – im Design-Dialog oder
    beim Bearbeiten unten in der Statusleiste
  - **Farben & Stil:** 13 Designs, jeweils hell und dunkel – Warm, Klar, Nord, Glas, Papier, Mono, Brutal,
    Terminal, Solarized, Neon, Pastell, Wald, Ozean
  Beides lässt sich frei kombinieren, gilt nur für den jeweiligen Benutzer und wird im Konto gespeichert (alle Geräte).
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
- **Login per Passwort und/oder OIDC/SSO** (Authentik, Keycloak, Authelia, Zitadel, Pocket ID, Entra ID, Google …)
- Git-Versionen tragen den echten Autor (Name + E-Mail des Benutzers)

## Installation mit Docker (empfohlen)

```bash
# Ordner auf den Server kopieren, dann:
cd md-notes
nano docker-compose.yml     # BASE_URL anpassen, optional OIDC eintragen

# Schlüssel für die 2FA-Daten erzeugen (einmalig, landet in .env)
grep -qs '^SECRET_KEY=.' .env || echo "SECRET_KEY=$(openssl rand -base64 60 | tr -d '\n')" >> .env
chmod 600 .env

docker compose up -d --build
```

Leg den Schlüssel aus `.env` zusätzlich in deinen Passwortmanager (mehr dazu: „2FA-Schlüssel verschlüsseln“).

Danach ist der Editor unter `http://<server>:3000` erreichbar. Beim ersten Aufruf legst du den
**ersten Administrator** an (oder meldest dich direkt per SSO an – wer zuerst kommt, wird Admin).
Die Notizen liegen in `./notes`, Benutzer und Sitzungen in `./data/users.json` bzw. `./data/sessions.json`.

> **SilverBullet-Notizen übernehmen:** SilverBullet speichert ebenfalls einfache `.md`-Dateien.
> Trag in `docker-compose.yml` unter `volumes` einfach deinen bisherigen SilverBullet-Ordner ein,
> z. B. `- /pfad/zu/silverbullet/space:/notes`. Wiki-Links `[[...]]` funktionieren weiter.

Hinweis zu Dateirechten: Der Container passt beim Start die Besitzrechte von `/notes` und `/data` an und
läuft danach als `PUID`/`PGID` (Standard `1000:1000`). Sollen die Dateien einem anderen Benutzer auf dem Host gehören,
trag dessen IDs ein (`id -u` und `id -g`). Mit `FIX_PERMISSIONS=false` wird nichts automatisch geändert.

## Installation ohne Docker

Benötigt Node.js ab Version 18.

```bash
cd md-notes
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

## Einstellungen (Umgebungsvariablen)

| Variable    | Standard     | Bedeutung                                   |
| ----------- | ------------ | ------------------------------------------- |
| `PORT`      | `3000`       | Port des Webservers                         |
| `HOST`      | `0.0.0.0`    | Adresse, auf der gelauscht wird             |
| `NOTES_DIR` | `./notes`    | Ordner mit den Markdown-Dateien             |
| `DATA_DIR`  | `./data`     | Ordner für Benutzer und Sitzungen           |
| `BASE_URL`  | *(automatisch)* | Öffentliche Adresse, z. B. `https://notes.example.com` – nur für OIDC/SSO nötig |
| `ADMIN_USER` / `ADMIN_PASS` | *(leer)* | Legt beim ersten Start einen Administrator an |
| `SESSION_DAYS` | `30`      | Wie lange man angemeldet bleibt             |
| `PASSWORD_LOGIN` | `true`  | `false`: nur noch Anmeldung per SSO         |
| `TOTP_ISSUER` | `MD Notes` | Name, unter dem das Konto in der Authenticator-App erscheint |
| `SECRET_KEY` | *(Pflicht)* | Schlüssel, der die 2FA-Schlüssel verschlüsselt. Erzeugen mit `openssl rand -base64 60 \| tr -d '\n'`. Nur bei `PASSWORD_LOGIN=false` entbehrlich |
| `SECRET_KEY_OLD` | *(leer)* | Bisheriger Schlüssel, nur während eines Schlüsselwechsels |
| `SECRET_KEY_FILE` / `SECRET_KEY_OLD_FILE` | *(leer)* | Alternative für Docker Secrets: Datei, in der der Schlüssel steht |
| `COOKIE_SECURE` | *(automatisch)* | Cookies nur über HTTPS senden. Wird pro Aufruf erkannt (auch hinter Reverse-Proxy über `X-Forwarded-Proto`). Nur auf `true` setzen, wenn die Seite ausschließlich per https:// aufgerufen wird |
| `GIT`       | `auto`       | `auto`: Git nutzen, wenn installiert · `on` · `off` |
| `GIT_DELAY` | `60`         | Sekunden ohne Änderung bis zum automatischen Commit |
| `GIT_PUSH`  | `false`      | `true`: nach jedem Commit `git push` ausführen |
| `GIT_PRIVATE` | `on` | `off`: private Notizen nicht in Git versionieren (empfohlen bei `GIT_PUSH`) |
| `GIT_NAME` / `GIT_EMAIL` | `MD Notes` / `mdnotes@localhost` | Autor der Commits |
| `TRUST_PROXY` | *(automatisch)* | Ob `X-Forwarded-For` für die Login-Bremse gilt. Automatisch nur bei Anfragen aus dem eigenen Netz (Proxy, Docker). `false`, wenn der Port ohne Proxy direkt im Internet steht |

Wenn der Editor aus dem Internet erreichbar ist, setz ihn hinter einen Reverse-Proxy mit HTTPS
(z. B. Caddy, Traefik, Nginx Proxy Manager) und trag die Adresse in `BASE_URL` ein.

Beispiel mit Caddy:

```
notes.example.com {
    reverse_proxy localhost:3000
}
```

## Sicherheit

- **Anmeldung:** Passwörter mit scrypt (16 MB, 5 Durchgänge, wie von OWASP empfohlen), Sitzungen über HttpOnly-Cookies (SameSite=Lax, über HTTPS mit `Secure`).
  Schwächere Hashes aus älteren Versionen werden beim nächsten Login automatisch erneuert, das Passwort bleibt gleich.
  Nach 5 Fehlversuchen wird je Benutzername und Adresse zunehmend länger gesperrt (bis 15 Minuten) – auch wenn
  viele Versuche gleichzeitig kommen. Ein Browser, mit dem du dich schon einmal vollständig angemeldet hast, zählt für sich:
  Fremde können dich mit falschen Passwörtern also nicht aus deinem Konto aussperren.
  Weiterleitungen nach dem Login gehen nur auf Seiten dieser App.
- **Zweiter Faktor:** Pflicht bei Anmeldung mit Passwort. Jeder Code gilt nur einmal, falsche Codes werden je Konto gebremst –
  auch über viele Adressen hinweg. Wiederherstellungscodes sind nur als Hash gespeichert, die 2FA-Schlüssel verschlüsselt.
  Der Schlüssel dafür liegt getrennt von den Daten (siehe „2FA-Schlüssel verschlüsseln“).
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
- **SSO:** Bestehende Konten werden nur über eine E-Mail-Adresse verknüpft, die ein Administrator eingetragen hat
  (nicht über eine selbst eingetragene oder vom Anbieter nicht bestätigte). SSO-Konten können sich nicht selbst ein Passwort geben,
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
keine privaten Dateinamen („Automatisch: eine private Notiz“). Ist **`GIT_PUSH`** aktiv, würden sie mit ins entfernte
Repository übertragen – dann am besten **`GIT_PRIVATE=off`** setzen, damit private Notizen gar nicht in Git landen.
Wird ein Benutzer **gelöscht**, werden seine privaten Notizen endgültig mitgelöscht (samt privaten Papierkorb-Einträgen);
ein nur **deaktivierter** Benutzer behält sie. Ältere Versionen bleiben allerdings im Git-Verlauf erhalten, solange private
Notizen versioniert werden – wer das nicht möchte, setzt `GIT_PRIVATE=off`.

Nebenbei sind jetzt alle Dateien und Ordner, die mit einem Punkt beginnen (`.git`, `.trash`, `.gitignore` …), über die
Oberfläche und die API grundsätzlich nicht mehr abrufbar.

## Benutzer und Rollen

| Rolle          | Darf                                                         |
| -------------- | ------------------------------------------------------------ |
| Administrator  | alles, inklusive Benutzerverwaltung                          |
| Bearbeiter     | Notizen, Ordner und Bilder anlegen, ändern, löschen, Versionen wiederherstellen |
| Leser          | nur lesen, suchen, Versionen ansehen, herunterladen          |

Die Benutzerverwaltung öffnest du unten links über deinen Namen → **Benutzerverwaltung**. Dort kannst du
Benutzer anlegen, Rollen ändern, Passwörter zurücksetzen, Konten deaktivieren oder löschen.
Jeder Benutzer kann unter **Mein Konto** Namen, E-Mail, Passwort und seine Zwei-Faktor-Anmeldung ändern.

### Zwei-Faktor-Anmeldung (Pflicht)

Wer sich mit Benutzername und Passwort anmeldet, braucht zusätzlich einen 6-stelligen Code aus einer Authenticator-App
(TOTP – z. B. Aegis, 2FAS, Google/Microsoft Authenticator oder ein Passwortmanager). Das gilt für alle Rollen und lässt sich
nicht abschalten. Die **Anmeldung per SSO** ist davon nicht betroffen, dort ist der SSO-Anbieter für den zweiten Faktor zuständig.

- **Einrichten:** passiert automatisch bei der nächsten Anmeldung. QR-Code scannen, Code eingeben, fertig. Erst danach kommt
  man in die App. Der QR-Code entsteht im Browser, der Schlüssel geht an keinen fremden Dienst.
- **Wiederherstellungscodes:** Beim Einrichten gibt es 10 Codes für den Notfall. Jeder gilt einmal. Neue erzeugst du unter
  *Mein Konto*, die alten sind dann ungültig.
- **Neues Handy:** *Mein Konto → Neues Gerät einrichten* (Passwort und bisheriger Code oder Wiederherstellungscode nötig).
- **Handy und Codes verloren:** Ein Administrator setzt die 2FA zurück (*Benutzerverwaltung → ⋯ → 2FA zurücksetzen*).
- **Einziger Administrator ausgesperrt:** Wer Zugriff auf den Server hat, legt im Daten-Ordner die Datei `reset-2fa` mit dem
  Benutzernamen an. Beim nächsten Login mit richtigem Passwort wird die 2FA neu eingerichtet und die Datei gelöscht:

  ```
  docker exec mdnotes sh -c 'echo BENUTZERNAME > /data/reset-2fa'
  ```
- **Uhrzeit:** Die Codes hängen von der Uhrzeit ab. Server und Handy müssen auf etwa 30 Sekunden genau gehen.
- **Update von einer älteren Version ohne 2FA:** Alle Anmeldungen mit Passwort werden einmal beendet, damit die 2FA überall eingerichtet wird.

### 2FA-Schlüssel verschlüsseln

Anders als ein Passwort lässt sich ein 2FA-Schlüssel nicht hashen: Der Server braucht ihn im Original, um die Codes nachzurechnen.
Darum wird er verschlüsselt gespeichert (AES-256-GCM). Den Schlüssel dafür erzeugst du selbst und übergibst ihn als `SECRET_KEY`,
er liegt also **außerhalb** des Daten-Ordners. Ohne ihn startet MD Notes nicht.

Im Ordner mit der `docker-compose.yml` ausführen. Der Befehl legt den Schlüssel in `.env` ab und ändert einen vorhandenen nie:

```bash
grep -qs '^SECRET_KEY=.' .env || echo "SECRET_KEY=$(openssl rand -base64 60 | tr -d '\n')" >> .env
chmod 600 .env
```

Das `tr -d '\n'` ist wichtig: `openssl` verteilt die 80 Zeichen sonst auf zwei Zeilen, und die zweite ginge in `.env` verloren.
Wer eine eigene `docker-compose.yml` weiterbenutzt, ergänzt dort unter `environment`:

```yaml
      - SECRET_KEY=${SECRET_KEY}
```

Beim nächsten Start werden vorhandene Einträge verschlüsselt. Niemand muss seine 2FA neu einrichten.

- **Aufbewahren:** Leg den Schlüssel zusätzlich in den Passwortmanager. **`.env` beim Update nicht löschen** und nicht im selben Backup
  wie `data/` sichern – sonst ist der Schutz weg.
- **Wovor es schützt:** vor gestohlenen oder falsch abgelegten Backups und Kopien des Daten-Ordners. **Nicht** vor jemandem, der den
  laufenden Server übernommen hat – der kommt an beides heran (`docker inspect` zeigt z. B. alle Umgebungsvariablen).
- **Schlüssel wechseln:** in `.env` den bisherigen als `SECRET_KEY_OLD` und den neuen als `SECRET_KEY` eintragen, die Zeile `SECRET_KEY_OLD` in
  `docker-compose.yml` aktivieren und neu starten. Im Log steht „2FA-Schlüssel von … verschlüsselt“. Danach beides wieder entfernen.
- **Schlüssel verloren:** Codes aus der App gelten dann nicht mehr, Wiederherstellungscodes schon. Neuen Schlüssel eintragen, neu starten
  und die 2FA der Benutzer zurücksetzen (Benutzerverwaltung oder `reset-2fa`).
- **Alte Backups:** Backups von `data/`, die nach Einführung der 2FA, aber vor der Verschlüsselung entstanden sind, enthalten die Schlüssel
  noch im Klartext. Lösch sie oder richte die 2FA danach neu ein (*Mein Konto → Neues Gerät einrichten*).
- **Bisher `SECRET_KEY_FILE=/keys/secret.key` genutzt?** Trag den Inhalt von `keys/secret.key` als `SECRET_KEY` ein – es ist derselbe Schlüssel,
  alles gilt weiter. Danach können die Zeilen mit `SECRET_KEY_FILE` und `./keys` sowie der Ordner `keys` weg.

Sicherheit: Passwörter werden mit scrypt gehasht, Sitzungen laufen über HttpOnly-Cookies (SameSite=Lax),
schreibende Anfragen sind gegen CSRF geschützt, und nach 5 Fehlversuchen wird der Login vorübergehend gesperrt.

## Login per OIDC / SSO

1. Beim Identity-Provider eine **OIDC-Anwendung** (Typ „vertraulich“ / „confidential“, Authorization Code) anlegen.
2. Als **Redirect-URI** eintragen: `https://notes.example.com/auth/oidc/callback` (also `BASE_URL` + `/auth/oidc/callback`).
3. Scopes: `openid profile email` – für Gruppen ggf. zusätzlich `groups` (dann `OIDC_SCOPES="openid profile email groups"`).
4. Umgebungsvariablen setzen und neu starten:

| Variable              | Bedeutung                                                         |
| --------------------- | ----------------------------------------------------------------- |
| `OIDC_ISSUER`         | Issuer-URL (ohne `/.well-known/...`)                              |
| `OIDC_CLIENT_ID`      | Client-ID                                                          |
| `OIDC_CLIENT_SECRET`  | Client-Secret                                                      |
| `OIDC_NAME`           | Text auf dem Button, z. B. `Authentik` (Standard: `SSO`)           |
| `OIDC_SCOPES`         | Standard `openid profile email`                                    |
| `OIDC_USERNAME_CLAIM` | Claim für den Benutzernamen (Standard `preferred_username`)         |
| `OIDC_GROUPS_CLAIM`   | Claim mit den Gruppen (Standard `groups`, z. B. `realm_access.roles` bei Keycloak) |
| `OIDC_ADMIN_GROUP`    | Mitglieder dieser Gruppe werden Administrator (wird bei jedem Login abgeglichen) |
| `OIDC_ALLOWED_GROUPS` | Kommagetrennt: nur diese Gruppen dürfen sich anmelden              |
| `OIDC_DEFAULT_ROLE`   | Rolle für neue SSO-Benutzer: `editor` (Standard) oder `viewer`     |
| `OIDC_AUTO_CREATE`    | `false`: nur vom Admin angelegte Benutzer dürfen sich per SSO anmelden |
| `OIDC_AUTO_REDIRECT`  | `true`: Login-Seite überspringen und direkt zum SSO weiterleiten (`/login?local` zeigt sie trotzdem) |
| `PASSWORD_LOGIN`      | `false`: Anmeldung per Passwort abschalten                         |

Wie Konten zugeordnet werden: Beim ersten SSO-Login wird ein Benutzer angelegt (oder – falls ein Admin
vorher einen Benutzer mit derselben, vom Provider bestätigten E-Mail angelegt hat – mit diesem verknüpft).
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
  auch nach einem Neustart des Servers.
- **Änderungen von außen** (z. B. SilverBullet, Texteditor, `git pull`) werden alle 2 Sekunden erkannt und bei allen
  eingespielt, ohne gleichzeitige Live-Änderungen an anderer Stelle zu verlieren.
- **Leser** sehen Änderungen live, können aber nichts ändern (wird auch auf dem Server geprüft).
- **Git:** Haben mehrere an einer Version mitgeschrieben, stehen die anderen als `Co-authored-by` im Commit.
- Funktionieren WebSockets nicht (z. B. falsch eingestellter Proxy), arbeitet MD Notes automatisch wie bisher weiter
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

- Ist der Notizen-Ordner noch kein Git-Repository, wird beim ersten Start automatisch eines angelegt
  (inklusive `.gitignore`, die den Papierkorb `.trash` ausschließt). Ein bestehendes Repository wird einfach weiterbenutzt.
- Ohne Docker muss `git` auf dem Server installiert sein (`apt install git`), sonst läuft der Editor ohne Versionierung.
- **Backup auf GitHub/Gitea/GitLab:** Im Notizen-Ordner einmal `git remote add origin <url>` und
  `git push -u origin HEAD` ausführen (mit SSH-Key oder Token), dann `GIT_PUSH=true` setzen.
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
Syntax-Referenz: https://mermaid.js.org/intro/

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
| Rückgängig                | Strg + Z          |
| Wiederholen               | Strg + Y / Strg + Umschalt + Z |
| Bearbeiten / Lesen        | Strg + E          |
| Fokus-Modus an/aus        | Strg + . (beenden auch mit Esc) |
| Live-Block verlassen      | Esc / Strg + Enter |
| Fokus-Modus               | Strg + .          |
| Fett / Kursiv / Link      | Strg + B / I / L  |
| Listen einrücken          | Tab / Shift + Tab |
| Umbenennen (im Dateibaum) | F2                |

Auf dem Mac gilt jeweils ⌘ statt Strg.

## Aufbau

```
server.js        Node.js-Server (REST-API, Git, Auslieferung der Oberfläche)
auth.js          Benutzer, Sitzungen, Passwort- und OIDC-Login
totp.js          Zwei-Faktor-Codes und Wiederherstellungscodes (ohne Zusatzpakete)
vault.js         Verschlüsselung der 2FA-Schlüssel
collab.js        Gemeinsames Live-Bearbeiten (Yjs über WebSocket)
zip.js           ZIP-Archiv für den Ordner-Download (ohne Zusatzpakete)
client/          Quelltext des Browser-Teils fürs Live-Bearbeiten (npm run build → public/vendor/collab.js)
public/          Oberfläche (HTML, CSS, JS; designs.css = Designs, mdhelp.js = Inhalte der Markdown-Hilfe)
public/vendor/   CodeMirror 5, marked, DOMPurify, highlight.js, Mermaid, KaTeX, Emoji-Liste, Import (fflate, Turndown, heic2any), QR-Code (qrcode-generator)
                 – alles lokal, kein CDN nötig
welcome.md       Start-Notiz, wird beim ersten Start angelegt, wenn der Ordner leer ist
```
