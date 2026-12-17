// YouTube- und Spotify-Links eines Songs erkennen. Ohne DOM, damit per Node testbar.
import { norm } from './suche.js';

export const medienSchluessel = song => norm(song.titel) + '|' + norm(song.interpret);

function adresse(text) {
  const t = text.trim();
  try { return new URL(/^[a-z]+:/i.test(t) ? t : 'https://' + t); } catch { return null; }
}

// -> { id, start } oder null
export function youtube(text) {
  const u = adresse(text || '');
  if (!u) return null;
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1);
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = u.searchParams.get('v') || u.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1];
  }
  if (!/^[\w-]{11}$/.test(id || '')) return null;
  const t = (u.searchParams.get('t') || u.searchParams.get('start') || '').match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  return { id, start: t ? (+t[1] || 0) * 3600 + (+t[2] || 0) * 60 + (+t[3] || 0) : 0 };
}

// -> { art, id } oder null
export function spotify(text) {
  const t = (text || '').trim();
  let m = t.match(/^spotify:(track|album|playlist):([A-Za-z0-9]{22})$/);
  if (!m) {
    const u = adresse(t);
    if (u?.hostname !== 'open.spotify.com') return null;
    m = u.pathname.match(/^\/(?:intl-[a-z-]+\/)?(?:embed\/)?(track|album|playlist)\/([A-Za-z0-9]{22})\/?$/);
  }
  return m ? { art: m[1], id: m[2] } : null;
}

export const DIENSTE = {
  youtube: {
    name: 'YouTube', lese: youtube,
    einbetten: v => `https://www.youtube-nocookie.com/embed/${v.id}?rel=0${v.start ? `&start=${v.start}` : ''}`,
    suche: q => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q),
  },
  spotify: {
    name: 'Spotify', lese: spotify,
    einbetten: v => `https://open.spotify.com/embed/${v.art}/${v.id}`,
    suche: q => 'https://open.spotify.com/search/' + encodeURIComponent(q),
  },
};
