import { config } from "../../config";
import type { TeamId } from "../../state/store";
import { buildHumanoid, type CharacterLook, type CharacterRig } from "./humanoid";

export type { CharacterRig };

/** Shoulder/torso bulk per class, so silhouettes stay readable whatever the outfit. */
const BUILD: Record<string, number> = { sentinel: 1.04, phantom: 0.94, vanguard: 1.14 };

/** In team modes the vest shows the team; everything else stays the player's choice. */
const TEAM_VEST: Record<TeamId, number> = { red: 0xa8322a, blue: 0x2a5cad };

export function characterLook(
  classId: string, outfit: { headId: string; dyeId: string }, team: TeamId | null = null,
): CharacterLook {
  const build = BUILD[classId];
  const dye = config.cosmetics.dyes.find((d) => d.id === outfit.dyeId);
  if (!build || !dye) throw new Error(`No character model for "${classId}" in "${outfit.dyeId}"`);
  const hex = (color: string) => parseInt(color.slice(1), 16);
  return { headId: outfit.headId, cloth: hex(dye.cloth), vest: team ? TEAM_VEST[team] : hex(dye.vest), build };
}

export function buildCharacter(
  classId: string, outfit: { headId: string; dyeId: string }, team: TeamId | null = null,
): CharacterRig {
  return buildHumanoid(characterLook(classId, outfit, team));
}
