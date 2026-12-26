# SPDX-FileCopyrightText: 2026 Knitli Inc.
#
# SPDX-License-Identifier: AGPL-3.0-only
from __future__ import annotations

import re

from languages import Comment

OPENERS = ("{", "[", "(", ":")
CLOSERS = ("}", "]", ")")
NEVER_JOINS = "()[]{},;"
CSS_NAME_END = re.compile(r"(?:[\w-]|[^\x00-\x7f]|\\[^\n])$")
CSS_NUMBER_END = re.compile(r"(?:^|[^\w\\#.-])[+-]?(?:\d*\.)?\d+$")
CSS_ESCAPE = re.compile(r"\\(?:[0-9a-fA-F]{1,6}\s?|[^\n])")
CSS_HEX_END = re.compile(r"(?<!\\)(?:\\\\)*\\[0-9a-fA-F]{1,6}(\s?)$")
CSS_NAME_START = re.compile(r"[\w\\-]|[^\x00-\x7f]")
CSS_PAIR = re.compile(r"[#@][\w\\-]|[.+]\d|\+\.|/\*|[|~^$*]=|\|\|")


def _blank(line: str) -> bool:
    return not line.strip()


def _ends_a_statement(src: str, c: Comment) -> bool:
    if c.lang != "script" or not set("\n\r\u2028\u2029") & set(src[c.start:c.end]):
        return False
    before = src[src.rfind("\n", 0, c.start) + 1:c.start]
    after = src[c.end:].split("\n", 1)[0]
    return not _blank(before) and not _blank(after)


def _css_before(src: str, end: int) -> str:
    start = src.rfind("\n", 0, max(0, src.rfind("\n", 0, end))) + 1
    text = CSS_ESCAPE.sub("x", src[start:end])
    return re.split(r"[\s()\[\]{},;]", text)[-1]


def _joins_css(before: str, after: str) -> bool:
    if CSS_NAME_END.search(before) and (CSS_NAME_START.match(after) or after in "%(+"):
        return True
    if after == "." and CSS_NUMBER_END.search(before):
        return True
    return bool(CSS_PAIR.match(before[-1] + after))


def _joins(src: str, start: int, end: int, lang: str) -> bool:
    before, after = src[start - 1:start], src[end:end + 1]
    if lang == "css":
        before = _css_before(src, start)
    if not before.strip() or not after.strip() or lang == "markup":
        return False
    if lang == "css":
        return _joins_css(before, after)
    return before not in NEVER_JOINS and after not in NEVER_JOINS


def _trimmed(text: str) -> str:
    kept = text.rstrip()
    slashes = len(kept) - len(kept.rstrip("\\"))
    return text[: len(kept) + (slashes % 2 or bool(CSS_HEX_END.search(kept)))]


def without(src: str, bad: list[Comment]) -> str:
    gone = next(c for c in map(chr, range(0xE000, 0xF900)) if c not in src)
    out, at, left = [], 0, 0
    for c in sorted(bad, key=lambda c: (c.start, -c.end)):
        if c.start < at:
            continue
        if c.start > at or not at:
            left = c.start
        out.append(src[at:c.start])
        hex_end = CSS_HEX_END.search(src[max(0, c.start - 40):c.start])
        if c.exact:
            at = c.end
            continue
        if c.leaves:
            out.append(c.leaves if c.leaves.strip() else gone + c.leaves)
        elif _ends_a_statement(src, c):
            out.append(gone + "\n")
        elif src[c.start - 1:c.start] == " " == src[c.end:c.end + 1] and not (c.lang == "css" and hex_end):
            out.append(gone)
            at = c.end + 1
            continue
        else:
            joins = _joins(src, left, c.end, c.lang)
            bare = c.lang == "css" and hex_end and not hex_end[1] and (joins or src[c.end:c.end + 1].isspace())
            out.append((" " if bare else "") + gone + (" " if joins else ""))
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
            line = head.replace(gone, "") + tail if tail.strip() else _trimmed(head.replace(gone, ""))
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
