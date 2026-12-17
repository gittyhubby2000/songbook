// Neue Materialien: Dateinamen und Zusammenführen mit dem Katalog. Ohne DOM.
import { norm } from './suche.js';

// wie datei_name() in Werkzeuge/gemeinsam.py
export function dateiName(s) {
  return s.replace(/[/\\:*?"<>|]+/g, '-').trim().replace(/^\.+|\.+$/g, '').slice(0, 120) || '_';
}

export const ordnerTeile = (interpret, titel) => ['Songs', dateiName(interpret || '_Unbekannt'), dateiName(titel)];

export const ARTEN = { pdf: 'pdf', jpg: 'bild', jpeg: 'bild', png: 'bild', heic: 'bild', mxl: 'musicxml', musicxml: 'musicxml',
  xml: 'musicxml', cho: 'akkorde-text', txt: 'text', mp3: 'audio', m4a: 'audio', wav: 'audio' };

export const artVon = datei => ARTEN[datei.split('.').pop().toLowerCase()] || 'datei';

export function materialAus(e) {
  const datei = e.datei || [...ordnerTeile(e.interpret, e.titel), e.name].join('/');
  const name = datei.split('/').pop().replace(/\.[^.]+$/, '');
  return {
    id: e.driveId ? 'drive:' + e.driveId : 'songs:' + datei,
    instrument: e.instrument || name.split(/ \(| - /)[0],
    art: artVon(datei), datei, vorhanden: true, notiz: name, geprueft: true,
    ...(e.driveId ? { driveId: e.driveId, bearbeitbar: true } : {}),
  };
}

const schluessel = (titel, interpret) => norm(titel) + '|' + norm(interpret);
// wie katalog_bauen.py: Artikel am Anfang zählt beim Sortieren nicht
const sortierTitel = t => norm(t).replace(/^(the|a|an|der|die|das) /, '');

// Fügt selbst angelegte Materialien in den geladenen Katalog ein (verändert die Songliste).
// Was katalog_bauen.py schon aufgenommen hat (gleicher Pfad), bekommt nur die Bearbeiten-Angaben.
export function fuegeEin(katalog, eintraege) {
  if (!eintraege.length) return katalog;
  const nachPfad = new Map(), nachSong = new Map(), nachTitel = new Map();
  for (const s of katalog.songs) {
    nachSong.set(schluessel(s.titel, s.interpret), s);
    const t = norm(s.titel);
    nachTitel.set(t, nachTitel.has(t) ? null : s);
    for (const m of s.materialien) nachPfad.set(m.datei.normalize('NFC'), m);
  }
  for (const e of eintraege) {
    const m = materialAus(e);
    const da = nachPfad.get(m.datei.normalize('NFC'));
    if (da) {
      if (m.driveId) Object.assign(da, { driveId: m.driveId, bearbeitbar: true });
      continue;
    }
    let song = nachSong.get(schluessel(e.titel, e.interpret));
    // ohne Interpret eingegeben -> an den einzigen Song gleichen Titels
    if (!song && !e.interpret) song = nachTitel.get(norm(e.titel)) || undefined;
    if (!song) {
      song = { id: `neu--${norm(e.interpret).replace(/ /g, '-') || '_'}--${norm(e.titel).replace(/ /g, '-')}`,
        titel: e.titel, interpret: e.interpret || '', komponist: '', tonart: '', tags: [], materialien: [] };
      const vor = katalog.songs.findIndex(s => sortierTitel(s.titel) > sortierTitel(song.titel));
      katalog.songs.splice(vor < 0 ? katalog.songs.length : vor, 0, song);
      nachSong.set(schluessel(song.titel, song.interpret), song);
    }
    song.materialien.push(m);
    nachPfad.set(m.datei.normalize('NFC'), m);
  }
  return katalog;
}
