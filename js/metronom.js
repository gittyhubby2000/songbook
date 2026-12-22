// Metronom und Stimmton (Web Audio). Die Rechenteile sind ohne DOM per Node testbar.
import { frequenz } from './klang.js';

// Tap-Tempo: Zeiten in Millisekunden -> BPM aus den letzten Abständen; Pausen über 2 s beginnen neu
export function tippTempo(zeiten) {
  let t = zeiten.slice();
  for (let i = t.length - 1; i > 0; i--) if (t[i] - t[i - 1] > 2000) { t = t.slice(i); break; }
  t = t.slice(-6);
  if (t.length < 2) return null;
  const mittel = (t[t.length - 1] - t[0]) / (t.length - 1);
  return Math.max(30, Math.min(300, Math.round(60000 / mittel)));
}

// Saiten der Gitarre (E2 A2 D3 G3 B3 E4) und ein Stimmton A4
export const STIMMTOENE = [
  ['E', 40], ['A', 45], ['D', 50], ['G', 55], ['H', 59], ['e', 64], ['a′ (440 Hz)', 69],
];
export const tonHz = midi => Math.round(frequenz(midi) * 100) / 100;

export class Metronom {
  constructor() { this.ctx = null; this.laeuft = false; this.bpm = 100; this.schlaege = 4; this.zaehler = 0; this.naechste = 0; this.timer = null; this.beiSchlag = () => {}; }

  kontext() {
    this.ctx ||= new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  klick(zeit, betont) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.value = betont ? 1600 : 1000;
    g.gain.setValueAtTime(0.0001, zeit);
    g.gain.exponentialRampToValueAtTime(0.6, zeit + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, zeit + 0.05);
    o.connect(g).connect(c.destination);
    o.start(zeit);
    o.stop(zeit + 0.06);
  }

  start() {
    if (this.laeuft) return;
    const c = this.kontext();
    this.laeuft = true;
    this.zaehler = 0;
    this.naechste = c.currentTime + 0.08;
    const planen = () => {
      while (this.naechste < c.currentTime + 0.12) {
        const nr = this.zaehler % this.schlaege;
        this.klick(this.naechste, nr === 0);
        const verzug = Math.max(0, (this.naechste - c.currentTime) * 1000);
        setTimeout(() => this.laeuft && this.beiSchlag(nr), verzug);
        this.naechste += 60 / this.bpm;
        this.zaehler++;
      }
    };
    planen();
    this.timer = setInterval(planen, 25);
  }

  stopp() {
    clearInterval(this.timer);
    this.laeuft = false;
  }

  // Dauerton zum Stimmen
  ton(midi) {
    this.tonAus();
    if (midi == null) return;
    const c = this.kontext(), o = c.createOscillator(), g = c.createGain();
    o.type = 'sine';
    o.frequency.value = frequenz(midi);
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.35, c.currentTime + 0.05);
    o.connect(g).connect(c.destination);
    o.start();
    this.dauerton = { o, g };
  }

  tonAus() {
    if (!this.dauerton) return;
    const { o, g } = this.dauerton, c = this.ctx;
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.08);
    o.stop(c.currentTime + 0.1);
    this.dauerton = null;
  }
}

// Alle Töne: vier Oktaven C2 bis H5 (MIDI 36–83); deutsche Namen (B = Bb, H = B)
export const NOTENNAMEN = ['C', 'Cis', 'D', 'Dis', 'E', 'F', 'Fis', 'G', 'Gis', 'A', 'B', 'H'];
export const OKTAVEN = [2, 3, 4, 5];
export const midiVon = (nr, oktave) => 12 * (oktave + 1) + nr;
export const tonName = midi => NOTENNAMEN[midi % 12] + (Math.floor(midi / 12) - 1);
