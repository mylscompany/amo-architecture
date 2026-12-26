import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { auditAmo } from '../scripts/audit_amo.mjs';

test('auditAmo supports strict mode and ratchet baseline mode with AMOT metrics', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'amo-audit-'));
  try {
    const coreDir = path.join(tmp, 'core', 'v2');
    const uiDir = path.join(tmp, 'ui');
    const cssDir = path.join(tmp, 'styles');
    const baselinePath = path.join(tmp, 'baseline.json');

    fs.mkdirSync(path.join(coreDir, 'atoms'), { recursive: true });
    fs.mkdirSync(path.join(uiDir, 'screens', 'home'), { recursive: true });
    fs.mkdirSync(cssDir, { recursive: true });

    fs.writeFileSync(path.join(coreDir, 'atoms', 'a.mjs'), 'export const a = 1;\n');
    fs.writeFileSync(path.join(uiDir, 'screens', 'home', 'index.js'), 'export const h = "<button>x</button>";\n');
    fs.writeFileSync(path.join(cssDir, '01-figma-tokens.css'), ':root { --bg: #fff; }\n');
    fs.writeFileSync(path.join(cssDir, '02-figma-atoms.css'), '.a { background: var(--bg); }\n');

    const strict = await auditAmo({ coreDir, uiDir, cssDir });
    assert.equal(strict.ok, false);
    assert.equal(strict.mode, 'strict');
    assert.equal(strict.counts.rawControls, 1);
    assert.equal(strict.counts.missingTemplates, 2); // screen missing template + no templates/ dir

    const updated = await auditAmo({ coreDir, uiDir, cssDir, baselinePath, updateBaseline: true });
    assert.equal(updated.ok, true);
    assert.equal(updated.mode, 'baseline-updated');
    assert.equal(fs.existsSync(baselinePath), true);

    const ratchetOk = await auditAmo({ coreDir, uiDir, cssDir, baselinePath });
    assert.equal(ratchetOk.ok, true);
    assert.equal(ratchetOk.mode, 'ratchet');
    assert.equal(ratchetOk.regressions.length, 0);

    fs.writeFileSync(
      path.join(cssDir, '03-figma-molecules.css'),
      '.m { color: rgba(0, 0, 0, 0.5); scrollbar-width: none; font-size: 13px; }\n',
    );
    const ratchetFail = await auditAmo({ coreDir, uiDir, cssDir, baselinePath });
    assert.equal(ratchetFail.ok, false);
    assert.equal(ratchetFail.regressions.length, 3); // rawFuncColors + scrollbarOverrides + untokenizedSizes
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
