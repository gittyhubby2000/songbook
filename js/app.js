import { baueIndex, filtere, norm, passtInstrument, OHNE_INTERPRET } from './suche.js';
import { LokalQuelle, DriveQuelle, AnmeldungNoetig } from './quellen.js';
import { VirtuelleListe, zeilenText } from './vliste.js';
import { zeige } from './anzeige.js';

const $ = id => document.getElementById(id);
const app = $('app'), blatt = $('blatt'), suche = $('suche'), instrument = $('instrument');

let quelle, index;
let interpret = '';
let treffer = [];
let offen = null;          // { song, nr }
let anzeige = null;
let lauf = 0;              // zählt Ladevorgänge, veraltete werden verworfen

// ---------- Liste ----------
const songListe = new VirtuelleListe($('treffer'), 58, (song, b) => {
  zeilenText(b, song.titel, [song.interpret || song.komponist, song.materialien.length > 1 ? `${song.materialien.length} Materialien` : '']
    .filter(Boolean).join(' · ') || '—');
  if (offen && offen.song.id === song.id) b.classList.add('aktiv');
});

function filtern(nachOben = true) {
  treffer = filtere(index, { text: suche.value, interpret, instrument: instrument.value });
  songListe.setze(treffer, { nachOben });
  $('anzahl').textContent = `${treffer.length.toLocaleString('de')} Songs`;
  const gefiltert = !!(suche.value || interpret || instrument.value);
  $('zuruecksetzen').hidden = !gefiltert;
  $('interpret-knopf').textContent = interpret === OHNE_INTERPRET ? '(ohne Interpret)' : interpret || 'Alle Interpreten';
  $('interpret-knopf').classList.toggle('aktiv', !!interpret);
  instrument.classList.toggle('aktiv', !!instrument.value);
  sessionStorage.setItem('songbook-filter', JSON.stringify({ text: suche.value, interpret, instrument: instrument.value }));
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
  const nr = Math.max(0, song.materialien.findIndex(m => m.vorhanden && passtInstrument(m, instrument.value)));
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

async function zeigeSong(song, nr) {
  offen = { song, nr };
  const meinLauf = ++lauf;
  const lebt = () => meinLauf === lauf;
  anzeige?.ende();
  anzeige = null;

  app.classList.add('zeigt-song');
  $('leer').hidden = true;
  $('mappe').hidden = false;
  $('titel').textContent = song.titel;
  $('von').textContent = [song.interpret, song.komponist && song.komponist !== song.interpret ? `Musik: ${song.komponist}` : '', song.tonart]
    .filter(Boolean).join(' · ');
  document.title = `${song.titel} – Songbook`;
  $('materialien').replaceChildren(...song.materialien.map((m, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'knopf' + (i === nr ? ' aktiv' : '');
    b.setAttribute('aria-pressed', i === nr);
    const { kopf, zusatz } = materialName(m);
    const klein = document.createElement('small');
    klein.textContent = zusatz;
    b.append(kopf, klein);
    b.addEventListener('click', () => {
      history.replaceState(history.state, '', adresse(song.id, i));
      zeigeSong(song, i);
    });
    return b;
  }));
  $('materialien').querySelector('.aktiv')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  songListe.male(true);

  const material = song.materialien[nr];
  blatt.scrollTo(0, 0);
  blatt.replaceChildren(meldung('Lädt …'));
  $('einpassen').textContent = 'Ganze Seite';
  $('einpassen').hidden = !['pdf', 'bild'].includes(material.art);
  wachHalten(true);
  try {
    const a = await zeige(blatt, material, quelle, lebt);
    if (lebt()) anzeige = a;
    else a?.ende();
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
  if (!index || dialog.open || e.metaKey || e.ctrlKey || e.altKey) return;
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
    index = baueIndex(daten);
    fuelleInstrumente();
    const f = JSON.parse(sessionStorage.getItem('songbook-filter') || 'null');
    if (f) {
      suche.value = f.text;
      interpret = f.interpret;
      instrument.value = f.instrument;
    }
    filtern();
    status(hinweis, { knopf: hinweis && !quelle.token?.() ? anmeldeKnopf() : null });
    ausAdresse();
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
