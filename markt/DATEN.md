# DATEN.md – markt.json (Kurse fürs E-Ink-Display)

Stand: 30.11.2026, Format `v: 1`. Leser: TRMNL-Plugin im Arbeitszimmer.
Schreiber: Workflow `markt` (`.github/workflows/markt.yml`, Logik `markt/markt.js`).
Wer etwas Neues lernt, ergänzt es unten unter „Gelernt“.

## Abruf

```
GET https://raw.githubusercontent.com/r1bozyme/flur-cockpit/markt/markt.json
```

Ohne Token (öffentliches Repo). Das TRMNL-Plugin liest stattdessen über die Contents-API
(`https://api.github.com/repos/r1bozyme/flur-cockpit/contents/markt.json?ref=markt`, raw-Accept,
sein lesender Token), weil es alle Quellen mit denselben Headern abruft; siehe `trmnl/README.md`. Die Datei liegt allein auf dem Branch `markt`,
der bei jeder Änderung durch einen einzigen neuen Commit ersetzt wird; `main`
und GitHub Pages bleiben unberührt. raw.githubusercontent.com cacht bis zu
5 Minuten.

## Was drinsteht – und was nicht

Nur öffentliche Kurse in US-Dollar von Financial Modeling Prep (FMP); Werte,
die der FMP-Gratisplan sperrt (GRAB), kommen von Yahoo (`werte.<SYM>.quelle`). **Keine**
Positionen, Stückzahlen, Beträge, Schwellen oder Termine. Regelmarken
(NIO ↑ 6,32, BABA T1 …), ● und Fußzeilen wie „Z0 in 126 Tagen“ kommen aus
`finance-data` (`rules.json`, `snapshot.json`, `weekly.json`, siehe dessen
DATEN.md). Der amtliche NIO-Wochenschluss steht nur in `weekly.json`; `woche`
hier ist ein FMP-Vergleichswert („vorläufig“).

## Grundregeln (wie anzeige.json)

- Die Vorlage rechnet nichts: Texte kommen fertig (`…Text`, deutsches Format,
  echtes Minuszeichen), daneben der Rohwert.
- Alle Felder sind immer da: Zahl `null`, Text `"–"`, Pfad `""`.
- Schlüssel ASCII/camelCase; Werte unter `werte.<SYM>` (SPY, NIO, BABA, GRAB),
  Reihenfolge in `reihenfolge`.
- Neue Felder ohne neue Version; inkompatibel nur mit höherem `v`.

## Felder

