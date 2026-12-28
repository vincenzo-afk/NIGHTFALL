import * as THREE from "three";
import type { DeathEvent, EventMessage, LobbyMessage, MapConfig, SnapshotMessage, VoteMapId } from "@nightfall/protocol";
import {
  applyLook, buildWorld, playerHeight, resolveCosmetics, tickDeltaSeconds, type WorldGeometry,
} from "@nightfall/shared";
import { AudioEngine } from "../audio/AudioEngine";
import { config } from "../config";
import { Effects } from "../entities/Effects";
import { Fallen } from "../entities/Fallen";
import { Objectives } from "../entities/Objectives";
import { RemotePlayer } from "../entities/RemotePlayer";
import { Viewmodel } from "../entities/Viewmodel";
import { Interpolation } from "../net/Interpolation";
import { NetClient } from "../net/NetClient";
import { Prediction } from "../net/Prediction";
import { characterLook } from "../procedural/characters";
import { weaponMesh } from "../procedural/weapons/weaponMeshes";
import { displayName, equipped, selfTeam, store, type TeamId } from "../state/store";
import type { Hud } from "../ui/Hud";
import { objectiveMarkers, objectiveNotice } from "../ui/objectiveText";
import { TouchControls } from "../ui/TouchControls";
import { GameLoop } from "./GameLoop";
import { InputManager } from "./InputManager";
import { SceneManager } from "./SceneManager";

/** Aiming without a scope narrows the chosen field of view by this factor. */
const ADS_FOV_SCALE = 0.81;
const DEG = Math.PI / 180;
const MEDALS: Record<string, string> = {
  "double-kill": "Double Kill", "triple-kill": "Triple Kill", rampage: "Rampage",
  dominating: "Dominating", headshot: "Headshot", "first-blood": "First Blood",
};
/** Stair steps are smoothed out of the view at this rate. */
const STEP_SMOOTHING = 14;

export type JoinTarget = { type: "quick" } | { type: "code"; code: string } | { type: "create" };

/** Wires network, prediction, entities, audio and rendering together. */
export class Game {
  private map: MapConfig = config.maps[store.getState().mapId]!;
  private world: WorldGeometry = buildWorld(this.map);
  private readonly scenes: SceneManager;
  private readonly input: InputManager;
  readonly touch: TouchControls;
  private readonly audio = new AudioEngine();
  private readonly effects: Effects;
  private readonly objectives = new Objectives();
  private readonly fallen: Fallen;
  private snapshot: SnapshotMessage | null = null;
  /** Height the view still has to catch up after a stair step. */
  private stepLag = 0;
  private readonly remotes = new Map<string, RemotePlayer>();
  private readonly strides = new Map<string, number>();
  private preview: RemotePlayer | null = null;

