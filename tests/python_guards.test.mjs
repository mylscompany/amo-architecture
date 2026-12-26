import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'check_python_amo_layers.py');

function findPython() {
  for (const bin of ['py', 'python3', 'python']) {
    const res = spawnSync(bin, ['--version'], { encoding: 'utf8' });
    if (!res.error && res.status === 0) return bin;
  }
  throw new Error('No Python interpreter found (tried py, python3, python)');
}

test('check_python_amo_layers.py enforces clean vs violating Python AMO packages', () => {
  const pythonBin = findPython();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'amo-py-'));
  try {
    const pkg = path.join(tmp, 'my_pkg');
    for (const d of ['atoms', 'molecules/a', 'molecules/b', 'organisms/api']) {
      fs.mkdirSync(path.join(pkg, d), { recursive: true });
    }
    fs.writeFileSync(path.join(pkg, 'atoms/core.py'), 'VALUE = 1\n');
    fs.writeFileSync(path.join(pkg, 'molecules/a/logic.py'), 'from my_pkg.atoms.core import VALUE\n');
    fs.writeFileSync(path.join(pkg, 'organisms/api/srv.py'), 'from my_pkg.molecules.a.logic import VALUE\n');

    const clean = spawnSync(pythonBin, [scriptPath, '--src-dir', tmp, '--package', 'my_pkg'], { encoding: 'utf8' });
    assert.equal(clean.status, 0, clean.stderr || clean.stdout);
    assert.equal(JSON.parse(clean.stdout).ok, true);

    fs.writeFileSync(path.join(pkg, 'atoms/bad.py'), 'from my_pkg.organisms.api.srv import VALUE\n');
    fs.writeFileSync(path.join(pkg, 'molecules/a/bad_io.py'), 'import sqlite3\nfrom my_pkg.molecules.b import x\n');

    const dirty = spawnSync(pythonBin, [scriptPath, '--src-dir', tmp, '--package', 'my_pkg'], { encoding: 'utf8' });
    assert.equal(dirty.status, 1);
    const parsed = JSON.parse(dirty.stdout);
    assert.equal(parsed.ok, false);
    assert.equal(parsed.violations.length, 3);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
