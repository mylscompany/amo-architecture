#!/usr/bin/env node
/**
 * Portable sterile AMOT CSS token hygiene, single-owner scrollbar, and layer-purity checker.
 * Enforces:
 *   1. Custom properties (--name:) may ONLY be declared in tokensFile (unless --allow-scoped-vars).
 *   2. Every var(--name) used anywhere is declared in tokensFile.
 *   3. Zero raw #hex AND zero rgb()/rgba()/hsl()/hsla() outside tokensFile.
 *   4. Single-owner scrollbar rule: scrollbar-width / scrollbar-color / ::-webkit-scrollbar
 *      are allowed ONLY inside atomsCssFile (default 02-figma-atoms.css).
 *   5. font-size and border-radius outside tokensFile must use var(--*) (unless --allow-raw-sizes).
 *   6. Zero #id selectors in DS layers (02-atoms..05-templates) and zero visual styles in *screen*.css.
 *   7. Optional dead-class scan against markup/JS files in --markup-dir.
 *
 * Usage:
 *   node check_css_tokens.mjs --css-dir <path> [--tokens-file <name>] [--atoms-css 02-figma-atoms.css]
 *     [--markup-dir <path>] [--check-dead-classes] [--allow-scoped-vars] [--allow-raw-sizes]
 */

import { existsSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkFiles } from './lib/module-graph.mjs';

const VAR_DECL_RE = /(?:^|[;{])\s*(--[a-zA-Z0-9_-]+)\s*:/gm;
const VAR_USE_RE = /var\(\s*(--[a-zA-Z0-9_-]+)/g;
const HEX_COLOR_RE = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
const FUNC_COLOR_RE = /\b(?:rgba?|hsla?)\s*\(/gi;
const SCROLLBAR_RE = /\bscrollbar-(?:width|color)\b|::-webkit-scrollbar/g;
const FONT_SIZE_RE = /\bfont-size\s*:\s*([^;}]+)/gi;
const BORDER_RADIUS_RE = /\bborder-radius\s*:\s*([^;}]+)/gi;
const ALLOWED_RAW_SIZE_RE = /^(?:var\(--[a-zA-Z0-9_-]+(?:\s*,[^)]+)?\)|inherit|initial|unset|none|0|0px|50%|100%|9999px)$/i;
const RAW_UNIT_NUMBER_RE = /\b\d+(?:\.\d+)?(?:px|rem|em|pt)\b/i;

function isTokenizedSize(val) {
  const trimmed = val.trim();
  if (ALLOWED_RAW_SIZE_RE.test(trimmed)) return true;
  if (/var\(\s*--[a-zA-Z0-9_-]+/.test(trimmed)) {
    const withoutVars = trimmed.replace(/var\([^)]*\)/g, '');
    return !RAW_UNIT_NUMBER_RE.test(withoutVars);
  }
  return false;
}
const DS_LAYER_FILE_RE = /^(?:02-figma-atoms|03-figma-molecules|04-figma-organisms|05-figma-templates)\.css$/i;
const SCREEN_CSS_RE = /screen/i;
const SCREEN_VISUAL_PROP_RE = /\b(?:background(?:-color)?|border(?:-color|-radius)?|box-shadow|color|font-size)\s*:/gi;
const ID_SELECTOR_RE = /#[a-zA-Z_-][a-zA-Z0-9_-]*/;
const CLASS_DEF_RE = /\.([a-zA-Z][a-zA-Z0-9_-]*)/g;
const MARKUP_EXTS = ['.js', '.mjs', '.ts', '.tsx', '.jsx', '.html'];

function stripCssComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '');
}

function extractCssSelectors(cssText) {
  const selectors = [];
  let buf = '';
  let skipDepth = 0;
  for (let i = 0; i < cssText.length; i += 1) {
    const ch = cssText[i];
    if (ch === '{') {
      if (skipDepth > 0) {
        skipDepth += 1;
      } else {
        const header = buf.trim().replace(/\s+/g, ' ');
        if (/^@(?:font-face|-webkit-keyframes|keyframes)\b/i.test(header)) {
          skipDepth = 1;
        } else if (header && !header.startsWith('@')) {
          selectors.push(header);
        }
      }
      buf = '';
    } else if (ch === '}') {
      if (skipDepth > 0) skipDepth -= 1;
      buf = '';
    } else if (ch === ';') {
      buf = '';
    } else if (skipDepth === 0) {
      buf += ch;
    }
  }
  return selectors;
}

