// Listen (Playlists, z. B. „Lehrerband“): geordnete Songs. Ohne DOM, per Node testbar.
//
// Gespeichert wird je Liste ein Eintrag { name, songs: [songId, …] }; gelöschte Listen sind null.
// So können zwei Geräte verschiedene Listen ändern, ohne einander zu überschreiben.

export const neueId = () => Math.random().toString(36).slice(2, 10);

// Aktive Listen, nach Name sortiert: [{ id, name, songs }]
export function aktive(daten) {
  return Object.entries(daten || {})
    .filter(([, l]) => l && l.name)
    .map(([id, l]) => ({ id, name: l.name, songs: [...(l.songs || [])] }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

// Gibt die neue Liste zurück; daten bleibt unverändert
export function neueListe(daten, name) {
  const sauber = name.trim().slice(0, 80);
  if (!sauber) throw new Error('Bitte einen Namen eingeben.');
  if (aktive(daten).some(l => l.name.toLowerCase() === sauber.toLowerCase())) throw new Error('Eine Liste mit diesem Namen gibt es schon.');
  const id = neueId();
  return { id, eintrag: { name: sauber, songs: [] } };
}

export function umbenennen(eintrag, name) {
  const sauber = name.trim().slice(0, 80);
  if (!sauber) throw new Error('Bitte einen Namen eingeben.');
  return { ...eintrag, name: sauber };
}

export const hinzufuegen = (eintrag, songId) =>
  eintrag.songs.includes(songId) ? eintrag : { ...eintrag, songs: [...eintrag.songs, songId] };

export const entfernen = (eintrag, songId) => ({ ...eintrag, songs: eintrag.songs.filter(s => s !== songId) });

// richtung: -1 nach oben, +1 nach unten
export function verschieben(eintrag, songId, richtung) {
  const songs = [...eintrag.songs];
  const von = songs.indexOf(songId), nach = von + richtung;
  if (von < 0 || nach < 0 || nach >= songs.length) return eintrag;
  [songs[von], songs[nach]] = [songs[nach], songs[von]];
  return { ...eintrag, songs };
}

// Ist der Song in dieser Liste? Liefert die Stelle (1-basiert) oder 0
export const stelle = (eintrag, songId) => eintrag.songs.indexOf(songId) + 1;
