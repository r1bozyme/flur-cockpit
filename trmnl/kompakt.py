#!/usr/bin/env python3
"""Erzeugt aus trmnl/cockpit.liquid (Quelle mit Kommentaren) die Einfüge-Fassung
trmnl/einfuegen/cockpit.liquid für TRMNL (Markup → Full).

Warum: TRMNL nimmt lange Vorlagen nicht vollständig an (PR #7 mit 36 KB brach mit
„Tag '{%' was not properly terminated“ ab, 35 KB ging noch). Die Einfüge-Fassung ist
dieselbe Vorlage ohne Kommentare, Einrückung und überflüssige Leerzeichen und muss
unter GRENZE Bytes bleiben. Inhaltlich identisch: test/vorschau.js rendert beide und
vergleicht das HTML.

Aufruf: python3 trmnl/kompakt.py   (nach jeder Änderung an cockpit.liquid)
"""
import re, sys, pathlib

GRENZE = 30000
T = pathlib.Path(__file__).parent
QUELLE, ZIEL = T / "cockpit.liquid", T / "einfuegen" / "cockpit.liquid"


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
    s = QUELLE.read_text(encoding="utf-8")
    k = kompakt(s)
    if k.count("{%") != k.count("%}") or k.count("{{") != k.count("}}"):
        sys.exit("Fehler: Tag-Klammern passen nicht zusammen")
    n = len(k.encode("utf-8"))
    if n >= GRENZE:
        sys.exit(f"Fehler: Einfüge-Fassung hat {n} Bytes, Grenze {GRENZE}")
    ZIEL.parent.mkdir(exist_ok=True)
    ZIEL.write_text(k, encoding="utf-8")
    print(f"{ZIEL.relative_to(T.parent)}: {n} Bytes (Quelle {len(s.encode('utf-8'))})")


if __name__ == "__main__":
    main()
