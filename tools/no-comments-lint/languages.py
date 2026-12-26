# SPDX-FileCopyrightText: 2026 Knitli Inc.
#
# SPDX-License-Identifier: AGPL-3.0-only
from __future__ import annotations

import ast
import io
import re
import tokenize
from collections.abc import Callable
from dataclasses import dataclass, replace


class LexError(Exception):
    pass


@dataclass(frozen=True)
class Comment:
    start: int
    end: int
    kind: str
    lang: str
    base: int = 0
    leaves: str = ""
    exact: bool = False


Found = list[Comment]


def _line_end(s: str, i: int) -> int:
    j = s.find("\n", i)
    return len(s) if j < 0 else j


def _until(s: str, needle: str, i: int, what: str) -> int:
    j = s.find(needle, i)
    if j < 0:
        raise LexError(f"unterminated {what}")
    return j + len(needle)


def _quoted(s: str, i: int, quote: str) -> int:
    j, n = i + len(quote), len(s)
    while j < n:
        if s[j] == "\\":
            j += 2
        elif s.startswith(quote, j):
            return j + len(quote)
        else:
            j += 1
    raise LexError("unterminated string")


def _interpolated(s: str, i: int, quote: str, opener: str, closer: str, string: Callable[[str, int], int]) -> int:
    j = i + len(quote)
    while j < len(s):
        if s.startswith(opener, j):
            depth, j = 1, j + len(opener)
            while depth and j < len(s):
                if s[j] == '"':
                    j = string(s, j)
                    continue
                depth += (s[j] == opener[-1]) - (s[j] == closer)
                j += 1
        elif s[j] == "\\":
            j += 2
        elif s.startswith(quote, j):
            return j + len(quote)
        else:
            j += 1
    raise LexError("unterminated string")


def _nested_block(s: str, i: int, opener: str, closer: str) -> int:
    depth, j = 1, i + len(opener)
    while depth:
        a, b = s.find(opener, j), s.find(closer, j)
        if b < 0:
            raise LexError("unterminated block comment")
        if 0 <= a < b:
            depth, j = depth + 1, a + len(opener)
        else:
            depth, j = depth - 1, b + len(closer)
    return j


def _shift(found: Found, by: int) -> Found:
    return [replace(c, start=c.start + by, end=c.end + by, base=c.base + by) for c in found]


def _dedented(s: str, start: int, end: int, indent: int, lang: str, blanks: str = " \t", newlines: bool = False) -> Found:
    text, at, pos = [], [], start
    while pos < end:
        stop = min(_line_end(s, pos) + 1, end)
        lead = pos
        while lead < stop and lead - pos < indent and s[lead] in blanks:
            lead += 1
        if newlines and s[lead:stop].endswith("\r\n"):
            text.append(s[lead:stop - 2] + "\n")
            at.extend([*range(lead, stop - 2), stop - 1])
        else:
            text.append(s[lead:stop])
            at.extend(range(lead, stop))
        pos = stop
    at.append(end)
    inner = READERS[lang]("".join(text))
    return [replace(c, start=at[c.start], end=at[c.end - 1] + 1, base=at[c.base]) for c in inner]


def hash_lines(s: str) -> Found:
    return [Comment(m.start(1), m.end(1), "line comment", "hash-lines") for m in re.finditer(r"^[ \t]*(#[^\n]*)", s, re.M)]


def patterns(s: str) -> Found:
    return [Comment(m.start(), m.end(), "line comment", "patterns") for m in re.finditer(r"^#[^\n]*", s, re.M)]


VERBOSE = re.compile(r"(?i:([bru]*)(\"{3}|'{3}|[\"']))\(\?[a-wyz]*x[a-z]*\)")


REGEX_CALLS = {
    ("re", ".", name, "(")
    for name in ("compile", "search", "match", "fullmatch", "split", "findall", "finditer", "sub", "subn")
}
VERBOSE_COMMENT = re.compile(r"#(?:\\[\s\S]|[^\\\n])*")
VERBOSE_GROUP = re.compile(r"\(\?#(?:\\[\s\S]|[^\\)])*\)")
VERBOSE_OFF = re.compile(r"\(\?[a-zA-Z]*-[a-zA-Z]*x")


def verbose_regex(s: str, i: int, end: int) -> Found:
    found: Found = []
    if VERBOSE_OFF.search(s, i, end):
        return found
    while i < end:
        if s[i] == "\\":
            i += 2
        elif s[i] == "[":
            i += 2 if s[i + 1] == "^" else 1
            i += s[i] == "]"
            while i < end and s[i] != "]":
                i += 2 if s[i] == "\\" else 1
            i += 1
        elif m := VERBOSE_GROUP.match(s, i, end):
            i = m.end()
        elif s[i] == "#":
            j = VERBOSE_COMMENT.match(s, i, end).end()
            found.append(Comment(i, j, "line comment", "hash-lines"))
            i = j
        else:
            i += 1
    return found


def _line_starts(s: str) -> list[int]:
    return [0] + [m.end() for m in re.finditer("\n", s)]


def _is_text(node: ast.AST) -> bool:
    return isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant) and isinstance(node.value.value, str)


def _sole_statements(tree: ast.Module) -> set[ast.AST]:
    sole = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Module):
            continue
        for field in ("body", "orelse", "finalbody"):
            block = getattr(node, field, None)
            if isinstance(block, list) and block and all(map(_is_text, block)):
                sole.add(block[0])
    return sole


def _reads_doc(node: ast.AST) -> str:
    target = node.target if isinstance(node, ast.AugAssign) else node
    if target is node and not isinstance(getattr(node, "ctx", None), ast.Load):
        return ""
    if isinstance(target, ast.Name) and target.id == "__doc__":
        return "name"
    return "attribute" if isinstance(target, ast.Attribute) and target.attr == "__doc__" else ""


def _reads_own_doc(owner: ast.ClassDef) -> bool:
    todo: list[ast.AST] = list(owner.body)
    while todo:
        node = todo.pop()
        if _reads_doc(node) == "name":
            return True
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)):
            todo.extend(filter(None, (*getattr(node, "decorator_list", ()), *node.args.defaults, *node.args.kw_defaults)))
        elif isinstance(node, ast.ClassDef):
            todo.extend((*node.decorator_list, *node.bases, *node.keywords))
        else:
            todo.extend(ast.iter_child_nodes(node))
    return False


def _is_doc_name(node: ast.AST) -> bool:
    return isinstance(node, ast.Constant) and node.value == "__doc__"


def _called(node: ast.AST) -> str:
    if not isinstance(node, ast.Call) or not node.args:
        return ""
    return node.func.id if isinstance(node.func, ast.Name) else node.func.attr if isinstance(node.func, ast.Attribute) else ""


def _doc_reads(tree: ast.Module) -> list[ast.AST]:
    reads, named = [], set()
    for node in ast.walk(tree):
        call = _called(node)
        if _reads_doc(node) == "attribute":
            reads.append((node.target if isinstance(node, ast.AugAssign) else node).value)
        elif call == "getdoc":
            reads.append(node.args[0])
        elif call in ("getattr", "setattr", "hasattr", "delattr") and len(node.args) > 1 and _is_doc_name(node.args[1]):
            named.add(node.args[1])
            if call == "getattr":
                reads.append(node.args[0])
    return reads + [n for n in ast.walk(tree) if _is_doc_name(n) and n not in named]


