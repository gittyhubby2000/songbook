// Dialog (nicht modal) an seiner Kopfzeile mit Finger, Pencil oder Maus verschiebbar machen.
// Die Position bleibt, bis die Seite neu geladen wird; beim Öffnen wird sie in den Bildschirm geholt.
export function verschiebbar(dialog) {
  const kopf = dialog.querySelector('.dialogkopf');
  kopf.classList.add('griff');
  let start = null;
  kopf.addEventListener('pointerdown', e => {
    if (e.target.closest('button, input, select, textarea, a') || dialog.classList.contains('angeheftet')) return;
    const r = dialog.getBoundingClientRect();
    start = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    Object.assign(dialog.style, { left: r.left + 'px', top: r.top + 'px', right: 'auto', bottom: 'auto' });
    kopf.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  kopf.addEventListener('pointermove', e => {
    if (!start) return;
    const r = dialog.getBoundingClientRect();
    const x = Math.min(Math.max(e.clientX - start.dx, 8 - r.width + 80), innerWidth - 80);
    const y = Math.min(Math.max(e.clientY - start.dy, 0), innerHeight - 40);
    dialog.style.left = x + 'px';
    dialog.style.top = y + 'px';
  });
  const ende = () => { start = null; };
  kopf.addEventListener('pointerup', ende);
  kopf.addEventListener('pointercancel', ende);
  // Beim Öffnen: liegt der Dialog nicht mehr im Bild (z. B. nach Drehen des iPads), zurück an den Standardplatz
  return () => {
    const r = dialog.getBoundingClientRect();
    if (dialog.style.left && (r.right < 80 || r.left > innerWidth - 80 || r.top > innerHeight - 40)) {
      for (const k of ['left', 'top', 'right', 'bottom']) dialog.style[k] = '';
    }
  };
}

// Dialog an eine Seitenleiste („Dock“) anheften: Der Dialog zieht in den Container um und schwebt nicht mehr über dem Notenblatt.
// Liefert { setze(an), an() }; `merke(an)` wird nur bei Bedienung durch den Nutzer gerufen.
export function anheftbar(dialog, dock, { an = false, merke = () => {} } = {}) {
  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.className = 'knopf pin';
  knopf.textContent = '📌';
  const kopf = dialog.querySelector('.dialogkopf');
  kopf.querySelector('h3').after(knopf);
  const setze = ein => {
    dialog.classList.toggle('angeheftet', ein);
    knopf.setAttribute('aria-pressed', ein);
    knopf.setAttribute('aria-label', ein ? 'Von der Seitenleiste lösen' : 'An die Seitenleiste anheften');
    knopf.title = knopf.getAttribute('aria-label');
    for (const k of ['left', 'top', 'right', 'bottom']) dialog.style[k] = '';
    (ein ? dock : document.body).append(dialog);
  };
  knopf.addEventListener('click', () => { const ein = !dialog.classList.contains('angeheftet'); setze(ein); merke(ein); });
  // Dock nur zeigen, solange ein angehefteter Dialog offen ist
  new MutationObserver(() => { dock.hidden = !dock.querySelector('dialog[open]'); })
    .observe(dock, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
  dock.hidden = !dock.querySelector('dialog[open]');
  setze(an);
  return { setze, an: () => dialog.classList.contains('angeheftet') };
}
