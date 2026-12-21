import { baueIndex, filtere, norm, passtInstrument, OHNE_INTERPRET } from './suche.js';
import { LokalQuelle, DriveQuelle, AnmeldungNoetig } from './quellen.js';
import { VirtuelleListe, zeilenText } from './vliste.js';
import { zeige, liedElement } from './anzeige.js';
import { Rollen } from './rollen.js';
import { fuegeEin } from './ablage.js';
import { neuDialog } from './neu.js';
import { medienLeiste } from './leiste.js';
import { Spieler, KLAENGE } from './klang.js';
import { exportDialog, exportierbar } from './export.js';
import { tonartName } from './akkorde.js';
import { listenAnsicht } from './listenansicht.js';

const $ = id => document.getElementById(id);
const app = $('app'), blatt = $('blatt'), suche = $('suche'), instrument = $('instrument');

let quelle, index, katalog;
let listeId = '';         // ausgewählte Liste, '' = alle Songs
let interpret = '';
let treffer = [];
let offen = null;          // { song, nr }
let anzeige = null;
let flaggen = {};          // songId -> [Material-Schlüssel], die vorn stehen sollen
const mkey = m => m.datei || m.id;
const geflaggt = (song, m) => (flaggen[song.id] || []).includes(mkey(m));
const reihenfolge = song => song.materialien.map((m, i) => i).sort((x, y) =>
  Number(geflaggt(song, song.materialien[y])) - Number(geflaggt(song, song.materialien[x])) || x - y);
let lauf = 0;              // zählt Ladevorgänge, veraltete werden verworfen

// ---------- Liste ----------
const songListe = new VirtuelleListe($('treffer'), 58, (song, b) => {
  zeilenText(b, (listen.istFavorit(song.id) ? '♥ ' : '') + song.titel, [song.interpret || song.komponist, song.materialien.length > 1 ? `${song.materialien.length} Materialien` : '']
    .filter(Boolean).join(' · ') || '—');
  if (offen && offen.song.id === song.id) b.classList.add('aktiv');
});

function filtern(nachOben = true) {
  treffer = filtere(index, { text: suche.value, interpret, instrument: instrument.value });
  if (listeId) {
    // in einer Liste: nur ihre Songs, in ihrer Reihenfolge (Suche und Filter gelten weiter)
    const reihe = new Map(listen.songsDerListe().map((id, i) => [id, i]));
    treffer = treffer.filter(s => reihe.has(s.id)).sort((a, b) => reihe.get(a.id) - reihe.get(b.id));
    nachOben = nachOben && !suche.value;
  }
  songListe.setze(treffer, { nachOben });
  $('anzahl').textContent = listeId
    ? `${treffer.length.toLocaleString('de')} in „${listen.name()}“`
    : `${treffer.length.toLocaleString('de')} Songs`;
  const gefiltert = !!(suche.value || interpret || instrument.value || listeId);
  $('zuruecksetzen').hidden = !gefiltert;
  $('interpret-knopf').textContent = interpret === OHNE_INTERPRET ? '(ohne Interpret)' : interpret || 'Alle Interpreten';
  $('interpret-knopf').classList.toggle('aktiv', !!interpret);
  instrument.classList.toggle('aktiv', !!instrument.value);
  sessionStorage.setItem('songbook-filter', JSON.stringify({ text: suche.value, interpret, instrument: instrument.value, liste: listeId }));
}

$('treffer').addEventListener('click', e => {
  const z = e.target.closest('.zeile');
  if (z) oeffne(treffer[z.dataset.nr].id);
});
suche.addEventListener('input', () => filtern());
instrument.addEventListener('change', () => filtern());
$('zuruecksetzen').addEventListener('click', () => {
  suche.value = '';
  instrument.value = '';
  interpret = '';
  filtern();
});

// ---------- Interpreten ----------
const dialog = $('interpreten');
let interpretTreffer = [];
const interpretListe = new VirtuelleListe($('interpret-liste'), 46, ([wert, name, zahl], b) => {
  zeilenText(b, name, zahl ? zahl.toLocaleString('de') : '');
  if (wert === interpret) b.classList.add('aktiv');
});

function interpretenFiltern() {
  const q = norm($('interpret-suche').value);
  interpretTreffer = index.interpreten.filter(([n]) => !q || norm(n).includes(q)).map(([n, z]) => [n, n, z]);
  if (!q) {
    interpretTreffer.unshift(['', 'Alle Interpreten', 0], [OHNE_INTERPRET, '(ohne Interpret)', index.ohneInterpret]);
  }
  interpretListe.setze(interpretTreffer);
}

