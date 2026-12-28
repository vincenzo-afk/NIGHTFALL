import type { InputKeys } from "@nightfall/protocol";
import { sanitizeKeys, type Look } from "@nightfall/shared";
import { ACTION_KEYS, keyFor, store } from "../state/store";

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
      if (store.getState().touch) return;
      if (!locked) this.releaseAll();
      store.setState({ playing: locked });
    });
    window.addEventListener("blur", () => this.releaseAll());
    // Start from the device type, then follow whichever input was used last, so
    // laptops with a touchscreen work both ways.
    store.setState({ touch: matchMedia("(pointer: coarse)").matches });
    window.addEventListener("pointerdown", (e) => {
      const touch = e.pointerType === "touch";
      if (touch !== store.getState().touch) store.setState({ touch });
    }, { capture: true });
    window.addEventListener("keydown", (e) => {
      if (!this.locked) return;
      e.preventDefault();
      const code = this.actionFor(e.code);
      if (!e.repeat && code) this.press(code);
    });
    window.addEventListener("keyup", (e) => {
      const code = this.actionFor(e.code);
      if (code) this.release(code);
    });
    canvas.addEventListener("mousedown", (e) => {
      if (this.locked) this.press(`Mouse${e.button}`);
      else this.lock();
    });
    window.addEventListener("mouseup", (e) => this.release(`Mouse${e.button}`));
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("wheel", () => (this.wheel = this.locked), { passive: true });
    document.addEventListener("mousemove", (e) => {
      if (this.locked) this.turn(e.movementX, e.movementY);
    });
  }

  /** Translates a physical key to the default key of the action it is bound to. */
  private actionFor(code: string): string | null {
    const bound = ACTION_KEYS.find((a) => keyFor(a) === code);
    return bound ?? ((ACTION_KEYS as string[]).includes(code) ? null : code);
  }

  /** Turns the view by a distance in (mouse) pixels. */
  turn(dx: number, dy: number): void {
    const { sensitivity, invertY } = store.getState();
    const scale = RADIANS_PER_PIXEL * sensitivity * this.zoomScale;
    this.pendingLook.yaw -= dx * scale;
    this.pendingLook.pitch -= dy * scale * (invertY ? -1 : 1);
  }

  hold(code: string): void {
    this.held.add(code);
  }

  press(code: string): void {
    this.held.add(code);
    this.tapped.add(code);
    if (code === "Tab") store.setState({ scoreboardHeld: true });
  }

  release(code: string): void {
    this.held.delete(code);
    if (code === "Tab") store.setState({ scoreboardHeld: false });
  }

  /** Lowers sensitivity while scoped. */
  zoomScale = 1;

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  lock(): void {
    const { screen, touch } = store.getState();
    if (screen !== "playing") return;
    if (touch) {
      store.setState({ playing: true });
      // Both are optional extras that some browsers (iPhone Safari) refuse.
      void document.documentElement.requestFullscreen?.({ navigationUI: "hide" })
        .then(() => (window.screen.orientation as { lock?: (o: string) => Promise<void> }).lock?.("landscape"))
        .catch(() => {});
      return;
    }
    // Rejects if the user pressed Esc a moment ago; the next click retries.
    void Promise.resolve(this.canvas.requestPointerLock()).catch(() => {});
  }

  /** Gives the pointer back and opens the pause menu. */
  unlock(): void {
    this.releaseAll();
    if (document.pointerLockElement) document.exitPointerLock();
    store.setState({ playing: false });
  }

  /** Consumes everything gathered since the last tick. */
  sample(slot: number, slotCount: number): { keys: InputKeys; look: Look } {
    const down = (code: string) => this.held.has(code) || this.tapped.has(code);
    const forward = down("KeyW");
    let weaponSwitch: number | null = null;
    if (this.tapped.has("Digit1")) weaponSwitch = 0;
    if (this.tapped.has("Digit2") && slotCount > 1) weaponSwitch = 1;
    if ((this.wheel || this.tapped.has("Swap")) && slotCount > 1) weaponSwitch = 1 - slot;
    const keys = sanitizeKeys({
      forward,
      backward: down("KeyS"),
      left: down("KeyA"),
      right: down("KeyD"),
      jump: down("Space"),
      // On touch the stick sprints by itself, so shooting or aiming has to win.
      sprint: forward && down("ShiftLeft") && !(store.getState().touch && (down("Mouse0") || down("Mouse2"))),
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

  private releaseAll(): void {
    this.held.clear();
    this.tapped.clear();
    store.setState({ scoreboardHeld: false });
  }
}
