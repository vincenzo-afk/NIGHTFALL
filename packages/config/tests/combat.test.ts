import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/index";
import {
  aabbOverlap, applyLook, buildWorld, createWeaponState, hasLineOfSight, lookDirection, playerAabb,
  rayCapsule, raySphere, raycastWorld, stepPlayerMovement, stepWeapon, vec3, type MovementInput,
} from "@nightfall/shared";

const config = loadConfig();
const map = config.maps.rustpoint!;
const world = buildWorld(map);
const DT = 1 / config.movement.tickRate;

function countShots(id: string, seconds: number, firing: (tick: number) => boolean) {
  const weapon = config.weapons[id]!;
  let state = createWeaponState(weapon);
  let shots = 0;
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    const r = stepWeapon(state, { firing: firing(i), reload: false, ads: false }, weapon, DT);
    state = r.state;
    if (r.shot) shots++;
  }
  return { shots, state };
}

describe("raycasts", () => {
  it("hits a capsule's side and misses beside it", () => {
    const d = vec3(0, 0, -1);
    expect(rayCapsule(vec3(0, 1, 5), d, vec3(0, 0, 0), 0.35, 1.8)).toBeCloseTo(4.65);
    expect(rayCapsule(vec3(0.4, 1, 5), d, vec3(0, 0, 0), 0.35, 1.8)).toBeNull();
    expect(rayCapsule(vec3(0, 1, -5), d, vec3(0, 0, 0), 0.35, 1.8)).toBeNull();
  });
  it("hits a sphere from outside only when facing it", () => {
    expect(raySphere(vec3(0, 0, 5), vec3(0, 0, -1), vec3(0, 0, 0), 1)).toBeCloseTo(4);
    expect(raySphere(vec3(0, 0, 5), vec3(0, 0, 1), vec3(0, 0, 0), 1)).toBeNull();
  });
  it("stops at the ground and at walls", () => {
    expect(raycastWorld(world, vec3(-27, 2, -27), vec3(0, -1, 0), 100)).toBeCloseTo(2);
    expect(hasLineOfSight(world, vec3(-27, 1.6, -27), vec3(27, 1.6, 27))).toBe(false);
  });
  it("yaw 0 looks down -Z and pitch is clamped", () => {
    expect(lookDirection({ yaw: 0, pitch: 0 }).z).toBeCloseTo(-1);
    expect(applyLook({ yaw: 0, pitch: 0 }, { yaw: 0, pitch: 9 }).pitch).toBeLessThan(Math.PI / 2);
  });
});

describe("stepWeapon", () => {
  it("holds the configured average fire rate despite the 20Hz tick", () => {
    expect(countShots("assault-rifle", 2, () => true).shots).toBeCloseTo(17, -0.5);
  });
  it("fires a semi weapon once per trigger pull", () => {
    expect(countShots("p-18-pistol", 2, () => true).shots).toBe(1);
    expect(countShots("p-18-pistol", 1, (t) => t % 10 === 0).shots).toBe(2);
  });
  it("fires a full burst from one press", () => {
    expect(countShots("burst-rifle", 1, (t) => t === 0).shots).toBe(3);
  });
  it("reloads from reserve and cannot fire meanwhile", () => {
    const weapon = config.weapons["shotgun"]!;
    let state = { ...createWeaponState(weapon), mag: 0 };
    let r = stepWeapon(state, { firing: true, reload: false, ads: false }, weapon, DT);
    expect(r.shot).toBeNull();
    expect(r.state.reloadLeft).toBeGreaterThan(0);
    for (let i = 0; i < Math.ceil(weapon.reloadTimeSec / DT) + 1; i++) {
      r = stepWeapon(r.state, { firing: false, reload: false, ads: false }, weapon, DT);
    }
    expect(r.state.mag).toBe(8);
    expect(r.state.reserve).toBe(weapon.reserveAmmo - 8);
  });
});

describe("rustpoint", () => {
  it("has spawn points clear of geometry", () => {
    for (const s of map.spawnPoints.ffa) {
      const body = playerAabb(s, config.movement.playerRadius, config.movement.standHeight);
      expect(world.colliders.some((c) => aabbOverlap(body, c))).toBe(false);
    }
  });
});

describe("landing", () => {
  const still: MovementInput = {
    forward: false, backward: false, left: false, right: false, jump: false,
    sprint: false, crouch: false, firing: false, ads: false, yaw: 0,
  };
  it("falls onto a crate gradually instead of snapping down from above", () => {
    const crate = { colliders: [{ min: vec3(-1, 0, -1), max: vec3(1, 1, 1) }], bounds: map.bounds };
    let state = { position: vec3(0, 5, 0), velocity: vec3(0, 0, 0), grounded: false, crouching: false };
    const ctx = { classSpeedMultiplier: 1, weaponMovementPenalty: 1, weaponAdsSpeedMultiplier: 1 };
    state = stepPlayerMovement(state, still, config.movement, crate, ctx, DT);
    expect(state.position.y).toBeGreaterThan(4.8);
    expect(state.grounded).toBe(false);
    for (let i = 0; i < 40; i++) state = stepPlayerMovement(state, still, config.movement, crate, ctx, DT);
    expect(state.position.y).toBe(1);
    expect(state.grounded).toBe(true);
  });
});
