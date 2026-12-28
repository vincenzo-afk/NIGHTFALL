import { config } from "../config";
import type { JoinTarget } from "../core/Game";
import { store } from "../state/store";
import { el } from "./dom";

export class MainMenu {
  readonly root = el("main", "menu");

  constructor(join: (target: JoinTarget) => void) {
    const name = el("input");
    name.maxLength = 24;
    name.placeholder = "Guest";
    name.value = store.getState().username;
    name.addEventListener("input", () => store.setState({ username: name.value }));

    const cards = config.rollout.classIds.map((id) => this.classCard(id));

    const play = el("button", "primary", "Play");
    play.type = "submit";
    const create = el("button", "", "Create private match");
    create.type = "button";
    create.addEventListener("click", () => join({ type: "create" }));

    const form = el("form", "play-form", el("label", "field", "Name", name), play, create);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      join({ type: "quick" });
    });

    const code = el("input", "code");
    code.maxLength = 5;
    code.required = true;
    code.minLength = 5;
    code.autocomplete = "off";
    const codeForm = el("form", "code-form", el("label", "field", "Room code", code), el("button", "", "Join"));
    codeForm.addEventListener("submit", (e) => {
      e.preventDefault();
      join({ type: "code", code: code.value.trim() });
    });

    const error = el("p", "error");
    error.setAttribute("role", "alert");
    const panel = el(
      "div",
      "panel",
      el("h1", "", "NIGHTFALL"),
      el("div", "classes", ...cards.map((c) => c.button)),
      form,
      codeForm,
      error,
      el("div", "sliders", slider("Mouse sensitivity", "sensitivity", 0.2, 3), slider("Volume", "volume", 0, 1)),
      el("p", "keys", "WASD move · Shift sprint · Space jump · C crouch · R reload · V melee · 1/2 weapons · Tab scores"),
    );
    this.root.append(panel);

    const sync = () => {
      const s = store.getState();
      this.root.hidden = s.screen === "playing";
      error.textContent = s.error ?? "";
      for (const c of cards) c.button.setAttribute("aria-pressed", String(c.id === s.classId));
      const busy = s.screen === "connecting";
      play.textContent = busy ? "Connecting…" : "Play";
      for (const b of panel.querySelectorAll("button")) b.disabled = busy;
    };
    store.subscribe(sync);
    sync();
  }

  private classCard(id: string) {
    const cls = config.classes[id]!;
    const weapon = config.weapons[cls.primaryWeapon]!;
    const stat = (label: string, value: string) => el("span", "stat", el("b", "", value), label);
    const damage = weapon.pellets > 1 ? `${weapon.damage}×${weapon.pellets}` : `${weapon.damage}`;
    const button = el(
      "button",
      `class-card ${id}`,
      el("strong", "", cls.name),
      el("span", "role", `${cls.role} · ${weapon.name}`),
      el(
        "span",
        "stats",
        stat("HP", `${cls.hp}`),
        stat("speed", `${cls.speedMultiplier}×`),
        stat("damage", damage),
        stat("shots/s", `${weapon.fireRate}`),
        stat("range", `${weapon.range} m`),
      ),
    );
    button.type = "button";
    button.addEventListener("click", () => store.setState({ classId: id }));
    return { id, button };
  }
}

export function slider(label: string, key: "sensitivity" | "volume", min: number, max: number): HTMLElement {
  const input = el("input");
  input.type = "range";
  input.min = String(min);
  input.max = String(max);
  input.step = "0.05";
  const sync = () => (input.value = String(store.getState()[key]));
  input.addEventListener("input", () => store.setState({ [key]: Number(input.value) }));
  store.subscribe(sync);
  sync();
  return el("label", "field", label, input);
}
