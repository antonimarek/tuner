import { WINDOW } from './pitch.js';

/** Microphone input and the reference tone, on one AudioContext. */
export class AudioIO {
  constructor() {
    this.buffer = new Float32Array(WINDOW);
    this.generation = 0;
  }

  get running() {
    return !!this.stream && this.ctx?.state === 'running' &&
      this.stream.getAudioTracks()[0]?.readyState === 'live';
  }

  async start() {
    this.stop();
    const generation = ++this.generation;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw Object.assign(new Error('No microphone API'), { name: 'NotSupportedError' });
    }
    // Keeps Safari from sending the reference tone to the earpiece or muting it.
    try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch {}
    // Created before any await: Safari only unlocks audio inside the tap itself.
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx.resume().catch(() => {});
    // Voice-call processing would treat a ringing string as noise and remove it.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    if (generation !== this.generation) { // stopped while the prompt was open
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }
    this.stream = stream;
    this.source = this.ctx.createMediaStreamSource(stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = WINDOW;
    // Rumble and hiss outside the range of notes would drown a quiet string.
    const highpass = new BiquadFilterNode(this.ctx, { type: 'highpass', frequency: 25 });
    const lowpass = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: 3000 });
    this.source.connect(highpass).connect(lowpass).connect(this.analyser);
    if (this.ctx.state !== 'running') {
      // Without a tap resume() may never settle, so don't wait on it for long.
      await Promise.race([this.ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 600))]);
    }
    return this.running;
  }

  stop() {
    this.generation++;
    this.stopTone();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
    this.stream = this.ctx = this.analyser = null;
  }

  read() {
    this.analyser.getFloatTimeDomainData(this.buffer);
    return this.buffer;
  }

  playTone(freq) {
    if (!this.ctx) return;
    if (this.osc) {
      this.osc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.01);
      return;
    }
    // Overtones let a phone speaker carry notes below its own range.
    const real = new Float32Array(8);
    const imag = new Float32Array([0, 1, 0.6, 0.45, 0.3, 0.2, 0.12, 0.08]);
    this.osc = this.ctx.createOscillator();
    this.osc.setPeriodicWave(this.ctx.createPeriodicWave(real, imag));
    this.osc.frequency.value = freq;
    this.gain = this.ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.gain.setTargetAtTime(0.4, this.ctx.currentTime, 0.02);
    this.osc.connect(this.gain).connect(this.ctx.destination);
    this.osc.start();
  }

  stopTone() {
    if (!this.osc) return;
    const t = this.ctx.currentTime;
    this.gain.gain.cancelScheduledValues(t);
    this.gain.gain.setTargetAtTime(0, t, 0.03);
    this.osc.stop(t + 0.25);
    this.osc = this.gain = null;
  }
}
