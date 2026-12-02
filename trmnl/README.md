# TRMNL-Plugins fürs Arbeitszimmer

Zwei private Plugins (Strategie **Polling**) für das TRMNL OG (800 × 480, s/w):

| Plugin | Vorlage | Zeigt | Playlist |
|---|---|---|---|
| **Arbeitszimmer** | `einfuegen/1-shared.liquid` + `2-full.liquid` | Kurse SPY/NIO/BABA/GRAB + Training, Ansicht nach Uhrzeit | 05:00–23:00 |
| **Jahresringe** | `jahresringe.liquid` | Bild `anzeige/ringe.png` aus training-log-data | 23:00–05:00 |

Zwei Plugins, weil der `Accept`-Header für alle URLs eines Plugins gilt: Das Cockpit liest
roh (`application/vnd.github.raw+json`), das Bild braucht die JSON-Antwort mit Base64.

## Ansichten im Plugin „Arbeitszimmer“ (Berliner Zeit)

| Ansicht | Wann | Inhalt |
|---|---|---|
| Morgen | 05:00–09:30 | Nächste Einheit, Readiness, Schlaf groß, Woche, Protein, Einkauf, letzter Schluss |
| Tagsüber | 09:30 bis NYSE-Öffnung, Wochenende/Feiertage bis 23:00 | Training links, 4 Kurse rechts (NIO Kerzen, Rest Linie) |
| US-Handel | Öffnung bis Schluss (aus `markt.json`, auch verkürzte Tage, Zeitumstellung) | 4 × Tageskerzen, Trainingszeile |
| Abend | Schluss bis 23:00 | Tagesbilanz; am letzten Handelstag der Woche NIO-Wochenschluss |
| Nacht | 23:00–05:00 | Rückfall, falls die Playlist das Cockpit nachts zeigt |

Regelmarken (gestrichelt), ● und Fußzeilen kommen aus `finance-data` (`rules.json`,
`snapshot.json`, `weekly.json`), nie aus der Vorlage. Keine Beträge, Stückzahlen, Gewicht
oder HRV. Fehlt eine Quelle, steht „nicht erreichbar“ bzw. ein Hinweis in der Fußzeile.

## Einrichten (einmal, im TRMNL-Dashboard)

### 1. Konto-Zeitzone

Account → Zeitzone **Europe/Berlin**. Die Vorlage rechnet die Ortszeit über
`trmnl.user.utc_offset`.

### 2. Token für TRMNL

Auf GitHub einen eigenen Fine-grained Token anlegen (Settings → Developer settings →
Fine-grained tokens):

- Name „TRMNL Arbeitszimmer“, Ablauf 1 Jahr (Erinnerung in den Kalender)
- Repository access: **Only select repositories** → `training-log-data` und `finance-data`
- Permissions: **Contents: Read-only** (sonst nichts)

Der Token steht nur in den beiden Plugin-Einstellungen bei TRMNL, nirgends im Code.
Hinweis: TRMNL speichert die abgerufenen Daten im Plugin (auch `snapshot.json` mit
Stückzahlen). Angezeigt wird davon nur, ob ein Wert im Depot ist (●).

### 3. Plugin „Arbeitszimmer“

Plugins → Private Plugin → neu:

- **Name:** Arbeitszimmer
- **Strategy:** Polling, **Verb:** GET
- **Polling URL** (genau diese Reihenfolge, eine pro Zeile; daraus werden `IDX_0` … `IDX_5`):

  ```
  https://api.github.com/repos/r1bozyme/training-log-data/contents/anzeige.json
  https://api.github.com/repos/r1bozyme/flur-cockpit/contents/markt.json?ref=markt
  https://api.github.com/repos/r1bozyme/finance-data/contents/rules.json
  https://api.github.com/repos/r1bozyme/finance-data/contents/snapshot.json
  https://api.github.com/repos/r1bozyme/finance-data/contents/weekly.json
  https://api.github.com/rate_limit
  ```

- **Polling Headers** (eine Zeile je Header, Token einsetzen):

  ```
  authorization: Bearer <TOKEN>
  accept: application/vnd.github.raw+json
  ```

