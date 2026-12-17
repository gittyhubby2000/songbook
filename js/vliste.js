// Liste, die nur die sichtbaren Zeilen erzeugt (5000+ Einträge auf dem iPad).

export class VirtuelleListe {
  constructor(el, hoehe, zeichne) {
    this.el = el;
    this.hoehe = hoehe;
    this.zeichne = zeichne;          // (eintrag, button) => void
    this.eintraege = [];
    this.raum = document.createElement('div');
    this.raum.className = 'raum';
    el.replaceChildren(this.raum);
    el.addEventListener('scroll', () => this.male(), { passive: true });
    new ResizeObserver(() => this.male()).observe(el);
  }

  setze(eintraege, { nachOben = true } = {}) {
    this.eintraege = eintraege;
    this.raum.style.height = eintraege.length * this.hoehe + 'px';
    if (nachOben) this.el.scrollTop = 0;
    this.male(true);
  }

  male(neu = false) {
    const von = Math.max(0, Math.floor(this.el.scrollTop / this.hoehe) - 8);
    const bis = Math.min(this.eintraege.length, von + Math.ceil((this.el.clientHeight || 800) / this.hoehe) + 16);
    if (!neu && von === this.von && bis === this.bis) return;
    this.von = von;
    this.bis = bis;
    const zeilen = [];
    for (let i = von; i < bis; i++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'zeile';
      b.style.top = i * this.hoehe + 'px';
      b.style.height = this.hoehe + 'px';
      b.dataset.nr = i;
      this.zeichne(this.eintraege[i], b);
      zeilen.push(b);
    }
    this.raum.replaceChildren(...zeilen);
  }

  zeige(nr) {
    const oben = nr * this.hoehe;
    if (oben < this.el.scrollTop) this.el.scrollTop = oben;
    else if (oben + this.hoehe > this.el.scrollTop + this.el.clientHeight) this.el.scrollTop = oben + this.hoehe - this.el.clientHeight;
    this.male(true);
  }
}

export function zeilenText(button, titel, zusatz) {
  const t = document.createElement('span');
  t.className = 't';
  t.textContent = titel;
  const a = document.createElement('span');
  a.className = 'a';
  a.textContent = zusatz;
  button.append(t, a);
}
