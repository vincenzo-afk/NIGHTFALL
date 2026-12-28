import { FOV_RANGE, CROSSHAIR_COLORS, store, type Settings } from "../state/store";
import { el } from "./dom";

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
  store.subscribe(sync);
  sync();
  return el("label", "field", el("span", "row", label, value), input);
}

function checkbox(label: string, key: KeysOf<boolean>): HTMLElement {
  const input = el("input");
  input.type = "checkbox";
  const sync = () => (input.checked = store.getState()[key]);
  input.addEventListener("change", () => store.setState({ [key]: input.checked }));
  store.subscribe(sync);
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
  store.subscribe(sync);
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
  store.subscribe(sync);
  sync();
  const group = el("div", "choices", ...buttons.map((b) => b.button));
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", label);
  return el("div", "field", label, group);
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
