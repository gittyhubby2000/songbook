// Gitarren-Tabs aus Text (wie bei Ultimate Guitar) lesen und wie im Notenbuch zeichnen.
// Die Auswertung kommt ohne DOM aus und ist per Node testbar. Notenwerte enthält der Text nicht.

const ZEICHEN = /^[-|0-9a-zA-Z\/\\~().^*=<>:+]*$/;

// Eine Saitenzeile wie "e|-5-3---|  x2" -> { name, koerper, rest }, sonst null
export function tabZeile(zeile) {
  const m = zeile.match(/^\s*(?:([A-Ha-h](?:#|b)?)\s*(?=[|-])|(?=\|))(.*?)\s*$/);
  if (!m) return null;
  let koerper = m[2], rest = '';
  const strich = koerper.lastIndexOf('|');
  if (strich > 0) { rest = koerper.slice(strich + 1).trim(); koerper = koerper.slice(0, strich + 1); }
  else [koerper, rest = ''] = koerper.split(/\s{2,}(.*)/);
  const striche = koerper.split('-').length - 1;
  if (striche < 3 || striche < koerper.length * 0.25 || !ZEICHEN.test(koerper)) return null;
  return { name: m[1] || '', koerper: koerper.startsWith('|') ? koerper : '|' + koerper, rest };
}

// Aufeinanderfolgende Saitenzeilen ab Stelle i: 4 (Bass) bis 8 ergeben ein System
export function tabBlock(zeilen, i) {
  const block = [];
  for (let k = i; k < zeilen.length && block.length < 8; k++) {
    const z = tabZeile(zeilen[k]);
    if (!z) break;
    block.push(z);
  }
  return block.length >= 4 ? block : null;
}

const UMFANG = { 1: '½', 2: 'full', 3: '1½', 4: '2' };

// -> { saiten, breite, namen, noten, boegen, biegungen, vibrato, takte, anmerkung }
export function leseTab(block) {
  const noten = [], boegen = [], biegungen = [], vibrato = [];
  const breite = Math.max(...block.map(z => z.koerper.length));
  block.forEach((zeile, saite) => {
    const s = zeile.koerper;
    let letzte = null;              // letzte Note auf dieser Saite
    let offen = null;               // Bogen oder Rutscher, der auf die nächste Note wartet
    let oben = null;                // gezogene Saite, die noch nicht zurück ist
    const neueNote = (spalte, text, laenge) => {
      const note = { saite, spalte, text, laenge };
      noten.push(note);
      if (offen) boegen.push({ saite, art: offen.art, von: offen.von, zu: spalte });
      offen = null;
      return letzte = note;
    };
    for (let i = 0; i < s.length;) {
      const teil = s.slice(i);
      let m;
      if ((m = teil.match(/^\((\d{1,2})\)/))) { neueNote(i, `(${m[1]})`, m[0].length); }
      else if ((m = teil.match(/^\d{1,2}/))) { neueNote(i, m[0], m[0].length); }
      else if ((m = teil.match(/^x/i))) { neueNote(i, '×', 1); }
      else if ((m = teil.match(/^(?:bd|r)(\d{1,2})?/))) {            // Saite zurücklassen
        const von = oben ?? letzte?.spalte ?? Math.max(0, i - 1);
        if (m[1]) {
          const at = i + m[0].length - m[1].length;
          biegungen.push({ saite, art: 'zurueck', von, zu: at });
          neueNote(at, m[1], m[1].length);
        } else biegungen.push({ saite, art: 'zurueck', von, zu: i });
        oben = null;
      }
      else if ((m = teil.match(/^[b^](\d{1,2})?/)) && letzte) {       // Saite ziehen
        const weite = m[1] ? Number(m[1]) - Number(letzte.text.replace(/\D/g, '')) : 0;
        const spitze = i + m[0].length - 1;
        biegungen.push({ saite, art: 'hoch', von: letzte.spalte, zu: spitze, text: UMFANG[weite] || '' });
        oben = spitze;
      }
      else if ((m = teil.match(/^[hp]/i))) { offen = { art: m[0].toLowerCase(), von: letzte?.spalte ?? null }; }
      else if ((m = teil.match(/^(\/+|\\+|s)/))) { offen = { art: m[0][0] === '\\' ? 'runter' : 'hoch', von: letzte?.spalte ?? null }; }
      else if ((m = teil.match(/^[~v]+/))) { vibrato.push({ saite, von: letzte?.spalte ?? i, zu: i + m[0].length }); }
      else m = [s[i]];
      i += m[0].length;
    }
  });
  // Taktstrich, wo die meisten Saiten einen haben
  const takte = [];
  for (let c = 0; c < breite; c++) {
    if (block.filter(z => z.koerper[c] === '|').length > block.length / 2) takte.push(c);
  }
  return {
    saiten: block.length, breite, namen: block.map(z => z.name), noten, boegen, biegungen, vibrato, takte,
    anmerkung: block.map(z => z.rest).filter(Boolean).join(' ').replace(/^x\s?(\d+)$/i, '$1×'),
  };
}

// Lange Zeilen an Taktstrichen oder Lücken teilen -> [[von, bis], …]
export function umbrich(tab, hoechstens = 90) {
  const frei = c => tab.noten.every(n => c < n.spalte - 1 || c > n.spalte + n.laenge)
    && [...tab.boegen, ...tab.biegungen].every(b => b.von === null || c <= b.von || c >= b.zu);
  const teile = [];
  let von = 0;
  while (tab.breite - von > hoechstens) {
    let bis = null;
    for (let c = von + hoechstens - 4; c > von + 30 && bis === null; c--) if (tab.takte.includes(c)) bis = c;
    for (let c = von + hoechstens - 4; c > von + 30 && bis === null; c--) if (frei(c)) bis = c;
    bis ??= von + hoechstens - 4;
    teile.push([von, bis]);
    von = bis;
  }
  teile.push([von, tab.breite]);
  return teile;
}

// ---------- Zeichnen ----------

const SPALTE = 10, LINIE = 13, LINKS = 34, OBEN = 40;
const STANDARD = ['EBGDAE', 'GDAE'];

function svg(name, werte = {}, text) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [k, v] of Object.entries(werte)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

export function teilGroesse(tab, von, bis, letzter) {
  const extra = letzter && tab.anmerkung ? tab.anmerkung.length * 8 + 16 : 6;
  return [LINKS + (bis - von) * SPALTE + extra, OBEN + (tab.saiten - 1) * LINIE + 14];
}

// stift: { linie(x1,y1,x2,y2,art), weg(d,art), schrift(x,y,text,art), frei(x,y,breite,hoehe) }
export function zeichneTeil(tab, von, bis, letzter, stift) {
  const { linie, weg, schrift, frei } = stift;
  const hoch = (tab.saiten - 1) * LINIE;
  const x = c => LINKS + (c - von) * SPALTE + SPALTE / 2;
  const y = s => OBEN + s * LINIE;
  const drin = c => c >= von && c < bis;
  const ende = x(bis - 1);

  for (let s = 0; s < tab.saiten; s++) linie(8, y(s), ende, y(s), 'saite');
  linie(8, y(0), 8, y(tab.saiten - 1), 'takt');
  [...'TAB'].forEach((b, i) => schrift(19, y(0) + hoch / 2 + (i - 1) * 13 + 4.5, b, 'schluessel'));
  for (const c of tab.takte) if (c > 0 && drin(c)) linie(x(c), y(0), x(c), y(tab.saiten - 1), 'takt');

  const mitte = n => x(n.spalte) + (n.laenge - 1) * SPALTE / 2;
  const note = (saite, spalte) => tab.noten.find(n => n.saite === saite && n.spalte === spalte);
  const stelle = (saite, spalte) => { const n = note(saite, spalte); return n ? mitte(n) : x(spalte); };

  for (const b of tab.boegen) {
    if (!drin(b.zu)) continue;
    const zu = stelle(b.saite, b.zu), ab = b.von !== null && drin(b.von) ? stelle(b.saite, b.von) : zu - 18;
    const ys = y(b.saite);
    if (b.art === 'h' || b.art === 'p') {
      weg(`M${ab + 3} ${ys - 8} Q${(ab + zu) / 2} ${ys - 17} ${zu - 3} ${ys - 8}`, 'bogen');
      schrift((ab + zu) / 2, ys - 15, b.art.toUpperCase(), 'technik');
    } else {
      const d = b.art === 'hoch' ? 4 : -4;
      linie(ab + 8, ys + d, zu - 8, ys - d, 'rutscher');
    }
  }

  for (const b of tab.biegungen) {
    if (!drin(b.von) || !drin(b.zu)) continue;
    const spitze = OBEN - 18;
    if (b.art === 'hoch') {
      const ab = stelle(b.saite, b.von) + 7, zu = Math.max(x(b.zu), ab + 9);
      weg(`M${ab} ${y(b.saite)} Q${zu} ${y(b.saite)} ${zu} ${spitze}`, 'bogen');
      weg(`M${zu - 3.5} ${spitze + 6} L${zu} ${spitze} L${zu + 3.5} ${spitze + 6} Z`, 'pfeil');
      if (b.text) schrift(zu, spitze - 4, b.text, 'technik');
    } else {
      const ab = x(b.von) + 4, ziel = note(b.saite, b.zu);
      const zu = ziel ? mitte(ziel) : x(b.zu) + 6, unten = y(b.saite) - 8;
      weg(`M${ab} ${spitze} Q${zu} ${spitze} ${zu} ${unten}`, 'bogen');
      weg(`M${zu - 3.5} ${unten - 6} L${zu} ${unten} L${zu + 3.5} ${unten - 6} Z`, 'pfeil');
    }
  }

  for (const v of tab.vibrato) {
    if (!drin(v.von)) continue;
    let d = `M${x(v.von) + 6} ${OBEN - 14}`;
    for (let px = x(v.von) + 6, i = 0; px < x(Math.min(v.zu, bis)) + 6; px += 5, i++) d += ` q2.5 ${i % 2 ? 4 : -4} 5 0`;
    weg(d, 'bogen');
  }

  for (const n of tab.noten) {
    if (!drin(n.spalte)) continue;
    const w = n.text.length * 6.6 + 3;
    frei(mitte(n) - w / 2, y(n.saite) - 6, w, 12);
    schrift(mitte(n), y(n.saite) + 4.2, n.text, n.text.startsWith('(') ? 'bund gehalten' : 'bund');
  }
  if (letzter && tab.anmerkung) schrift(ende + 10, y(0) + hoch / 2 + 4, tab.anmerkung, 'anmerkung');
}

function svgTeil(tab, von, bis, letzter) {
  const [breite, hoehe] = teilGroesse(tab, von, bis, letzter);
  const bild = svg('svg', { viewBox: `0 0 ${breite} ${hoehe}`, class: 'tab', role: 'img', 'aria-label': 'Gitarren-Tabulatur' });
  bild.style.width = breite / 18 + 'em';
  zeichneTeil(tab, von, bis, letzter, {
    linie: (x1, y1, x2, y2, klasse) => bild.append(svg('line', { x1, y1, x2, y2, class: klasse })),
    weg: (d, klasse) => bild.append(svg('path', { d, class: klasse })),
    schrift: (x, y, text, klasse) => bild.append(svg('text', { x, y, class: klasse }, text)),
    frei: (x, y, width, height) => bild.append(svg('rect', { x, y, width, height, class: 'frei' })),
  });
  return bild;
}

export function stimmungVon(tab) {
  const namen = tab.namen.join('').toUpperCase().replace(/H/g, 'B');
  if (!tab.namen.every(Boolean) || STANDARD.includes(namen)) return '';
  return 'Stimmung: ' + [...tab.namen].reverse().map(n => n[0].toUpperCase() + n.slice(1)).join(' ');
}

export function tabElement(block) {
  const tab = leseTab(block);
  const kasten = document.createElement('div');
  kasten.className = 'tab-system';
  const stimmung = stimmungVon(tab);      // abweichende Stimmung nennen (von der tiefen Saite an)
  if (stimmung) {
    const s = document.createElement('div');
    s.className = 'stimmung';
    s.textContent = stimmung;
    kasten.append(s);
  }
  const teile = umbrich(tab);
  teile.forEach(([von, bis], i) => kasten.append(svgTeil(tab, von, bis, i === teile.length - 1)));
  return kasten;
}
