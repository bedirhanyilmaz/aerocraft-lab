/**
 * Procedural Web Audio API sound synthesizer for AeroCraft Lab.
 * Zero external audio assets required; auto-unlocks cleanly on first user gesture.
 */

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private lastStallBeepTime = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(m ? 0 : 0.0001, this.ctx.currentTime, 0.05);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) this.playUiClick();
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public updateEngine(throttleNorm: number, speedMs: number, isJet: boolean, active: boolean): void {
    if (this.muted || !active) {
      if (this.engineGain && this.ctx) {
        this.engineGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
      }
      return;
    }
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (!this.engineOsc || !this.engineGain || !this.engineFilter || !this.engineSubOsc) {
      const osc = ctx.createOscillator();
      const sub = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = isJet ? 'sawtooth' : 'triangle';
      sub.type = 'sine';
      filter.type = 'lowpass';
      filter.frequency.value = 320;
      gain.gain.value = 0.0001;

      osc.connect(filter);
      sub.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      sub.start();
      this.engineOsc = osc;
      this.engineSubOsc = sub;
      this.engineFilter = filter;
      this.engineGain = gain;
    }

    const t = ctx.currentTime;
    const baseFreq = isJet ? 135 + throttleNorm * 210 : 62 + throttleNorm * 92;
    const speedLift = Math.min(45, speedMs * 0.35);
    this.engineOsc.type = isJet ? 'sawtooth' : 'triangle';
    this.engineOsc.frequency.setTargetAtTime(baseFreq + speedLift, t, 0.06);
    this.engineSubOsc.frequency.setTargetAtTime((baseFreq + speedLift) * 0.5, t, 0.06);
    this.engineFilter.frequency.setTargetAtTime(220 + throttleNorm * 640, t, 0.07);
    const targetVol = 0.012 + throttleNorm * 0.048;
    this.engineGain.gain.setTargetAtTime(targetVol, t, 0.08);
  }

  public stopEngine(): void {
    if (this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.06);
    }
  }

  public playRingCollect(combo: number, isGold: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    // Pentatonic ascending frequencies for addictive combo streak dopamine!
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.5];
    const idx = Math.min(scale.length - 1, Math.max(0, combo - 1));
    const f1 = scale[idx];
    const f2 = isGold ? f1 * 1.5 : f1 * 1.25;

    this.playTone(ctx, f1, 'triangle', 0.11, 0.14, 0);
    this.playTone(ctx, f2, 'sine', 0.11, 0.22, 0.055);
    if (isGold) {
      this.playTone(ctx, f1 * 2.0, 'sine', 0.09, 0.28, 0.11);
    }
  }

  public playStallBeep(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastStallBeepTime < 0.38) return;
    this.lastStallBeepTime = now;
    this.playTone(ctx, 880, 'square', 0.045, 0.09, 0);
    this.playTone(ctx, 660, 'square', 0.04, 0.09, 0.11);
  }

  public playTouchdown(quality: 'perfect' | 'good' | 'hard' | 'crash'): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (quality === 'perfect') {
      // Triumphant neon chord fanfare!
      this.playTone(ctx, 523.25, 'triangle', 0.11, 0.22, 0);
      this.playTone(ctx, 659.25, 'triangle', 0.11, 0.24, 0.07);
      this.playTone(ctx, 783.99, 'triangle', 0.12, 0.32, 0.14);
      this.playTone(ctx, 1046.5, 'sine', 0.13, 0.48, 0.21);
    } else if (quality === 'good') {
      this.playTone(ctx, 440, 'triangle', 0.1, 0.18, 0);
      this.playTone(ctx, 659.25, 'triangle', 0.1, 0.28, 0.08);
    } else if (quality === 'hard') {
      this.playTone(ctx, 180, 'sawtooth', 0.13, 0.22, 0);
      this.playTone(ctx, 115, 'triangle', 0.14, 0.28, 0.05);
    } else {
      // Crash thud
      this.playTone(ctx, 140, 'sawtooth', 0.16, 0.35, 0);
      this.playTone(ctx, 72, 'square', 0.14, 0.45, 0.04);
    }
  }

  public playUpgrade(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playTone(ctx, 440, 'triangle', 0.09, 0.12, 0);
    this.playTone(ctx, 659.25, 'triangle', 0.09, 0.14, 0.06);
    this.playTone(ctx, 880, 'sine', 0.1, 0.24, 0.12);
  }

  public playCoinCollect(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playTone(ctx, 987.77, 'sine', 0.09, 0.09, 0);
    this.playTone(ctx, 1318.51, 'sine', 0.1, 0.2, 0.06);
  }

  public playUiClick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playTone(ctx, 640, 'sine', 0.045, 0.045, 0);
  }

  private playTone(
    ctx: AudioContext,
    freq: number,
    type: OscillatorType,
    volume: number,
    duration: number,
    delay: number
  ): void {
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, volume), t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }
}

export const soundEngine = new SoundEngine();
