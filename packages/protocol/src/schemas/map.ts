import { z } from "zod";

/** Schema for packages/config/data/maps/*.json. See docs/10-configuration/04-map-config.md. */
export const MapPointSchema = z.object({ x: z.number(), y: z.number(), z: z.number() });

export const MapBlockKindSchema = z.enum(["container", "wall", "crate", "pillar", "catwalk"]);

export const MapBlockSchema = z.object({
  kind: MapBlockKindSchema,
  /** Center of the block's base */
  position: MapPointSchema,
  /** Full extents in meters; the block's collider is exactly this box */
  size: z.object({ x: z.number().positive(), y: z.number().positive(), z: z.number().positive() }),
  /** Color variant index, visual only */
  variant: z.number().int().nonnegative().default(0),
});

export const SpawnPointSchema = MapPointSchema.extend({
  /** Facing in radians (0 = -Z) */
  yaw: z.number(),
});

export const MapConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  bounds: z.object({ min: MapPointSchema, max: MapPointSchema }),
  blocks: z.array(MapBlockSchema),
  spawnPoints: z.object({ ffa: z.array(SpawnPointSchema).min(1) }),
  /** Bot navigation grid cell size in meters */
  navCellSize: z.number().positive(),
});

export type MapConfig = z.infer<typeof MapConfigSchema>;
export type MapBlock = z.infer<typeof MapBlockSchema>;
export type MapBlockKind = z.infer<typeof MapBlockKindSchema>;
export type SpawnPoint = z.infer<typeof SpawnPointSchema>;
