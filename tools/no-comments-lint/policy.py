# SPDX-FileCopyrightText: 2026 Knitli Inc.
#
# SPDX-License-Identifier: AGPL-3.0-only
from __future__ import annotations

import re
import subprocess
import tomllib
from dataclasses import dataclass, replace
from pathlib import Path, PurePosixPath

from languages import READERS, Comment
from rust import rust

READERS = {**READERS, "rust": rust}

SUFFIXES = {
    ".cjs": "script",
    ".conf": "hash-lines",
    ".css": "css",
    ".html": "markup",
    ".js": "script",
    ".json": "json",
    ".lean": "lean",
    ".mjs": "script",
    ".mts": "script",
    ".pkl": "pkl",
    ".py": "python",
    ".rs": "rust",
    ".sh": "shell",
    ".svg": "markup",
    ".toml": "toml",
    ".ts": "script",
    ".xml": "markup",
    ".yaml": "yaml",
    ".yml": "yaml",
}
NAMES = {
    ".dockerignore": "patterns",
    ".gitattributes": "hash-lines",
    ".gitignore": "patterns",
    ".mailmap": "patterns",
    "CODEOWNERS": "patterns",
    "Dockerfile": "dockerfile",
}

WORKFLOW = re.compile(r"(?:.*/)?(?:\.github/workflows/[^/]+|action)\.ya?ml")
SPDX_LINE = re.compile(r"SPDX-[A-Za-z-]+: \S.*")
MARKS = re.compile(r"^[ \t]*(?:#+|//+|/\*+|<!--|--(?!>)|/-(?!/)|;+|\*(?!/))?[ \t]*(.*?)[ \t]*(?:\*/|-->|-/)?[ \t]*$")
SPELLING = r"spellchecker:(?:on|off|disable-line|ignore-next-line)(?=[ \t\r]*$)"
TYPE = r"""[\w.'"]+(?:\[[^#\n]*\])?"""
TYPES = rf"(?:\([^#\n]*\)(?:[ \t]*->[ \t]*{TYPE})?|{TYPE})(?:[ \t]*[|,][ \t]*{TYPE})*"
PYRIGHT = r"(?:basic|standard|strict|\w+[ \t]*=[ \t]*\w+)"
MYPY = r"""[\w-]+(?:[ \t]*=[ \t]*(?:"[^"\n]*"|[^\s,"]+))?"""
DIRECTIVES = {
    "css": re.compile(r"/\*[#@][ \t]*source(?:Mapping)?URL=\S+[ \t]*\*/$"),
    "dockerfile": re.compile(r"#[ \t]*(?i:syntax|escape|check)[ \t]*=[ \t]*\S+[ \t\r]*$"),
    "python": re.compile(
        rf"# {SPELLING}"
        r"|#[ \t]*(?:flake8:[ \t]*)?(?i:noqa)(?::[ \t]*[A-Z]+\d+(?:,?[ \t]*[A-Z]+\d+)*)?(?![\w:-])"
        r"|#[ \t]*(?:(?:type|pyright):[ \t]*ignore(?:\[[^\]\n]*\])?|"
        rf"pyright:[ \t]*{PYRIGHT}(?:,[ \t]*{PYRIGHT})*|mypy:[ \t]*{MYPY}(?:,[ \t]*{MYPY})*"
        r"|ruff:[ \t]*noqa(?::[ \t]*[A-Z]+\d+(?:, ?[A-Z]+\d+)*)?|pylint:[ \t]*(?:disable|enable)(?:-next)?[ \t]*=[ \t]*[\w-]+(?:,[ \t]*[\w-]+)*"
        rf"|type:[ \t]*{TYPES}(?=[ \t\r]*(?:#|$))"
        r"|fmt:[ \t]*(?:on|off|skip)|isort:[ \t]*(?:skip|on|off)|pragma:[ \t]*no cover)(?![\w-])"
    ),
    "rust": re.compile(r"// spellchecker:(?:on|off|disable-line)(?=[ \t\r]*$)"),
    "script": re.compile(
        r"/// <reference [^>\n]*/>$"
        r"|// oxlint-disable-next-line [a-z@/-]+(?:, [a-z@/-]+)*"
        r"|/\* @vite-ignore \*/$"
        r"|///?[ \t]*@ts-(?:expect-error|ignore|check|nocheck)(?![\w-])"
        r"|/\*+[ \t]*@ts-(?:expect-error|ignore)(?![\w-])[^\n]*\*/$"
        r"|//[ \t]*eslint-disable-(?:next-)?line(?![\w-])(?:[ \t]+[\w@/-]*\w[\w@/-]*(?:,[ \t]*[\w@/-]+)*)?"
        r"|//[ \t]*prettier-ignore(?![\w-])|//[ \t]*biome-ignore[ \t][^\n]*"
        r"|/\*[ \t]*(?:eslint-(?:disable|enable)|biome-ignore|prettier-ignore)(?!\w)[^\n]*\*/$"
        r"|/\*[ \t]*(?:(?:v8|c8|istanbul) ignore [^\n]*|[@#]__(?:PURE|NO_SIDE_EFFECTS)__[ \t]*)\*/$"
        r"|//[#@][ \t]*source(?:Mapping)?URL=\S+[ \t]*$|/\*[#@][ \t]*sourceMappingURL=\S+[ \t]*\*/$"
        rf"|// {SPELLING}"
    ),
    "shell": re.compile(rf"# (?:shellcheck (?:disable|source|shell|enable)=\S+(?:[ \t]+(?:disable|source|shell|enable)=\S+)*|{SPELLING})"),
    "toml": re.compile(rf"#:(?:schema \S+|tombi \S.*)$|# {SPELLING}"),
    "yaml": re.compile(rf"# {SPELLING}"),
}
PINNED_ACTION = re.compile(r"uses:[ \t]+[^\s@]+@[0-9a-f]{40}[ \t]+$")
VERSION = re.compile(r"# v?\d+(?:\.\d+)*(?![\w.-])")
INLINE_SCRIPT = re.compile(r"^# /// script\r?\n(?:#(?: [^\n]*)?\r?\n)+?# ///\r?$", re.M)


