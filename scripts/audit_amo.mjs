#!/usr/bin/env node
/**
 * Unified AMO / AMOT architecture audit (JS/TS backend + Python backend + Visual AMOT + CSS + ratchet baseline).
 *
 * Usage:
 *   node audit_amo.mjs [--core-dir ./core/v2] [--py-src-dir ./src] [--py-package pkg]
 *     [--ui-dir ./ui] [--atomic-registry ./ui/atomic.ts] [--css-dir ./styles]
 *     [--markup-dir ./ui] [--check-dead-classes] [--max-lines 600]
 *     [--sql-dir atoms/store] [--sqlite-allow a.mjs,b.mjs] [--limits-file <path>]
 *     [--tokens-file <name>] [--atoms-css 02-figma-atoms.css]
 *     [--allow-button-molecules a.js,b.js] [--legacy-no-templates]
 *     [--allow-raw-sizes] [--allow-scoped-vars] [--skip-dead-exports]
 *     [--baseline <file>] [--update-baseline]
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBackendAmoLayers } from './check_backend_amo_layers.mjs';
import { checkNoCycles } from './check_no_cycles.mjs';
import { checkNoMagic } from './check_no_magic.mjs';
import { checkUiAmoLayers } from './check_ui_amo_layers.mjs';
import { checkCssTokens } from './check_css_tokens.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PY_GUARD = resolve(HERE, 'check_python_amo_layers.py');

function runPythonAmoLayers({ pySrcDir, pyPackage }) {
  const args = [PY_GUARD, '--src-dir', resolve(pySrcDir)];
  if (pyPackage) args.push('--package', pyPackage);
  for (const bin of ['py', 'python3', 'python']) {
    const res = spawnSync(bin, args, { encoding: 'utf8' });
    if (res.error && res.error.code === 'ENOENT') continue;
    const out = String(res.stdout || '').trim();
    if (!out) {
      return { ok: false, srcDir: resolve(pySrcDir), filesChecked: 0, violations: [`python guard failed: ${res.stderr || res.status}`] };
    }
    return JSON.parse(out);
  }
  return { ok: false, srcDir: resolve(pySrcDir), filesChecked: 0, violations: ['No Python interpreter (py/python3/python) found'] };
}

export async function auditAmo({
  coreDir = null,
  pySrcDir = null,
  pyPackage = null,
  uiDir = null,
  atomicRegistry = null,
  cssDir = null,
  markupDir = null,
  maxLines = 600,
  sqlDir = 'atoms/store',
  sqliteAllow = [],
  limitsFile = null,
  tokensFile = null,
  atomsCssFile = '02-figma-atoms.css',
  allowButtonMolecules = [],
  requireTemplates = true,
  allowRawSizes = false,
  allowScopedVars = false,
  checkDeadClasses = false,
  checkDeadExports = true,
  baselinePath = null,
  updateBaseline = false,
} = {}) {
  const report = {
    backendLayers: null,
    backendCycles: null,
    noMagic: null,
    pythonLayers: null,
    uiLayers: null,
    uiCycles: null,
    cssTokens: null,
  };

  if (coreDir && existsSync(resolve(coreDir))) {
    report.backendLayers = checkBackendAmoLayers({ coreDir });
    report.backendCycles = checkNoCycles({ dir: coreDir });
    report.noMagic = await checkNoMagic({ coreDir, maxLines, sqlDir, sqliteAllow, limitsFile });
  }

  if (pySrcDir && existsSync(resolve(pySrcDir))) {
    report.pythonLayers = runPythonAmoLayers({ pySrcDir, pyPackage });
  }

  if (uiDir && existsSync(resolve(uiDir))) {
    report.uiLayers = checkUiAmoLayers({
      uiDir,
      atomicRegistry,
      requireTemplates,
      allowButtonMolecules,
      checkDeadExports,
    });
    report.uiCycles = checkNoCycles({ dir: uiDir });
  }

  if (cssDir && existsSync(resolve(cssDir))) {
    report.cssTokens = checkCssTokens({
      cssDir,
      tokensFile,
      atomsCssFile,
      markupDir: markupDir || uiDir,
      checkDeadClasses,
      allowRawSizes,
      allowScopedVars,
    });
  }

  const counts = {
    backendImports: report.backendLayers?.violations.length ?? 0,
    pythonImports: report.pythonLayers?.violations.length ?? 0,
    cycles: (report.backendCycles?.cycles.length ?? 0) + (report.uiCycles?.cycles.length ?? 0),
    oversizeFiles: report.noMagic?.oversizeFiles.length ?? 0,
    rawSql: report.noMagic?.rawSql.length ?? 0,
    sqliteLeaks: report.noMagic?.sqliteLeaks.length ?? 0,
    limitsViolations: report.noMagic?.limitsViolations.length ?? 0,
    uiImports: report.uiLayers?.importViolations.length ?? 0,
    atomicRegistry: report.uiLayers?.atomicRegistryViolations.length ?? 0,
    rawControls: report.uiLayers?.rawControlViolations.length ?? 0,
    innerHtml: report.uiLayers?.innerHtmlViolations.length ?? 0,
    inlineStyles: report.uiLayers?.inlineStyleViolations.length ?? 0,
    glyphs: report.uiLayers?.glyphViolations.length ?? 0,
    facadeOrganisms: report.uiLayers?.facadeOrganisms.length ?? 0,
    missingTemplates: report.uiLayers?.missingTemplateInScreens.length ?? 0,
    deadExports: report.uiLayers?.deadExports.length ?? 0,
    rogueVars: report.cssTokens?.rogueVarDeclarations.length ?? 0,
    undeclaredVars: report.cssTokens?.undeclaredVars.length ?? 0,
    rawHex: report.cssTokens?.rawHexColors.length ?? 0,
    rawFuncColors: report.cssTokens?.rawFuncColors.length ?? 0,
    scrollbarOverrides: report.cssTokens?.scrollbarViolations.length ?? 0,
    untokenizedSizes: report.cssTokens?.untokenizedSizes.length ?? 0,
    screenSelectors: report.cssTokens?.screenSelectorViolations.length ?? 0,
    deadClasses: report.cssTokens?.deadClasses.length ?? 0,
  };

  const totalViolations = Object.values(counts).reduce((sum, n) => sum + n, 0);
  const regressions = [];
  let baselineUsed = false;

  if (baselinePath) {
    const absBaseline = resolve(baselinePath);
    if (updateBaseline) {
      mkdirSync(dirname(absBaseline), { recursive: true });
      writeFileSync(
        absBaseline,
        JSON.stringify({ updatedAt: new Date().toISOString(), counts }, null, 2) + '\n',
        'utf8',
      );
      return {
        ok: true,
        mode: 'baseline-updated',
        baselinePath: absBaseline,
        totalViolations,
        counts,
        regressions: [],
        report,
      };
    }

    if (existsSync(absBaseline)) {
      baselineUsed = true;
      const saved = JSON.parse(readFileSync(absBaseline, 'utf8'));
      const savedCounts = saved?.counts || {};
      for (const [metric, actual] of Object.entries(counts)) {
        const limit = typeof savedCounts[metric] === 'number' ? savedCounts[metric] : 0;
        if (actual > limit) {
          regressions.push({ metric, baseline: limit, actual, delta: actual - limit });
        }
      }
    }
  }

  const ok = baselineUsed ? regressions.length === 0 : totalViolations === 0;
  return {
    ok,
    mode: baselineUsed ? 'ratchet' : 'strict',
    baselinePath: baselinePath ? resolve(baselinePath) : null,
    totalViolations,
    counts,
    regressions,
    report,
  };
}

function parseArgs(argv) {
  const args = {
    coreDir: null,
    pySrcDir: null,
    pyPackage: null,
    uiDir: null,
    atomicRegistry: null,
    cssDir: null,
    markupDir: null,
    maxLines: 600,
    sqlDir: 'atoms/store',
    sqliteAllow: [],
    limitsFile: null,
    tokensFile: null,
    atomsCssFile: '02-figma-atoms.css',
    allowButtonMolecules: [],
    requireTemplates: true,
    allowRawSizes: false,
    allowScopedVars: false,
    checkDeadClasses: false,
    checkDeadExports: true,
    baselinePath: null,
    updateBaseline: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--core-dir' && argv[i + 1]) args.coreDir = argv[++i];
    else if (argv[i] === '--py-src-dir' && argv[i + 1]) args.pySrcDir = argv[++i];
    else if (argv[i] === '--py-package' && argv[i + 1]) args.pyPackage = argv[++i];
    else if (argv[i] === '--ui-dir' && argv[i + 1]) args.uiDir = argv[++i];
    else if (argv[i] === '--atomic-registry' && argv[i + 1]) args.atomicRegistry = argv[++i];
    else if (argv[i] === '--css-dir' && argv[i + 1]) args.cssDir = argv[++i];
    else if (argv[i] === '--markup-dir' && argv[i + 1]) args.markupDir = argv[++i];
    else if (argv[i] === '--max-lines' && argv[i + 1]) args.maxLines = Number(argv[++i]);
    else if (argv[i] === '--sql-dir' && argv[i + 1]) args.sqlDir = argv[++i];
    else if (argv[i] === '--sqlite-allow' && argv[i + 1]) {
      args.sqliteAllow = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    } else if (argv[i] === '--limits-file' && argv[i + 1]) args.limitsFile = argv[++i];
    else if (argv[i] === '--tokens-file' && argv[i + 1]) args.tokensFile = argv[++i];
    else if (argv[i] === '--atoms-css' && argv[i + 1]) args.atomsCssFile = argv[++i];
    else if (argv[i] === '--allow-button-molecules' && argv[i + 1]) {
      args.allowButtonMolecules = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    } else if (argv[i] === '--legacy-no-templates') args.requireTemplates = false;
    else if (argv[i] === '--allow-raw-sizes') args.allowRawSizes = true;
    else if (argv[i] === '--allow-scoped-vars') args.allowScopedVars = true;
    else if (argv[i] === '--check-dead-classes') args.checkDeadClasses = true;
    else if (argv[i] === '--skip-dead-exports') args.checkDeadExports = false;
    else if (argv[i] === '--baseline' && argv[i + 1]) args.baselinePath = argv[++i];
    else if (argv[i] === '--update-baseline') args.updateBaseline = true;
  }
  return args;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const result = await auditAmo(args);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