def _runs_doctests(tree: ast.Module) -> bool:
    return any(
        (isinstance(n, ast.Import) and any(a.name == "doctest" for a in n.names))
        or (isinstance(n, ast.ImportFrom) and n.module == "doctest")
        for n in ast.walk(tree)
    )


PUBLISHES_DOC = {
    "command", "group", "callback", "tool", "route", "api_route", "get", "post", "put", "patch", "delete", "head", "options",
}


def _is_published(owner: ast.AST) -> bool:
    for decorator in owner.decorator_list:
        made = decorator.func if isinstance(decorator, ast.Call) else decorator
        name = made.attr if isinstance(made, ast.Attribute) else made.id if isinstance(made, ast.Name) else ""
        if name in PUBLISHES_DOC:
            return True
    return False


def _printed_docs(tree: ast.Module) -> set[ast.AST]:
    owners = [n for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))]
    names = {n.name for n in owners}
    kept = set(tree.body[:1]) if any(_reads_doc(n) == "name" for n in ast.walk(tree)) else set()
    kept.update(o.body[0] for o in owners if isinstance(o, ast.ClassDef) and _reads_own_doc(o))
    kept.update(o.body[0] for o in owners if _is_published(o))
    if _runs_doctests(tree):
        kept.update(n for o in (tree, *owners) for n in o.body[:1] if _is_text(n) and ">>>" in n.value.value)
    for of in _doc_reads(tree):
        name = of.id if isinstance(of, ast.Name) else of.attr if isinstance(of, ast.Attribute) else ""
        kept.update(o.body[0] for o in owners if name not in names or o.name == name)
        if name in ("", "__main__"):
            kept.update(tree.body[:1])
    return kept


class _WithoutText(ast.NodeTransformer):
    def visit_Expr(self, node: ast.Expr) -> ast.AST | None:
        return None if _is_text(node) else self.generic_visit(node)

    def visit_Pass(self, node: ast.Pass) -> None:
        return None

    def visit_Constant(self, node: ast.Constant) -> ast.Constant:
        verbose = isinstance(node.value, str) and re.match(r"\(\?[a-wyz]*x[a-z]*\)", node.value)
        return ast.Constant("(?x)") if verbose else node


def same_python(a: str, b: str) -> bool:
    return ast.dump(_WithoutText().visit(ast.parse(a))) == ast.dump(_WithoutText().visit(ast.parse(b)))


def _rebinds_re(tree: ast.Module) -> bool:
    return any(
        (isinstance(n, ast.Name) and n.id == "re" and not isinstance(n.ctx, ast.Load))
        or (isinstance(n, ast.arg) and n.arg == "re")
        or (isinstance(n, ast.alias) and n.asname == "re" and n.name != "re")
        or (isinstance(n, ast.ImportFrom) and any(a.name == "re" and not a.asname for a in n.names))
        or (isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)) and n.name == "re")
        or (isinstance(n, ast.ExceptHandler) and n.name == "re")
        or (isinstance(n, (ast.MatchAs, ast.MatchStar)) and n.name == "re")
        or (isinstance(n, ast.MatchMapping) and n.rest == "re")
        for n in ast.walk(tree)
    )


SEMICOLON = re.compile(r"[ \t]*;[ \t]*")


def python(s: str) -> Found:
    try:
        encoding = tokenize.detect_encoding(io.BytesIO(s.encode()).readline)[0]
    except SyntaxError as e:
        raise LexError(str(e)) from e
    if not encoding.startswith("utf-8"):
        raise LexError(f"the file declares the encoding {encoding}, and only UTF-8 is supported")
    starts = _line_starts(s)
    found: Found = []
    before: tuple[str, ...] = ()
    try:
        tokens = list(tokenize.generate_tokens(io.StringIO(s).readline))
        tree = ast.parse(s)
        rebound = _rebinds_re(tree)
        code = [t for t in tokens if t.type not in (tokenize.COMMENT, tokenize.NL)]
        whole = {a.start for a, b in zip(code, code[1:]) if b.string in (",", ")")}
        for t in tokens:
            if t.type == tokenize.COMMENT:
                a = starts[t.start[0] - 1] + t.start[1]
                continues = s[: a - t.start[1]].endswith("\\\n") and not s[a - t.start[1]:a].strip()
                found.append(Comment(a, a + len(t.string), "line comment", "python", leaves="\n" if continues else ""))
            elif t.type == tokenize.STRING and before[-4:] in REGEX_CALLS and before[0] != "." and t.start in whole and not rebound and (m := VERBOSE.match(t.string)):
                if "r" in m[1].lower() or "\\" not in t.string:
                    a = starts[t.start[0] - 1] + t.start[1]
                    found.extend(verbose_regex(s, a + m.end(), a + len(t.string) - len(m[2])))
            if t.type not in (tokenize.COMMENT, tokenize.NL):
                before = (*before[-4:], t.string)
        compile(tree, "<source>", "exec", dont_inherit=True)
    except (tokenize.TokenError, SyntaxError) as e:
        raise LexError(f"not valid Python: {e}") from e
    lines = s.split("\n")

    def offset(line: int, column: int) -> int:
        return starts[line - 1] + len(lines[line - 1].encode()[:column].decode())

    sole = _sole_statements(tree)
    printed = _printed_docs(tree)
    for node in ast.walk(tree):
        if _is_text(node) and node not in printed:
            a, b = offset(node.lineno, node.col_offset), offset(node.end_lineno, node.end_col_offset)
            if node not in sole and (m := SEMICOLON.match(s, b)):
                b = m.end()
            found.append(Comment(a, b, "docstring", "python", leaves="pass" if node in sole else ""))
    return sorted(found, key=lambda c: c.start)


