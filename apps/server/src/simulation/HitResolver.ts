import type { NightfallConfig, WeaponConfig } from "@nightfall/config";
import {
  applySpread,
  calculateDamage,
  eyePosition,
  lookDirection,
  playerHeight,
  raycastWorld,
  rayCapsule,
  raySphere,
  spreadRadians,
  type Vec3,
  type WorldGeometry,
} from "@nightfall/shared";
import type { PlayerEntity } from "./PlayerEntity";

/** Where a potential target stood at the (rewound) moment of the shot. */
export interface TargetPose {
  id: string;
  position: Vec3;
  crouching: boolean;
}

export interface Hit {
  targetId: string;
  damage: number;
  isHeadshot: boolean;
  distance: number;
}

export interface ShotResult {
  origin: Vec3;
  impacts: Vec3[];
  /** At most one entry per target; pellets are summed. */
  hits: Hit[];
}

function castAt(origin: Vec3, dir: Vec3, limit: number, targets: TargetPose[], config: NightfallConfig) {
  let best: { target: TargetPose; distance: number; head: boolean } | null = null;
  for (const target of targets) {
    const height = playerHeight(config.movement, target.crouching);
    const r = config.combat.headHitboxRadius;
    const headCenter = { x: target.position.x, y: target.position.y + height - r, z: target.position.z };
    const head = raySphere(origin, dir, headCenter, r);
    const distance = head ?? rayCapsule(origin, dir, target.position, config.movement.playerRadius, height);
    if (distance !== null && distance < (best?.distance ?? limit)) {
      best = { target, distance, head: head !== null };
    }
  }
  return best;
}

/** Server-side hitscan: spread, world occlusion, then head/body hitboxes. */
export function resolveHitscan(
  shooter: PlayerEntity,
  weapon: WeaponConfig,
  adsProgress: number,
  targets: TargetPose[],
  world: WorldGeometry,
  config: NightfallConfig,
  random: () => number,
): ShotResult {
  const origin = eyePosition(shooter.physics.position, shooter.physics.crouching, config.movement, config.combat);
  const cone = spreadRadians(weapon, config.combat, adsProgress, shooter.physics.crouching);
  const impacts: Vec3[] = [];
  const hits = new Map<string, Hit>();

  for (let i = 0; i < weapon.pellets; i++) {
    const dir = lookDirection(applySpread(shooter.look, cone, random(), random()));
    const wall = raycastWorld(world, origin, dir, weapon.falloffEndRange);
    const found = castAt(origin, dir, wall, targets, config);
    const distance = found?.distance ?? wall;
    impacts.push({ x: origin.x + dir.x * distance, y: origin.y + dir.y * distance, z: origin.z + dir.z * distance });
    if (!found) continue;
    const damage = calculateDamage(weapon, distance, found.head);
    const previous = hits.get(found.target.id);
    hits.set(found.target.id, {
      targetId: found.target.id,
      damage: (previous?.damage ?? 0) + damage,
      isHeadshot: found.head || (previous?.isHeadshot ?? false),
      distance: Math.min(distance, previous?.distance ?? Infinity),
    });
  }
  return { origin, impacts, hits: [...hits.values()] };
}

/** Contextual melee: one short ray, no headshots, fixed damage from combat.json. */
export function resolveMelee(
  attacker: PlayerEntity,
  targets: TargetPose[],
  world: WorldGeometry,
  config: NightfallConfig,
): ShotResult {
  const origin = eyePosition(attacker.physics.position, attacker.physics.crouching, config.movement, config.combat);
  const dir = lookDirection(attacker.look);
  const wall = raycastWorld(world, origin, dir, config.combat.meleeRange);
  const found = castAt(origin, dir, wall, targets, config);
  const hits = found
    ? [{ targetId: found.target.id, damage: config.combat.meleeDamage, isHeadshot: false, distance: found.distance }]
    : [];
  return { origin, impacts: [], hits };
}
