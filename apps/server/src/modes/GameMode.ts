import type { PlayerEntity } from "../simulation/PlayerEntity";

export type ScoreEvent = { type: "kill"; killer: PlayerEntity; victim: PlayerEntity };

/** Rules plug-in for a match; MatchRoom knows nothing mode-specific. */
export interface GameMode {
  onTick(players: Iterable<PlayerEntity>, dt: number): void;
  onPlayerJoin(player: PlayerEntity): void;
  onScoreEvent(event: ScoreEvent): void;
  /** True once the match should end before the timer runs out. */
  checkWinCondition(players: Iterable<PlayerEntity>): boolean;
}
