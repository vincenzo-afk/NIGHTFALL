import { describe, expect, it } from "vitest";
import { ResolutionScaler } from "../src/core/ResolutionScaler";

const limits = { min: 0.5, max: 1.5, targetFps: 90 };
/** Runs `seconds` of frames whose length depends on the current ratio. */
function simulate(s: ResolutionScaler, seconds: number, frameMs: (ratio: number) => number) {
  let changes = 0;
  let sum = 0;
  let time = 0;
  while (time < seconds * 1000) {
    const ms = frameMs(s.ratio);
    if (s.frame(ms)) changes++;
    sum += s.ratio * ms;
    time += ms;
  }
  return { changes, average: sum / time };
}

describe("ResolutionScaler", () => {
  it("lowers resolution until a slow GPU reaches 90 fps, then stays near there", () => {
    const gpu = (r: number) => 2 + 12 * r * r;
    const s = new ResolutionScaler(limits);
    simulate(s, 10, gpu);
    expect(1000 / gpu(s.ratio)).toBeGreaterThan(85);
    expect(simulate(s, 300, gpu).changes).toBeLessThan(20);
  });
  it("keeps full resolution on a fast GPU", () => {
    const s = new ResolutionScaler(limits);
    expect(simulate(s, 60, () => 6.9).changes).toBe(0);
    expect(s.ratio).toBe(1.5);
  });
  it("does not blur the picture when a 60 Hz screen is the limit", () => {
    const s = new ResolutionScaler(limits);
    expect(simulate(s, 300, () => 16.7).average).toBeGreaterThan(1.45);
  });
  it("recovers resolution after a temporary slowdown", () => {
    const s = new ResolutionScaler(limits);
    simulate(s, 10, (r) => 30 * r);
    expect(s.ratio).toBeLessThan(1);
    simulate(s, 400, () => 7);
    expect(s.ratio).toBe(1.5);
  });
  it("never leaves its limits", () => {
    const s = new ResolutionScaler(limits);
    simulate(s, 60, (r) => 200 * r);
    expect(s.ratio).toBe(0.5);
  });
});
