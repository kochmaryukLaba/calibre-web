/**
 * Procedural mechanical escapement tick synthesizer using Web Audio API.
 * Muted by default; starts only on explicit user toggle.
 * - Worn state: limping beat error (alternating 96ms / 154ms intervals) with damped click
 * - Overhauled state: crisp 28,800 vph (8 Hz = 125ms exact intervals) Swiss lever impulse
 */
export class EscapementAudio {
  private ctx: AudioContext | null = null;
  private timerId: number | null = null;
  private running = false;
  private overhauled = false;
  private tickPhase = 0;

  setOverhauled(value: boolean): void {
    this.overhauled = value;
  }

  start(overhauled: boolean): boolean {
    if (typeof window === 'undefined') return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return false;

    this.overhauled = overhauled;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (this.running) return true;

    this.running = true;
    this.scheduleNext();
    return true;
  }

  stop(): void {
    this.running = false;
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }

  private scheduleNext(): void {
    if (!this.running) return;
    this.playTick();

    // 28,800 vph = 8 beats/sec = 125ms nominal
    const isEven = this.tickPhase % 2 === 0;
    const delayMs = this.overhauled ? 125 : isEven ? 96 : 154;
    this.tickPhase += 1;

    this.timerId = window.setTimeout(() => this.scheduleNext(), delayMs);
  }

  private playTick(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const isTick = this.tickPhase % 2 === 0;

    // Short metallic resonant impulse (pallet fork hitting escape wheel tooth)
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();

    osc.type = 'triangle';
    const baseFreq = this.overhauled
      ? isTick
        ? 4400
        : 4100
      : isTick
        ? 3300
        : 2750;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(1100, now + 0.012);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(this.overhauled ? 3900 : 2800, now);
    filter.Q.setValueAtTime(this.overhauled ? 4.5 : 2.2, now);

    const peak = this.overhauled ? 0.045 : 0.032;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.0012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    osc.stop(now + 0.02);
  }
}
