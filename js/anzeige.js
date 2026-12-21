// Ein Material in der Blattfläche anzeigen: PDF, Bild, MusicXML, Text mit Akkorden, Audio.
// zeige() liefert { art, zoom(), einpassen(), neu(), ende(), transponierbar, tonart, setze(optionen) }.
import { leseChordPro, transponiere, tonart, akkordeIn, istDeutsch, istAkkord } from './akkorde.js';
import { tabElement } from './tabulatur.js';
import { lesePlan } from './noten.js';
import { ebene } from './anmerkung.js';

const WORKER = 'lib/pdf.worker.min.js';
const MAX_PIXEL = 12e6;              // iPad: sehr große Zeichenflächen bleiben sonst leer

const el = (name, klasse, text) => {
  const e = document.createElement(name);
  if (klasse) e.className = klasse;
  if (text) e.textContent = text;
  return e;
};

const innen = blatt => {
  const s = getComputedStyle(blatt);
  return {
    breite: blatt.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight),
    hoehe: blatt.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom),
  };
};

// Breite eines Blatts mit Seitenverhältnis v = Höhe/Breite
function blattBreite(blatt, v, zustand) {
  let { breite, hoehe } = innen(blatt);
  if (zustand.zwei) breite = Math.floor((breite - 12) / 2);          // zwei Seiten nebeneinander
  const grund = zustand.ganz && v ? Math.min(breite, hoehe / v) : Math.min(breite, 1100);
  return Math.max(120, Math.floor(grund * zustand.zoom));
}

async function pdf(blatt, bytes, zustand, lebt, anm) {
  const lib = globalThis.pdfjsLib;
  lib.GlobalWorkerOptions.workerSrc = WORKER;
  // isEvalSupported: false schließt CVE-2024-4367 (Skript über präparierte Schrift)
  const aufgabe = lib.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
  const doc = await aufgabe.promise;
  if (!lebt()) { aufgabe.destroy(); return null; }

  const seiten = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const seite = await doc.getPage(n);
    const vp = seite.getViewport({ scale: 1 });
    const rahmen = el('div', 'seite');
    rahmen.dataset.seite = n;
    const s = { seite, rahmen, w: vp.width, v: vp.height / vp.width, gemalt: 0, auftrag: null, sichtbar: false, ebene: null };
    if (anm) s.ebene = ebene({ striche: anm.striche(n), werkzeug: anm.werkzeug, geaendert: l => anm.geaendert(n, l), rueckgaengigMerker: anm.merke });
    seiten.push(s);
  }
  if (!lebt()) { aufgabe.destroy(); return null; }

  async function male(s) {
    const breite = parseInt(s.rahmen.style.width, 10);
    if (s.gemalt === breite) return;
    s.gemalt = breite;
    if (s.auftrag) s.auftrag.cancel();
    let dichte = Math.min(window.devicePixelRatio || 1, 2.5);
    dichte = Math.min(dichte, Math.sqrt(MAX_PIXEL / (breite * breite * s.v)));
    const vp = s.seite.getViewport({ scale: (breite / s.w) * dichte });
    const c = document.createElement('canvas');
    c.width = Math.floor(vp.width);
    c.height = Math.floor(vp.height);
    s.auftrag = s.seite.render({ canvasContext: c.getContext('2d', { alpha: false }), viewport: vp });
    try {
      await s.auftrag.promise;
      s.rahmen.replaceChildren(...(s.ebene ? [c, s.ebene.canvas] : [c]));
      s.ebene?.passe();
      s.rahmen.dataset.fertig = '1';
    } catch (e) {
      if (e.name !== 'RenderingCancelledException') throw e;
    }
  }

  function leere(s) {
    if (s.auftrag) s.auftrag.cancel();
    const c = s.rahmen.firstChild;
    if (c) c.width = c.height = 0;
    s.rahmen.replaceChildren();
    delete s.rahmen.dataset.fertig;
    s.gemalt = 0;
  }

  // Nur Seiten in der Nähe des Sichtfensters zeichnen (Speicher)
  const waechter = new IntersectionObserver(eintraege => {
    for (const e of eintraege) {
      const s = seiten[e.target.dataset.seite - 1];
      s.sichtbar = e.isIntersecting;
      if (s.sichtbar) male(s); else leere(s);
    }
  }, { root: blatt, rootMargin: '150% 0px' });

  function anordnen() {
    for (const s of seiten) {
      const b = blattBreite(blatt, s.v, zustand);
      s.rahmen.style.width = b + 'px';
      s.rahmen.style.height = Math.round(b * s.v) + 'px';
      if (s.sichtbar) male(s);
    }
  }

  blatt.replaceChildren(...seiten.map(s => s.rahmen));
  anordnen();
  seiten.forEach(s => waechter.observe(s.rahmen));
  return {
    neu: anordnen,
    ende() { waechter.disconnect(); seiten.forEach(leere); aufgabe.destroy(); },
    zeichnen: {
      an: ein => blatt.classList.toggle('zeichnen', ein),
      leerenSeite: nr => seiten[nr - 1]?.ebene?.leeren(),
    },
  };
}

