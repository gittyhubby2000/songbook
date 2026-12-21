// Woher die Daten kommen: vom lokalen Server (Werkzeuge/app_server.py) oder direkt aus Google Drive.
// Beide Quellen bieten: katalog() -> {daten, hinweis}, datei(pfad) -> ArrayBuffer.

import { ordnerTeile } from './ablage.js';

export class AnmeldungNoetig extends Error {
  constructor() { super('Bitte bei Google anmelden.'); this.name = 'AnmeldungNoetig'; }
}

const KATALOG = 'Katalog/katalog.json';
// Links zu YouTube/Spotify je Song; die einzige Datei unter Katalog/, die die App schreibt
// Zusatzdateien unter Katalog/: Schlüssel je Eintrag, Änderungen werden zusammengeführt
const ZUSATZ = {
  medien: { datei: 'medien.json', kennung: 'medien', stand: 'songbook-medien', offen: 'songbook-medien-offen' },
  listen: { datei: 'listen.json', kennung: 'listen', stand: 'songbook-listen', offen: 'songbook-listen-offen' },
  notizen: { datei: 'notizen.json', kennung: 'notizen', stand: 'songbook-notizen', offen: 'songbook-notizen-offen' },
  anmerkungen: { datei: 'anmerkungen.json', kennung: 'anmerkungen', stand: 'songbook-anmerkungen', offen: 'songbook-anmerkungen-offen' },
  flaggen: { datei: 'flaggen.json', kennung: 'flaggen', stand: 'songbook-flaggen', offen: 'songbook-flaggen-offen' },
};

export class LokalQuelle {
  name = 'lokal';
  constructor(basis = 'daten/', holen = (...a) => fetch(...a)) {
    this.basis = basis;
    this.holen = holen;
  }

  async datei(pfad) {
    const antwort = await this.holen(this.basis + pfad.split('/').map(encodeURIComponent).join('/'));
    if (!antwort.ok) throw new Error(`Datei nicht gefunden (${antwort.status}): ${pfad}`);
    return antwort.arrayBuffer();
  }

  async katalog() {
    return { daten: JSON.parse(new TextDecoder().decode(await this.datei(KATALOG))), hinweis: '' };
  }

  async zusatzLesen(a) {
    const antwort = await this.holen(this.basis + 'Katalog/' + a.datei);
    return antwort.ok ? antwort.json() : {};
  }

  async zusatzSchreiben(a, schluessel, wert) {
    const alle = { ...await this.zusatzLesen(a), [schluessel]: wert };
    const antwort = await this.holen(this.basis + 'Katalog/' + a.datei, { method: 'PUT', headers: { 'X-Songbook': '1' }, body: JSON.stringify(alle, null, 1) });
    if (!antwort.ok) throw new Error(`Speichern fehlgeschlagen (${antwort.status}).`);
    return 'datei';
  }

  medien() { return this.zusatzLesen(ZUSATZ.medien); }
  speichereMedien(schluessel, eintrag) { return this.zusatzSchreiben(ZUSATZ.medien, schluessel, eintrag); }
  listen() { return this.zusatzLesen(ZUSATZ.listen); }
  speichereListe(schluessel, wert) { return this.zusatzSchreiben(ZUSATZ.listen, schluessel, wert); }
  flaggen() { return this.zusatzLesen(ZUSATZ.flaggen); }
  speichereFlaggen(schluessel, wert) { return this.zusatzSchreiben(ZUSATZ.flaggen, schluessel, wert); }
  notizen() { return this.zusatzLesen(ZUSATZ.notizen); }
  speichereNotiz(schluessel, wert) { return this.zusatzSchreiben(ZUSATZ.notizen, schluessel, wert); }
  anmerkungen() { return this.zusatzLesen(ZUSATZ.anmerkungen); }
  speichereAnmerkung(schluessel, wert) { return this.zusatzSchreiben(ZUSATZ.anmerkungen, schluessel, wert); }

  // Dateien aus Songs/, auch solche, die katalog_bauen.py noch nicht aufgenommen hat
  async eigene() {
    const antwort = await this.holen(this.basis + 'eigene.json');
    return antwort.ok ? antwort.json() : [];
  }

