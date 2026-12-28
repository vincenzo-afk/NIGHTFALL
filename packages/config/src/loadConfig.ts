import {
  BotsConfigSchema,
  ClassesConfigSchema,
  CombatConfigSchema,
  CosmeticsConfigSchema,
  GraphicsConfigSchema,
  MapConfigSchema,
  MatchConfigSchema,
  MovementConfigSchema,
  RolloutConfigSchema,
  WeaponsConfigSchema,
  XpConfigSchema,
  type BotsConfig,
  type ClassesConfig,
  type ClassConfig,
  type CombatConfig,
  type CosmeticsConfig,
  type GraphicsConfig,
  type MapConfig,
  type MatchConfig,
  type MovementConfig,
  type RolloutConfig,
  type WeaponsConfig,
  type XpConfig,
} from "@nightfall/protocol";

import classesData from "../data/classes.json";
import weaponsData from "../data/weapons.json";
import movementData from "../data/movement.json";
import matchData from "../data/match.json";
import combatData from "../data/combat.json";
import cosmeticsData from "../data/cosmetics.json";
import xpData from "../data/xp.json";
import graphicsData from "../data/graphics.json";
import botsData from "../data/bots.json";
import rolloutData from "../data/rollout.json";
import emeraldParkData from "../data/maps/emerald-park.json";
import fallenSanctuaryData from "../data/maps/fallen-sanctuary.json";
import rustpointData from "../data/maps/rustpoint.json";

export interface NightfallConfig {
  classes: ClassesConfig;
  weapons: WeaponsConfig;
  movement: MovementConfig;
  match: MatchConfig;
  combat: CombatConfig;
  cosmetics: CosmeticsConfig;
  xp: XpConfig;
  bots: BotsConfig;
  graphics: GraphicsConfig;
  rollout: RolloutConfig;
  /** Maps keyed by map id. */
  maps: Record<string, MapConfig>;
}

/**
 * Loads and validates every config file against its Zod schema.
 * A config that fails validation throws and prevents server boot
 * (fail loudly, not silently — docs/10-configuration/01-config-system-overview.md).
 */
export function loadConfig(): NightfallConfig {
  const config: NightfallConfig = {
    classes: ClassesConfigSchema.parse(classesData),
    weapons: WeaponsConfigSchema.parse(weaponsData),
    movement: MovementConfigSchema.parse(movementData),
    match: MatchConfigSchema.parse(matchData),
    combat: CombatConfigSchema.parse(combatData),
    cosmetics: CosmeticsConfigSchema.parse(cosmeticsData),
    xp: XpConfigSchema.parse(xpData),
    bots: BotsConfigSchema.parse(botsData),
    graphics: GraphicsConfigSchema.parse(graphicsData),
    rollout: RolloutConfigSchema.parse(rolloutData),
    maps: {
      rustpoint: MapConfigSchema.parse(rustpointData),
      "fallen-sanctuary": MapConfigSchema.parse(fallenSanctuaryData),
      "emerald-park": MapConfigSchema.parse(emeraldParkData),
    },
  };
  validateCrossReferences(config);
  return config;
}

/**
 * Cross-file integrity checks that individual Zod parses cannot express.
 * A config that fails here also prevents server boot (fail loudly).
 */
function validateCrossReferences(config: NightfallConfig): void {
  // Record keys must match each entry's own id.
  for (const [key, cls] of Object.entries(config.classes)) {
    assertIdMatchesKey("class", key, cls.id);
  }
  for (const [key, weapon] of Object.entries(config.weapons)) {
    assertIdMatchesKey("weapon", key, weapon.id);
  }

  for (const [key, map] of Object.entries(config.maps)) {
    assertIdMatchesKey("map", key, map.id);
  }

  // Everything switched on in rollout.json must exist.
  for (const id of config.rollout.classIds) {
    if (!config.classes[id]) throw new Error(`Config integrity error: rollout enables missing class "${id}".`);
  }
  for (const id of config.rollout.mapIds) {
    if (!config.maps[id]) throw new Error(`Config integrity error: rollout enables missing map "${id}".`);
  }

  // Default outfits must point at real items, for every class that is switched on.
  const { heads, dyes, classDefaults } = config.cosmetics;
  for (const id of config.rollout.classIds) {
    const outfit = classDefaults[id];
    if (!outfit || !heads.some((h) => h.id === outfit.headId) || !dyes.some((d) => d.id === outfit.dyeId)) {
      throw new Error(`Config integrity error: class "${id}" has no valid default outfit.`);
    }
  }

  // Every class primary/secondary weapon must exist in the weapons config.
  for (const cls of Object.values(config.classes)) {
    assertWeaponExists(config, cls, cls.primaryWeapon, "primary");
    if (cls.secondaryWeapon !== null) {
      assertWeaponExists(config, cls, cls.secondaryWeapon, "secondary");
    }
  }
}

function assertIdMatchesKey(kind: string, key: string, id: string): void {
  if (key !== id) {
    throw new Error(
      `Config integrity error: ${kind} record key "${key}" does not match its id "${id}".`,
    );
  }
}

function assertWeaponExists(
  config: NightfallConfig,
  cls: ClassConfig,
  weaponId: string,
  slot: string,
): void {
  const weapon = config.weapons[weaponId];
  if (!weapon) {
    throw new Error(
      `Config integrity error: class "${cls.id}" references missing ${slot} weapon "${weaponId}".`,
    );
  }
  if (weapon.slot !== slot) {
    throw new Error(
      `Config integrity error: class "${cls.id}" ${slot} weapon "${weaponId}" has slot "${weapon.slot}".`,
    );
  }
}
