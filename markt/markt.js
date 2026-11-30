// markt.js – Kurse für das E-Ink-Display (TRMNL, Private Plugin mit Polling)
//
// Stand 30.11.2026. Läuft im Workflow .github/workflows/markt.yml.
// Aufruf: node markt/markt.js <alt.json> <neu.json>
//   alt.json = bisheriger Stand vom Branch „markt“ (darf fehlen oder {} sein)
//   neu.json = neuer Stand; der Workflow schiebt ihn als markt.json auf „markt“.
// Schreibt nach $GITHUB_OUTPUT „geaendert=1“, wenn sich mehr als stand* geändert hat.
//
// Zusammenspiel:
// - Quelle: Financial Modeling Prep (Gratisplan, 250 Abrufe/Tag je Konto).
//   Key nur als Repo-Secret FMP_KEY, nie im Code oder in Logs.
//   /stable/quote je Wert alle 15 Min. im Handel (heutige Kerze aus open/dayHigh/dayLow/price),
//   /stable/historical-price-eod/full einmal je Tag und Wert (abgeschlossene Tageskerzen).
// - Börsenkalender: markt/nyse.json (Feiertage, verkürzte Tage). Zeiten in New Yorker Zeit
//   rechnen, Texte in Berliner Zeit ausgeben.
// - Leser: TRMNL-Vorlage (Liquid). Sie rechnet nichts: Texte kommen fertig, Charts als
//   SVG-Pfade im Feld 0..1000 × 0..1000 (viewBox="0 0 1000 1000" preserveAspectRatio="none",
//   Linien mit vector-effect="non-scaling-stroke"). Format in markt/DATEN.md.
// - Nur öffentliche Kurse. Keine Positionen, Stückzahlen, Beträge, Schwellen oder Termine:
//   Regelmarken und ● kommen aus finance-data (rules.json, snapshot.json), nicht von hier.
"use strict";
const fs = require("fs");
const path = require("path");

// ---- Einstellungen ----
const WERTE = [
  { sym: "SPY", name: "S&P 500 ETF" },
  { sym: "NIO", name: "NIO" },
  { sym: "BABA", name: "Alibaba" },
  { sym: "GRAB", name: "Grab", quelle: "yahoo" },   // FMP-Gratisplan sperrt GRAB (402, 30.11.)
];
const SLOTS = 21;               // Kerzen im Chart (ca. 1 Monat), feste Länge inkl. heute
const QUOTE_ABSTAND_MIN = 10;   // nie öfter als alle 10 Min. je Wert
const NACHLAUF_MIN = 30;        // nach Schluss noch einmal den Schlusskurs holen
const HIST_PAUSE_H = 2;         // fehlt eine Tageskerze noch bei FMP: frühestens nach 2 h erneut
const MAX_ABRUFE_TAG = 150;     // eigene Obergrenze (FMP: 250 je Konto, das iPad zählt mit)
const SITZUNGEN_VOR = 5;        // so viele kommende Sitzungen mitliefern
const FMP = process.env.FMP_BASIS || "https://financialmodelingprep.com/stable";   // FMP_BASIS nur für Tests

const YAHOO = process.env.YAHOO_BASIS || "https://query1.finance.yahoo.com/v8/finance/chart";   // YAHOO_BASIS nur für Tests
const NYSE = JSON.parse(fs.readFileSync(path.join(__dirname, "nyse.json"), "utf8"));
const VERKUERZT = new Set(NYSE.verkuerzt);

