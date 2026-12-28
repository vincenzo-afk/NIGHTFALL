import type { PlayerEntity, TeamId } from "../simulation/PlayerEntity";

export const TEAMS = ["red", "blue"] as const;

export function countTeams(players: Iterable<PlayerEntity>): Record<TeamId, { humans: number; bots: number }> {
  const counts = { red: { humans: 0, bots: 0 }, blue: { humans: 0, bots: 0 } };
  for (const p of players) if (p.team) counts[p.team][p.isBot ? "bots" : "humans"] += 1;
  return counts;
}

/** The team a new human joins: fewest humans, then fewest players, then red. */
export function teamForHuman(players: Iterable<PlayerEntity>): TeamId {
  const { red, blue } = countTeams(players);
  const humans = red.humans - blue.humans;
  return (humans || red.humans + red.bots - blue.humans - blue.bots) > 0 ? "blue" : "red";
}

/**
 * Bots each team needs so both reach the same size: the fill target, or the
 * larger human side when that is bigger, never beyond the room's capacity.
 */
export function botsNeeded(humans: Record<TeamId, number>, fillTarget: number, maxPlayers: number): Record<TeamId, number> {
  const total = humans.red + humans.blue;
  if (total === 0) return { red: 0, blue: 0 };
  const size = Math.min(Math.max(Math.ceil(fillTarget / 2), humans.red, humans.blue), Math.floor(maxPlayers / 2));
  return { red: Math.max(0, size - humans.red), blue: Math.max(0, size - humans.blue) };
}
