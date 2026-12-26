#!/usr/bin/env node
/**
 * Portable Law 7 guard:
 *   1. File line-count cap (default 600) across atoms/, molecules/, organisms/.
 *   2. Raw SQL statements forbidden outside sqlDir (default atoms/store).
 *   3. node:sqlite / DatabaseSync forbidden outside sqliteAllow.
 *   4. Optional LIMITS registry validation ({ value: number, unit: string, reason: >=10 chars }).
 *
 * Usage:
 *   node check_no_magic.mjs --core-dir <path> [--max-lines 600] [--sql-dir atoms/store] [--sqlite-allow a.mjs,b.mjs] [--limits-file <path>]
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stripComments, walkFiles } from './lib/module-graph.mjs';

const SOURCE_LAYERS = ['atoms', 'molecules', 'organisms'];
const SOURCE_EXTS = ['.js', '.mjs', '.ts'];

const RAW_SQL_RE =
  /['"`]\s*(?:SELECT\s+[\s\S]+?\s+FROM\s+[A-Za-z_(]|INSERT\s+(?:OR\s+\w+\s+)?INTO\s+[A-Za-z_]|UPDATE\s+[A-Za-z_]\w*\s+SET\b|DELETE\s+FROM\s+[A-Za-z_]|CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?(?:TABLE|UNIQUE\s+INDEX|INDEX)\b|ALTER\s+TABLE\b|DROP\s+(?:TABLE|INDEX)\b)/;
const PRAGMA_RE =
  /\bPRAGMA\s+(?:quick_check|integrity_check|wal_checkpoint|table_info|busy_timeout|cache_size|foreign_keys|journal_mode|synchronous|user_version)\b/i;
const SQLITE_RE = /['"]node:sqlite['"]|\bDatabaseSync\b/;

export async function checkNoMagic({
  coreDir,
  maxLines = 600,
  sqlDir = 'atoms/store',
  sqliteAllow = [],
  limitsFile = null,
}) {
  const absCoreDir = resolve(coreDir);
  const normSqlDir = sqlDir.replaceAll('\\', '/').replace(/\/+$/, '') + '/';
  const allowSet = new Set(sqliteAllow.map((s) => s.replaceAll('\\', '/').trim()).filter(Boolean));

  const oversizeFiles = [];
  const rawSql = [];
  const sqliteLeaks = [];
  const limitsViolations = [];

  let filesChecked = 0;

  if (existsSync(absCoreDir)) {
    for (const layer of SOURCE_LAYERS) {
      const layerDir = resolve(absCoreDir, layer);
      if (!existsSync(layerDir)) continue;
      for (const relInLayer of walkFiles(layerDir, SOURCE_EXTS)) {
        const rel = `${layer}/${relInLayer}`.replaceAll('\\', '/');
        filesChecked += 1;
        const abs = resolve(absCoreDir, rel);
        const raw = readFileSync(abs, 'utf8');
        const lineCount = raw.split(/\r?\n/).length;
        if (lineCount > maxLines) {
          oversizeFiles.push(`${rel}: ${lineCount} lines (max ${maxLines})`);
        }

        const cleaned = stripComments(raw);
        if (!rel.startsWith(normSqlDir)) {
          if (RAW_SQL_RE.test(cleaned) || PRAGMA_RE.test(cleaned)) {
            rawSql.push(`${rel}: raw SQL/PRAGMA outside ${normSqlDir}`);
          }
        }
        if (SQLITE_RE.test(cleaned) && !allowSet.has(rel)) {
          sqliteLeaks.push(`${rel}: node:sqlite/DatabaseSync outside allowed files`);
        }
      }
    }
  }

  if (limitsFile) {
    const absLimits = resolve(limitsFile);
    if (!existsSync(absLimits)) {
      limitsViolations.push(`limits file not found: ${absLimits}`);
    } else {
      const mod = await import(pathToFileURL(absLimits).href);
      const limits = mod?.LIMITS;
      if (!limits || typeof limits !== 'object' || Object.keys(limits).length === 0) {
        limitsViolations.push(`${absLimits}: missing or empty LIMITS export`);
      } else {
        for (const [key, entry] of Object.entries(limits)) {
          if (typeof entry?.value !== 'number' || !Number.isFinite(entry.value)) {
            limitsViolations.push(`LIMITS.${key}: value must be a finite number`);
          }
          if (typeof entry?.unit !== 'string' || entry.unit.trim().length === 0) {
            limitsViolations.push(`LIMITS.${key}: unit must be a non-empty string`);
          }
          if (typeof entry?.reason !== 'string' || entry.reason.trim().length < 10) {
            limitsViolations.push(`LIMITS.${key}: reason must be at least 10 characters`);
          }
        }
      }
    }
  }

  const ok =
    oversizeFiles.length === 0 &&
    rawSql.length === 0 &&
    sqliteLeaks.length === 0 &&
    limitsViolations.length === 0;

  return {
    ok,
    coreDir: absCoreDir,
    filesChecked,
    maxLines,
    sqlDir: normSqlDir,
    oversizeFiles,
    rawSql,
    sqliteLeaks,
    limitsViolations,
  };
}

function parseArgs(argv) {
  const args = {
    coreDir: './core/v2',
    maxLines: 600,
    sqlDir: 'atoms/store',
    sqliteAllow: [],
    limitsFile: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--core-dir' && argv[i + 1]) args.coreDir = argv[++i];
    else if (argv[i] === '--max-lines' && argv[i + 1]) args.maxLines = Number(argv[++i]);
    else if (argv[i] === '--sql-dir' && argv[i + 1]) args.sqlDir = argv[++i];
    else if (argv[i] === '--sqlite-allow' && argv[i + 1]) {
      args.sqliteAllow = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    } else if (argv[i] === '--limits-file' && argv[i + 1]) args.limitsFile = argv[++i];
  }
  return args;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const result = await checkNoMagic(args);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
