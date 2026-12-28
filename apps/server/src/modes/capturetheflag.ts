import type { FlagState } from "@nightfall/protocol";
import { groundHeight, type Vec3 } from "@nightfall/shared";
import type { PlayerEntity, TeamId } from "../simulation/PlayerEntity";
import { BaseMode, enemyOf, type BotGoal, type ScoreEvent } from "./GameMode";

/** Bots on guard stay this close to their flag, meters. */
const GUARD_RADIUS = 7;

interface Flag {
  readonly team: TeamId;
  readonly home: Vec3;
  position: Vec3;
  carrier: PlayerEntity | null;
  /** Seconds until a dropped flag goes home; null while home or carried. */
  returnLeft: number | null;
}

/** Steal the enemy flag and bring it to your own, which must be at home. */
export class CaptureTheFlag extends BaseMode {
  readonly id = "ctf";
  readonly teams = true;
  private readonly flag: Record<TeamId, Flag> = { red: this.makeFlag("red"), blue: this.makeFlag("blue") };

  private makeFlag(team: TeamId): Flag {
    const home = this.ctx.map.objectives.flags[team];
    return { team, home, position: { ...home }, carrier: null, returnLeft: null };
  }

  private atHome(flag: Flag): boolean {
    return flag.carrier === null && flag.returnLeft === null;
  }

  private sendHome(flag: Flag): void {
    flag.position = { ...flag.home };
    flag.carrier = null;
    flag.returnLeft = null;
  }

  private drop(flag: Flag): void {
    const { config, world } = this.ctx;
    const player = flag.carrier!;
    const at = player.physics.position;
    flag.carrier = null;
    flag.position = { x: at.x, y: groundHeight(world, at, config.movement.playerRadius), z: at.z };
    flag.returnLeft = config.match.flagReturnSec;
    this.ctx.emit({ playerId: player.id, type: "flag-drop", team: player.team });
  }

  private reaches(player: PlayerEntity, at: Vec3): boolean {
    const p = player.physics.position;
    return Math.hypot(p.x - at.x, p.z - at.z) <= this.ctx.config.match.flagReachMeters && Math.abs(p.y - at.y) < 2;
  }

  override onTick(players: Iterable<PlayerEntity>, dt: number): void {
    const { flagCapture, flagReturn } = this.ctx.config.match.objectiveScores;
    for (const flag of Object.values(this.flag)) {
      if (flag.carrier) flag.position = { ...flag.carrier.physics.position };
      if (flag.returnLeft === null) continue;
      flag.returnLeft -= dt;
      if (flag.returnLeft > 0) continue;
      this.sendHome(flag);
      this.ctx.emit({ playerId: null, type: "flag-return", team: flag.team });
    }

    for (const player of players) {
      if (!player.team || player.health <= 0) continue;
      const own = this.flag[player.team];
      const enemy = this.flag[enemyOf(player.team)];
      if (own.returnLeft !== null && this.reaches(player, own.position)) {
        this.sendHome(own);
        player.score += flagReturn;
        this.ctx.emit({ playerId: player.id, type: "flag-return", team: player.team });
      }
      if (enemy.carrier === null && this.reaches(player, enemy.position)) {
        enemy.carrier = player;
        enemy.returnLeft = null;
        this.ctx.emit({ playerId: player.id, type: "flag-touch", team: player.team });
      }
      if (enemy.carrier === player && this.atHome(own) && this.reaches(player, own.home)) {
        this.sendHome(enemy);
        this.score[player.team] += 1;
        player.score += flagCapture;
        this.ctx.emit({ playerId: player.id, type: "flag-capture", team: player.team });
      }
    }
  }

  override onScoreEvent(event: ScoreEvent): void {
    super.onScoreEvent(event);
    this.onPlayerLeave(event.victim);
  }

  override onPlayerLeave(player: PlayerEntity): void {
    for (const flag of Object.values(this.flag)) if (flag.carrier === player) this.drop(flag);
  }

  override isFlagCarrier(player: PlayerEntity): boolean {
    return this.flag.red.carrier === player || this.flag.blue.carrier === player;
  }

  override flags(): FlagState {
    const { red, blue } = this.flag;
    return {
      redCarrierId: red.carrier?.id ?? null,
      blueCarrierId: blue.carrier?.id ?? null,
      redAtHome: this.atHome(red),
      blueAtHome: this.atHome(blue),
      redPosition: red.position,
      bluePosition: blue.position,
    };
  }

  override botGoal(bot: PlayerEntity): BotGoal | null {
    if (!bot.team) return null;
    const own = this.flag[bot.team];
    const enemy = this.flag[enemyOf(bot.team)];
    if (enemy.carrier === bot) return { at: own.home, radius: 0.5, urgent: true };
    // One bot in three guards; everyone else goes for the enemy flag.
    const guard = Number(bot.id.replace(/\D/g, "")) % 3 === 0;
    if (own.returnLeft !== null || (own.carrier && (guard || enemy.carrier))) {
      return { at: own.position, radius: 0.5, urgent: false };
    }
    if (guard) return { at: own.home, radius: GUARD_RADIUS, urgent: false };
    if (enemy.carrier) return { at: enemy.position, radius: 4, urgent: false };
    return { at: enemy.position, radius: 0.5, urgent: false };
  }
}
