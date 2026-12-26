/**
 * Shared zero-dependency helpers for AMO/AMOT module-graph checks.
 */

import { existsSync, readdirSync } from 'node:fs';
import { posix, relative, resolve } from 'node:path';

export const DEFAULT_JS_EXTS = ['.js', '.mjs', '.ts', '.tsx', '.jsx'];

const COMMENT_OR_STRING_RE =
  /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g;
const STATIC_IMPORT_RE = /(?:import|export)\s+(?!type\b)(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const DYNAMIC_IMPORT_RE = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

export function walkFiles(dir, extensions = DEFAULT_JS_EXTS, rootDir = dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
    const abs = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(abs, extensions, rootDir));
    } else if (entry.isFile() && extensions.some((ext) => entry.name.endsWith(ext))) {
      out.push(relative(rootDir, abs).replaceAll('\\', '/'));
    }
  }
  return out;
}

/** String-safe comment stripper: keeps strings intact (e.g. 'https://...') and preserves line numbers. */
export function stripComments(source) {
  return source.replace(COMMENT_OR_STRING_RE, (m) =>
    m.startsWith('/') ? m.replace(/[^\n]/g, ' ') : m,
  );
}

/** Blanks comments AND string/template literal bodies (preserving newlines). */
export function stripCommentsAndStrings(source) {
  return source.replace(COMMENT_OR_STRING_RE, (m) => m.replace(/[^\n]/g, ' '));
}

export function extractImportSpecifiers(source) {
  const cleaned = stripComments(source);
  const specs = [];
  let m;
  STATIC_IMPORT_RE.lastIndex = 0;
  while ((m = STATIC_IMPORT_RE.exec(cleaned)) !== null) {
    specs.push(m[1]);
  }
  DYNAMIC_IMPORT_RE.lastIndex = 0;
  while ((m = DYNAMIC_IMPORT_RE.exec(cleaned)) !== null) {
    specs.push(m[1]);
  }
  return [...new Set(specs)];
}

export function resolveRelativeModule(fromRel, spec, fileSet) {
  if (!spec || !spec.startsWith('.')) return null;
  const base = posix.normalize(posix.join(posix.dirname(fromRel), spec));
  if (fileSet.has(base)) return base;
  for (const ext of DEFAULT_JS_EXTS) {
    if (fileSet.has(base + ext)) return base + ext;
  }
  for (const ext of DEFAULT_JS_EXTS) {
    const idx = posix.join(base, `index${ext}`);
    if (fileSet.has(idx)) return idx;
  }
  return null;
}