async function bild(blatt, bytes, typ, zustand, lebt) {
  const url = URL.createObjectURL(new Blob([bytes], { type: typ }));
  const img = el('img', 'bild');
  img.alt = 'Notenblatt';
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('Dieses Bildformat kann der Browser nicht anzeigen.');
  }
  if (!lebt()) { URL.revokeObjectURL(url); return null; }
  const anordnen = () => {
    img.style.width = blattBreite(blatt, img.naturalHeight / img.naturalWidth, zustand) + 'px';
  };
  blatt.replaceChildren(img);
  anordnen();
  return { neu: anordnen, ende: () => URL.revokeObjectURL(url) };
}

let osmdGeladen;
export function ladeOsmd() {
  osmdGeladen ||= new Promise((fertig, fehler) => {
    const s = document.createElement('script');
    s.src = 'lib/osmd.min.js';
    s.onload = () => fertig(globalThis.opensheetmusicdisplay);
    s.onerror = () => { osmdGeladen = null; fehler(new Error('Notensatz-Bibliothek konnte nicht geladen werden.')); };
    document.head.append(s);
  });
  return osmdGeladen;
}

export function musicXmlText(bytes) {
  const b = new Uint8Array(bytes);
  // .mxl ist ein Zip; OSMD erwartet dafür eine Byte-Zeichenkette
  if (b[0] === 0x50 && b[1] === 0x4b) {
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return s;
  }
  const kodierung = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(kodierung).decode(b);
}

// Text mit Akkorden: jedes Stück ist eine kleine Spalte aus Akkord und Text darunter
export function liedElement(dokument, optionen = {}) {
  const deutscheEingabe = istDeutsch(akkordeIn(dokument));
  const t = tonart(dokument);
  const lied = el('div', 'lied');
  if ((optionen.halbtoene || 0) % 12 && dokument.zeilen.some(z => z.art === 'tab')) {
    lied.append(el('div', 'stimmung', 'Die Tabulatur bleibt in der Originallage.'));
  }
  for (const z of dokument.zeilen) {
    if (z.art === 'tab') { lied.append(tabElement(z.block)); continue; }
    if (z.art === 'kopf') { lied.append(el('div', 'abschnitt', z.text)); continue; }
    if (z.art === 'leer') { lied.append(el('div', 'leerzeile')); continue; }
    const zeile = el('div', 'zeile-lied' + (z.mitAkkord ? '' : ' ohne-akkorde') + (z.mitText ? '' : ' nur-akkorde'));
    for (const s of z.stuecke) {
      // am ersten Wort trennen, damit lange Zeilen umbrechen können
      const [erstes, ...rest] = s.text.match(/\s*\S+\s*/g) || [s.text];
      const stueck = el('span', 'stueck');
      if (z.mitAkkord) {
        const bekannt = istAkkord(s.akkord);
        stueck.append(el('span', bekannt ? 'ak' : 'ak notiz',
          bekannt ? transponiere(s.akkord, { ...optionen, deutscheEingabe, tonart: t }) : s.akkord.replace(/^\*/, '')));
      }
      if (z.mitText) stueck.append(el('span', 'tx', erstes || ''));
      zeile.append(stueck);
      for (const wort of rest) {
        const w = el('span', 'stueck');
        if (z.mitAkkord) w.append(el('span', 'ak'));
        w.append(el('span', 'tx', wort));
        zeile.append(w);
      }
    }
    lied.append(zeile);
  }
  return lied;
}

