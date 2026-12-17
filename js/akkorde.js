// Akkorde erkennen, transponieren und zwischen „Akkorde über dem Text“ und ChordPro umwandeln.
// Ohne DOM, damit per Node testbar.
import { tabZeile, tabBlock } from './tabulatur.js';

const GRUND = '[A-H](?:#|b|♯|♭)?';
const ART = '(?:maj|min|dim|aug|sus|add|omit|no|m|M|°|ø|Δ|\\+|-|[0-9]|\\(|\\)|#|b|♯|♭|,)*';
const AKKORD = new RegExp(`^(${GRUND})(${ART})(?:/(${GRUND}|[0-9]+))?$`);
// darf in einer Akkordzeile neben Akkorden stehen
const BEIWERK = /^(\||\|\||‖|:\||\|:|‖:|:‖|-|–|—|%|\/|\.|\*|N\.?C\.?|\(?x\s?\d+\)?|\(?\d+\s?x\)?)$/i;

const saeubere = wort => wort.replace(/^[([]+(?=[A-H])/, '').replace(/\*+$/, '').replace(/^(.*[^(])\)$/, (g, a) => a.includes('(') ? g : a);

export function istAkkord(wort) {
  return AKKORD.test(saeubere(wort));
}

export function istAkkordZeile(zeile) {
  const worte = zeile.trim().split(/\s+/).filter(Boolean);
  return worte.some(istAkkord) && worte.every(w => istAkkord(w) || BEIWERK.test(w));
}

const UEBERSCHRIFT = /^\s*\[([^\]]+)\]\s*(.*)$/;
const ABSCHNITT = /^(intro|verse|chorus|bridge|outro|solo|pre[- ]?chorus|post[- ]?chorus|interlude|instrumental|break|hook|refrain|strophe|zwischenspiel|vorspiel|nachspiel|coda|ending|tag|riff|teil)\b/i;

// ---------- Eingabe -> ChordPro ----------

// Akkorde an ihren Spalten in die Textzeile setzen: "[C]Hal[G]lo"
function verschmelze(akkordZeile, text) {
  const stellen = [...akkordZeile.matchAll(/\S+/g)].map(m => ({ spalte: m.index, wort: m[0] }));
  let aus = '', bis = 0;
  const voll = text.padEnd(stellen.length ? stellen[stellen.length - 1].spalte : 0);
  for (const { spalte, wort } of stellen) {
    const ziel = Math.max(bis, Math.min(spalte, voll.length));
    aus += voll.slice(bis, ziel) + `[${istAkkord(wort) ? saeubere(wort) : '*' + wort}]`;
    bis = ziel;
  }
  return (aus + voll.slice(bis)).trimEnd();
}

// Nimmt Text wie von Ultimate Guitar (Akkorde über dem Text) oder schon ChordPro.
export function zuChordPro(eingabe) {
  const zeilen = eingabe.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/ /g, ' ')
    .replace(/\[\/?(tab|ch)\]/g, '')
    .replace(/^\s*\{\s*(?:start_of_tab|end_of_tab|sot|eot)\b[^}]*\}\s*\n?/gim, '')      // wird unten neu gesetzt
    .split('\n');
  const aus = [];
  for (let i = 0; i < zeilen.length; i++) {
    const z = zeilen[i].trimEnd();
    // Tabulatur unverändert lassen, nur kennzeichnen
    const block = tabBlock(zeilen, i);
    if (block) {
      aus.push('{sot}', ...zeilen.slice(i, i + block.length).map(t => t.trimEnd()), '{eot}');
      i += block.length - 1;
      continue;
    }
    const kopf = z.match(UEBERSCHRIFT);
    // „[Chorus]“ ist eine Überschrift, „[C]Hallo“ schon ChordPro
    if (kopf && !istAkkord(kopf[1]) && !kopf[1].startsWith('*') && (ABSCHNITT.test(kopf[1]) || !kopf[2])) {
      aus.push(`{c: ${kopf[1].trim()}}`);
      if (kopf[2]) zeilen.splice(i + 1, 0, kopf[2]);
      continue;
    }
    if (istAkkordZeile(z)) {
      const naechste = (zeilen[i + 1] ?? '').trimEnd();
      if (naechste && !istAkkordZeile(naechste) && !tabZeile(naechste) && !UEBERSCHRIFT.test(naechste) && !/\[[^\]]+\]/.test(naechste) && !/^\{/.test(naechste)) {
        aus.push(verschmelze(z, naechste));
        i++;
      } else {
        aus.push(z.trim().split(/\s+/).map(w => `[${istAkkord(w) ? saeubere(w) : '*' + w}]`).join(' '));
      }
      continue;
    }
    aus.push(z.replace(/^\|\s+(?=[A-Za-z])/, ''));   // „|  Guitar 2“ -> „Guitar 2“
  }
  return aus.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\s+$/g, '');
}

// ---------- ChordPro lesen ----------

