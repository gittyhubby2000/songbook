// Ein Material in der Blattfläche anzeigen: PDF, Bild, MusicXML, Text, Audio.
// zeige() liefert { art, zoom(), einpassen(), neu(), ende() }.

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
  const { breite, hoehe } = innen(blatt);
  const grund = zustand.ganz && v ? Math.min(breite, hoehe / v) : Math.min(breite, 1100);
  return Math.max(120, Math.floor(grund * zustand.zoom));
}

async function pdf(blatt, bytes, zustand, lebt) {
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
    seiten.push({ seite, rahmen, w: vp.width, v: vp.height / vp.width, gemalt: 0, auftrag: null, sichtbar: false });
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
      s.rahmen.replaceChildren(c);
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
function ladeOsmd() {
  osmdGeladen ||= new Promise((fertig, fehler) => {
    const s = document.createElement('script');
    s.src = 'lib/osmd.min.js';
    s.onload = () => fertig(globalThis.opensheetmusicdisplay);
    s.onerror = () => { osmdGeladen = null; fehler(new Error('Notensatz-Bibliothek konnte nicht geladen werden.')); };
    document.head.append(s);
  });
  return osmdGeladen;
}

function musicXmlText(bytes) {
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

async function musicxml(blatt, bytes, zustand, lebt) {
  const lib = await ladeOsmd();
  if (!lebt()) return null;
  const rahmen = el('div', 'noten');
  blatt.replaceChildren(rahmen);
  const anzeigeBreite = () => Math.max(280, Math.min(innen(blatt).breite, 1100));
  rahmen.style.width = anzeigeBreite() + 'px';
  const osmd = new lib.OpenSheetMusicDisplay(rahmen, { autoResize: false, backend: 'svg', drawTitle: true, drawPartNames: true });
  await osmd.load(musicXmlText(bytes));
  if (!lebt()) return null;
  const anordnen = () => {
    rahmen.style.width = anzeigeBreite() + 'px';
    // auf schmalen Bildschirmen etwas kleiner setzen, damit genug Takte in eine Zeile passen
    osmd.zoom = zustand.zoom * Math.min(1, Math.max(0.6, anzeigeBreite() / 900));
    osmd.render();
  };
  anordnen();
  return { neu: anordnen, ende: () => osmd.clear() };
}

const BILD_TYPEN = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic' };
const AUDIO_TYPEN = { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav' };

export async function zeige(blatt, material, quelle, lebt) {
  const zustand = { zoom: 1, ganz: false };
  const endung = material.datei.split('.').pop().toLowerCase();
  const bytes = await quelle.datei(material.datei);
  if (!lebt()) return null;
  let a;
  if (material.art === 'pdf') a = await pdf(blatt, bytes, zustand, lebt);
  else if (material.art === 'bild') a = await bild(blatt, bytes, BILD_TYPEN[endung] || '', zustand, lebt);
  else if (material.art === 'musicxml') a = await musicxml(blatt, bytes, zustand, lebt);
  else if (material.art === 'akkorde-text' || material.art === 'text' || material.art === 'chart') {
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
    ende: () => a.ende(),
  };
}
