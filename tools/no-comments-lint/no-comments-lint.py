# SPDX-FileCopyrightText: 2026 Knitli Inc.
#
# SPDX-License-Identifier: AGPL-3.0-only
"""Check that no code, script, workflow or settings file holds a comment.

A comment that a program reads stays: a license line at the top of a file, a
shebang, a linter or type directive, the version beside a pinned action, and
the marker lines listed in scope.toml. scope.toml also lists the paths this
check leaves alone and the file types that are not code, each with its reason.
A file type in neither list fails, so a new one gets a decision.

usage: no-comments-lint.py [--fix] [path ...]   (default: every file git tracks)

--fix deletes the comments it finds. A Python docstring that is a whole body
becomes `pass`. Read the diff: a comment may hold the only record of a reason,
and that belongs in a doc before it goes.
"""

from __future__ import annotations

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from languages import LexError, same_python
from policy import Scope, language, offending, tracked
from removal import without
from rust import check_source, lex, rust_files

__all__ = ["LexError", "check_source", "lex", "main", "rust_files"]

ROOT = HERE.parents[1]
SKIP_DIRS = {"target", ".git", "node_modules"}
ADVICE = "put the meaning in a name, a type, a test, or a doc"


def files(paths: list[Path], scope: Scope):
    if not paths:
        yield from ((ROOT / p, p) for p in tracked(ROOT) if not scope.skips(p))
        return
    for p in paths:
        if p.is_dir() and p.resolve().is_relative_to(ROOT):
            here = p.resolve()
            yield from ((ROOT / t, t) for t in tracked(ROOT) if (ROOT / t).is_relative_to(here) and not scope.skips(t))
            continue
        for f in [p] if p.is_file() else sorted(q for q in p.rglob("*") if q.is_file()):
            f = f.resolve()
            if f.is_relative_to(ROOT) and scope.skips(f.relative_to(ROOT).as_posix()):
                continue
            if p.is_file() or not SKIP_DIRS.intersection(f.relative_to(p.resolve()).parts[:-1]):
                yield f, f.relative_to(ROOT).as_posix() if f.is_relative_to(ROOT) else str(f)


def main(argv: list[str]) -> int:
    if {"-h", "--help"} & set(argv):
        print(__doc__)
        return 0
    fix = "--fix" in argv
    scope = Scope.read(HERE / "scope.toml")
    failures = removed = 0
    for path, shown in files([Path(a) for a in argv if a != "--fix"], scope):
        raw = path.read_bytes()
        lang = language(shown, raw)
        if lang is None:
            if not scope.is_data(shown):
                print(f"{shown}: no-comments-lint: unknown file type; add a reader for it, or list it in scope.toml")
                failures += 1
            continue
        try:
            src = raw.decode("utf-8-sig")
            bad = offending(src, lang, (scope.markers or {}).get(shown, ()))
        except (LexError, UnicodeDecodeError) as e:
            print(f"{shown}: cannot read: {e}")
            failures += 1
            continue
        if fix and bad:
            fixed = without(src, bad)
            try:
                left = offending(fixed, lang, (scope.markers or {}).get(shown, ()))
                if lang == "python" and not same_python(src, fixed):
                    raise LexError("the program would change")
            except LexError as e:
                print(f"{shown}: left as it was; the deletion would break it: {e}")
                failures += 1
                continue
            path.write_bytes(raw[:len(raw) - len(src.encode())] + fixed.encode())
            removed += len(bad)
            bad, src = left, fixed
        for c in bad:
            line = src.count("\n", 0, c.start) + 1
            print(f"{shown}:{line}: no-comments-lint: {c.kind} is not allowed; {ADVICE}")
        failures += len(bad)
    if fix:
        print(f"no-comments-lint: removed {removed} comment(s)")
    if failures:
        print(f"no-comments-lint: {failures} problem(s)")
        return 1
    print("no-comments-lint: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
