import type { InputManager } from "../core/InputManager";
import { store } from "../state/store";
import { el } from "./dom";

const STICK_RADIUS = 56;
/** Fraction of the stick radius that counts as movement, and as a sprint. */
const DEAD_ZONE = 0.25;
const SPRINT_ZONE = 0.92;
/** A finger covers far less distance than a mouse, so it turns further per pixel. */
const LOOK_BOOST = 2.6;

const MOVE_KEYS = ["KeyW", "KeyS", "KeyA", "KeyD", "ShiftLeft"] as const;

/**
 * On-screen controls. They press the same virtual keys a keyboard would, so
 * the rest of the game cannot tell the difference.
 */
export class TouchControls {
  readonly root = el("div", "touch");
  private readonly knob = el("i");
  private readonly stick = el("div", "stick", this.knob);
  private readonly toggles: { code: string; node: HTMLElement }[] = [];
  private stickId: number | null = null;
  private origin = { x: 0, y: 0 };

  constructor(private readonly input: InputManager, pause: () => void) {
    const moveZone = el("div", "zone move");
    const lookZone = el("div", "zone look");
    this.bindStick(moveZone);
    this.bindLook(lookZone);

    const fire = this.button("fire", "Fire", "Mouse0");
    this.bindLook(fire); // keep aiming with the thumb that shoots
    const scores = this.button("scores", "Scores", "Tab");
    const menu = el("button", "menu-button", "Pause");
    menu.addEventListener("click", pause);
    this.root.append(
      moveZone, lookZone, this.stick, fire,
      this.toggle("aim", "Aim", "Mouse2"), this.button("jump", "Jump", "Space"), this.toggle("crouch", "Crouch", "KeyC"),
      this.button("reload", "Reload", "KeyR"), this.button("swap", "Swap", "Swap"), this.button("melee", "Melee", "KeyV"),
      scores, menu,
      el("p", "rotate", "Turn your phone sideways to play."),
    );
    this.root.addEventListener("contextmenu", (e) => e.preventDefault());

    store.subscribe((s, prev) => {
      if (s.playing !== prev.playing || s.screen !== prev.screen || s.touch !== prev.touch || s.status !== prev.status) this.sync();
      // Scoping in or crouching must not carry over into the next life.
      if (s.killedBy && !prev.killedBy) this.resetToggles();
    });
    this.sync();
  }

  private sync(): void {
    const { touch, screen, playing, status } = store.getState();
    // Out of the way after the match, so the map vote can be tapped.
    const show = touch && screen === "playing" && playing && status !== "postgame";
    if (!show) {
      this.resetToggles();
      this.endStick();
    }
    this.root.hidden = !show;
  }

  private resetToggles(): void {
    for (const { code, node } of this.toggles) {
      this.input.release(code);
      node.setAttribute("aria-pressed", "false");
    }
  }

  private button(name: string, label: string, code: string): HTMLButtonElement {
    const node = el("button", name, label);
    node.type = "button";
    node.addEventListener("pointerdown", (e) => {
      node.setPointerCapture(e.pointerId);
      node.classList.add("down");
      this.input.press(code);
    });
    for (const end of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
      node.addEventListener(end, () => {
        node.classList.remove("down");
        this.input.release(code);
      });
    }
    return node;
  }

  private toggle(name: string, label: string, code: string): HTMLButtonElement {
    const node = el("button", name, label);
    node.type = "button";
    node.setAttribute("aria-pressed", "false");
    node.addEventListener("pointerdown", () => {
      const on = node.getAttribute("aria-pressed") !== "true";
      node.setAttribute("aria-pressed", String(on));
      if (on) this.input.press(code);
      else this.input.release(code);
    });
    this.toggles.push({ code, node });
    return node;
  }

  private bindLook(node: HTMLElement): void {
    const last = new Map<number, { x: number; y: number }>();
    node.addEventListener("pointerdown", (e) => {
      node.setPointerCapture(e.pointerId);
      last.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    node.addEventListener("pointermove", (e) => {
      const from = last.get(e.pointerId);
      if (!from) return;
      this.input.turn((e.clientX - from.x) * LOOK_BOOST, (e.clientY - from.y) * LOOK_BOOST);
      last.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    for (const end of ["pointerup", "pointercancel"] as const) node.addEventListener(end, (e) => last.delete(e.pointerId));
  }

  /** The stick appears wherever the left thumb lands. */
  private bindStick(zone: HTMLElement): void {
    zone.addEventListener("pointerdown", (e) => {
      if (this.stickId !== null) return;
      zone.setPointerCapture(e.pointerId);
      this.stickId = e.pointerId;
      this.origin = { x: e.clientX, y: e.clientY };
      this.stick.style.left = `${e.clientX}px`;
      this.stick.style.top = `${e.clientY}px`;
      this.stick.classList.add("held");
    });
    zone.addEventListener("pointermove", (e) => {
      if (e.pointerId === this.stickId) this.moveStick(e.clientX - this.origin.x, e.clientY - this.origin.y);
    });
    for (const end of ["pointerup", "pointercancel"] as const) {
      zone.addEventListener(end, (e) => {
        if (e.pointerId === this.stickId) this.endStick();
      });
    }
  }

  private moveStick(dx: number, dy: number): void {
    const length = Math.hypot(dx, dy);
    const k = Math.min(1, STICK_RADIUS / (length || 1));
    this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    const push = Math.min(1, length / STICK_RADIUS);
    // Eight directions: an axis counts once it is at least ~22 degrees off the other.
    const along = (v: number) => push > DEAD_ZONE && v / (length || 1) > 0.38;
    const down: Record<(typeof MOVE_KEYS)[number], boolean> = {
      KeyW: along(-dy), KeyS: along(dy), KeyA: along(-dx), KeyD: along(dx),
      ShiftLeft: push >= SPRINT_ZONE && along(-dy),
    };
    for (const code of MOVE_KEYS) {
      if (down[code]) this.input.hold(code);
      else this.input.release(code);
    }
  }

  private endStick(): void {
    this.stickId = null;
    this.knob.style.transform = "";
    this.stick.classList.remove("held");
    this.stick.style.left = this.stick.style.top = "";
    for (const code of MOVE_KEYS) this.input.release(code);
  }
}
