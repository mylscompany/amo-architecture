#!/usr/bin/env node
/**
 * Portable backend AMO layer-boundary guard.
 *
 * Matrix:
 *   - Top-level dirs under coreDir: atoms | molecules | organisms | guards | tests
 *   - atoms/**             -> node:*, atoms/**
 *   - molecules/<group>/** -> pure node:*, atoms/**, own molecules/<group>/**
 *   - organisms/<group>/** -> node:*, atoms/**, molecules/**, own organisms/<group>/**
 *
 * Usage:
 *   node check_backend_amo_layers.mjs --core-dir <path>
 */

import { existsSync, readFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractImportSpecifiers, walkFiles } from './lib/module-graph.mjs';

const ALLOWED_TOP_DIRS = new Set(['atoms', 'molecules', 'organisms', 'guards', 'tests']);
const FORBIDDEN_MOLECULE_NODE_IMPORTS = new Set([
  'node:fs',
  'node:fs/promises',
  'node:child_process',
  'node:http',
  'node:https',
  'node:net',
  'node:tls',
  'node:worker_threads',
  'node:sqlite',
]);
const BACKEND_EXTS = ['.mjs', '.js', '.ts'];

function parseLayer(relPath) {
  const parts = relPath.split('/');
  const top = parts[0];
  const group = (top === 'molecules' || top === 'organisms') && parts.length >= 3 ? parts[1] : null;
  return { top, group };
}

export function checkBackendImport(fromRel, spec) {
  const normFrom = fromRel.replaceAll('\\', '/');
  const from = parseLayer(normFrom);

  if (!ALLOWED_TOP_DIRS.has(from.top)) {
    return {
      ok: false,
      reason: `${normFrom}: file is not under atoms/, molecules/, organisms/, guards/, or tests/`,
    };
  }

  if (from.top === 'guards' || from.top === 'tests') {
    return { ok: true };
  }

  if (spec.startsWith('node:')) {
    if (from.top === 'molecules' && FORBIDDEN_MOLECULE_NODE_IMPORTS.has(spec)) {
      return {
        ok: false,
        reason: `${normFrom} -> "${spec}": pure molecules/** must not perform direct I/O via ${spec}`,
      };
    }
    return { ok: true };
  }

  if (!spec.startsWith('.')) {
    return { ok: true };
  }

  const targetRel = posix.normalize(posix.join(posix.dirname(normFrom), spec));
  if (targetRel.startsWith('../')) {
    return {
      ok: false,
      reason: `${normFrom} -> ${targetRel}: imports outside coreDir are forbidden`,
    };
  }

  const target = parseLayer(targetRel);

  if (from.top === 'atoms' && target.top !== 'atoms') {
    return { ok: false, reason: `${normFrom} -> ${targetRel}: atoms/** may only import atoms/**` };
  }
  if (from.top === 'molecules') {
    if (target.top !== 'atoms' && target.top !== 'molecules') {
      return {
        ok: false,
        reason: `${normFrom} -> ${targetRel}: molecules/** may only import atoms/** or own molecules/<group>/**`,
      };
    }
    if (target.top === 'molecules' && from.group && target.group && from.group !== target.group) {
      return {
        ok: false,
        reason: `${normFrom} -> ${targetRel}: cross-group molecule import (${from.group} -> ${target.group}) is forbidden`,
      };
    }
  }
  if (from.top === 'organisms') {
    if (target.top !== 'atoms' && target.top !== 'molecules' && target.top !== 'organisms') {
      return {
        ok: false,
        reason: `${normFrom} -> ${targetRel}: organisms/** may only import atoms/, molecules/, or own organisms/<group>/**`,
      };
    }
    if (target.top === 'organisms' && from.group && target.group && from.group !== target.group) {
      return {
        ok: false,
        reason: `${normFrom} -> ${targetRel}: cross-group organism import (${from.group} -> ${target.group}) is forbidden`,
      };
    }
  }
  return { ok: true };
}

export function checkBackendAmoLayers({ coreDir, extensions = BACKEND_EXTS }) {
  const absCoreDir = resolve(coreDir);
  if (!existsSync(absCoreDir)) {
    return { ok: true, coreDir: absCoreDir, filesChecked: 0, violations: [] };
  }
  const files = walkFiles(absCoreDir, extensions);
  const violations = [];

  for (const rel of files) {
    const from = parseLayer(rel);
    if (!ALLOWED_TOP_DIRS.has(from.top)) {
      violations.push(`${rel}: file is outside atoms/, molecules/, organisms/, guards/, tests/`);
      continue;
    }
    if (from.top === 'guards' || from.top === 'tests') continue;
    const src = readFileSync(resolve(absCoreDir, rel), 'utf8');
    for (const spec of extractImportSpecifiers(src)) {
      const res = checkBackendImport(rel, spec);
      if (!res.ok) violations.push(res.reason);
    }
  }

  return {
    ok: violations.length === 0,
    coreDir: absCoreDir,
    filesChecked: files.length,
    violations,
  };
}

function parseArgs(argv) {
  let coreDir = './core/v2';
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--core-dir' && argv[i + 1]) coreDir = argv[++i];
  }
  return { coreDir };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { coreDir } = parseArgs(process.argv.slice(2));
  const result = checkBackendAmoLayers({ coreDir });
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
