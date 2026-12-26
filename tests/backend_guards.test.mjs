import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkBackendAmoLayers, checkBackendImport } from '../scripts/check_backend_amo_layers.mjs';
import { checkNoCycles } from '../scripts/check_no_cycles.mjs';
import { checkNoMagic } from '../scripts/check_no_magic.mjs';

test('checkBackendImport enforces layer matrix and pure molecules', () => {
  assert.equal(checkBackendImport('atoms/a.mjs', './b.mjs').ok, true);
  assert.equal(checkBackendImport('atoms/a.mjs', '../molecules/m/x.mjs').ok, false);
  assert.equal(checkBackendImport('molecules/g1/a.mjs', '../../atoms/x.mjs').ok, true);
  assert.equal(checkBackendImport('molecules/g1/a.mjs', './b.mjs').ok, true);
  assert.equal(checkBackendImport('molecules/g1/a.mjs', '../g2/b.mjs').ok, false);
  assert.equal(checkBackendImport('molecules/g1/a.mjs', 'node:fs').ok, false);
  assert.equal(checkBackendImport('molecules/g1/a.mjs', 'node:crypto').ok, true);
  assert.equal(checkBackendImport('organisms/o1/a.mjs', '../../molecules/g1/b.mjs').ok, true);
  assert.equal(checkBackendImport('organisms/o1/a.mjs', '../o2/b.mjs').ok, false);
  assert.equal(checkBackendImport('atoms/a.mjs', '../../outside.mjs').ok, false);
});

test('checkBackendAmoLayers flags stray top-level files and bad imports', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'amo-be-'));
  try {
    fs.mkdirSync(path.join(tmp, 'atoms'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'molecules', 'billing'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'stray.mjs'), 'export const x = 1;\n');
    fs.writeFileSync(path.join(tmp, 'atoms', 'a.mjs'), "import { b } from '../molecules/billing/b.mjs';\n");
    fs.writeFileSync(path.join(tmp, 'molecules', 'billing', 'b.mjs'), "import fs from 'node:fs';\nexport const b = 1;\n");

    const res = checkBackendAmoLayers({ coreDir: tmp });
    assert.equal(res.ok, false);
    assert.equal(res.violations.length, 3);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('checkNoCycles detects dependency cycles and ignores acyclic graphs', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'amo-cyc-'));
  try {
    fs.writeFileSync(path.join(tmp, 'a.mjs'), "import './b.mjs';\n");
    fs.writeFileSync(path.join(tmp, 'b.mjs'), "export const b = 1;\n");
    assert.equal(checkNoCycles({ dir: tmp }).ok, true);

    fs.writeFileSync(path.join(tmp, 'b.mjs'), "import './a.mjs';\n");
    const res = checkNoCycles({ dir: tmp });
    assert.equal(res.ok, false);
    assert.equal(res.cycles.length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('checkNoMagic enforces maxLines, SQL isolation, sqlite confinement, and LIMITS', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'amo-mag-'));
  try {
    fs.mkdirSync(path.join(tmp, 'atoms', 'store'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'organisms', 'api'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'atoms', 'store', 'queries.mjs'), "export const q = 'SELECT id FROM tasks';\n");
    fs.writeFileSync(
      path.join(tmp, 'organisms', 'api', 'bad.mjs'),
      "import { DatabaseSync } from 'node:sqlite';\nconst s = 'SELECT * FROM users';\n" + 'const x = 1;\n'.repeat(12),
    );
    const limitsFile = path.join(tmp, 'limits.mjs');
    fs.writeFileSync(limitsFile, "export const LIMITS = { BAD: { value: 10, unit: '', reason: 'short' } };\n");

    const res = await checkNoMagic({ coreDir: tmp, maxLines: 10, limitsFile });
    assert.equal(res.ok, false);
    assert.equal(res.oversizeFiles.length, 1);
    assert.equal(res.rawSql.length, 1);
    assert.equal(res.sqliteLeaks.length, 1);
    assert.equal(res.limitsViolations.length, 2);

    const goodLimitsFile = path.join(tmp, 'limits-good.mjs');
    fs.writeFileSync(
      goodLimitsFile,
      "export const LIMITS = { PAGE: { value: 50, unit: 'rows', reason: 'Matches viewport height budget' } };\n",
    );
    const res2 = await checkNoMagic({
      coreDir: tmp,
      maxLines: 100,
      sqliteAllow: ['organisms/api/bad.mjs'],
      limitsFile: goodLimitsFile,
    });
    assert.equal(res2.oversizeFiles.length, 0);
    assert.equal(res2.sqliteLeaks.length, 0);
    assert.equal(res2.limitsViolations.length, 0);
    assert.equal(res2.rawSql.length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
