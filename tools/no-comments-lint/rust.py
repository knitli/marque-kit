# SPDX-FileCopyrightText: 2026 Knitli Inc.
#
# SPDX-License-Identifier: AGPL-3.0-only
from __future__ import annotations

import re
from pathlib import Path

from languages import Comment, LexError

SPDX = re.compile(r"// SPDX-[A-Za-z-]+: [^\n]*")
DIRECTIVE = re.compile(r"// spellchecker:(?:on|off|disable-line)[ \t\r]*(?=\n|$)")
HEAD = re.compile(r"(?:[ \t]*(?://[^\n]*)?\r?\n)*")
SKIP_DIRS = {"target", ".git"}
OPEN, CLOSE = "([{", ")]}"


def _scan_str(s: str, j: int) -> int:
    n = len(s)
    while j < n:
        if s[j] == "\\":
            j += 2
        elif s[j] == '"':
            return j + 1
        else:
            j += 1
    raise LexError("unterminated string")


def _block_end(s: str, i: int) -> int:
    depth, j = 1, i + 2
    while depth:
        a, b = s.find("/*", j), s.find("*/", j)
        if b < 0:
            raise LexError("unterminated block comment")
        if 0 <= a < b:
            depth, j = depth + 1, a + 2
        else:
            depth, j = depth - 1, b + 2
    return j


def _prefixed_literal(s: str, i: int, j: int, w: str) -> int | None:
    n = len(s)
    if w in ("r", "br", "cr") and s[j:j + 1] in ('"', "#"):
        k = j
        while k < n and s[k] == "#":
            k += 1
        if s[k:k + 1] == '"':
            close = '"' + "#" * (k - j)
            e = s.find(close, k + 1)
            if e < 0:
                raise LexError("unterminated raw string")
            return e + len(close)
    elif w in ("b", "c") and s[j:j + 1] == '"':
        return _scan_str(s, j + 1)
    elif w == "b" and s[j:j + 1] == "'":
        e = s.find("'", j + 3) if s[j + 1:j + 2] == "\\" else j + 2
        if e < 0 or s[e:e + 1] != "'":
            raise LexError("bad byte literal")
        return e + 1
    return None


def lex(s: str) -> list[tuple[str, int, int]]:
    toks: list[tuple[str, int, int]] = []
    n, i = len(s), 0
    while i < n:
        c = s[i]
        if c.isspace():
            i += 1
        elif s.startswith("//", i):
            j = s.find("\n", i)
            j = n if j < 0 else j
            toks.append(("lc", i, j))
            i = j
        elif s.startswith("/*", i):
            j = _block_end(s, i)
            toks.append(("bc", i, j))
            i = j
        elif c == '"':
            j = _scan_str(s, i + 1)
            toks.append(("lit", i, j))
            i = j
        elif c == "'":
            if s[i + 1:i + 2] == "\\":
                j = s.find("'", i + 3)
                if j < 0:
                    raise LexError("unterminated char literal")
                toks.append(("lit", i, j + 1))
                i = j + 1
            elif s[i + 2:i + 3] == "'" and i + 1 < n:
                toks.append(("lit", i, i + 3))
                i += 3
            else:
                toks.append(("p", i, i + 1))
                i += 1
        elif c.isalnum() or c == "_":
            j = i + 1
            while j < n and (s[j].isalnum() or s[j] == "_"):
                j += 1
            e = _prefixed_literal(s, i, j, s[i:j])
            if e is not None:
                toks.append(("lit", i, e))
                i = e
            else:
                toks.append(("word", i, j))
                i = j
        else:
            toks.append(("p", i, i + 1))
            i += 1
    return toks


DOC_COMMENT = re.compile(r"//!|///(?!/)|/\*!|/\*\*(?![*/])")


def _doc_parts(s: str, sig: list[tuple[str, int, int]], lo: int, hi: int) -> list[tuple[int, int]]:
    if lo >= hi or sig[lo][0] != "word":
        return []
    first = s[sig[lo][1]:sig[lo][2]]
    nxt = s[sig[lo + 1][1]] if lo + 1 < hi else ""
    if first == "doc" and nxt == "=":
        return [(lo, hi)]
    if first != "cfg_attr" or nxt != "(":
        return []
    args, start, depth = [], lo + 2, 0
    for k in range(lo + 2, hi - 1):
        ch = s[sig[k][1]] if sig[k][0] == "p" else ""
        if ch and ch in OPEN:
            depth += 1
        elif ch and ch in CLOSE:
            depth -= 1
        elif ch == "," and depth == 0:
            args.append((start, k))
            start = k + 1
    args.append((start, hi - 1))
    applied = [(a, b) for a, b in args[1:] if a < b]
    parts = [_doc_parts(s, sig, a, b) for a, b in applied]
    if applied and all(part == [arg] for part, arg in zip(parts, applied)):
        return [(lo, hi)]
    return [
        (a - 1, b) if (a, b) == arg else (a, b)
        for part, arg in zip(parts, applied)
        for a, b in part
    ]


