// Anmerkungen mit dem Apple Pencil (oder der Maus) auf PDF-Seiten.
// Striche werden relativ zur Seitenbreite gespeichert (x, y je / Breite), damit sie bei jedem Zoom passen.
// Datenform je Song: { [materialSchlüssel]: { [seitenNr]: [ { c: Farbe, w: Dicke, a: Deckkraft, p: [[x, y], …] } ] } }

export const FARBEN = { rot: '#d62828', blau: '#1d4ed8', schwarz: '#111111', gelb: '#facc15' };

// Striche eines Songs lesen/ändern, ohne das Original zu verändern
export const striche = (daten, schluessel, seite) => daten?.[schluessel]?.[seite] || [];
export function mitStrichen(daten, schluessel, seite, neu) {
  const kopie = { ...(daten || {}) };
  const m = { ...(kopie[schluessel] || {}) };
  if (neu.length) m[seite] = neu; else delete m[seite];
  if (Object.keys(m).length) kopie[schluessel] = m; else delete kopie[schluessel];
  return kopie;
}

// Abstand eines Punkts zu einer Strecke
function abstand(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
// Trifft der Radierer (x, y, Radius r) diesen Strich?
export function trifft(strich, x, y, r) {
  const p = strich.p;
  if (p.length === 1) return Math.hypot(p[0][0] - x, p[0][1] - y) <= r;
  for (let i = 1; i < p.length; i++) if (abstand(x, y, p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]) <= r + strich.w / 2000) return true;
  return false;
}

// Eine Zeichenfläche über einer Seite. werkzeug() liefert { art: 'stift'|'marker'|'radierer', farbe, dicke }.
// geaendert(striche) wird nach jedem Strich/Radieren gerufen.
export function ebene({ striche: start, werkzeug, geaendert, rueckgaengigMerker }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'ueber';
  let liste = start.map(s => s);
  let aktiv = null;

  const breite = () => canvas.clientWidth || 1;
  function pinsel(g, s, bis) {
    const b = canvas.width / (canvas.clientWidth || 1);       // Bildpunkte je CSS-Pixel
    g.lineCap = g.lineJoin = 'round';
    g.strokeStyle = s.c;
    g.globalAlpha = s.a;
    g.lineWidth = s.w / 1000 * canvas.width;
    g.beginPath();
    const p = s.p.slice(0, bis);
    g.moveTo(p[0][0] * canvas.width, p[0][1] * canvas.width);
    if (p.length === 1) g.lineTo(p[0][0] * canvas.width + 0.01, p[0][1] * canvas.width);
    for (const q of p.slice(1)) g.lineTo(q[0] * canvas.width, q[1] * canvas.width);
    g.stroke();
    void b;
  }
  function zeichne() {
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, canvas.width, canvas.height);
    for (const s of liste) pinsel(g, s);
    if (aktiv) pinsel(g, aktiv);
  }
  function passe() {                                           // nach dem Größenändern der Seite
    const dichte = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dichte), h = Math.round(canvas.clientHeight * dichte);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    zeichne();
  }
  const punkt = e => {
    const r = canvas.getBoundingClientRect();
    return [Math.round((e.clientX - r.left) / r.width * 10000) / 10000, Math.round((e.clientY - r.top) / r.width * 10000) / 10000];
  };

  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') return;                     // Finger blättert, nur Stift und Maus zeichnen
    const w = werkzeug();
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    const [x, y] = punkt(e);
    if (w.art === 'radierer') { aktiv = { radierer: true }; radiere(x, y); return; }
    aktiv = { c: w.farbe, w: w.art === 'marker' ? w.dicke * 4 : w.dicke, a: w.art === 'marker' ? 0.35 : 1, p: [[x, y]] };
    zeichne();
  });
  function radiere(x, y) {
    const r = 12 / breite();
    const rest = liste.filter(s => !trifft(s, x, y, r));
    if (rest.length !== liste.length) { liste = rest; zeichne(); aktiv.geaendert = true; }
  }
  canvas.addEventListener('pointermove', e => {
    if (!aktiv) return;
    const feinere = e.getCoalescedEvents?.();
    for (const ev of (feinere?.length ? feinere : [e])) {
      const [x, y] = punkt(ev);
      if (aktiv.radierer) radiere(x, y);
      else if (Math.hypot(x - aktiv.p.at(-1)[0], y - aktiv.p.at(-1)[1]) > 0.0008) aktiv.p.push([x, y]);
    }
    if (!aktiv.radierer) zeichne();
  });
  const ende = () => {
    if (!aktiv) return;
    const a = aktiv;
    aktiv = null;
    if (a.radierer) { if (a.geaendert) geaendert(liste); return; }
    liste = [...liste, a];
    zeichne();
    rueckgaengigMerker?.(api);
    geaendert(liste);
  };
  canvas.addEventListener('pointerup', ende);
  canvas.addEventListener('pointercancel', ende);

  const api = {
    canvas, passe,
    // letzten Strich dieser Seite zurücknehmen
    zurueck() { if (!liste.length) return false; liste = liste.slice(0, -1); zeichne(); geaendert(liste); return true; },
    leeren() { liste = []; zeichne(); geaendert(liste); },
    hat: () => liste.length > 0,
  };
  return api;
}
