// Gleichmäßiges Mitrollen (Auto-Scroll) eines Elements.
export class Rollen {
  constructor(element, geaendert) {
    this.el = element;
    this.geaendert = geaendert;          // (läuft) => void
    this.tempo = 25;                     // Bildpunkte je Sekunde
    this.bild = null;
  }

  get laeuft() { return this.bild !== null; }

  start() {
    const platz = () => this.el.scrollHeight - this.el.clientHeight;
    if (this.laeuft || platz() <= 2) return;
    if (this.el.scrollTop >= platz() - 2) this.el.scrollTop = 0;
    let stelle = this.el.scrollTop, gesetzt = stelle, vorher = performance.now();
    const schritt = jetzt => {
      const dauer = Math.min(jetzt - vorher, 100) / 1000;
      vorher = jetzt;
      // hat jemand selbst geschoben, geht es von dort weiter
      if (Math.abs(this.el.scrollTop - gesetzt) > 3) stelle = this.el.scrollTop;
      stelle += this.tempo * dauer;
      this.el.scrollTop = stelle;
      gesetzt = this.el.scrollTop;
      if (stelle >= platz()) return this.stopp();
      this.bild = requestAnimationFrame(schritt);
    };
    this.bild = requestAnimationFrame(schritt);
    this.geaendert(true);
  }

  stopp() {
    if (!this.laeuft) return;
    cancelAnimationFrame(this.bild);
    this.bild = null;
    this.geaendert(false);
  }

  um() { if (this.laeuft) this.stopp(); else this.start(); }
}
