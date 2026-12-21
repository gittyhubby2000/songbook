// Liste offline bereitstellen: lädt alle Materialien der Songs einer Liste in den Zwischenspeicher.
// Ohne DOM, per Node testbar. holen(material) lädt eine Datei (quelle.datei legt sie im Zwischenspeicher ab).

// Welche Materialien gehören dazu? Audio ist oft sehr groß und wird übersprungen; Links sind nur kleine Dateien.
export function offlineMaterialien(songs) {
  const gesehen = new Set(), liste = [];
  for (const s of songs) {
    for (const m of s.materialien || []) {
      if (!m.vorhanden || !m.datei || m.art === 'audio' || gesehen.has(m.datei)) continue;
      gesehen.add(m.datei);
      liste.push(m);
    }
  }
  return liste;
}

export async function ladeOffline(materialien, holen, { parallel = 3, fortschritt = () => {}, abbrechen = () => false } = {}) {
  let naechstes = 0, fertig = 0, bytes = 0;
  const fehler = [];
  async function arbeiter() {
    while (!abbrechen()) {
      const m = materialien[naechstes++];
      if (!m) return;
      try {
        const daten = await holen(m);
        bytes += daten?.byteLength || 0;
      } catch (e) {
        fehler.push({ datei: m.datei, text: e.message });
        if (e.name === 'AnmeldungNoetig') { naechstes = materialien.length; }
      }
      fortschritt(++fertig, materialien.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(parallel, materialien.length) }, arbeiter));
  return { gesamt: materialien.length, fertig, fehler, bytes, abgebrochen: abbrechen() };
}
