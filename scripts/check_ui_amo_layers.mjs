#!/usr/bin/env node
/**
 * Portable Visual AMOT layer-boundary & sterility guard:
 *   atoms (0) -> molecules (1) -> organisms (2) -> templates (3) -> screens (4)
 *
 * Enforces:
 *   1. Strict bottom-up imports (and zero cross-screen imports / zero escape from ui/ in layers 0..3).
 *   2. Optional `atomic.ts` registry validation (`UI_ATOMIC_LAYER`).
 *   3. Mandatory `templates/` layer & screen->template usage (unless `--legacy-no-templates`).
 *   4. Zero raw HTML controls (`<button|input|select|textarea|table>`) in templates/ and screens/
 *      (and in non-allowlisted molecules/ when `--allow-button-molecules` is passed).
 *   5. Zero raw control factory calls (`createElement|createEl|el|box('button'|...)`) in organisms/templates/screens.
 *   6. Zero `innerHTML` / `outerHTML` / `insertAdjacentHTML` outside atoms/.
 *   7. Zero inline `.style.` mutations outside atoms/.
 *   8. Zero Unicode icon glyphs (`▾ ▴ ▸ ◂ → ← ↑ ↓ ✕ ✖ ✓ ✔ ⚠ ⚙ ☰ ⋮ ⋯`) outside atoms/.
 *   9. Zero passthrough facade organisms accepting `{ children, formNode, mainNodes, ... }`.
 *  10. Zero dead exports in molecules/, organisms/, templates/ when screens/ is non-empty.
 *
 * Usage:
 *   node check_ui_amo_layers.mjs --ui-dir <path> [--atomic-registry <path>]
 *     [--legacy-no-templates] [--allow-button-molecules a.js,b.js] [--skip-dead-exports]
 */

import { existsSync, readFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_JS_EXTS, extractImportSpecifiers, stripComments, walkFiles } from './lib/module-graph.mjs';

