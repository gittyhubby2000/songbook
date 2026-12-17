// PDF erzeugen ohne fremde Bibliothek. Ohne DOM, per Node testbar.
// Text mit Akkorden und Tabs wird als Schrift und Linien gesetzt, Noten und Bilder kommen als JPEG hinein.
import { leseTab, umbrich, teilGroesse, zeichneTeil, stimmungVon } from './tabulatur.js';
import { transponiere, tonart, akkordeIn, istDeutsch, istAkkord } from './akkorde.js';

export const A4 = [595, 842];
const RAND = 44;

// Zeichenbreiten der Helvetica (Tausendstel), ab Leerzeichen bis ~
const WEITEN = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556,
  556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833,
  722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556,
  278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
// Zeichen, die in der PDF-Schrift (WinAnsi) an anderer Stelle liegen
const ANDERS = { '€': 128, '‚': 130, '„': 132, '…': 133, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151 };

const kodiere = text => [...text.replace(/♯/g, '#').replace(/♭/g, 'b')]
  .map(z => (ANDERS[z] ? String.fromCharCode(ANDERS[z]) : z.charCodeAt(0) < 256 ? z : '?')).join('');

export function weite(text, groesse, fett = false) {
  let w = 0;
  for (const z of kodiere(text)) {
    const grund = z.normalize('NFD')[0];        // Ä so breit wie A
    w += WEITEN[grund.charCodeAt(0) - 32] ?? 556;
  }
  return w * groesse / 1000 * (fett ? 1.06 : 1);
}

const zahl = n => Math.round(n * 100) / 100;

// Eine Seite; Koordinaten von oben links
export class Seite {
  constructor(breite = A4[0], hoehe = A4[1]) {
    Object.assign(this, { breite, hoehe, befehle: [`1 0 0 -1 0 ${zahl(hoehe)} cm`], bilder: [] });
  }

  text(x, y, inhalt, { groesse = 11, schrift = 'F1', grau = 0 } = {}) {
    const t = kodiere(inhalt).replace(/[\\()]/g, '\\$&');
    this.befehle.push(`${grau} g BT /${schrift} ${zahl(groesse)} Tf 1 0 0 -1 ${zahl(x)} ${zahl(y)} Tm (${t}) Tj ET`);
  }

  // bild: { daten: Uint8Array (JPEG), breite, hoehe } in Bildpunkten
  bild(bild, x, y, breite, hoehe) {
    this.bilder.push(bild);
    this.befehle.push(`q ${zahl(breite)} 0 0 ${zahl(-hoehe)} ${zahl(x)} ${zahl(y + hoehe)} cm /B${this.bilder.length} Do Q`);
  }
}

// Ein Bild füllt eine Seite: Hoch- oder Querformat je nach Form
export function seiteAusBild(bild, rand = 18) {
  const [b, h] = bild.breite > bild.hoehe ? [A4[1], A4[0]] : A4;
  const s = Math.min((b - 2 * rand) / bild.breite, (h - 2 * rand) / bild.hoehe);
  const seite = new Seite(b, h);
  seite.bild(bild, (b - bild.breite * s) / 2, rand, bild.breite * s, bild.hoehe * s);
  return seite;
}