  async speichern({ interpret, titel, name, inhalt, pfad }) {
    const ziel = pfad || [...ordnerTeile(interpret, titel), name].join('/');
    const antwort = await this.holen(this.basis + ziel.split('/').map(encodeURIComponent).join('/'), {
      method: pfad ? 'PUT' : 'POST', headers: { 'X-Songbook': '1' }, body: inhalt,
    });
    if (!antwort.ok) throw new Error(antwort.status === 409 ? 'Diese Datei gibt es schon.' : `Speichern fehlgeschlagen (${antwort.status}).`);
    const { datei } = await antwort.json();
    return { interpret, titel, datei };
  }

}

// ---------- Google Drive ----------

const API = 'https://www.googleapis.com/drive/v3/files';
// lesen: alles; schreiben: nur Dateien, die die App selbst angelegt hat
const RECHT = 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file';
const HOCHLADEN = 'https://www.googleapis.com/upload/drive/v3/files';
const EIGENE = 'songbook-eigene';
const ORDNER = 'application/vnd.google-apps.folder';
const kurz = s => { while (new TextEncoder().encode(s).length > 110) s = s.slice(0, -1); return s; };   // Grenze für appProperties
const TOKEN = 'songbook-token', STAND = 'songbook-oauth';

const zitat = s => "'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";

export class DriveQuelle {
  name = 'drive';
  constructor(konfig, umgebung = {}) {
    this.konfig = konfig;
    this.holen = umgebung.holen || ((...a) => fetch(...a));
    this.speicher = umgebung.speicher || localStorage;
    this.cache = umgebung.cache !== undefined ? umgebung.cache
      : (globalThis.caches ? caches.open('songbook-daten') : null);
    this.ordnerListen = new Map();
  }

  // ----- Anmeldung (Weiterleitung, Token steht danach im #-Teil der Adresse) -----
  anmelden(ort = location, merker = sessionStorage) {
    const state = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
    merker.setItem(STAND, JSON.stringify({ state, hash: ort.hash }));
    this.speicher.setItem(STAND, JSON.stringify({ state, hash: ort.hash }));   // iPad-App: sessionStorage kann verloren gehen
    const q = new URLSearchParams({
      client_id: this.konfig.googleClientId, redirect_uri: ort.origin + ort.pathname,
      response_type: 'token', scope: RECHT, state,
    });
    ort.assign('https://accounts.google.com/o/oauth2/v2/auth?' + q);
  }

  // true, wenn die Adresse eine Antwort von Google enthielt
  rueckkehr(ort = location, verlauf = history, merker = sessionStorage) {
    const p = new URLSearchParams(ort.hash.slice(1));
    if (!p.has('access_token') && !p.has('error')) return false;
    const gemerkt = JSON.parse(merker.getItem(STAND) || this.speicher.getItem(STAND) || 'null');
    merker.removeItem(STAND);
    this.speicher.removeItem(STAND);
    const gueltig = gemerkt && p.get('state') === gemerkt.state;
    if (gueltig && p.has('access_token')) {
      const bis = Date.now() + (Number(p.get('expires_in') || 3600) - 60) * 1000;
      this.speicher.setItem(TOKEN, JSON.stringify({ token: p.get('access_token'), bis, rechte: p.get('scope') || '' }));
    }
    verlauf.replaceState(null, '', ort.pathname + ort.search + (gueltig ? gemerkt.hash : ''));
    return true;
  }

  token() {
    const t = JSON.parse(this.speicher.getItem(TOKEN) || 'null');
    return t && t.bis > Date.now() ? t.token : null;
  }

  darfSchreiben() {
    return !!this.token() && /auth\/drive(\.file)?(\s|$)/.test(JSON.parse(this.speicher.getItem(TOKEN)).rechte || '');
  }

