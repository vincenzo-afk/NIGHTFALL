import { z } from "zod";

/**
 * Schema for packages/config/data/cosmetics.json. Purely visual items, exactly
 * five per category. See docs/03-game-design/08-cosmetics/.
 */
const ItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** Player level needed to equip it; everyone is level 1 until accounts exist */
  unlockLevel: z.number().int().positive(),
});
const HexColorSchema = z.string().regex(/^#[0-9a-f]{6}$/);

export const DyeSchema = ItemSchema.extend({
  /** Uniform color */
  cloth: HexColorSchema,
  /** Plate carrier, pouches and helmet color */
  vest: HexColorSchema,
});

export const CosmeticsConfigSchema = z.object({
  heads: z.array(ItemSchema).length(5),
  dyes: z.array(DyeSchema).length(5),
  weaponSkins: z.array(ItemSchema).length(5),
  /** What each class wears until the player picks something else */
  classDefaults: z.record(z.object({ headId: z.string(), dyeId: z.string() })),
});

/** One player's equipped items, as requested by a client or confirmed by the server. */
export const EquippedCosmeticsSchema = z.object({
  headId: z.string().min(1).max(32),
  dyeId: z.string().min(1).max(32),
  primarySkinId: z.string().min(1).max(32),
  secondarySkinId: z.string().min(1).max(32),
});

export type CosmeticsConfig = z.infer<typeof CosmeticsConfigSchema>;
export type EquippedCosmetics = z.infer<typeof EquippedCosmeticsSchema>;
