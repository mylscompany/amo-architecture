---
name: amo-architecture
description: >-
  Single source of truth for Backend AMO (Atom -> Molecule -> Organism) and Visual AMOT
  (Tokens -> Atoms -> Molecules -> Organisms -> Templates -> Screens) architecture rules
  and sterile zero-dependency verification scripts (JS/TS, Python, CSS). Activate ALWAYS
  when the user mentions AMO, АМО, AMOT, Atom-Molecule-Organism-Template, creates or
  migrates an AMO/AMOT project, or edits core/v2/, ui/, or 01..05-figma-*.css.
---

# AMO / AMOT Architecture (Backend + Visual AMOT)

Single owner of **code-side architecture purity** rules and guards. For Figma design systems, batch `figma-spec/` export, and 1-to-1 Figma ↔ Code verification, use the companion skill **`figma-sync`** ([`mylscompany/figma_sync`](https://github.com/mylscompany/figma_sync), installed in `~/.claude/skills/figma-sync`).

All portable verification scripts live next to this file in `./scripts/` (zero external dependencies; Node.js ≥ 22 + Python 3 stdlib).

---

## 0. Sterile layer definitions (Visual AMOT & Backend AMO)

A layer is determined by **role and composition**, never by file size.

| Layer | One-question test | Figma (`01 · Core` / `03 · Prototype`) | Code (`ui/` + `styles/`) | Hard bans |
|---|---|---|---|---|
| **0. Tokens** | Named design value with zero markup? | `Primitives`, `Color [Light, Dark]`, `Spacing & Radius`, Styles | `01-figma-tokens.css` | Hardcoded colors/sizes/radii above; declaring `--*` outside `01-figma-tokens.css` |
| **1. Atom** | Indivisible primitive with **one** role (button, input, badge, icon, scrollbar)? | `01 · Atoms` (`AtomCard`), MUST include **`DS / Scrollbar`** | `ui/atoms/` + `02-figma-atoms.css` (**single** scrollbar rule) | Importing molecules/organisms/templates; domain logic or screen copy |
| **2. Molecule** | Composition of **2+ atoms** solving one micro-task (`SearchField`, `EntityListRow`, `StatCard`, `Tabs`)? | `02 · Molecules` (`MolCard`), only `Atoms` instances and `fills = []` | `ui/molecules/` + `03-figma-molecules.css` | Networking/routing; raw controls; `innerHTML`; `.style.*`; Unicode icon glyphs |
| **3. Organism** | Standalone major zone built from molecules & atoms (`AppSidebar`, `Topbar`, `DataTable`, `DialogShell`)? | `03 · Organisms` (`OrgCard`), zero `coreImpurities` | `ui/organisms/` + `04-figma-organisms.css` | **Passthrough facades** (`{ children, bodyNodes, mainNodes }`); `el('button')`; knowing about sibling organisms |
| **4. Template** | Contentless screen layout skeleton with named slots (`AppShellTemplate`, `SplitWorkbenchTemplate`, `TileGridTemplate`)? | **`04 · Templates`** (`TemplateCard`), zero `coreImpurities` | `ui/templates/` + `05-figma-templates.css` (or `'template'` in `atomic.ts`) | Domain data, concrete copy, raw controls, API calls |
| **5. Screen** | Specific route: picks **one `Template`** and fills its slots with organisms/molecules & domain data? | Frame on `03 · Prototype` seated on a **`Template`** instance | `ui/screens/<route>/` (no visual CSS) | Missing `Template`; raw `<button>/<input>`/`el('...')`; `innerHTML`; `.style.*`; `#id` in DS CSS; cross-screen imports |

**Backend AMO** (`core/v2/` or Python package):
- `atoms/` — pure primitives, DB schema, SQL registry (`atoms/store/`), `LIMITS`.
- `molecules/<group>/` — pure business logic **with zero I/O** (`fs`, `http`, `sqlite`, `subprocess`, `pathlib`, etc.) and zero cross-group imports.
- `organisms/<group>/` — workers, HTTP/MCP servers, schedulers (zero cross-group imports).

---

## 1. Verification scripts (`./scripts/`)

| Script | What it enforces |
|---|---|
| `audit_amo.mjs` | **Single entry point** — runs all applicable checks (JS/TS backend + Python backend + Visual AMOT + CSS) in `strict` or ratchet (`--baseline` / `--update-baseline`) mode. |
| `check_backend_amo_layers.mjs` | JS/TS backend import matrix (`atoms -> molecules/<group> -> organisms/<group>`) and I/O ban in `molecules/`. |
| `check_python_amo_layers.py` | Python backend AST import matrix and I/O ban in `molecules/` (stdlib only). |
| `check_no_cycles.mjs` | Zero circular dependencies (3-color DFS). |
| `check_no_magic.mjs` | Max file lines (`--max-lines 600`), SQL isolation (`--sql-dir`), SQLite confinement (`--sqlite-allow`), `LIMITS` registry validation (`--limits-file`). |
| `check_ui_amo_layers.mjs` | Full Visual AMOT: `atoms -> molecules -> organisms -> templates -> screens`, `atomic.ts` registry, mandatory `Template` per screen, raw control/factory bans, `innerHTML`, `.style.*`, Unicode glyphs, facade organisms, dead exports. |
| `check_css_tokens.mjs` | `--*` declarations restricted to `01-figma-tokens.css`, `#hex` and `rgb()/rgba()/hsl()/hsla()` bans, **single-owner scrollbar** (`02-figma-atoms.css`), tokenized `font-size` / `border-radius`, `#id` ban in DS layers, visual-property ban in `*screen*.css`, optional `--check-dead-classes`. |
| `install-skill.mjs` | Safe installer to `~/.agents/skills/amo-architecture` and `~/.claude/skills/amo-architecture`. |

> Project-specific checks (`sql-budget.test.mjs` for a specific DB schema, `visual.mjs` for a project showcase) remain in the target project.

### Common commands

```powershell
# Full strict audit (JS/TS + Visual AMOT + CSS)
node ./scripts/audit_amo.mjs --core-dir "./core/v2" --ui-dir "./ui" --css-dir "./styles"

# Python backend audit
node ./scripts/audit_amo.mjs --py-src-dir "./src" --py-package "my_pkg"

# Legacy project migrating incrementally (ratchet baseline)
node ./scripts/audit_amo.mjs --core-dir "./core/v2" --ui-dir "./ui" --css-dir "./styles" --legacy-no-templates --allow-raw-sizes --baseline "./amo-baseline.json"

# Skill self-tests and installation
npm test
npm run install-skill
```

---

## 2. Pairing with `figma-sync` (required order)

1. In Figma (`figma-sync`): `pack-core-maxrects.js` + `amo-linter.js` **v5 (AMOT, 21 checks)** → `gate.totalIssues === 0` + UX/UI review.
2. Export full `figma-spec/` via `figma_export_tokens.js` and `figma_export_spec_suite.js` → `validate_figma_spec.mjs --require-parity-map`.
3. Implement bottom-up: **Tokens → Atoms (+ Scrollbar) → Molecules → Organisms → Templates → Screens**.
4. Reconcile 1-to-1 (`figma-sync`): `reconcile_figma_code.mjs` (100% token, icon, AMOT component, and screen coverage) + `compare_figma_css.mjs --check-token-binding` + inspect `side-by-side` PNGs.
5. Verify code purity (`amo-architecture`): `audit_amo.mjs` → `ok: true`, `totalViolations: 0`.