// ---- Zeit ----
const pad = n => String(n).padStart(2, "0");
function teile(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", weekday: "short",
  }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return {
    iso: `${p.year}-${p.month}-${p.day}`, h: +p.hour, m: +p.minute, s: +p.second,
    wd: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday),
  };
}
const ny = ms => teile(ms, "America/New_York");
const be = ms => teile(ms, "Europe/Berlin");
// Wanduhrzeit in einer Zone -> Unix-ms
function wandZuMs(iso, h, m, tz) {
  const ziel = Date.parse(`${iso}T${pad(h)}:${pad(m)}:00Z`);
  const wand = t => { const q = teile(t, tz); return Date.parse(`${q.iso}T${pad(q.h)}:${pad(q.m)}:${pad(q.s)}Z`); };
  let t = ziel;
  for (let i = 0; i < 3; i++) t = ziel - (wand(t) - t);
  return t;
}
function offset(ms, tz) {   // "+01:00"
  const q = teile(ms, tz);
  const min = Math.round((Date.parse(`${q.iso}T${pad(q.h)}:${pad(q.m)}:${pad(q.s)}Z`) - Math.floor(ms / 1000) * 1000) / 60000);
  const a = Math.abs(min);
  return (min < 0 ? "-" : "+") + pad(Math.floor(a / 60)) + ":" + pad(a % 60);
}
function isoBerlin(ms) {
  const q = be(ms);
  return `${q.iso}T${pad(q.h)}:${pad(q.m)}:${pad(q.s)}${offset(ms, "Europe/Berlin")}`;
}
const hhmm = ms => { const q = be(ms); return `${pad(q.h)}:${pad(q.m)}`; };
const WT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const tm = iso => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
function plusTage(iso, n) {
  const d = new Date(Date.parse(iso + "T12:00:00Z") + n * 864e5);
  return d.toISOString().slice(0, 10);   // reine Kalenderrechnung auf 12:00 UTC, kein Uhrzeit-Bezug
}
const wochentag = iso => new Date(Date.parse(iso + "T12:00:00Z")).getUTCDay();

// ---- Börsenkalender ----
function sitzung(iso) {
  const wd = wochentag(iso);
  if (wd === 0 || wd === 6 || NYSE.geschlossen[iso]) return null;
  const verk = VERKUERZT.has(iso);
  const auf = wandZuMs(iso, 9, 30, "America/New_York");
  const zu = wandZuMs(iso, verk ? 13 : 16, 0, "America/New_York");
  return { datum: iso, auf, zu, verkuerzt: verk };
}
function sitzungVor(iso) {   // letzte Sitzung vor diesem NY-Kalendertag
  for (let i = 1; i <= 14; i++) { const d = plusTage(iso, -i); if (sitzung(d)) return d; }
  return null;
}
function istWochenschluss(iso) {   // letzter Handelstag seiner Woche Mo–Fr
  for (let d = plusTage(iso, 1); wochentag(d) !== 6 && wochentag(d) !== 0; d = plusTage(d, 1)) {
    if (sitzung(d)) return false;
  }
  return true;
}
function tagText(ms, jetzt) {
  const a = be(ms).iso, h = be(jetzt).iso;
  if (a === h) return "heute";
  if (a === plusTage(h, 1)) return "morgen";
  return WT[wochentag(a)] + " " + tm(a);
}
function sitzungAus(s, jetzt) {
  return {
    datum: s.datum,
    oeffnetUnix: Math.round(s.auf / 1000),
    schliesstUnix: Math.round(s.zu / 1000),
    oeffnetText: hhmm(s.auf),
    schliesstText: hhmm(s.zu),
    tagText: tagText(s.auf, jetzt),
    verkuerzt: s.verkuerzt,
    wochenschluss: istWochenschluss(s.datum),
  };
}
function boerse(jetzt) {
  const heuteNy = ny(jetzt).iso;
  const liste = [];
  for (let i = -10; i <= 20; i++) { const s = sitzung(plusTage(heuteNy, i)); if (s) liste.push(s); }
  const letzte = liste.filter(s => s.zu <= jetzt).pop() || null;          // zuletzt abgeschlossen
  const kommend = liste.filter(s => s.zu > jetzt).slice(0, SITZUNGEN_VOR); // laufend oder kommend
  const lauf = kommend[0] && kommend[0].auf <= jetzt ? kommend[0] : null;
  const naechste = kommend.find(s => s.auf > jetzt) || null;
  const feiertag = NYSE.geschlossen[heuteNy] || null;
  let status, text;
  if (lauf) {
    status = "offen";
    text = `US-Börse offen · bis ${hhmm(lauf.zu)}` + (lauf.verkuerzt ? " (verkürzt)" : "");
  } else {
    status = letzte && be(letzte.zu).iso === be(jetzt).iso ? "nachSchluss" : "geschlossen";
    const vor = feiertag ? `${feiertag} · ` : "";
    text = naechste
      ? `${vor}US-Börse geschlossen · öffnet ${tagText(naechste.auf, jetzt)} ${hhmm(naechste.auf)}`.replace("öffnet heute ", "öffnet ")
      : `${vor}US-Börse geschlossen`;
  }
  return {
    status, text, feiertag,
    letzte: letzte ? sitzungAus(letzte, jetzt) : null,
    sitzungen: kommend.map(s => sitzungAus(s, jetzt)),
    kalenderBis: NYSE.bisEinschliesslich,
    _lauf: lauf, _letzte: letzte,
  };
}

