/** Fixed-timestep updates decoupled from the variable render rate. */
export class GameLoop {
  private accumulator = 0;
  private last = performance.now();

  constructor(
    private readonly step: number,
    private readonly update: () => void,
    private readonly render: (alpha: number, dt: number, now: number) => void,
  ) {}

  start(): void {
    requestAnimationFrame(this.frame);
  }

  private readonly frame = (): void => {
    requestAnimationFrame(this.frame);
    const now = performance.now();
    const dt = Math.min((now - this.last) / 1000, 0.25);
    this.last = now;
    this.accumulator += dt;
    while (this.accumulator >= this.step) {
      this.accumulator -= this.step;
      this.update();
    }
    this.render(this.accumulator / this.step, dt, now);
  };
}