HEREDOC = re.compile(r"""<<(-?)[ \t]*((?:'[^'\n]*'|"[^"\\$`\n]*"|\\[^\n]|[^\s'"\\;&|()<>$`])+)""")
EXPANDS = re.compile(r"\\\n|\$[\w({@*#?!$-]|`")
QUOTING = re.compile(r"""'([^']*)'|"([^"]*)"|\\(.)""")
PLAIN_FLAG = "(?:(?![cs])[a-zA-Z])"
NO_MORE_WORDS = r"\s*(?=$|[<>&|;)]|\d>)"
SHELL_WORD = r"""(?:'[^']*'|"[^"]*"|\\.|[^\s'"\\|;&])+"""
LONG_FLAG = rf"--(?:[\w-]+(?:={SHELL_WORD})?)?"
WRAPPERS = "|".join(
    rf"{name}(?:\s+(?:-[{takes}]\s+{SHELL_WORD}|-(?![{takes}]\s)[a-zA-Z0-9]+|{LONG_FLAG}))*"
    for name, takes in {
        "env": "uC", "sudo": "ughpCT", "exec": "a", "command": "_", "time": "of", "nohup": "_", "nice": "n",
    }.items()
)
REDIRECT = rf"(?:\d*|&)(?:>>|>\||[<>]&|<>|>|<(?!<))\s*{SHELL_WORD}"
STARTS = rf"\s*(?:(?:{REDIRECT}|function\s+[^\s(){{}}]+\s+{{|coproc(?:\s+\w+(?=\s+{{))?|if|then|else|elif|do|while|until|!|{{|(?:[\w./~-]*/)?(?:{WRAPPERS})|\w+(?:\[[^\]\s]*\])?\+?=(?:{SHELL_WORD})?)\s+)*(?:[\w./~-]*/)?"
RUNS_PYTHON = re.compile(rf"{STARTS}python[\d.]*(?:\s+-(?:[WX]\s*\S+|[a-bd-ln-zA-Z]+))*(?:\s+-(?=\s|$)|{NO_MORE_WORDS})")
RUNS_SHELL = re.compile(
    rf"{STARTS}(?:sh|bash|dash|zsh|ksh)(?:\s+(?:-{PLAIN_FLAG}*o\s+\w+|-{PLAIN_FLAG}+|--[\w-]+))*"
    rf"(?:\s+-(?:{PLAIN_FLAG}*s{PLAIN_FLAG}*)?(?=\s|$)|{NO_MORE_WORDS})"
)
PRINTS = re.compile(r"\s*(?:cat|echo|printf|tee|read)\b")
WRITES = re.compile(r"(?<![0-9&])1?>>?(?!&)")
AWK = re.compile(rf"{STARTS}[gmn]?awk(?:\s+-[Fv]\s*{SHELL_WORD})*\s+$")
GLOB = re.compile(r"[@?*+!]\((?:[^()\s'\"`$\\]|[@?*+!]\([^()\s'\"`$\\]*\))*\)")
OTHER_GLOB = re.compile(r"[@?*+!]\(")
REGEX_OPERAND = re.compile(r"=~[ \t]+(?:(?!&&)\S)*$")
OTHER_INPUT = re.compile(r"(?<![^\s;|&()])(?:0*[1-9]\d*|\{\w+\})$")
PLAIN_QUOTE = re.compile(r"""["'](?!\d+["'])([\w./=:+$-]+)["']""")
LATER_INPUT = re.compile(r"(?<![\d<}])0?<(?!\()")
SHELL_BREAK = " \t\n;&|()<>"


AWK_WORD = re.compile(r"[A-Za-z_]\w*")
AWK_BRACKET = r"\[\^?\]?(?:\[([:.=])(?:(?!\1\]).)*\1\]|\\[\s\S]|[^\]\\\n])*\]"
AWK_REGEX = re.compile(rf"/(?:{AWK_BRACKET}|\\[\s\S]|[^/\\\n\[])*/")


def awk(s: str) -> Found:
    found: Found = []
    controls: list[bool] = []
    i, operand, word = 0, False, ""
    while i < len(s):
        c = s[i]
        if c == "#":
            j = _line_end(s, i)
            continues = s[:i].rstrip(" \t").endswith("\\\n")
            found.append(Comment(i, j, "line comment", "awk", leaves="\n" if continues else ""))
            i = j
        elif c == '"':
            i, operand = _quoted(s, i, '"'), True
        elif c == "/" and not operand:
            if not (m := AWK_REGEX.match(s, i)):
                raise LexError("unterminated regular expression")
            i, operand = m.end(), True
        elif m := AWK_WORD.match(s, i):
            i, word = m.end(), m[0]
            operand = word not in ("return", "print", "printf", "in", "case", "else", "do", "exit")
            continue
        elif s.startswith(("++", "--"), i):
            i += 2
        elif c == "(":
            controls.append(word in ("if", "while", "for"))
            i, operand = i + 1, False
        elif c == ")":
            i, operand = i + 1, not (controls and controls.pop())
        elif c in " \t" or s.startswith("\\\n", i):
            i += 1 if c in " \t" else 2
            continue
        else:
            operand = c.isdigit() or c in "]."
            i += 2 if c == "\\" else 1
        word = ""
    return found


COMMAND_START = re.compile(r"(?:\s|\\\n|(?:if|then|elif|else|while|until|do|time|!|\{|coproc)(?=\s))*")
CASE_END = re.compile(COMMAND_START.pattern + r"(?:case\s[\s\S]*\sin\s+)?")


DEFAULT_VALUE = re.compile(r"!?(?:\w+|[@*#?$!-])(?:\[[^\]\n]*\])?:?[-=+?]")


HEREDOC_ESCAPE = re.compile(r"\\[\\$`\r\n]")


