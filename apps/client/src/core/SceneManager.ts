import * as THREE from "three";
import type { GraphicsQuality, MapConfig } from "@nightfall/protocol";
import { config } from "../config";
import { buildMap } from "../procedural/maps/buildMap";
import { setDetailedMaterials } from "../procedural/materials";

const HAZE = 0xd9b68c;

/** `?quality=low|medium` wins; otherwise Low only when there is no real GPU. */
function pickQuality(): GraphicsQuality {
  const requested = new URLSearchParams(location.search).get("quality");
  if (requested === "low" || requested === "medium") return requested;
  // Phones and tablets (touch as the main pointer) and low-memory devices get the light preset.
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (matchMedia("(pointer: coarse)").matches || (memory !== undefined && memory < 4)) return "low";
  const gl = document.createElement("canvas").getContext("webgl2");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  const name = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return /swiftshader|llvmpipe|basic render|software/i.test(name) ? "low" : "medium";
}

export class SceneManager {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(80, 1, 0.02, 100);
  readonly renderer: THREE.WebGLRenderer;

  constructor(canvas: HTMLCanvasElement, map: MapConfig) {
    const preset = config.graphics[pickQuality()];
    setDetailedMaterials(preset.standardMaterials);
    this.camera.far = preset.drawDistance;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: preset.standardMaterials, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, preset.maxPixelRatio));
    this.renderer.shadowMap.enabled = preset.shadowMapSize > 0;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;

    this.scene.background = new THREE.Color(HAZE);
    if (preset.fog) this.scene.fog = new THREE.Fog(HAZE, 35, preset.drawDistance);
    this.scene.add(new THREE.HemisphereLight(0xcfe0f5, 0x8a6a48, 1.5));

    const sun = new THREE.DirectionalLight(0xffe2b8, 3.2);
    sun.position.set(28, 42, 18);
    sun.castShadow = preset.shadowMapSize > 0;
    sun.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
    Object.assign(sun.shadow.camera, { left: -44, right: 44, top: 44, bottom: -44, near: 1, far: 110 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.06;
    this.scene.add(sun, buildMap(map), this.camera);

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

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