// „Stift“ für zeichneTeil(): dieselben Aufrufe wie auf dem Bildschirm
function stift(seite, links, oben, s) {
  const x = v => zahl(links + v * s), y = v => zahl(oben + v * s);
  const strich = art => (art === 'saite' ? `0.47 G ${zahl(0.8 * s)} w` : `0 G ${zahl(1.2 * s)} w`);
  return {
    linie(x1, y1, x2, y2, art) { seite.befehle.push(`${strich(art)} ${x(x1)} ${y(y1)} m ${x(x2)} ${y(y2)} l S`); },
    frei(fx, fy, b, h) { seite.befehle.push(`1 g ${x(fx)} ${y(fy)} ${zahl(b * s)} ${zahl(h * s)} re f`); },
    weg(d, art) {
      const aus = [];
      let px = 0, py = 0;
      for (const [, befehl, werte] of d.matchAll(/([MLQqZ])([^MLQqZ]*)/g)) {
        let n = werte.trim().split(/[\s,]+/).filter(Boolean).map(Number);
        if (befehl === 'q') n = [px + n[0], py + n[1], px + n[2], py + n[3]];
        if (befehl === 'M' || befehl === 'L') {
          [px, py] = n;
          aus.push(`${x(px)} ${y(py)} ${befehl === 'M' ? 'm' : 'l'}`);
        } else if (befehl === 'Z') aus.push('h');
        else {                      // quadratische Kurve als kubische
          const [qx, qy, ex, ey] = n;
          aus.push(`${x(px + 2 / 3 * (qx - px))} ${y(py + 2 / 3 * (qy - py))} ${x(ex + 2 / 3 * (qx - ex))} ${y(ey + 2 / 3 * (qy - ey))} ${x(ex)} ${y(ey)} c`);
          px = ex; py = ey;
        }
      }
      seite.befehle.push(art === 'pfeil' ? `0 g ${aus.join(' ')} f` : `${strich(art)} ${aus.join(' ')} S`);
    },
    schrift(tx, ty, text, art) {
      const [groesse, schrift] = { bund: [12, 'F2'], 'bund gehalten': [12, 'F1'], technik: [9.5, 'F1'],
        schluessel: [13, 'F2'], anmerkung: [13, 'F3'] }[art] || [12, 'F1'];
      const halb = art === 'anmerkung' ? 0 : weite(text, groesse, schrift === 'F2') / 2;
      seite.text(Number(x(tx - halb)), Number(y(ty)), text, { groesse: groesse * s, schrift });
    },
  };
}

// Akkordzeile in Worte zerlegen, der Akkord steht über dem ersten Wort
function worte(z, benenne) {
  return z.stuecke.flatMap(s => (s.text.match(/\s*\S+\s*/g) || [s.text])
    .map((text, i) => ({ akkord: i || !s.akkord ? '' : benenne(s.akkord), text })));
}

// Ein Satzversuch mit Schriftfaktor f und ein oder zwei Spalten
function setze({ titel, interpret, dokument, benenne }, f, spalten) {
  const [B, H] = A4, nutz = B - 2 * RAND, steg = 22, spalte = (nutz - steg * (spalten - 1)) / spalten;
  const seiten = [new Seite()];
  let seite = seiten[0], nr = 0, oben = RAND, y = RAND, umgebrochen = false;
  const links = () => RAND + nr * (spalte + steg);
  const platz = hoehe => {
    if (y + hoehe <= H - RAND) return;
    if (++nr >= spalten) {
      seiten.push(seite = new Seite());
      nr = 0;
      oben = RAND;
    }
    y = oben;
  };
  const zeile = (inhalt, hoehe, opt) => { platz(hoehe); y += hoehe; seite.text(links(), y - hoehe * 0.25, inhalt, opt); };

  seite.text(RAND, y + 18, titel, { groesse: 18, schrift: 'F2' });
  y += 24;
  if (interpret) { seite.text(RAND, y + 12, interpret, { groesse: 12, grau: 0.4 }); y += 16; }
  oben = y = y + 8;

  for (const z of dokument.zeilen) {
    if (z.art === 'kopf') { platz(48 * f); if (y > oben) y += 4 * f; zeile(z.text, 17 * f, { groesse: 11.5 * f, schrift: 'F2', grau: 0.35 }); }
    else if (z.art === 'leer') { if (y > oben) y += 9 * f; }
    else if (z.art === 'tab') {
      const tab = leseTab(z.block);
      if (stimmungVon(tab)) zeile(stimmungVon(tab), 13, { groesse: 9, grau: 0.4 });
      // so umbrechen, dass die Bundzahlen lesbar groß bleiben
      const teile = umbrich(tab, Math.floor((nutz / 0.75 - 34) / 10));
      teile.forEach(([von, bis], i) => {
        const letzter = i === teile.length - 1;
        const [b, h] = teilGroesse(tab, von, bis, letzter);
        const s = Math.min(0.8, nutz / b);
        platz(h * s);
        zeichneTeil(tab, von, bis, letzter, stift(seite, links() - 8 * s, y, s));
        y += h * s + 2;
      });
    } else {
      const reihen = [[]];
      let x = 0;
      for (const w of worte(z, benenne)) {
        const b = Math.max(z.mitText ? weite(w.text, 11.5 * f) : 0, w.akkord ? weite(w.akkord, 11 * f, true) + 6 * f : 0);
        if (x + b > spalte && x > 0) { reihen.push([]); x = 0; umgebrochen = true; }
        reihen.at(-1).push({ ...w, x });
        x += b;
      }
      for (const reihe of reihen) {
        const ueber = z.mitAkkord ? 13 * f : 0, unter = z.mitText ? 14 * f : 0;
        platz(ueber + unter + 1);
        for (const w of reihe) {
          if (w.akkord) seite.text(links() + w.x, y + 10.5 * f, w.akkord, { groesse: 11 * f, schrift: 'F2' });
          if (z.mitText && w.text.trim()) seite.text(links() + w.x, y + ueber + 10.5 * f, w.text.replace(/\s+$/, ''), { groesse: 11.5 * f });
        }
        y += ueber + unter + 1;
      }
    }
  }
  return { seiten, umgebrochen };
}