class _Shell:
    def __init__(self, s: str) -> None:
        self.s = s
        self.found: Found = []
        self.heredocs: list[tuple[str, bool, str, bool]] = []

    def heredoc_bodies(self, i: int) -> int:
        s = self.s
        for word, tabs, command, expands in self.heredocs:
            start = i
            while True:
                if i >= len(s):
                    raise LexError(f"heredoc {word} never ends")
                stop = _line_end(s, i)
                line = s[i:stop]
                if (line.lstrip("\t") if tabs else line) == word:
                    break
                i = stop + 1
            self.embedded(start, i, command, tabs, expands)
            i = stop
            if i < len(s):
                i += 1
        self.heredocs = []
        return i

    def embedded(self, start: int, end: int, command: str, tabs: bool, expands: bool) -> None:
        if expands and (EXPANDS.search(self.s, start, end) or HEREDOC_ESCAPE.search(self.s, start, end)):
            return
        first = self.s[start:end].split("\n", 1)[0]
        first = first.lstrip("\t") if tabs else first
        shebang = first if first.startswith("#!") else ""
        if PRINTS.match(command):
            source = shebang if WRITES.search(command) else ""
            lang = "python" if "python" in source else "shell" if "sh" in source else None
        else:
            lang = "python" if RUNS_PYTHON.match(command) else "shell" if RUNS_SHELL.match(command) else None
        if lang:
            indent = end - start if tabs else 0
            try:
                self.found.extend(_dedented(self.s, start, end, indent, lang, "\t"))
            except LexError:
                return

    def double(self, i: int) -> int:
        s = self.s
        while i < len(s):
            c = s[i]
            if c == "\\":
                i += 2
            elif c == '"':
                return i + 1
            elif c == "$":
                i = self.dollar(i, True)
            elif c == "`":
                i = _quoted(s, i, "`")
            else:
                i += 1
        raise LexError("unterminated string")

    def dollar(self, i: int, quoted: bool = False) -> int:
        s = self.s
        if s.startswith("${{", i):
            return _until(s, "}}", i, "expression")
        if s.startswith("$((", i):
            return self.arithmetic(i + 3, quoted)
        if s.startswith("$(", i):
            return self.commands(i + 2, ")")
        if s.startswith("${", i):
            return self.parameter(i + 2, quoted)
        return i + 1

    def arithmetic(self, i: int, quoted: bool = False) -> int:
        s, depth = self.s, 2
        while i < len(s) and depth:
            if s.startswith("$'", i):
                if quoted:
                    raise LexError("a $'...' string in quoted arithmetic")
                i = _quoted(s, i + 1, "'")
                continue
            if s[i] == "$":
                i = self.dollar(i)
                continue
            if s[i] in "\"'\\":
                i = i + 2 if s[i] == "\\" else self.double(i + 1) if s[i] == '"' else _until(s, "'", i + 1, "string")
                continue
            depth += (s[i] == "(") - (s[i] == ")")
            i += 1
        if depth:
            raise LexError("unterminated arithmetic")
        return i

    def arithmetic_command(self, i: int) -> int | None:
        found = len(self.found)
        try:
            end = self.arithmetic(i + 2)
        except LexError:
            end = 0
        if self.s[i:i + 2] == "((" and self.s[end - 2:end] == "))":
            return end
        del self.found[found:]
        return None

    def parameter(self, i: int, quoted: bool) -> int:
        s = self.s
        plain = quoted and DEFAULT_VALUE.match(s, i)
        while i < len(s):
            c = s[i]
            if c == "\\":
                i += 2
            elif c == "}":
                return i + 1
            elif c == '"':
                i = self.double(i + 1)
            elif c == "'" and not plain:
                i = _until(s, "'", i + 1, "string")
            elif s.startswith("$'", i) and not plain:
                i = _quoted(s, i + 1, "'")
            elif c == "$":
                i = self.dollar(i, bool(plain))
            else:
                i += 1
        raise LexError("unterminated parameter expansion")

    def in_regex(self, i: int) -> bool:
        return bool(REGEX_OPERAND.search(self.s[self.s.rfind("\n", 0, i) + 1:i]))

    def in_pattern(self, i: int, groups: list[bool], grouped: bool) -> bool:
        before = self.s[i - 1]
        if not all(groups):
            return True
        return not (
            before in " \t\n(&"
            or (before == ")" and grouped)
            or (before == "|" and not self.in_regex(i))
        )

    def ends_command(self, i: int) -> bool:
        s = self.s
        return s[i] in "\n;|()" or (s[i] == "&" and s[i - 1] not in "<>" and s[i + 1:i + 2] != ">")

    def outline(self, i: int, end: int) -> str:
        s, found, heredocs = self.s, self.found[:], self.heredocs[:]
        text = ""
        while i < end and not self.ends_command(i):
            start = i
            if s[i] == "#" and (not text or text[-1] in SHELL_BREAK):
                break
            if s[i] == "\\":
                i += 2
            elif s[i] == "'":
                i = _until(s, "'", i + 1, "string")
            elif s.startswith("$'", i):
                i = _quoted(s, i + 1, "'")
            elif s[i] == '"':
                i = self.double(i + 1)
            elif s[i] == "$":
                i = self.dollar(i)
            elif s[i] == "`":
                i = _quoted(s, i, "`")
            elif s.startswith(("<(", ">("), i):
                i = self.commands(i + 2, ")")
            else:
                text, i = text + s[i], i + 1
                continue
            if s[start:i] == "\\\n":
                continue
            plain = PLAIN_QUOTE.fullmatch(s, start, i)
            text += plain[1].replace("$", "q") if plain else "q"
        self.found, self.heredocs = found, heredocs
        return text

    def commands(self, i: int, closer: str = "") -> int:
        outer, self.heredocs = self.heredocs, []
        try:
            end = self.read_commands(i, closer)
        except LexError:
            self.heredocs = outer
            raise
        self.heredocs = outer + self.heredocs
        return end

    def read_commands(self, i: int, closer: str) -> int:
        s, n = self.s, len(self.s)
        depth, cases, word, fresh, command, test = 0, [], "", True, i, False
        groups: list[bool] = []
        grouped = False
        while i < n:
            c = s[i]
            if c == "#" and fresh and not (test and self.in_pattern(i, groups, grouped)):
                j = _line_end(s, i)
                line = s.rfind("\n", 0, i) + 1
                continues = s[line - 2:line] == "\\\n" and not s[line:i].strip()
                self.found.append(Comment(i, j, "line comment", "shell", leaves="\n" if continues else ""))
                i = j
                continue
            if s.startswith("((", i) and not word and (end := self.arithmetic_command(i)):
                i = end
                continue
            if m := GLOB.match(s, i):
                i, word, fresh = m.end(), word + "(", False
                continue
            if not test and OTHER_GLOB.match(s, i) and not (c == "!" and COMMAND_START.fullmatch(s, command, i)):
                raise LexError("a file pattern that this reader can't follow")
            if c in "<>" and s[i + 1:i + 2] == "(":
                i, word, fresh = self.commands(i + 2, ")"), word + "<", False
                continue
            if c in SHELL_BREAK:
                test = word == "[[" or (test and word != "]]")
                if test and c == "(":
                    groups.append(all(groups) and s[i - 1] in " \t\n(&|!" and not self.in_regex(i))
                elif test and c == ")" and groups:
                    grouped = groups.pop()
                elif not test:
                    groups = []
                if word == "case" and COMMAND_START.fullmatch(s, command, i - 4):
                    cases.append(depth)
                elif word == "esac" and cases and CASE_END.fullmatch(s, command, i - 4):
                    cases.pop()
                word, fresh = "", True
                if self.ends_command(i):
                    command = i + 1
                if c == "\n":
                    i = command = self.heredoc_bodies(i + 1) if self.heredocs else i + 1
                elif c == "(":
                    depth, i = depth + 1, i + 1
                elif c == ")":
                    i += 1
                    if cases and cases[-1] == depth:
                        continue
                    if depth:
                        depth -= 1
                    elif closer:
                        return i
                elif s.startswith("<<<", i):
                    i += 3
                elif s.startswith("<<", i):
                    m = HEREDOC.match(s, i)
                    if not m:
                        raise LexError("heredoc with a delimiter this reader does not know")
                    before, after = self.outline(command, i), self.outline(m.end(), n)
                    is_input = not OTHER_INPUT.search(before) and not LATER_INPUT.search(after)
                    reader = before + after if is_input else ""
                    delimiter = QUOTING.sub(lambda q: q[1] or q[2] or q[3] or "", m[2])
                    self.heredocs.append((delimiter, bool(m[1]), reader, not QUOTING.search(m[2])))
                    i = m.end()
                else:
                    i += 1
                continue
            fresh = False
            if c == "\\":
                if s[i + 1:i + 2] == "\n":
                    fresh = not word
                else:
                    word += "\\"
                i += 2
            elif c == "'":
                end = _until(s, "'", i + 1, "string")
                after = end
                while s.startswith("\\\n", after):
                    after += 2
                if s[after:after + 1] in SHELL_BREAK and AWK.match(self.outline(command, i)):
                    try:
                        self.found.extend(_shift(awk(s[i + 1:end - 1]), i + 1))
                    except LexError:
                        pass
                i, word = end, word + "'"
            elif s.startswith("$'", i):
                i, word = _quoted(s, i + 1, "'"), word + "'"
            elif c == '"':
                i, word = self.double(i + 1), word + '"'
            elif c == "$":
                i, word = self.dollar(i), word + "$"
            elif c == "`":
                i, word = _quoted(s, i, "`"), word + "`"
            else:
                i, word = i + 1, word + c
        if closer:
            raise LexError("unterminated command substitution")
        if self.heredocs:
            raise LexError("heredoc never starts")
        return i


