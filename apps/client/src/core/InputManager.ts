import type { InputKeys } from "@nightfall/protocol";
import { sanitizeKeys, type Look } from "@nightfall/shared";
import { store } from "../state/store";

const RADIANS_PER_PIXEL = 0.0022;

/** Keyboard/mouse capture. Taps shorter than a tick are latched so none are lost. */
export class InputManager {
  /** Look movement since the last fixed tick; already visible on the camera. */
  readonly pendingLook: Look = { yaw: 0, pitch: 0 };
  private readonly held = new Set<string>();
  private readonly tapped = new Set<string>();
  private wheel = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    document.addEventListener("pointerlockchange", () => {
      const locked = document.pointerLockElement === canvas;
      if (!locked) this.release();
      store.setState({ pointerLocked: locked });
    });
    window.addEventListener("blur", () => this.release());
    window.addEventListener("keydown", (e) => {
      if (!this.locked) return;
      e.preventDefault();
      if (e.code === "Tab") store.setState({ scoreboardHeld: true });
      if (!e.repeat) this.press(e.code);
    });
    window.addEventListener("keyup", (e) => {
      if (e.code === "Tab") store.setState({ scoreboardHeld: false });
      this.held.delete(e.code);
    });
    canvas.addEventListener("mousedown", (e) => {
      if (this.locked) this.press(`Mouse${e.button}`);
      else this.lock();
    });
    window.addEventListener("mouseup", (e) => this.held.delete(`Mouse${e.button}`));
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("wheel", () => (this.wheel = this.locked), { passive: true });
    document.addEventListener("mousemove", (e) => {
      if (!this.locked) return;
      const scale = RADIANS_PER_PIXEL * store.getState().sensitivity * this.zoomScale;
      this.pendingLook.yaw -= e.movementX * scale;
      this.pendingLook.pitch -= e.movementY * scale;
    });
  }

  /** Lowers sensitivity while scoped. */
  zoomScale = 1;

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  lock(): void {
    if (store.getState().screen !== "playing") return;
    // Rejects if the user pressed Esc a moment ago; the next click retries.
    void Promise.resolve(this.canvas.requestPointerLock()).catch(() => {});
  }

  /** Consumes everything gathered since the last tick. */
  sample(slot: number, slotCount: number): { keys: InputKeys; look: Look } {
    const down = (code: string) => this.held.has(code) || this.tapped.has(code);
    const forward = down("KeyW");
    let weaponSwitch: number | null = null;
    if (this.tapped.has("Digit1")) weaponSwitch = 0;
    if (this.tapped.has("Digit2") && slotCount > 1) weaponSwitch = 1;
    if (this.wheel && slotCount > 1) weaponSwitch = 1 - slot;
    const keys = sanitizeKeys({
      forward,
      backward: down("KeyS"),
      left: down("KeyA"),
      right: down("KeyD"),
      jump: down("Space"),
      sprint: forward && down("ShiftLeft"),
      crouch: down("ControlLeft") || down("KeyC"),
      firing: down("Mouse0"),
      ads: down("Mouse2"),
      reload: this.tapped.has("KeyR"),
      weaponSwitch,
      melee: this.tapped.has("KeyV"),
      ability: false,
    });
    const look = { ...this.pendingLook };
    this.pendingLook.yaw = this.pendingLook.pitch = 0;
    this.tapped.clear();
    this.wheel = false;
    return { keys, look };
  }

  private press(code: string): void {
    this.held.add(code);
    this.tapped.add(code);
  }

  private release(): void {
    this.held.clear();
    this.tapped.clear();
    store.setState({ scoreboardHeld: false });
  }
}
