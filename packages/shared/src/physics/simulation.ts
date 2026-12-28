import type { MovementConfig } from "@nightfall/protocol";
import { computeFinalSpeed, computeJumpVelocity, playerHeight } from "../movement";
import {
  aabbOverlap,
  addVec3,
  clamp,
  cloneVec3,
  normalizeVec3,
  playerAabb,
  scaleVec3,
  vec3,
} from "./geometry";
import type { MovementContext, MovementInput, PlayerPhysicsState, Vec3, WorldGeometry } from "./types";

/**
 * Deterministic kinematic player movement for one fixed timestep.
 *
 * Movement conventions (docs/03-game-design/05-movement/01-movement-mechanics.md):
 * - Ground velocity ramps toward the wished velocity over about two ticks.
 * - Air steering bends a jump but never exceeds the normal move speed, so
 *   chained jumps gain nothing.
 * - Low ledges are stepped onto and walked down without leaving the ground;
 *   running into a wall kills speed into it.
 * - Players push each other apart instead of overlapping.
 * - Sprinting disables firing; ADS is not allowed while sprinting (enforced here
 *   AND validated server-side in validation.ts).
 * - Jump is a fixed height, boosted slightly while sprinting.
 * - Position is integrated at exactly `dt` so behavior is identical at any FPS.
 *
 * This function is the single source of truth for both client prediction and the
 * authoritative server simulation.
 */
export function stepPlayerMovement(
  state: PlayerPhysicsState,
  input: MovementInput,
  config: MovementConfig,
  world: WorldGeometry,
  ctx: MovementContext,
  dt: number,
): PlayerPhysicsState {
  const sprinting = input.sprint && !input.firing;
  const adsActive = input.ads && !sprinting;

  const finalSpeed = computeFinalSpeed(config, {
    classSpeedMultiplier: ctx.classSpeedMultiplier,
    sprinting,
    crouching: input.crouch,
    weaponMovementPenalty: ctx.weaponMovementPenalty,
    adsActive,
    weaponAdsSpeedMultiplier: ctx.weaponAdsSpeedMultiplier,
  });

  const next: PlayerPhysicsState = {
    position: cloneVec3(state.position),
    velocity: cloneVec3(state.velocity),
    grounded: state.grounded,
    crouching: input.crouch,
  };

  const wish = wishDirection(input);
  const steering = wish.x !== 0 || wish.z !== 0;
  if (state.grounded) {
    const rate = steering ? config.groundAcceleration : config.groundDeceleration;
    accelerate(next.velocity, wish.x * finalSpeed, wish.z * finalSpeed, rate * dt);

    if (input.jump) {
      next.velocity.y = computeJumpVelocity(config, sprinting);
      next.grounded = false;
    } else {
      next.velocity.y = 0;
    }
  } else {
    // Without input a jump keeps its momentum. The target speed is capped by the
    // current speed so letting go of sprint mid-air does not act as a brake.
    if (steering) {
      const speed = Math.max(finalSpeed, Math.hypot(next.velocity.x, next.velocity.z));
      accelerate(next.velocity, wish.x * speed, wish.z * speed, config.airAcceleration * dt);
    }
    const gravity = config.gravity * (next.velocity.y <= 0 ? config.fallGravityMultiplier : 1);
    next.velocity.y = Math.max(next.velocity.y - gravity * dt, -config.maxFallSpeed);
  }

  // Integrate position on the fixed timestep.
  next.position = addVec3(next.position, scaleVec3(next.velocity, dt));

  separate(next.position, state.position, ctx.neighbours ?? [], config, dt);

  // Only blocks near this step can matter, and most of a map is not.
  const reach = config.playerRadius + 0.05;
  const lo = (a: number, b: number) => Math.min(a, b) - reach;
  const hi = (a: number, b: number) => Math.max(a, b) + reach;
  const from = state.position;
  const to = next.position;
  const near = {
    bounds: world.bounds,
    colliders: world.colliders.filter(
      (c) => c.min.x < hi(from.x, to.x) && c.max.x > lo(from.x, to.x) && c.min.z < hi(from.z, to.z) && c.max.z > lo(from.z, to.z),
    ),
  };
  resolveCollisions(next, from, state.crouching, config, near);

  // Walking off a stair or low ledge keeps the feet on the ground.
  if (state.grounded && !next.grounded && !input.jump && next.velocity.y <= 0) {
    const floor = groundHeight(near, next.position, config.playerRadius);
    if (next.position.y - floor <= config.stepHeight) {
      next.position.y = floor;
      next.grounded = true;
    }
  }

  return next;
}

/** Pushes the player out of anyone they overlap, at a limited speed so it never jolts. */
function separate(at: Vec3, prev: Vec3, others: readonly Vec3[], config: MovementConfig, dt: number): void {
  const gap = config.playerRadius * 2;
  let x = 0;
  let z = 0;
  for (const other of others) {
    if (Math.abs(other.y - prev.y) >= config.standHeight) continue;
    const dx = prev.x - other.x;
    const dz = prev.z - other.z;
    const distance = Math.hypot(dx, dz);
    if (distance >= gap || distance < 1e-3) continue;
    const depth = (gap - distance) / distance;
    x += dx * depth;
    z += dz * depth;
  }
  const push = Math.hypot(x, z);
  if (push === 0) return;
  const k = Math.min(1, (config.playerSeparationSpeed * dt) / push);
  at.x += x * k;
  at.z += z * k;
}

