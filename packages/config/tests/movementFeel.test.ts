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

  it("walks down low steps without leaving the ground, but falls off high ones", () => {
    const back = { backward: true };
    const low = step(movement.stepHeight - 0.05);
    const onto = run(start(0, movement.stepHeight - 0.05, -2.2), 1, () => ({}), low);
    let s = onto;
    for (let i = 0; i < 10; i++) {
      s = run(s, 1, () => back, low);
      expect(s.grounded).toBe(true);
    }
    expect(s.position.y).toBe(0);
    expect(run(start(0, 1.5, -2.2), 3, () => back, step(1.5)).grounded).toBe(false);
  });

  it("rises normally under a ceiling and bumps the lowest of stacked blocks", () => {
    const slab = (y: number) => ({ min: vec3(-3, y, -3), max: vec3(3, y + 0.4, 3) });
    const world = { ...open, colliders: [slab(2.6), slab(3)] };
    let s = run(start(), 1, () => ({ jump: true }), world);
    expect(s.position.y).toBeCloseTo(run(start(), 1, () => ({ jump: true })).position.y);
    let top = 0;
    for (let i = 0; i < 12; i++) {
      s = run(s, 1, () => ({}), world);
      top = Math.max(top, s.position.y);
    }
    expect(top).toBeCloseTo(2.6 - movement.standHeight);
  });

  it("pushes overlapping players apart gently and leaves distant ones alone", () => {
    const beside = (x: number, y = 0) => {
      const input = { forward: false, backward: false, left: false, right: false, jump: false, sprint: false, crouch: false, firing: false, ads: false, yaw: 0 };
      return stepPlayerMovement(start(), input, movement, open, { ...ctx, neighbours: [vec3(x, y, 0)] }, DT).position.x;
    };
    expect(beside(0.3)).toBeLessThan(0);
    expect(beside(0.3)).toBeGreaterThanOrEqual(-movement.playerSeparationSpeed * DT - 1e-9);
    expect(beside(movement.playerRadius * 2 + 0.01)).toBe(0);
    expect(beside(0.3, 2.5)).toBe(0); // on the floor above
  });

  it.each(config.rollout.mapIds)("never leaves a player inside %s geometry, even when crowded", (id) => {
    const world = buildWorld(config.maps[id]!);
    const spawn = config.maps[id]!.spawnPoints.ffa[0]!;
    let seed = 5;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let s = start(spawn.x, 0, spawn.z);
    let keys: Partial<MovementInput> = {};
    for (let i = 0; i < 6000; i++) {
      if (i % 9 === 0) keys = { forward: random() < 0.8, left: random() < 0.3, right: random() < 0.3, sprint: random() < 0.5, crouch: random() < 0.2, yaw: random() * 6.3 };
      const input = { forward: false, backward: false, left: false, right: false, sprint: false, crouch: false, firing: false, ads: false, yaw: 0, ...keys, jump: random() < 0.2 };
      const crowd = i % 4 === 0 ? [vec3(s.position.x + random() - 0.5, s.position.y, s.position.z + random() - 0.5)] : [];
      s = stepPlayerMovement(s, input, movement, world, { ...ctx, neighbours: crowd }, DT);
      const { x, y, z } = s.position;
      const r = movement.playerRadius - 1e-6;
      const h = movement.standHeight * (s.crouching ? movement.crouchHeightScale : 1) - 1e-6;
      const inside = world.colliders.find((c) =>
        x + r > c.min.x && x - r < c.max.x && z + r > c.min.z && z - r < c.max.z && y + h > c.min.y && y + 1e-6 < c.max.y);
      if (inside) throw new Error(`tick ${i} at ${x},${y},${z} inside ${JSON.stringify(inside)}`);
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
