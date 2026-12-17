// Dialog „Neu hinzufügen“: Text mit Akkorden oder eine Datei, auch zum Bearbeiten eigener Texte.
import { zuChordPro, leseChordPro, akkordeIn } from './akkorde.js';
import { dateiName } from './ablage.js';
import { pdfAusLied } from './druck.js';

const $ = id => document.getElementById(id);
const ENTWURF = 'songbook-entwurf';
const TEXT_NAME = 'Text & Akkorde';
const nurTabs = dokument => dokument.zeilen.some(z => z.art === 'tab') && !akkordeIn(dokument).length;

export function neuDialog({ quelle, vorschau, anmeldeKnopf, songZu, fertig }) {
  const dialog = $('neu');
  let art = 'text';
  let song = null;               // Song, zu dem etwas dazukommt
  let bearbeitet = null;         // Material, dessen Text geändert wird
  let warten;

  const kopfZeilen = /^\s*\{\s*(title|artist)\s*:.*\}\s*$\n?/gm;

  function status(text, { fehler = false, knopf } = {}) {
    const s = $('neu-status');
    s.hidden = !text;
    s.classList.toggle('fehler', fehler);
    s.textContent = text;
    if (knopf) s.append(knopf);
  }

  function zeigeArt() {
    for (const a of ['text', 'datei']) {
      $(`neu-art-${a}`).classList.toggle('aktiv', art === a);
      $(`neu-${a}-teil`).hidden = art !== a;
    }
  }

  function aktualisiere() {
    const suche = [$('neu-titel').value, $('neu-interpret').value].join(' ').trim();
    $('neu-suche-link').href = suche
      ? 'https://www.ultimate-guitar.com/search.php?search_type=title&value=' + encodeURIComponent(suche)
      : 'https://www.ultimate-guitar.com/';
    const text = $('neu-text').value;
    if (!text.trim()) {
      $('neu-befund').textContent = '';
      $('neu-vorschau').replaceChildren();
      return;
    }
    const dokument = leseChordPro(zuChordPro(text));
    const akkorde = [...new Set(akkordeIn(dokument))];
    const tabs = dokument.zeilen.filter(z => z.art === 'tab').length;
    $('neu-befund').textContent = [
      akkorde.length && `${akkorde.length} verschiedene Akkorde erkannt: ${akkorde.join('  ')}`,
      tabs && `${tabs} Tabulatur-${tabs > 1 ? 'Systeme' : 'System'} erkannt`,
    ].filter(Boolean).join(' · ') || 'Noch keine Akkorde oder Tabs erkannt.';
    $('neu-vorschau').replaceChildren(vorschau(dokument));
  }

  function merke() {
    localStorage.setItem(ENTWURF, JSON.stringify({
      titel: $('neu-titel').value, interpret: $('neu-interpret').value, text: $('neu-text').value, art,
      song: song?.id, bearbeitet,
    }));
  }

  function oeffne({ titel = '', interpret = '', text = '', fest = false }) {
    $('neu-titelzeile').textContent = bearbeitet ? 'Text bearbeiten' : song ? 'Material hinzufügen' : 'Neu hinzufügen';
    $('neu-titel').value = titel;
    $('neu-interpret').value = interpret;
    $('neu-titel').disabled = $('neu-interpret').disabled = fest;
    $('neu-art-datei').hidden = !!bearbeitet;
    $('neu-text').value = text;
    $('neu-datei').value = '';
    $('neu-speichern').disabled = false;
    status('');
    zeigeArt();
    aktualisiere();
    if (!dialog.open) dialog.showModal();
  }

  async function speichere() {
    const titel = $('neu-titel').value.trim(), interpret = $('neu-interpret').value.trim();
    if (!titel) return status('Bitte einen Titel eingeben.', { fehler: true });
    const q = quelle();
    let inhalt, typ, instrument, endung, zusatz = '';
    if (art === 'text') {
      if (!$('neu-text').value.trim()) return status('Noch kein Text eingegeben.', { fehler: true });
      const kopf = `{title: ${titel}}\n` + (interpret ? `{artist: ${interpret}}\n` : '');
      const chordPro = zuChordPro($('neu-text').value);
      inhalt = new Blob([kopf + chordPro + '\n']);
      typ = 'text/plain; charset=UTF-8';
      // reine Tabulatur läuft unter Gitarre
      [instrument, zusatz] = nurTabs(leseChordPro(chordPro)) ? ['Gitarre', 'Tabulatur'] : [TEXT_NAME, ''];
      endung = 'cho';
    } else {
      const datei = $('neu-datei').files[0];
      if (!datei) return status('Bitte eine Datei wählen.', { fehler: true });
      endung = datei.name.split('.').pop().toLowerCase();
      if (!/^(pdf|jpe?g|png|heic|mxl|musicxml|xml|mp3|m4a|wav)$/.test(endung)) {
        return status('Diesen Dateityp kann die App nicht anzeigen.', { fehler: true });
      }
      inhalt = datei;
      typ = datei.type || 'application/octet-stream';
      instrument = $('neu-instrument').value;
    }
    merke();
    if (q.name === 'drive' && !q.darfSchreiben()) {
      return status('Zum Speichern bitte neu anmelden und erlauben, dass die App eigene Dateien anlegt. Dein Text bleibt erhalten'
        + (art === 'datei' ? ', die Datei musst du danach noch einmal wählen.' : '.'), { knopf: anmeldeKnopf() });
    }
    $('neu-speichern').disabled = true;
    status('Speichert …');
    try {
      const interpretName = dateiName(interpret) === '_' ? '' : interpret;
      let eintrag;
      if (bearbeitet) {
        eintrag = await q.speichern({ interpret: interpretName, titel, instrument, inhalt, typ,
          name: bearbeitet.datei.split('/').pop(), driveId: bearbeitet.driveId, pfad: bearbeitet.datei });
      } else {
        const vorhanden = new Set((song?.materialien || []).map(m => m.datei.split('/').pop()));
        for (let n = 1; !eintrag; n++) {
          const marke = [zusatz, n > 1 ? n : ''].filter(Boolean).join(' ');
          const name = `${instrument}${marke ? ` (${marke})` : ''}.${endung}`;
          if (vorhanden.has(name)) continue;
          try {
            eintrag = await q.speichern({ interpret: interpretName, titel, instrument, inhalt, typ, name });
          } catch (fehler) {
            if (!fehler.message.includes('gibt es schon') || n >= 9) throw fehler;
          }
        }
      }
      // zum Text zusätzlich ein PDF im selben Ordner; schlägt das fehl, bleibt der Text gespeichert
      let hinweis = '';
      if (art === 'text') {
        status('Speichert das PDF …');
        try {
          const dokument = leseChordPro(zuChordPro($('neu-text').value));
          await q.speichereKopie(eintrag, new Blob([pdfAusLied({ titel, interpret: interpretName, dokument })], { type: 'application/pdf' }));
        } catch (fehler) {
          console.error(fehler);
          hinweis = 'Der Text ist gespeichert, das PDF leider nicht: ' + fehler.message;
        }
      }
      const war = bearbeitet;
      localStorage.removeItem(ENTWURF);
      dialog.close();
      fertig(eintrag, war, hinweis);
    } catch (fehler) {
      console.error(fehler);
      $('neu-speichern').disabled = false;
      status(fehler.message, { fehler: true, knopf: fehler.name === 'AnmeldungNoetig' ? anmeldeKnopf() : null });
    }
  }

  for (const id of ['neu-titel', 'neu-interpret', 'neu-text']) {
    $(id).addEventListener('input', () => {
      merke();
      clearTimeout(warten);
      warten = setTimeout(aktualisiere, 200);
    });
  }
  for (const a of ['text', 'datei']) {
    $(`neu-art-${a}`).addEventListener('click', () => { art = a; zeigeArt(); merke(); });
  }
  $('neu-speichern').addEventListener('click', speichere);
  $('neu-schliessen').addEventListener('click', () => {
    localStorage.removeItem(ENTWURF);
    dialog.close();
  });
  dialog.addEventListener('cancel', () => localStorage.removeItem(ENTWURF));

  return {
    neu(zuSong = null) {
      song = zuSong;
      bearbeitet = null;
      art = 'text';
      oeffne({ titel: song?.titel, interpret: song?.interpret, fest: !!song });
    },
    async bearbeite(zuSong, material) {
      song = zuSong;
      art = 'text';
      const bytes = await quelle().datei(material.datei, material.driveId);
      bearbeitet = { datei: material.datei, driveId: material.driveId };
      oeffne({ titel: song.titel, interpret: song.interpret, fest: true,
        text: new TextDecoder().decode(bytes).replace(kopfZeilen, '') });
    },
    // nach der Weiterleitung zur Anmeldung dort weitermachen
    wiederaufnehmen() {
      const e = JSON.parse(localStorage.getItem(ENTWURF) || 'null');
      if (!e || !(e.text || e.titel)) return;
      song = (e.song && songZu(e.song)) || null;
      bearbeitet = e.bearbeitet || null;
      art = e.art;
      oeffne({ titel: e.titel, interpret: e.interpret, text: e.text, fest: !!song || !!bearbeitet });
    },
  };
}