// ---- Zahlen ----
const de = (x, d = 2) => x == null || !isFinite(x) ? "–"
  : x.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
const usd = x => x == null ? "–" : de(x) + " $";
const MINUS = "−";
const proz = x => x == null || !isFinite(x) ? "–"
  : (x > 0 ? "+" : x < 0 ? MINUS : "±") + de(Math.abs(x), 1) + " %";
const r4 = x => x == null ? null : Math.round(x * 1e4) / 1e4;
const r1 = x => Math.round(x * 10) / 10;

// ---- FMP ----
let abrufe = 0;
async function fmp(pfad, params) {
  const key = process.env.FMP_KEY;
  if (!key) { const e = new Error("FMP_KEY fehlt (Repo-Secret)"); e.key = true; throw e; }
  const q = new URLSearchParams({ ...params, apikey: key });
  abrufe++;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(`${FMP}/${pfad}?${q}`, { signal: ctl.signal });
    const txt = await r.text();
    let j; try { j = JSON.parse(txt); } catch (e) { j = null; }
    if (!r.ok || !Array.isArray(j)) {
      const msg = (j && (j["Error Message"] || j.message)) || txt.slice(0, 160);
      const e = new Error(`${pfad} ${params.symbol}: HTTP ${r.status} ${String(msg).replace(key, "***")}`);
      e.limit = r.status === 429 || /limit/i.test(msg);
      e.key = r.status === 401;
      e.plan = r.status === 402 || /premium|subscription|plan/i.test(msg);
      throw e;
    }
    return j;
  } finally { clearTimeout(t); }
}

// ---- Yahoo (Ersatz für Werte, die der FMP-Gratisplan sperrt) ----
// Inoffizielle, schlüsselfreie Schnittstelle. Ein Abruf liefert Tageskerzen und aktuellen Kurs.
async function yahoo(sym, heuteNy) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(`${YAHOO}/${encodeURIComponent(sym)}?range=3mo&interval=1d`,
      { signal: ctl.signal, headers: { "User-Agent": "Mozilla/5.0 (markt-bot)" } });
    if (!r.ok) throw new Error(`yahoo ${sym}: HTTP ${r.status}`);
    const res = (await r.json()).chart.result[0];
    const m = res.meta, ts = res.timestamp || [], qq = res.indicators.quote[0];
    const tage = ts.map((t, i) => ({ datum: ny(t * 1000).iso, o: qq.open[i], h: qq.high[i], l: qq.low[i], c: qq.close[i] }))
      .filter(k => [k.o, k.h, k.l, k.c].every(v => typeof v === "number"));
    const zeit = (m.regularMarketTime || 0) * 1000;
    const sitzung = zeit ? ny(zeit).iso : null;
    const kerzen = tage.filter(k => k.datum < heuteNy)
      .map(k => ({ datum: k.datum, o: r4(k.o), h: r4(k.h), l: r4(k.l), c: r4(k.c) })).slice(-SLOTS);
    const bar = tage.filter(k => k.datum === sitzung).pop();
    const vor = tage.filter(k => sitzung && k.datum < sitzung).pop();
    let q = null;
    if (typeof m.regularMarketPrice === "number" && zeit) {
      const vortag = vor ? vor.c : null;
      q = {
        kurs: r4(m.regularMarketPrice), vortag: r4(vortag), eroeffnung: r4(bar ? bar.o : null),
        tagHoch: r4(m.regularMarketDayHigh ?? (bar && bar.h)), tagTief: r4(m.regularMarketDayLow ?? (bar && bar.l)),
        aenderungProz: vortag ? r4((m.regularMarketPrice / vortag - 1) * 100) : null,
        zeitUnix: Math.round(zeit / 1000), sitzung,
      };
    }
    return { kerzen, q };
  } finally { clearTimeout(t); }
}

