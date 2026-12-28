import { buildHumanoid, type CharacterLook, type CharacterRig } from "./humanoid";
import { phantom } from "./phantom";
import { sentinel } from "./sentinel";
import { vanguard } from "./vanguard";

const looks: Record<string, CharacterLook> = { sentinel, phantom, vanguard };

export type { CharacterRig };

export function characterLook(classId: string): CharacterLook {
  const look = looks[classId];
  if (!look) throw new Error(`No character model for class "${classId}"`);
  return look;
}

export function buildCharacter(classId: string): CharacterRig {
  return buildHumanoid(characterLook(classId));
}
