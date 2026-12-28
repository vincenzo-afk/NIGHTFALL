import type {
  BotDifficulty, FlagState, GameMode, GraphicsQuality, HardpointZone, MatchStatus, PlayerInfo, SnapshotPlayer, VoteMapId,
} from "@nightfall/protocol";
import { resolveCosmetics } from "@nightfall/shared";
import { createStore } from "zustand/vanilla";
import { config } from "../config";

export interface FeedEntry {
  id: number;
  killer: string;
  victim: string;
  weapon: string;
  isHeadshot: boolean;
  mine: boolean;
}

export type TeamId = "red" | "blue";

export const TEAM_COLOR: Record<TeamId, { name: string; hex: number; light: string }> = {
  red: { name: "Red", hex: 0xe8483a, light: "#ff8a7c" },
  blue: { name: "Blue", hex: 0x3d8bff, light: "#8cbcff" },
};

export const MODE_INFO: Record<GameMode, { name: string; goal: string }> = {
  ffa: { name: "Free for All", goal: "Everyone for themselves. Most kills wins." },
  tdm: { name: "Team Deathmatch", goal: "Two teams. Every kill scores for your team." },
  ctf: { name: "Capture the Flag", goal: "Steal the enemy flag and bring it to your own." },
  hardpoint: { name: "Hardpoint", goal: "Hold the marked zone. It moves every minute." },
};

/** Actions whose key the player can change, by default key. */
export const ACTIONS = {
  KeyW: "Forward", KeyS: "Back", KeyA: "Left", KeyD: "Right", ShiftLeft: "Sprint", Space: "Jump", KeyC: "Crouch",
  KeyR: "Reload", KeyV: "Melee", Digit1: "Main weapon", Digit2: "Sidearm", Tab: "Scores",
} as const;
export type ActionKey = keyof typeof ACTIONS;
export const ACTION_KEYS = Object.keys(ACTIONS) as ActionKey[];

export const CROSSHAIR_COLORS = ["#ffffff", "#5dff7f", "#4de3ff", "#ffe14d", "#ff5cf0"] as const;
export const FOV_RANGE = [70, 110] as const;

/** Everything that survives a reload. */
export interface Settings {
  classId: string;
  username: string;
  sensitivity: number;
  volume: number;
  fov: number;
  invertY: boolean;
  damageNumbers: boolean;
  crosshairColor: string;
  quality: "auto" | GraphicsQuality;
  botDifficulty: BotDifficulty;
  mode: GameMode;
  /** Map for private matches. */
  mapId: string;
  /** Chosen key per action; missing entries use the default. */
  keys: Partial<Record<ActionKey, string>>;
  /** Head and dye chosen per class; missing entries use the class default. */
  outfits: Record<string, { headId?: string; dyeId?: string }>;
  /** Skin per weapon id. */
  skins: Record<string, string>;
}

export interface GameState extends Settings {
  screen: "menu" | "connecting" | "playing";
  error: string | null;
  /** The match has the player's input; false shows the pause menu. */
  playing: boolean;
  touch: boolean;

  selfId: string | null;
  roomId: string | null;
  roomCode: string | null;
  /** Mode and map being played, which may differ from the menu choices above. */
  match: { mode: GameMode; mapId: string } | null;
  scoreboard: { red: number; blue: number };
  zones: HardpointZone[];
  flags: FlagState | null;
  votes: Partial<Record<VoteMapId, number>> | null;
  myVote: VoteMapId | null;
  roster: PlayerInfo[];
  status: MatchStatus;
  timeRemainingSec: number;
  players: SnapshotPlayer[];
  feed: FeedEntry[];
  announcement: string | null;
  /** Colors the announcement; null is neutral. */
  announcementGood: boolean | null;
  killedBy: string | null;
  scoreboardHeld: boolean;
  aiming: boolean;
  pingMs: number;
  fps: number;
}

const SAVED_KEY = "nightfall.settings";

const DEFAULTS: Settings = {
  classId: config.rollout.classIds[0]!,
  username: "",
  sensitivity: 1,
  volume: 0.6,
  fov: 80,
  invertY: false,
  damageNumbers: true,
  crosshairColor: CROSSHAIR_COLORS[0],
  quality: "auto",
  botDifficulty: config.match.botDifficulty,
  mode: config.rollout.modes[0]!,
  mapId: config.rollout.mapIds[0]!,
  keys: {},
  outfits: {},
  skins: {},
};
const SETTING_KEYS = Object.keys(DEFAULTS) as (keyof Settings)[];