// ---- Chart: Kerzen und Linie im Feld 0..1000 ----
function chart(kerzen) {   // kerzen: [{datum,o,h,l,c,heute?}] alt -> neu, Länge <= SLOTS
  const n = SLOTS, leer = { tief: null, hoch: null, text: "–", dochte: "", hohl: "", voll: "", heuteDocht: "", heuteKoerper: "", heuteSteigt: null, linie: "", punkte: [] };
  if (!kerzen.length) return leer;
  const tief = Math.min(...kerzen.map(k => k.l)), hoch = Math.max(...kerzen.map(k => k.h));
  const span = hoch - tief || Math.max(hoch * 0.01, 0.01);
  const Y = v => r1(1000 - (v - tief) / span * 1000);
  const schritt = 1000 / n, breite = r1(schritt * 0.6);
  const start = n - kerzen.length;   // rechtsbündig, links leere Slots
  const d = [], hohl = [], voll = [], pts = [];
  let hDocht = "", hKoerper = "", hSteigt = null;
  kerzen.forEach((k, i) => {
    const x = r1((start + i + 0.5) * schritt);
    const steigt = k.c >= k.o;
    let top = Y(Math.max(k.o, k.c)), bot = Y(Math.min(k.o, k.c));
    if (bot - top < 4) { const m = (top + bot) / 2; top = r1(m - 2); bot = r1(m + 2); }
    const docht = `M${x} ${Y(k.h)}V${Y(k.l)}`;
    const koerper = `M${r1(x - breite / 2)} ${top}h${breite}v${r1(bot - top)}h${-breite}Z`;
    if (k.heute) { hDocht = docht; hKoerper = koerper; hSteigt = steigt; }
    else { d.push(docht); (steigt ? hohl : voll).push(koerper); }
    pts.push([x, Y(k.c)]);
  });
  return {
    tief: r4(tief), hoch: r4(hoch), text: `H ${de(hoch)} · T ${de(tief)}`,
    dochte: d.join(""), hohl: hohl.join(""), voll: voll.join(""),
    heuteDocht: hDocht, heuteKoerper: hKoerper, heuteSteigt: hSteigt,
    linie: monoton(pts), punkte: pts.map(p => p[1]),
  };
}
// Monotone kubische Kurve (Fritsch–Carlson): weich, ohne Überschwingen (MUSTER.md, „Geglättete Verläufe“)
function monoton(p) {
  if (p.length < 2) return p.length ? `M${p[0][0]} ${p[0][1]}` : "";
  const n = p.length, dx = [], m = [], t = new Array(n);
  for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0]; m[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = `M${p[0][0]} ${p[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${r1(p[i][0] + h)} ${r1(p[i][1] + t[i] * h)} ${r1(p[i + 1][0] - h)} ${r1(p[i + 1][1] - t[i + 1] * h)} ${p[i + 1][0]} ${p[i + 1][1]}`;
  }
  return d;
}
// Tagesspanne fürs Abendbild: Balken von min(Tief, Vortag) bis max(Hoch, Vortag), Positionen 0..1000
function spanneTag(q) {
  if (!q || q.kurs == null || q.tagTief == null || q.tagHoch == null) return { tief: null, hoch: null, posKurs: null, posVortag: null };
  const vals = [q.tagTief, q.tagHoch, q.kurs].concat(q.vortag != null ? [q.vortag] : []);
  const lo = Math.min(...vals), hi = Math.max(...vals), sp = hi - lo || 1;
  const pos = v => v == null ? null : Math.round((v - lo) / sp * 1000);
  return { tief: r4(lo), hoch: r4(hi), posKurs: pos(q.kurs), posVortag: pos(q.vortag) };
}

