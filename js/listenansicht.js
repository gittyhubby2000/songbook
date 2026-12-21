// Oberfläche für Listen: Auswahl in der Seitenleiste, Song zu Listen hinzufügen, Liste bearbeiten.
import { aktive, neueListe, umbenennen, hinzufuegen, entfernen, verschieben, stelle } from './listen.js';

const $ = id => document.getElementById(id);
const el = (name, klasse, text) => {
  const e = document.createElement(name);
  if (klasse) e.className = klasse;
  if (text !== undefined) e.textContent = text;
  return e;
};

const FAVORITEN = 'favoriten';

export const ZULETZT = '#zuletzt';

export function listenAnsicht({ quelle, nachId, aktuellerSong, aktiveListe, setzeAktive, aktualisiere, oeffne, zuletztIds = () => [] }) {
  let daten = {};

  function meldung(id, text, fehler = false) {
    const s = $(id);
    s.hidden = !text;
    s.textContent = text;
    s.classList.toggle('fehler', fehler);
  }

  async function speichere(id, eintrag) {
    // nur die Felder speichern, nicht die beim Lesen dazugekommene id
    const sauber = eintrag && { name: eintrag.name, songs: [...eintrag.songs] };
    daten = { ...daten, [id]: sauber };
    fuelleAuswahl();
    aktualisiere();
    if ($('zu-liste').open) zeigeZuListe();          // offene Dialoge gleich neu aufbauen
    if ($('listen').open) zeigeVerwalten();
    try {
      await quelle().speichereListe(id, sauber);
    } catch (fehler) {
      console.error(fehler);
      meldung('listen-meldung', 'Speichern fehlgeschlagen: ' + fehler.message, true);
    }
  }

  function fuelleAuswahl() {
    const sel = $('liste-wahl'), zuletzt = aktiveListe();
    sel.replaceChildren(new Option('Alle Songs', ''), new Option('🕘 Zuletzt geöffnet', ZULETZT));
    for (const l of aktive(daten)) sel.append(new Option(`${l.name} (${l.songs.length})`, l.id));
    sel.value = daten[zuletzt] || zuletzt === ZULETZT ? zuletzt : '';
    if (sel.value !== zuletzt) setzeAktive('');
    sel.classList.toggle('aktiv', !!sel.value);
  }

  function neueListeAnlegen(name, zuDemSong) {
    const { id, eintrag } = neueListe(daten, name);
    let neu = eintrag;
    if (zuDemSong) neu = hinzufuegen(neu, zuDemSong.id);
    speichere(id, neu);
    setzeAktive(id);
    return id;
  }

  // --- Song zu Listen hinzufügen ---
  function zeigeZuListe() {
    const song = aktuellerSong();
    if (!song) return;
    $('zu-liste-song').textContent = song.titel;
    const wahl = $('zu-liste-wahl');
    wahl.replaceChildren();
    const alle = aktive(daten);
    if (!alle.length) wahl.append(el('p', 'leise', 'Noch keine Liste. Lege unten eine an.'));
    for (const l of alle) {
      const zeile = el('label', 'listen-zeile');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = stelle(l, song.id) > 0;
      box.addEventListener('change', () => {
        const aktuell = daten[l.id];
        speichere(l.id, box.checked ? hinzufuegen(aktuell, song.id) : entfernen(aktuell, song.id));
        meldung('zu-liste-meldung', '');
      });
      zeile.append(box, el('span', '', `${l.name} · ${l.songs.length} ${l.songs.length === 1 ? 'Song' : 'Songs'}`));
      wahl.append(zeile);
    }
    meldung('zu-liste-meldung', '');
    if (!$('zu-liste').open) $('zu-liste').showModal();
  }

  $('zu-liste-anlegen').addEventListener('click', () => {
    try {
      neueListeAnlegen($('zu-liste-neu').value, aktuellerSong());
      $('zu-liste-neu').value = '';
      zeigeZuListe();
    } catch (fehler) {
      meldung('zu-liste-meldung', fehler.message, true);
    }
  });
  $('zu-liste-neu').addEventListener('keydown', e => { if (e.key === 'Enter') $('zu-liste-anlegen').click(); });
  $('zu-liste-fertig').addEventListener('click', () => $('zu-liste').close());

  // --- Liste bearbeiten ---
  function zeigeVerwalten() {
    const id = aktiveListe();
    const l = aktive(daten).find(x => x.id === id);
    const leer = !l;
    $('listen-leer').hidden = !leer;
    $('listen-bearbeiten').hidden = leer;
    meldung('listen-meldung', '');
    if (leer) {
      $('listen-leer').textContent = 'Wähle in der Liste oben eine Liste aus, oder lege eine neue an.';
    } else {
      $('listen-name').value = l.name;
      const reihen = $('listen-songs');
      reihen.replaceChildren();
      if (!l.songs.length) reihen.append(el('li', 'leise', 'Noch keine Songs. Über „♪ Liste“ im Song hinzufügen.'));
      l.songs.forEach((songId, i) => {
        const s = nachId.get(songId);
        const reihe = el('li', 'listen-reihe');
        const name = el('button', 'listen-titel', s ? s.titel : '(nicht mehr im Katalog)');
        name.type = 'button';
        name.disabled = !s;
        name.addEventListener('click', () => { $('listen').close(); oeffne(songId); });
        const knoepfe = el('span', 'listen-knoepfe');
        const knopf = (text, label, f, aus) => {
          const b = el('button', 'knopf klein', text);
          b.type = 'button';
          b.setAttribute('aria-label', label);
          b.disabled = aus;
          b.addEventListener('click', f);
          return b;
        };
        knoepfe.append(
          knopf('▲', 'Nach oben', () => speichere(id, verschieben(l, songId, -1)), i === 0),
          knopf('▼', 'Nach unten', () => speichere(id, verschieben(l, songId, 1)), i === l.songs.length - 1),
          knopf('✕', 'Aus der Liste entfernen', () => speichere(id, entfernen(l, songId)), false),
        );
        reihe.append(name, knoepfe);
        reihen.append(reihe);
      });
    }
    if (!$('listen').open) $('listen').showModal();
  }

  $('listen-knopf').addEventListener('click', zeigeVerwalten);
  $('listen-fertig').addEventListener('click', () => $('listen').close());
  $('listen-name').addEventListener('change', () => {
    const id = aktiveListe();
    try {
      speichere(id, umbenennen(daten[id], $('listen-name').value));
      zeigeVerwalten();
    } catch (fehler) {
      meldung('listen-meldung', fehler.message, true);
    }
  });
  $('listen-loeschen').addEventListener('click', () => {
    const id = aktiveListe();
    if (!daten[id] || !confirm(`Liste „${daten[id].name}“ löschen? Die Songs bleiben im Katalog.`)) return;
    speichere(id, null);
    setzeAktive('');
    $('listen').close();
  });
  $('listen-neu').addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    try {
      neueListeAnlegen(e.target.value);
      e.target.value = '';
      zeigeVerwalten();
    } catch (fehler) {
      meldung('listen-meldung', fehler.message, true);
    }
  });
  $('liste-wahl').addEventListener('change', () => setzeAktive($('liste-wahl').value));
  $('zu-liste').addEventListener('click', zeigeZuListe);

  return {
    async lade() {
      daten = await quelle().listen();
      fuelleAuswahl();
    },
    // Reihenfolge der Songs einer Liste (leer, wenn keine ausgewählt)
    songsDerListe() {
      const id = aktiveListe();
      return id === ZULETZT ? zuletztIds() : daten[id]?.songs || [];
    },
    zeigeZuListe,
    fuelleAuswahl,
    name: () => aktiveListe() === ZULETZT ? 'Zuletzt geöffnet' : daten[aktiveListe()]?.name || '',
    // Songs eines Eintrags der Auswahl (auch „Favoriten“) für Offline-Laden und Export
    songsVon: id => id === ZULETZT ? zuletztIds() : daten[id]?.songs || [],
    favoriten: () => daten[FAVORITEN]?.songs || [],
    // Favoriten: eine feste Liste mit der Kennung „favoriten“
    istFavorit: songId => !!daten[FAVORITEN]?.songs?.includes(songId),
    schalteFavorit(songId) {
      const eintrag = daten[FAVORITEN] || { name: '♥ Favoriten', songs: [] };
      speichere(FAVORITEN, eintrag.songs.includes(songId) ? entfernen(eintrag, songId) : hinzufuegen(eintrag, songId));
      return eintrag.songs.includes(songId) ? false : true;
    },
    // Stelle des Songs in der ausgewählten Liste (1-basiert) oder 0
    stelleVon: songId => { const l = daten[aktiveListe()]; return l ? stelle(l, songId) : 0; },
  };
}
