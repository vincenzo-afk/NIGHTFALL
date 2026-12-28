import type { Vec3 } from "@nightfall/shared";

/** Noise-burst timbre per weapon: filter cutoff (Hz), decay (s), level, body pitch (Hz). */
const GUNS: Record<string, [cutoff: number, decay: number, gain: number, body: number]> = {
  "assault-rifle": [2600, 0.16, 0.5, 140],
  "sniper-rifle": [1700, 0.55, 0.9, 75],
  shotgun: [1300, 0.38, 0.85, 90],
  "p-18-pistol": [3400, 0.12, 0.42, 190],
};

/** Every sound is synthesized with Web Audio; world sounds are spatialized. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private volume = 1;

  /** Must be called from a user gesture. */
  unlock(): void {
    if (this.ctx) return void this.ctx.resume();
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.createDynamicsCompressor()).connect(this.ctx.destination);
    this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  setVolume(volume: number): void {
    this.volume = volume;
    if (this.ctx) this.master.gain.value = volume;
  }

  listener(p: Vec3, yaw: number): void {
    const l = this.ctx?.listener;
    if (!l?.positionX) return;
    l.positionX.value = p.x;
    l.positionY.value = p.y;
    l.positionZ.value = p.z;
    l.forwardX.value = -Math.sin(yaw);
    l.forwardZ.value = -Math.cos(yaw);
  }

  /** `at` is null for the local player's own weapon. */
  gunshot(weaponId: string, at: Vec3 | null): void {
    const [cutoff, decay, gain, body] = GUNS[weaponId] ?? GUNS["assault-rifle"]!;
    this.burst(cutoff, decay, gain, at);
    this.tone(body, body * 0.4, decay * 0.7, gain * 0.7, "sine", at);
  }

  melee(at: Vec3 | null): void {
    this.burst(900, 0.14, 0.3, at);
  }

  footstep(at: Vec3 | null): void {
    this.burst(420, 0.07, at ? 0.5 : 0.12, at);
  }

  reload(): void {
    this.burst(3800, 0.04, 0.2, null);
    this.burst(2600, 0.05, 0.25, null, 0.22);
  }

  hit(headshot: boolean): void {
    this.tone(headshot ? 1500 : 950, headshot ? 1300 : 850, 0.07, 0.25, "square", null);
  }

  hurt(): void {
    this.tone(170, 80, 0.16, 0.4, "triangle", null);
  }

  kill(): void {
    this.tone(660, 660, 0.09, 0.25, "triangle", null);
    this.tone(990, 990, 0.16, 0.25, "triangle", null, 0.08);
  }

  /** Rising notes for good news, falling for bad, one note for neutral. */
  notice(good: boolean | null): void {
    const notes = good === null ? [620] : good ? [520, 780] : [420, 290];
    notes.forEach((f, i) => this.tone(f, f, 0.2, 0.22, "triangle", null, i * 0.11));
  }

  private output(at: Vec3 | null): AudioNode {
    if (!at) return this.master;
    const panner = new PannerNode(this.ctx!, {
      panningModel: "HRTF", distanceModel: "inverse", refDistance: 5, rolloffFactor: 1.2,
      positionX: at.x, positionY: at.y, positionZ: at.z,
    });
    panner.connect(this.master);
    return panner;
  }

  private envelope(gain: number, decay: number, start: number): GainNode {
    const node = this.ctx!.createGain();
    node.gain.setValueAtTime(gain, start);
    node.gain.exponentialRampToValueAtTime(0.001, start + decay);
    return node;
  }

  private burst(cutoff: number, decay: number, gain: number, at: Vec3 | null, delay = 0): void {
    if (!this.ctx) return;
    const start = this.ctx.currentTime + delay;
    const source = new AudioBufferSourceNode(this.ctx, { buffer: this.noise });
    const filter = new BiquadFilterNode(this.ctx, { type: "lowpass", frequency: cutoff });
    source.connect(filter).connect(this.envelope(gain, decay, start)).connect(this.output(at));
    source.start(start, Math.random() * 0.4, decay);
  }

  private tone(from: number, to: number, decay: number, gain: number, type: OscillatorType, at: Vec3 | null, delay = 0) {
    if (!this.ctx) return;
    const start = this.ctx.currentTime + delay;
    const osc = new OscillatorNode(this.ctx, { type, frequency: from });
    osc.frequency.exponentialRampToValueAtTime(to, start + decay);
    osc.connect(this.envelope(gain, decay, start)).connect(this.output(at));
    osc.start(start);
    osc.stop(start + decay);
  }
}