| Feld | Inhalt |
|---|---|
| `datum`, `stand`, `standUnix`, `standText` | Berliner Kalendertag und Zeitpunkt der letzten **inhaltlichen** Änderung (committet wird nur bei Änderung) |
| `hinweise` | höchstens 2: „FMP-Tageslimit erreicht“, „FMP-Key ungültig oder fehlt“, „FMP: Abruf im Gratisplan gesperrt“, „Kurse zum Teil nicht erreichbar“, „Eigenes Abruflimit für heute erreicht“, „Börsenkalender läuft aus (nyse.json)“ |
| `boerse.status`, `boerse.text` | Stand zum Zeitpunkt `stand`: `offen` \| `nachSchluss` (heute schon geschlossen) \| `geschlossen`; Text z. B. „US-Börse offen · bis 22:00“, „US-Börse geschlossen · öffnet Mo 30.11. 15:30“, „Thanksgiving · US-Börse geschlossen · öffnet morgen 15:30“ |
| `boerse.letzte` | zuletzt abgeschlossene Sitzung (Aufbau wie unten) |
| `boerse.sitzungen[]` | laufende und die nächsten Sitzungen (bis 5): `datum` (NY), `oeffnetUnix`, `schliesstUnix`, `oeffnetText`/`schliesstText` (Berlin, HH:MM), `tagText` (heute/morgen/„Mo 30.11.“, Stand `stand`), `verkuerzt`, `wochenschluss` (letzter Handelstag der Woche) |
| `quelle` | „Financial Modeling Prep · GRAB: Yahoo“ (für die Fußzeile) |
| `werte.<SYM>.quelle` | `"FMP"` \| `"Yahoo"` |
| `werte.<SYM>.kurs`, `kursText` | letzter Kurs („2,57 $“) |
| `vortag`, `vortagText`, `aenderungProz`, `aenderungText` | Vortagesschluss, Veränderung („+2,3 %“, „−1,2 %“) |
| `tagHoch`, `tagTief` | Tagesspanne laut FMP |
| `kursDatum`, `kursDatumText` | NY-Handelstag des Kurses |
| `kursStand`, `kursStandUnix`, `kursStandText` | Zeitpunkt des Kurses laut FMP (Berlin) |
| `spanne` | `tief`, `hoch`, `text` („H 3,45 · T 2,41“) über alle Kerzen im Chart |
| `svg` | Chart im Feld 1000 × 1000: `dochte`, `hohl` (steigt), `voll` (fällt), `heuteDocht`, `heuteKoerper`, `heuteSteigt` (laufender Tag, gestrichelt zeichnen), `linie` (geglättete Schlusskurse, Fritsch–Carlson) |
| `kerzenAnzahl` | 1–21; Kerzen rechtsbündig, 21 feste Plätze |
| `heute` | Kerze des Kurs-Tags aus dem Quote (`o`,`h`,`l`,`c`,`steigt`) oder `null`, sobald FMP den Tag als Tageskerze liefert |
| `tagSpanne` | fürs Abendbild: `tief`/`hoch` = min/max aus Tagesspanne, Kurs und Vortag; `posKurs`, `posVortag` 0–1000 |
| `woche` | Vergleich mit dem letzten Schluss der Vorwoche aus FMP: `vorDatum`, `vorClose`, `vorText` („20.11.: 2,45 $“), `aenderungProz`, `aenderungText` |
| `kerzen[]`, `quote` | Rohdaten (abgeschlossene Tage, letzter Quote); dienen dem nächsten Lauf als Gedächtnis |
| `zustand` | intern (Abrufzähler je NY-Tag, Historien-Versuche) |

### Chart in der Vorlage

```html
<svg width="372" height="120" viewBox="0 0 1000 1000" preserveAspectRatio="none">
  <path d="{{ w.svg.dochte }}" stroke="black" vector-effect="non-scaling-stroke"/>
  <path d="{{ w.svg.hohl }}" fill="white" stroke="black" vector-effect="non-scaling-stroke"/>
  <path d="{{ w.svg.voll }}" fill="black" stroke="black" vector-effect="non-scaling-stroke"/>
  <path d="{{ w.svg.heuteDocht }}" stroke="black" stroke-dasharray="3 2" vector-effect="non-scaling-stroke"/>
  <path d="{{ w.svg.heuteKoerper }}" fill="{% if w.svg.heuteSteigt %}white{% else %}black{% endif %}"
        stroke="black" stroke-dasharray="3 2" vector-effect="non-scaling-stroke"/>
</svg>
```

Linie statt Kerzen: ein `<path d="{{ w.svg.linie }}" fill="none" …>`. y = 0 ist oben
(`spanne.hoch`), y = 1000 unten (`spanne.tief`).

### Börsenstatus live

`boerse.text` gilt zum Zeitpunkt `stand`. Für die Ansicht nach Uhrzeit die
Unix-Zeiten vergleichen (`'now' | date: '%s'`) mit `sitzungen[0].oeffnetUnix`
und `schliesstUnix`: davor geschlossen, dazwischen offen, danach Abend. Das
bleibt richtig, auch wenn die Datei Tage alt ist.

## Takt und Budget

- **Auslöser:** Seit 14.12.2026 ruft der Heimserver heraklit per Cron
  (`skripte/takt-ausloeser markt` im Repo heimserver) werktags 14–22 Uhr
  Berlin alle 15 Min. und täglich 06:07 `workflow_dispatch` auf (POST
  `…/actions/workflows/markt.yml/dispatches`, Body `{"ref":"main"}`,
  Fine-grained Token mit „Actions: Read and write“, liegt nur auf heraklit).
  Einen GitHub-Cron gibt es nicht mehr (21.12. entfernt), cron-job.org ist
  abgeschaltet. Fällt heraklit aus, bleibt markt.json stehen; das meldet die
  Datenfrische-Prüfung (Uptime Kuma) und der Leser zeigt „veraltet“.
