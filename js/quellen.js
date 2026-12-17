// Woher die Daten kommen: vom lokalen Server (Werkzeuge/app_server.py) oder direkt aus Google Drive.
// Beide Quellen bieten: katalog() -> {daten, hinweis}, datei(pfad) -> ArrayBuffer.

export class AnmeldungNoetig extends Error {
  constructor() { super('Bitte bei Google anmelden.'); this.name = 'AnmeldungNoetig'; }
}

const KATALOG = 'Katalog/katalog.json';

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
}

// ---------- Google Drive ----------

const API = 'https://www.googleapis.com/drive/v3/files';
const RECHT = 'https://www.googleapis.com/auth/drive.readonly';
const ORDNER = 'application/vnd.google-apps.folder';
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
      this.speicher.setItem(TOKEN, JSON.stringify({ token: p.get('access_token'), bis }));
    }
    verlauf.replaceState(null, '', ort.pathname + ort.search + (gueltig ? gemerkt.hash : ''));
    return true;
  }

  token() {
    const t = JSON.parse(this.speicher.getItem(TOKEN) || 'null');
    return t && t.bis > Date.now() ? t.token : null;
  }

  async api(url) {
    const token = this.token();
    if (!token) throw new AnmeldungNoetig();
    const antwort = await this.holen(url, { headers: { Authorization: 'Bearer ' + token } });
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

  async ausDrive(pfad) {
    const datei = await this.finde(await this.wurzel(), pfad);
    if (!datei) throw new Error('In Google Drive nicht gefunden: ' + pfad);
    const bytes = await (await this.api(`${API}/${encodeURIComponent(datei.id)}?alt=media`)).arrayBuffer();
    if (this.cache) {
      try { await (await this.cache).put(this.schluessel(pfad), new Response(bytes.slice(0))); }
      catch (e) { console.warn('Zwischenspeichern nicht möglich', e); }
    }
    return bytes;
  }

  // Auszüge ändern sich nicht -> erst Zwischenspeicher. Eigene Materialien und Katalog -> erst Drive.
  async datei(pfad) {
    if (pfad.startsWith('Auszuege/')) return (await this.ausCache(pfad)) || this.ausDrive(pfad);
    try {
      return await this.ausDrive(pfad);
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
}