def _close_of(s: str, sig: list[tuple[str, int, int]], pos: int) -> int:
    depth = 0
    for k in range(pos, len(sig)):
        if sig[k][0] != "p":
            continue
        ch = s[sig[k][1]]
        depth += bool(ch in OPEN) - bool(ch in CLOSE)
        if depth == 0:
            return k
    raise LexError("unbalanced delimiter")


def _matchers(s: str, sig: list[tuple[str, int, int]]) -> dict[int, int]:
    found = {}
    for k in range(len(sig) - 3):
        if s[sig[k][1]:sig[k][2]] != "macro_rules" or s[sig[k + 1][1]] != "!" or s[sig[k + 3][1]] not in OPEN:
            continue
        end, a = _close_of(s, sig, k + 3), k + 4
        while a < end:
            if sig[a][0] != "p" or s[sig[a][1]] not in OPEN:
                a += 1
                continue
            b = _close_of(s, sig, a)
            if s[sig[b + 1][1]] == "=":
                found[a] = b
            a = b + 1
    return found


NOT_A_MACRO = {
    "macro_rules", "as", "break", "else", "for", "if", "in", "let", "loop", "match", "move", "mut", "return", "unsafe", "while",
}


def _calls(s: str, sig: list[tuple[str, int, int]]) -> dict[int, int]:
    found = {}
    for k in range(len(sig) - 2):
        kind, a, b = sig[k]
        if kind == "word" and s[a:b] not in NOT_A_MACRO and s[sig[k + 1][1]] == "!" and s[sig[k + 2][1]] in OPEN:
            found[k + 2] = _close_of(s, sig, k + 2)
    return found


def _doc_attributes(s: str, toks: list[tuple[str, int, int]]) -> list[tuple[int, int]]:
    sig = [t for t in toks if t[0] not in ("lc", "bc")]
    matchers = _matchers(s, sig)
    found, pos = [], 0
    while pos < len(sig):
        if pos in matchers:
            pos = matchers[pos] + 1
            continue
        t = sig[pos]
        if t[0] == "p" and s[t[1]] == "#":
            q = pos + 1
            if q < len(sig) and sig[q][0] == "p" and s[sig[q][1]] == "!":
                q += 1
            if q < len(sig) and sig[q][0] == "p" and s[sig[q][1]] == "[":
                close = _close_of(s, sig, q)
                parts = _doc_parts(s, sig, q + 1, close)
                if parts == [(q + 1, close)]:
                    found.append((t[1], sig[close][2]))
                else:
                    found.extend((sig[a][1], sig[b - 1][2]) for a, b in parts)
                pos = close + 1
                continue
        pos += 1
    return found


def check_source(src: str) -> list[tuple[int, str]]:
    toks = lex(src)
    head_end = HEAD.match(src).end()
    bad: list[tuple[int, str]] = []
    for kind, a, b in toks:
        if kind == "bc":
            bad.append((a, "block comment"))
        elif kind == "lc":
            if SPDX.match(src, a) and a < head_end:
                continue
            if DIRECTIVE.match(src, a):
                continue
            bad.append((a, "line comment"))
    bad.extend((a, "doc attribute") for a, _ in _doc_attributes(src, toks))
    return [(src.count("\n", 0, a) + 1, kind) for a, kind in sorted(bad)]


def rust(src: str) -> list[Comment]:
    kinds = {"lc": "line comment", "bc": "block comment"}
    toks = lex(src)
    sig = [t for t in toks if t[0] not in kinds]
    calls = [(sig[a][1], sig[b][1]) for a, b in _calls(src, sig).items()]
    spans = calls + [(sig[a][1], sig[b][1]) for a, b in _matchers(src, sig).items()]
    attributes = _doc_attributes(src, toks)
    if any(k in kinds and DOC_COMMENT.match(src, i) and any(a < i < b for a, b in spans) for k, i, _ in toks):
        raise LexError("a doc comment that a macro may read: take it out by hand")
    if any(a < i < b for i, _ in attributes for a, b in calls):
        raise LexError("a doc attribute that a macro may read: take it out by hand")
    found = [Comment(a, b, kinds[k], "rust") for k, a, b in toks if k in kinds]
    for a, b in attributes:
        found.append(Comment(a, b, "doc attribute", "rust"))
    return sorted(found, key=lambda c: c.start)


def rust_files(paths: list[Path]):
    for p in paths:
        if p.is_file():
            if p.suffix == ".rs":
                yield p
            continue
        for f in sorted(p.rglob("*.rs")):
            if not SKIP_DIRS.intersection(f.relative_to(p).parts[:-1]):
                yield f
