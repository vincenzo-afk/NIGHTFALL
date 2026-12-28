import { describe, expect, it } from "vitest";
import {
  buildWorld, resolveCosmetics, stepPlayerMovement, vec3,
  type MovementInput, type PlayerPhysicsState, type WorldGeometry,
} from "@nightfall/shared";
import { loadConfig } from "../src/index";

const config = loadConfig();
const { movement } = config;
const DT = 1 / movement.tickRate;
const ctx = { classSpeedMultiplier: 1, weaponMovementPenalty: 1, weaponAdsSpeedMultiplier: 1 };
const open: WorldGeometry = { colliders: [], bounds: { min: vec3(-50, 0, -50), max: vec3(50, 20, 50) } };
const start = (x = 0, y = 0, z = 0): PlayerPhysicsState => ({
  position: vec3(x, y, z), velocity: vec3(0, 0, 0), grounded: true, crouching: false,
});
const run = (s: PlayerPhysicsState, ticks: number, keys: (i: number) => Partial<MovementInput>, world = open) => {
  for (let i = 0; i < ticks; i++) {
    const input = { forward: false, backward: false, left: false, right: false, jump: false, sprint: false, crouch: false, firing: false, ads: false, yaw: 0, ...keys(i) };
    s = stepPlayerMovement(s, input, movement, world, ctx, DT);
  }
  return s;
};
const speed = (s: PlayerPhysicsState) => Math.hypot(s.velocity.x, s.velocity.z);
const step = (height: number): WorldGeometry => ({ ...open, colliders: [{ min: vec3(-5, 0, -9), max: vec3(5, height, -2) }] });

describe("movement feel", () => {
  it("ramps to full speed and stops within a fifth of a second", () => {
    const first = run(start(), 1, () => ({ forward: true }));
    expect(speed(first)).toBeGreaterThan(0);
    expect(speed(first)).toBeLessThan(movement.baseSpeed);
    const full = run(first, 3, () => ({ forward: true }));
    expect(speed(full)).toBeCloseTo(movement.baseSpeed);
    expect(speed(run(full, 4, () => ({})))).toBe(0);
  });

  it("steers in the air without ever exceeding sprint speed, even when chaining jumps", () => {
    const flying = run(start(), 5, (i) => ({ forward: true, jump: i === 4 }));
    const turned = run(flying, 4, () => ({ right: true }));
    expect(turned.velocity.x).toBeGreaterThan(1);
    let s = start();
    const cap = movement.baseSpeed * movement.sprintMultiplier + 1e-6;
    for (let i = 0; i < 200; i++) {
      s = run(s, 1, () => ({ forward: true, right: i % 20 < 10, sprint: true, jump: true, yaw: i * 0.05 }));
      expect(speed(s)).toBeLessThanOrEqual(cap);
    }
  });

  it("walks up a low ledge but not a tall one", () => {
    const up = run(start(), 12, () => ({ forward: true }), step(movement.stepHeight - 0.05));
    expect(up.position.y).toBeCloseTo(movement.stepHeight - 0.05);
    expect(up.grounded).toBe(true);
    const blocked = run(start(), 12, () => ({ forward: true }), step(movement.stepHeight + 0.1));
    expect(blocked.position.y).toBe(0);
    expect(blocked.position.z).toBeCloseTo(-2 + movement.playerRadius);
    expect(speed(blocked)).toBe(0);
  });

  it("does not step up where there is no headroom", () => {
    const world = step(0.3);
    world.colliders.push({ min: vec3(-5, 1.9, -9), max: vec3(5, 3, -2) });
    expect(run(start(), 12, () => ({ forward: true }), world).position.y).toBe(0);
  });

  it("still jumps onto a 1.1 m crate from a standstill against it", () => {
    const s = run(start(0, 0, -2 + movement.playerRadius), 14, (i) => ({ forward: true, jump: i === 0 }), step(1.1));
    expect(s.position.y).toBeCloseTo(1.1);
  });

  it("never leaves a player inside rustpoint geometry", () => {
    const world = buildWorld(config.maps.rustpoint!);
    let seed = 5;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let s = start(-27, 0, -27);
    let keys: Partial<MovementInput> = {};
    for (let i = 0; i < 6000; i++) {
      if (i % 9 === 0) keys = { forward: random() < 0.8, left: random() < 0.3, right: random() < 0.3, sprint: random() < 0.5, crouch: random() < 0.2, yaw: random() * 6.3 };
      s = run(s, 1, () => ({ ...keys, jump: random() < 0.2 }), world);
      const { x, y, z } = s.position;
      const r = movement.playerRadius - 1e-6;
      const h = movement.standHeight * (s.crouching ? movement.crouchHeightScale : 1) - 1e-6;
      const inside = world.colliders.find((c) =>
        x + r > c.min.x && x - r < c.max.x && z + r > c.min.z && z - r < c.max.z && y + h > c.min.y && y + 1e-6 < c.max.y);
      expect(inside, `tick ${i} at ${x},${y},${z}`).toBeUndefined();
    }
  });
});

describe("resolveCosmetics", () => {
  it("keeps valid choices and replaces unknown ones with the class default", () => {
    const r = resolveCosmetics(config.cosmetics, "phantom", { headId: "crown", dyeId: "hacked", primarySkinId: "gold" });
    expect(r).toEqual({ headId: "crown", dyeId: "crimson-red", primarySkinId: "gold", secondarySkinId: "default" });
  });
  it("refuses items above the player's level", () => {
    const heads = config.cosmetics.heads.map((h) => (h.id === "crown" ? { ...h, unlockLevel: 9 } : h));
    expect(resolveCosmetics({ ...config.cosmetics, heads }, "sentinel", { headId: "crown" }).headId).toBe("tactical-helmet");
  });
});
