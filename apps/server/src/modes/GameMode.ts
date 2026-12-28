import type { NightfallConfig } from "@nightfall/config";
import type { FlagState, GameMode as GameModeId, HardpointZone, MapConfig, ObjectiveEvent } from "@nightfall/protocol";
import type { Vec3, WorldGeometry } from "@nightfall/shared";
import type { PlayerEntity, TeamId } from "../simulation/PlayerEntity";

export type ScoreEvent = { type: "kill"; killer: PlayerEntity; victim: PlayerEntity };

/** What a mode may know about the match it runs in. */
export interface ModeContext {
  config: NightfallConfig;
  map: MapConfig;
  world: WorldGeometry;
  /** Broadcasts an objective event right away. */
  emit(event: ObjectiveEvent): void;
}

/** Where a bot should head: any walkable spot within `radius` of `at`. */
export interface BotGoal {
  at: Vec3;
  radius: number;
  /** Keep moving there even while fighting. */
  urgent: boolean;
}

/** Rules plug-in for one match; MatchRoom knows nothing mode-specific. */
export interface GameMode {
  readonly id: GameModeId;
  readonly teams: boolean;
  onTick(players: Iterable<PlayerEntity>, dt: number): void;
  onPlayerJoin(player: PlayerEntity): void;
  onPlayerLeave(player: PlayerEntity): void;
  /** Called before the victim respawns. */
  onScoreEvent(event: ScoreEvent): void;
  /** True once the match should end before the timer runs out. */
  checkWinCondition(players: Iterable<PlayerEntity>): boolean;
  scoreboard(): { red: number; blue: number };
  hardpointZones(): HardpointZone[];
  flags(): FlagState | null;
  /** True when this player's death stops an enemy flag run. */
  isFlagCarrier(player: PlayerEntity): boolean;
  /** Null lets the bot roam. */
  botGoal(bot: PlayerEntity): BotGoal | null;
}

export const enemyOf = (team: TeamId): TeamId => (team === "red" ? "blue" : "red");

/** Defaults shared by every mode. */
export abstract class BaseMode implements GameMode {
  abstract readonly id: GameModeId;
  abstract readonly teams: boolean;
  protected readonly score = { red: 0, blue: 0 };

  constructor(protected readonly ctx: ModeContext) {}

  protected get limit(): number {
    return this.ctx.config.match.scoreLimits[this.id];
  }

  onTick(_players: Iterable<PlayerEntity>, _dt: number): void {}
  onPlayerJoin(_player: PlayerEntity): void {}
  onPlayerLeave(_player: PlayerEntity): void {}

  onScoreEvent({ killer, victim }: ScoreEvent): void {
    if (killer !== victim) killer.score += 1;
  }

  checkWinCondition(_players: Iterable<PlayerEntity>): boolean {
    const { red, blue } = this.scoreboard();
    return Math.max(red, blue) >= this.limit;
  }

  scoreboard() {
    // Points accrue in fractions of a tick, so forgive rounding just below a whole number.
    const whole = (v: number) => Math.floor(v + 1e-6);
    return { red: whole(this.score.red), blue: whole(this.score.blue) };
  }

  hardpointZones(): HardpointZone[] {
    return [];
  }

  flags(): FlagState | null {
    return null;
  }

  isFlagCarrier(_player: PlayerEntity): boolean {
    return false;
  }

  botGoal(_bot: PlayerEntity): BotGoal | null {
    return null;
  }
}
