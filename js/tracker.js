// Turns jumpy per-frame readings into something steady enough to look at.

const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

/** Smooths pitch in semitones, following real note changes and ignoring blips. */
export class PitchTracker {
  constructor({ hold = 1200 } = {}) {
    this.hold = hold;
    this.reset();
  }

  reset() {
    this.recent = [];
    this.pending = [];
    this.value = null;
    this.lastHeard = -Infinity;
  }

  /** Returns { midi, live } or null once the note has been gone for `hold` ms. */
  push(midi, now) {
    if (midi !== null) {
      if (this.value !== null && Math.abs(midi - this.value) > 0.6) {
        // Could be a new note or an octave slip: believe it when it repeats.
        this.pending = this.pending.filter((p) => Math.abs(p - midi) < 0.6);
        this.pending.push(midi);
        if (this.pending.length >= 3) {
          this.recent = this.pending;
          this.pending = [];
          this.value = median(this.recent);
          this.lastHeard = now;
        }
      } else {
        this.pending = [];
        this.recent.push(midi);
        if (this.recent.length > 7) this.recent.shift();
        const m = median(this.recent);
        this.value = this.value === null ? m : this.value + (m - this.value) * 0.35;
        this.lastHeard = now;
      }
    }
    if (this.value === null) return null;
    if (now - this.lastHeard > this.hold) {
      this.reset();
      return null;
    }
    return { midi: this.value, live: now - this.lastHeard < 200 };
  }
}

/** In tune within 3 cents, and stays so until 6, so the screen doesn't flicker. */
export class InTuneGate {
  constructor({ enter = 3, exit = 6, confirm = 500 } = {}) {
    Object.assign(this, { enter, exit, confirm });
    this.reset();
  }

  reset() { this.inTune = false; this.since = 0; this.key = null; }

  push(key, cents, now) {
    if (key !== this.key) { this.reset(); this.key = key; }
    const was = this.inTune;
    this.inTune = Math.abs(cents) <= (was ? this.exit : this.enter);
    if (this.inTune && !was) this.since = now;
    return { inTune: this.inTune, confirmed: this.inTune && now - this.since >= this.confirm };
  }
}