// Möglichst auf eine Seite bringen (etwas kleiner, notfalls zweispaltig), damit man nicht blättern muss
export function seitenAusLied({ titel, interpret = '', dokument, optionen = {} }) {
  const deutscheEingabe = istDeutsch(akkordeIn(dokument)), t = tonart(dokument);
  const benenne = a => (istAkkord(a) ? transponiere(a, { ...optionen, deutscheEingabe, tonart: t }) : a.replace(/^\*/, ''));
  const lied = { titel, interpret, dokument, benenne };
  const mitTabs = dokument.zeilen.some(z => z.art === 'tab');
  const normal = setze(lied, 1, 1);
  if (normal.seiten.length === 1) return normal.seiten;
  for (const [f, spalten] of [[0.92, 1], [1, 2], [0.92, 2], [0.85, 1], [0.85, 2]]) {
    if (spalten === 2 && mitTabs) continue;
    const versuch = setze(lied, f, spalten);
    if (versuch.seiten.length === 1 && (spalten === 1 || !versuch.umgebrochen)) return versuch.seiten;
  }
  return normal.seiten;
}

// Aufbau der Datei: Katalog, Seitenbaum, drei Schriften, dann je Seite Objekt, Inhalt und Bilder
export function schreibePdf(seiten) {
  const objekte = [];                                   // jeweils [Text] oder [Kopf, Daten, Fuß]
  const neu = (...teile) => objekte.push(teile) && objekte.length;
  neu('<< /Type /Catalog /Pages 2 0 R >>');
  neu('');                                              // Seitenbaum, wird unten gefüllt
  for (const f of ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique']) neu(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`);
  const nummern = seiten.map(s => {
    const bilder = s.bilder.map(b => neu(
      `<< /Type /XObject /Subtype /Image /Width ${b.breite} /Height ${b.hoehe} /ColorSpace /DeviceRGB /BitsPerComponent 8 `
      + `/Filter /DCTDecode /Length ${b.daten.length} >>\nstream\n`, b.daten, '\nendstream'));
    const inhalt = s.befehle.join('\n');
    const nrInhalt = neu(`<< /Length ${inhalt.length} >>\nstream\n${inhalt}\nendstream`);
    const xobjekte = bilder.length ? ` /XObject << ${bilder.map((n, i) => `/B${i + 1} ${n} 0 R`).join(' ')} >>` : '';
    return neu(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${zahl(s.breite)} ${zahl(s.hoehe)}] /Contents ${nrInhalt} 0 R `
      + `/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >>${xobjekte} >> >>`);
  });
  objekte[1] = [`<< /Type /Pages /Count ${seiten.length} /Kids [${nummern.map(n => `${n} 0 R`).join(' ')}] >>`];

  const stuecke = [];
  let laenge = 0;
  const schreib = teil => {
    const b = typeof teil === 'string' ? Uint8Array.from(teil, z => z.charCodeAt(0)) : teil;
    stuecke.push(b);
    laenge += b.length;
  };
  schreib('%PDF-1.4\n');
  const stellen = objekte.map((teile, i) => {
    const stelle = laenge;
    schreib(`${i + 1} 0 obj\n`);
    teile.forEach(schreib);
    schreib('\nendobj\n');
    return stelle;
  });
  const tabelle = laenge;
  schreib(`xref\n0 ${objekte.length + 1}\n0000000000 65535 f \n`
    + stellen.map(s => String(s).padStart(10, '0') + ' 00000 n \n').join('')
    + `trailer\n<< /Size ${objekte.length + 1} /Root 1 0 R >>\nstartxref\n${tabelle}\n%%EOF\n`);
  const pdf = new Uint8Array(laenge);
  let wo = 0;
  for (const s of stuecke) { pdf.set(s, wo); wo += s.length; }
  return pdf;
}
