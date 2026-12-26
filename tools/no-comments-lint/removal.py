# SPDX-FileCopyrightText: 2026 Knitli Inc.
#
# SPDX-License-Identifier: AGPL-3.0-only
from __future__ import annotations

import ast

from languages import Comment

OPENERS = ("{", "[", "(", ":")
CLOSERS = ("}", "]", ")")


def _sole_docstrings(src: str) -> set[int]:
    lines = src.split("\n")
    starts, at = [], 0
    for line in lines:
        starts.append(at)
        at += len(line) + 1
    sole = set()
    for node in ast.walk(ast.parse(src)):
        body = getattr(node, "body", None)
        if isinstance(node, ast.Module) or not isinstance(body, list) or not body:
            continue
        if all(isinstance(b, ast.Expr) and isinstance(b.value, ast.Constant) and isinstance(b.value.value, str) for b in body):
            first = body[0]
            sole.add(starts[first.lineno - 1] + len(lines[first.lineno - 1].encode()[:first.col_offset].decode()))
    return sole


def _blank(line: str) -> bool:
    return not line.strip()


def _ends_a_statement(src: str, c: Comment) -> bool:
    if c.lang != "script" or "\n" not in src[c.start:c.end]:
        return False
    before = src[src.rfind("\n", 0, c.start) + 1:c.start]
    after = src[c.end:].split("\n", 1)[0]
    return not _blank(before) and not _blank(after)


def without(src: str, lang: str, bad: list[Comment]) -> str:
    sole = _sole_docstrings(src) if lang == "python" else set()
    gone = "\0"
    out, at = [], 0
    for c in sorted(bad, key=lambda c: c.start):
        out.append(src[at:c.start])
        if c.start in sole:
            out.append("pass")
        elif _ends_a_statement(src, c):
            out.append(gone + "\n")
        elif src[c.start - 1:c.start] == " " == src[c.end:c.end + 1]:
            out.append(gone)
            at = c.end + 1
            continue
        else:
            before, after = src[c.start - 1:c.start], src[c.end:c.end + 1]
            joins = (before.isalnum() or before in "_$") and (after.isalnum() or after in "_$") and before and after
            out.append(gone + (" " if joins else ""))
        at = c.end
    out.append(src[at:])
    lines = "".join(out).split("\n")
    kept: list[str] = []
    dropped = False
    for line in lines:
        if gone in line:
            text = line.replace(gone, "")
            if _blank(text):
                dropped = True
                continue
            head, _, tail = line.rpartition(gone)
            line = head.replace(gone, "") + tail if tail.strip() else head.replace(gone, "").rstrip()
        elif dropped and _blank(line):
            if not kept or _blank(kept[-1]) or kept[-1].rstrip().endswith(OPENERS):
                continue
        elif dropped:
            if line.lstrip().startswith(CLOSERS):
                while kept and _blank(kept[-1]):
                    kept.pop()
            dropped = False
        kept.append(line)
    if dropped:
        while kept and _blank(kept[-1]):
            kept.pop()
        kept.append("")
    return "\n".join(kept)
