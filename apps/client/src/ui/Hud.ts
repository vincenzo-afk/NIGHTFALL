import type { SnapshotPlayer, VoteMapId, WeaponConfig } from "@nightfall/protocol";
import { magazineSize, spreadRadians, type Vec3 } from "@nightfall/shared";
import { config } from "../config";
import * as THREE from "three";
import { displayName, MODE_INFO, selfTeam, store, TEAM_COLOR, type GameState, type TeamId } from "../state/store";
import { el } from "./dom";
import { liveSettings } from "./controls";
import type { Marker } from "./objectiveText";

const MAP_PX = 168;
/** The minimap follows the 20 Hz snapshots, so redrawing it every frame is wasted work. */
const MAP_INTERVAL_MS = 50;

export interface HudActions {
  resume(): void;
  leave(): void;
  vote(mapId: VoteMapId): void;
}

const MARKER_COLOR: Record<Marker["color"], string> = {
  red: TEAM_COLOR.red.light, blue: TEAM_COLOR.blue.light, neutral: "#ffffff", contested: "#ffd84a",
};
/** Markers stay this far from the screen edge, in pixels. */
const MARKER_MARGIN = 44;

function standings(players: SnapshotPlayer[]): SnapshotPlayer[] {
  return [...players].sort((a, b) => b.score - a.score || b.kills - a.kills || b.assists - a.assists || a.deaths - b.deaths);
}

