# NIGHTFALL

Browser-based multiplayer FPS. 10 hero classes, 3 maps, 4 game modes.
Built with TypeScript, Three.js, Node.js, Socket.IO.

Monorepo (pnpm workspaces):

```
apps/client      # Three.js + Vite frontend: rendering, prediction, HUD, menus, audio
apps/server      # Node.js + Express + Socket.IO authoritative server: rooms, combat, bots
packages/config  # Authoritative game balance JSON (classes, weapons, movement, match, combat, xp)
packages/protocol# Zod schemas for every config file + inferred TS types (z.infer only)
packages/shared  # Movement & damage math shared by client prediction and server simulation
assets/concepts/ # Character and weapon concept art (reference only, not loaded at runtime)
docs/            # Full locked specification
```

## Setup

```bash
pnpm install
pnpm dev         # client on http://localhost:5173, server on http://localhost:3001
pnpm dev:phone   # same, also reachable from phones on your Wi-Fi (use the "Network" address)
pnpm typecheck   # strict TS across all packages
pnpm test        # Vitest unit + integration tests
```

Environment: `PORT` and `CORS_ORIGIN` for the server, `VITE_SERVER_URL` for the client build.
Graphics default to Medium, or Low on phones and without a GPU; change it under Settings or with
`?quality=low|medium`. Resolution adapts automatically to aim for 90 fps.

## Status

- [x] Monorepo scaffold (pnpm, strict TS, Vitest)
- [x] `packages/config` — all balance data, Zod-validated at load (fail loudly)
- [x] `packages/protocol` — Zod schemas for classes, weapons, movement, match, combat, xp
- [x] `packages/shared` — `computeFinalSpeed` (multiplicative formula), jump physics,
      damage calc with config-driven falloff + headshot multiplier
- [x] Movement physics engine — fixed-timestep kinematic step (WASD, sprint/crouch/ADS,
      acceleration and braking, light air steering, gravity, terminal velocity), AABB world
      collision (walls, crates, step-up ledges, ceiling, bounds), server-side input validation + displacement cap
- [x] Networking message protocol — Zod schemas for all 4 message families (input,
      state snapshot, events, lobby) + single typed `dispatch` with safeParse
- [x] Hitscan and contextual melee combat, server-authoritative with bounded lag compensation
- [x] Server game core — 20Hz MatchRoom, quick play, private room codes, bot filling
- [x] 3 maps — Rustpoint, Fallen Sanctuary, Emerald Park — with map voting
- [x] 4 modes — Free for All, Team Deathmatch, Capture the Flag, Hardpoint — with bots that play the objective
- [x] 3 Phase 1 classes (Sentinel, Phantom, Vanguard) and their weapons
- [x] Client — Three.js rendering, prediction/interpolation, HUD, scoreboard, procedural audio
- [x] Touch controls for phones and tablets, key rebinding on desktop
- [x] Cosmetics — 5 heads, 5 dyes, 5 weapon skins, server-validated (all unlocked until accounts exist)
- [ ] Accounts: registration/login, PostgreSQL + Prisma, stats and XP persistence
- [ ] Docker Compose, CI and deployment
- [ ] Phase 2 — remaining classes and weapons (incl. projectile and Katana combat)

Full spec: `docs/00-index.md` and `NIGHTFALL_Complete_Project_Plan.md`.
