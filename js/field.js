// The picture: a string stretched across the screen. Its height is the pitch
// error, its shape is the sound the microphone hears. The coloured gap between
// it and the target line is what is left to tune.

const POINTS = 160;
const COLOURS = { flat: '#ff6b4a', sharp: '#ffb52e', line: '#ffeede', dark: '#2c0615' };

export class Field {
  constructor(canvas, space) {
    this.canvas = canvas;
    this.space = space;
    this.g = canvas.getContext('2d');
    this.wave = new Float32Array(POINTS + 1);
    this.y = 0;     // shown error, -1..1
    this.amp = 0;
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
    for (let i = 0; i <= POINTS; i++) this.wave[i] += (next[i] / max - this.wave[i]) * 0.5;
  }

  draw({ cents, live, inTune }, dt) {
    const { g, w, h } = this;
    const { left, right, mid, half } = this.box;
    const ease = (ms) => 1 - Math.exp(-dt / ms);
    // Compressed towards the ends, so the last few cents get the most room.
    const target = cents === null ? 0 : Math.sign(cents) * Math.min(1, Math.abs(cents) / 50) ** 0.7;
    this.y += (target - this.y) * ease(70);
    this.amp += ((live && !this.still.matches ? 1 : 0) - this.amp) * ease(live ? 80 : 350);

    g.clearRect(0, 0, w, h);
    const y0 = mid - this.y * half;
    const swing = Math.min(20, half * 0.22) * this.amp;
    const path = () => {
      for (let i = 0; i <= POINTS; i++) {
        const u = i / POINTS;
        g.lineTo(left + u * (right - left), y0 - this.wave[i] * swing * Math.sin(Math.PI * u));
      }
    };

    if (!inTune && cents !== null) {
      g.globalAlpha = live ? 1 : 0.5;
      g.fillStyle = this.y < 0 ? COLOURS.flat : COLOURS.sharp;
      g.beginPath();
      g.moveTo(left, mid);
      path();
      g.lineTo(right, mid);
      g.fill();
      g.globalAlpha = 1;
    }

    const ink = inTune ? COLOURS.dark : COLOURS.line;
    g.strokeStyle = g.fillStyle = ink;
    if (!inTune) {
      g.lineWidth = 1.5;
      g.setLineDash([2, 7]);
      g.lineCap = 'round';
      g.beginPath(); g.moveTo(left, mid); g.lineTo(right, mid); g.stroke();
      g.setLineDash([]);
    }
    g.lineWidth = inTune ? 5 : 3.5;
    g.lineJoin = 'round';
    g.beginPath(); path(); g.stroke();
  }
}
