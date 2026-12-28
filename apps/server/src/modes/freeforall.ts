import type { PlayerEntity } from "../simulation/PlayerEntity";
import type { GameMode, ScoreEvent } from "./GameMode";

/** Every player for themselves; first to the score limit, or most kills at time. */
export class FreeForAll implements GameMode {
  constructor(private readonly scoreLimit: number) {}

  onTick(): void {}

  onPlayerJoin(): void {}

  onScoreEvent({ killer, victim }: ScoreEvent): void {
    if (killer !== victim) killer.score += 1;
  }

  checkWinCondition(players: Iterable<PlayerEntity>): boolean {
    for (const p of players) if (p.score >= this.scoreLimit) return true;
    return false;
  }
}
