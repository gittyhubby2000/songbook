// Text mit Akkorden und Tabs als PDF (A4), ohne fremde Bibliothek. Ohne DOM, per Node testbar.
import { leseTab, umbrich, teilGroesse, zeichneTeil, stimmungVon } from './tabulatur.js';

const BREITE = 595, HOEHE = 842, RAND = 44;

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

// Zeichenbefehle einer Seite; Koordinaten von oben links
class Seite {
  constructor() { this.befehle = [`1 0 0 -1 0 ${HOEHE} cm`]; }
  text(x, y, inhalt, { groesse = 11, schrift = 'F1', grau = 0 } = {}) {
    const t = kodiere(inhalt).replace(/[\\()]/g, '\\$&');
    this.befehle.push(`${grau} g BT /${schrift} ${zahl(groesse)} Tf 1 0 0 -1 ${zahl(x)} ${zahl(y)} Tm (${t}) Tj ET`);
  }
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
      const links2 = art === 'anmerkung' ? 0 : weite(text, groesse, schrift === 'F2') / 2;
      seite.text(Number(x(tx - links2)), Number(y(ty)), text, { groesse: groesse * s, schrift });
    },
  };
}

// Akkordzeilen: Stücke in Worte zerlegen, Akkord über dem ersten Wort
function worte(z) {
  return z.stuecke.flatMap(s => (s.text.match(/\s*\S+\s*/g) || [s.text])
    .map((text, i) => ({ akkord: i ? '' : s.akkord.replace(/^\*/, ''), text })));
}

export function pdfAusLied({ titel, interpret = '', dokument }) {
  const seiten = [new Seite()];
  let seite = seiten[0], y = RAND;
  const nutz = BREITE - 2 * RAND;
  const platz = hoehe => {
    if (y + hoehe <= HOEHE - RAND) return;
    seiten.push(seite = new Seite());
    y = RAND;
  };
  const zeile = (inhalt, hoehe, opt) => { platz(hoehe); y += hoehe; seite.text(RAND, y - hoehe * 0.25, inhalt, opt); };

  zeile(titel, 24, { groesse: 18, schrift: 'F2' });
  if (interpret) zeile(interpret, 16, { groesse: 12, grau: 0.4 });
  y += 8;

  for (const z of dokument.zeilen) {
    if (z.art === 'kopf') { platz(48); y += 4; zeile(z.text, 17, { groesse: 11.5, schrift: 'F2', grau: 0.35 }); }
    else if (z.art === 'leer') y += 9;
    else if (z.art === 'tab') {
      const tab = leseTab(z.block);
      if (stimmungVon(tab)) zeile(stimmungVon(tab), 13, { groesse: 9, grau: 0.4 });
      const teile = umbrich(tab);
      teile.forEach(([von, bis], i) => {
        const [b, h] = teilGroesse(tab, von, bis, i === teile.length - 1);
        const s = Math.min(0.85, nutz / b);
        platz(h * s);
        zeichneTeil(tab, von, bis, i === teile.length - 1, stift(seite, RAND - 8 * s, y, s));
        y += h * s + 2;
      });
    } else {
      // in Zeilen umbrechen, die auf die Seite passen
      const reihen = [[]];
      let x = 0;
      for (const w of worte(z)) {
        const b = Math.max(z.mitText ? weite(w.text, 11.5) : 0, w.akkord ? weite(w.akkord, 11, true) + 6 : 0);
        if (x + b > nutz && x > 0) { reihen.push([]); x = 0; }
        reihen.at(-1).push({ ...w, x });
        x += b;
      }
      for (const reihe of reihen) {
        const oben = z.mitAkkord ? 13 : 0, unten = z.mitText ? 14 : 0;
        platz(oben + unten + 1);
        for (const w of reihe) {
          if (w.akkord) seite.text(RAND + w.x, y + 10.5, w.akkord, { groesse: 11, schrift: 'F2' });
          if (z.mitText && w.text.trim()) seite.text(RAND + w.x, y + oben + 10.5, w.text.replace(/\s+$/, ''), { groesse: 11.5 });
        }
        y += oben + unten + 1;
      }
    }
  }
  return schreibe(seiten);
}

// Aufbau der Datei: Katalog, Seitenbaum, drei Schriften, dann je Seite Objekt und Inhalt
function schreibe(seiten) {
  const schriften = ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique'];
  const objekte = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${seiten.length} /Kids [${seiten.map((_, i) => `${6 + 2 * i} 0 R`).join(' ')}] >>`,
    ...schriften.map(f => `<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`),
  ];
  seiten.forEach((s, i) => {
    const inhalt = s.befehle.join('\n');
    objekte.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${BREITE} ${HOEHE}] /Contents ${7 + 2 * i} 0 R `
      + '/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> >>');
    objekte.push(`<< /Length ${inhalt.length} >>\nstream\n${inhalt}\nendstream`);
  });
  let pdf = '%PDF-1.4\n';
  const stellen = objekte.map((o, i) => {
    const stelle = pdf.length;
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return stelle;
  });
  const tabelle = pdf.length;
  pdf += `xref\n0 ${objekte.length + 1}\n0000000000 65535 f \n`
    + stellen.map(s => String(s).padStart(10, '0') + ' 00000 n \n').join('')
    + `trailer\n<< /Size ${objekte.length + 1} /Root 1 0 R >>\nstartxref\n${tabelle}\n%%EOF\n`;
  return Uint8Array.from(pdf, z => z.charCodeAt(0));
}
