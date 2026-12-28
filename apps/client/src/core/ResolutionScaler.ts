export interface ScalerLimits {
  min: number;
  max: number;
  targetFps: number;
}

const STEP = 0.85;
const WINDOW_MS = 700;
/** A drop must make frames at least this much shorter to be worth the blur. */
const WORTHWHILE = 0.93;
const FIRST_HOLD_MS = 5000;
const MAX_HOLD_MS = 160_000;

/**
 * Trades render resolution for frame rate. Lowers it while that measurably
 * helps, and undoes a step that did not (a 60 Hz screen or a busy CPU cannot be
 * fixed with fewer pixels). Tries higher resolutions again with growing pauses.
 */
export class ResolutionScaler {
  ratio: number;
  private elapsed = 0;
  private frames = 0;
  private hold = 0;
  private holdMs = FIRST_HOLD_MS;
  private trial: { from: number; frameMs: number; raised: boolean } | null = null;

  constructor(private readonly limits: ScalerLimits, start = limits.max) {
    this.ratio = start;
  }

  /** Feed one frame; returns true when `ratio` changed. */
  frame(ms: number): boolean {
    if (ms > 500) return false; // hidden tab or a loading hitch
    this.elapsed += ms;
    this.hold -= ms;
    this.frames++;
    if (this.elapsed < WINDOW_MS) return false;
    const frameMs = this.elapsed / this.frames;
    this.elapsed = this.frames = 0;
    const before = this.ratio;
    this.decide(frameMs);
    return this.ratio !== before;
  }

  private decide(frameMs: number): void {
    const { min, max, targetFps } = this.limits;
    const onTarget = frameMs <= (1000 / targetFps) * 1.05;
    const { trial } = this;
    this.trial = null;
    if (trial && (trial.raised ? !onTarget : !onTarget && frameMs > trial.frameMs * WORTHWHILE)) {
      this.ratio = trial.from;
      this.hold = this.holdMs;
      this.holdMs = Math.min(this.holdMs * 2, MAX_HOLD_MS);
      return;
    }
    if (!onTarget) {
      // After a pointless drop, wait before trying again.
      if (this.ratio > min && (this.hold <= 0 || trial)) this.go(Math.max(min, this.ratio * STEP), frameMs, false);
    } else if (this.ratio < max) {
      if (trial && !trial.raised) this.hold = this.holdMs;
      else if (this.hold <= 0) this.go(Math.min(max, this.ratio / STEP), frameMs, true);
    }
  }

  private go(ratio: number, frameMs: number, raised: boolean): void {
    this.trial = { from: this.ratio, frameMs, raised };
    this.ratio = ratio;
  }
}
