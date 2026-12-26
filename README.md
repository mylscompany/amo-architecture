# amo-architecture

**Keep AI coding agents from drifting out of Atomic Design — with deterministic, zero-dependency guards.**

`amo-architecture` is an agent skill (Claude Code, Codex, Antigravity, any `SKILL.md`-compatible agent) plus a
zero-dependency Node.js (≥ 22) and Python 3 (stdlib) verification toolkit enforcing:

- **Backend AMO** (`atoms → molecules/<group> → organisms/<group>`) in both **JS/TS** and **Python**: strict layer
  imports, zero I/O in pure molecules, zero circular dependencies, file-length cap, SQL/SQLite isolation, and
  validated `LIMITS` registries.
- **Visual AMOT** (`Tokens → Atoms → Molecules → Organisms → Templates → Screens`): strict bottom-up imports,
  mandatory `Template` usage on every screen, no raw HTML controls or DOM factories in higher layers, no
  `innerHTML` / inline `.style.*` / Unicode icon glyphs outside `atoms/`, no passthrough facade organisms, and
  dead-export detection.
- **Sterile 5-layer CSS** (`01-figma-tokens.css` → `05-figma-templates.css`): custom properties declared only in the
  tokens file, zero `#hex` / `rgb()` / `rgba()` / `hsl()` / `hsla()` outside tokens, single-owner scrollbar rule in
  `02-figma-atoms.css`, tokenized `font-size` and `border-radius`, no `#id` selectors in DS layers, and no visual
  styles in `*screen*.css`.

For Figma design systems, batch `figma-spec/` export, and 1-to-1 Figma ↔ Code verification, pair it with
[`mylscompany/figma_sync`](https://github.com/mylscompany/figma_sync).

## Sterile layer definitions

| Layer | One-question test | Figma | Code |
|---|---|---|---|
| **0. Tokens** | Named design value with no markup? | Variable collections & styles | `01-figma-tokens.css` |
| **1. Atom** | Indivisible primitive with one role? | `01 · Atoms` (`AtomCard`, incl. `DS / Scrollbar`) | `ui/atoms/` + `02-figma-atoms.css` |
| **2. Molecule** | 2+ atoms solving one micro-task? | `02 · Molecules` (`MolCard`) | `ui/molecules/` + `03-figma-molecules.css` |
| **3. Organism** | Standalone major zone (no passthrough slots)? | `03 · Organisms` (`OrgCard`) | `ui/organisms/` + `04-figma-organisms.css` |
| **4. Template** | Contentless layout skeleton with slots? | `04 · Templates` (`TemplateCard`) | `ui/templates/` + `05-figma-templates.css` |
| **5. Screen** | One `Template` filled with domain organisms? | `03 · Interactive Prototype` | `ui/screens/<route>/` |

## What's inside

| Path | What it does |
|---|---|
| [`SKILL.md`](SKILL.md) | Agent rules for Backend AMO and Visual AMOT. |
| [`scripts/audit_amo.mjs`](scripts/audit_amo.mjs) | Single entry point running all applicable checks (`strict` or ratchet `--baseline`). |
| [`scripts/check_backend_amo_layers.mjs`](scripts/check_backend_amo_layers.mjs) | JS/TS backend layer matrix and pure-molecule I/O ban. |
| [`scripts/check_python_amo_layers.py`](scripts/check_python_amo_layers.py) | Python AST backend layer matrix and pure-molecule I/O ban (stdlib only). |
| [`scripts/check_no_cycles.mjs`](scripts/check_no_cycles.mjs) | 3-color DFS circular-dependency detector. |
| [`scripts/check_no_magic.mjs`](scripts/check_no_magic.mjs) | Line-count cap, SQL/SQLite isolation, and `LIMITS` registry validator. |
| [`scripts/check_ui_amo_layers.mjs`](scripts/check_ui_amo_layers.mjs) | 5-layer Visual AMOT guard (`atomic.ts` registry optional). |
| [`scripts/check_css_tokens.mjs`](scripts/check_css_tokens.mjs) | CSS token hygiene, single-owner scrollbar, and layer-purity guard. |
| [`scripts/install-skill.mjs`](scripts/install-skill.mjs) | Safe installer into `~/.agents/skills/amo-architecture` and `~/.claude/skills/amo-architecture`. |

## Requirements

- Node.js ≥ 22 (zero npm dependencies).
- Python 3 (stdlib only) if you use `check_python_amo_layers.py` or `--py-src-dir`.

## Install & quickstart

```bash
git clone https://github.com/mylscompany/amo-architecture.git
cd amo-architecture
npm test                 # 11 tests (JS/TS + CSS + AMOT + Python AST)
npm run install-skill    # copies to ~/.agents/skills/amo-architecture and ~/.claude/skills/amo-architecture
```

Run against any project:

```bash
# Strict mode (new AMOT projects)
node scripts/audit_amo.mjs --core-dir ./core/v2 --ui-dir ./ui --css-dir ./styles

# Python backend
node scripts/audit_amo.mjs --py-src-dir ./src --py-package my_pkg

# Incremental migration (ratchet baseline — fails only on regressions)
node scripts/audit_amo.mjs --core-dir ./core/v2 --ui-dir ./ui --css-dir ./styles --baseline ./amo-baseline.json --update-baseline
node scripts/audit_amo.mjs --core-dir ./core/v2 --ui-dir ./ui --css-dir ./styles --baseline ./amo-baseline.json
```

Legacy projects without a `templates/` layer yet can opt out explicitly with `--legacy-no-templates` (and
`--allow-raw-sizes` / `--allow-scoped-vars` while migrating CSS).

## License

[MIT](LICENSE)

---

Документация на русском: [README.ru.md](README.ru.md).
