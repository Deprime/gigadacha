---
name: gigadacha-ui
description: Design and review Mining Farm Tycoon world, machinery, HUD, visual feedback and mobile playtests. The directory name is retained for existing skill references.
---

# Mining Farm Tycoon · game UI

Use docs/ART_DIRECTION.md, docs/UI_DESIGN_SYSTEM.md and docs/design/CONCEPT_PROMPT.md. Current design is a premium bright miniature industrial computing workshop. Build original stylized rounded machines with clear working parts. Camera is orthographic elevated front view, zero yaw; tile rows horizontal, columns vertical, square footprints, fronts toward player. Exclude diamond grids, perspective, pixel art, agricultural, rural or folklore imagery, wooden UI, parchment, photorealism, dark cyberpunk and trading dashboards. Use the archive register before reusing assets.

PixiJS 8.x owns camera, picking, placement, depth, world animation and pooled effects; Svelte owns HUD, actions, dialogs and accessibility. Show virtual credits, power use/capacity and temperature. Keep the center playable and buttons thumb-friendly. Use clear Cyrillic, distinct illustrated icons, min 44 px touch targets, safe areas and one contextual action. Confirm equipment and resource outcomes from authoritative snapshots, deduplicate effects, keep immediate press feedback local.

Use one ticker, shared textures, DPR caps, Low/High, reduced motion, cleanup and background pause. Animate working fans, LEDs, coolant, construction, upgrades, shortages, heat and reward flights under docs/VFX.md. Keep music, sound and haptics independently optional. Review before/after screenshots at 360×640, 390×844 and 430×932 and sequences around server confirmation. Exercise pan, pinch, hit tests, retries, pool visits, resize, resume and real MAX device performance. Keep design-only work separate until the owner approves a concept and migration plan.
