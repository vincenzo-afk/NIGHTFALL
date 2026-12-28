import type { ClassConfig, CombatConfig, InputKeys, MovementConfig, WeaponConfig } from "@nightfall/protocol";
import { playerHeight } from "../movement";
import { clamp } from "../physics/geometry";
import type { MovementContext, Vec3 } from "../physics/types";

const DEG = Math.PI / 180;
export const MAX_PITCH = 89 * DEG;

export interface Look {
  yaw: number;
  pitch: number;
}

export function applyLook(look: Look, delta: Look): Look {
  return { yaw: look.yaw + delta.yaw, pitch: clamp(look.pitch + delta.pitch, -MAX_PITCH, MAX_PITCH) };
}

/** Unit view direction (yaw 0 = -Z, positive pitch = up). */
export function lookDirection({ yaw, pitch }: Look): Vec3 {
  const c = Math.cos(pitch);
  return { x: -Math.sin(yaw) * c, y: Math.sin(pitch), z: -Math.cos(yaw) * c };
}

export function eyePosition(feet: Vec3, crouching: boolean, movement: MovementConfig, combat: CombatConfig): Vec3 {
  return { x: feet.x, y: feet.y + playerHeight(movement, crouching) * combat.eyeHeightRatio, z: feet.z };
}

/** Current spread cone half-angle in radians. `adsProgress` is 0 (hip) to 1 (aimed). */
export function spreadRadians(weapon: WeaponConfig, combat: CombatConfig, adsProgress: number, crouching: boolean): number {
  const ads = 1 + (combat.adsSpreadMultiplier - 1) * adsProgress;
  return weapon.accuracyDeg * DEG * ads * (crouching ? combat.crouchSpreadMultiplier : 1);
}

/** Offsets a look by a uniformly distributed point in a cone; u1/u2 are in [0,1). */
export function applySpread(look: Look, coneRadians: number, u1: number, u2: number): Look {
  const r = coneRadians * Math.sqrt(u1);
  const a = u2 * Math.PI * 2;
  return {
    yaw: look.yaw + (r * Math.cos(a)) / Math.max(Math.cos(look.pitch), 0.05),
    pitch: look.pitch + r * Math.sin(a),
  };
}

export function movementContext(cls: ClassConfig, weapon: WeaponConfig): MovementContext {
  return {
    classSpeedMultiplier: cls.speedMultiplier,
    weaponMovementPenalty: weapon.movementPenalty,
    weaponAdsSpeedMultiplier: weapon.adsSpeedMultiplier,
  };
}

/**
 * Resolves illegal key combinations the same way on both ends: sprinting
 * disables firing, melee and ADS (docs/03-game-design/05-movement/).
 */
export function sanitizeKeys(keys: InputKeys): InputKeys {
  return keys.sprint ? { ...keys, firing: false, ads: false, melee: false } : keys;
}
