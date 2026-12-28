import { ACTION_KEYS, ACTIONS, bindKey, CROSSHAIR_COLORS, FOV_RANGE, keyFor, store, type Settings } from "../state/store";
import { el } from "./dom";

/** Follows menu state but ignores server snapshots, which arrive 20 times a second. */
function onSettings(sync: () => void): void {
  store.subscribe((s, prev) => {
    if (s.players === prev.players) sync();
  });
}

type KeysOf<T> = { [K in keyof Settings]: Settings[K] extends T ? K : never }[keyof Settings];

function slider(label: string, key: KeysOf<number>, min: number, max: number, step: number, unit = ""): HTMLElement {
  const input = el("input");
  input.type = "range";
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  const value = el("output");
  const sync = () => {
    const v = store.getState()[key];
    input.value = String(v);
    value.textContent = unit === "%" ? `${Math.round(v * 100)}%` : `${v}${unit}`;
  };
  input.addEventListener("input", () => store.setState({ [key]: Number(input.value) }));
  onSettings(sync);
  sync();
  return el("label", "field", el("span", "row", label, value), input);
}

function checkbox(label: string, key: KeysOf<boolean>): HTMLElement {
  const input = el("input");
  input.type = "checkbox";
  const sync = () => (input.checked = store.getState()[key]);
  input.addEventListener("change", () => store.setState({ [key]: input.checked }));
  onSettings(sync);
  sync();
  return el("label", "check", input, label);
}

export function select<T extends string>(label: string, options: Record<T, string>, get: () => T, set: (v: T) => void): HTMLElement {
  const input = el("select");
  for (const [value, text] of Object.entries<string>(options)) {
    const option = el("option", "", text);
    option.value = value;
    input.append(option);
  }
  const sync = () => (input.value = get());
  input.addEventListener("change", () => set(input.value as T));
  onSettings(sync);
  sync();
  return el("label", "field", label, input);
}

/** A labelled row of choices; `paint` fills the swatch, text is used without one. */
export function choices(
  label: string,
  items: { id: string; name: string; paint?: string }[],
  get: () => string,
  set: (id: string) => void,
): HTMLElement {
  const buttons = items.map((item) => {
    const button = el("button", item.paint ? "swatch" : "chip", ...(item.paint ? [] : [item.name]));
    button.type = "button";
    button.title = item.name;
    if (item.paint) {
      button.setAttribute("aria-label", item.name);
      button.style.setProperty("--paint", item.paint);
    }
    button.addEventListener("click", () => set(item.id));
    return { id: item.id, button };
  });
  const sync = () => {
    const current = get();
    for (const b of buttons) b.button.setAttribute("aria-pressed", String(b.id === current));
  };
  onSettings(sync);
  sync();
  const group = el("div", "choices", ...buttons.map((b) => b.button));
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", label);
  return el("div", "field", label, group);
}

/** Readable name of a keyboard code: "KeyW" is "W", "ShiftLeft" is "Shift". */
export function keyName(code: string): string {
  return code.replace(/^(Key|Digit)/, "").replace(/^(Shift|Control|Alt)Left$/, "$1").replace(/([a-z])([A-Z])/g, "$1 $2");
}

/** Click an action, then press its new key. Escape cancels. */
export function keyBindings(): HTMLElement {
  let waiting: HTMLButtonElement | null = null;
  const rows = ACTION_KEYS.map((action) => {
    const button = el("button", "key");
    button.type = "button";
    button.setAttribute("aria-label", `Key for ${ACTIONS[action]}`);
    button.addEventListener("click", () => {
      waiting = button;
      sync();
    });
    // The capture phase keeps Tab and Space from doing their usual job.
    button.addEventListener("keydown", (e) => {
      if (waiting !== button) return;
      e.preventDefault();
      waiting = null;
      if (e.code !== "Escape" && e.code) bindKey(action, e.code);
      sync();
    });
    button.addEventListener("keyup", (e) => e.preventDefault()); // Space would click again
    button.addEventListener("blur", () => {
      if (waiting === button) waiting = null;
      sync();
    });
    return { action, button };
  });
  const sync = () => {
    for (const { action, button } of rows) button.textContent = waiting === button ? "Press a key" : keyName(keyFor(action));
  };
  onSettings(sync);
  sync();
  const reset = el("button", "", "Reset keys");
  reset.type = "button";
  reset.addEventListener("click", () => store.setState({ keys: {} }));
  return el(
    "div", "field", "Keys (keyboard only)",
    el("div", "bindings", ...rows.map(({ action, button }) => el("div", "row", ACTIONS[action], button))),
    reset,
  );
}

const COLOR_NAMES = ["White", "Green", "Cyan", "Yellow", "Pink"];

/** Settings that can change at any time, shown in the menu and while paused. */
export function liveSettings(): HTMLElement[] {
  return [
    slider("Look sensitivity", "sensitivity", 0.2, 3, 0.05, "×"),
    slider("Field of view", "fov", ...FOV_RANGE, 1, "°"),
    slider("Volume", "volume", 0, 1, 0.05, "%"),
    choices(
      "Crosshair color",
      CROSSHAIR_COLORS.map((c, i) => ({ id: c, name: COLOR_NAMES[i]!, paint: c })),
      () => store.getState().crosshairColor,
      (crosshairColor) => store.setState({ crosshairColor }),
    ),
    checkbox("Invert vertical look", "invertY"),
    checkbox("Show damage numbers", "damageNumbers"),
  ];
}
