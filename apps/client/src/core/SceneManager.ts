import * as THREE from "three";
import type { GraphicsQuality, MapConfig } from "@nightfall/protocol";
import { config } from "../config";
import { buildMap } from "../procedural/maps/buildMap";
import { setDetailedMaterials } from "../procedural/materials";
import { store } from "../state/store";
import { ResolutionScaler } from "./ResolutionScaler";

const HAZE = 0xd9b68c;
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
  private readonly scaler: ResolutionScaler;
  private readonly shadowIntervalMs: number;
  private shadowsAt = 0;
  hasViewmodel = false;

  constructor(canvas: HTMLCanvasElement, map: MapConfig) {
    const preset = config.graphics[this.quality];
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

    this.renderer.setClearColor(HAZE);
    this.renderer.autoClear = false;
    if (preset.fog) this.scene.fog = new THREE.Fog(HAZE, 35, preset.drawDistance);
    const sky = new THREE.HemisphereLight(0xcfe0f5, 0x8a6a48, 1.5);
    sky.layers.enable(VIEWMODEL_LAYER);
    this.scene.add(sky);

    const sun = new THREE.DirectionalLight(0xffe2b8, 3.2);
    sun.layers.enable(VIEWMODEL_LAYER);
    sun.position.set(28, 42, 18);
    sun.castShadow = preset.shadowMapSize > 0;
    sun.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
    Object.assign(sun.shadow.camera, { left: -44, right: 44, top: 44, bottom: -44, near: 1, far: 110 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.06;
    const level = buildMap(map);
    this.scene.add(sun, level, this.camera);
    // Nothing in the map moves, so skip rebuilding its matrices every frame.
    level.updateMatrixWorld(true);
    level.traverse((node) => (node.matrixAutoUpdate = node.matrixWorldAutoUpdate = false));

    const resize = () => {
      this.renderer.setSize(innerWidth, innerHeight, false);
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
    };
    addEventListener("resize", resize);
    resize();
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
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if (!this.hasViewmodel) return;
    this.renderer.clearDepth();
    this.camera.layers.set(VIEWMODEL_LAYER);
    this.renderer.render(this.scene, this.camera);
    this.camera.layers.set(0);
  }
}
