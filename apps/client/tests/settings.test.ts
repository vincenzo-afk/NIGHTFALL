import { describe, expect, it } from "vitest";
import { bindKey, equipped, keyFor, parseSettings, store } from "../src/state/store";

describe("saved settings", () => {
  it("keeps valid values, including those saved by the previous version", () => {
    const s = parseSettings('{"classId":"phantom","username":"Sam","sensitivity":1.5,"volume":0.2}');
    expect(s).toMatchObject({ classId: "phantom", username: "Sam", sensitivity: 1.5, volume: 0.2, fov: 80, quality: "auto" });
  });
  it.each(["not json", "null", "[]", '{"fov":999,"quality":"ultra","outfits":7,"skins":{"shotgun":"nope"},"crosshairColor":"url(x)"}'])(
    "falls back to defaults for %s",
    (json) => {
      const s = parseSettings(json);
      expect(s).toMatchObject({ fov: 80, quality: "auto", crosshairColor: "#ffffff", skins: {} });
      expect(s.outfits.sentinel).toEqual({});
    },
  );
  it("equips saved choices per class and per weapon", () => {
    store.setState({ classId: "vanguard", outfits: { vanguard: { headId: "crown" } }, skins: { shotgun: "gold" } });
    expect(equipped()).toEqual({ headId: "crown", dyeId: "midnight-blue", primarySkinId: "gold", secondarySkinId: "default" });
  });
  it("swaps keys instead of putting two actions on one", () => {
    bindKey("Space", "KeyR");
    expect([keyFor("Space"), keyFor("KeyR")]).toEqual(["KeyR", "Space"]);
    bindKey("KeyV", "KeyF");
    expect(parseSettings(JSON.stringify(store.getState())).keys).toEqual({ Space: "KeyR", KeyR: "Space", KeyV: "KeyF" });
  });
  it("drops saved keys that clash, and unknown modes and maps", () => {
    expect(parseSettings('{"keys":{"Space":"KeyR"},"mode":"race","mapId":"moon"}')).toMatchObject({ keys: {}, mode: "ffa", mapId: "rustpoint" });
  });
});
