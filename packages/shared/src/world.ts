import type { MapConfig } from "@nightfall/protocol";
import type { WorldGeometry } from "./physics/types";

/** Collision world for a map; built identically by client and server. */
export function buildWorld(map: MapConfig): WorldGeometry {
  return {
    bounds: map.bounds,
    colliders: map.blocks.map(({ position: p, size: s }) => ({
      min: { x: p.x - s.x / 2, y: p.y, z: p.z - s.z / 2 },
      max: { x: p.x + s.x / 2, y: p.y + s.y, z: p.z + s.z / 2 },
    })),
  };
}