/** Height of the highest surface at or below `at`, under a footprint of `radius`. */
export function groundHeight(world: WorldGeometry, at: Vec3, radius: number): number {
  let floor = world.bounds.min.y;
  for (const { min, max } of world.colliders) {
    if (max.y <= at.y && max.y > floor && at.x + radius > min.x && at.x - radius < max.x && at.z + radius > min.z && at.z - radius < max.z) {
      floor = max.y;
    }
  }
  return floor;
}

/** Moves horizontal velocity toward a target by at most `maxDelta`. */
function accelerate(velocity: Vec3, targetX: number, targetZ: number, maxDelta: number): void {
  const dx = targetX - velocity.x;
  const dz = targetZ - velocity.z;
  const distance = Math.hypot(dx, dz);
  const k = distance <= maxDelta ? 1 : maxDelta / distance;
  velocity.x += dx * k;
  velocity.z += dz * k;
}

/** Camera-relative wish direction (W/A/S/D) projected onto the horizontal plane. */
export function wishDirection(input: MovementInput): Vec3 {
  const forward = vec3(-Math.sin(input.yaw), 0, -Math.cos(input.yaw));
  const right = vec3(Math.cos(input.yaw), 0, -Math.sin(input.yaw));

  let dx = 0;
  let dz = 0;
  if (input.forward) {
    dx += forward.x;
    dz += forward.z;
  }
  if (input.backward) {
    dx -= forward.x;
    dz -= forward.z;
  }
  if (input.right) {
    dx += right.x;
    dz += right.z;
  }
  if (input.left) {
    dx -= right.x;
    dz -= right.z;
  }

  const wish = normalizeVec3(vec3(dx, 0, dz));
  return wish;
}

/**
 * Axis-separated AABB collision resolution.
 *
 * Order matters for correctness:
 * 1. Y (landing/ceiling) — a rising player whose feet are already above an
 *    obstacle's top clears it; a descending player lands on it. Uses the
 *    previous tick's height to disambiguate landing vs ceiling hits.
 * 2. Step up — a low enough obstacle lifts the player instead of blocking.
 * 3. X, then Z — each horizontal pass tests overlap against the *previous*
 *    tick's other coordinates, so only movement along this axis can trigger a
 *    push. This is what lets a player walk past a wall's corner (movement was
 *    along Z) without being shoved sideways out of it, while still stopping
 *    dead against a wall they run into head-on.
 */
function resolveCollisions(
  next: PlayerPhysicsState,
  prev: Vec3,
  prevCrouching: boolean,
  config: MovementConfig,
  world: WorldGeometry,
): void {
  const radius = config.playerRadius;

  // Block uncrouching when there isn't headroom: if the standing footprint
  // overlaps a collider that the crouched footprint doesn't, stay crouched.
  // Prevents the player's head from being embedded in a low ceiling.
  if (!next.crouching && prevCrouching) {
    const standing = playerAabb(next.position, radius, config.standHeight);
    const crouched = playerAabb(
      next.position,
      radius,
      config.standHeight * config.crouchHeightScale,
    );
    const blocked = world.colliders.some(
      (c) => aabbOverlap(standing, c) && !aabbOverlap(crouched, c),
    );
    if (blocked) {
      next.crouching = true;
    }
  }

  const height = playerHeight(config, next.crouching);
  const wanted = { x: next.position.x, z: next.position.z };

  // --- Y axis (gravity + jump + landing) ---
  const floorHit = resolveYAxis(next, prev, radius, height, world);
  next.grounded = floorHit;
  if (floorHit) {
    next.velocity.y = 0;
  }

  // --- Step up: from here on the horizontal passes use the stepped height ---
  let feet = prev.y;
  const top = next.velocity.y <= 0 ? stepTop(next.position, radius, height, config.stepHeight, world) : null;
  if (top !== null) {
    feet = next.position.y = top;
    next.velocity.y = 0;
    next.grounded = true;
  }

  // --- X axis (candidate uses previous y/z so Z motion doesn't trigger X) ---
  next.position.x = resolveAxisX(
    next.position.x,
    feet,
    prev.z,
    prev.x,
    radius,
    height,
    world,
  );

  // --- Z axis (candidate uses resolved x and previous y) ---
  next.position.z = resolveAxisZ(
    next.position.z,
    next.position.x,
    feet,
    prev.z,
    radius,
    height,
    world,
  );

  // On the ground a wall stops the player; in the air the push is kept, so a
  // jump against a crate still carries over it.
  if (next.grounded) {
    if (next.position.x !== wanted.x) next.velocity.x = 0;
    if (next.position.z !== wanted.z) next.velocity.z = 0;
  }
}

