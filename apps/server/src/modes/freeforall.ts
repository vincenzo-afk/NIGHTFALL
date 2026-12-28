import type { PlayerEntity } from "../simulation/PlayerEntity";
import { BaseMode } from "./GameMode";

/** Every player for themselves; first to the score limit, or most kills at time. */
export class FreeForAll extends BaseMode {
  readonly id = "ffa";
  readonly teams = false;

  override checkWinCondition(players: Iterable<PlayerEntity>): boolean {
    for (const p of players) if (p.score >= this.limit) return true;
    return false;
  }
}
