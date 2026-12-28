import type { CosmeticsConfig, EquippedCosmetics } from "@nightfall/protocol";

/** Everyone is level 1 until accounts and progression exist. */
const PLAYER_LEVEL = 1;

/**
 * Replaces anything missing, unknown or still locked with the class default.
 * The server runs this on every join, so a client cannot equip arbitrary ids.
 */
export function resolveCosmetics(
  config: CosmeticsConfig,
  classId: string,
  wanted: Partial<EquippedCosmetics> = {},
): EquippedCosmetics {
  const defaults = config.classDefaults[classId];
  const pick = (items: { id: string; unlockLevel: number }[], id: string | undefined, fallback: string | undefined) =>
    items.find((i) => i.id === id && i.unlockLevel <= PLAYER_LEVEL)?.id ?? fallback ?? items[0]!.id;
  return {
    headId: pick(config.heads, wanted.headId, defaults?.headId),
    dyeId: pick(config.dyes, wanted.dyeId, defaults?.dyeId),
    primarySkinId: pick(config.weaponSkins, wanted.primarySkinId, undefined),
    secondarySkinId: pick(config.weaponSkins, wanted.secondarySkinId, undefined),
  };
}
