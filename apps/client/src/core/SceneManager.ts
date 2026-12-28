import * as THREE from "three";
import type { GraphicsQuality, MapConfig } from "@nightfall/protocol";
import { config } from "../config";
import { buildMap, buildSky, disposeMap, paintSky } from "../procedural/maps/buildMap";
import { THEMES } from "../procedural/maps/themes";
import { setDetailedMaterials } from "../procedural/materials";
import { store } from "../state/store";
import { ResolutionScaler } from "./ResolutionScaler";

/** Drawn in its own pass over the world, so the held weapon never sinks into walls. */
export const VIEWMODEL_LAYER = 1;

/** `?quality=low|medium` wins, then the saved setting, then a guess from the hardware. */
function pickQuality(): GraphicsQuality {
  const requested = new URLSearchParams(location.search).get("quality");
  if (requested === "low" || requested === "medium") return requested;
  const { quality } = store.getState();
  if (quality !== "auto") return quality;
  // Phones and tablets (touch as the main pointer) and low-memory devices get the light preset.
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (matchMedia("(pointer: coarse)").matches || (memory !== undefined && memory < 4)) return "low";
  return SOFTWARE ? "low" : "medium";
}

/** True when the browser draws on the processor because there is no usable GPU. */
const SOFTWARE = ((): boolean => {
  const gl = document.createElement("canvas").getContext("webgl2");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  const name = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return /swiftshader|llvmpipe|basic render|software/i.test(name);
})();

export class SceneManager {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(80, 1, 0.02, 100);
  readonly renderer: THREE.WebGLRenderer;
  readonly quality = pickQuality();
  readonly preset = config.graphics[this.quality];
  private readonly scaler: ResolutionScaler;
  private readonly sky: ReturnType<typeof buildSky>;
  private readonly ambient = new THREE.HemisphereLight();
  private readonly sun = new THREE.DirectionalLight();
  private level: THREE.Group | null = null;
  private readonly shadowIntervalMs: number;
  private shadowsAt = 0;
  hasViewmodel = false;

  constructor(canvas: HTMLCanvasElement, map: MapConfig) {
    const { preset } = this;
    setDetailedMaterials(preset.standardMaterials);
    this.camera.far = preset.drawDistance;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: preset.standardMaterials, powerPreference: "high-performance" });
    const max = Math.min(devicePixelRatio, preset.maxPixelRatio);
    const min = Math.min(preset.minPixelRatio, max);
    this.scaler = new ResolutionScaler({ max, min, targetFps: preset.targetFps }, SOFTWARE ? min : max);
    this.renderer.setPixelRatio(this.scaler.ratio);
    this.renderer.shadowMap.autoUpdate = false;
    this.shadowIntervalMs = 1000 / preset.shadowUpdatesPerSec;
    this.renderer.shadowMap.enabled = preset.shadowMapSize > 0;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;

    this.renderer.autoClear = false;
    if (preset.fog) this.scene.fog = new THREE.Fog(0, 35, preset.drawDistance);
    this.sky = buildSky(preset.drawDistance * 0.9);
    const { ambient, sun } = this;
    ambient.layers.enable(VIEWMODEL_LAYER);
    sun.layers.enable(VIEWMODEL_LAYER);
    sun.castShadow = preset.shadowMapSize > 0;
    sun.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
    Object.assign(sun.shadow.camera, { left: -46, right: 46, top: 46, bottom: -46, near: 1, far: 120 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.06;
    this.scene.add(this.sky, ambient, sun, this.camera);
    this.setMap(map);

    const resize = () => {
      this.renderer.setSize(innerWidth, innerHeight, false);
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
    };
    addEventListener("resize", resize);
    resize();
  }

  /** Swaps the level and its light; the previous one is freed. */
  setMap(map: MapConfig): void {
    if (this.level) disposeMap(this.level);
    const { sky, ambient, sun } = THEMES[map.theme];
    paintSky(this.sky, sky);
    this.scene.fog?.color.setHex(sky.horizon);
    this.renderer.setClearColor(sky.horizon);
    this.ambient.color.setHex(ambient.sky);
    this.ambient.groundColor.setHex(ambient.ground);
    this.ambient.intensity = ambient.intensity;
    this.sun.color.setHex(sun.color);
    this.sun.intensity = sun.intensity;
    this.sun.position.set(...sun.position);
    this.level = buildMap(map, this.preset.groundScatter);
    this.scene.add(this.level);
    // Nothing in the map moves, so skip rebuilding its matrices every frame.
    this.level.updateMatrixWorld(true);
    this.level.traverse((node) => (node.matrixAutoUpdate = node.matrixWorldAutoUpdate = false));
  }

  setFov(fov: number): void {
    if (Math.abs(this.camera.fov - fov) < 0.01) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  render(now: number, frameMs: number): void {
    if (this.scaler.frame(frameMs)) this.renderer.setPixelRatio(this.scaler.ratio);
    if (now - this.shadowsAt >= this.shadowIntervalMs) {
      this.shadowsAt = now;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.sky.position.copy(this.camera.position);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if (!this.hasViewmodel) return;
    this.renderer.clearDepth();
    this.camera.layers.set(VIEWMODEL_LAYER);
    this.renderer.render(this.scene, this.camera);
    this.camera.layers.set(0);
  }
}