$('interpret-knopf').addEventListener('click', () => {
  if (!index) return;
  $('interpret-suche').value = '';
  dialog.showModal();
  interpretenFiltern();
});
$('interpret-suche').addEventListener('input', interpretenFiltern);
$('interpret-schliessen').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', e => {
  if (e.target === dialog) return dialog.close();
  const z = e.target.closest('.zeile');
  if (!z) return;
  interpret = interpretTreffer[z.dataset.nr][0];
  dialog.close();
  filtern();
});

// ---------- Song ----------
function materialName(m) {
  const heft = m.quelle && index.hefte.get(m.quelle.heft);
  let zusatz = heft ? heft.titel : (m.notiz && m.notiz !== m.instrument ? m.notiz : 'Eigene Datei');
  if (heft && m.quelle.gedruckt) zusatz += `, S. ${m.quelle.gedruckt}`;
  return { kopf: m.instrument, zusatz };
}

const adresse = (id, nr) => `#/song/${encodeURIComponent(id)}/${nr}`;

function oeffne(id) {
  const song = index.nachId.get(id);
  if (!song) return;
  // Instrument-Filter aktiv -> gleich das passende Material zeigen
  const gewuenscht = m => m.vorhanden && passtInstrument(m, instrument.value);
  const nr = Math.max(0, reihenfolge(song).find(i => gewuenscht(song.materialien[i])) ?? 0);
  const ziel = adresse(id, nr);
  if (location.hash === ziel) return ausAdresse();
  const ausSong = location.hash.startsWith('#/song/');
  history[ausSong ? 'replaceState' : 'pushState']({ ausListe: !ausSong || history.state?.ausListe }, '', ziel);
  ausAdresse();
}

function ausAdresse() {
  const [, art, id, nr] = location.hash.split('/');
  const song = art === 'song' && index?.nachId.get(decodeURIComponent(id || ''));
  if (!song) return schliesse();
  zeigeSong(song, Math.min(song.materialien.length - 1, Number(nr) || 0));
}

function schliesse() {
  lauf++;
  rollen.stopp();
  spieler.stopp();
  medien.schliesse();
  anzeige?.ende();
  anzeige = null;
  offen = null;
  blatt.replaceChildren();
  $('mappe').hidden = true;
  $('leer').hidden = false;
  app.classList.remove('zeigt-song', 'ohne-liste');
  document.title = 'Songbook';
  songListe.male(true);
  wachHalten(false);
}

function zeichneReiter(song, nr) {
  $('materialien').replaceChildren(...reihenfolge(song).map(i => {
    const m = song.materialien[i];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'knopf' + (i === nr ? ' aktiv' : '') + (geflaggt(song, m) ? ' geflaggt' : '');
    b.setAttribute('aria-pressed', i === nr);
    const { kopf, zusatz } = materialName(m);
    const klein = document.createElement('small');
    klein.textContent = zusatz;
    b.append((geflaggt(song, m) ? '⚑ ' : '') + kopf, klein);
    b.addEventListener('click', () => {
      history.replaceState(history.state, '', adresse(song.id, i));
      zeigeSong(song, i);
    });
    return b;
  }));
  $('materialien').querySelector('.aktiv')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const m = song.materialien[nr];
  $('flagge').setAttribute('aria-pressed', geflaggt(song, m));
  $('flagge').textContent = geflaggt(song, m) ? '⚑ Gemerkt' : '⚐ Merken';
}

function aktualisiereHerz() {
  const fav = !!offen && listen.istFavorit(offen.song.id);
  $('herz').setAttribute('aria-pressed', fav);
  $('herz').textContent = fav ? '♥' : '♡';
  $('herz').setAttribute('aria-label', fav ? 'Aus Favoriten entfernen' : 'Zu Favoriten');
}

