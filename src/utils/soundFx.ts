// Synthesized Web Audio FX for crisp tabletop feedback without external assets

class TabletopSoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainVal = 0.08,
    freqEnd?: number
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, now + duration);
    }
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playCard() {
    this.tone(240, 0.12, 'triangle', 0.07, 420);
  }

  commitQuest() {
    this.tone(360, 0.14, 'sine', 0.06, 520);
  }

  combatHit() {
    this.tone(150, 0.18, 'sawtooth', 0.08, 65);
  }

  shadowReveal() {
    this.tone(190, 0.22, 'sawtooth', 0.06, 110);
  }

  phaseAdvance() {
    this.tone(440, 0.09, 'sine', 0.04, 540);
  }

  victory() {
    this.tone(392, 0.18, 'triangle', 0.07);
    setTimeout(() => this.tone(494, 0.18, 'triangle', 0.07), 110);
    setTimeout(() => this.tone(587, 0.32, 'triangle', 0.08), 220);
  }

  defeat() {
    this.tone(240, 0.25, 'sawtooth', 0.06, 160);
    setTimeout(() => this.tone(160, 0.35, 'sawtooth', 0.06, 95), 200);
  }
}

export const soundFx = new TabletopSoundEngine();
