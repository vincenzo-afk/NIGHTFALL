import type { GameMode as GameModeId } from "@nightfall/protocol";
import { CaptureTheFlag } from "./capturetheflag";
import { FreeForAll } from "./freeforall";
import type { GameMode, ModeContext } from "./GameMode";
import { Hardpoint } from "./hardpoint";
import { TeamDeathmatch } from "./teamdeathmatch";

const MODES: Record<GameModeId, new (ctx: ModeContext) => GameMode> = {
  ffa: FreeForAll,
  tdm: TeamDeathmatch,
  ctf: CaptureTheFlag,
  hardpoint: Hardpoint,
};

/** A fresh rules object; each match gets its own, so nothing carries over. */
export function createMode(id: GameModeId, ctx: ModeContext): GameMode {
  return new MODES[id](ctx);
}
