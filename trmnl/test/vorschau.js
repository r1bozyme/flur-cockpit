// Vorschau aller Ansichten mit Beispieldaten: node trmnl/test/vorschau.js
// Rendert cockpit.liquid per Ruby-Liquid (test/render.rb) zu verschiedenen Uhrzeiten und
// macht Screenshots (800 × 480) nach trmnl/test/ausgabe/ (nicht im Repo). Erzeugt vorher
// einfuegen/1-shared + 2-full (kompakt.py) und prüft, dass sie dasselbe HTML liefert. Braucht ruby + gem liquid, playwright.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const T = __dirname, B = path.join(T, 'beispiel'), OUT = path.join(T, 'ausgabe');
fs.mkdirSync(OUT, { recursive: true });
const lies = n => JSON.parse(fs.readFileSync(path.join(B, n + '.json'), 'utf8'));
const basis = { IDX_0: lies('anzeige'), IDX_1: lies('markt'), IDX_2: lies('rules'), IDX_3: lies('snapshot'),
  IDX_4: lies('weekly'), IDX_5: { rate: { remaining: 4990 } }, trmnl: { user: { utc_offset: 3600 } } };
const um = hm => Date.parse(`2026-11-30T${hm}:00+01:00`) / 1000;   // Mo 30.11.2026, Berlin (MEZ)
const faelle = {
  morgen: { test_jetzt: um('07:40') }, tag: { test_jetzt: um('12:00') }, handel: { test_jetzt: um('17:45') },
  abend: { test_jetzt: um('22:30') }, 'abend-wochenschluss': { test_jetzt: um('22:30'), test_ws: true },
  nacht: { test_jetzt: um('23:30') },
  'ohne-kurse': { test_jetzt: um('12:00'), IDX_1: {} },
  'training-veraltet': { test_jetzt: um('12:00'), IDX_0: { ...lies('anzeige'), datum: '2026-11-29' } },
};
(async () => {
  const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 800, height: 480 } });
  // Einfüge-Fassung neu erzeugen und prüfen, dass sie dasselbe HTML liefert wie die Quelle
  execFileSync('python3', [path.join(T, '..', 'kompakt.py')], { stdio: 'inherit' });
  // TRMNL setzt „Shared“ vor „Full“: beide Teile zusammen rendern
  const E = path.join(T, '..', 'einfuegen'), kompaktDatei = path.join(OUT, 'kompakt.liquid');
  fs.writeFileSync(kompaktDatei, fs.readFileSync(path.join(E, '1-shared.liquid'), 'utf8') + fs.readFileSync(path.join(E, '2-full.liquid'), 'utf8'));
  const norm = f => fs.readFileSync(f, 'utf8').replace(/<!-- Ende Teil [^>]*-->/g, '').replace(/>\s+</g, '><').replace(/\s+/g, ' ');
  const jobs = Object.entries(faelle).map(([n, f]) => [n, 'cockpit.liquid', { ...basis, ...f }]);
  for (const [n, vorlage, v] of jobs) {
    const vj = path.join(OUT, n + '.json'), html = path.join(OUT, n + '.html'), kh = path.join(OUT, n + '.kompakt.html');
    fs.writeFileSync(vj, JSON.stringify(v));
    execFileSync('ruby', [path.join(T, 'render.rb'), path.join(T, '..', vorlage), html, vj]);
    execFileSync('ruby', [path.join(T, 'render.rb'), kompaktDatei, kh, vj]);
    if (norm(html) !== norm(kh)) throw new Error('Einfüge-Fassung weicht ab: ' + n);
    await pg.goto('file://' + html); await pg.waitForTimeout(800);
    await pg.screenshot({ path: path.join(OUT, n + '.png') }); console.log('ok', n);
  }
  await b.close();
})();