const LAYER_RANK = { atoms: 0, molecules: 1, organisms: 2, templates: 3, screens: 4 };
const REGISTRY_RANK = { atom: 0, molecule: 1, organism: 2, template: 3 };
const RAW_CONTROL_HTML_RE = /<(button|input|select|textarea|table)\b/gi;
const RAW_CONTROL_FACTORY_RE = /\b(?:createElement|createEl|el|box)\(\s*['"](button|input|select|textarea|table)['"]/gi;
const INNER_HTML_RE = /\.\s*(?:innerHTML|outerHTML)\s*=|\.\s*insertAdjacentHTML\s*\(/g;
const INLINE_STYLE_RE = /\.\s*style\s*(?:\.|\[|=)/g;
const FORBIDDEN_GLYPH_RE = /[▾▴▸◂→←↑↓✕✖✓✔⚠⚙☰⋮⋯]/g;
const EXPORT_FN_RE = /export\s+(?:async\s+)?(?:function|const)\s+([A-Za-z0-9_]+)\s*(?:\(([^)]*)\)|=\s*\(([^)]*)\))/g;
const EXPORT_NAME_RE = /export\s+(?:async\s+)?(?:function|const|class|let|var)\s+([A-Za-z0-9_]+)/g;
const FACADE_PROP_RE = /\b(?:children|formNode|mainNodes|metaNodes|leftNodes|rightNodes|bodyNodes|footerNodes)\b/g;

export function checkUiImport(fromRel, spec) {
  if (!spec || !spec.startsWith('.')) return { ok: true };
  const normFrom = fromRel.replaceAll('\\', '/');
  const fromLayer = normFrom.split('/')[0];
  if (!(fromLayer in LAYER_RANK)) return { ok: true };

  const targetRel = posix.normalize(posix.join(posix.dirname(normFrom), spec));
  if (targetRel.startsWith('../')) {
    if (fromLayer !== 'screens') {
      return { ok: false, reason: `${normFrom} -> ${targetRel}: ${fromLayer}/** must not import outside ui/` };
    }
    return { ok: true };
  }
  const targetLayer = targetRel.split('/')[0];
  if (!(targetLayer in LAYER_RANK)) return { ok: true };

  if (fromLayer === 'screens' && targetLayer === 'screens' && posix.dirname(normFrom) !== posix.dirname(targetRel)) {
    return { ok: false, reason: `${normFrom} -> ${targetRel}: cross-screen imports are forbidden` };
  }
  if (LAYER_RANK[targetLayer] > LAYER_RANK[fromLayer]) {
    return {
      ok: false,
      reason: `${normFrom} -> ${targetRel}: upward import (${fromLayer} -> ${targetLayer}) is forbidden`,
    };
  }
  return { ok: true };
}

function findRawHtmlControls(src) {
  const hits = new Set();
  for (const m of src.matchAll(RAW_CONTROL_HTML_RE)) hits.add(`<${m[1].toLowerCase()}>`);
  return [...hits].sort();
}

function findRawFactoryControls(src) {
  const hits = new Set();
  for (const m of src.matchAll(RAW_CONTROL_FACTORY_RE)) hits.add(`factory('${m[1].toLowerCase()}')`);
  return [...hits].sort();
}

function checkAtomicRegistryFile(registryPath) {
  const violations = [];
  let hasTemplate = false;
  if (!registryPath || !existsSync(resolve(registryPath))) return { violations, hasTemplate };
  const abs = resolve(registryPath);
  const src = readFileSync(abs, 'utf8');
  const blockMatch = /export const UI_ATOMIC_LAYER\s*=\s*\{([\s\S]*?)\}\s*as const/.exec(src);
  if (!blockMatch) {
    violations.push(`${abs}: missing UI_ATOMIC_LAYER block`);
    return { violations, hasTemplate };
  }
  const registry = {};
  const entryRe = /^\s*(?:'([^']+)'|([A-Za-z0-9_-]+))\s*:\s*'(atom|molecule|organism|template)'\s*,?/gm;
  for (const m of blockMatch[1].matchAll(entryRe)) {
    const name = m[1] ?? m[2];
    registry[name] = m[3];
    if (m[3] === 'template') hasTemplate = true;
  }

  const dir = posix.dirname(abs.replaceAll('\\', '/'));
  const files = walkFiles(dir, ['.tsx', '.ts', '.jsx', '.js']).filter(
    (f) => !f.includes('/') && !/\.(?:test|spec)\./.test(f) && !/^atomic\./.test(f) && !/^index\./.test(f),
  );
  for (const file of files) {
    const compName = file.replace(/\.(?:tsx|ts|jsx|js)$/, '');
    if (!(compName in registry)) {
      violations.push(`atomicRegistry: missing classification for ${compName}`);
      continue;
    }
    const fromRank = REGISTRY_RANK[registry[compName]];
    const compSrc = stripComments(readFileSync(resolve(dir, file), 'utf8'));
    for (const spec of extractImportSpecifiers(compSrc)) {
      if (!spec.startsWith('./')) continue;
      const target = spec.slice(2).replace(/\.(?:tsx|ts|jsx|js)$/, '');
      if (target in registry && REGISTRY_RANK[registry[target]] > fromRank) {
        violations.push(`atomicRegistry: ${compName} (${registry[compName]}) -> ${target} (${registry[target]})`);
      }
    }
  }
  return { violations, hasTemplate };
}

export function checkUiAmoLayers({
  uiDir,
  atomicRegistry = null,
  requireTemplates = true,
  allowButtonMolecules = [],
  checkDeadExports = true,
  extensions = DEFAULT_JS_EXTS,
}) {
  const absUiDir = resolve(uiDir);
  if (!existsSync(absUiDir)) {
    return {
      ok: true,
      uiDir: absUiDir,
      filesChecked: 0,
      importViolations: [],
      rawControlViolations: [],
      innerHtmlViolations: [],
      inlineStyleViolations: [],
      glyphViolations: [],
      facadeOrganisms: [],
      missingTemplateInScreens: [],
      deadExports: [],
      atomicRegistryViolations: [],
    };
  }

  const files = walkFiles(absUiDir, extensions);
  const allowSet = new Set(allowButtonMolecules.map((s) => s.replaceAll('\\', '/').trim()).filter(Boolean));
  const importViolations = [];
  const rawControlViolations = [];
  const innerHtmlViolations = [];
  const inlineStyleViolations = [];
  const glyphViolations = [];
  const facadeOrganisms = [];
  const missingTemplateInScreens = [];
  const deadExports = [];
  const sourcesByRel = new Map();

  let hasTemplatesDirFiles = false;
  let screenFiles = [];

  for (const rel of files) {
    const raw = readFileSync(resolve(absUiDir, rel), 'utf8');
    const src = stripComments(raw);
    sourcesByRel.set(rel, src);

    const layer = rel.split('/')[0];
    if (layer === 'templates') hasTemplatesDirFiles = true;
    if (layer === 'screens') screenFiles.push(rel);

    const imports = extractImportSpecifiers(raw);
    for (const spec of imports) {
      const res = checkUiImport(rel, spec);
      if (!res.ok) importViolations.push(res.reason);
    }

    if (layer === 'screens' || layer === 'templates') {
      const hits = [...findRawHtmlControls(src), ...findRawFactoryControls(src)];
      if (hits.length > 0) {
        rawControlViolations.push(`${rel}: raw controls forbidden in ${layer}/ (${hits.join(', ')})`);
      }
    } else if (layer === 'organisms') {
      const hits = findRawFactoryControls(src);
      if (hits.length > 0) {
        rawControlViolations.push(`${rel}: raw factory controls forbidden in organisms/ (${hits.join(', ')})`);
      }
    } else if (layer === 'molecules' && allowSet.size > 0 && !allowSet.has(rel)) {
      const hits = [...findRawHtmlControls(src), ...findRawFactoryControls(src)];
      if (hits.length > 0) {
        rawControlViolations.push(`${rel}: raw controls forbidden in non-allowlisted molecule (${hits.join(', ')})`);
      }
    }

    if (layer !== 'atoms' && layer in LAYER_RANK) {
      const htmlHits = [...src.matchAll(INNER_HTML_RE)];
      if (htmlHits.length > 0) {
        innerHtmlViolations.push(`${rel}: ${htmlHits.length} innerHTML/outerHTML/insertAdjacentHTML usage(s) outside atoms/`);
      }
      const styleHits = [...src.matchAll(INLINE_STYLE_RE)];
      if (styleHits.length > 0) {
        inlineStyleViolations.push(`${rel}: ${styleHits.length} inline .style. mutation(s) outside atoms/`);
      }
      const gHits = [...src.matchAll(FORBIDDEN_GLYPH_RE)].map((m) => m[0]);
      if (gHits.length > 0) {
        glyphViolations.push(`${rel}: Unicode icon glyph(s) outside atoms/ (${[...new Set(gHits)].join(' ')})`);
      }
    }

    if (layer === 'organisms') {
      EXPORT_FN_RE.lastIndex = 0;
      let fm;
      while ((fm = EXPORT_FN_RE.exec(src)) !== null) {
        const fnName = fm[1];
        const params = fm[2] ?? fm[3] ?? '';
        const fHits = [...params.matchAll(FACADE_PROP_RE)].map((m) => m[0]);
        if (fHits.length > 0) {
          facadeOrganisms.push(`${rel}: ${fnName}(${[...new Set(fHits)].join(', ')})`);
        }
      }
    }

    if (requireTemplates && layer === 'screens') {
      const importsTemplate = imports.some((spec) => {
        if (!spec.startsWith('.')) return false;
        const target = posix.normalize(posix.join(posix.dirname(rel), spec));
        return target.split('/')[0] === 'templates';
      });
      if (!importsTemplate) {
        missingTemplateInScreens.push(`${rel}: screen must import a Template from templates/`);
      }
    }
  }

  const regCheck = checkAtomicRegistryFile(atomicRegistry);
  if (requireTemplates && screenFiles.length > 0 && !hasTemplatesDirFiles && !regCheck.hasTemplate) {
    missingTemplateInScreens.push('templates/: AMOT requires a templates/ layer (or pass --legacy-no-templates)');
  }

  if (checkDeadExports && screenFiles.length > 0) {
    const consumerCorpusByLayer = {
      molecules: [...sourcesByRel.entries()]
        .filter(([r]) => ['organisms', 'templates', 'screens'].includes(r.split('/')[0]))
        .map(([, s]) => s)
        .join('\n'),
      organisms: [...sourcesByRel.entries()]
        .filter(([r]) => ['templates', 'screens'].includes(r.split('/')[0]))
        .map(([, s]) => s)
        .join('\n'),
      templates: [...sourcesByRel.entries()]
        .filter(([r]) => r.split('/')[0] === 'screens')
        .map(([, s]) => s)
        .join('\n'),
    };
    for (const [rel, src] of sourcesByRel.entries()) {
      const layer = rel.split('/')[0];
      if (!consumerCorpusByLayer[layer]) continue;
      if (/\/index\.[a-z]+$/i.test(rel) || rel === `${layer}/index.js`) continue;
      EXPORT_NAME_RE.lastIndex = 0;
      let em;
      while ((em = EXPORT_NAME_RE.exec(src)) !== null) {
        const sym = em[1];
        if (!new RegExp(`\\b${sym}\\b`).test(consumerCorpusByLayer[layer])) {
          deadExports.push(`${rel}: unused export ${sym}`);
        }
      }
    }
  }

  const ok =
    importViolations.length === 0 &&
    rawControlViolations.length === 0 &&
    innerHtmlViolations.length === 0 &&
    inlineStyleViolations.length === 0 &&
    glyphViolations.length === 0 &&
    facadeOrganisms.length === 0 &&
    missingTemplateInScreens.length === 0 &&
    deadExports.length === 0 &&
    regCheck.violations.length === 0;

  return {
    ok,
    uiDir: absUiDir,
    filesChecked: files.length,
    importViolations,
    rawControlViolations,
    innerHtmlViolations,
    inlineStyleViolations,
    glyphViolations,
    facadeOrganisms,
    missingTemplateInScreens,
    deadExports,
    atomicRegistryViolations: regCheck.violations,
  };
}

function parseArgs(argv) {
  const args = {
    uiDir: './ui',
    atomicRegistry: null,
    requireTemplates: true,
    allowButtonMolecules: [],
    checkDeadExports: true,
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--ui-dir' && argv[i + 1]) args.uiDir = argv[++i];
    else if (argv[i] === '--atomic-registry' && argv[i + 1]) args.atomicRegistry = argv[++i];
    else if (argv[i] === '--legacy-no-templates') args.requireTemplates = false;
    else if (argv[i] === '--skip-dead-exports') args.checkDeadExports = false;
    else if (argv[i] === '--allow-button-molecules' && argv[i + 1]) {
      args.allowButtonMolecules = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  return args;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const result = checkUiAmoLayers(args);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
