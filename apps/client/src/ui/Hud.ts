import type { SnapshotPlayer, WeaponConfig } from "@nightfall/protocol";
import { magazineSize, spreadRadians, type Vec3 } from "@nightfall/shared";
import { config } from "../config";
import { displayName, store, type GameState } from "../state/store";
import { el } from "./dom";
import { liveSettings } from "./controls";

const MAP_PX = 168;
/** The minimap follows the 20 Hz snapshots, so redrawing it every frame is wasted work. */
const MAP_INTERVAL_MS = 50;

export interface HudActions {
  resume(): void;
  leave(): void;
}

function standings(players: SnapshotPlayer[]): SnapshotPlayer[] {
  return [...players].sort((a, b) => b.kills - a.kills || b.assists - a.assists || a.deaths - b.deaths);
}

/** In-match DOM overlay, driven by the store plus a few per-frame hooks. */
export class Hud {
  readonly root = el("div", "hud");
  private readonly health = el("div", "health");
  private readonly healthFill = el("i");
  private readonly healthText = el("b");
  private readonly ammo = el("div", "ammo");
  private readonly timer = el("div", "timer");
  private readonly net = el("div", "net");
  private readonly feed = el("ol", "feed");
  private readonly announcement = el("div", "announcement");
  private readonly killed = el("div", "killed");
  private readonly board = el("div", "scoreboard");
  private readonly pause = el("div", "pause");
  private readonly code = el("div", "room-code");
  private readonly crosshair = el("div", "crosshair", el("i"), el("i"), el("i"), el("i"));
  private readonly scope = el("div", "scope");
  private readonly marker = el("div", "hitmarker");
  private readonly numbers = el("div", "numbers");
  private mapDrawnAt = 0;
  private lastAmmo = "";
  private lastGap = "";
  private lastFade = "";
  private readonly damage = el("div", "damage");
  private readonly minimap = el("canvas", "minimap");
  private readonly mapLayer = document.createElement("canvas");

  constructor(actions: HudActions) {
    const resume = el("button", "primary", "Resume");
    resume.addEventListener("click", actions.resume);
    const leave = el("button", "", "Leave match");
    leave.addEventListener("click", actions.leave);
    this.pause.append(
      el("div", "panel", el("h2", "", "Paused"), resume, leave, ...liveSettings()),
    );
    this.health.append(el("span", "bar", this.healthFill), this.healthText);
    this.root.append(
      this.scope, this.damage, this.crosshair, this.marker, this.numbers, this.minimap, this.timer, this.net, this.code, this.feed,
      this.announcement, this.killed, this.health, this.ammo, this.board, this.pause,
    );
    this.drawMapLayer();
    store.subscribe((s, prev) => this.sync(s, prev));
    this.sync(store.getState(), null);
  }

  hitmarker(headshot: boolean): void {
    this.marker.classList.toggle("head", headshot);
    restart(this.marker);
  }

  /** Pops the damage dealt next to the crosshair. */
  damageNumber(amount: number, headshot: boolean): void {
    const node = el("b", headshot ? "head" : "", String(Math.round(amount)));
    node.style.left = `${24 + Math.random() * 26}px`;
    node.style.top = `${-34 + Math.random() * 24}px`;
    node.addEventListener("animationend", () => node.remove());
    if (this.numbers.childElementCount >= 12) this.numbers.firstElementChild!.remove();
    this.numbers.append(node);
  }

  /** `angle` is relative to the view: 0 = ahead, positive = left. */
  damageFrom(angle: number): void {
    this.damage.style.setProperty("--angle", `${-angle}rad`);
    restart(this.damage);
  }

  setAim(ads: number, scoped: boolean, weapon: WeaponConfig, crouching: boolean, fov: number): void {
    if (this.scope.hidden === scoped) this.scope.hidden = !scoped;
    const half = spreadRadians(weapon, config.combat, ads, crouching);
    const gap = 3 + (Math.tan(half) / Math.tan((fov * Math.PI) / 360)) * (innerHeight / 2);
    // Only touch the page when something changed; style writes cost layout time.
    const gapText = `${gap.toFixed(1)}px`;
    const fade = scoped ? "0" : (1 - ads * 0.6).toFixed(2);
    if (gapText !== this.lastGap) this.crosshair.style.setProperty("--gap", (this.lastGap = gapText));
    if (fade !== this.lastFade) this.crosshair.style.opacity = this.lastFade = fade;
  }

