#!/usr/bin/env python3
"""Portable Python Backend AMO layer import-matrix guard (stdlib AST only).

Enforces:
  - Top-level subpackages under src-dir/package: atoms | molecules | organisms
    (ignores __init__.py, tests, guards).
  - atoms/**             -> stdlib, third-party, atoms/** (forbids molecules/organisms).
  - molecules/<group>/** -> pure stdlib (forbids I/O modules), atoms/**, own molecules/<group>/**
                            (forbids other molecules/* and organisms/*).
  - organisms/<group>/** -> atoms/**, molecules/**, own organisms/<group>/**
                            (forbids other organisms/*).

Usage:
  py check_python_amo_layers.py --src-dir <path> [--package <pkg>]
"""

from __future__ import annotations

import argparse
import ast
import json
import sys
from pathlib import Path

ALLOWED_LAYERS = {"atoms", "molecules", "organisms"}
IGNORED_TOP = {"__pycache__", "tests", "guards"}
FORBIDDEN_MOLECULE_IO = {
    "os",
    "pathlib",
    "subprocess",
    "socket",
    "http",
    "urllib",
    "sqlite3",
    "asyncio",
    "aiohttp",
    "httpx",
    "requests",
    "sqlalchemy",
    "psycopg",
    "psycopg2",
    "asyncpg",
    "shutil",
    "tempfile",
}


def resolve_base(src_dir: Path, package: str | None) -> tuple[Path, str]:
    if package:
        return src_dir / package, package
    if (src_dir / "atoms").is_dir() or (src_dir / "molecules").is_dir() or (src_dir / "organisms").is_dir():
        return src_dir, src_dir.name
    return src_dir, src_dir.name


def extract_imports(py_file: Path, base: Path, pkg_name: str) -> list[str]:
    tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
    rel = py_file.relative_to(base).with_suffix("")
    parts = list(rel.parts)
    if parts and parts[-1] == "__init__":
        parts.pop()
    cur_mod = ".".join([pkg_name, *parts])
    cur_pkg = cur_mod if py_file.name == "__init__.py" else cur_mod.rsplit(".", 1)[0]

    out: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                out.append(alias.name)
        elif isinstance(node, ast.ImportFrom):
            if node.level > 0:
                pkg_parts = cur_pkg.split(".")
                up = node.level - 1
                base_parts = pkg_parts[: len(pkg_parts) - up] if up else pkg_parts
                target = ".".join(base_parts)
                if node.module:
                    target = f"{target}.{node.module}"
            else:
                target = node.module or ""
            if target:
                out.append(target)
    return sorted(set(out))


def parse_layer(rel_parts: tuple[str, ...]) -> tuple[str | None, str | None]:
    if not rel_parts:
        return None, None
    top = rel_parts[0]
    group = rel_parts[1] if top in {"molecules", "organisms"} and len(rel_parts) >= 3 else None
    return top, group


def check_layers(src_dir: Path, package: str | None = None) -> dict:
    base, pkg_name = resolve_base(src_dir.resolve(), package)
    if not base.exists():
        return {"ok": True, "srcDir": str(base), "filesChecked": 0, "violations": []}

    violations: list[str] = []
    files_checked = 0

    for py_file in sorted(base.rglob("*.py")):
        rel = py_file.relative_to(base)
        if any(part in IGNORED_TOP for part in rel.parts):
            continue
        if len(rel.parts) == 1 and rel.name == "__init__.py":
            continue
        files_checked += 1
        rel_str = rel.as_posix()
        top, group = parse_layer(rel.parts)

        if top not in ALLOWED_LAYERS:
            violations.append(f"{rel_str}: file is outside atoms/, molecules/, organisms/")
            continue

        try:
            imports = extract_imports(py_file, base, pkg_name)
        except SyntaxError as exc:
            violations.append(f"{rel_str}: syntax error: {exc}")
            continue

        for mod in imports:
            root_mod = mod.split(".")[0]
            if top == "molecules" and root_mod in FORBIDDEN_MOLECULE_IO:
                violations.append(f"{rel_str} -> '{mod}': pure molecules/** must not import I/O module '{root_mod}'")
                continue

            if not mod.startswith(f"{pkg_name}."):
                continue
            target_parts = tuple(mod.split(".")[1:])
            t_top = target_parts[0] if target_parts else None
            t_group = target_parts[1] if t_top in {"molecules", "organisms"} and len(target_parts) >= 2 else None
            if t_top not in ALLOWED_LAYERS:
                continue

            if top == "atoms" and t_top != "atoms":
                violations.append(f"{rel_str} -> '{mod}': atoms/** may only import atoms/**")
            elif top == "molecules":
                if t_top not in {"atoms", "molecules"}:
                    violations.append(f"{rel_str} -> '{mod}': molecules/** may only import atoms/** or own molecules/<group>/**")
                elif t_top == "molecules" and group and t_group and group != t_group:
                    violations.append(f"{rel_str} -> '{mod}': cross-group molecule import ({group} -> {t_group})")
            elif top == "organisms":
                if t_top == "organisms" and group and t_group and group != t_group:
                    violations.append(f"{rel_str} -> '{mod}': cross-group organism import ({group} -> {t_group})")

    return {"ok": len(violations) == 0, "srcDir": str(base), "filesChecked": files_checked, "violations": violations}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--src-dir", required=True)
    parser.add_argument("--package", default=None)
    args = parser.parse_args()
    result = check_layers(Path(args.src_dir), args.package)
    print(json.dumps(result, indent=2))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
