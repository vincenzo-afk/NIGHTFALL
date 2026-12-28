# apps/client

Three.js + Vite frontend. See docs/02-tech-stack/02-frontend-architecture.md.

`src/procedural/weapons/models/` holds sculpted code-only weapon models generated from
`assets/concepts/weapons/`; `weaponMeshes.ts` merges each into one mesh per material, plus a
single light mesh for other players. `ui/TouchControls.ts` presses the same virtual keys as a keyboard.
