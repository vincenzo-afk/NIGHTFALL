import { z } from "zod";

/**
 * Schema for packages/config/data/graphics.json. High and Ultra are Phase 2.
 * See docs/05-rendering/11-graphics-presets.md.
 */
export const GraphicsPresetSchema = z.object({
  /** Shadow map resolution, or 0 to disable shadows */
  shadowMapSize: z.number().int().nonnegative(),
  /** Camera far plane in meters */
  drawDistance: z.number().positive(),
  fog: z.boolean(),
  /** Physically based materials and textures; simple diffuse shading when false */
  standardMaterials: z.boolean(),
  /** Upper bound on render resolution relative to CSS pixels */
  maxPixelRatio: z.number().positive(),
  /** Lowest resolution the automatic scaler may drop to while chasing targetFps */
  minPixelRatio: z.number().positive(),
  targetFps: z.number().positive(),
  /** How often moving shadows are redrawn */
  shadowUpdatesPerSec: z.number().positive(),
});

export const GraphicsConfigSchema = z.object({ low: GraphicsPresetSchema, medium: GraphicsPresetSchema });

export type GraphicsPreset = z.infer<typeof GraphicsPresetSchema>;
export type GraphicsConfig = z.infer<typeof GraphicsConfigSchema>;
export type GraphicsQuality = keyof GraphicsConfig;
