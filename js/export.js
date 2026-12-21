// „Als PDF exportieren“: jedes Material so gesetzt, wie es sich am besten ausdrucken lässt.
//  PDF-Noten      -> die Originaldatei, unverändert
//  Text/Akkorde/Tabs -> A4 aus Schrift und Linien, aktuelle Tonart, möglichst auf einer Seite
//  MusicXML       -> neu auf A4-Seiten gesetzt (mit Transposition), 200 dpi
//  Fotos          -> eine A4-Seite je Bild, hoch oder quer
import { Seite, A4, seiteAusBild, seitenAusLied, schreibePdf, weite } from './druck.js';
import { leseChordPro } from './akkorde.js';
import { dateiName } from './ablage.js';
import { ladeOsmd, musicXmlText, BILD_TYPEN } from './anzeige.js';

const $ = id => document.getElementById(id);
export const exportierbar = m => ['pdf', 'bild', 'musicxml', 'akkorde-text', 'text', 'chart'].includes(m.art);
const reiterName = m => m.notiz && m.quelle === undefined ? m.notiz : m.instrument;

async function jpeg(canvas) {
  const blob = await new Promise(ok => canvas.toBlob(ok, 'image/jpeg', 0.9));
  return { daten: new Uint8Array(await blob.arrayBuffer()), breite: canvas.width, hoehe: canvas.height };
}

// Quelle (Bild, SVG-Bild, ImageBitmap) auf weißen Grund zeichnen
function leinwand(breite, hoehe) {
  const c = document.createElement('canvas');
  c.width = Math.round(breite);
  c.height = Math.round(hoehe);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  return [c, g];
}

async function ausBild(bytes, endung) {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: BILD_TYPEN[endung] || '' }))
    .catch(() => { throw new Error('Dieses Bildformat kann der Browser nicht umwandeln.'); });
  const s = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
  const [c, g] = leinwand(bitmap.width * s, bitmap.height * s);
  g.drawImage(bitmap, 0, 0, c.width, c.height);
  return [seiteAusBild(await jpeg(c))];
}

async function ausMusicXml(bytes, halbtoene) {
  const lib = await ladeOsmd();
  const rahmen = document.createElement('div');
  rahmen.style.cssText = 'position:absolute;left:-10000px;top:0;width:794px';      // A4 bei 96 dpi
  document.body.append(rahmen);
  try {
    const osmd = new lib.OpenSheetMusicDisplay(rahmen, { autoResize: false, backend: 'svg', drawTitle: true, drawPartNames: true,
      pageFormat: 'A4_P', pageBackgroundColor: '#FFFFFF' });
    osmd.TransposeCalculator = new lib.TransposeCalculator();
    await osmd.load(musicXmlText(bytes));
    if (halbtoene) { osmd.Sheet.Transpose = halbtoene; osmd.updateGraphic(); }
    osmd.zoom = 0.62;                 // Notengröße wie im gedruckten Heft: mehrere Zeilen je Seite
    osmd.render();
    const seiten = [];
    for (const svg of rahmen.querySelectorAll('svg')) {
      const { width, height } = svg.getBoundingClientRect();
      const kopie = svg.cloneNode(true);
      kopie.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      kopie.setAttribute('width', width);
      kopie.setAttribute('height', height);
      const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(kopie)], { type: 'image/svg+xml' }));
      const bild = new Image();
      bild.src = url;
      await bild.decode();
      const [c, g] = leinwand(1654, 1654 * height / width);      // 200 dpi
      g.drawImage(bild, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      seiten.push(seiteAusBild(await jpeg(c), 0));
    }
    osmd.clear();
    return seiten;
  } finally {
    rahmen.remove();
  }
}

// für „alle Reiter“: die Seiten vorhandener PDFs als Bilder übernehmen
async function ausPdf(bytes, melde) {
  const dokument = await window.pdfjsLib.getDocument({ data: new Uint8Array(bytes.slice(0)), isEvalSupported: false }).promise;
  const seiten = [];
  for (let n = 1; n <= dokument.numPages; n++) {
    melde(`Seite ${n} von ${dokument.numPages}`);
    const seite = await dokument.getPage(n);
    const punkt = seite.getViewport({ scale: 1 });
    const sicht = seite.getViewport({ scale: 1750 / Math.max(punkt.width, punkt.height) });
    const [c, g] = leinwand(sicht.width, sicht.height);
    await seite.render({ canvasContext: g, viewport: sicht }).promise;
    seiten.push(seiteAusBild(await jpeg(c), 0));
  }
  await dokument.destroy();
  return seiten;
}