// Link-Datei (.url oder .webloc): Knopf zum Öffnen der Seite in einem neuen Tab
function linkAnsicht(blatt, bytes) {
  const text = new TextDecoder().decode(bytes);
  const adresse = (text.match(/URL=(\S+)/) || text.match(/<string>(https?:[^<]+)<\/string>/) || [])[1];
  const box = el('div', 'link-ansicht');
  if (adresse && /^https?:\/\//.test(adresse)) {
    const knopf = el('a', 'knopf', 'Seite öffnen');
    knopf.href = adresse;
    knopf.target = '_blank';
    knopf.rel = 'noopener noreferrer';
    box.append(knopf, el('div', 'link-adresse', adresse));
  } else {
    box.append(el('div', 'meldung', 'Kein gültiger Link in dieser Datei.'));
  }
  blatt.replaceChildren(box);
  return { neu() {}, ende() {} };
}

// Akkord-Chart (*.chart.json): Abschnitte mit Takten, Takte durch „|“ getrennt
function akkordchart(blatt, bytes, zustand) {
  let daten = null;
  try { daten = JSON.parse(new TextDecoder().decode(bytes)); } catch { daten = null; }
  const male = () => {
    const wurzel = el('div', 'chart');
    if (!daten || !Array.isArray(daten.abschnitte)) {
      wurzel.append(el('div', 'meldung', 'Diese Akkord-Datei lässt sich nicht lesen.'));
    } else {
      wurzel.append(el('h2', 'chart-titel', daten.titel || ''));
      const info = [daten.interpret, daten.tonart && `Tonart ${daten.tonart}${daten.modus === 'minor' ? ' Moll' : ''}`,
        daten.takt, daten.tempo].filter(Boolean).join(' · ');
      if (info) wurzel.append(el('div', 'chart-info', info));
      if (daten.form) wurzel.append(el('div', 'chart-form', daten.form));
      for (const a of daten.abschnitte) {
        const sektion = el('section', 'chart-abschnitt');
        sektion.append(el('h3', 'chart-name', a.n || ''));
        if (a.h) sektion.append(el('div', 'chart-hinweis', a.h));
        const takte = el('div', 'chart-takte');
        for (const takt of String(a.b || '').split('|')) {
          if (takt.trim()) takte.append(el('div', 'chart-takt', takt.trim()));
        }
        sektion.append(takte);
        wurzel.append(sektion);
      }
      if (daten.quelle) wurzel.append(el('div', 'chart-quelle', 'Quelle: ' + daten.quelle));
    }
    wurzel.style.fontSize = 16 * zustand.zoom + 'px';
    blatt.replaceChildren(wurzel);
  };
  male();
  return {
    neu() { blatt.firstChild.style.fontSize = 16 * zustand.zoom + 'px'; },
    ende() {},
  };
}

function akkordtext(blatt, bytes, zustand, spiel) {
  const dokument = leseChordPro(new TextDecoder().decode(bytes));
  const male = () => {
    const lied = liedElement(dokument, spiel);
    lied.style.fontSize = 18 * zustand.zoom + 'px';
    blatt.replaceChildren(lied);
  };
  male();
  return {
    neu() { blatt.firstChild.style.fontSize = 18 * zustand.zoom + 'px'; },
    ende() {},
    transponierbar: akkordeIn(dokument).length ? 'text' : null,
    tonart: tonart(dokument),
    setze(optionen) { spiel = optionen; const oben = blatt.scrollTop; male(); blatt.scrollTop = oben; },
  };
}

async function musicxml(blatt, bytes, zustand, lebt, spiel) {
  const lib = await ladeOsmd();
  if (!lebt()) return null;
  const rahmen = el('div', 'noten');
  blatt.replaceChildren(rahmen);
  const anzeigeBreite = () => Math.max(280, Math.min(innen(blatt).breite, 1100));
  rahmen.style.width = anzeigeBreite() + 'px';
  const osmd = new lib.OpenSheetMusicDisplay(rahmen, { autoResize: false, backend: 'svg', drawTitle: true, drawPartNames: true });
  osmd.TransposeCalculator = new lib.TransposeCalculator();
  await osmd.load(musicXmlText(bytes));
  if (!lebt()) return null;
  let halbtoene = spiel.halbtoene || 0;
  const anordnen = () => {
    rahmen.style.width = anzeigeBreite() + 'px';
    // auf schmalen Bildschirmen etwas kleiner setzen, damit genug Takte in eine Zeile passen
    osmd.zoom = zustand.zoom * Math.min(1, Math.max(0.6, anzeigeBreite() / 900));
    if (osmd.Sheet.Transpose !== halbtoene) {
      osmd.Sheet.Transpose = halbtoene;
      osmd.updateGraphic();
    }
    osmd.render();
  };
  anordnen();
  let zeigerNr = null;                  // Stelle des Zeigers beim Abspielen
  const zeigerAus = () => { if (zeigerNr !== null) osmd.cursor.hide(); zeigerNr = null; };
  return {
    neu() { zeigerAus(); anordnen(); }, ende: () => osmd.clear(), transponierbar: 'noten', tonart: null,
    setze(optionen) { zeigerAus(); halbtoene = optionen.halbtoene || 0; anordnen(); },
    plan: () => lesePlan(osmd, halbtoene),
    zeigeSchritt(nr) {
      const zeiger = osmd.cursor;
      if (zeigerNr === null || nr < zeigerNr) {          // neu beginnen oder Wiederholung: zurück an den Anfang
        zeiger.show();
        zeiger.reset();
        zeigerNr = 0;
      }
      while (zeigerNr < nr) { zeiger.next(); zeigerNr++; }
      const marke = zeiger.cursorElement?.getBoundingClientRect(), sicht = blatt.getBoundingClientRect();
      if (marke && (marke.top < sicht.top || marke.bottom > sicht.bottom - 20)) blatt.scrollTop += marke.top - sicht.top - sicht.height * 0.2;
    },
    zeigerAus,
  };
}

