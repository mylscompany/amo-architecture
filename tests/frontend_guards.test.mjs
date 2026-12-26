import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkUiAmoLayers, checkUiImport } from '../scripts/check_ui_amo_layers.mjs';
import { checkCssTokens } from '../scripts/check_css_tokens.mjs';

test('checkUiImport enforces strict 5-layer AMOT rules', () => {
  assert.equal(checkUiImport('atoms/button.js', './icon.js').ok, true);
  assert.equal(checkUiImport('atoms/button.js', '../molecules/card.js').ok, false);
  assert.equal(checkUiImport('molecules/card.js', '../atoms/badge.js').ok, true);
  assert.equal(checkUiImport('molecules/card.js', '../organisms/board.js').ok, false);
  assert.equal(checkUiImport('organisms/board.js', '../templates/shell.js').ok, false);
  assert.equal(checkUiImport('templates/shell.js', '../organisms/sidebar.js').ok, true);
  assert.equal(checkUiImport('templates/shell.js', '../screens/home/index.js').ok, false);
  assert.equal(checkUiImport('screens/board/index.js', '../../templates/shell.js').ok, true);
  assert.equal(checkUiImport('screens/board/index.js', '../settings/index.js').ok, false);
  assert.equal(checkUiImport('atoms/a.js', '../../outside.js').ok, false);
});

test('checkUiAmoLayers passes a sterile AMOT tree and flags every violation type', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'amot-ui-'));
  try {
    for (const d of ['atoms', 'molecules', 'organisms', 'templates', 'screens/board']) {
      fs.mkdirSync(path.join(tmp, d), { recursive: true });
    }
    fs.writeFileSync(path.join(tmp, 'atoms/btn.js'), "export const Btn = () => '<button></button>';\n");
    fs.writeFileSync(path.join(tmp, 'molecules/card.js'), "import { Btn } from '../atoms/btn.js';\nexport const Card = () => Btn();\n");
    fs.writeFileSync(path.join(tmp, 'organisms/sidebar.js'), "import { Card } from '../molecules/card.js';\nexport const Sidebar = () => Card();\n");
    fs.writeFileSync(path.join(tmp, 'templates/shell.js'), "import { Sidebar } from '../organisms/sidebar.js';\nexport const Shell = () => Sidebar();\n");
    fs.writeFileSync(path.join(tmp, 'screens/board/index.js'), "import { Shell } from '../../templates/shell.js';\nexport const Board = () => Shell();\n");

    const clean = checkUiAmoLayers({ uiDir: tmp });
    assert.equal(clean.ok, true);

    // Seed violations across layers
    fs.writeFileSync(path.join(tmp, 'molecules/unused.js'), 'export function UnusedMol() { return "▾"; }\n');
    fs.writeFileSync(path.join(tmp, 'organisms/facade.js'), 'export function BadOrg({ children }) { return createEl("input"); }\n');
    fs.writeFileSync(path.join(tmp, 'screens/board/bad.js'), "export function Bad() { el.innerHTML = 'x'; el.style.color = 'red'; return el('button'); }\n");

    const dirty = checkUiAmoLayers({ uiDir: tmp });
    assert.equal(dirty.ok, false);
    assert.equal(dirty.glyphViolations.length, 1);
    assert.equal(dirty.deadExports.length, 2); // UnusedMol + BadOrg
    assert.equal(dirty.facadeOrganisms.length, 1);
    assert.equal(dirty.rawControlViolations.length, 2); // facade factory + bad screen factory
    assert.equal(dirty.innerHtmlViolations.length, 1);
    assert.equal(dirty.inlineStyleViolations.length, 1);
    assert.equal(dirty.missingTemplateInScreens.length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('checkCssTokens enforces sterile 5-layer AMOT CSS rules', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'amot-css-'));
  try {
    const cssDir = path.join(tmp, 'styles');
    const markupDir = path.join(tmp, 'ui');
    fs.mkdirSync(cssDir, { recursive: true });
    fs.mkdirSync(markupDir, { recursive: true });

    fs.writeFileSync(
      path.join(cssDir, '01-figma-tokens.css'),
      '@font-face { font-family: "Inter"; src: url("/inter.ttf") format("truetype"); }\n:root { --color-bg: #fff; --color-fg: #111; --fs-md: 14px; --r-sm: 6px; --space-2: 2px; }\n',
    );
    fs.writeFileSync(
      path.join(cssDir, '02-figma-atoms.css'),
      '.atom-btn--primary:hover { background: var(--color-bg); color: var(--color-fg); font-size: var(--fs-md); border-radius: calc(var(--r-sm) + var(--space-2)); }\n* { scrollbar-width: thin; }\n',
    );
    fs.writeFileSync(path.join(markupDir, 'view.js'), 'export const c = (t) => `atom-btn--${t}`;\n');

    const clean = checkCssTokens({ cssDir, markupDir, checkDeadClasses: true });
    assert.equal(clean.ok, true);
    assert.deepEqual(clean.rogueVarDeclarations, []);
    assert.deepEqual(clean.untokenizedSizes, []);
    assert.deepEqual(clean.deadClasses, []);

    fs.writeFileSync(
      path.join(cssDir, '03-figma-molecules.css'),
      '#hero .mol { --local: 1px; color: rgba(0, 0, 0, 0.5); font-size: 13px; border-radius: 5px; scrollbar-width: none; border-color: #ff0000; background: var(--nope); }\n',
    );
    fs.writeFileSync(path.join(cssDir, '06-screens.css'), '.scr { background: var(--color-bg); }\n');

    const dirty = checkCssTokens({ cssDir, markupDir, checkDeadClasses: true });
    assert.equal(dirty.ok, false);
    assert.equal(dirty.rogueVarDeclarations.length, 1);
    assert.equal(dirty.undeclaredVars.length, 1);
    assert.equal(dirty.rawHexColors.length, 1);
    assert.equal(dirty.rawFuncColors.length, 1);
    assert.equal(dirty.scrollbarViolations.length, 1);
    assert.equal(dirty.untokenizedSizes.length, 2); // font-size + border-radius
    assert.equal(dirty.screenSelectorViolations.length, 2); // #hero in 03 + visual in 06-screens.css
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