  async api(url, { headers = {}, ...rest } = {}) {
    const token = this.token();
    if (!token) throw new AnmeldungNoetig();
    const antwort = await this.holen(url, { ...rest, headers: { ...headers, Authorization: 'Bearer ' + token } });
    if (antwort.status === 401) {
      this.speicher.removeItem(TOKEN);
      throw new AnmeldungNoetig();
    }
    if (!antwort.ok) throw new Error('Google Drive antwortet mit Fehler ' + antwort.status);
    return antwort;
  }

  async suche(q) {
    const treffer = [];
    let seite = '';
    do {
      const p = new URLSearchParams({ q: q + ' and trashed=false', fields: 'nextPageToken,files(id,name,mimeType)', pageSize: '1000' });
      if (seite) p.set('pageToken', seite);
      const d = await (await this.api(API + '?' + p)).json();
      treffer.push(...d.files);
      seite = d.nextPageToken || '';
    } while (seite);
    return treffer;
  }

  // Inhalt eines Ordners als Name -> Datei (Namen vereinheitlicht, macOS schreibt Umlaute teils zerlegt)
  liste(ordnerId) {
    let l = this.ordnerListen.get(ordnerId);
    if (!l) {
      l = this.suche(zitat(ordnerId) + ' in parents').then(fs => new Map(fs.map(f => [f.name.normalize('NFC'), f])));
      l.catch(() => this.ordnerListen.delete(ordnerId));
      this.ordnerListen.set(ordnerId, l);
    }
    return l;
  }

  async finde(wurzel, pfad) {
    let eintrag = { id: wurzel };
    for (const teil of pfad.split('/')) {
      eintrag = (await this.liste(eintrag.id)).get(teil.normalize('NFC'));
      if (!eintrag) return null;
    }
    return eintrag;
  }

  async wurzel() {
    if (this.wurzelId) return this.wurzelId;
    const ordner = await this.suche(`mimeType=${zitat(ORDNER)} and name=${zitat(this.konfig.ordnerName || 'Songbook')}`);
    for (const o of ordner) {
      if (await this.finde(o.id, KATALOG)) return (this.wurzelId = o.id);
    }
    throw new Error(`Kein Ordner „${this.konfig.ordnerName || 'Songbook'}“ mit ${KATALOG} in diesem Google-Konto gefunden.`);
  }

  schluessel(pfad) {
    return 'https://songbook.invalid/' + pfad.split('/').map(encodeURIComponent).join('/');
  }

  async ausCache(pfad) {
    const treffer = this.cache && await (await this.cache).match(this.schluessel(pfad));
    return treffer ? treffer.arrayBuffer() : null;
  }

  // ----- Offline-Speicher verwalten (nur die Noten-Dateien; der Katalog bleibt, damit die Liste offline geht) -----
  async vergiss(pfade) {
    const c = this.cache && await this.cache;
    let n = 0;
    for (const p of pfade) if (c && await c.delete(this.schluessel(p))) n++;
    return n;
  }

  async vergissAlles() {
    const c = this.cache && await this.cache;
    if (!c) return 0;
    const behalten = this.schluessel(KATALOG);
    let n = 0;
    for (const r of await c.keys()) if (r.url !== behalten && await c.delete(r)) n++;
    return n;
  }

  async zwischengespeichert() {
    const c = this.cache && await this.cache;
    return c ? (await c.keys()).length - 1 : 0;
  }

  async ausDrive(pfad, driveId) {
    const datei = driveId ? { id: driveId } : await this.finde(await this.wurzel(), pfad);
    if (!datei) throw new Error('In Google Drive nicht gefunden: ' + pfad);
    const bytes = await (await this.api(`${API}/${encodeURIComponent(datei.id)}?alt=media`)).arrayBuffer();
    if (this.cache) {
      try { await (await this.cache).put(this.schluessel(pfad), new Response(bytes.slice(0))); }
      catch (e) { console.warn('Zwischenspeichern nicht möglich', e); }
    }
    return bytes;
  }

  // Auszüge ändern sich nicht -> erst Zwischenspeicher. Eigene Materialien und Katalog -> erst Drive.
  async datei(pfad, driveId) {
    if (pfad.startsWith('Auszuege/')) return (await this.ausCache(pfad)) || this.ausDrive(pfad);
    try {
      return await this.ausDrive(pfad, driveId);
    } catch (fehler) {
      const alt = await this.ausCache(pfad);
      if (alt) return alt;
      throw fehler;
    }
  }

