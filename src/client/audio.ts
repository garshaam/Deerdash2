export class GameAudio {
  private ctx: AudioContext | null = null;
  muted = false;
  master = 1;
  music = 0.7;
  sfx = 1;

  private ac(): AudioContext {
    if (!this.ctx) this.ctx = new AudioContext();
    return this.ctx;
  }

  setMuted(m: boolean): void {
    this.muted = m;
  }

  setVolumes(master: number, music: number, sfx: number): void {
    this.master = master;
    this.music = music;
    this.sfx = sfx;
    this.muted = master <= 0.001 || sfx <= 0.001;
  }

  private beep(freq: number, dur: number, type: OscillatorType, gain = 0.05): void {
    if (this.muted) return;
    const f = Math.max(251, freq);
    const ctx = this.ac();
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = f;
    g.gain.value = gain * this.master * this.sfx;
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur);
  }

  shoot(): void {
    this.beep(720, 0.08, 'square', 0.04);
  }
  hit(): void {
    this.beep(420, 0.1, 'triangle', 0.05);
  }
  deer(): void {
    this.beep(310, 0.16, 'sawtooth', 0.04);
  }
  ui(): void {
    this.beep(540, 0.06, 'sine', 0.03);
  }
  loot(): void {
    this.beep(880, 0.12, 'triangle', 0.04);
  }
}
