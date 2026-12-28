# Map Config
> **Status:** Locked  
> **Owner:** Solo dev / small team  
> **Relevant phase:** Phase 1


Defines, per map: spawn points per mode, objective zones (Hardpoint locations, CTF flag bases), collision boundaries, and the baked navigation grid. Source of truth for 03-game-design/03-maps/ and 09-ai-bots/02-navigation-grid.md.

Every field here is Zod-validated at server (and, for client-relevant subsets, client) boot — see
01-config-system-overview.md. This doc describes the *shape and purpose* of the config file; the
file itself, not this page, is authoritative for exact current values.
Added 2026-12-29: `theme`, `paths`, `showcase`, team spawns (`spawnPoints.red` / `blue`),
`objectives.hardpoints` / `flags`, and block kinds for stairs, hedges, trees, fences, roofs and animals.

## AI Agent Failure Modes & Implementation Guardrails

Common mistakes AI coding agents make on this file's subject area, and the guardrail to enforce instead:

- **Restating exact numeric values here and letting them drift from the JSON file** — Describe structure/purpose in this doc; point to the config file for current values rather than duplicating a table that will go stale.
- **Silent scope creep** — The agent adds fields, endpoints, or systems not specified in this doc 'for completeness.' Only implement what is written here or in packages/config; flag gaps as questions instead of inventing scope.
- **Client-trusting logic** — Any rule that affects score, health, or economy must be enforced server-side. If an agent finds itself writing validation only in client code, that is a bug.