def shell(s: str) -> Found:
    reader = _Shell(s)
    reader.commands(0)
    return sorted(reader.found, key=lambda c: c.start)


TOML_RUN = re.compile(r"^[ \t]*run[ \t]*=[ \t]*$")


TOML_ESCAPE = re.compile(r'\\(?:u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|[ \t]*\r?\n\s*|[^\n])')
TOML_ESCAPED = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f", "e": "\x1b"}


def _toml_command(s: str, i: int, end: int, escapes: bool) -> Found:
    text, at = [], []
    while i < end:
        at.append(i)
        if escapes and s[i] == "\\" and (m := TOML_ESCAPE.match(s, i, end)):
            i = m.end()
            if not m[0][1:].strip():
                at.pop()
            elif len(m[0]) > 2:
                text.append(chr(int(m[0][2:], 16)))
            else:
                text.append(TOML_ESCAPED.get(m[0][1], m[0][1]))
        elif s.startswith("\r\n", i):
            text.append("\n")
            i += 2
        else:
            text.append(s[i])
            i += 1
    at.append(end)
    decoded = "".join(text)
    return [
        replace(
            c, start=at[c.start], end=at[c.end], base=at[c.base],
            exact=c.exact or (escapes and not c.leaves and decoded[:c.start].rstrip(" \t").endswith("\\")),
        )
        for c in shell(decoded)
    ]


TOML_TABLE = re.compile(r"^[ \t]*\[", re.M)
TASK_SHELL = re.compile(r"""^[ \t]*["']?(?:\w*default_inline_)?shell(?:_args)?["']?[ \t]*=[ \t]*(.*)""", re.M)
KNOWN_SHELL = re.compile(r"""\[?\s*["'](?:[\w./-]*/)?(?:env\s+)?(?:bash|dash|ksh|sh|zsh)(?![\w.-])""")
OTHER_SHEBANG = re.compile(r"\s*#!(?![^\n]*\b(?:bash|dash|ksh|sh|zsh)\b)")


LONG_TEXT = re.compile(r'''"""(?:\\[\s\S]|[^\\])*?"""|\'\'\'[\s\S]*?\'\'\'|"(?:\\.|[^"\\\n])*"|'[^'\n]*'|#[^\n]*''')


def _without_long_text(s: str) -> str:
    return LONG_TEXT.sub(lambda m: re.sub(r"[^\n]", " ", m[0]) if m[0][:3] in ('"""', "\'\'\'") else m[0], s)


def _runs_shell(s: str, start: int, end: int, body: int) -> bool:
    if OTHER_SHEBANG.match(s, body):
        return False
    s = _without_long_text(s)
    table = max((m.start() for m in TOML_TABLE.finditer(s, 0, start)), default=0)
    after = TOML_TABLE.search(s, end)
    for m in TASK_SHELL.finditer(s):
        near = table <= m.start() < (after.start() if after else len(s))
        if (near or "default_inline" in m[0]) and not KNOWN_SHELL.match(m[1]):
            return False
    return True


def toml(s: str) -> Found:
    found: Found = []
    i, n = 0, len(s)
    while i < n:
        c = s[i]
        if c == "#":
            j = _line_end(s, i)
            found.append(Comment(i, j, "line comment", "toml"))
            i = j
        elif s.startswith('"""', i) or s.startswith("'''", i):
            quote = s[i:i + 3]
            end = _quoted(s, i, quote) if c == '"' else _until(s, quote, i + 3, "string")
            while s[end:end + 1] == c:
                end += 1
            if TOML_RUN.match(s[s.rfind("\n", 0, i) + 1:i]) and _runs_shell(s, i, end, i + 3):
                body = i + 3 + (2 if s.startswith("\r\n", i + 3) else s.startswith("\n", i + 3))
                found.extend(_toml_command(s, body, end - 3, c == '"'))
            i = end
        elif c == '"':
            i = _quoted(s, i, '"')
        elif c == "'":
            i = _until(s, "'", i + 1, "string")
        else:
            i += 1
    return found


KEEPS_BREAKS = re.compile(r"[|>]\d?\+\d?(?:[ \t]+#.*)?$")
EXPLICIT_INDENT = re.compile(r"[|>][+-]?([1-9])[+-]?$")
ITEM_KEY = re.compile(r"[ ]*(?:-[ ]+)*(?=[^ -][^#]*:[ ])")
INNER_KEY = re.compile(r"^[ \t]*(?:-[ \t]+)?(run|exclude_paths):[ \t]")
OTHER_SHELL = re.compile(r"""\bshell["']?:\s*(?:[>|][-+\d]*\s+)?["']?(?![>|]|(?:[\w./-]*/)?(?:env\s+)?(?:bash|sh)(?![\w.]))[^\s"']""")
SHELL_KEY = re.compile(r"""\bshell["']?:""")
STEP_KEY = re.compile(r"""( *(?:- +)*)["']?([\w-]+)["']?:(?=\s|$)""")
INNER_LANGUAGE = {"run": "shell", "exclude_paths": "patterns"}


class _Yaml:
    def __init__(self, s: str, found: Found) -> None:
        self.s = s
        self.found = found
        self.state = "open"
        self.depth = 0
        self.owner = -1
        self.block = False

    def separates(self, i: int) -> bool:
        after = self.s[i + 1:i + 2]
        return after in tuple(" \t\r\n") or not after or (self.depth > 0 and after in ",[]{}")

    def flow(self, c: str) -> None:
        self.depth += (c in "[{") - (c in "]}")
        self.state = "closed" if c in "]}" else "open"

    def line(self, i: int, end: int) -> tuple[int, int]:
        s, start = self.s, i
        lead = len(s[i:end]) - len(s[i:end].lstrip(" "))
        text = s[i + lead:end]
        node, self.block = lead, False
        if not self.depth and re.match(r"(?:---|\.\.\.)(?!\S)", s[i:end]):
            i, self.state, self.owner = i + 3, "open", -1
        elif not self.depth and text.strip() and (self.state != "plain" or lead <= self.owner):
            self.state = "open"
        fresh = True
        while i < end:
            c = s[i]
            if c in " \t\r":
                i += 1
                continue
            if c == "#" and (i == start or s[i - 1] in " \t\n"):
                self.found.append(Comment(i, end, "line comment", "yaml"))
                self.state = "closed" if self.state == "plain" else self.state
                return i, end
            if fresh and self.state == "open":
                node, fresh = i - start, False
            if self.depth and c in "[]{},":
                self.flow(c)
            elif c == ":" and (self.separates(i) or self.state == "closed"):
                self.state, fresh = "open", True
                if not self.depth:
                    self.owner = node
            elif self.state == "open" and c in "-?" and self.separates(i):
                fresh = True
                if not self.depth:
                    self.owner = i - start
            elif self.state == "open" and c in "&!":
                while i < end and s[i] not in " \t":
                    i += 1
                continue
            elif self.state == "open" and c in "\"'":
                i = _quoted(s, i, '"') if c == '"' else _yaml_single(s, i)
                self.state = "closed"
                if i > end:
                    end = _line_end(s, i)
                continue
            elif self.state == "open" and c in "[{":
                self.flow(c)
            elif self.state == "open" and c in "|>" and not self.depth:
                self.state, self.block = "closed", True
            elif self.state == "open":
                self.state = "plain"
            i += 1
        return end, end