  async katalog() {
    let bytes, hinweis = '';
    try {
      bytes = await this.ausDrive(KATALOG);
    } catch (fehler) {
      bytes = await this.ausCache(KATALOG);
      if (!bytes) throw fehler;
      hinweis = fehler instanceof AnmeldungNoetig ? 'Nicht angemeldet: gespeicherter Stand.' : 'Offline: gespeicherter Stand.';
    }
    return { daten: JSON.parse(new TextDecoder().decode(bytes)), hinweis };
  }

  // Von der App angelegte Materialien (an appProperties erkennbar); offline der zuletzt gesehene Stand
  async eigene() {
    try {
      const p = new URLSearchParams({
        q: "appProperties has { key='songbook' and value='material' } and trashed=false",
        fields: 'files(id,name,appProperties)', pageSize: '1000',
      });
      const d = await (await this.api(API + '?' + p)).json();
      const liste = d.files.map(f => ({ driveId: f.id, name: f.name, titel: f.appProperties.titel,
        interpret: f.appProperties.interpret || '', instrument: f.appProperties.instrument || '' }));
      const frisch = JSON.parse(this.speicher.getItem(EIGENE) || '[]')
        .filter(e => e.neuBis > Date.now() && !liste.some(x => x.driveId === e.driveId));
      liste.push(...frisch);
      this.speicher.setItem(EIGENE, JSON.stringify(liste));
      return liste;
    } catch (fehler) {
      return JSON.parse(this.speicher.getItem(EIGENE) || '[]');
    }
  }

  lies(schluessel) {
    return JSON.parse(this.speicher.getItem(schluessel) || '{}');
  }

  // Die eigene Datei der App (an appProperties erkennbar). Liegt stattdessen eine von Hand abgelegte Datei
  // mit diesem Namen im Katalog-Ordner (z. B. aus Google Drive für Desktop), wird sie gelesen, aber nicht
  // verändert: beim ersten Ändern legt die App ihre eigene Datei an.
  async zusatzDatei(a) {
    const p = new URLSearchParams({ q: `appProperties has { key='songbook' and value='${a.kennung}' } and trashed=false`, fields: 'files(id)' });
    const eigene = (await (await this.api(API + '?' + p)).json()).files[0];
    if (eigene) return { id: eigene.id, eigen: true };
    const katalog = await this.finde(await this.wurzel(), 'Katalog');
    const von_hand = katalog && (await this.liste(katalog.id)).get(a.datei.normalize('NFC'));
    return von_hand ? { id: von_hand.id, eigen: false } : { id: undefined, eigen: true };
  }

  // Stand aus Drive, darüber die noch nicht hochgeladenen Änderungen dieses Geräts
  async zusatzLesen(a) {
    try {
      const { id } = await this.zusatzDatei(a);
      const fern = id ? await (await this.api(`${API}/${encodeURIComponent(id)}?alt=media`)).json() : {};
      const offen = this.lies(a.offen);
      this.speicher.setItem(a.stand, JSON.stringify({ ...fern, ...offen }));
      if (Object.keys(offen).length && this.darfSchreiben()) await this.zusatzHochladen(a);
    } catch (fehler) {
      console.warn(`${a.kennung}: gespeicherter Stand`, fehler.message);
    }
    return this.lies(a.stand);
  }

  async zusatzSchreiben(a, schluessel, wert) {
    for (const ablage of [a.stand, a.offen]) {
      this.speicher.setItem(ablage, JSON.stringify({ ...this.lies(ablage), [schluessel]: wert }));
    }
    if (!this.darfSchreiben()) return 'geraet';
    await this.zusatzHochladen(a);
    return 'drive';
  }