/** In-match DOM overlay, driven by the store plus a few per-frame hooks. */
export class Hud {
  readonly root = el("div", "hud");
  private readonly health = el("div", "health");
  private readonly healthFill = el("i");
  private readonly healthText = el("b");
  private readonly ammo = el("div", "ammo");
  private readonly timer = el("div", "timer");
  private readonly redScore = el("b", "red");
  private readonly blueScore = el("b", "blue");
  private readonly clock = el("span");
  private readonly goal = el("div", "goal");
  private readonly markers = new Map<string, { node: HTMLElement; label: HTMLElement; distance: HTMLElement }>();
  private lastMarkers: Marker[] = [];
  private readonly projected = new THREE.Vector3();
  private readonly table = el("div", "table");
  private readonly votes: { id: VoteMapId; button: HTMLButtonElement; count: HTMLElement }[];
  private readonly voteBox = el("div", "vote");
  private readonly nextMatch = el("p");
  private lastBoard = "";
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
  /** Map the minimap shows; null until the first match. */
  private mapId: string | null = null;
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
    this.timer.append(this.redScore, this.clock, this.blueScore);
    this.votes = config.rollout.mapIds.map((mapId, i) => {
      const id = mapId as VoteMapId;
      const count = el("span");
      const button = el("button", `map-card ${config.maps[id]!.theme}`, el("strong", "", `${i + 1}. ${config.maps[id]!.name}`), count);
      button.type = "button";
      button.addEventListener("click", () => actions.vote(id));
      return { id, button, count };
    });
    const quit = el("button", "", "Leave match");
    quit.addEventListener("click", actions.leave);
    this.voteBox.append(
      el("div", "row", el("h3", "", "Vote for the next map"), this.nextMatch, quit),
      el("div", "cards", ...this.votes.map((v) => v.button)),
    );
    this.board.append(this.table, this.voteBox);
    this.health.append(el("span", "bar", this.healthFill), this.healthText);
    this.root.append(
      this.scope, this.damage, this.crosshair, this.marker, this.numbers, this.minimap, this.timer, this.goal, this.net, this.code, this.feed,
      this.announcement, this.killed, this.health, this.ammo, this.board, this.pause,
    );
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
    for (const marker of this.lastMarkers) {
      const m = this.toMap(marker.position);
      ctx.strokeStyle = MARKER_COLOR[marker.color];
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(m.x, m.z, marker.id === "zone" ? 9 : 6, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const p of players) {
      if (p.id === selfId) continue;
      const m = this.toMap(p.position);
      ctx.fillStyle = p.team ? TEAM_COLOR[p.team].light : "#ff6a4d";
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

  /** Objective labels at their place on screen, pinned to the edge when out of view. */
  setMarkers(markers: Marker[], camera: THREE.PerspectiveCamera): void {
    this.lastMarkers = markers;
    for (const [id, { node }] of this.markers) if (!markers.some((m) => m.id === id)) node.hidden = true;
    for (const marker of markers) {
      let entry = this.markers.get(marker.id);
      if (!entry) {
        const label = el("b");
        const distance = el("span");
        entry = { node: el("div", "marker", label, distance), label, distance };
        this.markers.set(marker.id, entry);
        this.root.prepend(entry.node);
      }
      const { x, y, z } = marker.position;
      const p = this.projected.set(x, y, z);
      const meters = Math.round(p.distanceTo(camera.position));
      p.applyMatrix4(camera.matrixWorldInverse);
      const behind = p.z > 0;
      p.applyMatrix4(camera.projectionMatrix);
      // Behind the camera the projection flips, so push the marker out to the nearer edge.
      let sx = behind ? -Math.sign(p.x || 1) * 10 : p.x;
      let sy = behind ? -0.2 : p.y;
      sx = Math.max(-1, Math.min(1, sx));
      sy = Math.max(-1, Math.min(1, sy));
      const px = Math.max(MARKER_MARGIN, Math.min(innerWidth - MARKER_MARGIN, ((sx + 1) / 2) * innerWidth));
      const py = Math.max(110, Math.min(innerHeight - 110, ((1 - sy) / 2) * innerHeight));
      entry.node.hidden = false;
      entry.node.style.transform = `translate(${px.toFixed(0)}px, ${py.toFixed(0)}px) translate(-50%, -50%)`;
      // See-through near the crosshair, so a marker never hides an enemy.
      entry.node.classList.toggle("dim", Math.hypot(px - innerWidth / 2, py - innerHeight / 2) < 70);
      setText(entry.label, marker.label);
      setText(entry.distance, `${meters} m`);
      entry.node.style.setProperty("--c", MARKER_COLOR[marker.color]);
    }
  }

  /** One line under the clock that says what matters right now. */
  private goalText(s: GameState, own: TeamId | null): string {
    const mode = s.match?.mode ?? "ffa";
    if (s.status === "pregame") return `${MODE_INFO[mode].name}: ${MODE_INFO[mode].goal}`;
    if (s.status !== "live") return "";
    const zone = s.zones[0];
    if (zone) {
      const rotation = config.match.hardpointRotationSec;
      const moves = `moves in ${((s.timeRemainingSec - 1 + rotation) % rotation) + 1}`;
      if (zone.contested) return `Contested, ${moves}`;
      if (zone.capturingTeam === own) return `Capturing ${Math.round(zone.captureProgress * 100)}%`;
      if (zone.controllingTeam === null) return `Capture the zone, ${moves}`;
      return `${zone.controllingTeam === own ? "Your team holds" : "The enemy holds"} the zone, ${moves}`;
    }
    if (s.flags && (s.flags.redCarrierId === s.selfId || s.flags.blueCarrierId === s.selfId)) {
      const home = own === "red" ? s.flags.redAtHome : s.flags.blueAtHome;
      return home ? "Take the flag to your base" : "Your flag must be home before you can score";
    }
    return "";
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
    setText(this.clock, s.status === "live" ? clock : s.status === "pregame" ? `Starts in ${s.timeRemainingSec}` : "Match over");
    const own = selfTeam(s);
    this.timer.classList.toggle("teams", own !== null);
    if (own) {
      setText(this.redScore, String(s.scoreboard.red));
      setText(this.blueScore, String(s.scoreboard.blue));
      this.redScore.classList.toggle("own", own === "red");
      this.blueScore.classList.toggle("own", own === "blue");
    }
    setText(this.goal, this.goalText(s, own));
    if (s.match && s.match.mapId !== this.mapId) this.drawMapLayer(s.match.mapId);
    this.net.textContent = `${s.fps} fps · ${s.pingMs} ms`;
    this.code.textContent = s.roomCode ? `Room code ${s.roomCode}` : "";
    if (s.feed !== prev?.feed) {
      this.feed.replaceChildren(
        ...s.feed.map((f) =>
          el("li", f.mine ? "mine" : "", el("b", "", f.killer), ` ${f.weapon}${f.isHeadshot ? " (headshot)" : ""} `, el("b", "", f.victim))),
      );
    }
    setText(this.announcement, s.announcement ?? "");
    this.announcement.classList.toggle("good", s.announcementGood === true);
    this.announcement.classList.toggle("bad", s.announcementGood === false);
    this.killed.textContent = s.killedBy && s.status === "live" ? `Killed by ${s.killedBy}` : "";
    this.pause.hidden = s.playing || s.status === "postgame";
    this.voteBox.hidden = s.status !== "postgame";
    this.root.classList.toggle("is-touch", s.touch);
    this.crosshair.style.setProperty("--color", s.crosshairColor);
    const showBoard = s.scoreboardHeld || s.status === "postgame";
    this.board.hidden = !showBoard;
    const boardChanged = s.players !== prev?.players || s.scoreboardHeld !== prev.scoreboardHeld || s.status !== prev.status;
    if (showBoard && boardChanged) this.renderBoard(s);
    if (s.status !== "postgame") return;
    setText(this.nextMatch, `Next match in ${s.timeRemainingSec}`);
    for (const { id, button, count } of this.votes) {
      const n = s.votes?.[id] ?? 0;
      setText(count, n === 1 ? "1 vote" : `${n} votes`);
      button.setAttribute("aria-pressed", String(s.myVote === id));
    }
  }

  private renderBoard(s: GameState): void {
    const ranked = standings(s.players);
    const mode = s.match?.mode ?? "ffa";
    // The table is only rebuilt when a number in it changed.
    const key = JSON.stringify([s.status, s.scoreboard, mode, ranked.map((p) => [p.id, p.team, p.score, p.kills, p.deaths, p.assists, p.headshots])]);
    if (key === this.lastBoard) return;
    this.lastBoard = key;
    const cell = (tag: "td" | "th", values: (string | number)[]) => values.map((v) => el(tag, "", String(v)));
    const row = (p: SnapshotPlayer) =>
      el("tr", p.id === s.selfId ? "self" : "",
        ...cell("td", [
          `${displayName(p.id)}${p.isBot ? " [BOT]" : ""}`, config.classes[p.classId]!.name,
          p.score, p.kills, p.deaths, p.assists, p.headshots,
        ]));
    const teams = (["red", "blue"] as const).filter((t) => ranked.some((p) => p.team === t));
    const bodies = teams.length > 0
      ? teams.map((t) => {
          const name = el("th", "", `${TEAM_COLOR[t].name} team`);
          name.colSpan = 2;
          const score = el("th", "", String(s.scoreboard[t]));
          const rest = el("th");
          rest.colSpan = 4;
          return el("tbody", t, el("tr", "team", name, score, rest), ...ranked.filter((p) => p.team === t).map(row));
        })
      : [el("tbody", "", ...ranked.map(row))];
    this.table.replaceChildren(
      el("h2", "", s.status === "postgame" ? this.result(s, ranked) : MODE_INFO[mode].name),
      el("table", "", el("thead", "", el("tr", "", ...cell("th", ["Player", "Class", "Score", "Kills", "Deaths", "Assists", "Headshots"]))), ...bodies),
    );
  }

  private result(s: GameState, ranked: SnapshotPlayer[]): string {
    const own = selfTeam(s);
    if (own) {
      const { red, blue } = s.scoreboard;
      if (red === blue) return `Draw, ${red} all`;
      return (red > blue ? "red" : "blue") === own ? "Victory" : "Defeat";
    }
    const winner = ranked[0];
    return !winner || winner.id === s.selfId ? "Victory" : `${displayName(winner.id)} wins`;
  }

  private toMap(p: { x: number; z: number }) {
    const { min, max } = config.maps[this.mapId ?? config.rollout.mapIds[0]!]!.bounds;
    return { x: ((p.x - min.x) / (max.x - min.x)) * MAP_PX, z: ((p.z - min.z) / (max.z - min.z)) * MAP_PX };
  }

  private drawMapLayer(mapId: string): void {
    this.mapId = mapId;
    this.minimap.width = this.minimap.height = this.mapLayer.width = this.mapLayer.height = MAP_PX;
    const map = config.maps[mapId]!;
    const scale = MAP_PX / (map.bounds.max.x - map.bounds.min.x);
    const ctx = this.mapLayer.getContext("2d")!;
    for (const { kind, position, size } of map.blocks) {
      // Anything overhead is drawn faintly, because you can walk below it.
      ctx.fillStyle = position.y > 1 || kind === "stairs" ? "rgba(255,255,255,.14)" : kind === "hedge" || kind === "tree" ? "rgba(140,205,110,.5)" : "rgba(255,255,255,.42)";
      const c = this.toMap(position);
      ctx.fillRect(c.x - (size.x * scale) / 2, c.z - (size.z * scale) / 2, size.x * scale, size.z * scale);
    }
  }
}

/** Writes text only when it changed; the browser lays out again after every write. */
function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

function restart(node: HTMLElement): void {
  node.classList.remove("show");
  void node.offsetWidth; // restart the CSS animation
  node.classList.add("show");
}