async function seitenFuer(song, m, { quelle, optionen }, melde) {
  const bytes = await quelle.datei(m.datei, m.driveId);
  const endung = m.datei.split('.').pop().toLowerCase();
  if (m.art === 'pdf') return ausPdf(bytes, melde);
  if (m.art === 'bild') return ausBild(bytes, endung);
  if (m.art === 'musicxml') return ausMusicXml(bytes, optionen(m).halbtoene);
  const dokument = leseChordPro(new TextDecoder().decode(bytes));
  return seitenAusLied({ titel: song.titel, interpret: song.interpret, dokument, optionen: optionen(m) });
}

// ein einzelnes PDF bleibt unverändert, sonst neu zusammensetzen
async function baue(song, materialien, kontext, melde) {
  if (materialien.length === 1 && materialien[0].art === 'pdf') {
    return new Uint8Array(await kontext.quelle.datei(materialien[0].datei, materialien[0].driveId));
  }
  const seiten = [];
  for (const [i, m] of materialien.entries()) {
    const reiter = materialien.length > 1 ? `Reiter ${i + 1} von ${materialien.length}: ` : '';
    melde(reiter + reiterName(m));
    seiten.push(...await seitenFuer(song, m, kontext, t => melde(reiter + t)));
  }
  return schreibePdf(seiten.length ? seiten : [new Seite(...A4)]);
}

// Übersichtsseiten einer Liste: Nr., Titel, Interpret, Tonart, Tempo, Seite im PDF, darunter ggf. die Notiz
const kuerze = (text, breite, groesse) => {
  let t = text || '';
  while (t && weite(t, groesse) > breite) t = t.slice(0, -1);
  return t.length < (text || '').length ? t.trimEnd() + '…' : t;
};
export function uebersichtsSeiten(titel, zeilen, datum) {
  const seiten = [];
  let s = null, y = 0;
  const neueSeite = erste => {
    s = new Seite(...A4);
    seiten.push(s);
    y = 56;
    if (erste) {
      s.text(44, y, titel, { groesse: 20, schrift: 'F2' });
      s.text(44, y + 18, `${zeilen.length} Songs · ${datum}`, { groesse: 10, grau: 0.4 });
      y += 44;
    }
    for (const [x, t] of [[44, 'Nr.'], [72, 'Titel'], [290, 'Interpret'], [440, 'Tonart'], [488, 'BPM'], [528, 'Seite']]) s.text(x, y, t, { groesse: 9, schrift: 'F2', grau: 0.4 });
    y += 8;
  };
  neueSeite(true);
  for (const z of zeilen) {
    const hoehe = z.notiz ? 31 : 19;
    if (y + hoehe > A4[1] - 50) neueSeite(false);
    y += 15;
    s.text(44, y, String(z.nr), { groesse: 11 });
    s.text(72, y, kuerze(z.titel, 212, 11), { groesse: 11, schrift: 'F2' });
    s.text(290, y, kuerze(z.interpret, 142, 10), { groesse: 10 });
    s.text(440, y, z.tonart || '', { groesse: 10 });
    s.text(488, y, z.bpm ? String(z.bpm) : '', { groesse: 10 });
    s.text(528, y, z.seite ? String(z.seite) : '', { groesse: 10 });
    if (z.notiz) { y += 11; s.text(72, y, kuerze(z.notiz.replace(/\s+/g, ' '), 460, 8.5), { groesse: 8.5, schrift: 'F3', grau: 0.35 }); }
    y += 4;
  }
  return seiten;
}

