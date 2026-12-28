import { z } from "zod";

/** Schema for packages/config/data/maps/*.json. See docs/10-configuration/04-map-config.md. */
export const MapPointSchema = z.object({ x: z.number(), y: z.number(), z: z.number() });

export const MapBlockKindSchema = z.enum([
  "container", "wall", "crate", "pillar", "catwalk", "stairs", "hedge", "tree", "fence", "roof", "animal",
]);

/** Picks the surface textures, sky and light the client draws the map with. */
export const MapThemeSchema = z.enum(["desert", "temple", "park"]);

export const MapBlockSchema = z.object({
  kind: MapBlockKindSchema,
  /** Center of the block's base */
  position: MapPointSchema,
  /** Full extents in meters; the block's collider is exactly this box */
  size: z.object({ x: z.number().positive(), y: z.number().positive(), z: z.number().positive() }),
  /** Color or model variant index, visual only */
  variant: z.number().int().nonnegative().default(0),
});

export const SpawnPointSchema = MapPointSchema.extend({
  /** Facing in radians (0 = -Z) */
  yaw: z.number(),
});

/** A Hardpoint capture zone: a circle on the ground. */
export const HardpointSpotSchema = MapPointSchema.extend({ radius: z.number().positive() });

export const MapConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  theme: MapThemeSchema,
  bounds: z.object({ min: MapPointSchema, max: MapPointSchema }),
  blocks: z.array(MapBlockSchema),
  /** Ground markings such as footpaths; no collision. `position` is the center. */
  paths: z.array(z.object({ x: z.number(), z: z.number(), width: z.number().positive(), depth: z.number().positive() })).default([]),
  spawnPoints: z.object({
    ffa: z.array(SpawnPointSchema).min(1),
    red: z.array(SpawnPointSchema).min(1),
    blue: z.array(SpawnPointSchema).min(1),
  }),
  objectives: z.object({
    /** Visited in this order, looping */
    hardpoints: z.array(HardpointSpotSchema).min(3).max(5),
    flags: z.object({ red: MapPointSchema, blue: MapPointSchema }),
  }),
  /** Open spot where the menu shows the player's character (seen from +Z) */
  showcase: MapPointSchema,
  /** Bot navigation grid cell size in meters */
  navCellSize: z.number().positive(),
});

export type MapConfig = z.infer<typeof MapConfigSchema>;
export type MapTheme = z.infer<typeof MapThemeSchema>;
export type MapBlock = z.infer<typeof MapBlockSchema>;
export type MapBlockKind = z.infer<typeof MapBlockKindSchema>;
export type SpawnPoint = z.infer<typeof SpawnPointSchema>;