  // erst neu lesen, damit Änderungen vom anderen Gerät erhalten bleiben
  async zusatzHochladen(a) {
    const { id, eigen } = await this.zusatzDatei(a);
    const fern = id ? await (await this.api(`${API}/${encodeURIComponent(id)}?alt=media`)).json() : {};
    const offen = this.lies(a.offen);
    const inhalt = JSON.stringify({ ...fern, ...offen }, null, 1);
    const typ = 'application/json';
    if (id && eigen) {
      await this.api(`${HOCHLADEN}/${encodeURIComponent(id)}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': typ }, body: inhalt });
    } else {
      const katalog = (await this.finde(await this.wurzel(), 'Katalog')).id;
      await this.hochladen({ name: a.datei, parents: [katalog], appProperties: { songbook: a.kennung } }, inhalt, typ);
    }
    this.speicher.removeItem(a.offen);
    this.speicher.setItem(a.stand, inhalt);
  }

  medien() { return this.zusatzLesen(ZUSATZ.medien); }
  speichereMedien(schluessel, eintrag) { return this.zusatzSchreiben(ZUSATZ.medien, schluessel, eintrag); }
  listen() { return this.zusatzLesen(ZUSATZ.listen); }
  speichereListe(schluessel, wert) { return this.zusatzSchreiben(ZUSATZ.listen, schluessel, wert); }
  flaggen() { return this.zusatzLesen(ZUSATZ.flaggen); }
  speichereFlaggen(schluessel, wert) { return this.zusatzSchreiben(ZUSATZ.flaggen, schluessel, wert); }
  notizen() { return this.zusatzLesen(ZUSATZ.notizen); }
  speichereNotiz(schluessel, wert) { return this.zusatzSchreiben(ZUSATZ.notizen, schluessel, wert); }
  anmerkungen() { return this.zusatzLesen(ZUSATZ.anmerkungen); }
  speichereAnmerkung(schluessel, wert) { return this.zusatzSchreiben(ZUSATZ.anmerkungen, schluessel, wert); }

  async hochladen(meta, inhalt, typ) {
    const grenze = 'songbook-' + Date.now().toString(36);
    const body = new Blob([
      `--${grenze}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
      `--${grenze}\r\nContent-Type: ${typ}\r\n\r\n`, inhalt, `\r\n--${grenze}--`,
    ]);
    return (await this.api(HOCHLADEN + '?uploadType=multipart&fields=id', {
      method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + grenze }, body,
    })).json();
  }

  async ordner(eltern, name) {
    const vorhanden = (await this.liste(eltern)).get(name.normalize('NFC'));
    if (vorhanden) return vorhanden.id;
    const neu = await (await this.api(API + '?fields=id', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: ORDNER, parents: [eltern] }),
    })).json();
    this.ordnerListen.delete(eltern);
    return neu.id;
  }

  // Neue Datei anlegen (ohne driveId) oder eine von der App angelegte überschreiben
  async speichern({ interpret, titel, instrument, name, inhalt, typ, driveId }) {
    if (!this.darfSchreiben()) throw new AnmeldungNoetig();
    if (driveId) {
      await this.api(`${HOCHLADEN}/${encodeURIComponent(driveId)}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': typ }, body: inhalt });
      return { interpret, titel, instrument, name, driveId };
    }
    let eltern = await this.wurzel();
    const teile = ordnerTeile(interpret, titel);
    for (const teil of teile) eltern = await this.ordner(eltern, teil);
    if ((await this.liste(eltern)).has(name.normalize('NFC'))) throw new Error('Diese Datei gibt es schon.');
    const meta = { name, parents: [eltern],
      appProperties: { songbook: 'material', titel: kurz(titel), interpret: kurz(interpret), instrument: kurz(instrument || '') } };
    const neu = await this.hochladen(meta, inhalt, typ);
    this.ordnerListen.delete(eltern);
    const eintrag = { interpret, titel, instrument, name, driveId: neu.id, neuBis: Date.now() + 10 * 60 * 1000 };
    // die Suche von Drive kennt neue Dateien manchmal erst etwas später
    this.speicher.setItem(EIGENE, JSON.stringify([...JSON.parse(this.speicher.getItem(EIGENE) || '[]'), eintrag]));
    return eintrag;
  }
}
