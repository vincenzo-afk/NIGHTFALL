import type { Aabb, Vec3, WorldGeometry } from "../physics/types";

/** Ray tests. `dir` must be unit length; each returns the entry distance or null. */

export function rayAabb(o: Vec3, d: Vec3, box: Aabb): number | null {
  let near = 0;
  let far = Infinity;
  for (const axis of ["x", "y", "z"] as const) {
    if (Math.abs(d[axis]) < 1e-9) {
      if (o[axis] < box.min[axis] || o[axis] > box.max[axis]) return null;
      continue;
    }
    const a = (box.min[axis] - o[axis]) / d[axis];
    const b = (box.max[axis] - o[axis]) / d[axis];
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
  return raycastWorld(world, from, { x: v.x / dist, y: v.y / dist, z: v.z / dist }, dist) >= dist - 1e-6;
}
