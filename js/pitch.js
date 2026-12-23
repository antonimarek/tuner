// Pitch detection: McLeod Pitch Method (normalised autocorrelation, via FFT).
// Autocorrelation finds the period even when the fundamental is weak, which is
// what a phone microphone does to a bass or low guitar string.

class FFT {
  constructor(n) {
    this.n = n;
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / n);
    }
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      this.rev[i] = (this.rev[i >> 1] >> 1) | ((i & 1) << (bits - 1));
    }
  }

  run(re, im) {
    const { n, rev, cos, sin } = this;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2, step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0; k < half; k++) {
          const wr = cos[k * step], wi = sin[k * step];
          const a = start + k, b = a + half;
          const xr = re[b] * wr - im[b] * wi;
          const xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
        }
      }
    }
  }
}

class Detector {
  constructor(size) {
    this.size = size;
    this.fft = new FFT(size * 2);
    this.re = new Float64Array(size * 2);
    this.im = new Float64Array(size * 2);
    this.x = new Float64Array(size);
    this.nsdf = new Float64Array(size / 2 + 1);
  }

  /** Reads the newest `size` samples of `buf`. */
  detect(buf, sampleRate, { minFreq, maxFreq, minRms, minClarity }) {
    const { size, re, im, x, nsdf } = this;
    const offset = buf.length - size;
    let mean = 0;
    for (let i = 0; i < size; i++) mean += buf[offset + i];
    mean /= size;
    let energy = 0;
    for (let i = 0; i < size; i++) {
      x[i] = buf[offset + i] - mean;
      energy += x[i] * x[i];
    }
    if (Math.sqrt(energy / size) < minRms) return null;

    re.fill(0); im.fill(0); re.set(x);
    this.fft.run(re, im);
    for (let i = 0; i < re.length; i++) {
      re[i] = re[i] * re[i] + im[i] * im[i];
      im[i] = 0;
    }
    this.fft.run(re, im); // the power spectrum is even, so forward = inverse * n

    const maxLag = Math.min(size / 2, Math.ceil(sampleRate / minFreq) + 2);
    const limit = size / 2; // later lags are still useful for refining
    let m = 2 * energy;
    for (let lag = 0; lag <= limit; lag++) {
      nsdf[lag] = m > 0 ? (2 * re[lag]) / re.length / m : 0;
      m -= x[lag] * x[lag] + x[size - 1 - lag] * x[size - 1 - lag];
    }

    // One candidate per positive lobe, skipping the lobe around lag 0.
    let lag = 1;
    while (lag < maxLag && nsdf[lag] > 0) lag++;
    const peaks = [];
    let best = 0;
    while (lag < maxLag) {
      while (lag < maxLag && nsdf[lag] <= 0) lag++;
      let top = -1;
      while (lag < maxLag && nsdf[lag] > 0) {
        if (nsdf[lag] > nsdf[lag - 1] && nsdf[lag] >= nsdf[lag + 1] &&
            (top < 0 || nsdf[lag] > nsdf[top])) top = lag;
        lag++;
      }
      if (top > 0) {
        const p = this.interpolate(top);
        peaks.push(p);
        best = Math.max(best, p.value);
      }
    }
    if (best < minClarity) return null;
    const first = peaks.find((p) => p.value >= best * 0.93);

    // Measuring across several periods divides the interpolation error, which
    // matters for high notes where one period is only a few dozen samples.
    let period = first.lag;
    for (let k = 2; k * period < limit - 2; k *= 2) {
      const centre = k * period;
      const reach = Math.max(1, Math.floor(period * 0.2));
      const from = Math.max(1, Math.round(centre) - reach);
      const to = Math.min(limit - 1, Math.round(centre) + reach);
      let top = from;
      for (let i = from; i <= to; i++) if (nsdf[i] > nsdf[top]) top = i;
      if (top === from || top === to || nsdf[top] < first.value * 0.9) break;
      period = this.interpolate(top).lag / k;
    }

    const freq = sampleRate / period;
    if (freq < minFreq || freq > maxFreq) return null;
    return { freq, clarity: first.value };
  }

  interpolate(i) {
    const a = this.nsdf[i - 1], b = this.nsdf[i], c = this.nsdf[i + 1];
    const d = a - 2 * b + c;
    const shift = d === 0 ? 0 : (0.5 * (a - c)) / d;
    return { lag: i + shift, value: b - 0.25 * (a - c) * shift };
  }
}

export const WINDOW = 8192;

// How quiet (minRms) and how blurred by noise (minClarity) a note may be.
export const SENSITIVITY = {
  low: { minRms: 0.002, minClarity: 0.88 },
  normal: { minRms: 0.0003, minClarity: 0.82 },
  high: { minRms: 0.00006, minClarity: 0.7 },
};

export function createPitchDetector(options = {}) {
  const defaults = { minFreq: 25, maxFreq: 4500, ...SENSITIVITY.normal, ...options };
  const short = new Detector(WINDOW / 2);
  const long = new Detector(WINDOW);
  /** `buf` holds the latest WINDOW samples. Returns { freq, clarity } or null. */
  return (buf, sampleRate, override) => {
    const opts = { ...defaults, ...override };
    const quick = short.detect(buf, sampleRate, opts);
    if (quick && quick.freq > 120) return quick;
    return long.detect(buf, sampleRate, opts); // low notes need more periods
  };
}
