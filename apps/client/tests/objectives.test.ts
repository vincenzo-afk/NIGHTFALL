import { describe, expect, it } from "vitest";
import type { FlagState, HardpointZone, ObjectiveEvent } from "@nightfall/protocol";
import { objectiveMarkers, objectiveNotice } from "../src/ui/objectiveText";

const name = (id: string) => id.toUpperCase();
const at = (x: number) => ({ x, y: 0, z: 0 });
const home = { red: at(-20), blue: at(20) };
const flags = (change: Partial<FlagState> = {}): FlagState => ({
  redCarrierId: null, blueCarrierId: null, redAtHome: true, blueAtHome: true, redPosition: home.red, bluePosition: home.blue, ...change,
});
const zone = (change: Partial<HardpointZone> = {}): HardpointZone => ({
  index: 0, position: at(0), radius: 5, controllingTeam: null, capturingTeam: null, contested: false, captureProgress: 0, ...change,
});
const labels = (f: FlagState | null, z?: HardpointZone, self = "me") =>
  Object.fromEntries(objectiveMarkers(z, f, self, "red", home).map((m) => [m.id, m.label]));

describe("objective news", () => {
  const read = (type: ObjectiveEvent["type"], team: "red" | "blue" | null, playerId: string | null = "ash") =>
    objectiveNotice({ type, team, playerId }, "me", "red", name);

  it("is worded and colored from the player's side", () => {
    expect(read("flag-touch", "red", "me")).toEqual({ text: "You have the flag!", good: true });
    expect(read("flag-touch", "red")).toEqual({ text: "ASH has the enemy flag", good: true });
    expect(read("flag-touch", "blue")).toEqual({ text: "Your flag was taken!", good: false });
    expect(read("flag-return", "red", null).good).toBe(true);
    expect(read("flag-return", "blue", null).good).toBe(false);
    expect(read("flag-drop", "blue").good).toBe(true);
    expect(read("hardpoint-secure", "blue").good).toBe(false);
    expect(read("hardpoint-move", null, null).good).toBeNull();
  });
});

describe("objective markers", () => {
  it("say what to do with the zone", () => {
    expect(labels(null, zone())).toEqual({ zone: "Capture" });
    expect(labels(null, zone({ controllingTeam: "red" }))).toEqual({ zone: "Defend" });
    expect(labels(null, zone({ controllingTeam: "blue" }))).toEqual({ zone: "Take back" });
    expect(labels(null, zone({ controllingTeam: "blue", contested: true }))).toEqual({ zone: "Contested" });
  });

  it("follow both flags", () => {
    expect(labels(flags())).toEqual({ red: "Your flag", blue: "Steal" });
    expect(labels(flags({ redCarrierId: "foe", redAtHome: false }))).toEqual({ red: "Kill carrier", blue: "Steal" });
    expect(labels(flags({ redAtHome: false }))).toEqual({ red: "Return", blue: "Steal" });
    expect(labels(flags({ blueCarrierId: "pal", blueAtHome: false }))).toEqual({ red: "Your flag", blue: "Escort" });
  });

  it("point a carrier home, and to a missing flag that blocks scoring", () => {
    const carrying = { blueCarrierId: "me", blueAtHome: false };
    const [marker] = objectiveMarkers(undefined, flags(carrying), "me", "red", home);
    expect(marker).toMatchObject({ label: "Bring it here", position: { x: home.red.x } });
    expect(labels(flags(carrying))).toEqual({ base: "Bring it here" });
    expect(labels(flags({ ...carrying, redAtHome: false }))).toEqual({ base: "Bring it here", red: "Return" });
  });
});