async function zeigeSong(song, nr) {
  offen = { song, nr };
  const meinLauf = ++lauf;
  const lebt = () => meinLauf === lauf;
  anzeige?.ende();
  anzeige = null;
  rollen.stopp();
  spieler.stopp();

  app.classList.add('zeigt-song');
  $('leer').hidden = true;
  $('mappe').hidden = false;
  $('titel').textContent = song.titel;
  medien.zeige(song);
  $('von').textContent = [song.interpret, song.komponist && song.komponist !== song.interpret ? `Musik: ${song.komponist}` : '', song.tonart]
    .filter(Boolean).join(' · ');
  vonBasis = $('von').textContent;
  zeigeListenPlatz();
  document.title = `${song.titel} – Songbook`;
  zeichneReiter(song, nr);
  aktualisiereHerz();
  songListe.male(true);

  const material = song.materialien[nr];
  blatt.scrollTo(0, 0);
  blatt.replaceChildren(meldung('Lädt …'));
  $('einpassen').textContent = 'Ganze Seite';
  $('einpassen').hidden = !['pdf', 'bild'].includes(material.art);
  wachHalten(true);
  $('transponieren').hidden = true;
  $('abspielen').hidden = true;
  $('exportieren').hidden = !exportierbar(material);
  $('bearbeiten').hidden = !(material.art === 'akkorde-text' && (quelle.name === 'lokal' || material.bearbeitbar));
  rollen.tempo = $('tempo').valueAsNumber = spiel.songs[material.datei]?.tempo || spiel.tempo || 25;
  try {
    const a = await zeige(blatt, material, quelle, lebt, spielOptionen(material));
    if (lebt()) {
      anzeige = a;
      spielleiste();
      abspielLeiste();
    } else a?.ende();
  } catch (fehler) {
    if (!lebt()) return;
    console.error(fehler);
    const m = meldung(fehler.message);
    if (fehler instanceof AnmeldungNoetig) m.append(document.createElement('br'), anmeldeKnopf());
    blatt.replaceChildren(m);
  }
}

function meldung(text) {
  const d = document.createElement('div');
  d.className = 'meldung';
  d.textContent = text;
  return d;
}

// ---------- Transponieren und Mitrollen ----------
const spiel = { deutsch: false, vorzeichen: 'auto', tempo: 25, songs: {}, ...JSON.parse(localStorage.getItem('songbook-spiel') || '{}') };
const merke = () => localStorage.setItem('songbook-spiel', JSON.stringify(spiel));
const aktuell = () => offen && offen.song.materialien[offen.nr];
const spielOptionen = m => ({ halbtoene: spiel.songs[m.datei]?.halbtoene || 0, vorzeichen: spiel.vorzeichen, deutsch: spiel.deutsch });
const VORZEICHEN = { auto: '♯♭ Auto', kreuz: '♯', be: '♭' };

function spielleiste() {
  const art = anzeige?.transponierbar;
  $('transponieren').hidden = !art;
  if (!art) return;
  const o = spielOptionen(aktuell());
  $('halbtoene').textContent = o.halbtoene > 0 ? `+${o.halbtoene}` : o.halbtoene;
  const t = anzeige.tonart;
  $('tonart').textContent = t ? (t.geschaetzt ? '≈ ' : '') + tonartName(t, o.halbtoene, o) : '';
  for (const k of document.querySelectorAll('#transponieren .nur-text')) k.hidden = art !== 'text';
  $('hb').classList.toggle('aktiv', spiel.deutsch);
  $('hb').setAttribute('aria-pressed', spiel.deutsch);
  $('vorzeichen').textContent = VORZEICHEN[spiel.vorzeichen];
}

function transponiere(aendern) {
  const m = aktuell();
  if (!m || !anzeige?.transponierbar) return;
  spieler.stopp();
  aendern((spiel.songs[m.datei] ||= {}));
  merke();
  anzeige.setze(spielOptionen(m));
  spielleiste();
}
const schritt = d => s => { s.halbtoene = ((s.halbtoene || 0) + d) % 12; };
$('tiefer').addEventListener('click', () => transponiere(schritt(-1)));
$('hoeher').addEventListener('click', () => transponiere(schritt(1)));
$('original').addEventListener('click', () => transponiere(s => { s.halbtoene = 0; spiel.vorzeichen = 'auto'; }));
$('hb').addEventListener('click', () => transponiere(() => { spiel.deutsch = !spiel.deutsch; }));
$('vorzeichen').addEventListener('click', () => transponiere(() => {
  spiel.vorzeichen = { auto: 'kreuz', kreuz: 'be', be: 'auto' }[spiel.vorzeichen];
}));