export const BILD_TYPEN = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic' };
const AUDIO_TYPEN = { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav' };

export async function zeige(blatt, material, quelle, lebt, spiel = {}) {
  const zustand = { zoom: 1, ganz: false };
  const endung = material.datei.split('.').pop().toLowerCase();
  const bytes = await quelle.datei(material.datei, material.driveId);
  if (!lebt()) return null;
  let a;
  zustand.zwei = !!spiel.zwei && material.art === 'pdf';
  blatt.classList.toggle('zwei', zustand.zwei);
  blatt.classList.remove('zeichnen');
  if (material.art === 'pdf') a = await pdf(blatt, bytes, zustand, lebt, spiel.anmerkung);
  else if (material.art === 'bild') a = await bild(blatt, bytes, BILD_TYPEN[endung] || '', zustand, lebt);
  else if (material.art === 'musicxml') a = await musicxml(blatt, bytes, zustand, lebt, spiel);
  else if (material.art === 'akkorde-text') a = akkordtext(blatt, bytes, zustand, spiel);
  else if (material.art === 'chart') a = akkordchart(blatt, bytes, zustand);
  else if (material.art === 'link') a = linkAnsicht(blatt, bytes);
  else if (material.art === 'text') {
    const pre = el('pre', 'text', new TextDecoder().decode(bytes));
    blatt.replaceChildren(pre);
    a = { neu: () => { pre.style.fontSize = 15 * zustand.zoom + 'px'; }, ende() {} };
    a.neu();
  } else {
    const url = URL.createObjectURL(new Blob([bytes], { type: AUDIO_TYPEN[endung] || 'application/octet-stream' }));
    let inhalt;
    if (material.art === 'audio') {
      inhalt = el('audio');
      inhalt.controls = true;
      inhalt.src = url;
    } else {
      inhalt = el('div', 'meldung', 'Dieses Format zeigt die App noch nicht an.');
      const link = el('a', 'knopf', 'Datei speichern');
      link.href = url;
      link.download = material.datei.split('/').pop();
      inhalt.append(el('br'), link);
    }
    blatt.replaceChildren(inhalt);
    a = { neu() {}, ende: () => URL.revokeObjectURL(url) };
  }
  if (!a) return null;
  return {
    art: material.art,
    transponierbar: a.transponierbar || null,
    tonart: a.tonart || null,
    setze: optionen => a.setze?.(optionen),
    plan: a.plan,
    zeigeSchritt: a.zeigeSchritt,
    zeigerAus: a.zeigerAus,
    zoom(faktor) {
      zustand.zoom = Math.min(3, Math.max(0.5, zustand.zoom * faktor));
      a.neu();
    },
    // schaltet zwischen „Seitenbreite“ und „ganze Seite“
    einpassen() {
      zustand.ganz = !zustand.ganz;
      zustand.zoom = 1;
      a.neu();
      return zustand.ganz;
    },
    neu: () => a.neu(),
    zeichnen: a.zeichnen || null,
    // zwei Seiten nebeneinander (nur PDF); liefert den neuen Zustand
    zweiSeiten(ein) {
      if (material.art !== 'pdf') return false;
      zustand.zwei = ein;
      blatt.classList.toggle('zwei', ein);
      a.neu();
      return ein;
    },
    ende: () => a.ende(),
  };
}
