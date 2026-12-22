// Dialog (nicht modal) an seiner Kopfzeile mit Finger, Pencil oder Maus verschiebbar machen.
// Die Position bleibt, bis die Seite neu geladen wird; beim Öffnen wird sie in den Bildschirm geholt.
export function verschiebbar(dialog) {
  const kopf = dialog.querySelector('.dialogkopf');
  kopf.classList.add('griff');
  let start = null;
  kopf.addEventListener('pointerdown', e => {
    if (e.target.closest('button, input, select, textarea, a')) return;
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
