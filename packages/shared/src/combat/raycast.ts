import type { Aabb, Vec3, WorldGeometry } from "../physics/types";

/** Ray tests. `dir` must be unit length; each returns the entry distance or null. */

export function rayAabb(o: Vec3, d: Vec3, box: Aabb): number | null {
  // Written out per axis: this runs for every block in every sight check and shot.
  let near = 0;
  let far = Infinity;
  if (Math.abs(d.x) < 1e-9) {
    if (o.x < box.min.x || o.x > box.max.x) return null;
  } else {
    const a = (box.min.x - o.x) / d.x;
    const b = (box.max.x - o.x) / d.x;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return null;
  }
  if (Math.abs(d.z) < 1e-9) {
    if (o.z < box.min.z || o.z > box.max.z) return null;
  } else {
    const a = (box.min.z - o.z) / d.z;
    const b = (box.max.z - o.z) / d.z;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return null;
  }
  if (Math.abs(d.y) < 1e-9) {
    if (o.y < box.min.y || o.y > box.max.y) return null;
  } else {
    const a = (box.min.y - o.y) / d.y;
    const b = (box.max.y - o.y) / d.y;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return null;
  }
  return near;
}

export function raySphere(o: Vec3, d: Vec3, center: Vec3, radius: number): number | null {
  const x = o.x - center.x;
  const y = o.y - center.y;
  const z = o.z - center.z;
  const b = x * d.x + y * d.y + z * d.z;
  const c = x * x + y * y + z * z - radius * radius;
  if (c <= 0) return 0;
  const disc = b * b - c;
  if (b > 0 || disc < 0) return null;
  return -b - Math.sqrt(disc);
}

/** Upright capsule standing on `feet`, `height` tall including both caps. */
export function rayCapsule(o: Vec3, d: Vec3, feet: Vec3, radius: number, height: number): number | null {
  const low = feet.y + radius;
  const high = Math.max(low, feet.y + height - radius);
  let best: number | null = null;
  const consider = (t: number | null) => {
    if (t !== null && (best === null || t < best)) best = t;
  };

  const x = o.x - feet.x;
  const z = o.z - feet.z;
  const a = d.x * d.x + d.z * d.z;
  const b = x * d.x + z * d.z;
  const c = x * x + z * z - radius * radius;
  if (a > 1e-9) {
    const disc = b * b - a * c;
    if (disc >= 0) {
      const t = c <= 0 ? 0 : (-b - Math.sqrt(disc)) / a;
      const y = o.y + d.y * t;
      if (t >= 0 && y >= low && y <= high) consider(t);
    }
  }
  consider(raySphere(o, d, { x: feet.x, y: low, z: feet.z }, radius));
  consider(raySphere(o, d, { x: feet.x, y: high, z: feet.z }, radius));
  return best;
}

/** Distance to the first solid surface (blocks or ground), capped at maxDistance. */
export function raycastWorld(world: WorldGeometry, o: Vec3, d: Vec3, maxDistance: number): number {
  let best = maxDistance;
  if (d.y < 0) best = Math.min(best, Math.max(0, (world.bounds.min.y - o.y) / d.y));
  for (const collider of world.colliders) {
    const t = rayAabb(o, d, collider);
    if (t !== null && t < best) best = t;
  }
  return best;
}

export function hasLineOfSight(world: WorldGeometry, from: Vec3, to: Vec3): boolean {
  const v = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  const dist = Math.hypot(v.x, v.y, v.z);
  if (dist < 1e-6) return true;
  const dir = { x: v.x / dist, y: v.y / dist, z: v.z / dist };
  const limit = dist - 1e-6;
  if (dir.y < 0 && (world.bounds.min.y - from.y) / dir.y < limit) return false;
  for (const collider of world.colliders) {
    const t = rayAabb(from, dir, collider);
    if (t !== null && t < limit) return false; // one blocker is enough
  }
  return true;
}