export function checkCssTokens({
  cssDir,
  tokensFile = null,
  atomsCssFile = '02-figma-atoms.css',
  markupDir = null,
  checkDeadClasses = false,
  allowScopedVars = false,
  allowRawSizes = false,
}) {
  const absCssDir = resolve(cssDir);
  if (!existsSync(absCssDir)) {
    return {
      ok: true,
      cssDir: absCssDir,
      tokensFile: null,
      atomsCssFile: null,
      filesChecked: 0,
      declaredTokens: 0,
      rogueVarDeclarations: [],
      undeclaredVars: [],
      rawHexColors: [],
      rawFuncColors: [],
      scrollbarViolations: [],
      untokenizedSizes: [],
      screenSelectorViolations: [],
      deadClasses: [],
    };
  }

  const cssFiles = walkFiles(absCssDir, ['.css']);
  const tokensRel = tokensFile
    ? cssFiles.find((f) => f === tokensFile || basename(f) === tokensFile)
    : cssFiles.find((f) => /tokens/i.test(basename(f)));
  const atomsRel = atomsCssFile
    ? cssFiles.find((f) => f === atomsCssFile || basename(f) === atomsCssFile)
    : null;

  const declared = new Set();
  if (tokensRel) {
    const raw = stripCssComments(readFileSync(resolve(absCssDir, tokensRel), 'utf8'));
    for (const m of raw.matchAll(VAR_DECL_RE)) {
      declared.add(m[1]);
    }
  }

  const allDeclaredForRef = new Set(declared);
  if (allowScopedVars) {
    for (const rel of cssFiles) {
      const raw = stripCssComments(readFileSync(resolve(absCssDir, rel), 'utf8'));
      for (const m of raw.matchAll(VAR_DECL_RE)) allDeclaredForRef.add(m[1]);
    }
  }

  const rogueVarDeclarations = [];
  const undeclaredVars = [];
  const rawHexColors = [];
  const rawFuncColors = [];
  const scrollbarViolations = [];
  const untokenizedSizes = [];
  const screenSelectorViolations = [];
  const definedClasses = new Map();

  for (const rel of cssFiles) {
    const src = stripCssComments(readFileSync(resolve(absCssDir, rel), 'utf8'));
    const base = basename(rel);
    const isTokensFile = rel === tokensRel;

    if (!isTokensFile) {
      if (!allowScopedVars) {
        const declHits = [...src.matchAll(VAR_DECL_RE)].map((m) => m[1]);
        if (declHits.length > 0) {
          rogueVarDeclarations.push(
            `${rel}: custom property declaration forbidden outside ${tokensRel || 'tokens file'} (${[...new Set(declHits)].join(', ')})`,
          );
        }
      }

      for (const m of src.matchAll(VAR_USE_RE)) {
        if (declared.size > 0 && !allDeclaredForRef.has(m[1])) {
          undeclaredVars.push(`${rel}: undeclared ${m[1]}`);
        }
      }

      const sanitized = src.replace(/url\([^)]*\)/gi, '').replace(/\[[^\]]*\]/g, '');
      const hexHits = [...sanitized.matchAll(HEX_COLOR_RE)].map((m) => m[0]);
      if (hexHits.length > 0) {
        rawHexColors.push(`${rel}: raw hex outside tokens (${[...new Set(hexHits)].join(', ')})`);
      }
      const funcHits = [...sanitized.matchAll(FUNC_COLOR_RE)].map((m) => m[0].trim());
      if (funcHits.length > 0) {
        rawFuncColors.push(`${rel}: raw color function outside tokens (${[...new Set(funcHits)].join(', ')})`);
      }

      if (!allowRawSizes) {
        for (const m of src.matchAll(FONT_SIZE_RE)) {
          const val = m[1].trim();
          if (!isTokenizedSize(val)) {
            untokenizedSizes.push(`${rel}: font-size: ${val}`);
          }
        }
        for (const m of src.matchAll(BORDER_RADIUS_RE)) {
          const val = m[1].trim();
          if (!isTokenizedSize(val)) {
            untokenizedSizes.push(`${rel}: border-radius: ${val}`);
          }
        }
      }
    }

    if (DS_LAYER_FILE_RE.test(base)) {
      for (const sel of extractCssSelectors(src)) {
        if (ID_SELECTOR_RE.test(sel)) {
          screenSelectorViolations.push(`${rel}: #id selector forbidden in DS layer (${sel})`);
        }
      }
    } else if (!isTokensFile && SCREEN_CSS_RE.test(base)) {
      const visHits = [...src.matchAll(SCREEN_VISUAL_PROP_RE)].map((m) => m[0]);
      if (visHits.length > 0) {
        screenSelectorViolations.push(
          `${rel}: visual style properties forbidden in screen CSS (${[...new Set(visHits)].join(', ')})`,
        );
      }
    }

    if (atomsRel && rel !== atomsRel) {
      const sbHits = [...src.matchAll(SCROLLBAR_RE)].map((m) => m[0]);
      if (sbHits.length > 0) {
        scrollbarViolations.push(
          `${rel}: scrollbar override forbidden outside ${atomsRel} (${[...new Set(sbHits)].join(', ')})`,
        );
      }
    }

    if (checkDeadClasses && markupDir) {
      for (const selectorPart of extractCssSelectors(src)) {
        for (const m of selectorPart.matchAll(CLASS_DEF_RE)) {
          if (!definedClasses.has(m[1])) definedClasses.set(m[1], rel);
        }
      }
    }
  }

  const deadClasses = [];
  if (checkDeadClasses && markupDir) {
    const absMarkupDir = resolve(markupDir);
    const markupFiles = walkFiles(absMarkupDir, MARKUP_EXTS);
    const corpus = markupFiles.map((f) => readFileSync(resolve(absMarkupDir, f), 'utf8')).join('\n');
    for (const [cls, file] of definedClasses.entries()) {
      if (corpus.includes(cls)) continue;
      const modIdx = cls.indexOf('--');
      if (modIdx > 0) {
        const prefix = cls.slice(0, modIdx + 2);
        if (
          corpus.includes(`${prefix}\${`) ||
          corpus.includes(`'${prefix}'`) ||
          corpus.includes(`"${prefix}"`) ||
          corpus.includes(`\`${prefix}`)
        ) {
          continue;
        }
      }
      deadClasses.push(`${file}: .${cls}`);
    }
  }

  const ok =
    rogueVarDeclarations.length === 0 &&
    undeclaredVars.length === 0 &&
    rawHexColors.length === 0 &&
    rawFuncColors.length === 0 &&
    scrollbarViolations.length === 0 &&
    untokenizedSizes.length === 0 &&
    screenSelectorViolations.length === 0 &&
    deadClasses.length === 0;

  return {
    ok,
    cssDir: absCssDir,
    tokensFile: tokensRel || null,
    atomsCssFile: atomsRel || null,
    filesChecked: cssFiles.length,
    declaredTokens: declared.size,
    rogueVarDeclarations,
    undeclaredVars: [...new Set(undeclaredVars)],
    rawHexColors,
    rawFuncColors,
    scrollbarViolations,
    untokenizedSizes,
    screenSelectorViolations,
    deadClasses,
  };
}

function parseArgs(argv) {
  const args = {
    cssDir: './styles',
    tokensFile: null,
    atomsCssFile: '02-figma-atoms.css',
    markupDir: null,
    checkDeadClasses: false,
    allowScopedVars: false,
    allowRawSizes: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--css-dir' && argv[i + 1]) args.cssDir = argv[++i];
    else if (argv[i] === '--tokens-file' && argv[i + 1]) args.tokensFile = argv[++i];
    else if (argv[i] === '--atoms-css' && argv[i + 1]) args.atomsCssFile = argv[++i];
    else if (argv[i] === '--markup-dir' && argv[i + 1]) args.markupDir = argv[++i];
    else if (argv[i] === '--check-dead-classes') args.checkDeadClasses = true;
    else if (argv[i] === '--allow-scoped-vars') args.allowScopedVars = true;
    else if (argv[i] === '--allow-raw-sizes') args.allowRawSizes = true;
  }
  return args;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const result = checkCssTokens(args);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