export function leseChordPro(text) {
  const meta = {};
  const zeilen = [];
  const alle = text.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < alle.length; i++) {
    const roh = alle[i];
    const block = tabBlock(alle, i);
    if (block) {
      zeilen.push({ art: 'tab', block });
      i += block.length - 1;
      continue;
    }
    const d = roh.match(/^\s*\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/i);
    if (d) {
      const name = d[1].toLowerCase(), wert = d[2] || '';
      if (['c', 'comment', 'ci', 'comment_italic'].includes(name)) zeilen.push({ art: 'kopf', text: wert });
      else if (name === 'start_of_chorus' || name === 'soc') zeilen.push({ art: 'kopf', text: wert || 'Refrain' });
      else if (['title', 't', 'artist', 'key', 'capo', 'tempo'].includes(name)) meta[name === 't' ? 'title' : name] = wert;
      continue;
    }
    if (!roh.trim()) { zeilen.push({ art: 'leer' }); continue; }
    const teile = roh.split(/\[([^\]]*)\]/);       // Text, Akkord, Text, Akkord, Text …
    const stuecke = [];
    if (teile[0]) stuecke.push({ akkord: '', text: teile[0] });
    for (let i = 1; i < teile.length; i += 2) stuecke.push({ akkord: teile[i], text: teile[i + 1] || '' });
    zeilen.push({ art: 'zeile', stuecke, mitText: stuecke.some(s => s.text.trim()), mitAkkord: teile.length > 1 });
  }
  return { meta, zeilen };
}

export function akkordeIn(dokument) {
  return dokument.zeilen.flatMap(z => z.stuecke ? z.stuecke.map(s => s.akkord).filter(a => a && istAkkord(a)) : []);
}

// ---------- Transponieren ----------

const STUFE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 };
const KREUZ = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BE = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const BE_TONARTEN = new Set([5, 10, 3, 8, 1]);        // F, B, Es, As, Des (Dur)

function ton(name, deutscheEingabe) {
  let n = STUFE[name[0]];
  if (name[0] === 'B' && deutscheEingabe && name.length === 1) n = 10;
  const v = name.slice(1);
  if (v === '#' || v === '♯') n += 1;
  if (v === 'b' || v === '♭') n -= 1;
  return (n + 12) % 12;
}

// Deutsche Schreibweise im Text erkannt, sobald ein H-Akkord vorkommt
export const istDeutsch = akkorde => akkorde.some(a => /(^|\/)H/.test(a));

// Tonart: Angabe {key:} oder sonst der erste Akkord
export function tonart(dokument) {
  const akkorde = akkordeIn(dokument);
  const quelle = saeubere(dokument.meta.key || akkorde[0] || '');
  const m = quelle.match(AKKORD);
  if (!m) return null;
  return { ton: ton(m[1], istDeutsch(akkorde)), moll: /^(m(?!aj)|min|-)/.test(m[2]), geschaetzt: !dokument.meta.key };
}

function mitBe(zielton, moll) {
  return BE_TONARTEN.has(moll ? (zielton + 3) % 12 : zielton);
}

function nenne(n, be, deutsch) {
  let s = (be ? BE : KREUZ)[n];
  if (deutsch) s = s === 'B' ? 'H' : s === 'Bb' ? 'B' : s;
  return s;
}

/**
 * optionen: halbtoene, vorzeichen 'auto'|'kreuz'|'be', deutsch (H/B in der Anzeige),
 *           deutscheEingabe (B im Text meint das deutsche B), tonart {ton, moll}
 */
export function transponiere(akkord, optionen = {}) {
  const { halbtoene = 0, vorzeichen = 'auto', deutsch = false, deutscheEingabe = false, tonart: t } = optionen;
  const sauber = saeubere(akkord);
  const m = sauber.match(AKKORD);
  if (!m) return akkord.replace(/^\*/, '');
  const unveraendert = halbtoene % 12 === 0 && vorzeichen === 'auto' && deutsch === deutscheEingabe;
  if (unveraendert) return akkord;
  const be = vorzeichen === 'be' ? true : vorzeichen === 'kreuz' ? false
    : halbtoene % 12 === 0 ? /b|♭/.test(m[1] + (m[3] || ''))           // nur umbenennen: Vorzeichen behalten
    : t ? mitBe(((t.ton + halbtoene) % 12 + 12) % 12, t.moll) : false;
  const neu = name => nenne(((ton(name, deutscheEingabe) + halbtoene) % 12 + 12) % 12, be, deutsch);
  const bass = m[3] ? '/' + (/^[A-H]/.test(m[3]) ? neu(m[3]) : m[3]) : '';
  return neu(m[1]) + m[2] + bass;
}

export function tonartName(t, halbtoene, { vorzeichen = 'auto', deutsch = false } = {}) {
  const n = ((t.ton + halbtoene) % 12 + 12) % 12;
  const be = vorzeichen === 'be' ? true : vorzeichen === 'kreuz' ? false : mitBe(n, t.moll);
  return nenne(n, be, deutsch) + (t.moll ? '-Moll' : '-Dur');
}
