import * as THREE from "three";
import type { MapConfig, SnapshotMessage } from "@nightfall/protocol";
import { config } from "../config";
import { TEAM_COLOR, type TeamId } from "../state/store";

const CONTESTED = 0xffd84a;
const NEUTRAL = 0xffffff;
const RING_HEIGHT = 1.1;

/** Upright glowing band that fades out toward the top. */
function band(radius: number): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 32;
  const ctx = canvas.getContext("2d")!;
  const fade = ctx.createLinearGradient(0, 0, 0, 32);
  fade.addColorStop(0, "rgba(255,255,255,0)");
  fade.addColorStop(1, "rgba(255,255,255,.75)");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 1, 32);
  return new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, RING_HEIGHT, 40, 1, true).translate(0, RING_HEIGHT / 2, 0),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas), transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false,
    }),
  );
}

function flag(team: TeamId): THREE.Group {
  const { hex } = TEAM_COLOR[team];
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.03, 2.2, 6).translate(0, 1.1, 0),
    new THREE.MeshLambertMaterial({ color: 0xd8d4c8 }),
  );
  const cloth = new THREE.Mesh(
    new THREE.PlaneGeometry(0.95, 0.6, 8, 1).translate(0.5, 1.85, 0),
    new THREE.MeshLambertMaterial({ color: hex, emissive: hex, emissiveIntensity: 0.35, side: THREE.DoubleSide }),
  );
  cloth.name = "cloth";
  const group = new THREE.Group();
  group.add(pole, cloth);
  return group;
}

/** The hardpoint zone and both flags, drawn from the latest snapshot. */
export class Objectives {
  readonly root = new THREE.Group();
  private readonly zone = band(1);
  private readonly bases: Record<TeamId, ReturnType<typeof band>>;
  private readonly flags: Record<TeamId, THREE.Group> = { red: flag("red"), blue: flag("blue") };

  constructor() {
    const reach = config.match.flagReachMeters;
    this.bases = { red: band(reach), blue: band(reach) };
    for (const team of ["red", "blue"] as const) this.bases[team].material.color.setHex(TEAM_COLOR[team].hex);
    this.root.add(this.zone, this.bases.red, this.bases.blue, this.flags.red, this.flags.blue);
    this.root.visible = false;
  }

  /** `carrierPose` gives the smooth on-screen pose of a remote carrier; null hides the flag (our own back). */
  update(
    snapshot: Pick<SnapshotMessage, "hardpointZones" | "flags">,
    map: MapConfig,
    now: number,
    carrierPose: (id: string) => { position: THREE.Vector3; yaw: number } | null,
  ): void {
    this.root.visible = true;
    const zone = snapshot.hardpointZones[0];
    this.zone.visible = zone !== undefined;
    if (zone) {
      this.zone.position.set(zone.position.x, zone.position.y, zone.position.z);
      this.zone.scale.set(zone.radius, 1, zone.radius);
      const team = zone.controllingTeam;
      this.zone.material.color.setHex(zone.contested ? CONTESTED : team ? TEAM_COLOR[team].hex : NEUTRAL);
      this.zone.material.opacity = zone.contested ? 0.65 + Math.sin(now / 90) * 0.35 : 0.9;
    }
    const { flags } = snapshot;
    for (const team of ["red", "blue"] as const) {
      const model = this.flags[team];
      const home = map.objectives.flags[team];
      this.bases[team].visible = model.visible = flags !== null;
      if (!flags) continue;
      this.bases[team].position.set(home.x, home.y, home.z);
      const carrier = team === "red" ? flags.redCarrierId : flags.blueCarrierId;
      const at = team === "red" ? flags.redPosition : flags.bluePosition;
      model.rotation.set(0, 0, 0);
      model.position.set(at.x, at.y, at.z);
      if (carrier) {
        const pose = carrierPose(carrier);
        model.visible = pose !== null;
        if (pose) {
          // Strapped to the back, leaning away from the head.
          const { position: p, yaw } = pose;
          model.position.set(p.x + Math.sin(yaw) * 0.28, p.y + 0.55, p.z + Math.cos(yaw) * 0.28);
          model.rotation.set(0.25, yaw, 0, "YXZ");
        }
      }
      this.wave(model.getObjectByName("cloth") as THREE.Mesh, now);
    }
  }

  hide(): void {
    this.root.visible = false;
  }

  private wave(cloth: THREE.Mesh, now: number): void {
    const p = cloth.geometry.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      p.setZ(i, Math.sin(now / 180 + x * 6) * 0.07 * x);
    }
    p.needsUpdate = true;
  }
}
