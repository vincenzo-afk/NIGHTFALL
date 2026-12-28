import type { NightfallConfig } from "@nightfall/config";
import type { MapConfig } from "@nightfall/protocol";
import { buildWorld, type WorldGeometry } from "@nightfall/shared";
import { NavGrid } from "../bots/NavGrid";

/** A map with everything derived from it. Read-only, so all rooms share one per map. */
export interface Arena {
  readonly map: MapConfig;
  readonly world: WorldGeometry;
  readonly nav: NavGrid;
}

const arenas = new WeakMap<MapConfig, Arena>();

export function arenaFor(map: MapConfig, { movement }: NightfallConfig): Arena {
  let arena = arenas.get(map);
  if (!arena) {
    const world = buildWorld(map);
    arena = { map, world, nav: new NavGrid(world, map.navCellSize, movement.playerRadius, movement.standHeight) };
    arenas.set(map, arena);
  }
  return arena;
}