def _yaml_single(s: str, i: int) -> int:
    i = _until(s, "'", i + 1, "string")
    while s[i:i + 1] == "'":
        i = _until(s, "'", i + 1, "string")
    return i


def _siblings(lines: list[str], at: int, column: int) -> list[int]:
    rows = [at]
    for step in (-1, 1):
        n = at
        while 0 <= n < len(lines):
            line = lines[n]
            text = line.lstrip(" ")
            if text and not text.startswith("#"):
                if n != at and len(line) - len(text) < column and (step == 1 or not text.startswith("-")):
                    break
                key = STEP_KEY.match(line)
                if n != at and key and len(key[1]) == column:
                    rows.append(n)
                if step == -1 and len(line) - len(text) < column:
                    break
            n += step
    return rows


def _block(lines: list[str], at: int, column: int) -> str:
    end = at + 1
    while end < len(lines):
        text = lines[end].lstrip(" ")
        if text and not text.startswith("#") and len(lines[end]) - len(text) <= column:
            break
        end += 1
    return "\n".join(lines[at:end])


def _other_shell(s: str, run: int) -> bool:
    lines = s.split("\n")
    at = s.count("\n", 0, run)
    column = len(STEP_KEY.match(lines[at])[1])
    wanted, windows = "shell", False
    while True:
        rows = _siblings(lines, at, column)
        for n in rows:
            name = STEP_KEY.match(lines[n])[2]
            block = _block(lines, n, column)
            if name == wanted and SHELL_KEY.search(block):
                return bool(OTHER_SHELL.search(block))
            if name == "runs-on":
                windows = "windows" in block or ("${{" in block and "windows" in s)
        wanted = "defaults"
        at = min(rows)
        while at >= 0:
            key = STEP_KEY.match(lines[at])
            if key and len(key[1]) < column and not lines[at].lstrip().startswith("#"):
                break
            at -= 1
        if at < 0:
            return windows
        column = len(key[1])


def yaml(s: str) -> Found:
    found: Found = []
    reader = _Yaml(s, found)
    i, n = 0, len(s)
    while i < n:
        line = i
        code_end, end = reader.line(i, _line_end(s, i))
        i = end + 1
        if not reader.block:
            continue
        parent = len(s[line:end]) - len(s[line:end].lstrip(" "))
        start, indent = i, 0
        header = s[line:code_end].rstrip()
        if m := EXPLICIT_INDENT.search(header):
            key = ITEM_KEY.match(header)
            indent = (key.end() if key else parent) + int(m[1])
        while i < n:
            stop = _line_end(s, i)
            text = s[i:stop]
            lead = len(text) - len(text.lstrip(" "))
            if text.strip():
                indent = indent or lead
                if lead < indent or indent <= parent:
                    break
            i = stop + 1
        if KEEPS_BREAKS.search(header) and s[i:_line_end(s, i)].lstrip().startswith("#"):
            raise LexError("a comment after a block of text that keeps its last line breaks")
        folded = header.rstrip("+-123456789").endswith(">")
        if (key := INNER_KEY.match(s[line:end])) and indent and not folded and not (key[1] == "run" and _other_shell(s, line)):
            found.extend(_dedented(s, start, min(i, n), indent, INNER_LANGUAGE[key[1]], newlines=True))
    return sorted(found, key=lambda c: c.start)


ASYNC_FUNCTION = re.compile(
    r"async(?:[^\S\n\r\u2028\u2029]|/\*(?:(?!\*/)[^\n\r\u2028\u2029])*\*/)+function(?![\w$])"
)
OBJECT_AFTER = {*"([,=?:&|+-*%!~^<", "/", "keyword", "extends", "await"}
REGEX_AFTER_WORD = {
    "return", "typeof", "case", "in", "void", "delete", "throw", "new", "instanceof",
}




def _regex_end(s: str, i: int) -> int:
    j, in_class = i + 1, False
    while j < len(s) and s[j] != "\n":
        if s[j] == "\\":
            j += 1
        elif s[j] == "[":
            in_class = True
        elif s[j] == "]":
            in_class = False
        elif s[j] == "/" and not in_class:
            return j + 1
        j += 1
    raise LexError("unterminated regular expression")


LINE_BREAK = re.compile("[\\n\\r\\u2028\\u2029]")
NUMBER = re.compile(r"[0-9][\w.]*")
NAME = re.compile(r"#?(?:[\w$]|\\u(?:[0-9A-Fa-f]{4}|\{[0-9A-Fa-f]+\})|[^\x00-\x7f\s\ufeff])+")
LABEL = re.compile(NAME.pattern + r"\s*:(?!:)")
GAP = r"(?:\s|//[^\n]*|/\*(?:(?!\*/)[\s\S])*\*/)*"
PROPERTY_NAME = re.compile(rf"""{GAP}(?:[:?,}}=]|as{GAP}[\w$"'][^{{(<,}}]*[,}}])""")
QUESTION = re.compile(r"(?<!\?)\?(?!\?|\.(?!\d))")
JUMP = re.compile(r"debugger(?![\w$])|(?:break|continue)(?![\w$])(?:[ \t]+" + NAME.pattern + ")?")
ENDS_AT_LINE = re.compile(
    r"(?:return|yield)(?:[^\S\n\r\u2028\u2029]|/\*(?:(?!\*/)[^\n\r\u2028\u2029])*\*/)*"
    r"(?:[\n\r\u2028\u2029]|//|/\*(?:(?!\*/)[\s\S])*[\n\r\u2028\u2029])"
)
SCRIPT_LINE_END = re.compile("[\\n\\r\\u2028\\u2029]|$(?![\\s\\S])")