- **Refresh:** alle 15 Minuten
- **Markup** in zwei Feldern, jeweils alten Inhalt komplett löschen, dann einfügen:
  - **Shared:** Inhalt von **`trmnl/einfuegen/1-shared.liquid`**
  - **Full:** Inhalt von **`trmnl/einfuegen/2-full.liquid`**

  Kontrolle: Die letzte Zeile im Feld muss `<!-- Ende Teil 1 (Shared) -->` bzw.
  `<!-- Ende Teil 2 (Full) -->` sein, sonst wurde nicht alles eingefügt. Speichern, dann
  „Status zurücksetzen“. Half/Quadrant bleiben leer (nur Vollbild).

  `trmnl/cockpit.liquid` ist die kommentierte Quelle zum Bearbeiten. Am Stück kam die
  Vorlage bei TRMNL nicht vollständig an (36 KB und auch 28,6 KB kompakt), obwohl sie lokal
  sauber parst. TRMNL setzt „Shared“ vor jedes Layout, die beiden Teile (je unter 16 KB,
  ohne Kommentare) ergeben zusammen genau die Vorlage. Erzeugt mit `python3 trmnl/kompakt.py`.

Die letzte URL (`rate_limit`) ist ein Taktgeber: TRMNL zeichnet nur neu, wenn sich die
abgerufenen Daten ändern. `rate_limit` ändert sich bei jedem Abruf, so wechselt die Ansicht
pünktlich (z. B. um 09:30 und 23:00), auch wenn keine neuen Kurse kommen. Kostet nichts
(zählt nicht gegen das API-Limit).

### 4. Plugin „Jahresringe“

- **Name:** Jahresringe, **Strategy:** Polling, **Verb:** GET
- **Polling URL:**

  ```
  https://api.github.com/repos/r1bozyme/training-log-data/contents/anzeige/ringe.png
  ```

- **Polling Headers** (nur der Token, **kein** accept):

  ```
  authorization: Bearer <TOKEN>
  ```

- **Refresh:** stündlich genügt (das Bild ändert sich 1–2× am Tag)
- **Markup → Full:** Inhalt von `trmnl/jahresringe.liquid`

**Erster Test:** In der Vorschau des Plugins muss das Ringbild erscheinen. Steht dort
„Jahresringe nicht erreichbar“ oder bleibt die Fläche weiß, lädt TRMNL das Bild nicht als
data-URI (lokal in Chromium klappt es). Dann bitte melden; Ausweg wäre eine kleine
`ringe.json` im Fitnessprojekt.

### 5. Playlist

- **Arbeitszimmer:** eigener Zeitplan täglich **05:00–23:00**
- **Jahresringe:** eigener Zeitplan täglich **23:00–23:59**, dazu „+ Und während“ **00:00–05:00**
- Gerät: Refresh alle 15 Minuten. Mit dem „Time travel“ der Playlist prüfen, dass um 23:00
  und 05:00 umgeschaltet wird.

## Prüfen ohne Gerät

```
gem install liquid
node trmnl/test/vorschau.js      # Screenshots aller Ansichten nach trmnl/test/ausgabe/
```

`vorschau.js` erzeugt vorher die beiden Teile in `einfuegen/` neu und bricht ab, wenn sie
zusammen anderes HTML liefern als die Quelle oder ein Teil 16 KB erreicht. Nach jeder Änderung
an `cockpit.liquid` also einmal laufen lassen und alles committen.

Die Beispieldaten in `trmnl/test/beispiel/` sind erfunden (Aufbau wie die echten Dateien);
`markt.json` ist ein echter Stand vom 30.11.2026 (öffentliche Kurse).
Für einen festen Zeitpunkt nimmt die Vorlage `test_jetzt` (Unix-Sekunden) statt der Uhr,
`test_ansicht` erzwingt eine Ansicht. Beides gibt es bei TRMNL nicht, also wirkungslos.

## Wenn etwas nicht stimmt

- **Plugin zeigt nichts mehr / „degraded“:** eine URL antwortete mit Fehler (Token
  abgelaufen, Repo umbenannt). In den Plugin-Einstellungen „Force refresh“ und die
  Fehlermeldung ansehen.
- **Falsche Werte an falscher Stelle:** Reihenfolge der Polling-URLs verändert. Sie muss
  der Liste oben entsprechen.
- **Kurse fehlen:** siehe Hinweis in der Fußzeile und `markt/DATEN.md`.
- **„Trainingsdaten vom …“:** `anzeige.json` ist nicht von heute (siehe
  training-log-data/DATEN.md, Takt `reminders`).
