import { describe, expect, it } from "vitest";
import { loadConfig } from "@nightfall/config";
import { aabbOverlap, playerAabb, stepPlayerMovement, type PlayerPhysicsState } from "@nightfall/shared";
import { arenaFor } from "../src/rooms/arena";

const config = loadConfig();
const { playerRadius, standHeight, tickRate } = config.movement;

describe.each(config.rollout.mapIds)("map %s", (id) => {
  const map = config.maps[id]!;
  const { world, nav } = arenaFor(map, config);
  const { ffa, red, blue } = map.spawnPoints;
  const { flags, hardpoints } = map.objectives;

  it("keeps spawns, flags and the menu character clear of blocks", () => {
    for (const p of [...ffa, ...red, ...blue, flags.red, flags.blue, map.showcase]) {
      const body = playerAabb(p, playerRadius, standHeight);
      const blocked = map.blocks.filter((_, i) => aabbOverlap(body, world.colliders[i]!));
      expect(blocked, `${p.x},${p.z}`).toEqual([]);
    }
  });

  it("connects every spawn and objective on foot", () => {
    const from = red[0]!;
    const elsewhere = ffa.filter((p) => p.x !== from.x || p.z !== from.z);
    for (const p of [...elsewhere, ...red.slice(1), ...blue, flags.red, flags.blue]) {
      const end = nav.findPath(from, p).at(-1);
      expect(end && Math.hypot(end.x - p.x, end.z - p.z), `${p.x},${p.z}`).toBeLessThan(1.5);
    }
    for (const zone of hardpoints) {
      const end = nav.findPath(from, zone).at(-1);
      expect(end && Math.hypot(end.x - zone.x, end.z - zone.z), `${zone.x},${zone.z}`).toBeLessThan(zone.radius);
    }
  });

  it("gives both teams the same map, turned half way round", () => {
    const at = (p: { x: number; z: number }) => `${p.x + 0},${p.z + 0}`;
    const turned = (p: { x: number; z: number }) => `${-p.x + 0},${-p.z + 0}`;
    expect(blue.map(at).sort()).toEqual(red.map(turned).sort());
    expect(at(flags.blue)).toBe(turned(flags.red));
    const zones = hardpoints.map((z) => at(z)).sort();
    expect(hardpoints.map((z) => turned(z)).sort()).toEqual(zones);
    const shape = (b: (typeof map.blocks)[number], p: string) => `${p} ${b.position.y} ${b.size.x} ${b.size.y} ${b.size.z}`;
    expect(map.blocks.map((b) => shape(b, turned(b.position))).sort()).toEqual(map.blocks.map((b) => shape(b, at(b.position))).sort());
  });

  it("starts each team out of sight of the other", () => {
    for (const a of red) for (const b of blue) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(30);
  });
});

/** Walks from a point toward a heading and returns where the player ends up. */
function walk(mapId: string, from: { x: number; y: number; z: number }, yaw: number, seconds: number, sprint: boolean) {
  const { world } = arenaFor(config.maps[mapId]!, config);
  let state: PlayerPhysicsState = { position: { ...from }, velocity: { x: 0, y: 0, z: 0 }, grounded: true, crouching: false };
  let airborne = 0;
  const input = { forward: true, backward: false, left: false, right: false, jump: false, sprint, crouch: false, firing: false, ads: false, yaw };
  const ctx = { classSpeedMultiplier: 1.2, weaponMovementPenalty: 1, weaponAdsSpeedMultiplier: 1 };
  for (let i = 0; i < seconds * tickRate; i++) {
    state = stepPlayerMovement(state, input, config.movement, world, ctx, 1 / tickRate);
    if (!state.grounded) airborne++;
  }
  return { ...state, airborne };
}

describe("stairs", () => {
  it.each([false, true])("lead up to the temple terrace and down again without leaving the ground (sprint %s)", (sprint) => {
    const up = walk("fallen-sanctuary", { x: 19.9, y: 0, z: -18.6 }, Math.PI, sprint ? 0.9 : 1.3, sprint);
    expect(up.position.y).toBeCloseTo(3);
    const down = walk("fallen-sanctuary", { x: 19.9, y: 3, z: -8 }, 0, sprint ? 1.2 : 1.7, sprint);
    expect(down.position.y).toBe(0);
    expect(up.airborne + down.airborne).toBe(0);
  });

  it("lead up to the park's observation tower", () => {
    const at = walk("emerald-park", { x: 24, y: 0, z: -15 }, Math.PI / 2, 1.1, false);
    expect(at.position.y).toBeCloseTo(3.6);
  });
});
