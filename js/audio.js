import { WINDOW } from './pitch.js';

/**
 * Ways to open the microphone, best first. Raw sound suits instruments, since
 * voice-call processing can treat a ringing string as noise, but some iPads may
 * deliver silence that way. The last one leaves every choice to the system.
 */
const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
const BOOSTED = { echoCancellation: true, noiseSuppression: false, autoGainControl: true };
export const CAPTURE = [RAW, BOOSTED, {}];

const newContext = () => new (window.AudioContext || window.webkitAudioContext)();

/** Without a tap resume() may never settle, so don't wait on it for long. */
async function runs(ctx) {
  if (ctx.state !== 'running') {
    await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 600))]);
  }
  return ctx.state === 'running';
}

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

  /** `mode` is an index into CAPTURE. */
  async start({ mode = 0, deviceId } = {}) {
    this.stop();
    const generation = ++this.generation;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw Object.assign(new Error('No microphone API'), { name: 'NotSupportedError' });
    }
    // Keeps Safari from sending the reference tone to the earpiece or muting it.
    try { if (navigator.audioSession) navigator.audioSession.type = mode === 2 ? 'auto' : 'play-and-record'; } catch {}
    // Created before any await: Safari only unlocks audio inside the tap itself.
    this.ctx = newContext();
    this.ctx.resume().catch(() => {});
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { ...CAPTURE[mode], ...(deviceId && { deviceId }) },
    });
    if (generation !== this.generation) { // stopped while the prompt was open
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }
    this.stream = stream;
    if (mode > 0) {
      // Opening the microphone can change the hardware's sample rate, so prefer
      // a context made afterwards, if the browser lets it run.
      const fresh = newContext();
      const ok = await runs(fresh);
      if (generation !== this.generation) { fresh.close().catch(() => {}); return false; }
      (ok ? this.ctx : fresh).close().catch(() => {});
      if (ok) this.ctx = fresh;
    }
    this.source = this.ctx.createMediaStreamSource(stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = WINDOW;
    // Rumble and hiss outside the range of notes would drown a quiet string.
    const highpass = new BiquadFilterNode(this.ctx, { type: 'highpass', frequency: 25 });
    const lowpass = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: 3000 });
    this.source.connect(highpass).connect(lowpass).connect(this.analyser);
    await runs(this.ctx);
    return this.running;
  }

  stop() {
    this.generation++;
    this.stopTone();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
    this.stream = this.ctx = this.analyser = null;
  }

  get track() { return this.stream?.getAudioTracks()[0] ?? null; }

  /** Microphones to choose from. Names are only known once access is granted. */
  async microphones() {
    const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    return all.filter((d) => d.kind === 'audioinput' && d.deviceId && d.label);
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