export function exportDialog() {
  const dialog = $('export');
  let auftrag = null, lauf = 0;

  const status = (text, fehler = false) => {
    $('export-status').textContent = text;
    $('export-status').classList.toggle('fehler', fehler);
  };

  async function erstelle(materialien, name) {
    const nr = ++lauf, { song, kontext } = auftrag;
    $('export-wahl').hidden = true;
    status('Erstellt das PDF …');
    try {
      const pdf = await baue(song, materialien, kontext, t => nr === lauf && status('Erstellt das PDF … ' + t));
      if (nr !== lauf) return;
      auftrag.datei = new File([pdf], dateiName(name) + '.pdf', { type: 'application/pdf' });
      status(`Fertig: ${auftrag.datei.name}`);
      $('export-speichern').hidden = false;
    } catch (fehler) {
      console.error(fehler);
      if (nr === lauf) status(fehler.message, true);
    }
  }

  async function erstelleListe(mitNoten) {
    const nr = ++lauf, { liste } = auftrag;
    $('export-wahl').hidden = true;
    status('Erstellt das PDF …');
    try {
      const teile = [];                                               // je Song: { zeile, seiten }
      for (const [i, song] of liste.songs.entries()) {
        const info = liste.info(song), zeile = { nr: i + 1, titel: song.titel, interpret: song.interpret || song.komponist || '', ...info };
        let seiten = [];
        const m = mitNoten && liste.waehle(song);
        if (m) {
          status(`Erstellt das PDF … ${i + 1} von ${liste.songs.length}: ${song.titel}`);
          try { seiten = await seitenFuer(song, m, liste.kontext, () => {}); } catch (f) { console.warn(song.titel, f); }
        }
        teile.push({ zeile, seiten });
        if (nr !== lauf) return;
      }
      const zeilenFuer = start => {
        let s = start;
        return teile.map(t => { const z = { ...t.zeile, seite: t.seiten.length ? s : '' }; s += t.seiten.length; return z; });
      };
      const datum = new Date().toLocaleDateString('de-DE');
      const anzahl = uebersichtsSeiten(liste.name, zeilenFuer(1), datum).length;
      const seiten = [...uebersichtsSeiten(liste.name, zeilenFuer(anzahl + 1), datum), ...teile.flatMap(t => t.seiten)];
      const pdf = schreibePdf(seiten);
      if (nr !== lauf) return;
      auftrag.datei = new File([pdf], dateiName(liste.name) + '.pdf', { type: 'application/pdf' });
      status(`Fertig: ${auftrag.datei.name} (${seiten.length} Seiten)`);
      $('export-speichern').hidden = false;
    } catch (fehler) {
      console.error(fehler);
      if (nr === lauf) status(fehler.message, true);
    }
  }

  // Auf dem iPad über „Teilen“ (dort z. B. „In Dateien sichern“), sonst als Download
  $('export-speichern').addEventListener('click', async () => {
    const datei = auftrag.datei;
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [datei] })) {
      try { await navigator.share({ files: [datei] }); dialog.close(); } catch (f) { if (f.name !== 'AbortError') status(f.message, true); }
      return;
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(datei);
    link.download = datei.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    dialog.close();
  });
  $('export-dieser').addEventListener('click', () => {
    if (auftrag.liste) return erstelleListe(false);
    const m = auftrag.material;
    erstelle([m], `${auftrag.song.titel} - ${reiterName(m)}`);
  });
  $('export-alle').addEventListener('click', () => auftrag.liste ? erstelleListe(true) : erstelle(auftrag.song.materialien.filter(exportierbar), auftrag.song.titel));
  $('export-schliessen').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { lauf++; });

  return {
    // liste: { name, songs, info(song) -> { tonart, bpm, notiz }, waehle(song) -> Material | null, kontext }
    oeffneListe(liste) {
      auftrag = { liste };
      $('export-titel').textContent = `Liste „${liste.name}“ als PDF`;
      $('export-speichern').hidden = true;
      $('export-wahl').hidden = false;
      $('export-dieser').textContent = `Nur Übersicht (${liste.songs.length} Songs)`;
      $('export-alle').hidden = false;
      $('export-alle').textContent = 'Übersicht mit Noten (je Song das wichtigste Blatt)';
      status('');
      dialog.showModal();
    },
    oeffne(song, material, kontext) {
      $('export-titel').textContent = 'Als PDF exportieren';
      auftrag = { song, material, kontext };
      const alle = song.materialien.filter(exportierbar).length;
      $('export-speichern').hidden = true;
      $('export-wahl').hidden = false;
      $('export-dieser').textContent = `Diesen Reiter: ${reiterName(material)}`;
      $('export-alle').hidden = alle < 2;
      $('export-alle').textContent = `Alle ${alle} Reiter in eine Datei`;
      status('');
      dialog.showModal();
      if (alle < 2) $('export-dieser').click();
    },
  };
}