const rollen = new Rollen(blatt, laeuft => {
  $('rollen').textContent = laeuft ? '❚❚ Anhalten' : '▶ Mitrollen';
  $('rollen').classList.toggle('aktiv', laeuft);
});
$('rollen').addEventListener('click', () => rollen.um());
$('tempo').addEventListener('input', () => {
  rollen.tempo = spiel.tempo = $('tempo').valueAsNumber;
  const m = aktuell();
  if (m) (spiel.songs[m.datei] ||= {}).tempo = rollen.tempo;
  merke();
});

// ---------- Abspielen (MusicXML) ----------
let plan = null;                 // Zeitplan des offenen Notenblatts
const spieler = new Spieler({
  schritt: nr => anzeige?.zeigeSchritt?.(nr),
  ende: () => {
    anzeige?.zeigerAus?.();
    $('spielen').textContent = '▶ Abspielen';
    $('spielen').classList.remove('aktiv');
  },
});
for (const [wert, name] of Object.entries(KLAENGE)) $('klang').append(new Option(name, wert));
const faktor = () => $('bpm').valueAsNumber / plan.bpm;
const zeigeBpm = () => { $('bpm-wert').textContent = `♩ = ${$('bpm').value}`; };

function abspielLeiste() {
  $('abspielen').hidden = !anzeige?.plan;
  if (!anzeige?.plan) return;
  const eigen = spiel.songs[aktuell().datei];
  plan = anzeige.plan();
  $('klang').value = eigen?.klang || spiel.klang || 'klavier';
  $('bpm').value = eigen?.bpm || Math.round(plan.bpm);
  zeigeBpm();
}
$('spielen').addEventListener('click', () => {
  if (spieler.laeuft) return spieler.stopp();
  if (!anzeige?.plan) return;
  rollen.stopp();
  plan = anzeige.plan();
  spieler.start(plan, { klang: $('klang').value, faktor: faktor() });
  $('spielen').textContent = '■ Stopp';
  $('spielen').classList.add('aktiv');
});
$('klang').addEventListener('change', () => {
  spiel.klang = (spiel.songs[aktuell().datei] ||= {}).klang = $('klang').value;
  merke();
  spieler.klang = $('klang').value;
});
$('bpm').addEventListener('input', () => {
  (spiel.songs[aktuell().datei] ||= {}).bpm = $('bpm').valueAsNumber;
  merke();
  zeigeBpm();
  if (spieler.laeuft) spieler.tempo(faktor());
});

// ---------- Als PDF exportieren ----------
const ausgabe = exportDialog();
$('exportieren').addEventListener('click', () => offen && ausgabe.oeffne(offen.song, aktuell(), { quelle, optionen: spielOptionen }));

// ---------- Hinzufügen und Bearbeiten ----------
function neuerIndex() {
  index = baueIndex(katalog);
  instrument.length = 1;
  instrument.querySelectorAll('optgroup').forEach(g => g.remove());
  fuelleInstrumente();
}

const neu = neuDialog({
  quelle: () => quelle,
  vorschau: liedElement,
  anmeldeKnopf: () => anmeldeKnopf(),
  songZu: id => index.nachId.get(id),
  // nach dem Speichern: in die Liste aufnehmen und gleich anzeigen
  fertig(eintrag, bearbeitet) {
    const gewaehlt = instrument.value;
    if (!bearbeitet) {
      fuegeEin(katalog, [eintrag]);
      neuerIndex();
      instrument.value = gewaehlt;
      filtern(false);
    }
    const ende = '/' + (bearbeitet ? bearbeitet.datei : eintrag.name || eintrag.datei);
    const passt = m => (eintrag.driveId ? m.driveId === eintrag.driveId : ('/' + m.datei).endsWith(ende));
    const song = katalog.songs.find(s => s.materialien.some(passt));
    if (!song) return;
    const nr = song.materialien.findIndex(passt);
    history.pushState({ ausListe: true }, '', adresse(song.id, nr));
    ausAdresse();
  },
});
$('neu-knopf').addEventListener('click', () => neu.neu());
const medien = medienLeiste({ quelle: () => quelle, anmeldeKnopf: () => anmeldeKnopf() });
// Stelle des offenen Songs in der ausgewählten Liste, z. B. „Lehrerband, Nr. 2“
let vonBasis = '';
function zeigeListenPlatz() {
  const platz = offen && listen.stelleVon(offen.song.id);
  const teil = platz ? `${listen.name()}, Nr. ${platz}` : '';
  $('von').textContent = [vonBasis, teil].filter(Boolean).join(' · ');
}