// ---- Hauptlauf ----
async function main() {
  const [altPfad, neuPfad] = process.argv.slice(2);
  if (!neuPfad) { console.error("Aufruf: node markt/markt.js <alt.json> <neu.json>"); process.exit(2); }
  let alt = {};
  try { alt = JSON.parse(fs.readFileSync(altPfad, "utf8")) || {}; } catch (e) { alt = {}; }
  const jetzt = process.env.MARKT_JETZT ? Date.parse(process.env.MARKT_JETZT) : Date.now();   // nur für Tests
  const b = boerse(jetzt);
  const heuteNy = ny(jetzt).iso;
  const z = alt.zustand && typeof alt.zustand === "object" ? JSON.parse(JSON.stringify(alt.zustand)) : {};
  z.abrufe = z.abrufe && z.abrufe.datum === heuteNy ? z.abrufe : { datum: heuteNy, anzahl: 0 };
  z.histVersuch = z.histVersuch || {};
  const hinweise = [];
  const fehler = [];
  const budget = () => z.abrufe.anzahl + abrufe < MAX_ABRUFE_TAG;

  const werteAlt = alt.werte || {};
  const werte = {};
  for (const w of WERTE) {
    const a = werteAlt[w.sym] || {};
    let kerzen = Array.isArray(a.kerzen) ? a.kerzen.filter(k => k && k.datum) : [];
    let q = a.quote || null;   // {kurs, vortag, eroeffnung, tagHoch, tagTief, aenderung, zeitUnix, sitzung, abrufUnix}

    z.quelle = z.quelle || {};
    const quelle = z.quelle[w.sym] || w.quelle || "fmp";
    const soll0 = sitzungVor(heuteNy);
    const hatBis0 = kerzen.length ? kerzen[kerzen.length - 1].datum : null;
    if (quelle === "yahoo") {
      // ein Abruf für beides: wenn Kerzen fehlen oder ein Kurs fällig ist (gleiche Regeln wie unten)
      const s0 = b._lauf || (b._letzte && jetzt - b._letzte.zu < NACHLAUF_MIN * 6e4 ? b._letzte : null);
      const la = q && q.abrufUnix ? q.abrufUnix * 1000 : 0;
      let faellig = !q || (soll0 && (!hatBis0 || hatBis0 < soll0) && jetzt - la > HIST_PAUSE_H * 36e5 / 4);
      if (q && s0 && jetzt >= s0.auf - 5 * 6e4) faellig = faellig || (b._lauf ? jetzt - la >= QUOTE_ABSTAND_MIN * 6e4 : la < s0.zu + 6e4);
      if (faellig) {
        try {
          const y = await yahoo(w.sym, heuteNy);
          if (y.kerzen.length) kerzen = y.kerzen;
          if (y.q) q = { ...y.q, abrufUnix: Math.round(jetzt / 1000) };
        } catch (e) { fehler.push(e); }
      }
    }

    // 1) Tageskerzen: fehlt die zuletzt abgeschlossene Sitzung, Historie holen
    // Gilt erst ab Mitternacht New York: am Tag selbst kommt die Kerze aus dem Quote,
    // die Historie wird nur nach Datum < heute (NY) übernommen. Daher 1× morgens statt nach Schluss.
    const soll = sitzungVor(heuteNy);
    const hatBis = kerzen.length ? kerzen[kerzen.length - 1].datum : null;
    const versuch = z.histVersuch[w.sym] || 0;
    if (quelle === "fmp" && soll && (!hatBis || hatBis < soll) && jetzt - versuch * 1000 > HIST_PAUSE_H * 36e5 && budget()) {
      z.histVersuch[w.sym] = Math.round(jetzt / 1000);
      try {
        const j = await fmp("historical-price-eod/full", { symbol: w.sym, from: plusTage(heuteNy, -50), to: heuteNy });
        const neu = j.filter(r => r && r.date && r.date < heuteNy && [r.open, r.high, r.low, r.close].every(v => typeof v === "number"))
          .map(r => ({ datum: r.date.slice(0, 10), o: r4(r.open), h: r4(r.high), l: r4(r.low), c: r4(r.close) }))
          .sort((x, y) => x.datum < y.datum ? -1 : 1);
        if (neu.length) kerzen = neu.slice(-SLOTS);
      } catch (e) { if (e.plan) z.quelle[w.sym] = "yahoo"; fehler.push(e); }
    }
    // Sitzung heute schon abgeschlossen und von FMP noch nicht in der Historie: bleibt „heute“-Kerze aus dem Quote

    // 2) Kurs: im Handel alle 15 Min. (Takt), nach Schluss einmal den Schlusskurs
    const s = b._lauf || (b._letzte && jetzt - b._letzte.zu < NACHLAUF_MIN * 6e4 ? b._letzte : null);
    const letzterAbruf = q && q.abrufUnix ? q.abrufUnix * 1000 : 0;
    let holen = false;
    if (!q) holen = true;                                                         // Erstbefüllung
    else if (s && jetzt >= s.auf - 5 * 6e4) {
      if (b._lauf) holen = jetzt - letzterAbruf >= QUOTE_ABSTAND_MIN * 6e4;
      else holen = letzterAbruf < s.zu + 6e4;                                     // Schlusskurs noch nicht geholt
    }
    if (quelle === "fmp" && holen && budget()) {
      try {
        const j = await fmp("quote", { symbol: w.sym });
        const r = j[0];
        if (!r || typeof r.price !== "number") throw new Error(`quote ${w.sym}: leer`);
        const zeit = typeof r.timestamp === "number" ? r.timestamp * 1000 : jetzt;
        q = {
          kurs: r4(r.price), vortag: r4(r.previousClose), eroeffnung: r4(r.open),
          tagHoch: r4(r.dayHigh), tagTief: r4(r.dayLow), aenderungProz: r4(r.changePercentage),
          zeitUnix: Math.round(zeit / 1000), sitzung: ny(zeit).iso, abrufUnix: Math.round(jetzt / 1000),
        };
      } catch (e) { if (e.plan) z.quelle[w.sym] = "yahoo"; fehler.push(e); }   // gesperrter Wert: ab dem nächsten Lauf Yahoo
    }

    // 3) Kerzenreihe: abgeschlossene Tage + Kerze der Quote-Sitzung, falls noch nicht in der Historie
    const reihe = kerzen.slice();
    let heute = null;
    const letzteK = reihe.length ? reihe[reihe.length - 1].datum : "";
    if (q && q.sitzung && q.sitzung > letzteK && [q.eroeffnung, q.tagHoch, q.tagTief, q.kurs].every(v => typeof v === "number" && v > 0)) {
      heute = { datum: q.sitzung, o: q.eroeffnung, h: Math.max(q.tagHoch, q.kurs), l: Math.min(q.tagTief, q.kurs), c: q.kurs, heute: true };
      reihe.push(heute);
    }
    const sicht = reihe.slice(-SLOTS);
    const ch = chart(sicht);

    // Wochenvergleich aus den FMP-Tageskerzen (amtlicher NIO-Wochenschluss: finance-data/weekly.json)
    const montag = iso => plusTage(iso, -((wochentag(iso) + 6) % 7));
    const kursDatum = q && q.sitzung ? q.sitzung : (kerzen.length ? kerzen[kerzen.length - 1].datum : null);
    const vorWoche = kursDatum ? reihe.filter(k => !k.heute && k.datum < montag(kursDatum)).pop() : null;
    const kurs = q ? q.kurs : (kerzen.length ? kerzen[kerzen.length - 1].c : null);

    werte[w.sym] = {
      sym: w.sym, name: w.name, quelle: quelle === "yahoo" ? "Yahoo" : "FMP",
      kurs, kursText: usd(kurs),
      vortag: q ? q.vortag : null, vortagText: usd(q ? q.vortag : null),
      aenderungProz: q ? q.aenderungProz : null, aenderungText: proz(q ? q.aenderungProz : null),
      tagHoch: q ? q.tagHoch : null, tagTief: q ? q.tagTief : null,
      kursDatum, kursDatumText: kursDatum ? tm(kursDatum) : "–",
      kursStand: q && q.zeitUnix ? isoBerlin(q.zeitUnix * 1000) : null,
      kursStandUnix: q ? q.zeitUnix : null,
      kursStandText: q && q.zeitUnix ? hhmm(q.zeitUnix * 1000) : "–",
      spanne: ch.tief == null ? { tief: null, hoch: null, text: "–" } : { tief: ch.tief, hoch: ch.hoch, text: ch.text },
      svg: { dochte: ch.dochte, hohl: ch.hohl, voll: ch.voll, heuteDocht: ch.heuteDocht, heuteKoerper: ch.heuteKoerper, heuteSteigt: ch.heuteSteigt, linie: ch.linie },
      kerzenAnzahl: sicht.length,
      heute: heute ? { datum: heute.datum, o: heute.o, h: heute.h, l: heute.l, c: heute.c, steigt: heute.c >= heute.o } : null,
      tagSpanne: spanneTag(q),
      woche: vorWoche && kurs != null
        ? { vorDatum: vorWoche.datum, vorClose: vorWoche.c, vorText: `${tm(vorWoche.datum)}: ${usd(vorWoche.c)}`, aenderungProz: r4((kurs / vorWoche.c - 1) * 100), aenderungText: proz((kurs / vorWoche.c - 1) * 100) }
        : { vorDatum: null, vorClose: null, vorText: "–", aenderungProz: null, aenderungText: "–" },
      kerzen,
      quote: q,
    };
  }

  z.abrufe.anzahl += abrufe;
  for (const e of fehler) console.error("Fehler:", e.message);
  if (fehler.some(e => e.limit)) hinweise.push("FMP-Tageslimit erreicht");
  else if (fehler.some(e => e.key)) hinweise.push("FMP-Key ungültig oder fehlt");
  else if (fehler.some(e => e.plan)) hinweise.push("FMP: Abruf im Gratisplan gesperrt");
  else if (fehler.length) hinweise.push("Kurse zum Teil nicht erreichbar");
  if (!budget()) hinweise.push("Eigenes Abruflimit für heute erreicht");
  if (b.sitzungen.length < 2) hinweise.push("Börsenkalender läuft aus (nyse.json)");

  const neu = {
    v: 1,
    datum: be(jetzt).iso,
    stand: isoBerlin(jetzt),
    standUnix: Math.round(jetzt / 1000),
    standText: hhmm(jetzt),
    quelle: "Financial Modeling Prep" + (Object.values(werte).some(w => w.quelle === "Yahoo")
      ? " · " + Object.values(werte).filter(w => w.quelle === "Yahoo").map(w => w.sym).join(", ") + ": Yahoo" : ""),
    hinweise: hinweise.slice(0, 2),
    boerse: { status: b.status, text: b.text, feiertag: b.feiertag, letzte: b.letzte, sitzungen: b.sitzungen, kalenderBis: b.kalenderBis },
    reihenfolge: WERTE.map(w => w.sym),
    werte,
    zustand: z,
  };

  const ohneStand = o => JSON.stringify({ ...o, stand: 0, standUnix: 0, standText: 0, datum: 0 });
  const geaendert = ohneStand(neu) !== ohneStand(alt) || neu.datum !== alt.datum;
  fs.writeFileSync(neuPfad, JSON.stringify(neu));
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `geaendert=${geaendert ? 1 : 0}\n`);
  console.log(`${neu.stand} · ${b.text} · FMP-Abrufe dieser Lauf ${abrufe}, heute ${z.abrufe.anzahl} · geändert ${geaendert}` +
    ` · ${fs.statSync(neuPfad).size} Bytes`);
}

main().catch(e => { console.error(e); process.exit(1); });
