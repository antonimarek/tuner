// The picture: a string stretched across the screen. Its height is the pitch
// error, its shape is the sound the microphone hears. The glow between
// it and the target line is what is left to tune.

const POINTS = 160;
const STRANDS = 7;
const COLOURS = { flat: '255 112 84', sharp: '255 190 92', line: '255 238 222', dark: '12 32 25' };
const rgb = (c, a = 1) => `rgb(${c} / ${a})`;
// Compressed towards the ends, so the last few cents get the most room.
const scale = (cents) => Math.sign(cents) * Math.min(1, Math.abs(cents) / 50) ** 0.7;

export class Field {
  constructor(canvas, space) {
    this.canvas = canvas;
    this.space = space;
    this.g = canvas.getContext('2d');
    this.wave = new Float32Array(POINTS + 1);
    this.y = 0;     // shown error, -1..1
    this.amp = 0;
    this.time = 0;
    this.still = matchMedia('(prefers-reduced-motion: reduce)');
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(space);
    ro.observe(canvas);
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.w = innerWidth; this.h = innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const r = this.space.getBoundingClientRect();
    this.box = { left: r.left, right: r.right, mid: (r.top + r.bottom) / 2, half: Math.max(24, r.height / 2 - 22) };
    // Portrait runs edge to edge; landscape stays in its own column.
    if (r.width > this.w * 0.8) { this.box.left = 0; this.box.right = this.w; }
  }

  /** Takes three periods of the live waveform, starting on a peak so it stands still. */
  listen(buf, sampleRate, freq) {
    const period = sampleRate / freq;
    const span = Math.min(period * 3, buf.length / 2);
    let from = buf.length - Math.ceil(span + period) - 2;
    let top = from;
    for (let i = from; i < from + period; i++) if (buf[i] > buf[top]) top = i;
    let max = 1e-6;
    const next = new Float32Array(POINTS + 1);
    for (let i = 0; i <= POINTS; i++) {
      const p = top + (span * i) / POINTS, j = Math.floor(p);
      next[i] = buf[j] + ((buf[j + 1] ?? buf[j]) - buf[j]) * (p - j);
      max = Math.max(max, Math.abs(next[i]));
    }
    for (let i = 0; i <= POINTS; i++) {
      let sum = 0, n = 0; // round off the sharpest corners
      for (let j = Math.max(0, i - 4); j <= Math.min(POINTS, i + 4); j++) { sum += next[j]; n++; }
      this.wave[i] += (sum / n / max - this.wave[i]) * 0.4;
    }
  }

  draw({ cents, live, inTune, intro }, dt) {
    const { g, w, h } = this;
    const { left, right, half } = this.box;
    const mid = intro ? h * 0.32 : this.box.mid;
    const ease = (ms) => 1 - Math.exp(-dt / ms);
    const moving = !this.still.matches;
    this.time += moving ? dt : 0;
    this.y += ((cents === null || inTune ? 0 : scale(cents)) - this.y) * ease(70);
    this.amp += ((live && moving ? 1 : 0) - this.amp) * ease(live ? 80 : 350);
    if (cents === null) this.rest(intro);

    g.clearRect(0, 0, w, h);
    const y0 = mid - this.y * half;
    const swing = Math.min(30, half * 0.3) * this.amp + (cents === null ? (intro ? h * 0.09 : 7) : 0);
    const ink = inTune ? COLOURS.dark : COLOURS.line;
    // Strands run from the string to its mirror image, like the blur of a real one.
    const path = (k) => {
      for (let i = 0; i <= POINTS; i++) {
        const u = i / POINTS;
        g.lineTo(left + u * (right - left), y0 - this.wave[i] * swing * k * Math.sin(Math.PI * u));
      }
    };

    if (cents !== null && !inTune) {
      const colour = this.y < 0 ? COLOURS.flat : COLOURS.sharp;
      const light = g.createLinearGradient(0, y0, 0, mid);
      light.addColorStop(0, rgb(colour, live ? 0.95 : 0.45));
      light.addColorStop(1, rgb(colour, live ? 0.12 : 0.05));
      g.fillStyle = light;
      g.beginPath();
      g.moveTo(left, mid);
      path(1);
      g.lineTo(right, mid);
      g.fill();
    }

    g.lineCap = g.lineJoin = 'round';
    if (!intro) this.ruler(mid, half, ink);

    g.lineWidth = 1;
    for (let s = 1; s < STRANDS; s++) {
      g.strokeStyle = rgb(ink, 0.42 * (1 - s / STRANDS));
      g.beginPath(); path(1 - (s * 1.8) / (STRANDS - 1)); g.stroke();
    }
    g.strokeStyle = rgb(ink);
    g.lineWidth = inTune ? 3 : 2.25;
    g.beginPath(); path(1); g.stroke();
  }

  /** With nothing playing, the string sways slowly. */
  rest(intro) {
    const t = this.time / 1000;
    const breath = Math.cos(t * 0.9);
    for (let i = 0; i <= POINTS; i++) {
      const u = (i / POINTS) * Math.PI;
      const shape = intro
        ? 0.75 * Math.sin(u * 3) * breath + 0.4 * Math.sin(u * 2) * Math.cos(t * 0.6 + 1)
        : Math.sin(u * 2) * breath;
      this.wave[i] += (shape - this.wave[i]) * 0.08;
    }
  }

  /** Target line, with marks at 10, 25 and 50 cents on both edges. */
  ruler(mid, half, ink) {
    const { g } = this;
    const { left, right } = this.box;
    g.lineWidth = 1;
    g.strokeStyle = rgb(ink, 0.5);
    g.beginPath(); g.moveTo(left, mid); g.lineTo(right, mid); g.stroke();
    g.strokeStyle = rgb(ink, 0.3);
    g.beginPath();
    for (const c of [-50, -25, -10, 10, 25, 50]) {
      const y = mid - scale(c) * half, len = Math.abs(c) === 25 ? 9 : 14;
      g.moveTo(left, y); g.lineTo(left + len, y);
      g.moveTo(right, y); g.lineTo(right - len, y);
    }
    g.stroke();
  }
}
