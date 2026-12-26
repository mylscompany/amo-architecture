#!/usr/bin/env node
/**
 * Portable dependency-cycle detector (3-color DFS over relative imports).
 *
 * Usage:
 *   node check_no_cycles.mjs --dir <path>
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_JS_EXTS, extractImportSpecifiers, resolveRelativeModule, walkFiles } from './lib/module-graph.mjs';

const WHITE = 0;
const GRAY = 1;
const BLACK = 2;

export function findCycles(graph) {
  const color = new Map();
  const stack = [];
  const cycles = [];
  const seenKeys = new Set();

  for (const node of [...graph.keys()].sort()) {
    color.set(node, WHITE);
  }

  function dfs(node) {
    color.set(node, GRAY);
    stack.push(node);

    const neighbors = [...(graph.get(node) ?? [])].sort();
    for (const next of neighbors) {
      const state = color.get(next) ?? WHITE;
      if (state === GRAY) {
        const idx = stack.indexOf(next);
        const cycle = [...stack.slice(idx), next];
        const key = cycle.join(' -> ');
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          cycles.push(key);
        }
      } else if (state === WHITE) {
        dfs(next);
      }
    }

    stack.pop();
    color.set(node, BLACK);
  }

  for (const node of [...graph.keys()].sort()) {
    if ((color.get(node) ?? WHITE) === WHITE) dfs(node);
  }

  return cycles;
}

export function checkNoCycles({ dir, extensions = DEFAULT_JS_EXTS }) {
  const absDir = resolve(dir);
  if (!existsSync(absDir)) {
    return { ok: true, dir: absDir, filesChecked: 0, cycles: [] };
  }
  const files = walkFiles(absDir, extensions);
  const fileSet = new Set(files);
  const graph = new Map();

  for (const rel of files) {
    const src = readFileSync(resolve(absDir, rel), 'utf8');
    const deps = extractImportSpecifiers(src)
      .map((spec) => resolveRelativeModule(rel, spec, fileSet))
      .filter((t) => t !== null);
    graph.set(rel, [...new Set(deps)]);
  }

  const cycles = findCycles(graph);
  return {
    ok: cycles.length === 0,
    dir: absDir,
    filesChecked: files.length,
    cycles,
  };
}

function parseArgs(argv) {
  let dir = './core/v2';
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dir' && argv[i + 1]) dir = argv[++i];
  }
  return { dir };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { dir } = parseArgs(process.argv.slice(2));
  const result = checkNoCycles({ dir });
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
