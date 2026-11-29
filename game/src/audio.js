// Tinkerfall sound — every effect is synthesized with WebAudio (oscillators and
// filtered noise), so the game ships no audio files at all.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    this.lastThud = 0;
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.4;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return true;
  }

  setEnabled(on) { this.enabled = on; }

  _noiseBuffer(seconds = 0.3) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  _burst({ freq = 800, dur = 0.12, type = 'lowpass', gain = 0.5, slideTo = null }) {
    if (!this.enabled || !this.ensure()) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer(dur + 0.05);
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    if (slideTo !== null) filter.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter); filter.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur + 0.05);
  }

  _tone({ freq = 440, dur = 0.15, type = 'sine', gain = 0.3, slideTo = null, delay = 0 }) {
    if (!this.enabled || !this.ensure()) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  /** A wooden/metal thud whose pitch follows the impact strength. */
  thud(power) {
    const now = performance.now();
    if (now - this.lastThud < 45) return; // impacts in a pile-up share one thud
    this.lastThud = now;
    const p = Math.min(1, Math.max(0.08, power));
    this._burst({ freq: 300 + p * 500, dur: 0.09 + p * 0.08, gain: 0.25 + p * 0.45, slideTo: 90 });
    this._tone({ freq: 140 + p * 90, dur: 0.10, type: 'triangle', gain: 0.18 + p * 0.2, slideTo: 55 });
  }

  clack() { this._burst({ freq: 2400, dur: 0.05, type: 'bandpass', gain: 0.22 }); }
  pop() { this._tone({ freq: 520, dur: 0.09, type: 'sine', gain: 0.25, slideTo: 900 }); }
  springBoing() {
    this._tone({ freq: 180, dur: 0.28, type: 'sine', gain: 0.22, slideTo: 620 });
    this._tone({ freq: 90, dur: 0.22, type: 'triangle', gain: 0.14, slideTo: 300, delay: 0.03 });
  }
  explosion() {
    this._burst({ freq: 1400, dur: 0.55, gain: 0.7, slideTo: 60 });
    this._tone({ freq: 90, dur: 0.5, type: 'sine', gain: 0.5, slideTo: 28 });
    this._burst({ freq: 5000, dur: 0.12, type: 'highpass', gain: 0.25 });
  }
  chime() {
    // A little major arpeggio for scoring: C5 E5 G5 C6.
    [523, 659, 784, 1047].forEach((f, i) =>
      this._tone({ freq: f, dur: 0.35, type: 'sine', gain: 0.2, delay: i * 0.07 }));
  }
  win() {
    [523, 659, 784, 1047, 1319].forEach((f, i) =>
      this._tone({ freq: f, dur: 0.4, type: 'triangle', gain: 0.22, delay: i * 0.09 }));
  }
}