const listen = listenAnsicht({
  quelle: () => quelle,
  nachId: { get: id => index?.nachId.get(id) },       // Titel der Songs, sobald der Katalog da ist
  aktuellerSong: () => offen?.song,
  aktiveListe: () => listeId,
  setzeAktive(id) { listeId = id; $('liste-wahl').value = id; filtern(); },
  aktualisiere: () => { filtern(false); if (offen) { zeigeListenPlatz(); aktualisiereHerz(); } },
  oeffne: id => oeffne(id),
});
$('herz').addEventListener('click', () => {
  if (!offen) return;
  listen.schalteFavorit(offen.song.id);
  aktualisiereHerz();
});
$('flagge').addEventListener('click', () => {
  if (!offen) return;
  const { song, nr } = offen, schluessel = mkey(song.materialien[nr]);
  const jetzt = flaggen[song.id] || [];
  const neu = jetzt.includes(schluessel) ? jetzt.filter(k => k !== schluessel) : [...jetzt, schluessel];
  flaggen = { ...flaggen, [song.id]: neu };
  zeichneReiter(song, nr);
  quelle.speichereFlaggen(song.id, neu).catch(f => { console.error(f); status('Merken nicht gespeichert: ' + f.message, { fehler: true }); });
});
$('dazu').addEventListener('click', () => offen && neu.neu(offen.song));
$('bearbeiten').addEventListener('click', () => offen && neu.bearbeite(offen.song, aktuell()));

$('zurueck').addEventListener('click', () => {
  if (history.state?.ausListe) history.back();
  else {
    history.replaceState(null, '', location.pathname + location.search);
    schliesse();
  }
});
$('seitenleiste').addEventListener('click', () => app.classList.toggle('ohne-liste'));
$('kleiner').addEventListener('click', () => anzeige?.zoom(1 / 1.2));
$('groesser').addEventListener('click', () => anzeige?.zoom(1.2));
$('einpassen').addEventListener('click', () => {
  if (anzeige) $('einpassen').textContent = anzeige.einpassen() ? 'Seitenbreite' : 'Ganze Seite';
});

let neuZeichnen, letzteGroesse = '';
new ResizeObserver(() => {
  // Außenmaße vergleichen: Rollbalken, die durch das Blatt selbst entstehen, lösen so kein neues Anordnen aus
  const groesse = `${blatt.offsetWidth}x${blatt.offsetHeight}`;
  if (!blatt.offsetWidth || groesse === letzteGroesse) return;
  letzteGroesse = groesse;
  clearTimeout(neuZeichnen);
  neuZeichnen = setTimeout(() => anzeige?.neu(), 150);
}).observe(blatt);

// ---------- Tasten (auch Bluetooth-Fußpedale zum Blättern) ----------
function blaettern(richtung) {
  let weg = richtung * blatt.clientHeight * 0.85;
  if ($('einpassen').textContent === 'Seitenbreite') {      // Modus „ganze Seite“: genau zur nächsten Seite
    const oben = blatt.getBoundingClientRect().top + 12;
    const abstaende = [...blatt.querySelectorAll('.seite')].map(s => s.getBoundingClientRect().top - oben);
    const ziel = richtung > 0 ? abstaende.find(a => a > 5) : abstaende.reverse().find(a => a < -5);
    if (ziel !== undefined) weg = ziel;
  }
  blatt.scrollBy({ top: weg, behavior: 'smooth' });
}

