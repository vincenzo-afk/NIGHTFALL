import type { HardpointZone } from "@nightfall/protocol";
import type { PlayerEntity, TeamId } from "../simulation/PlayerEntity";
import { BaseMode, type BotGoal } from "./GameMode";

/** How far above the zone's ground a player still counts as inside, meters. */
const ZONE_HEIGHT = 3;

/** One zone is live at a time; the team holding it alone earns points. */
export class Hardpoint extends BaseMode {
  readonly id = "hardpoint";
  readonly teams = true;
  private index = 0;
  private rotationLeft = this.ctx.config.match.hardpointRotationSec;
  private controlling: TeamId | null = null;
  private capturing: TeamId | null = null;
  private contested = false;
  private progress = 0;

  private get spots() {
    return this.ctx.map.objectives.hardpoints.slice(0, this.ctx.config.match.hardpointZonesPerMatch);
  }

  private get zone() {
    return this.spots[this.index % this.spots.length]!;
  }

  private inside(p: PlayerEntity): boolean {
    const { x, y, z } = p.physics.position;
    return Math.hypot(x - this.zone.x, z - this.zone.z) <= this.zone.radius && Math.abs(y - this.zone.y) < ZONE_HEIGHT;
  }

  override onTick(players: Iterable<PlayerEntity>, dt: number): void {
    const { match } = this.ctx.config;
    this.rotationLeft -= dt;
    if (this.rotationLeft <= 1e-9) {
      this.rotationLeft += match.hardpointRotationSec;
      this.index += 1;
      this.controlling = this.capturing = null;
      this.progress = 0;
      this.ctx.emit({ playerId: null, type: "hardpoint-move", team: null });
    }

    const present = { red: [] as PlayerEntity[], blue: [] as PlayerEntity[] };
    for (const p of players) if (p.team && p.health > 0 && this.inside(p)) present[p.team].push(p);
    this.contested = present.red.length > 0 && present.blue.length > 0;
    if (this.contested) return;
    const holder: TeamId | null = present.red.length > 0 ? "red" : present.blue.length > 0 ? "blue" : null;

    if (holder !== null && holder === this.controlling) {
      this.score[holder] += match.hardpointPointsPerSec * dt;
    }
    if (holder === null || holder === this.controlling) {
      this.capturing = null;
      this.progress = 0;
      return;
    }
    if (this.capturing !== holder) this.progress = 0;
    this.capturing = holder;
    this.progress += dt / match.hardpointCaptureSec;
    if (this.progress < 1 - 1e-9) return;
    this.controlling = holder;
    this.capturing = null;
    this.progress = 0;
    for (const p of present[holder]) p.score += match.objectiveScores.hardpointSecure;
    this.ctx.emit({ playerId: present[holder][0]!.id, type: "hardpoint-secure", team: holder });
  }

  override hardpointZones(): HardpointZone[] {
    const { x, y, z, radius } = this.zone;
    return [{
      index: this.index % this.spots.length,
      position: { x, y, z },
      radius,
      controllingTeam: this.controlling,
      capturingTeam: this.capturing,
      contested: this.contested,
      captureProgress: Math.min(1, this.progress),
    }];
  }

  override botGoal(): BotGoal {
    return { at: this.zone, radius: this.zone.radius * 0.8, urgent: false };
  }
}
