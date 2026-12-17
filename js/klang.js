// Abspielen mit selbst erzeugten Klängen (Web Audio), ohne Klangdateien und ohne Internet.

export const frequenz = midi => 440 * 2 ** ((midi - 69) / 12);

export const KLAENGE = { klavier: 'Klavier', epiano: 'E-Piano', gitarre: 'Gitarre', orgel: 'Orgel', streicher: 'Streicher', floete: 'Flöte' };

// Hüllkurve: ansteigen, halten bzw. ausklingen, loslassen
function huelle(ctx, ziel, t, dauer, { laut, an = 0.008, abkling = 0, los = 0.12 }) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(laut, t + an);
  if (abkling) g.gain.setTargetAtTime(0, t + an, abkling);
  g.gain.setTargetAtTime(0, t + Math.max(an, dauer), los / 3);
  g.connect(ziel);
  return g;
}

function ton(ctx, ziel, f, t, ende, typ = 'sine', laut = 1, verstimmt = 0) {
  if (f > 16000) return null;
  const o = ctx.createOscillator();
  o.type = typ;
  o.frequency.value = f;
  o.detune.value = verstimmt;
  if (laut !== 1) {
    const g = ctx.createGain();
    g.gain.value = laut;
    o.connect(g).connect(ziel);
  } else o.connect(ziel);
  o.start(t);
  o.stop(ende);
  return o;
}

// gezupfte Saite nach Karplus-Strong, je Ton einmal berechnet
const saiten = new WeakMap();
function saite(ctx, midi) {
  let alle = saiten.get(ctx);
  if (!alle) saiten.set(ctx, alle = new Map());
  if (alle.has(midi)) return alle.get(midi);
  const rate = ctx.sampleRate, periode = Math.max(2, Math.round(rate / frequenz(midi)));
  const puffer = ctx.createBuffer(1, Math.round(rate * 2.5), rate);
  const d = puffer.getChannelData(0);
  let glatt = 0;
  for (let i = 0; i < periode; i++) d[i] = glatt = 0.5 * glatt + 0.5 * (Math.random() * 2 - 1);
  for (let i = periode; i < d.length; i++) d[i] = 0.997 * 0.5 * (d[i - periode] + d[i - periode + 1]);
  const ergebnis = { puffer, tempo: frequenz(midi) * (periode - 0.5) / rate };
  alle.set(midi, ergebnis);
  return ergebnis;
}

