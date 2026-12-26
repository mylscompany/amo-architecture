# Changelog

## 1.0.0 — 2026-12-26

Initial public release.

- Portable **Visual AMOT** (`atoms -> molecules -> organisms -> templates -> screens`) guard (`scripts/check_ui_amo_layers.mjs`) with optional `atomic.ts` registry validation, mandatory screen → template usage (`--legacy-no-templates` opt-out), raw control & factory bans, `innerHTML` / `.style.` / Unicode glyph bans outside `atoms/`, facade-organism detection, and dead-export scanning.
- Sterile 5-layer CSS token guard (`scripts/check_css_tokens.mjs`): custom properties allowed only in `01-figma-tokens.css`, raw `#hex` and `rgb()/rgba()/hsl()/hsla()` bans, single-owner scrollbar rule (`02-figma-atoms.css`), tokenized `font-size` / `border-radius`, `#id` ban in DS layers, visual-property ban in `*screen*.css`, and optional `--check-dead-classes`.
- **Backend AMO** guards for JS/TS (`scripts/check_backend_amo_layers.mjs`, `scripts/check_no_cycles.mjs`, `scripts/check_no_magic.mjs`) and Python stdlib AST (`scripts/check_python_amo_layers.py`).
- Unified CLI entry point (`scripts/audit_amo.mjs`) with `strict` and ratchet `--baseline` / `--update-baseline` modes.
- Safe skill installer (`scripts/install-skill.mjs`) and CI matrix (Node 22/24 × Linux/Windows + Python 3.12).
