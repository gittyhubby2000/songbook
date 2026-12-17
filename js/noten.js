// Aus den gesetzten Noten (OpenSheetMusicDisplay) einen Zeitplan zum Abspielen machen.
// reihenfolge() und zeitplan() kommen ohne DOM aus und sind per Node testbar.

// takte: [{ zurueck, vor, klammer: [1] | null, klammerEnde }] -> Spielfolge der Taktnummern
export function reihenfolge(takte) {
  const folge = [], gesprungen = new Set();
  let i = 0, anfang = 0, durchgang = 1, klammer = null;
  while (i < takte.length && folge.length < 2000) {
    const t = takte[i];
    if (t.vor && i !== anfang) { anfang = i; durchgang = 1; }
    if (t.klammer) klammer = t.klammer;
    if (klammer && !klammer.includes(durchgang)) {          // diese Klammer gehört zu einem anderen Durchgang
      while (i < takte.length - 1 && !takte[i].klammerEnde && !takte[i + 1].klammer) i++;
      klammer = null;
      i++;
      continue;
    }
    folge.push(i);
    if (t.zurueck && (klammer || !gesprungen.has(i))) {
      gesprungen.add(i);
      durchgang++;
      klammer = null;
      i = anfang;
      continue;
    }
    if (t.klammerEnde || (t.zurueck && !klammer)) {
      if (!t.zurueck || !klammer) { anfang = i + 1; durchgang = 1; }
      klammer = null;
    }
    i++;
  }
  return folge;
}

// takte: [{ laenge (in ganzen Noten), bpm, schritte: [{ nr, ab, noten: [{ midi, dauer }] }] }]
// -> { bpm, ende, ereignisse: [{ zeit (s), nr, noten: [{ midi, dauer (s) }] }] }
export function zeitplan(takte, folge, standard = 100) {
  const ereignisse = [];
  let zeit = 0, bpm = takte.find(t => t.bpm > 0)?.bpm || standard;
  const anfangsBpm = bpm;
  for (const i of folge) {
    const takt = takte[i];
    if (takt.bpm > 0) bpm = takt.bpm;
    const ganze = 240 / bpm;                                // Sekunden je ganze Note
    for (const s of takt.schritte) {
      ereignisse.push({ zeit: zeit + s.ab * ganze, nr: s.nr, noten: s.noten.map(n => ({ midi: n.midi, dauer: n.dauer * ganze })) });
    }
    zeit += takt.laenge * ganze;
  }
  return { bpm: anfangsBpm, ende: zeit, ereignisse };
}

// Liest Takte, Töne und Wiederholungszeichen aus einer geladenen OSMD-Anzeige
export function lesePlan(osmd, halbtoene = 0) {
  const takte = osmd.Sheet.SourceMeasures.map(m => {
    const zeichen = [...(m.FirstRepetitionInstructions || []), ...(m.LastRepetitionInstructions || [])];
    const klammer = zeichen.find(z => z.type === 3 && z.alignment === 0);
    return {
      laenge: m.Duration.RealValue, bpm: m.TempoInBPM, schritte: [], ab: m.AbsoluteTimestamp.RealValue,
      vor: zeichen.some(z => z.type === 0), zurueck: zeichen.some(z => z.type === 2),
      klammer: klammer ? klammer.endingIndices : null, klammerEnde: zeichen.some(z => z.type === 3 && z.alignment === 1),
    };
  });
  const it = osmd.Sheet.MusicPartManager.getIterator();
  for (let nr = 0; !it.EndReached && nr < 20000; nr++, it.moveToNext()) {
    const takt = takte[it.CurrentMeasureIndex];
    const noten = [];
    for (const stimme of it.CurrentVoiceEntries || []) {
      if (stimme.IsGrace) continue;
      for (const n of stimme.Notes) {
        if (n.isRest() || !n.Pitch) continue;
        const bogen = n.NoteTie;
        if (bogen && bogen.StartNote !== n) continue;       // übergebundene Töne klingen schon
        const dauer = bogen ? bogen.Notes.reduce((s, x) => s + x.Length.RealValue, 0) : n.Length.RealValue;
        // transponierende Instrumente klingen anders als notiert
        const stimmung = n.ParentStaff?.ParentInstrument?.PlaybackTranspose || 0;
        noten.push({ midi: n.halfTone + 12 + stimmung + halbtoene, dauer });
      }
    }
    takt.schritte.push({ nr, ab: it.currentTimeStamp.RealValue - takt.ab, noten });
  }
  return zeitplan(takte, reihenfolge(takte), osmd.Sheet.DefaultStartTempoInBpm || 100);
}
