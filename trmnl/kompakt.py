#!/usr/bin/env python3
"""Erzeugt aus trmnl/cockpit.liquid (Quelle mit Kommentaren) die Einfüge-Fassung für
TRMNL in zwei Teilen:

  trmnl/einfuegen/1-shared.liquid  -> Markup „Shared“ (Berechnungen, Styles, Bausteine)
  trmnl/einfuegen/2-full.liquid    -> Markup „Full“ (Seite)

Warum: Die Vorlage am Stück kam bei TRMNL nicht vollständig an (36 KB: „Tag '{%' was not
properly terminated“, 28,6 KB kompakt: „'if' tag was never closed“), obwohl sie lokal mit
Liquid 4.0, 5.4, 5.5 und 5.14 sauber parst. TRMNL setzt „Shared“ vor jedes Layout, die
Teile ergeben zusammen genau die Vorlage (ohne Kommentare, Einrückung, überflüssige
Leerzeichen). Jeder Teil endet mit einer Kontrollzeile (HTML-Kommentar), an der man sieht,
dass alles eingefügt wurde.

Aufruf: python3 trmnl/kompakt.py   (test/vorschau.js ruft es selbst auf und prüft,
dass beide Teile zusammen dasselbe HTML liefern wie die Quelle)
"""
import re, sys, pathlib

GRENZE = 16000            # Bytes je Teil
TRENNER = '<div class="ak">'
T = pathlib.Path(__file__).parent
QUELLE, ZIEL = T / "cockpit.liquid", T / "einfuegen"
TEILE = ("1-shared.liquid", "2-full.liquid")


def kompakt(s):
    s = re.sub(r"\{%-?\s*comment\s*-?%\}.*?\{%-?\s*endcomment\s*-?%\}", "", s, flags=re.S)
    zeilen = [z.strip() for z in s.split("\n")]
    zeilen = [z for z in zeilen if z]
    out = zeilen[0]
    for z in zeilen[1:]:
        # Zeilenumbruch fällt weg, wenn ein Whitespace-Control-Tag ihn ohnehin entfernt
        if out.endswith(("-%}", "-}}")) or z.startswith(("{%-", "{{-")):
            out += z
        else:
            out += "\n" + z
    out = re.sub(r"\{%(-?) +", r"{%\1", out)
    out = re.sub(r"(?<=[A-Za-z_\]\"']) +(-?)%\}", r"\1%}", out)  # Leerzeichen bleibt nach Zahlen
    return re.sub(r"\{%.*?%\}|\{\{.*?\}\}", _tag, out, flags=re.S) + "\n"


def _tag(m):
    # Innerhalb eines Tags: Leerzeichen um | , und nach : weg (nicht in Zeichenketten)
    teile = re.split(r'("[^"]*"|\'[^\']*\')', m.group(0))
    for i in range(0, len(teile), 2):
        teile[i] = re.sub(r"\s*([|,])\s*", r"\1", teile[i])
        teile[i] = re.sub(r":\s+", ":", teile[i])
    return "".join(teile)


def main():
    k = kompakt(QUELLE.read_text(encoding="utf-8"))
    if k.count("{%") != k.count("%}") or k.count("{{") != k.count("}}"):
        sys.exit("Fehler: Tag-Klammern passen nicht zusammen")
    if k.count(TRENNER) != 1:
        sys.exit("Fehler: Trennstelle nicht eindeutig")
    i = k.index(TRENNER)
    teile = [k[:i].rstrip("\n") + "\n<!-- Ende Teil 1 (Shared) -->\n",
             k[i:].rstrip("\n") + "\n<!-- Ende Teil 2 (Full) -->\n"]
    ZIEL.mkdir(exist_ok=True)
    for name, t in zip(TEILE, teile):
        n = len(t.encode("utf-8"))
        if n >= GRENZE:
            sys.exit(f"Fehler: {name} hat {n} Bytes, Grenze {GRENZE}")
        (ZIEL / name).write_text(t, encoding="utf-8")
        print(f"einfuegen/{name}: {n} Bytes")


if __name__ == "__main__":
    main()