def script(s: str) -> Found:
    found: Found = []
    braces: list[str] = []
    parens: list[bool] = []
    values: list[int] = []
    cases: list[list[int]] = []
    asserted: tuple[int, int] | None = None
    i, n, last = 0, len(s), ""
    after_condition = False
    token_end, between, declared = 0, False, -1
    while i < n:
        c = s[i]
        if not between:
            token_end = i
        between = c.isspace() or s.startswith(("//", "/*"), i)
        if c == "\ufeff":
            raise LexError("a byte order mark inside a script")
        if c.isspace():
            i += 1
        elif s.startswith("<!--", i) or (s.startswith("-->", i) and (not last or LINE_BREAK.search(s, token_end, i))):
            raise LexError("an HTML-style comment in a script")
        elif s.startswith("#!", i) and i == 0:
            i = SCRIPT_LINE_END.search(s, i).start()
            found.append(Comment(0, i, "line comment", "script"))
        elif s.startswith("//", i):
            j = SCRIPT_LINE_END.search(s, i).start()
            found.append(Comment(i, j, "line comment", "script"))
            i = j
        elif s.startswith("/*", i):
            j = _until(s, "*/", i + 2, "block comment")
            found.append(Comment(i, j, "block comment", "script"))
            i = j
        elif c in "\"'":
            i, last = _quoted(s, i, c), "value"
        elif c == "`" or (c == "}" and braces and braces[-1] == "`"):
            if c == "}":
                braces.pop()
            i, opened = _template(s, i + 1)
            if opened:
                braces.append("`")
            last = "(" if opened else "value"
        elif c == "/":
            operand = last in ("value", "]", "}") or (last == ")" and not after_condition)
            if operand and LINE_BREAK.search(s, token_end, i):
                raise LexError("a slash that starts a line, which may divide or start a pattern")
            if last == ">":
                raise LexError("a slash after >, which may end a type")
            if last == ";" and asserted == (len(braces), len(parens)):
                raise LexError("a slash after a type assertion")
            if last == "await":
                raise LexError("a slash after await or yield, which may be names")
            i, last = (i + 1, "/") if operand else (_regex_end(s, i), "value")
        elif m := NUMBER.match(s, i):
            i, last = m.end(), "value"
        elif m := NAME.match(s, i):
            j, word = m.end(), m[0]
            if last != "." and word in ("const", "let", "var", "using"):
                declared = j
            if last != "." and word == "async" and ASYNC_FUNCTION.match(s, i):
                i = j
                continue
            if word in ("as", "satisfies") and last in ("value", ")", "]", "}"):
                asserted = len(braces), len(parens)
            if (last in OBJECT_AFTER or last == "=>") and word in ("function", "class") and not PROPERTY_NAME.match(s, j):
                values.append(len(parens))
            in_block = not braces or braces[-1] == "block"
            if in_block and last in ("", ";", "{", "block") and word != "case" and (m := LABEL.match(s, i)):
                i, last = m.end(), ";"
                continue
            if in_block and last != "." and word == "case":
                cases.append([len(braces), len(parens), 0])
            if last == "condition" and word == "await":
                i = j
                continue
            if last != "." and ENDS_AT_LINE.match(s, i):
                last = ";"
            elif last != "." and word in ("await", "yield"):
                last = "await"
            elif word == "of" and parens and parens[-1] and last in ("value", "]", "}") and declared != token_end:
                last = "keyword"
            elif last != "." and word in REGEX_AFTER_WORD:
                last = "keyword"
            elif last != "." and word in ("export", "extends"):
                last = word
            elif last == "export" and word == "default":
                last = "default"
            elif last != "." and word in ("do", "else"):
                last = "block"
            elif last != "." and word in ("if", "while", "for", "with"):
                last = "condition"
            elif last != "." and (m := JUMP.match(s, i)):
                j, last = m.end(), ";"
            else:
                last = "value"
            i = j
        else:
            closed = c
            if c in ";)}" and asserted == (len(braces), len(parens)):
                asserted = None
            if cases and cases[-1][:2] == [len(braces), len(parens)]:
                if QUESTION.match(s, i):
                    cases[-1][2] += 1
                elif c == ":" and cases[-1][2]:
                    cases[-1][2] -= 1
                elif c == ":":
                    cases.pop()
                    closed = ";"
            if c == "{":
                value = last in OBJECT_AFTER or last == "default"
                if values and values[-1] == len(parens) and (last in (">", "keyword") or not value):
                    values.pop()
                    value = True
                braces.append("object" if value else "block")
            elif c == "}":
                if not braces:
                    raise LexError("unbalanced brace")
                closed = "}" if braces.pop() == "object" else ";"
            elif c == "(":
                parens.append(last == "condition")
            elif c == ")":
                after_condition = parens.pop() if parens else False
            same_line = not LINE_BREAK.search(s, token_end, i)
            if s.startswith(("++", "--"), i) and same_line and last in ("value", ")", "]"):
                i += 2
                continue
            asserts = c == "!" and s[i + 1:i + 2] != "=" and same_line
            if asserts and (last in ("value", "]") or (last == ")" and not after_condition)):
                i += 1
                continue
            i, last = i + 1, "=>" if c == ">" and s[i - 1] == "=" else closed
    if braces:
        raise LexError("unbalanced brace")
    return found


def _template(s: str, i: int) -> tuple[int, bool]:
    while i < len(s):
        if s[i] == "\\":
            i += 2
        elif s[i] == "`":
            return i + 1, False
        elif s.startswith("${", i):
            return i + 2, True
        else:
            i += 1
    raise LexError("unterminated template")


def _css_letter(c: str) -> str:
    codes = f"{ord(c):x}|{ord(c.upper()):x}"
    plain = "" if c in "abcdef" else r"\\?"
    return rf"(?:{plain}{c}|\\0{{0,4}}(?:{codes})(?:\r\n|[ \t\n\r\f]|(?![0-9a-f])))"


CSS_URL = re.compile(
    "".join(map(_css_letter, "url")) + r"\([ \t\n\r\f]*(?![\"' \t\n\r\f)])(?:\\[\s\S]|[^)\\])*\)", re.I
)


def css(s: str) -> Found:
    found: Found = []
    i = 0
    while i < len(s):
        if s.startswith("/*", i):
            j = _until(s, "*/", i + 2, "block comment")
            found.append(Comment(i, j, "block comment", "css"))
            i = j
        elif m := CSS_URL.match(s, i):
            i = m.end()
        elif s[i] == "\\":
            i += 2
        elif s[i] in "\"'":
            i = _quoted(s, i, s[i])
        else:
            i += 1
    return found


ELEMENT = re.compile(r"<(script|style|textarea|title)\b((?:\"[^\"]*\"|'[^']*'|[^>\"'])*)>", re.I)
TYPE = re.compile(r"(?:^|\s)type\s*=\s*(?:\"([^\"]*)\"|'([^']*)'|([^\s\"'>]+))", re.I)
SCRIPT_TYPES = {"", "module", "text/javascript", "application/javascript", "text/ecmascript", "application/ecmascript", "text/babel"}


HTML = re.compile(r"<!doctype html|<html\b", re.I)
REFERENCE = re.compile(r"&#?\w+;")
SECTION = re.compile(r"\s*<!\[CDATA\[((?:(?!<!\[CDATA\[|\]\]>).)*)\]\]>\s*", re.S)


def _element_language(name: str, attributes: str) -> str:
    m = TYPE.search(attributes)
    kind = (m[1] or m[2] or m[3] or "").strip().lower() if m else ""
    if name == "style":
        return "css" if kind in ("", "text/css") else ""
    if name != "script":
        return ""
    return "script" if kind in SCRIPT_TYPES else "json" if kind.endswith("json") or kind in ("importmap", "speculationrules") else ""


KEEPS_SPACE = re.compile(r"<pre\b|xml:space\s*=\s*[\"']preserve|white-space\s*:", re.I)


BESIDE = re.compile(r"(?:\s|<!--(?:(?!-->)[\s\S])*-->)*")


FOREIGN = re.compile(r"<(?:svg|math)\b", re.I)