/** Storage may hold anything (older versions, manual edits), so every value is checked. */
export function parseSettings(json: string | null): Settings {
  let raw: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(json ?? "{}");
    if (value && typeof value === "object") raw = value as Record<string, unknown>;
  } catch {
    // Unreadable settings fall back to the defaults.
  }
  const number = (key: "sensitivity" | "volume" | "fov", lo: number, hi: number) => {
    const v = raw[key];
    return typeof v === "number" && v >= lo && v <= hi ? v : DEFAULTS[key];
  };
  const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T) => (options.includes(v as T) ? (v as T) : fallback);
  const flag = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
  const record = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const { heads, dyes, weaponSkins } = config.cosmetics;
  const known = (items: { id: string }[], v: unknown) => items.find((i) => i.id === v)?.id;

  const outfits: Settings["outfits"] = {};
  for (const id of config.rollout.classIds) {
    const saved = record(record(raw.outfits)[id]);
    const headId = known(heads, saved.headId);
    const dyeId = known(dyes, saved.dyeId);
    outfits[id] = { ...(headId && { headId }), ...(dyeId && { dyeId }) };
  }
  const skins: Settings["skins"] = {};
  for (const id of Object.keys(config.weapons)) {
    const skin = known(weaponSkins, record(raw.skins)[id]);
    if (skin) skins[id] = skin;
  }
  const keys: Settings["keys"] = {};
  for (const action of ACTION_KEYS) {
    const code = record(raw.keys)[action];
    if (typeof code === "string" && /^\w{1,20}$/.test(code)) keys[action] = code;
  }
  // Two actions on one key would make one of them unreachable.
  const codes = ACTION_KEYS.map((a) => keys[a] ?? a);
  const clash = new Set(codes).size < codes.length;
  return {
    classId: oneOf(raw.classId, config.rollout.classIds, DEFAULTS.classId),
    username: typeof raw.username === "string" ? raw.username.slice(0, 24) : DEFAULTS.username,
    sensitivity: number("sensitivity", 0.2, 3),
    volume: number("volume", 0, 1),
    fov: number("fov", ...FOV_RANGE),
    invertY: flag(raw.invertY, DEFAULTS.invertY),
    damageNumbers: flag(raw.damageNumbers, DEFAULTS.damageNumbers),
    crosshairColor: oneOf(raw.crosshairColor, CROSSHAIR_COLORS, CROSSHAIR_COLORS[0]),
    quality: oneOf(raw.quality, ["auto", "low", "medium"] as const, DEFAULTS.quality),
    botDifficulty: oneOf(raw.botDifficulty, ["easy", "normal", "hard"] as const, DEFAULTS.botDifficulty),
    mode: oneOf(raw.mode, config.rollout.modes, DEFAULTS.mode),
    mapId: oneOf(raw.mapId, config.rollout.mapIds, DEFAULTS.mapId),
    keys: clash ? {} : keys,
    outfits,
    skins,
  };
}

function loadSaved(): Settings {
  try {
    return parseSettings(localStorage.getItem(SAVED_KEY));
  } catch {
    return parseSettings(null); // Storage can be blocked entirely.
  }
}

export const store = createStore<GameState>(() => ({
  screen: "menu",
  error: null,
  playing: false,
  touch: false,
  selfId: null,
  roomId: null,
  roomCode: null,
  match: null,
  scoreboard: { red: 0, blue: 0 },
  zones: [],
  flags: null,
  votes: null,
  myVote: null,
  roster: [],
  status: "pregame",
  timeRemainingSec: 0,
  players: [],
  feed: [],
  announcement: null,
  announcementGood: null,
  killedBy: null,
  scoreboardHeld: false,
  aiming: false,
  pingMs: 0,
  fps: 0,
  ...loadSaved(),
}));

store.subscribe((s, prev) => {
  if (SETTING_KEYS.every((k) => s[k] === prev[k])) return;
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(Object.fromEntries(SETTING_KEYS.map((k) => [k, s[k]]))));
  } catch {
    // Storage can be unavailable (private browsing); settings then last for the session.
  }
});

/** What the player currently wears, with defaults filled in. */
export function equipped(s: Settings = store.getState()) {
  const { primaryWeapon, secondaryWeapon } = config.classes[s.classId]!;
  return resolveCosmetics(config.cosmetics, s.classId, {
    ...s.outfits[s.classId],
    primarySkinId: s.skins[primaryWeapon],
    ...(secondaryWeapon && { secondarySkinId: s.skins[secondaryWeapon] }),
  });
}

/** The key that triggers an action right now. */
export function keyFor(action: ActionKey, s: Pick<Settings, "keys"> = store.getState()): string {
  return s.keys[action] ?? action;
}

/** Binds a key; an action that already used it gets the old key in exchange. */
export function bindKey(action: ActionKey, code: string): void {
  store.setState((s) => {
    const other = ACTION_KEYS.find((a) => a !== action && keyFor(a, s) === code);
    return { keys: { ...s.keys, ...(other && { [other]: keyFor(action, s) }), [action]: code } };
  });
}

export function selfTeam(s: GameState = store.getState()): TeamId | null {
  return s.players.find((p) => p.id === s.selfId)?.team ?? null;
}

export function displayName(id: string | null): string {
  return store.getState().roster.find((p) => p.id === id)?.username ?? "Unknown";
}
