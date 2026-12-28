import type { GameMode } from "@nightfall/protocol";
import { config } from "../config";
import type { JoinTarget } from "../core/Game";
import { ACTIONS, equipped, keyFor, MODE_INFO, store } from "../state/store";
import { choices, keyBindings, keyName, liveSettings, select } from "./controls";
import { el } from "./dom";

const SKIN_PAINT: Record<string, string> = {
  default: "linear-gradient(135deg, #4a4d52, #1f2124)",
  gold: "linear-gradient(135deg, #ffd873, #a87413)",
  "carbon-fiber": "repeating-linear-gradient(45deg, #17181b 0 4px, #4a4d53 4px 8px)",
  "digital-camo": "conic-gradient(#6f7a5a 25%, #3f4a35 0 50%, #a39f80 0 75%, #23281f 0) 0 0 / 12px 12px",
  "neon-glow": "linear-gradient(135deg, #1b1430 40%, #22e6ff 40% 60%, #1b1430 60%)",
};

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

    const difficulty = select(
      "Bots in private matches",
      { easy: "Easy", normal: "Normal", hard: "Hard" },
      () => store.getState().botDifficulty,
      (botDifficulty) => store.setState({ botDifficulty }),
    );

    const goal = el("p", "keys goal-note");
    const modes = choices(
      "Game",
      config.rollout.modes.map((id) => ({ id, name: MODE_INFO[id].name })),
      () => store.getState().mode,
      (mode) => store.setState({ mode: mode as GameMode }),
    );
    const maps = select(
      "Map in private matches",
      Object.fromEntries(config.rollout.mapIds.map((id) => [id, config.maps[id]!.name])),
      () => store.getState().mapId,
      (mapId) => store.setState({ mapId }),
    );

    const error = el("p", "error");
    error.setAttribute("role", "alert");
    const help = el("p", "keys");
    const { tabs, pages } = tabbed({
      Play: [el("div", "classes", ...cards.map((c) => c.button)), modes, goal, form, el("div", "pair", maps, difficulty), codeForm, help],
      Customise: this.customise(),
      Settings: [...liveSettings(), this.graphics(), keyBindings()],
    });
    const panel = el("div", "panel", el("h1", "", "NIGHTFALL"), tabs, error, ...pages);
    this.root.append(panel);

    const sync = () => {
      const s = store.getState();
      this.root.hidden = s.screen === "playing";
      error.textContent = s.error ?? "";
      help.textContent = s.touch
        ? "Left thumb moves (push far to sprint), right thumb looks."
        : [
            `${(["KeyW", "KeyA", "KeyS", "KeyD"] as const).map((k) => keyName(keyFor(k, s))).join(" ")} move`,
            ...(["ShiftLeft", "Space", "KeyC", "KeyR", "KeyV", "Tab"] as const).map((k) => `${keyName(keyFor(k, s))} ${ACTIONS[k].toLowerCase()}`),
          ].join(" · ");
      goal.textContent = MODE_INFO[s.mode].goal;
      for (const c of cards) c.button.setAttribute("aria-pressed", String(c.id === s.classId));
      const busy = s.screen === "connecting";
      play.textContent = busy ? "Connecting…" : "Play";
      for (const b of panel.querySelectorAll("button")) b.disabled = busy;
    };
    store.subscribe((s, prev) => {
      if (s.players === prev.players) sync();
    });
    sync();
  }

  private customise(): HTMLElement[] {
    const { heads, dyes, weaponSkins } = config.cosmetics;
    const wear = (change: { headId?: string; dyeId?: string }) =>
      store.setState((s) => ({ outfits: { ...s.outfits, [s.classId]: { ...s.outfits[s.classId], ...change } } }));
    const skins = weaponSkins.map((k) => ({ ...k, paint: SKIN_PAINT[k.id]! }));
    const paint = (weaponId: string, id: string) => store.setState((s) => ({ skins: { ...s.skins, [weaponId]: id } }));
    const weapons = () => config.classes[store.getState().classId]!;
    const primary = choices("Main weapon", skins, () => equipped().primarySkinId, (id) => paint(weapons().primaryWeapon, id));
    const secondary = choices("Sidearm", skins, () => equipped().secondarySkinId, (id) => {
      const { secondaryWeapon } = weapons();
      if (secondaryWeapon) paint(secondaryWeapon, id);
    });
    return [
      choices("Class", config.rollout.classIds.map((id) => ({ id, name: config.classes[id]!.name })), () => store.getState().classId, (classId) => store.setState({ classId })),
      choices("Head", heads, () => equipped().headId, (headId) => wear({ headId })),
      choices("Uniform", dyes.map((d) => ({ ...d, paint: `linear-gradient(135deg, ${d.cloth} 60%, ${d.vest} 60%)` })), () => equipped().dyeId, (dyeId) => wear({ dyeId })),
      primary,
      secondary,
      el("p", "keys", "Outfits are saved for each class. They are only for looks."),
    ];
  }

  private graphics(): HTMLElement {
    return select(
      "Graphics (reloads the page)",
      { auto: "Automatic", low: "Low: fastest", medium: "Medium: shadows and materials" },
      () => store.getState().quality,
      (quality) => {
        store.setState({ quality });
        location.assign(location.pathname); // materials are chosen once, at startup
      },
    );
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

function tabbed(sections: Record<string, HTMLElement[]>) {
  const tabs = el("div", "tabs");
  tabs.setAttribute("role", "tablist");
  const pages = Object.entries(sections).map(([name, children], i) => {
    const page = el("section", "page", ...children);
    page.setAttribute("role", "tabpanel");
    page.setAttribute("aria-label", name);
    page.hidden = i > 0;
    const tab = el("button", "", name);
    tab.type = "button";
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(i === 0));
    tab.addEventListener("click", () => {
      for (const p of pages) p.hidden = p !== page;
      for (const t of tabs.children) t.setAttribute("aria-selected", String(t === tab));
    });
    tabs.append(tab);
    return page;
  });
  return { tabs, pages };
}