def markup(s: str) -> Found:
    found: Found = []
    xml = s.startswith("<?xml") or not HTML.search(s)
    exact = bool(KEEPS_SPACE.search(s))
    i, text = 0, False
    while i < len(s):
        if s[i] != "<":
            text = text or not s[i].isspace()
            i += 1
        elif s.startswith("<!--", i):
            j = _until(s, "-->", i + 4, "comment")
            after = BESIDE.match(s, j).end()
            beside = text or s[after:after + 1] not in ("", "<") or s.startswith("<![CDATA[", after)
            found.append(Comment(i, j, "markup comment", "markup", exact=exact or (xml and beside)))
            i = j
        elif xml and s.startswith("<?", i):
            i = _until(s, "?>", i + 2, "processing instruction")
        elif s.startswith("<![CDATA[", i):
            i, text = _until(s, "]]>", i, "CDATA section"), True
        elif (m := ELEMENT.match(s, i)) and not m[2].endswith("/"):
            sections = r"<!\[CDATA\[[\s\S]*?\]\]>|" if xml else ""
            ends = re.compile(rf"{sections}</{m[1]}\s*>", re.I).finditer(s, m.end())
            close = next((e for e in ends if e[0].startswith("</")), None)
            if not close:
                raise LexError(f"unterminated {m[1]} element")
            if lang := _element_language(m[1].lower(), m[2]):
                body = s[m.end():close.start()]
                at = m.end()
                if "<![CDATA[" in body:
                    section = SECTION.fullmatch(body)
                    if section:
                        body, at = section[1], at + section.start(1)
                    elif xml or FOREIGN.search(s):
                        raise LexError(f"CDATA section mixed into a {m[1]} element")
                elif xml and "<!--" in body:
                    raise LexError(f"XML comment in a {m[1]} element")
                elif xml and REFERENCE.search(body):
                    raise LexError(f"character reference in a {m[1]} element")
                found.extend(_shift(READERS[lang](body), at))
            i, text = close.end(), False
        elif m := re.compile(r"<[^<>\"']*(?:(?:\"[^\"]*\"|'[^']*')[^<>\"']*)*>").match(s, i):
            i, text = m.end(), False
        else:
            i += 1
    return found


def json(s: str) -> Found:
    found: Found = []
    i = 0
    while i < len(s):
        if s[i] == '"':
            i = _quoted(s, i, '"')
        elif s.startswith("//", i):
            j = _line_end(s, i)
            found.append(Comment(i, j, "line comment", "json"))
            i = j
        elif s.startswith("/*", i):
            j = _until(s, "*/", i + 2, "block comment")
            found.append(Comment(i, j, "block comment", "json"))
            i = j
        else:
            i += 1
    return found


BACKTICK_ESCAPE = re.compile(r"(?:#[^\n]*\n)*#[ \t]*escape[ \t]*=[ \t]*`", re.I)


DOCKER_CONTINUES = re.compile(r"\\[ \t\r]*\n")
DOCKER_SHELL = re.compile(r'\s*SHELL\s*\[\s*"(?:[\w./-]*/)?(?:sh|bash|dash|ash|zsh|ksh)"', re.I)


def dockerfile(s: str) -> Found:
    if BACKTICK_ESCAPE.match(s):
        raise LexError("a Dockerfile whose escape character is a backtick")
    found: Found = []
    pos, body = 0, ""
    lines: list[tuple[int, str]] = []

    def flush() -> None:
        nonlocal lines
        if re.match(r"\s*SHELL\b", body, re.I) and not DOCKER_SHELL.match(DOCKER_CONTINUES.sub("", body)):
            raise LexError("a Dockerfile whose SHELL this reader does not know")
        if re.match(r"\s*(?:RUN|COPY|ADD)\b", body, re.I) and HEREDOC.search(body):
            raise LexError("heredoc in a Dockerfile")
        m = re.match(r"[ \t]*RUN\b(?:(?:[ \t]|\\[ \t\r]*\n)+--\S+)*", body, re.I)
        if m and not DOCKER_CONTINUES.sub("", body[m.end():]).lstrip().startswith("["):
            text, at = [], []
            for start, line in lines:
                text.append(line)
                at.extend(range(start, start + len(line)))
            joined = "".join(text)
            skip = m.end()
            for c in shell(joined[skip:]):
                if DOCKER_CONTINUES.search(joined, skip + c.start, skip + c.end + 1):
                    raise LexError("a comment that takes in the next line of a Dockerfile instruction")
                a, b = at[skip + c.start], at[skip + c.end - 1] + 1
                found.append(replace(c, start=a, end=b))
        lines = []

    while pos < len(s):
        stop = min(_line_end(s, pos) + 1, len(s))
        line = s[pos:stop]
        if line.lstrip().startswith("#"):
            a = pos + len(line) - len(line.lstrip())
            found.append(Comment(a, pos + len(line.rstrip("\n")), "line comment", "dockerfile"))
        else:
            if not lines:
                body = ""
            lines.append((pos, line))
            body += line
            if not line.rstrip().endswith("\\"):
                flush()
        pos = stop
    if lines:
        flush()
    return sorted(found, key=lambda c: c.start)


def _lean_string(s: str, i: int) -> int:
    if re.search(r"\w!$", s[max(0, i - 2):i]):
        return _interpolated(s, i, '"', "{", "}", _lean_string)
    return _quoted(s, i, '"')


EXPECTED_MESSAGE = re.compile(r"/--(?!-)")
GUARD = re.compile(r"\s*#guard_msgs\b")


def lean(s: str) -> Found:
    found: Found = []
    i = 0
    while i < len(s):
        if s.startswith("--", i):
            j = _line_end(s, i)
            found.append(Comment(i, j, "line comment", "lean"))
            i = j
        elif s.startswith("/-", i):
            j = _nested_block(s, i, "/-", "-/")
            if not (EXPECTED_MESSAGE.match(s, i) and GUARD.match(s, j)):
                found.append(Comment(i, j, "block comment", "lean"))
            i = j
        elif m := re.compile(r'(?<![\w!])r(#*)"').match(s, i):
            i = _until(s, '"' + m[1], m.end(), "string")
        elif s[i] == '"':
            i = _lean_string(s, i)
        elif m := re.compile(r"'(?:\\.[^']*|[^\\'\n])'").match(s, i):
            i = m.end() if not (i and (s[i - 1].isalnum() or s[i - 1] in "_'")) else i + 1
        elif m := re.compile(r"«[^»\n]*»").match(s, i):
            i = m.end()
        else:
            i += 1
    return found


def _pkl_string(s: str, i: int) -> int:
    return _interpolated(s, i, '"""' if s.startswith('"""', i) else '"', "\\(", ")", _pkl_string)


def pkl(s: str) -> Found:
    found: Found = []
    i = 0
    while i < len(s):
        m = re.compile(r'(#*)("""|")').match(s, i)
        if m:
            i = _until(s, m[2] + m[1], m.end(), "string") if m[1] else _pkl_string(s, i)
        elif s.startswith("//", i):
            j = _line_end(s, i)
            found.append(Comment(i, j, "line comment", "pkl"))
            i = j
        elif s.startswith("/*", i):
            j = _nested_block(s, i, "/*", "*/")
            found.append(Comment(i, j, "block comment", "pkl"))
            i = j
        else:
            i += 1
    return found


READERS = {
    "css": css,
    "dockerfile": dockerfile,
    "hash-lines": hash_lines,
    "patterns": patterns,
    "json": json,
    "lean": lean,
    "markup": markup,
    "pkl": pkl,
    "python": python,
    "script": script,
    "shell": shell,
    "toml": toml,
    "yaml": yaml,
}
