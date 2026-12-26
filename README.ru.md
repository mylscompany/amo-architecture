# amo-architecture

**Не даёт ИИ-агентам разваливать Atomic Design — жёсткими проверками без внешних зависимостей.**

`amo-architecture` — скилл для агентов (Claude Code, Codex, Antigravity и любых, кто понимает `SKILL.md`) и
набор переносимых проверок на Node.js (≥ 22) и Python 3 (только stdlib):

- **Backend AMO** (`atoms → molecules/<group> → organisms/<group>`) для **JS/TS** и **Python**: матрица импортов,
  запрет I/O в `molecules/`, поиск циклов, лимит строк файла, изоляция SQL/SQLite и проверка реестра `LIMITS`.
- **Visual AMOT** (`Tokens → Atoms → Molecules → Organisms → Templates → Screens`): импорты строго снизу-вверх,
  обязательный `Template` в каждом экране, запрет сырых контролов и фабрик (`el`/`createEl`/`createElement`/`box`),
  `innerHTML`, `.style.*` и Unicode-глифов вне `atoms/`, запрет фасадов-организмов (`{ children }`) и поиск мёртвых экспортов.
- **Стерильный 5-слойный CSS** (`01-figma-tokens.css` → `05-figma-templates.css`): `--*` объявляются только в файле
  токенов, запрет `#hex` и `rgb()/rgba()/hsl()/hsla()`, **единый хозяин скроллбара** в `02-figma-atoms.css`,
  токенизированные `font-size` и `border-radius`, запрет `#id` в слоях ДС и визуальных свойств в `*screen*.css`.

Для работы с Figma, пакетной выгрузки `figma-spec/` и сверки 1-в-1 Figma ↔ Код используется парный репозиторий
[`mylscompany/figma_sync`](https://github.com/mylscompany/figma_sync).

## Быстрый старт

Подробное описание слоёв и всех скриптов — в [README.md](README.md).

```powershell
npm test                 # 11 тестов (JS/TS + CSS + AMOT + Python AST)
npm run install-skill    # установка в ~/.agents/skills/amo-architecture и ~/.claude/skills/amo-architecture

# Строгий аудит проекта
node scripts/audit_amo.mjs --core-dir ./core/v2 --ui-dir ./ui --css-dir ./styles

# Постепенный перевод существующего проекта (храповик baseline)
node scripts/audit_amo.mjs --core-dir ./core/v2 --ui-dir ./ui --css-dir ./styles --baseline ./amo-baseline.json --update-baseline
node scripts/audit_amo.mjs --core-dir ./core/v2 --ui-dir ./ui --css-dir ./styles --baseline ./amo-baseline.json
```

## Лицензия

[MIT](LICENSE)
