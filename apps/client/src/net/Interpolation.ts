import type { SnapshotMessage, SnapshotPlayer } from "@nightfall/protocol";
import { config } from "../config";

const TICK_MS = 1000 / config.movement.tickRate;
/** Remote players render two snapshots in the past (docs/04-networking/05). */
const DELAY_MS = TICK_MS * 2;

/** Buffers snapshots and samples remote players at a smooth, delayed server time. */
export class Interpolation {
  private buffer: SnapshotMessage[] = [];
  private offset: number | null = null;

  push(snapshot: SnapshotMessage, now: number): void {
    const sample = now - snapshot.tick * TICK_MS;
    // Follow clock drift slowly, but jump if the tab slept or the server stalled.
    this.offset =
      this.offset === null || Math.abs(sample - this.offset) > 500 ? sample : this.offset + (sample - this.offset) * 0.1;
    this.buffer.push(snapshot);
    if (this.buffer.length > 20) this.buffer.shift();
  }

  /** Server-timeline time (ms) being rendered at local time `now`. */
  renderTime(now: number): number {
    return Math.max(0, now - (this.offset ?? now) - DELAY_MS);
  }

  sample(now: number): SnapshotPlayer[] {
    const tick = this.renderTime(now) / TICK_MS;
    let next = this.buffer.findIndex((s) => s.tick >= tick);
    if (next === -1) next = this.buffer.length - 1;
    const b = this.buffer[next];
    if (!b) return [];
    const a = this.buffer[next - 1] ?? b;
    const t = b.tick === a.tick ? 1 : Math.min(1, Math.max(0, (tick - a.tick) / (b.tick - a.tick)));
    return b.players.map((to) => {
      const from = a.players.find((p) => p.id === to.id);
      // A death between the two means a respawn: never slide across the map.
      if (!from || from.deaths !== to.deaths || a.status !== b.status) return to;
      const mix = (x: number, y: number) => x + (y - x) * t;
      return {
        ...to,
        position: {
          x: mix(from.position.x, to.position.x),
          y: mix(from.position.y, to.position.y),
          z: mix(from.position.z, to.position.z),
        },
        yaw: mix(from.yaw, to.yaw),
        pitch: mix(from.pitch, to.pitch),
      };
    });
  }
}
