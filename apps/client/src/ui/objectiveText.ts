import type { FlagState, HardpointZone, ObjectiveEvent } from "@nightfall/protocol";

type TeamId = "red" | "blue";

export interface Notice {
  text: string;
  /** Whether it helps the viewer's team; null for neutral news. */
  good: boolean | null;
}

/** What an objective event means to one player. */
export function objectiveNotice(
  event: ObjectiveEvent, selfId: string | null, own: TeamId | null, nameOf: (id: string) => string,
): Notice {
  const ours = event.team !== null && event.team === own;
  const mine = event.playerId !== null && event.playerId === selfId;
  const name = event.playerId ? nameOf(event.playerId) : "";
  switch (event.type) {
    case "flag-touch":
      if (mine) return { text: "You have the flag!", good: true };
      return ours ? { text: `${name} has the enemy flag`, good: true } : { text: "Your flag was taken!", good: false };
    case "flag-drop":
      return ours ? { text: "Your team dropped the flag", good: false } : { text: "The enemy dropped your flag", good: true };
    case "flag-return":
      return ours ? { text: "Your flag is back", good: true } : { text: "The enemy flag went home", good: false };
    case "flag-capture":
      if (mine) return { text: "You captured the flag!", good: true };
      return ours ? { text: "Your team scored!", good: true } : { text: "The enemy scored", good: false };
    case "hardpoint-secure":
      return ours ? { text: "Hardpoint secured", good: true } : { text: "The enemy holds the hardpoint", good: false };
    case "hardpoint-move":
      return { text: "The hardpoint moved", good: null };
  }
}

export interface Marker {
  id: string;
  label: string;
  position: { x: number; y: number; z: number };
  color: TeamId | "neutral" | "contested";
}

/** Objective markers for the screen and the minimap. */
export function objectiveMarkers(
  zone: HardpointZone | undefined,
  flags: FlagState | null,
  selfId: string | null,
  own: TeamId | null,
  home: Record<TeamId, Marker["position"]>,
): Marker[] {
  const markers: Marker[] = [];
  if (zone) {
    const { contested, controllingTeam: holder } = zone;
    const label = contested ? "Contested" : holder === null ? "Capture" : holder === own ? "Defend" : "Take back";
    const position = { ...zone.position, y: zone.position.y + 1.6 };
    markers.push({ id: "zone", label, position, color: contested ? "contested" : (holder ?? "neutral") });
  }
  if (!flags || !own) return markers;
  const raise = (p: Marker["position"]) => ({ ...p, y: p.y + 2.4 });
  const enemy = own === "red" ? "blue" : "red";
  const state = {
    red: { carrier: flags.redCarrierId, atHome: flags.redAtHome, at: flags.redPosition },
    blue: { carrier: flags.blueCarrierId, atHome: flags.blueAtHome, at: flags.bluePosition },
  };
  const carrying = state[enemy].carrier !== null && state[enemy].carrier === selfId;
  if (carrying) {
    // Carrying it ourselves: point the way home instead.
    markers.push({ id: "base", label: "Bring it here", position: raise(home[own]), color: own });
  } else {
    markers.push({ id: enemy, label: state[enemy].carrier ? "Escort" : "Steal", position: raise(state[enemy].at), color: enemy });
  }
  if (!carrying || !state[own].atHome) {
    const label = state[own].carrier ? "Kill carrier" : state[own].atHome ? "Your flag" : "Return";
    markers.push({ id: own, label, position: raise(state[own].at), color: own });
  }
  return markers;
}
