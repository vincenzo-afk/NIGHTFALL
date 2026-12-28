import { BaseMode, type ScoreEvent } from "./GameMode";

/** Two teams; every kill counts for the killer's team. */
export class TeamDeathmatch extends BaseMode {
  readonly id = "tdm";
  readonly teams = true;

  override onScoreEvent(event: ScoreEvent): void {
    super.onScoreEvent(event);
    if (event.killer.team && event.killer.team !== event.victim.team) this.score[event.killer.team] += 1;
  }
}
