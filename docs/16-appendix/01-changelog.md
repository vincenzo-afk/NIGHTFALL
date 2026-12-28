# Changelog
> **Status:** Locked  
> **Owner:** Solo dev / small team  
> **Relevant phase:** Phase 1


Document version history. Record entries here when this doc set changes in a way that affects
implementation (a locked decision changes, a new file is added, scope shifts between phases) — not
for every typo fix. Format: `## [date] — <summary>` followed by a short list of changed docs.

## 2026-12-29 — All three maps and four modes playable
- `03-game-design/03-maps/01-map-overview.md`
- `03-game-design/04-game-modes/01-mode-overview.md`
- `04-networking/02-message-protocol.md`
- `04-networking/10-bot-filling.md`
- `05-rendering/11-graphics-presets.md`
- `07-ui-ux/08-map-voting.md`
- `07-ui-ux/10-settings-menu.md`
- `10-configuration/04-map-config.md`
- `10-configuration/06-match-config.md`
- `03-game-design/05-movement/01-movement-mechanics.md`

## Unreleased
- Initial complete doc set generated from NIGHTFALL_Complete_Project_Plan.md and
  NIGHTFALL_Docs_Directory_Structure.md.
## AI Agent Failure Modes & Implementation Guardrails

Common mistakes AI coding agents make on this file's subject area, and the guardrail to enforce instead:

- **Silent scope creep** — The agent adds fields, endpoints, or systems not specified in this doc 'for completeness.' Only implement what is written here or in packages/config; flag gaps as questions instead of inventing scope.
- **Client-trusting logic** — Any rule that affects score, health, or economy must be enforced server-side. If an agent finds itself writing validation only in client code, that is a bug.
- **Hardcoded balance values** — Damage, speed, HP, timers, and thresholds belong in packages/config JSON/YAML, validated by the matching Zod schema — never inlined as magic numbers in gameplay or UI code.
- **Skipping the schema** — New config fields or network messages must update the corresponding Zod schema in the same change. Code that reads a field the schema doesn't define is a defect, not a shortcut.
- **Untyped network payloads** — All Socket.IO events must use the shared types in packages/protocol. Never emit or handle a raw untyped object literal.
