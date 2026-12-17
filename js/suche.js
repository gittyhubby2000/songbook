// Suche und Filter über den Katalog. Ohne DOM, damit per Node testbar.

export function norm(text) {
  return (text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/ß/g, 'ss').replace(/[’'‘`´]/g, '').replace(/&/g, ' und ').replace(/[^a-z0-9]+/g, ' ').trim();
}

// "Klavier/Gesang/Gitarre" -> Klavier, Gesang, Gitarre; "Leadsheet (C)" -> Leadsheet
export function instrumentTeile(instrument) {
  return (instrument || '').replace(/\([^)]*\)/g, ' ').split(/[/&,]|\bund\b/).map(t => t.trim()).filter(Boolean);
}

export const OHNE_INTERPRET = '\u0000ohne';

export function baueIndex(katalog) {
  const interpreten = new Map(), teile = new Map(), fassungen = new Map();
  const zaehle = (map, k) => map.set(k, (map.get(k) || 0) + 1);
  const eintraege = katalog.songs.map(song => {
    const t = norm(song.titel);
    const e = {
      song, t,
      alles: ' ' + [t, norm(song.interpret), norm(song.komponist)].join(' '),
      teile: new Set(), fassungen: new Set(),
    };
    for (const m of song.materialien) {
      e.fassungen.add(m.instrument);
      for (const teil of instrumentTeile(m.instrument)) e.teile.add(teil);
    }
    zaehle(interpreten, song.interpret || OHNE_INTERPRET);
    for (const x of e.teile) zaehle(teile, x);
    for (const x of e.fassungen) zaehle(fassungen, x);
    return e;
  });
  const nachZahl = map => [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'));
  return {
    eintraege,
    nachId: new Map(katalog.songs.map(s => [s.id, s])),
    hefte: new Map((katalog.hefte || []).map(h => [h.id, h])),
    interpreten: [...interpreten].filter(([n]) => n !== OHNE_INTERPRET)
      .sort((a, b) => a[0].localeCompare(b[0], 'de', { sensitivity: 'base' })),
    ohneInterpret: interpreten.get(OHNE_INTERPRET) || 0,
    teile: nachZahl(teile),
    fassungen: nachZahl(fassungen),
  };
}

// instrument: "teil:Klavier" (kommt irgendwo vor) oder "fassung:Klavier (leicht)" (genau diese)
export function passtInstrument(material, instrument) {
  if (!instrument) return true;
  const i = instrument.indexOf(':');
  const art = instrument.slice(0, i), wert = instrument.slice(i + 1);
  return art === 'fassung' ? material.instrument === wert : instrumentTeile(material.instrument).includes(wert);
}

export function filtere(index, { text = '', interpret = '', instrument = '' } = {}) {
  const q = norm(text);
  const woerter = q ? q.split(' ') : [];
  const i = instrument.indexOf(':');
  const art = instrument.slice(0, i), wert = instrument.slice(i + 1);
  const raenge = [[], [], [], []];   // Titel gleich | Titel beginnt so | Wort im Titel beginnt so | sonst
  for (const e of index.eintraege) {
    if (interpret && (interpret === OHNE_INTERPRET ? e.song.interpret : e.song.interpret !== interpret)) continue;
    if (instrument && !(art === 'fassung' ? e.fassungen : e.teile).has(wert)) continue;
    if (!woerter.every(w => e.alles.includes(w))) continue;
    let rang = 0;
    if (q) rang = e.t === q ? 0 : e.t.startsWith(q) ? 1 : (' ' + e.t).includes(' ' + q) ? 2 : 3;
    raenge[rang].push(e.song);
  }
  return raenge.flat();
}