export function note(ctx, ziel, klang, midi, t, dauer) {
  const f = frequenz(midi);
  if (klang === 'gitarre') {
    const s = saite(ctx, midi);
    const q = ctx.createBufferSource();
    q.buffer = s.puffer;
    q.playbackRate.value = s.tempo;
    q.connect(huelle(ctx, ziel, t, dauer + 0.15, { laut: 0.55, an: 0.002, los: 0.25 }));
    q.start(t);
    q.stop(t + dauer + 0.7);
  } else if (klang === 'orgel') {
    const g = huelle(ctx, ziel, t, dauer, { laut: 0.09, an: 0.02, los: 0.08 });
    [1, 0.7, 0.35, 0.3, 0, 0.15, 0, 0.1].forEach((a, i) => a && ton(ctx, g, f * (i + 1), t, t + dauer + 0.2, 'sine', a));
  } else if (klang === 'streicher') {
    const filter = ctx.createBiquadFilter();
    filter.frequency.value = Math.min(9000, f * 6);
    filter.connect(huelle(ctx, ziel, t, dauer, { laut: 0.11, an: 0.11, los: 0.28 }));
    for (const v of [-7, 7]) ton(ctx, filter, f, t, t + dauer + 0.5, 'sawtooth', 1, v);
  } else if (klang === 'floete') {
    const g = huelle(ctx, ziel, t, dauer, { laut: 0.24, an: 0.06, los: 0.12 });
    const lfo = ctx.createOscillator(), tiefe = ctx.createGain();
    lfo.frequency.value = 5;
    tiefe.gain.value = 6;                        // Vibrato in Cent
    lfo.connect(tiefe);
    for (const o of [ton(ctx, g, f, t, t + dauer + 0.3), ton(ctx, g, f * 2, t, t + dauer + 0.3, 'sine', 0.12)]) if (o) tiefe.connect(o.detune);
    lfo.start(t);
    lfo.stop(t + dauer + 0.3);
  } else if (klang === 'epiano') {
    const g = huelle(ctx, ziel, t, dauer, { laut: 0.27, an: 0.005, abkling: 0.9, los: 0.2 });
    const traeger = ton(ctx, g, f, t, t + dauer + 0.4);
    const modulator = ctx.createOscillator(), hub = ctx.createGain();
    modulator.frequency.value = f;
    hub.gain.setValueAtTime(f * 1.6, t);
    hub.gain.setTargetAtTime(f * 0.2, t, 0.25);
    if (traeger) modulator.connect(hub).connect(traeger.frequency);
    modulator.start(t);
    modulator.stop(t + dauer + 0.4);
  } else {                                        // Klavier: Obertöne, die unterschiedlich schnell verklingen
    const lang = 1.6 * 2 ** ((60 - midi) / 30);
    [1, 0.45, 0.22, 0.11, 0.06].forEach((a, i) => {
      const g = huelle(ctx, ziel, t, dauer, { laut: 0.3 * a, an: 0.004, abkling: lang / (1 + i * 0.7), los: 0.18 });
      ton(ctx, g, f * (i + 1) * (1 + 0.0004 * i * i), t, t + dauer + 0.4);
    });
  }
}

// Spielt einen Zeitplan; die Noten werden kurz im Voraus eingeplant.
export class Spieler {
  constructor({ schritt, ende }) {
    this.schritt = schritt;          // (nr) => void, wenn ein neuer Ton dran ist
    this.ende = ende;
    this.uhr = null;
  }

  get laeuft() { return this.uhr !== null; }

  start(plan, { klang = 'klavier', faktor = 1 } = {}) {
    this.stopp();
    this.ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    this.ctx.resume();
    const druck = this.ctx.createDynamicsCompressor();
    this.ziel = this.ctx.createGain();
    this.ziel.gain.value = 0.7;
    this.ziel.connect(druck).connect(this.ctx.destination);
    Object.assign(this, { plan, klang, faktor, ab: this.ctx.currentTime + 0.1, stelle: 0, geplant: 0, gezeigt: 0 });
    this.uhr = setInterval(() => this.takt(), 30);
    this.takt();
  }

  jetzt() { return this.stelle + Math.max(0, this.ctx.currentTime - this.ab) * this.faktor; }

  tempo(faktor) {
    if (this.laeuft) {
      this.stelle = this.jetzt();
      this.ab = Math.max(this.ab, this.ctx.currentTime);
    }
    this.faktor = faktor;
  }

  takt() {
    const { ereignisse, ende } = this.plan;
    const bis = this.jetzt() + 0.25 * this.faktor;
    while (this.geplant < ereignisse.length && ereignisse[this.geplant].zeit <= bis) {
      const e = ereignisse[this.geplant++];
      const t = Math.max(this.ctx.currentTime, this.ab + (e.zeit - this.stelle) / this.faktor);
      for (const n of e.noten) note(this.ctx, this.ziel, this.klang, n.midi, t, n.dauer / this.faktor);
    }
    const stand = this.jetzt();
    let nr = null;
    while (this.gezeigt < ereignisse.length && ereignisse[this.gezeigt].zeit <= stand) nr = ereignisse[this.gezeigt++].nr;
    if (nr !== null) this.schritt(nr);
    if (stand >= ende + 0.2) this.stopp();
  }

  stopp() {
    if (!this.laeuft) return;
    clearInterval(this.uhr);
    this.uhr = null;
    this.ziel.disconnect();         // bereits eingeplante Töne verstummen
    this.ende();
  }
}