document.addEventListener('keydown', e => {
  if (!index || document.querySelector('dialog[open]') || e.metaKey || e.ctrlKey || e.altKey) return;
  const imFeld = e.target.matches('input, select, textarea');
  if (e.target === suche) {
    if (e.key === 'Enter' && treffer.length) {
      suche.blur();
      oeffne(treffer[0].id);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      nachbar(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Escape') {
      suche.value = '';
      filtern();
    }
    return;
  }
  if (imFeld) return;
  if (e.key === '/') {
    e.preventDefault();
    app.classList.remove('ohne-liste');
    suche.focus();
  } else if (offen && e.key === ' ' && !e.target.matches('button, select')) {
    e.preventDefault();
    if (anzeige?.plan) $('spielen').click();
    else rollen.um();
  } else if (offen && ['PageDown', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
    blaettern(1);
  } else if (offen && ['PageUp', 'ArrowLeft'].includes(e.key)) {
    e.preventDefault();
    blaettern(-1);
  } else if (offen && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && !blatt.contains(e.target)) {
    e.preventDefault();
    blatt.scrollBy({ top: (e.key === 'ArrowDown' ? 1 : -1) * 80 });
  }
});

function nachbar(schritt) {
  if (!treffer.length) return;
  const jetzt = offen ? treffer.findIndex(s => s.id === offen.song.id) : -1;
  const nr = Math.min(treffer.length - 1, Math.max(0, jetzt + schritt));
  oeffne(treffer[nr].id);
  songListe.zeige(nr);
}

// ---------- Bildschirm anlassen, solange ein Blatt offen ist ----------
let sperre = null, wachGewuenscht = false;
async function wachHalten(an) {
  wachGewuenscht = an;
  try {
    if (an && !sperre && navigator.wakeLock && document.visibilityState === 'visible') {
      sperre = await navigator.wakeLock.request('screen');
      sperre.addEventListener('release', () => { sperre = null; });
      if (!wachGewuenscht) sperre.release();
    } else if (!an && sperre) {
      await sperre.release();
    }
  } catch { /* nicht erlaubt: dann eben ohne */ }
}
document.addEventListener('visibilitychange', () => { if (wachGewuenscht) wachHalten(true); });

// ---------- Start ----------
function status(text, { fehler = false, knopf } = {}) {
  const s = $('status');
  s.hidden = !text;
  s.classList.toggle('fehler', fehler);
  s.textContent = text;
  if (knopf) s.append(knopf);
}

function anmeldeKnopf() {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'knopf';
  b.textContent = 'Mit Google anmelden';
  b.addEventListener('click', () => quelle.anmelden());
  return b;
}

async function waehleQuelle() {
  const konfig = globalThis.SONGBOOK_KONFIG || {};
  const gewuenscht = new URLSearchParams(location.search).get('quelle');
  if (gewuenscht !== 'drive') {
    const lokal = await fetch('daten/Katalog/katalog.json', { method: 'HEAD' }).then(r => r.ok, () => false);
    if (lokal) return new LokalQuelle();
  }
  if (!konfig.googleClientId) {
    throw new Error(['localhost', '127.0.0.1'].includes(location.hostname)
      ? 'Keine Datenquelle: lokal den Server starten (Werkzeuge/app_server.py) oder in App/konfig.js die Google-Client-ID eintragen.'
      : 'Die Verbindung zu Google Drive ist noch nicht eingerichtet (Client-ID fehlt).');
  }
  const drive = new DriveQuelle(konfig);
  drive.rueckkehr();
  return drive;
}

function fuelleInstrumente() {
  const gruppe = (name, werte, art) => {
    const g = document.createElement('optgroup');
    g.label = name;
    for (const [wert, zahl] of werte) g.append(new Option(`${wert} (${zahl.toLocaleString('de')})`, `${art}:${wert}`));
    instrument.append(g);
  };
  gruppe('Instrument', index.teile, 'teil');
  gruppe('Genaue Fassung', index.fassungen, 'fassung');
}

async function start() {
  try {
    quelle = await waehleQuelle();
    const { daten, hinweis } = await quelle.katalog();
    katalog = fuegeEin(daten, await quelle.eigene());
    index = baueIndex(katalog);
    fuelleInstrumente();
    const f = JSON.parse(sessionStorage.getItem('songbook-filter') || 'null');
    if (f) {
      suche.value = f.text;
      interpret = f.interpret;
      instrument.value = f.instrument;
      listeId = f.liste || '';
    }
    filtern();
    status(hinweis, { knopf: hinweis && !quelle.token?.() ? anmeldeKnopf() : null });
    ausAdresse();
    $('neu-knopf').disabled = false;
    neu.wiederaufnehmen();
    await medien.lade();
    await listen.lade();
    flaggen = await quelle.flaggen();
    filtern();
    if (offen) { zeichneReiter(offen.song, offen.nr); aktualisiereHerz(); }
    navigator.storage?.persist?.();
  } catch (fehler) {
    console.error(fehler);
    $('anzahl').textContent = '';
    if (fehler instanceof AnmeldungNoetig) status(fehler.message, { knopf: anmeldeKnopf() });
    else status(fehler.message, { fehler: true });
  }
}

window.addEventListener('popstate', ausAdresse);
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch(e => console.warn('Service Worker', e));
}
start();