/** Height to lift the player to when everything in the way is a low ledge, else null. */
function stepTop(at: Vec3, radius: number, height: number, stepHeight: number, world: WorldGeometry): number | null {
  const body = playerAabb(at, radius, height);
  const blockers = world.colliders.filter((c) => aabbOverlap(body, c));
  if (blockers.length === 0) return null;
  const top = Math.max(...blockers.map((c) => c.max.y));
  if (top - at.y > stepHeight || top + height > world.bounds.max.y) return null;
  const lifted = playerAabb({ x: at.x, y: top, z: at.z }, radius, height);
  return world.colliders.some((c) => aabbOverlap(lifted, c)) ? null : top;
}

/**
 * Resolves X-axis penetration. `xNew` is the integrated X; the overlap test
 * uses the previous tick's y/z so horizontal motion on other axes never
 * triggers an X push. The push side comes from the previous X (entry side).
 */
function resolveAxisX(
  xNew: number,
  y: number,
  z: number,
  prevX: number,
  radius: number,
  height: number,
  world: WorldGeometry,
): number {
  let result = xNew;
  for (const collider of world.colliders) {
    const aabb = playerAabb({ x: result, y, z }, radius, height);
    if (!aabbOverlap(aabb, collider)) {
      continue;
    }
    if (prevX < collider.min.x) {
      result = collider.min.x - radius;
    } else if (prevX > collider.max.x) {
      result = collider.max.x + radius;
    } else {
      const leftPen = result - collider.min.x;
      const rightPen = collider.max.x - result;
      result = leftPen < rightPen ? collider.min.x - radius : collider.max.x + radius;
    }
  }
  return result;
}

/**
 * Resolves Z-axis penetration. `zNew` is the integrated Z; the overlap test
 * uses the resolved X and the previous tick's y. The push side comes from the
 * previous Z (entry side).
 */
function resolveAxisZ(
  zNew: number,
  x: number,
  y: number,
  prevZ: number,
  radius: number,
  height: number,
  world: WorldGeometry,
): number {
  let result = zNew;
  for (const collider of world.colliders) {
    const aabb = playerAabb({ x, y, z: result }, radius, height);
    if (!aabbOverlap(aabb, collider)) {
      continue;
    }
    if (prevZ < collider.min.z) {
      result = collider.min.z - radius;
    } else if (prevZ > collider.max.z) {
      result = collider.max.z + radius;
    } else {
      const nearPen = result - collider.min.z;
      const farPen = collider.max.z - result;
      result = nearPen < farPen ? collider.min.z - radius : collider.max.z + radius;
    }
  }
  return result;
}

/**
 * Resolves vertical penetration using the previous tick's position and the
 * current vertical velocity so landing vs ceiling hits are unambiguous:
 * - falling (vy <= 0) with feet previously above a surface top -> land on top
 * - rising (vy > 0) with head previously below a surface bottom -> ceiling hit
 *
 * Returns true when the player is grounded.
 */
function resolveYAxis(
  next: PlayerPhysicsState,
  prev: Vec3,
  radius: number,
  height: number,
  world: WorldGeometry,
): boolean {
  let grounded = false;
  const vy = next.velocity.y;

  for (const collider of world.colliders) {
    const horizontallyInside =
      next.position.x + radius > collider.min.x &&
      next.position.x - radius < collider.max.x &&
      next.position.z + radius > collider.min.z &&
      next.position.z - radius < collider.max.z;
    if (!horizontallyInside) {
      continue;
    }

    const prevFeet = prev.y;
    const prevHead = prev.y + height;

    // Landing: falling onto a surface whose top the player was above last tick.
    // The feet must also have reached the top this tick; otherwise a player still
    // high above a crate would be snapped down onto it.
    if (vy <= 0 && prevFeet >= collider.max.y && next.position.y <= collider.max.y) {
      next.position.y = collider.max.y;
      grounded = true;
      continue;
    }
    // Ceiling: rising (vy > 0) into a surface whose bottom the head was at or
    // below last tick and has now reached. A stationary player under a low ceiling is not pushed
    // (that case is handled by the uncrouch headroom block above). Kill upward
    // velocity so the player doesn't jitter against the ceiling.
    if (vy > 0 && prevHead <= collider.min.y && next.position.y + height > collider.min.y) {
      next.position.y = collider.min.y - height;
      next.velocity.y = 0;
    }
  }

  // World bounds floor.
  if (next.position.y <= world.bounds.min.y) {
    next.position.y = world.bounds.min.y;
    grounded = true;
  }
  // World bounds ceiling (if any).
  const ceiling = world.bounds.max.y;
  if (next.position.y + height > ceiling) {
    next.position.y = ceiling - height;
  }

  // Clamp horizontal position inside the world bounds.
  next.position.x = clamp(
    next.position.x,
    world.bounds.min.x + radius,
    world.bounds.max.x - radius,
  );
  next.position.z = clamp(
    next.position.z,
    world.bounds.min.z + radius,
    world.bounds.max.z - radius,
  );

  return grounded;
}
