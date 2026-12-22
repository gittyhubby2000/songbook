// Suche und Filter über den Katalog. Ohne DOM, damit per Node testbar.

export function norm(text) {
  return (text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/ß/g, 'ss').replace(/[’'‘`´]/g, '').replace(/&/g, ' und ').replace(/[^a-z0-9]+/g, ' ').trim();
}

// "Klavier/Gesang/Gitarre" -> Klavier, Gesang, Gitarre; "Leadsheet (C)" -> Leadsheet
export function instrumentTeile(instrument) {
  return (instrument || '').replace(/\([^)]*\)/g, ' ').split(/[/&,]|\bund\b/).map(t => t.trim()).filter(Boolean);
}

// Die 24 Vorgaben für die Tonart: 12 Dur und 12 Moll (gängige Schreibweisen)
export const TONARTEN_DUR = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const TONARTEN_MOLL = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];
const GRUNDTON = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 };

// Beliebige Schreibweise -> eine der 24 Vorgaben: "a-Moll", "A minor", "Am" -> "Am"; "C#", "Db" -> "Db"; "H" -> "B"; sonst ''
export function normTonart(text) {
  const t = String(text || '').trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  const m = t.match(/^([A-Ha-h])([#b]?)[-\s]*(moll|minor|min|m|dur|major|maj)?(?![A-Za-z])/i);
  if (!m) return '';
  const pc = (GRUNDTON[m[1].toUpperCase()] + { '#': 1, b: -1, '': 0 }[m[2]] + 12) % 12;
  return (/^(moll|minor|min|m)$/i.test(m[3] || '') ? TONARTEN_MOLL : TONARTEN_DUR)[pc];
}
export const tempoBereich = bpm => !bpm ? '' : bpm < 90 ? 'langsam' : bpm < 120 ? 'mittel' : 'schnell';

export const OHNE_INTERPRET = '\u0000ohne';

export function baueIndex(katalog) {
  const interpreten = new Map(), teile = new Map(), fassungen = new Map(), tonarten = new Map();
  const zaehle = (map, k) => map.set(k, (map.get(k) || 0) + 1);
  const eintraege = katalog.songs.map(song => {
    const t = norm(song.titel);
    const e = {
      song, t,
      alles: ' ' + [t, norm(song.interpret), norm(song.komponist)].join(' '),
      teile: new Set(), fassungen: new Set(), tonarten: new Set(),
      bpm: Number(song.bpm) || 0,
    };
    const tn = normTonart(song.tonart);
    if (tn) e.tonarten.add(tn);
    for (const m of song.materialien) {
      e.fassungen.add(m.instrument);
      const mt = normTonart(m.tonart);
      if (mt) e.tonarten.add(mt);
      for (const teil of instrumentTeile(m.instrument)) e.teile.add(teil);
    }
    zaehle(interpreten, song.interpret || OHNE_INTERPRET);
    for (const x of e.teile) zaehle(teile, x);
    for (const x of e.fassungen) zaehle(fassungen, x);
    for (const x of e.tonarten) zaehle(tonarten, x);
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
    tonarten: [...tonarten].sort((a, b) => a[0].localeCompare(b[0])),
    extra: new Map(),               // songId -> { tonart, bpm } aus eigenen Notizen (ergänzt die App nach dem Laden)
  };
}

// instrument: "teil:Klavier" (kommt irgendwo vor) oder "fassung:Klavier (leicht)" (genau diese)
export function passtInstrument(material, instrument) {
  if (!instrument) return true;
  const i = instrument.indexOf(':');
  const art = instrument.slice(0, i), wert = instrument.slice(i + 1);
  return art === 'fassung' ? material.instrument === wert : instrumentTeile(material.instrument).includes(wert);
}

export function filtere(index, { text = '', interpret = '', instrument = '', tonart = '', tempo = '' } = {}) {
  const q = norm(text);
  const woerter = q ? q.split(' ') : [];
  const i = instrument.indexOf(':');
  const art = instrument.slice(0, i), wert = instrument.slice(i + 1);
  const raenge = [[], [], [], []];   // Titel gleich | Titel beginnt so | Wort im Titel beginnt so | sonst
  for (const e of index.eintraege) {
    if (interpret && (interpret === OHNE_INTERPRET ? e.song.interpret : e.song.interpret !== interpret)) continue;
    if (instrument && !(art === 'fassung' ? e.fassungen : e.teile).has(wert)) continue;
    if (tonart || tempo) {
      const x = index.extra?.get(e.song.id);
      const tn = new Set(e.tonarten);
      if (x?.tonart) tn.add(normTonart(x.tonart));
      if (tonart && !tn.has(tonart)) continue;
      if (tempo && tempoBereich(Number(x?.bpm) || e.bpm) !== tempo) continue;
    }
    if (!woerter.every(w => e.alles.includes(w))) continue;
    let rang = 0;
    if (q) rang = e.t === q ? 0 : e.t.startsWith(q) ? 1 : (' ' + e.t).includes(' ' + q) ? 2 : 3;
    raenge[rang].push(e.song);
  }
  return raenge.flat();
}
