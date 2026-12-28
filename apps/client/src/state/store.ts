import type { MatchStatus, PlayerInfo, SnapshotPlayer } from "@nightfall/protocol";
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

export interface GameState {
  screen: "menu" | "connecting" | "playing";
  error: string | null;
  classId: string;
  username: string;
  sensitivity: number;
  volume: number;
  pointerLocked: boolean;

  selfId: string | null;
  roomCode: string | null;
  roster: PlayerInfo[];
  status: MatchStatus;
  timeRemainingSec: number;
  players: SnapshotPlayer[];
  feed: FeedEntry[];
  announcement: string | null;
  killedBy: string | null;
  scoreboardHeld: boolean;
  aiming: boolean;
  pingMs: number;
  fps: number;
}

const SAVED_KEY = "nightfall.settings";

function loadSaved(): Partial<Pick<GameState, "classId" | "username" | "sensitivity" | "volume">> {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) ?? "{}") as Record<string, unknown>;
    const inRange = (v: unknown, lo: number, hi: number) => typeof v === "number" && v >= lo && v <= hi;
    return {
      ...(typeof raw.classId === "string" && config.rollout.classIds.includes(raw.classId) && { classId: raw.classId }),
      ...(typeof raw.username === "string" && { username: raw.username.slice(0, 24) }),
      ...(inRange(raw.sensitivity, 0.2, 3) && { sensitivity: raw.sensitivity as number }),
      ...(inRange(raw.volume, 0, 1) && { volume: raw.volume as number }),
    };
  } catch {
    return {};
  }
}

export const store = createStore<GameState>(() => ({
  screen: "menu",
  error: null,
  classId: config.rollout.classIds[0]!,
  username: "",
  sensitivity: 1,
  volume: 0.6,
  pointerLocked: false,
  selfId: null,
  roomCode: null,
  roster: [],
  status: "pregame",
  timeRemainingSec: 0,
  players: [],
  feed: [],
  announcement: null,
  killedBy: null,
  scoreboardHeld: false,
  aiming: false,
  pingMs: 0,
  fps: 0,
  ...loadSaved(),
}));

store.subscribe((s, prev) => {
  const { classId, username, sensitivity, volume } = s;
  if (classId === prev.classId && username === prev.username && sensitivity === prev.sensitivity && volume === prev.volume) return;
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify({ classId, username, sensitivity, volume }));
  } catch {
    // Storage can be unavailable (private browsing); settings then last for the session.
  }
});

export function displayName(id: string | null): string {
  return store.getState().roster.find((p) => p.id === id)?.username ?? "Unknown";
}