  private net: NetClient | null = null;
  private interpolation = new Interpolation();
  private prediction: Prediction | null = null;
  private viewmodel: Viewmodel | null = null;
  private seq = 0;
  private feedId = 0;
  private announceTimer = 0;
  private killedTimer = 0;
  private frames = 0;
  private fpsSince = performance.now();
  private eyeHeight = config.movement.standHeight * config.combat.eyeHeightRatio;
  private lastLook = { yaw: 0, pitch: 0 };
  private readonly scratch = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, private readonly hud: Hud) {
    this.scenes = new SceneManager(canvas, this.map);
    this.effects = new Effects(); // after SceneManager, which picks the material detail
    this.fallen = new Fallen(this.scenes.scene, this.scenes.preset.maxBodies);
    this.scenes.scene.add(this.effects.root, this.objectives.root);
    this.input = new InputManager(canvas);
    this.touch = new TouchControls(this.input, () => this.input.unlock());
    this.audio.setVolume(store.getState().volume);
    store.subscribe((s, prev) => {
      if (s.volume !== prev.volume) this.audio.setVolume(s.volume);
      if (s.mapId !== prev.mapId && s.screen === "menu") this.loadMap(s.mapId);
      const look = s.classId !== prev.classId || s.outfits !== prev.outfits || s.skins !== prev.skins;
      if (look && s.screen === "menu") this.showPreview();
    });
    // While voting the number keys pick a map, so the mouse can stay captured.
    window.addEventListener("keydown", (e) => {
      const pick = config.rollout.mapIds[Number(/^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1] ?? 0) - 1];
      if (pick && store.getState().votes) this.vote(pick as VoteMapId);
    });
    this.showPreview();
    new GameLoop(tickDeltaSeconds(config.movement), () => this.update(), (a, dt, now) => this.render(a, dt, now)).start();
    this.warmUp();
  }

  /** Builds every weapon while the menu is open, one per pause, so nothing stalls mid-match. */
  private warmUp(): void {
    const { classIds } = config.rollout;
    const ids = new Set(classIds.flatMap((id) => [config.classes[id]!.primaryWeapon, config.classes[id]!.secondaryWeapon]));
    const queue = [...ids].filter((id) => id !== null);
    const next = () => {
      const id = queue.shift();
      if (!id) return;
      weaponMesh(id, "default");
      setTimeout(next, 50);
    };
    setTimeout(next, 300);
  }

  vote(mapId: VoteMapId): void {
    const { roomId, votes } = store.getState();
    if (!roomId || !votes) return;
    store.setState({ myVote: mapId });
    this.net?.lobby({ kind: "map-vote", payload: { roomId, mapId } });
  }

  private loadMap(id: string): void {
    if (id === this.map.id) return;
    this.map = config.maps[id]!;
    this.world = buildWorld(this.map);
    this.scenes.setMap(this.map);
    this.fallen.clear();
    this.interpolation = new Interpolation();
    this.prediction = null; // rebuilt in the new world by the next snapshot
    this.snapshot = null;
  }

  join(target: JoinTarget): void {
    if (store.getState().screen !== "menu") return;
    this.audio.unlock();
    store.setState({ screen: "connecting", error: null });
    const request = (code: string | null) => {
      const { classId, username, mode } = store.getState();
      this.net?.lobby({
        kind: "join-room",
        payload: { roomId: null, code, mode, classId, cosmetics: equipped(), ...(username.trim() && { username: username.trim() }) },
      });
    };
    this.net = new NetClient({
      open: (selfId) => {
        store.setState({ selfId });
        if (target.type === "create") {
          const { mode, mapId, botDifficulty } = store.getState();
          this.net?.lobby({
            kind: "create-room",
            payload: { name: "Private match", mode, mapId, isPrivate: true, botDifficulty },
          });
        } else {
          request(target.type === "code" ? target.code : null);
        }
      },
      close: (reason) => this.leave(reason),
      snapshot: (m) => this.onSnapshot(m),
      event: (m) => this.onEvent(m),
      lobby: (m) => {
        if (m.kind === "room-created") {
          store.setState({ roomCode: m.payload.code });
          request(m.payload.code);
        } else {
          this.onLobby(m);
        }
      },
    });
  }

  leave(error: string | null = null): void {
    this.net?.dispose();
    this.net = null;
    this.input.unlock();
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    for (const id of [...this.remotes.keys()]) this.dropRemote(id);
    this.viewmodel?.root.removeFromParent();
    this.viewmodel = null;
    this.prediction = null;
    this.interpolation = new Interpolation();
    this.snapshot = null;
    this.objectives.hide();
    this.fallen.clear();
    store.setState({
      screen: "menu", error, selfId: null, roomId: null, roomCode: null, match: null, votes: null, myVote: null,
      zones: [], flags: null, scoreboard: { red: 0, blue: 0 }, roster: [], players: [], feed: [],
      status: "pregame", announcement: null, killedBy: null, aiming: false,
    });
    this.showPreview();
  }

  resume(): void {
    this.audio.unlock();
    this.input.lock();
  }

  // --- network ---

  private onLobby(message: LobbyMessage): void {
    if (message.kind === "room-state") {
      const { roomId, mode, mapId, players } = message.payload;
      this.loadMap(mapId);
      store.setState({ roster: players, roomId, match: { mode, mapId } });
    }
    if (message.kind === "map-vote-tally") store.setState({ votes: message.payload.counts });
    if (message.kind === "map-vote-result") store.setState({ votes: null, myVote: null });
    if (message.kind === "pong") store.setState({ pingMs: Math.round(performance.now() - message.payload.sentAtMs) });
    if (message.kind === "error") this.leave(message.payload.message);
  }

  private onSnapshot(snapshot: SnapshotMessage): void {
    const { selfId, status } = store.getState();
    this.interpolation.push(snapshot, performance.now());
    const self = snapshot.players.find((p) => p.id === selfId);
    if (!self) return;

    this.snapshot = snapshot;
    if (!this.prediction) this.enterMatch(self.classId, new Prediction(config.classes[self.classId]!, this.world, self));
    const prediction = this.prediction!;
    prediction.neighbours = snapshot.players.filter((p) => p !== self && p.alive).map((p) => p.position);
    if (snapshot.status !== "live") prediction.clearPending();
    if (snapshot.status === "live" && status !== "live") prediction.respawn();
    prediction.reconcile(self);

    store.setState({
      status: snapshot.status,
      timeRemainingSec: snapshot.timeRemainingSec,
      players: snapshot.players,
      scoreboard: snapshot.scoreboard,
      zones: snapshot.hardpointZones,
      flags: snapshot.flags,
      ...(snapshot.status === "pregame" && status !== "pregame" && { feed: [], announcement: null, killedBy: null }),
    });
  }

  private enterMatch(classId: string, prediction: Prediction): void {
    this.prediction = prediction;
    if (this.viewmodel) return; // next map of the same room
    this.preview?.dispose();
    this.preview = null;
    this.viewmodel = new Viewmodel(characterLook(classId, equipped()).cloth, equipped());
    this.scenes.camera.add(this.viewmodel.root);
    store.setState({ screen: "playing" });
    this.input.lock();
  }

  private onEvent(event: EventMessage): void {
    const { selfId } = store.getState();
    switch (event.kind) {
      case "shot": {
        const { shooterId, weaponId, melee, origin, impacts } = event.payload;
        const mine = shooterId === selfId;
        const remote = this.remotes.get(shooterId);
        if (!mine) {
          if (melee) this.audio.melee(origin);
          else this.audio.gunshot(weaponId, origin);
        }
        const muzzle = mine ? this.viewmodel?.muzzle(this.scratch) : remote?.muzzle(this.scratch);
        if (impacts.length > 0) this.effects.shot(muzzle ?? this.scratch.copy(origin), impacts);
        return;
      }
      case "damage": {
        const { attackerId, targetId, isHeadshot } = event.payload;
        if (attackerId === selfId) {
          this.hud.hitmarker(isHeadshot);
          if (store.getState().damageNumbers) this.hud.damageNumber(event.payload.damage, isHeadshot);
          this.audio.hit(isHeadshot);
        } else if (targetId === selfId && this.prediction) {
          const from = store.getState().players.find((p) => p.id === attackerId)?.position;
          const at = this.prediction.physics.position;
          if (from) this.hud.damageFrom(Math.atan2(-(from.x - at.x), -(from.z - at.z)) - this.prediction.look.yaw);
          this.audio.hurt();
        }
        return;
      }
      case "kill": {
        const { killerId, victimId, weaponId, isHeadshot } = event.payload;
        const entry = {
          id: ++this.feedId, killer: displayName(killerId), victim: displayName(victimId),
          weapon: config.weapons[weaponId]?.name ?? weaponId, isHeadshot,
          mine: killerId === selfId || victimId === selfId,
        };
        store.setState((s) => ({ feed: [...s.feed, entry].slice(-5) }));
        setTimeout(() => store.setState((s) => ({ feed: s.feed.filter((f) => f.id !== entry.id) })), 6000);
        if (killerId === selfId) this.audio.kill();
        if (event.payload.flagCarrierKill && killerId === selfId) this.announce("You stopped the flag carrier!");
        return;
      }
      case "death":
        this.leaveBody(event.payload);
        if (event.payload.victimId === selfId) {
          this.prediction?.respawn();
          store.setState({ killedBy: displayName(event.payload.killerId) });
          clearTimeout(this.killedTimer);
          this.killedTimer = window.setTimeout(() => store.setState({ killedBy: null }), 2500);
        }
        return;
      case "medal":
        if (event.payload.playerId === selfId) {
          this.announce(MEDALS[event.payload.medal] ?? null);
        }
        return;
      case "objective": {
        const { text, good } = objectiveNotice(event.payload, selfId, selfTeam(), displayName);
        this.announce(text, good);
        this.audio.notice(good);
        return;
      }
    }
  }

  private announce(announcement: string | null, good: boolean | null = null): void {
    store.setState({ announcement, announcementGood: good });
    clearTimeout(this.announceTimer);
    this.announceTimer = window.setTimeout(() => store.setState({ announcement: null }), 2000);
  }

  /** Respawning is instant, so the body that falls over is a stand-in. */
  private leaveBody({ victimId, position }: DeathEvent): void {
    const last = store.getState().players.find((p) => p.id === victimId);
    if (!last) return;
    const body = new RemotePlayer(last.classId, this.outfitOf(victimId, last.classId), null, false, last.team);
    this.fallen.add(body, last, position, this.world);
  }

  private outfitOf(id: string, classId: string) {
    return store.getState().roster.find((r) => r.id === id)?.cosmetics ?? resolveCosmetics(config.cosmetics, classId);
  }

  // --- fixed 20 Hz update ---

  private update(): void {
    const { prediction, net } = this;
    if (!prediction || !net || store.getState().status !== "live") return;
    const { keys, look } = this.input.sample(prediction.slot, prediction.weaponCount);
    const message = {
      seq: ++this.seq,
      timestampMs: Math.round(this.interpolation.renderTime(performance.now())),
      keys,
      look,
    };
    const wasReloading = prediction.weapon.state.reloadLeft > 0;
    const falling = prediction.physics.grounded ? 0 : -prediction.physics.velocity.y;
    const wasGrounded = prediction.physics.grounded;
    const shot = prediction.apply(message);
    const rise = prediction.physics.position.y - prediction.previous.y;
    if (wasGrounded && prediction.physics.grounded && rise !== 0) {
      // A stair step moves the feet at once; the view glides after them.
      this.stepLag -= rise;
      prediction.previous = { ...prediction.previous, y: prediction.physics.position.y };
    }
    if (falling > 4 && prediction.physics.grounded) this.viewmodel?.land(falling);
    net.input(message);

    if (keys.melee) {
      this.viewmodel?.melee();
      this.audio.melee(null);
    }
    if (!wasReloading && prediction.weapon.state.reloadLeft > 0) this.audio.reload();
    if (shot) {
      this.viewmodel?.fire();
      const { yaw } = prediction.look;
      const { camera } = this.scenes;
      const chamber = this.scratch.set(0.16, -0.12, -0.35).applyQuaternion(camera.quaternion).add(camera.position);
      this.effects.casing(chamber, yaw, this.world);
      this.audio.gunshot(prediction.weapon.config.id, null);
      // Recoil moves the real aim, so it travels to the server as look input.
      const { recoilScale } = config.combat;
      this.input.pendingLook.pitch += shot.v * DEG * recoilScale;
      this.input.pendingLook.yaw -= shot.h * DEG * recoilScale;
    }
  }

  // --- render ---

  private render(alpha: number, dt: number, now: number): void {
    this.countFrame(now);
    const { prediction } = this;
    if (prediction && this.viewmodel) {
      this.renderSelf(prediction, this.viewmodel, alpha, dt, now);
      this.renderRemotes(now, dt);
    } else if (!this.viewmodel) {
      this.renderMenu(now, dt);
    }
    this.effects.update(dt);
    this.fallen.update(dt, this.world);
    this.renderObjectives(now);
    this.scenes.hasViewmodel = this.viewmodel !== null;
    this.scenes.render(now, dt * 1000);
  }

  private renderSelf(p: Prediction, viewmodel: Viewmodel, alpha: number, dt: number, now: number): void {
    const { camera } = this.scenes;
    p.decayError(dt);
    const live = store.getState().status === "live";
    const a = live ? alpha : 1;
    const to = p.physics.position;
    const targetEye = playerHeight(config.movement, p.physics.crouching) * config.combat.eyeHeightRatio;
    this.eyeHeight += (targetEye - this.eyeHeight) * Math.min(1, dt * 16);
    this.stepLag *= Math.exp(-dt * STEP_SMOOTHING);
    camera.position.set(
      p.previous.x + (to.x - p.previous.x) * a + p.error.x,
      p.previous.y + (to.y - p.previous.y) * a + p.error.y + this.stepLag + this.eyeHeight,
      p.previous.z + (to.z - p.previous.z) * a + p.error.z,
    );
    const look = applyLook(p.look, this.input.pendingLook);
    const turn = { yaw: this.lastLook.yaw - look.yaw, pitch: this.lastLook.pitch - look.pitch };
    this.lastLook = look;
    camera.rotation.set(look.pitch, look.yaw, 0, "YXZ");

    const { config: weapon, state } = p.weapon;
    const ads = state.adsProgress;
    const { fov } = store.getState();
    const zoomFov = weapon.scopeZoom
      ? (2 * Math.atan(Math.tan((fov * DEG) / 2) / weapon.scopeZoom)) / DEG
      : fov * ADS_FOV_SCALE;
    this.scenes.setFov(THREE.MathUtils.damp(camera.fov, fov + (zoomFov - fov) * ads, 22, dt));
    this.input.zoomScale = camera.fov / fov;
    const scoped = weapon.scopeZoom !== null && ads > 0.7;
    this.hud.setAim(ads, scoped, weapon, p.physics.crouching, camera.fov);

    const speed = Math.hypot(p.physics.velocity.x, p.physics.velocity.z);
    viewmodel.setWeapon(weapon);
    viewmodel.update(dt, { ads, speed: live ? speed : 0, grounded: p.physics.grounded, reload: state.reloadLeft, scoped, turn });
    this.audio.listener(camera.position, look.yaw);
    if (live && p.physics.grounded && !p.physics.crouching) this.footsteps("self", speed * dt, null);
    this.hud.frame(look.yaw, camera.position, now);
  }

  private renderRemotes(now: number, dt: number): void {
    const { selfId } = store.getState();
    const { camera, preset } = this.scenes;
    const own = selfTeam();
    // Zooming in brings players closer, so they need their detail back.
    const zoom = camera.fov / store.getState().fov;
    const seen = new Set<string>();
    for (const p of this.interpolation.sample(now)) {
      if (p.id === selfId) continue;
      seen.add(p.id);
      let remote = this.remotes.get(p.id);
      if (remote && remote.team !== p.team) {
        this.dropRemote(p.id);
        remote = undefined;
      }
      if (!remote) {
        const label = `${p.isBot ? "[BOT] " : ""}${displayName(p.id)}`;
        remote = new RemotePlayer(p.classId, this.outfitOf(p.id, p.classId), label, false, p.team, p.team !== null && p.team === own);
        this.remotes.set(p.id, remote);
        this.scenes.scene.add(remote.root);
      }
      remote.update(p, dt);
      remote.setFar(remote.root.position.distanceTo(camera.position) * zoom > preset.characterDetailDistance);
      if (p.grounded && !p.crouching) this.footsteps(p.id, Math.hypot(p.velocity.x, p.velocity.z) * dt, p.position);
    }
    for (const id of this.remotes.keys()) if (!seen.has(id)) this.dropRemote(id);
  }

  private renderObjectives(now: number): void {
    if (!this.snapshot || !this.prediction) return;
    const { selfId } = store.getState();
    this.objectives.update(this.snapshot, this.map, now, (id) => {
      const root = this.remotes.get(id)?.root;
      return root && id !== selfId ? { position: root.position, yaw: root.rotation.y } : null;
    });
    const { hardpointZones, flags } = this.snapshot;
    const markers = objectiveMarkers(hardpointZones[0], flags, selfId, selfTeam(), this.map.objectives.flags as Record<TeamId, { x: number; y: number; z: number }>);
    this.hud.setMarkers(markers, this.scenes.camera);
  }

  private footsteps(id: string, moved: number, at: { x: number; y: number; z: number } | null): void {
    const stride = (this.strides.get(id) ?? 0) + moved;
    if (stride > 2.4) this.audio.footstep(at);
    this.strides.set(id, stride % 2.4);
  }

  private dropRemote(id: string): void {
    this.remotes.get(id)?.dispose();
    this.remotes.delete(id);
    this.strides.delete(id);
  }

  private showPreview(): void {
    const { classId } = store.getState();
    this.preview?.dispose();
    this.preview = new RemotePlayer(classId, equipped(), null, true);
    this.scenes.scene.add(this.preview.root);
  }

  private renderMenu(now: number, dt: number): void {
    const { camera } = this.scenes;
    const { x, z } = this.map.showcase;
    this.preview?.update({
      weaponId: config.classes[this.preview.classId]!.primaryWeapon, position: this.map.showcase, velocity: { x: 0, y: 0, z: 0 },
      yaw: Math.PI * 1.12 + Math.sin(now / 2600) * 0.35, pitch: 0, grounded: true, crouching: false,
    }, dt);
    this.scenes.setFov(38);
    // Offset the look target so the character sits right of the menu panel.
    camera.position.set(x, 1.35, z + 4.6);
    camera.lookAt(x - 0.95, 0.98, z);
  }

  private countFrame(now: number): void {
    this.frames++;
    if (now - this.fpsSince < 500) return;
    store.setState({ fps: Math.round((this.frames * 1000) / (now - this.fpsSince)) });
    this.frames = 0;
    this.fpsSince = now;
  }
}
