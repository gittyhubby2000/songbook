// Seitenleiste „Anhören“: YouTube und Spotify zum offenen Song.
// Die fremden Inhalte werden erst geladen, wenn die Leiste offen ist.
import { DIENSTE, medienSchluessel } from './medien.js';

const $ = id => document.getElementById(id);
const el = (name, klasse, text) => {
  const e = document.createElement(name);
  if (klasse) e.className = klasse;
  if (text) e.textContent = text;
  return e;
};

export function medienLeiste({ quelle, anmeldeKnopf }) {
  const leiste = $('medien'), inhalt = $('medien-inhalt'), knopf = $('medien-knopf');
  let alle = {};                 // Schlüssel -> { youtube, spotify }
  let song = null, gezeigt = null;
  let offen = false;

  function hinweis(text, extra) {
    const h = $('medien-hinweis');
    h.hidden = !text;
    h.textContent = text;
    if (extra) h.append(el('br'), extra);
  }

  async function speichere(dienst, link) {
    const k = medienSchluessel(song);
    const eintrag = { ...alle[k], [dienst]: link };
    if (!link) delete eintrag[dienst];
    alle[k] = eintrag;
    male();
    try {
      const wo = await quelle().speichereMedien(k, eintrag);
      if (wo === 'geraet') hinweis('Nur auf diesem Gerät gemerkt. Nach neuer Anmeldung wird es in Google Drive gespeichert.', anmeldeKnopf());
    } catch (fehler) {
      console.error(fehler);
      hinweis('Speichern fehlgeschlagen: ' + fehler.message);
    }
  }

  function abschnitt(dienst) {
    const d = DIENSTE[dienst];
    const teil = el('section', 'dienst');
    teil.append(el('h3', '', d.name));
    const wert = d.lese(alle[medienSchluessel(song)]?.[dienst]);
    if (wert) {
      const rahmen = el('iframe', dienst);
      rahmen.src = d.einbetten(wert);
      rahmen.title = `${d.name}: ${song.titel}`;
      rahmen.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture; clipboard-write';
      rahmen.referrerPolicy = 'strict-origin-when-cross-origin';      // YouTube verlangt die Herkunft
      const weg = el('button', 'knopf klein', 'Anderen Link verwenden');
      weg.type = 'button';
      weg.addEventListener('click', () => speichere(dienst, null));
      teil.append(rahmen, weg);
      return teil;
    }
    const suche = el('a', '', `Bei ${d.name} suchen ↗`);
    suche.href = d.suche([song.titel, song.interpret].filter(Boolean).join(' '));
    suche.target = '_blank';
    suche.rel = 'noopener noreferrer';
    const feld = el('input');
    feld.type = 'url';
    feld.placeholder = 'Link hier einfügen';
    feld.setAttribute('aria-label', `${d.name}-Link`);
    const meldung = el('p', 'leise');
    const pruefe = () => {
      const link = feld.value.trim();
      if (!link) return;
      if (d.lese(link)) speichere(dienst, link);
      else meldung.textContent = `Das ist kein ${d.name}-Link. Bitte über „Teilen → Link kopieren“ holen.`;
    };
    feld.addEventListener('change', pruefe);
    feld.addEventListener('paste', () => setTimeout(pruefe));
    teil.append(suche, feld, meldung);
    return teil;
  }

  function male() {
    if (!offen || !song) return;
    gezeigt = medienSchluessel(song);
    inhalt.replaceChildren(abschnitt('youtube'), abschnitt('spotify'));
  }

  function setzeOffen(wert) {
    offen = wert;
    leiste.hidden = !wert;
    knopf.classList.toggle('aktiv', wert);
    knopf.setAttribute('aria-expanded', wert);
    hinweis('');
    if (wert) male();
    else {
      inhalt.replaceChildren();     // beendet auch die Wiedergabe
      gezeigt = null;
    }
  }

  knopf.addEventListener('click', () => setzeOffen(!offen));
  $('medien-zu').addEventListener('click', () => setzeOffen(false));

  return {
    async lade() {
      alle = await quelle().medien();
      gezeigt = null;
      male();
    },
    // beim Wechsel des Materials läuft die Wiedergabe weiter, erst ein anderer Song lädt neu
    zeige(neuerSong) {
      song = neuerSong;
      if (medienSchluessel(song) !== gezeigt) {
        hinweis('');
        male();
      }
    },
    schliesse() {
      song = null;
      setzeOffen(false);
    },
  };
}
