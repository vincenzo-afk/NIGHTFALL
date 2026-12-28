import * as THREE from "three";
import type { EventMessage, LobbyMessage, SnapshotMessage } from "@nightfall/protocol";
import {
  applyLook, buildWorld, playerHeight, resolveCosmetics, tickDeltaSeconds, type WorldGeometry,
} from "@nightfall/shared";
import { AudioEngine } from "../audio/AudioEngine";
import { config } from "../config";
import { Effects } from "../entities/Effects";
import { RemotePlayer } from "../entities/RemotePlayer";
import { Viewmodel } from "../entities/Viewmodel";
import { Interpolation } from "../net/Interpolation";
import { NetClient } from "../net/NetClient";
import { Prediction } from "../net/Prediction";
import { characterLook } from "../procedural/characters";
import { weaponMesh } from "../procedural/weapons/weaponMeshes";
import { displayName, equipped, store } from "../state/store";
import type { Hud } from "../ui/Hud";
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
/** Menu character stands in the open north-west yard. */
const PREVIEW_AT = new THREE.Vector3(-12.6, 0, -13);

export type JoinTarget = { type: "quick" } | { type: "code"; code: string } | { type: "create" };

/** Wires network, prediction, entities, audio and rendering together. */
export class Game {
  private readonly map = config.maps[config.rollout.mapIds[0]!]!;
  private readonly world: WorldGeometry = buildWorld(this.map);
  private readonly scenes: SceneManager;
  private readonly input: InputManager;
  readonly touch: TouchControls;
  private readonly audio = new AudioEngine();
  private readonly effects: Effects;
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
    this.scenes.scene.add(this.effects.root);
    this.input = new InputManager(canvas);
    this.touch = new TouchControls(this.input, () => this.input.unlock());
    this.audio.setVolume(store.getState().volume);
    store.subscribe((s, prev) => {
      if (s.volume !== prev.volume) this.audio.setVolume(s.volume);
      const look = s.classId !== prev.classId || s.outfits !== prev.outfits || s.skins !== prev.skins;
      if (look && s.screen === "menu") this.showPreview();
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

  join(target: JoinTarget): void {
    if (store.getState().screen !== "menu") return;
    this.audio.unlock();
    store.setState({ screen: "connecting", error: null });
    const request = (code: string | null) => {
      const { classId, username } = store.getState();
      this.net?.lobby({
        kind: "join-room",
        payload: { roomId: null, code, classId, cosmetics: equipped(), ...(username.trim() && { username: username.trim() }) },
      });
    };
    this.net = new NetClient({
      open: (selfId) => {
        store.setState({ selfId });
        if (target.type === "create") {
          this.net?.lobby({
            kind: "create-room",
            payload: { name: "Private match", mode: "ffa", mapId: this.map.id, isPrivate: true, botDifficulty: store.getState().botDifficulty },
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
    store.setState({
      screen: "menu", error, selfId: null, roomCode: null, roster: [], players: [], feed: [],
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
    if (message.kind === "room-state") store.setState({ roster: message.payload.players });
    if (message.kind === "pong") store.setState({ pingMs: Math.round(performance.now() - message.payload.sentAtMs) });
    if (message.kind === "error") this.leave(message.payload.message);
  }

  private onSnapshot(snapshot: SnapshotMessage): void {
    const { selfId, status } = store.getState();
    this.interpolation.push(snapshot, performance.now());
    const self = snapshot.players.find((p) => p.id === selfId);
    if (!self) return;

    if (!this.prediction) this.enterMatch(self.classId, new Prediction(config.classes[self.classId]!, this.world, self));
    const prediction = this.prediction!;
    if (snapshot.status !== "live") prediction.clearPending();
    if (snapshot.status === "live" && status !== "live") prediction.respawn();
    prediction.reconcile(self);

    store.setState({
      status: snapshot.status,
      timeRemainingSec: snapshot.timeRemainingSec,
      players: snapshot.players,
      ...(snapshot.status === "pregame" && status !== "pregame" && { feed: [], announcement: null, killedBy: null }),
    });
  }

  private enterMatch(classId: string, prediction: Prediction): void {
    this.prediction = prediction;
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
        return;
      }
      case "death":
        if (event.payload.victimId === selfId) {
          this.prediction?.respawn();
          store.setState({ killedBy: displayName(event.payload.killerId) });
          clearTimeout(this.killedTimer);
          this.killedTimer = window.setTimeout(() => store.setState({ killedBy: null }), 2500);
        }
        return;
      case "medal":
        if (event.payload.playerId === selfId) {
          store.setState({ announcement: MEDALS[event.payload.medal] ?? null });
          clearTimeout(this.announceTimer);
          this.announceTimer = window.setTimeout(() => store.setState({ announcement: null }), 1800);
        }
        return;
    }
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
    const shot = prediction.apply(message);
    if (falling > 4 && prediction.physics.grounded) this.viewmodel?.land(falling);
    net.input(message);

    if (keys.melee) {
      this.viewmodel?.melee();
      this.audio.melee(null);
    }
    if (!wasReloading && prediction.weapon.state.reloadLeft > 0) this.audio.reload();
    if (shot) {
      this.viewmodel?.fire();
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
    } else {
      this.renderMenu(now, dt);
    }
    this.effects.update(dt);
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
    camera.position.set(
      p.previous.x + (to.x - p.previous.x) * a + p.error.x,
      p.previous.y + (to.y - p.previous.y) * a + p.error.y + this.eyeHeight,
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
    const { selfId, roster } = store.getState();
    const seen = new Set<string>();
    for (const p of this.interpolation.sample(now)) {
      if (p.id === selfId) continue;
      seen.add(p.id);
      let remote = this.remotes.get(p.id);
      if (!remote) {
        const outfit = roster.find((r) => r.id === p.id)?.cosmetics ?? resolveCosmetics(config.cosmetics, p.classId);
        remote = new RemotePlayer(p.classId, outfit, `${p.isBot ? "[BOT] " : ""}${displayName(p.id)}`);
        this.remotes.set(p.id, remote);
        this.scenes.scene.add(remote.root);
      }
      remote.update(p, dt);
      if (p.grounded && !p.crouching) this.footsteps(p.id, Math.hypot(p.velocity.x, p.velocity.z) * dt, p.position);
    }
    for (const id of this.remotes.keys()) if (!seen.has(id)) this.dropRemote(id);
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
    this.preview?.update({
      weaponId: config.classes[this.preview.classId]!.primaryWeapon, position: PREVIEW_AT, velocity: { x: 0, y: 0, z: 0 },
      yaw: Math.PI * 1.12 + Math.sin(now / 2600) * 0.35, pitch: 0, grounded: true, crouching: false,
    }, dt);
    this.scenes.setFov(38);
    // Offset the look target so the character sits right of the menu panel.
    camera.position.set(PREVIEW_AT.x, 1.35, PREVIEW_AT.z + 4.6);
    camera.lookAt(PREVIEW_AT.x - 0.95, 0.98, PREVIEW_AT.z);
  }

  private countFrame(now: number): void {
    this.frames++;
    if (now - this.fpsSince < 500) return;
    store.setState({ fps: Math.round((this.frames * 1000) / (now - this.fpsSince)) });
    this.frames = 0;
    this.fpsSince = now;
  }
}