  frame(yaw: number, at: Vec3, now: number): void {
    if (now - this.mapDrawnAt < MAP_INTERVAL_MS) return;
    this.mapDrawnAt = now;
    const { players, selfId } = store.getState();
    const ctx = this.minimap.getContext("2d")!;
    const { x, z } = this.toMap(at);
    ctx.clearRect(0, 0, MAP_PX, MAP_PX);
    ctx.drawImage(this.mapLayer, 0, 0);
    ctx.fillStyle = "#ff6a4d";
    for (const p of players) {
      if (p.id === selfId) continue;
      const m = this.toMap(p.position);
      ctx.beginPath();
      ctx.arc(m.x, m.z, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(-yaw);
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(-4.5, 5);
    ctx.fill();
    ctx.restore();
  }

  private sync(s: GameState, prev: GameState | null): void {
    this.root.hidden = s.screen !== "playing";
    if (s.screen !== "playing") return;
    const self = s.players.find((p) => p.id === s.selfId);
    if (self && s.players !== prev?.players) {
      const max = config.classes[self.classId]!.hp;
      this.healthFill.style.width = `${(self.health / max) * 100}%`;
      this.health.classList.toggle("low", self.health < max * 0.3);
      this.healthText.textContent = `${self.health} / ${max}`;
      const weapon = config.weapons[self.weaponId]!;
      const ammo = `${self.ammoMag}|${self.ammoReserve}|${self.reloading}|${weapon.id}`;
      if (ammo !== this.lastAmmo) {
        this.lastAmmo = ammo;
        this.ammo.classList.toggle("low", self.ammoMag <= magazineSize(weapon) * 0.25);
        this.ammo.replaceChildren(
          el("b", "", String(self.ammoMag)), ` / ${self.ammoReserve}`,
          el("span", "", self.reloading ? "Reloading…" : weapon.name),
        );
      }
    }
    const clock = `${Math.floor(s.timeRemainingSec / 60)}:${String(s.timeRemainingSec % 60).padStart(2, "0")}`;
    this.timer.textContent = s.status === "live" ? clock : s.status === "pregame" ? `Starts in ${s.timeRemainingSec}` : "Match over";
    this.net.textContent = `${s.fps} fps · ${s.pingMs} ms`;
    this.code.textContent = s.roomCode ? `Room code ${s.roomCode}` : "";
    if (s.feed !== prev?.feed) {
      this.feed.replaceChildren(
        ...s.feed.map((f) =>
          el("li", f.mine ? "mine" : "", el("b", "", f.killer), ` ${f.weapon}${f.isHeadshot ? " (headshot)" : ""} `, el("b", "", f.victim))),
      );
    }
    this.announcement.textContent = s.announcement ?? "";
    this.killed.textContent = s.killedBy && s.status === "live" ? `Killed by ${s.killedBy}` : "";
    this.pause.hidden = s.playing;
    this.root.classList.toggle("is-touch", s.touch);
    this.crosshair.style.setProperty("--color", s.crosshairColor);
    const showBoard = s.scoreboardHeld || s.status === "postgame";
    this.board.hidden = !showBoard;
    const boardChanged = s.players !== prev?.players || s.scoreboardHeld !== prev.scoreboardHeld || s.status !== prev.status;
    if (showBoard && boardChanged) this.renderBoard(s);
  }

  private renderBoard(s: GameState): void {
    const ranked = standings(s.players);
    const cell = (tag: "td" | "th", values: (string | number)[]) => values.map((v) => el(tag, "", String(v)));
    const winner = ranked[0];
    const title =
      s.status !== "postgame" || !winner ? "Free for all"
        : winner.id === s.selfId ? "Victory" : `${displayName(winner.id)} wins`;
    this.board.replaceChildren(
      el("h2", "", title),
      el(
        "table",
        "",
        el("thead", "", el("tr", "", ...cell("th", ["Player", "Class", "Kills", "Deaths", "Assists", "Headshots"]))),
        el(
          "tbody",
          "",
          ...ranked.map((p) =>
            el("tr", p.id === s.selfId ? "self" : "",
              ...cell("td", [
                `${displayName(p.id)}${p.isBot ? " [BOT]" : ""}`, config.classes[p.classId]!.name,
                p.kills, p.deaths, p.assists, p.headshots,
              ]))),
        ),
      ),
      ...(s.status === "postgame" ? [el("p", "", `Next match in ${s.timeRemainingSec}`)] : []),
    );
  }

  private toMap(p: { x: number; z: number }) {
    const { min, max } = config.maps[config.rollout.mapIds[0]!]!.bounds;
    return { x: ((p.x - min.x) / (max.x - min.x)) * MAP_PX, z: ((p.z - min.z) / (max.z - min.z)) * MAP_PX };
  }

  private drawMapLayer(): void {
    this.minimap.width = this.minimap.height = this.mapLayer.width = this.mapLayer.height = MAP_PX;
    const map = config.maps[config.rollout.mapIds[0]!]!;
    const scale = MAP_PX / (map.bounds.max.x - map.bounds.min.x);
    const ctx = this.mapLayer.getContext("2d")!;
    for (const { kind, position, size } of map.blocks) {
      ctx.fillStyle = kind === "catwalk" ? "rgba(255,255,255,.18)" : "rgba(255,255,255,.42)";
      const c = this.toMap(position);
      ctx.fillRect(c.x - (size.x * scale) / 2, c.z - (size.z * scale) / 2, size.x * scale, size.z * scale);
    }
  }
}

function restart(node: HTMLElement): void {
  node.classList.remove("show");
  void node.offsetWidth; // restart the CSS animation
  node.classList.add("show");
}
