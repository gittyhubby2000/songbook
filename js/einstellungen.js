// Einstellungen dieses Geräts (Farbschema, Notenblätter umkehren, Auto-Offline) und die Liste der zuletzt geöffneten Songs.
// Ohne DOM-Zugriff außer wendeAn(); alles andere per Node testbar.

const SCHLUESSEL = 'songbook-einstellungen', ZULETZT = 'songbook-zuletzt', ABGLEICH = 'songbook-offline-abgleich';
export const STANDARD = { thema: 'auto', notenDunkel: false, autoOffline: true, zwei: false, angeheftet: {} };

export function lade(speicher = localStorage) {
  try { return { ...STANDARD, ...JSON.parse(speicher.getItem(SCHLUESSEL) || '{}') }; } catch { return { ...STANDARD }; }
}
export const speichere = (e, speicher = localStorage) => speicher.setItem(SCHLUESSEL, JSON.stringify(e));

// „auto“ folgt dem System
export const loeseThema = (thema, systemDunkel) => thema === 'dunkel' || (thema === 'auto' && systemDunkel) ? 'dunkel' : 'hell';

export function wendeAn(e, wurzel = document.documentElement, system = matchMedia('(prefers-color-scheme: dark)').matches) {
  wurzel.dataset.thema = loeseThema(e.thema, system);
  wurzel.dataset.noten = e.notenDunkel ? 'dunkel' : 'hell';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', wurzel.dataset.thema === 'dunkel' ? '#15130f' : '#f6f4ef');
}

// Zuletzt geöffnete Songs: neueste zuerst, ohne Doppelte
export function merkeZuletzt(liste, songId, max = 40) {
  return [songId, ...liste.filter(i => i !== songId)].slice(0, max);
}
export const zuletztLesen = (speicher = localStorage) => { try { return JSON.parse(speicher.getItem(ZULETZT) || '[]'); } catch { return []; } };
export const zuletztSchreiben = (liste, speicher = localStorage) => speicher.setItem(ZULETZT, JSON.stringify(liste));

// Auto-Offline höchstens alle 12 Stunden
export const abgleichFaellig = (speicher = localStorage, jetzt = Date.now()) => jetzt - Number(speicher.getItem(ABGLEICH) || 0) > 12 * 3600 * 1000;
export const abgleichMerken = (speicher = localStorage, jetzt = Date.now()) => speicher.setItem(ABGLEICH, String(jetzt));
export const abgleichZuruecksetzen = (speicher = localStorage) => speicher.removeItem(ABGLEICH);