@dataclass(frozen=True)
class Scope:
    skip: tuple[str, ...] = ()
    data: tuple[str, ...] = ()
    markers: dict[str, tuple[str, ...]] | None = None

    @classmethod
    def read(cls, path: Path) -> Scope:
        raw = tomllib.loads(path.read_text(encoding="utf-8"))
        for entry in [*raw.get("skip", []), *raw.get("data", []), *raw.get("marker", [])]:
            if not entry.get("reason", "").strip():
                raise ValueError(f"{path}: every entry needs a reason: {entry}")
        return cls(
            tuple(p for e in raw.get("skip", []) for p in e["paths"]),
            tuple(p for e in raw.get("data", []) for p in e["files"]),
            {e["path"]: tuple(e["lines"]) for e in raw.get("marker", [])},
        )

    def skips(self, path: str) -> bool:
        return any(path == p or path.startswith(p.rstrip("/") + "/") or PurePosixPath(path).match(p) for p in self.skip)

    def is_data(self, path: str) -> bool:
        name = PurePosixPath(path)
        return any(name.name == p or name.match(p) or path == p for p in self.data)


def language(path: str, head: bytes) -> str | None:
    name = PurePosixPath(path)
    if WORKFLOW.fullmatch(path):
        return "workflow"
    found = NAMES.get(name.name) or SUFFIXES.get(name.suffix)
    if found or name.suffix or not head.startswith(b"#!"):
        return found
    first = head.split(b"\n", 1)[0]
    return "python" if b"python" in first else "shell" if b"sh" in first else None


def tracked(root: Path) -> list[str]:
    out = subprocess.run(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
        cwd=root, check=True, capture_output=True,
    ).stdout.decode()
    return sorted({p for p in out.split("\0") if p and (root / p).is_file() and not (root / p).is_symlink()})


def _bare(text: str) -> list[str]:
    return [m[1] for line in text.split("\n") if (m := MARKS.match(line)) and m[1]]


def _is_license(text: str) -> bool:
    lines = _bare(text)
    return bool(lines) and all(SPDX_LINE.fullmatch(line) for line in lines)


def _head(src: str, found: list[Comment]) -> set[int]:
    at, head = 0, []
    prolog = re.compile(r"\s*(?:<\?xml[^>]*\?>|<!doctype[^>]*>)?\s*", re.I)
    for c in found:
        if prolog.fullmatch(src, at, c.start) is None:
            break
        head.append(c)
        at = c.end
    licensed = [k for k, c in enumerate(head) if _is_license(src[c.start:c.end])]
    if not licensed:
        return set()
    kept = {head[k].start for k in licensed}
    for k in range(licensed[0], licensed[-1]):
        if not _bare(src[head[k].start:head[k].end]):
            kept.add(head[k].start)
    return kept


def _kept_prefix(src: str, c: Comment, markers: tuple[str, ...]) -> int:
    text = src[c.start:c.end]
    if c.start == c.base and text.startswith("#!"):
        return len(text)
    if text.rstrip() in markers:
        return len(text)
    directive = DIRECTIVES.get(c.lang)
    if directive and (m := directive.match(text)):
        return m.end()
    if c.lang == "yaml":
        line = src[src.rfind("\n", 0, c.start) + 1:c.start]
        if PINNED_ACTION.search(line) and (m := VERSION.match(text)):
            return m.end()
    return 0


def offending(src: str, lang: str, markers: tuple[str, ...] = ()) -> list[Comment]:
    found = READERS[lang](src)
    head = _head(src, found)
    inline = [(m.start(), m.end()) for m in INLINE_SCRIPT.finditer(src)][:1] if lang == "python" else []
    bad = []
    for c in found:
        if c.start in head or any(a <= c.start < b for a, b in inline):
            continue
        keep = _kept_prefix(src, c, markers)
        if src[c.start + keep:c.end].strip():
            bad.append(replace(c, start=c.start + keep))
    return bad
