import type { RecoilStep, WeaponConfig } from "@nightfall/protocol";
import { clamp } from "../physics/geometry";

/**
 * Deterministic per-weapon firing state, stepped once per input on both the
 * server (authoritative) and client (muzzle/recoil prediction).
 */
export interface WeaponState {
  mag: number;
  reserve: number;
  /** Seconds until the next shot; may go slightly negative to keep the average rate exact. */
  cooldown: number;
  /** Seconds of reload left, or 0 when not reloading. */
  reloadLeft: number;
  /** Position in the recoil pattern. */
  shotIndex: number;
  sinceShot: number;
  triggerHeld: boolean;
  burstLeft: number;
  /** 0 = hip, 1 = fully aimed. */
  adsProgress: number;
}

export interface WeaponInput {
  firing: boolean;
  reload: boolean;
  ads: boolean;
}

export function magazineSize(weapon: WeaponConfig): number {
  return weapon.magazineCapacity * weapon.magazineCount;
}

export function createWeaponState(weapon: WeaponConfig): WeaponState {
  return {
    mag: magazineSize(weapon),
    reserve: weapon.reserveAmmo,
    cooldown: 0,
    reloadLeft: 0,
    shotIndex: 0,
    sinceShot: Infinity,
    triggerHeld: false,
    burstLeft: 0,
    adsProgress: 0,
  };
}

/** Cancels transient state when a weapon is put away; ammo is kept. */
export function holsterWeapon(state: WeaponState): WeaponState {
  return { ...state, reloadLeft: 0, burstLeft: 0, triggerHeld: false, adsProgress: 0 };
}

/** Advances one tick. Returns the recoil step when a shot was fired, else null. */
export function stepWeapon(
  prev: WeaponState,
  input: WeaponInput,
  weapon: WeaponConfig,
  dt: number,
): { state: WeaponState; shot: RecoilStep | null } {
  const s = { ...prev };
  const usesAmmo = weapon.hitModel !== "melee";
  const adsStep = weapon.adsSpeedMs > 0 ? (dt * 1000) / weapon.adsSpeedMs : 1;
  s.adsProgress = clamp(s.adsProgress + (input.ads ? adsStep : -adsStep), 0, 1);
  s.cooldown = Math.max(s.cooldown - dt, -dt);
  s.sinceShot += dt;
  if (s.sinceShot >= weapon.recoilRecoverySec) s.shotIndex = 0;

  if (s.reloadLeft > 0) {
    s.reloadLeft = Math.max(0, s.reloadLeft - dt);
    if (s.reloadLeft < 1e-9) {
      s.reloadLeft = 0;
      const moved = Math.min(magazineSize(weapon) - s.mag, s.reserve);
      s.mag += moved;
      s.reserve -= moved;
    }
  }

  const pressed = input.firing && !s.triggerHeld;
  s.triggerHeld = input.firing;
  const wantsReload = input.reload || (usesAmmo && pressed && s.mag === 0);
  if (usesAmmo && wantsReload && s.reloadLeft === 0 && s.mag < magazineSize(weapon) && s.reserve > 0) {
    s.reloadLeft = weapon.reloadTimeSec;
    s.burstLeft = 0;
  }

  const canFire = s.cooldown <= 1e-9 && s.reloadLeft === 0 && (!usesAmmo || s.mag > 0);
  if (weapon.fireMode === "burst" && pressed && s.burstLeft === 0 && canFire) s.burstLeft = weapon.burstCount;
  const wantsShot =
    weapon.fireMode === "auto" ? input.firing : weapon.fireMode === "burst" ? s.burstLeft > 0 : pressed;
  if (!wantsShot || !canFire) {
    if (s.mag === 0) s.burstLeft = 0;
    return { state: s, shot: null };
  }

  if (usesAmmo) s.mag -= 1;
  s.cooldown += 1 / weapon.fireRate;
  if (weapon.fireMode === "burst" && --s.burstLeft === 0) s.cooldown += weapon.burstDelaySec;
  const shot = weapon.recoilPattern[s.shotIndex % weapon.recoilPattern.length]!;
  s.shotIndex += 1;
  s.sinceShot = 0;
  return { state: s, shot };
}