- FMP wird nur gefragt, wenn es etwas Neues gibt: im Handel je Wert ein Quote
  (höchstens alle 10 Min.), nach Schluss einmal der Schlusskurs, morgens einmal
  die Tageskerzen des Vortags. Typisch 3 × 26 + 3 + 3 ≈ 84 FMP-Abrufe je
  Handelstag (GRAB läuft über Yahoo), 0 am Wochenende (nur die Erstbefüllung
  holt einmal alles).
- Eigene Obergrenze 150 je NY-Tag (`MAX_ABRUFE_TAG`). Das iPad ruft
  vorerst nicht ab (Stand 30.11.). Limit bei FMP: 250 je Konto.
- Frische prüft der Leser selbst: im Handel ist `kursStandUnix` älter als
  45 Min. → „Kurse veraltet“ zeigen, nicht still den alten Wert.

## Wartung

- `markt/nyse.json`: Feiertage und verkürzte Tage bis Ende 2027. 2028 bis
  01.12.2027 ergänzen (gleichzeitig `NYSE_CLOSED`/`NYSE_EARLY` in `index.html`,
  solange das iPad läuft).

## Gelernt

- **GitHub-Cron reicht nicht** (01.12.2026): Von 36 geplanten Läufen am
  ersten Handelstag lief einer, gut 4 h zu spät; das Display zeigte „Kurse
  09:56 · veraltet“. Takt deshalb von außen per `workflow_dispatch`
  (01.12. cron-job.org, seit 14.12. Heimserver heraklit).

- **FMP-Gratisplan sperrt einzelne Symbole** (30.11.2026, erster echter Lauf):
  SPY, NIO, BABA gehen über `quote` und `historical-price-eod/full`, GRAB
  liefert HTTP 402 „Premium Query Parameter … value set for 'symbol' is not
  available under your current subscription“. GRAB kommt deshalb von Yahoo
  (`query1.finance.yahoo.com/v8/finance/chart`, inoffiziell, ohne Key, ein Abruf
  für Kerzen und Kurs). Liefert FMP für einen weiteren Wert 402, stellt das
  Skript ihn ab dem nächsten Lauf selbst auf Yahoo um (`zustand.quelle`).

- **Actions-Minuten gelten je Konto** (30.11.2026): Die 2.000 Freiminuten für
  private Repos teilen sich training-log-data und finance-data. Öffentliche
  Repos kosten nichts – deshalb liegt die Kurs-Action hier.
- **Ohne Intraday-Endpunkt** (Gratisplan, laut Preisseite nur Tagesdaten; nicht
  selbst getestet): Die heutige Kerze entsteht aus
  dem Quote (`open`, `dayHigh`, `dayLow`, `price`), abgeschlossene Tage aus
  `historical-price-eod/full`.
- **TRMNL zeichnet nur bei geänderten Daten neu** (30.11.2026, laut TRMNL-Hilfe): Sind die
  abgerufenen Daten gleich, bleibt das alte Bild stehen. Die Ansicht nach Uhrzeit wechselt
  deshalb nur, weil das Plugin zusätzlich `api.github.com/rate_limit` abfragt (ändert sich bei
  jedem Abruf, zählt nicht gegen das Limit). `stand` hier bleibt bewusst ohne Lauf-Zeitstempel.
- **Ortszeit in Liquid** (30.11.2026): `"now" | date` rendert bei TRMNL in UTC. Berliner Zeit =
  `"now" | date: "%s" | plus: trmnl.user.utc_offset`, danach `date`. Börsenzeiten trotzdem
  nur über die Unix-Felder vergleichen.
- **TRMNL-Markup nicht zu lang** (02.12.2026): Die Vorlage mit 36 KB meldete
  beim Einfügen „Tag '{%' was not properly terminated“, kompakt mit 28,6 KB
  „'if' tag was never closed“, obwohl sie lokal mit Liquid 4.0 bis 5.14
  sauber parst; 35 KB gingen vorher noch. Lange Markups kommen also nicht
  vollständig an (Feld oder Zwischenablage am Handy). Darum zwei Teile je
  unter 16 KB in „Shared“ und „Full“ (`trmnl/kompakt.py`), jeder mit einer
  Kontrollzeile am Ende.
