# SPDX-FileCopyrightText: 2026 Knitli Inc.
#
# SPDX-License-Identifier: AGPL-3.0-only
from __future__ import annotations

import importlib.util
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("no_comments_lint", HERE / "no-comments-lint.py")
assert SPEC is not None and SPEC.loader is not None
lint = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = lint
SPEC.loader.exec_module(lint)

TAG = "// SPDX-" "License-Identifier: X"
HEAD = "// SPDX-FileCopyrightText: 2026 Knitli Inc.\n" + TAG + "\n\n"


def kinds(src: str) -> list[str]:
    return [k for _, k in lint.check_source(src)]


class FailingSamples(unittest.TestCase):
    def test_a_hand_written_line_comment_fails(self):
        self.assertEqual(lint.check_source(HEAD + "fn f() {}\n// note\n"), [(5, "line comment")])

    def test_a_trailing_comment_after_code_fails(self):
        self.assertEqual(kinds("let x = 1; // note\n"), ["line comment"])

    def test_an_outer_doc_comment_fails(self):
        self.assertEqual(kinds("/// doc\nfn f() {}\n"), ["line comment"])

    def test_an_inner_doc_comment_fails(self):
        self.assertEqual(kinds("//! doc\nfn f() {}\n"), ["line comment"])

    def test_a_block_comment_fails(self):
        self.assertEqual(kinds("fn f() { /* x */ }\n"), ["block comment"])

    def test_a_block_doc_comment_fails(self):
        self.assertEqual(kinds("/** d */\n/*! d */\nfn f() {}\n"), ["block comment"] * 2)

    def test_a_nested_block_comment_fails_once(self):
        self.assertEqual(kinds("/* a /* b */ c */\nfn f() {}\n"), ["block comment"])

    def test_a_comment_inside_a_macro_body_fails(self):
        self.assertEqual(kinds("macro_rules! m { () => { // c\n 1 }; }\n"), ["line comment"])

    def test_a_doc_attribute_fails(self):
        self.assertEqual(kinds('#[doc = "x"]\nfn f() {}\n'), ["doc attribute"])

    def test_an_inner_doc_attribute_fails(self):
        self.assertEqual(kinds('#![doc = "x"]\n'), ["doc attribute"])

    def test_a_doc_arm_of_cfg_attr_fails(self):
        self.assertEqual(kinds('#[cfg_attr(test, allow(x), doc = "d")]\nfn f() {}\n'), ["doc attribute"])

    def test_a_doc_attribute_in_a_macro_body_fails(self):
        self.assertEqual(kinds("macro_rules! m { ($d:expr) => { #[doc = $d] fn f() {} }; }\n"), ["doc attribute"])

    def test_an_spdx_line_outside_the_head_fails(self):
        self.assertEqual(kinds(HEAD + "fn f() {}\n" + TAG + "\n"), ["line comment"])

    def test_an_spdx_line_after_code_on_a_line_fails(self):
        self.assertEqual(kinds("let x = 1; " + TAG + "\n"), ["line comment"])

    def test_prose_in_the_head_fails(self):
        self.assertEqual(kinds(TAG + "\n// about this file\nfn f() {}\n"), ["line comment"])

    def test_a_spellchecker_line_with_prose_fails(self):
        self.assertEqual(kinds("// spellchecker: some prose\n"), ["line comment"])

    def test_a_comment_after_a_char_literal_and_a_lifetime_fails(self):
        self.assertEqual(kinds("fn f<'a>(x: &'a str) { let c = '/'; } // z\n"), ["line comment"])

    def test_an_unterminated_block_comment_cannot_be_read(self):
        with self.assertRaises(lint.LexError):
            lint.check_source("/* open\nfn f() {}\n")


class PassingSamples(unittest.TestCase):
    def test_spdx_head_lines_pass(self):
        self.assertEqual(kinds(HEAD + "fn f() {}\n"), [])

    def test_spellchecker_directives_pass(self):
        src = "// spellchecker:off\nlet a = 1;\n// spellchecker:on\nlet b = 2; // spellchecker:disable-line\n"
        self.assertEqual(kinds(src), [])

    def test_slashes_in_a_string_pass(self):
        self.assertEqual(kinds('let s = "// in a string /* x */ /// y";\n'), [])

    def test_a_url_in_a_string_passes(self):
        self.assertEqual(kinds('let u = "https://example.com/a";\n'), [])

    def test_a_raw_string_with_hashes_passes(self):
        self.assertEqual(kinds('let s = r##"/* raw */ "# // x"##;\n'), [])

    def test_a_byte_string_passes(self):
        self.assertEqual(kinds('let s = b"//"; let t = br#"/*"#; let u = c"//";\n'), [])

    def test_char_literals_pass(self):
        self.assertEqual(kinds("let a = '/'; let b = '\"'; let c = '\\''; let d = b'/';\n"), [])

    def test_a_lifetime_before_code_passes(self):
        self.assertEqual(kinds("fn f<'a>(x: &'a str) -> &'a str { x }\nstruct S<'a, 'b>(&'a u8, &'b u8);\n"), [])

    def test_a_raw_identifier_passes(self):
        self.assertEqual(kinds("let r#type = 1;\n"), [])

    def test_a_string_continuation_passes(self):
        self.assertEqual(kinds('let s = "a \\\n // b \\\n c";\n'), [])

    def test_doc_list_attributes_pass(self):
        self.assertEqual(kinds('#[doc(hidden)]\n#![doc(html_root_url = "x")]\n#[cfg_attr(x, doc(hidden))]\nfn f() {}\n'), [])

    def test_division_and_a_deref_pass(self):
        self.assertEqual(kinds("let q = a / b; let r = *p / *q;\n"), [])


LICENSE_HASH = "# SPDX-" "FileCopyrightText: 2026 Knitli Inc.\n#\n# SPDX-" "License-Identifier: X\n"
SHA = "a" * 40


def lines(lang: str, src: str, markers: tuple[str, ...] = ()) -> list[int]:
    return [src.count("\n", 0, c.start) + 1 for c in lint.offending(src, lang, markers)]


def stripped(lang: str, src: str) -> str:
    return lint.without(src, lint.offending(src, lang))


class OtherLanguagesFail(unittest.TestCase):
    CASES = (
        ("shell", "echo a # note\n# b\n", [1, 2]),
        ("shell", "x=$(\n  # inside\n  echo a)\n", [2]),
        ("shell", "x=$(case a in a) echo;; esac) # after\n", [1]),
        ("shell", "python3 - <<'PY'\n# inner\nx = 1\nPY\n", [2]),
        ("shell", "python3 - <<-'PY'\n\tif a:\n\t    b()  # inner\n\tPY\n", [3]),
        ("shell", "cat > a.sh <<'EOF' && b\n#!/bin/sh\n# inner\nEOF\n", [3]),
        ("shell", "x=1 python3 - \\\n  a 2>&1 <<'EOF'\n# inner\nEOF\n", [3]),
        ("shell", "awk '\n  # inner\n  { print }\n' f\n", [2]),
        ("python", "x = 1  # note\n", [1]),
        ("python", 'def f():\n    """doc"""\n    return 1\n', [2]),
        ("python", 'class A:\n    x = 1\n    """about x"""\n', [3]),
        ("python", 'import re\nP = re.compile(r"""(?ix)\n  # words\n  a""")\n', [3]),
        ("toml", "a = 1 # note\n", [1]),
        ("yaml", "a: b # note\n", [1]),
        ("workflow", "steps:\n  - run: |\n      echo a\n      # note\n    env: b\n", [4]),
        ("yaml", f"- uses: a/b@{SHA} # v1.2.3 because\n", [1]),
        ("script", "const a = 1 // note\n", [1]),
        ("script", "/** doc */\nexport const a = `${1 /* in */}`\n", [1, 2]),
        ("css", ".a { color: red; /* note */ }\n", [1]),
        ("markup", "<script type=\"module\">\n// a\n</script>\n<script type='application/ld+json'>\n// b\n</script>\n", [2, 5]),
        ("markup", "<p>a</p>\n<!-- note -->\n<style>\n/* b */\n</style>\n", [2, 4]),
        ("json", '{\n  // note\n  "a": 1\n}\n', [2]),
        ("dockerfile", "FROM a\nRUN b \\\n  # note\n  && c\n", [3]),
        ("lean", "/-- doc -/\ndef a := 1 -- note\n", [1, 2]),
        ("pkl", "a = 1 // note\n/// doc\nb = 2\n", [1, 2]),
        ("hash-lines", "# note\n*.log\n", [1]),
        ("patterns", "# note\n*.log\n", [1]),
        ("shell", "if A='b c' /usr/bin/awk '\n# d\n1'; then x=$(awk '1 # e'); fi\n", [2, 3]),
        ("shell", "[[ a == b && # c\n(d) ]]; (# e\nf)\n", [1, 2]),
        ("shell", "[[ a =~ b&&# c\n(# d\ne) &&# f\n(g)||# h\n(i)# j\n]]\n", [1, 2, 3, 4, 5]),
        ("shell", "a | python3 -u -X dev - b 2>&1 <<'EOF' >c\n# d\nEOF\nbash -euo pipefail <<'EOF'\n# e\nEOF\nbash -s -- f <<'EOF'\n# g\nEOF\n", [2, 5, 8]),
        ("shell", "awk -F'\\t' -v a=\"$1\" -v b='#' '\n# c\n{ print }'\n", [2]),
    )

    def test_each_comment_is_found(self):
        for lang, src, want in self.CASES:
            with self.subTest(lang=lang, src=src):
                self.assertEqual(lines(lang, src), want)

    def test_each_removal_leaves_nothing_to_find(self):
        for lang, src, _ in self.CASES:
            with self.subTest(lang=lang, src=src):
                self.assertEqual(lines(lang, stripped(lang, src)), [])


class OtherLanguagesPass(unittest.TestCase):
    CASES = (
        ("shell", "#!/usr/bin/env bash\n" + LICENSE_HASH + "echo a\n"),
        ("shell", 'echo "# a" \'# b\' a#b $# ${#x} ${x#y} $((16#ff))\n'),
        ("shell", "cat <<EOF\n# heading\nEOF\n"),
        ("python", 'print(__doc__)\n'),
        ("python", '"""usage: a"""\nprint(__doc__)\n'),
        ("python", "#!/usr/bin/env python3\n# /// script\n# dependencies = []\n# ///\nx = 1\n"),
        ("python", 'x = "# a"\ny = f"{x}#b"\n'),
        ("python", 'P = re.compile(r"""(?x)\n[\n#\n]\n[]#] \\# (?#a)\n""")\n'),
        ("shell", "python3 - <<-'PY'\n\tprint('a')\n\tPY\n"),
        ("script", "const n = function ({ a }) { b() } / 2;\nconst m = async function () {} / 3 / 4;\nconst k = class {} / 2;\n"),
        ("python", 'P = re.compile(r"(?x)(?-x:#)")\n'),
        ("python", 'def usage():\n    "usage: a"\nprint(usage.__doc__)\n'),
        ("shell", "cat <<'PY'\n# Heading\nPY\ncat <<EOF\n#!/bin/sh\n# b\nEOF\n"),
        ("yaml", "a: &b \"c # d\"\ne: !!str 'f # g'\n"),
        ("yaml", "body: |2\n    a\n  # b\nc: 1\n- d: |-2\n      a\n    # b\n"),
        ("shell", "awk 'BEGIN { print \"a \\\n# b\"; if (/[#/]/) c = 4 / 2 }'\n"),
        ("python", 'message = r"(?x)# a"\n'),
        ("yaml", '{"b":"c # d", \'e\':\'f # g\'}\n'),
        ("yaml", "- run: >-\n    echo a\n    # b\n    echo c\n"),
        ("markup", '<script type="text/plain">\n// a\n</script>\n<textarea><!-- b --></textarea>\n'),
        ("python", "open(u)  # noqa: S310\n"),
        ("toml", LICENSE_HASH + '#:schema https://a/b.json\na = "#"\nb = \'#\'\n'),
        ("yaml", f"- uses: a/b@{SHA} # v1.2.3\n"),
        ("yaml", "a: b#c\nd: 'it''s # e'\nf: don't\ng: \"# h\"\n"),
        ("yaml", "body: |\n  # Heading\nb: 1\n"),
        ("script", 'const a = "//"; const b = /[/]\\/*/; const c = 1 / 2; const d = `// ${a}//`;\n'),
        ("script", "if (a) /\\/\\//.test(b)\nconst c = (a) / b / d\n"),
        ("script", 'if (a) {} /[//]/.test("/");\nelse {} /[//]/.test(b);\nconst f = () => {}\n/[//]/.test(c)\n'),
        ("script", "const a = { b: 1 } / 2 / 3; const c = `${{ d }}` / 4;\n"),
        ("shell", "bits=2; x=1; ((x << bits))\nfor ((i = 1; i < 1 << bits; i++)); do echo; done\n"),
        ("script", '/// <reference types="office-js" />\nimport(/* @vite-ignore */ a)\n'),
        ("css", '.a::before { content: "/* a */"; background: url(//b/c) }\n'),
        ("markup", "<!doctype html>\n<!-- SPDX-" "License-Identifier: X -->\n<p title='<!--'>a</p>\n"),
        ("markup", '<?xml version="1.0"?>\n<!--\nSPDX-' "License-Identifier: X\n-->\n<a/>\n"),
        ("json", '{"a": "https://b"}\n'),
        ("dockerfile", "# syntax=docker/dockerfile:1\n" + LICENSE_HASH + "FROM a\nRUN echo '# a'\n"),
        ("lean", "def a := \"-- b\"\ndef c := 'd'\ndef x' := 1\n"),
        ("pkl", 'a = "https://b"\nc = #"//"#\n'),
        ("shell", "python3 -c 'a()' <<'EOF'\n# b\nEOF\npython3 -m a <<'EOF'\n# b\nEOF\npython3 a.py <<'EOF'\n# b\nEOF\n"),
        ("shell", "bash -c 'cat' <<'EOF'\n# b\nEOF\nbash a.sh <<'EOF'\n# b\nEOF\n"),
        ("shell", "[[ a =~ ^(#|b|#c)$ ]] && case a in @(#|b)) ;; esac\n"),
        ("shell", 'python3 <<EOF\n# a \\\nprint("b")\nEOF\nbash <<EOF\n# $(c)\nEOF\n'),
        ("shell", "awk '{ if ((a)) /#/; while (b(c)) /#/; if (d) e; else /#/ }'\n"),
        ("script", 'debugger\n/[/*]/.test("/");\nfor (;;) { if (a) continue\n/[/*]/.test(b) }\nc: { break c\n/[/*]/.test(d) }\n'),
        ("lean", "def «a--b» := 1\n#eval «a--b»\ndef «/-» := 2\n"),
        ("script", "console.log(1. / 2, 1..a / 3, 0x1f / 4);\n"),
        ("workflow", "steps:\n  - run: |\n      print('it\\'s # a')\n    shell: python\n"),
        ("script", "f(n! / 2, a[0]! / 3, b()! / 4);\nif (c) !/[/*]/.test(d);\ne\n!/[/*]/.test(g);\n"),
        ("shell", "awk '# a''{ print \"b\" }'\nawk '# a'\"$b\"\n"),
        ("shell", '[[ "a #b" =~ (a #b) && c =~ (d)#||#e && f == @(g|@(h))#i ]]\n'),
        ("shell", "python3 <<EOF\n# a $B\nEOF\nbash <<EOF\n# a ${B}\nEOF\n"),
        ("dockerfile", "# escape=\\\n# check=skip=all\nFROM a\n"),
        ("shell", "echo awk '# a'\ngrep python3 <<'EOF'\n# b\nEOF\ngrep -e bash <<'EOF'\n# c\nEOF\n"),
        ("python", 'P = re.compile(r"(?x)# a" r"b")\nQ = re.compile(r"(?x)# a" + b)\n'),
        ("shell", "cat <<123\n# b\n123\ncat <<''\n# c\n\ncat <<a'b'\\c\n# d\nabc\n"),
        ("lean", 'def a := s!"-- {b "-- c" s!"{d "-- e"}"}"\ndef f := r#"" -- g"#\n'),
        ("pkl", 'a = "\\(b("// c"))"\n'),
        ("patterns", "\\#a\n #b\n*.log\n"),
        ("shell", "awk -v a='# b' 'BEGIN { print a }'\nawk -F '#' -f a.awk '# b'\n"),
        ("css", ".a { background: URL(https://b/c/*d*/e.png) }\n"),
    )

    def test_none_of_these_is_a_comment(self):
        for lang, src in self.CASES:
            with self.subTest(lang=lang, src=src):
                self.assertEqual(lines(lang, src), [])

    def test_a_license_line_below_code_fails(self):
        self.assertEqual(lines("shell", "echo a\n# SPDX-" "License-Identifier: X\n"), [2])

    def test_a_marker_line_passes_only_where_it_is_listed(self):
        self.assertEqual(lines("shell", "# begin\n", ("# begin",)), [])
        self.assertEqual(lines("shell", "# begin\n"), [1])


class Removal(unittest.TestCase):
    def test_a_whole_line_comment_takes_its_line(self):
        self.assertEqual(stripped("shell", "a\n\n# b\n# c\n\nd\n"), "a\n\nd\n")

    def test_a_trailing_comment_takes_its_space(self):
        self.assertEqual(stripped("shell", "a  # b\nc\n"), "a\nc\n")

    def test_a_directive_keeps_its_line_and_loses_its_tail(self):
        self.assertEqual(stripped("python", "open(u)  # noqa: S310 - trusted\n"), "open(u)  # noqa: S310\n")

    def test_a_docstring_that_is_the_whole_body_becomes_pass(self):
        self.assertEqual(stripped("python", 'class A(B):\n    """doc"""\n'), "class A(B):\n    pass\n")

    def test_words_on_both_sides_stay_apart(self):
        self.assertEqual(stripped("script", "return/* a */b\n"), "return b\n")

    def test_a_docstring_that_is_a_whole_body_inside_a_heredoc_becomes_pass(self):
        self.assertEqual(
            stripped("shell", 'python3 - <<\'PY\'\nclass A(B):\n    """doc"""\nPY\n'),
            "python3 - <<'PY'\nclass A(B):\n    pass\nPY\n",
        )

    def test_a_docstring_beside_other_code_leaves_a_statement(self):
        self.assertEqual(stripped("python", 'def f(): """doc"""; return 1\n'), "def f(): return 1\n")
        self.assertEqual(stripped("python", 'if a:\n    b()\nelse:\n    """c"""\n'), "if a:\n    b()\nelse:\n    pass\n")

    def test_a_docstring_before_a_future_import_goes_with_its_semicolon(self):
        self.assertEqual(stripped("python", '"docs" ; from __future__ import annotations\n'), "from __future__ import annotations\n")
        self.assertEqual(stripped("python", 'a = 1; "b"; "c"; d = 2\n'), "a = 1; d = 2\n")

    def test_a_script_in_a_cdata_section_keeps_the_section(self):
        self.assertEqual(stripped("markup", "<svg><script><![CDATA[a(); // b]]></script></svg>\n"), "<svg><script><![CDATA[a(); ]]></script></svg>\n")
        with self.assertRaises(lint.LexError):
            lines("markup", "<script>//<![CDATA[\na();\n//]]></script>\n")

    def test_a_python_file_in_another_encoding_is_not_read(self):
        with self.assertRaises(lint.LexError):
            lines("python", "# coding: latin-1\nprint('a')\n")
        self.assertEqual(lines("python", "# coding: utf-8\nprint('a')\n"), [1])

    def test_awk_reads_posix_classes_and_keeps_a_continued_line_apart(self):
        for regex in ("[[:alpha:]/#]", "[]/#]", "[^]/#]", "[[.a.]/#]", "[[/#]", "[\\]/#]"):
            self.assertEqual(lines("shell", f"awk '{{ if ($0 ~ /{regex}/) c = 1 # d\n}}'\n"), [1])
            self.assertEqual(stripped("shell", f"awk '$0 ~ /{regex}/ # d'\n"), f"awk '$0 ~ /{regex}/ '\n")
        self.assertEqual(
            stripped("shell", "awk 'BEGIN { x = 1 \\\n  # a\n +2; print x }'\n"),
            "awk 'BEGIN { x = 1 \\\n\n +2; print x }'\n",
        )

    def test_a_program_after_a_redirection_is_read(self):
        for before in (">/dev/null", "2>&1", "&> a", "< a >>b", "A=1 2>a"):
            self.assertEqual(lines("shell", f"{before} python3 <<'EOF'\n# a\nEOF\n"), [2])
            self.assertEqual(lines("shell", f"{before} awk '\n# a\n{{ print }}'\n"), [2])
        self.assertEqual(lines("shell", "> python3 cat <<'EOF'\n# a\nEOF\n"), [])

    def test_a_block_after_a_label_is_not_an_object(self):
        for before in ("case 1: {}", "case a ? b : {c: 1}: {}", "case a?.b ?? c: {}", "default: {}", "again: {}", "{ again: {} }"):
            self.assertEqual(lines("script", f"switch (1) {{ {before} /[//]/.test(a); // b\n}}\n"), [1])
        self.assertEqual(lines("script", "a = { case: {} / 2, default: {} / 2 }; // b\n"), [1])

    def test_a_class_that_reads_its_own_docstring_keeps_it(self):
        self.assertEqual(lines("python", "class A:\n    'a'\n    print(__doc__)\n"), [])
        self.assertEqual(lines("python", "class A:\n    'a'\n    def b(self, c=__doc__): return c\n"), [])
        self.assertEqual(lines("python", "class A:\n    'a'\n    def b(self): return __doc__\n"), [2])

    def test_a_substitution_leaves_the_outer_heredoc_alone(self):
        self.assertEqual(lines("shell", "cat <<'EOF' \"$(printf '%s' -\n)\"\n# a\nEOF\n# b\n"), [5])
        self.assertEqual(lines("shell", "cat <<'A' \"$(cat <<'B'\n# c\nB\n)\"\n# a\nA\n# b\n"), [7])

    def test_a_lean_message_that_guard_msgs_compares_stays(self):
        guarded = "/-- info: a -/\n#guard_msgs in #print axioms b\n"
        self.assertEqual(lines("lean", guarded + "/-- c -/\ndef d := 1\n/- e -/\n" + guarded), [3, 5])

    def test_a_css_escape_is_neither_a_quote_nor_a_comment(self):
        self.assertEqual(lines("css", ".a\\\"b { c: \\/*d*/; } /* e */\n.f\\\\/* g */ {}\n"), [1, 2])

    def test_only_the_heredoc_a_program_is_read_from_counts(self):
        two = "{}python3 - {}<<'A' {}<<'B'\n# a\nA\n# b\nB\n"
        self.assertEqual(lines("shell", two.format("", "3", "")), [4])
        self.assertEqual(lines("shell", two.format("", "", "3")), [2])
        self.assertEqual(lines("shell", two.format("", "", "0")), [4])
        self.assertEqual(lines("shell", two.format("", "{x}", "")), [4])
        self.assertEqual(lines("shell", "python3 - <<'A' < b\n# a\nA\n"), [])
        self.assertEqual(lines("shell", "python3 - <<'A' <(b)\n# a\nA\npython3 <<'A' > b 2>&1\n# a\nA\n"), [2, 5])

    def test_a_regex_may_follow_a_for_await_header(self):
        self.assertEqual(lines("script", "async () => { for await (a of b) /[//]/.test(a); // c\n}\n"), [1])
        self.assertEqual(stripped("script", "for await (a of b) /[//]/.test(a);\n"), "for await (a of b) /[//]/.test(a);\n")

    def test_a_program_is_found_in_a_function_or_across_continued_lines(self):
        self.assertEqual(lines("shell", "function f { python3 <<'EOF'\n# a\nEOF\n}\n"), [2])
        self.assertEqual(lines("shell", "f() { python3 <<'EOF'\n# a\nEOF\n}\n"), [2])
        self.assertEqual(lines("shell", "awk \\\n  '\n# a\n1'\\\n b\n"), [3])
        self.assertEqual(lines("shell", "awk '# a'\\\n'b'\n"), [])
        self.assertEqual(lines("shell", "env \\\n python3 \\\n - <<'EOF'\n# a\nEOF\n"), [4])

    def test_a_shell_written_as_a_block_is_read(self):
        step = "steps:\n  - shell: {}\n      {}\n    run: |\n      a # b\n"
        self.assertEqual(lines("workflow", step.format(">-", "bash")), [5])
        self.assertEqual(lines("workflow", step.format("|", "python")), [])

    def test_writing_a_docstring_is_not_reading_it(self):
        self.assertEqual(lines("python", "'a'\nclass A:\n    'b'\n    __doc__ = 'c'\nA.__doc__ = 'd'\n"), [1, 3])
        self.assertEqual(lines("python", "class A:\n    'b'\n    __doc__ += 'c'\n"), [])

    def test_removing_many_comments_from_one_line_stays_fast(self):
        start = time.monotonic()
        stripped("css", ".a/**/.b{c:d}" * 20000)
        self.assertLess(time.monotonic() - start, 10)

    def test_a_quoted_sign_after_a_heredoc_is_not_a_redirection(self):
        body = "\n# a\nEOF\n"
        for rest in ("'a<b'", '"a<b"', "a\\<b", "'a;b' 'c<d'", '"a\\"<b"', "$(cat </dev/null)", '"$(cat < a)"', "`cat < a`", "<(cat < a)", "$'a\\'<b'"):
            self.assertEqual(lines("shell", "python3 - <<'EOF' " + rest + body), [2], rest)
        for rest in ("'a' < b", "'a;b' < c", "'a'<b", "\\\n < b", "$(cat < a) < b"):
            found = lines("shell", "python3 - <<'EOF' " + rest + body)
            self.assertEqual(found, [], rest)

    def test_a_default_export_may_be_an_object(self):
        self.assertEqual(lines("script", 'export default {} / /[//]/.test("/");\n'), [])
        self.assertEqual(lines("script", "export default {} / 2; // a\n"), [1])
        self.assertEqual(lines("script", "export default /[//]/;\n// a\n"), [2])
        for declared in ("function f() {}", "async function () {}", "class A {}"):
            self.assertEqual(lines("script", f"export default {declared}\n/[//]/.test(a);\n// a\n"), [3], declared)
        self.assertEqual(lines("script", "export {}\n/[//]/.test(a);\nswitch (a) { default: {} /[//]/.test(a) }\n"), [])

    def test_a_docstring_read_by_name_stays(self):
        code = "def f():\n    'f'\ndef g():\n    'g'\n"
        for read in ("getattr(f, '__doc__')", "inspect.getdoc(f)", "getdoc(f)"):
            self.assertEqual(lines("python", code + read + "\n"), [4], read)
        for read in ("vars(f)['__doc__']", "attrgetter('__doc__')(f)", "getattr(f(), '__doc__')"):
            self.assertEqual(lines("python", "'m'\n" + code + read + "\n"), [], read)
        for other in ("setattr(f, '__doc__', 'a')", "hasattr(f, '__doc__')", "getattr(f, 'a')"):
            self.assertEqual(lines("python", code + other + "\n"), [2, 4], other)

    def test_a_comment_after_a_heredoc_is_not_a_redirection(self):
        self.assertEqual(lines("shell", "python3 - <<'EOF' # don't < a\n# b\nEOF\n"), [1, 2])

    def test_a_redirection_of_the_next_command_is_not_the_heredocs(self):
        for rest in ("&& cat < a", "& cat < a", "|| cat < a", "; cat < a", "| cat < a", "2>&1 && cat < a", "&> b && cat < a"):
            self.assertEqual(lines("shell", f"python3 - <<'EOF' {rest}\n# b\nEOF\n"), [2], rest)
        self.assertEqual(lines("shell", "(python3 - <<'EOF') < a\n# b\nEOF\n"), [2])
        for rest in ("2>&1 < a", "&> b < a", ">& b < a"):
            self.assertEqual(lines("shell", f"python3 - <<'EOF' {rest}\n# b\nEOF\n"), [], rest)

    def test_an_awk_line_may_continue_anywhere(self):
        self.assertEqual(lines("shell", "awk 'BEGIN { print (\"ab\" ~ /a\\\nb/) # a\n}'\n"), [2])
        self.assertEqual(lines("shell", "awk '/[a\\\n#]/ # a\n'\n"), [2])
        self.assertEqual(lines("shell", "awk '{ a = b \\\n / c; d = \"/\" } # a\n'\n"), [2])

    def test_a_dockerfile_shell_decides_how_run_is_read(self):
        with self.assertRaises(lint.LexError):
            lines("dockerfile", "FROM a\nSHELL [\"python3\", \"-c\"]\nRUN print('it\\'s # a')\n")
        self.assertEqual(lines("dockerfile", 'FROM a\nSHELL ["/bin/bash", "-c"]\nrun a # b\n'), [3])

    def test_docstrings_that_doctest_runs_stay(self):
        code = "def f():\n    'a >>> 1'\ndef g():\n    'b'\n"
        self.assertEqual(lines("python", "import doctest\n" + code), [5])
        self.assertEqual(lines("python", "from doctest import testmod\n" + code), [5])
        self.assertEqual(lines("python", code), [2, 4])

    def test_a_css_url_may_escape_a_parenthesis(self):
        self.assertEqual(lines("css", "a { background: url(b\\)/*c*/); }\n/* d */\n"), [2])

    def test_a_script_name_may_hold_any_letter(self):
        for name in ("a\u0301", "\\u0061", "\\u{61}b", "\u2118", "a\u200d"):
            self.assertEqual(lines("script", f'a({name} / /[//]/.test("/"));\n{name}: /[//]/;\n// b\n'), [3], name)

    def test_a_word_goes_on_after_a_process_substitution(self):
        self.assertEqual(lines("shell", "a <(b)#c\na >(b # c\n)#d\na < <(b) # c\n"), [2, 4])

    def test_what_comes_before_a_program_may_take_many_forms(self):
        for before in (
            "coproc w { ", "coproc ", "A= ", "A= B=c ", "A+=b ", "A[1]=b ", "A=$(b c) ", "A=`b c` ", 'A="b $(c "d")" ',
            "env 'A=b' ", "env A= ", "$B/", "${B}/bin/", "> $(b c) ",
        ):
            self.assertEqual(lines("shell", before + "python3 - <<'EOF'\n# a\nEOF\n"), [2], before)
            self.assertEqual(lines("shell", before + "awk '\n# a\n'\n"), [2], before)
        self.assertEqual(lines("shell", "\"$B/python3\" - <<'EOF'\n# a\nEOF\n"), [2])
        for before in ("a ", "coproc w ", "$"):
            self.assertEqual(lines("shell", before + "python3 - <<'EOF'\n# a\nEOF\n"), [], before)

    def test_a_line_break_ends_a_return(self):
        for gap in ("\n", " \n", " /*\n*/", " /* b */ \n", " // b\n"):
            code = f"function f() {{ return{gap}{{}} /[//]/.test(a);\n}}\n// c\n"
            self.assertEqual(lines("script", code)[-1], code.count("\n"), gap)
            self.assertEqual(len(lines("script", code)), 1 + gap.count("/*") + gap.count("//"), gap)
        self.assertEqual(lines("script", "function f() { return {} / 2; // a\n}\n"), [1])
        self.assertEqual(lines("script", "function f() { return /* a */ {} / 2; }\n"), [1])
        for source in ("returned\n/ 2;\n", "b.return\n/ 2;\n"):
            with self.assertRaises(lint.LexError):
                lines("script", source)

    def test_a_css_name_may_hold_a_nonbreaking_space(self):
        self.assertEqual(stripped("css", ".a\u00a0123/**/.b{}\n"), ".a\u00a0123.b{}\n")
        self.assertEqual(stripped("css", ".a\u00a0/**/b{}\n"), ".a\u00a0 b{}\n")
        self.assertEqual(lines("css", "a{b:url(\u00a0/*c*/)}\n"), [])

    def test_a_workflow_shell_may_be_a_path(self):
        step = "steps:\n  - shell: {}\n    run: |\n      a # b\n"
        for shell in ("/bin/bash -e {0}", "/usr/bin/env bash {0}", "'/bin/sh {0}'"):
            self.assertEqual(lines("workflow", step.format(shell)), [4], shell)
        for shell in ("/usr/bin/python3 {0}", "/bin/bash.py {0}", "/usr/bin/env python3 {0}"):
            self.assertEqual(lines("workflow", step.format(shell)), [], shell)

    def test_a_css_hex_escape_may_end_at_a_windows_line_break(self):
        self.assertEqual(stripped("css", ".a\\31\r\n123/**/.b{}\n"), ".a\\31\r\n123.b{}\n")
        self.assertEqual(stripped("css", ".a\\31\r\n/**/.b{}\n"), ".a\\31\r\n.b{}\n")

    def test_a_dockerfile_instruction_may_span_lines(self):
        self.assertEqual(lines("dockerfile", 'FROM a\nSHELL [\\\n"/bin/sh", "-c"]\nRUN a # b\n'), [4])
        self.assertEqual(lines("dockerfile", 'FROM a\nRUN \\\n  ["a", " # b"]\n'), [])
        self.assertEqual(lines("dockerfile", 'FROM a\nRUN --b=c \\\n  --d=e \\\n  ["a", " # b"]\n'), [])

    def test_awk_exit_takes_a_regex(self):
        self.assertEqual(lines("shell", "awk 'BEGIN { exit /#/ }'\n"), [])

    def test_a_slash_after_a_type_assertion_is_refused(self):
        for held in ("N<string>", "Map<string, N[]>", "{ a: number; b: string }"):
            with self.assertRaises(lint.LexError):
                lines("script", f'f(x as {held} / /[//]/.test("/"));\n')
        self.assertEqual(lines("script", "const a = b as N<string>;\nif (/[/]/.exec(c) < a) {} // d\n"), [2])
        with self.assertRaises(lint.LexError):
            lines("script", 'a(f<number> / /[//]/.source.length);\n')
        self.assertEqual(lines("script", "const a = (b: N<string>) => /[//]/.exec(b); // c\n"), [1])
        self.assertEqual(lines("script", 'import { a as b } from "c";\n/[//]/.test(b);\n'), [])

    def test_an_xml_script_may_name_its_closing_tag(self):
        svg = '<svg><script><![CDATA[a("</script>");/* b */]]></script></svg>\n'
        self.assertEqual(stripped("markup", svg), '<svg><script><![CDATA[a("</script>");]]></script></svg>\n')
        with self.assertRaises(lint.LexError):
            lines("markup", "<svg><script><!-- </script> --> a();</script></svg>\n")

    def test_a_dockerfile_comment_that_continues_is_refused(self):
        with self.assertRaises(lint.LexError):
            lines("dockerfile", "FROM a\nRUN b # c \\\n    && d\n")
        self.assertEqual(lines("dockerfile", "FROM a\nRUN b \\\n    && d # c\n"), [3])

    def test_script_metadata_with_windows_line_breaks_stays(self):
        block = "# /// script\r\n# dependencies = []\r\n#\r\n# ///\r\n"
        self.assertEqual(lines("python", block + "a = 1\r\n"), [])
        self.assertEqual(lines("python", block + "a = 1  # b\r\n"), [5])

    def test_awk_getline_may_be_divided(self):
        self.assertEqual(lines("shell", "awk 'BEGIN { print (getline / /#/) }'\n"), [])
        self.assertEqual(lines("shell", "awk 'BEGIN { print (getline / 2) # b\n}'\n"), [1])

    def test_async_and_function_on_two_lines_are_two_statements(self):
        self.assertEqual(lines("script", 'const x = async\nfunction f() {} /[//]/.test("/");\n'), [])
        self.assertEqual(lines("script", "const x = async /* a */ function () {} / 2 / 1; // b\n"), [1, 1])

    def test_case_is_a_keyword_only_where_a_command_starts(self):
        self.assertEqual(lines("shell", "printf '%s' \"$(echo case)\" # a\n"), [1])
        self.assertEqual(lines("shell", "a=$(if b; then case c in d) echo esac ;; e) f ;; esac; fi) # g\n"), [1])
        self.assertEqual(lines("shell", "a=$(case b in esac) # c\n"), [1])

    def test_css_url_may_be_written_with_escapes(self):
        for name in ("u\\72l", "\\75 rl", "\\url", "UR\\00004c\\\n"[:-2]):
            self.assertEqual(lines("css", f"a {{ b: {name}(c/*d*/); }}\n"), [])

    def test_xml_text_beside_a_comment_keeps_its_spaces(self):
        self.assertEqual(stripped("markup", "<a>b <!-- c --> d</a>\n"), "<a>b  d</a>\n")
        self.assertEqual(stripped("markup", "<a>b\n<!-- c -->\nd</a>\n"), "<a>b\n\nd</a>\n")
        self.assertEqual(stripped("markup", "<a>\n  <!-- b -->\n  <c/>\n</a>\n"), "<a>\n  <c/>\n</a>\n")

    def test_yaml_plain_text_may_hold_quotes(self):
        for held in (
            'a: first line\n  "second line\n',
            "a: first line\n  'second line\n",
            'a:\n  first\n  "second\n',
            '- first\n  "second\n',
            'a: b, "c\n',
            'a: b - "c\n',
            'a: [b\n  "c, d]\n',
        ):
            self.assertEqual(lines("yaml", held + "d: e # f\n"), [held.count("\n") + 1], held)
        for ends in ('a: b\n"c # d": e # f\n', '- a: b\n  "c # d": e # f\n', 'a: [b,\n "c # d"] # f\n'):
            self.assertEqual(lines("yaml", ends), [2], ends)
        self.assertEqual(lines("yaml", "a: b >\nc: d # e\n"), [2])

    def test_a_class_may_extend_an_inline_class(self):
        for parent in ("class {}", "{ a: b }.a", "a<{ b: c }>", "a"):
            source = f'const C = class extends {parent} {{}} / /[//]/.test("/"); // d\n'
            self.assertEqual(len(lines("script", source)), 1, source)
        self.assertEqual(lines("script", "class A extends class {} {} /[//]/.test(b);\n"), [])
        self.assertEqual(lines("script", "const f = function (): void {} / 2 / 1; // d\n"), [1])

    def test_a_file_that_starts_with_a_byte_order_mark_keeps_it(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "a.py"
            f.write_bytes(b"\xef\xbb\xbfa = 1\n")
            self.assertEqual(lint.main([str(f)]), 0)
            f.write_bytes(b"\xef\xbb\xbfa = 1  # b\n")
            self.assertEqual(lint.main(["--fix", str(f)]), 0)
            self.assertEqual(f.read_bytes(), b"\xef\xbb\xbfa = 1\n")

    def test_javascript_names_that_are_sometimes_keywords(self):
        self.assertEqual(lines("script", 'const of = 4; a(of / /[//]/.test("/")); // b\n'), [1])
        self.assertEqual(lines("script", "for (const a of /[//]/.exec(b)) {} // c\n"), [1])
        self.assertEqual(lines("script", "for (const of of /[//]/.exec(b)) {} // c\n"), [1])
        self.assertEqual(lines("script", "a = await { b: 1 }; yield a; // c\n"), [1])
        for word in ("await", "yield"):
            with self.assertRaises(lint.LexError):
                lines("script", f'a({word} / /[//]/.test("/"));\n')

    def test_an_increment_on_a_new_line_is_a_prefix(self):
        self.assertEqual(lines("script", "let a = 0;\na\n++/[//]/.lastIndex;\n"), [])
        self.assertEqual(lines("script", "a /* b\n */ ++/[//]/.lastIndex;\n"), [1])
        self.assertEqual(lines("script", "a++ / 2 / 1; // b\n"), [1])

    def test_quotes_inside_a_parameter_expansion(self):
        self.assertEqual(lines("shell", "a ${b:-$'c\\'} #d'} # e\n"), [1])
        self.assertEqual(stripped("shell", "a ${b:-$'c\\'} #d'} # e\n"), "a ${b:-$'c\\'} #d'}\n")
        self.assertEqual(stripped("shell", "a \"${b:-it's}\" # c\n"), "a \"${b:-it's}\"\n")
        self.assertEqual(stripped("shell", "a \"${b%'}'}\" # c\n"), "a \"${b%'}'}\"\n")

    def test_python_tool_directives_stay(self):
        for held in ("type: ignore", "type: ignore[a, b]", "pyright: ignore[a]", "fmt: off", "pragma: no cover", "mypy: strict"):
            self.assertEqual(lines("python", f"a = 1  # {held}\n"), [], held)
        for bad in ("type: ignored for now", "type: ignore this", "mypy says no"):
            self.assertEqual(lines("python", f"a = 1  # {bad}\n"), [1], bad)

    def test_a_comment_after_yaml_text_that_keeps_its_line_breaks_is_refused(self):
        for ends in ("|+", ">+", "|2+"):
            with self.assertRaises(lint.LexError):
                lines("yaml", f"a: {ends}\n  b\n\n# c\n")
        self.assertEqual(lines("yaml", "a: |+\n  b\n\nc: d # e\n"), [4])

    def test_an_html_comment_in_a_script_is_refused(self):
        for source in ('<!-- a\n/[//]/.test("/");\n', "a;\n--> b\n"):
            with self.assertRaises(lint.LexError):
                lines("script", source)
        self.assertEqual(lines("script", "while (a --> 0) {} // b\n"), [1])

    def test_awk_field_sign_takes_a_regex(self):
        self.assertEqual(lines("shell", "awk 'BEGIN { print $ /#/ }'\n"), [])

    def test_a_docstring_that_becomes_command_help_stays(self):
        for made in ("@click.command()", "@app.command", "@cli.group(name='b')", "@app.get('/')"):
            self.assertEqual(lines("python", f"{made}\ndef a():\n    'Say it.'\n    b()\n"), [], made)
        self.assertEqual(lines("python", "@cache\ndef a():\n    'Say it.'\n    b()\n"), [3])

    def test_typescript_and_linter_directives_stay(self):
        for kept in (
            "// @ts-expect-error", "// @ts-ignore", "// @ts-nocheck", "/* @ts-ignore */",
            "// eslint-disable-next-line no-var", "/* eslint-disable no-var */", "// prettier-ignore",
            "// eslint-disable-line @a/b, c-d", "// biome-ignore lint/a: it needs a reason", "/* @__PURE__ */",
        ):
            self.assertEqual(stripped("script", f"{kept}\nconst x = 1;\n"), f"{kept}\nconst x = 1;\n")
        self.assertEqual(stripped("script", "// @ts-ignore: old types\nb;\n"), "// @ts-ignore\nb;\n")
        self.assertEqual(stripped("script", "// eslint-disable-line no-var -- old\nb;\n"), "// eslint-disable-line no-var\nb;\n")
        self.assertEqual(stripped("script", "// @ts-ignorant\nconst x = 1;\n"), "const x = 1;\n")

    def test_nested_file_patterns_are_part_of_a_word(self):
        self.assertEqual(lines("shell", "echo +(foo|+(bar))#a # b\n"), [1])
        self.assertEqual(stripped("shell", "echo +(foo|+(bar))#a # b\n"), "echo +(foo|+(bar))#a\n")
        for source in ("echo +('a b')#c\n", "echo +(a|+(b|+(c)))#d\n"):
            with self.assertRaises(lint.LexError):
                lines("shell", source)
        self.assertEqual(lines("shell", "if !(a b); then c; fi # d\n"), [1])

    def test_a_byte_order_mark_inside_a_script_is_refused(self):
        with self.assertRaises(lint.LexError):
            lines("script", 'a(x\ufeff / /[//]/.test("/"));\n')
        self.assertEqual(lines("script", "a('\ufeff'); // b\n"), [1])

    def test_python_type_comments_stay(self):
        for kept in ("list[int]", "dict[str, int] | None", "(int, str) -> bool", "(...) -> 'A'", "int, str"):
            source = f"a = b  # type: {kept}\n"
            self.assertEqual(stripped("python", source), source)
        self.assertEqual(stripped("python", "a = b  # type: the kind of thing\n"), "a = b\n")

    def test_quoted_names_inside_shell_arithmetic(self):
        for name in ("') ) #b'", '") ) #b"', "\\) \\) #b"):
            self.assertEqual(lines("shell", f"echo $((a[{name}])) # c\n"), [1])
            self.assertEqual(stripped("shell", f"echo $((a[{name}])) # c\n"), f"echo $((a[{name}]))\n")

    def test_the_text_of_a_cdata_mark_in_an_html_script_is_read(self):
        page = '<!doctype html><html><script>a("<![CDATA["); // b\n</script></html>'
        self.assertEqual(lines("markup", page), [1])
        with self.assertRaises(lint.LexError):
            lines("markup", page.replace("<html>", "<html><svg/>"))

    def test_a_bare_noqa_stays(self):
        for kept in ("noqa", "NOQA", "noqa:F401", "noqa: F401, E501", "flake8: noqa"):
            self.assertEqual(stripped("python", f"import a  # {kept}\n"), f"import a  # {kept}\n")
        for bad in ("noqa: it is old", "noqantity"):
            self.assertEqual(stripped("python", f"import a  # {bad}\n"), "import a\n")

    def test_a_doc_attribute_in_a_macro_pattern_stays(self):
        source = "macro_rules! a {\n    (#[doc = $d:expr]) => { 1 };\n    () => { #[doc = \"b\"] 2 };\n}\n"
        self.assertEqual(lines("rust", source), [3])
        self.assertEqual(lint.check_source(source), [(3, "doc attribute")])
        with self.assertRaises(lint.LexError):
            lines("rust", "macro_rules! a {\n    (\n/// b\n) => { 1 };\n}\n")

    def test_an_xml_processing_instruction_is_not_scanned(self):
        self.assertEqual(lines("markup", "<a><?b c <!--d--> e?></a>\n<!-- f -->\n"), [2])

    def test_a_function_after_an_arrow_is_a_value(self):
        for made in ("function() {}", "async function() {}", "class {}"):
            self.assertEqual(lines("script", f'const f = () => {made} / /[//]/.test("/"); // a\n'), [1])
        self.assertEqual(lines("script", 'const f = () => {}\n/[//]/.test("/"); // a\n'), [2])

    def test_a_heredoc_whose_backslashes_the_outer_shell_reads_is_left_alone(self):
        self.assertEqual(lines("shell", "bash <<EOF\necho a\\\\ #b\nEOF\n"), [])
        self.assertEqual(lines("shell", "bash <<'EOF'\necho a\\\\ #b\nEOF\n"), [2])

    def test_a_slash_that_starts_a_line_after_a_value_is_refused(self):
        for before in ("type T = {}", "type T = A[]", "let x: number"):
            with self.assertRaises(lint.LexError):
                lines("script", f'{before}\n/[//]/.test("/");\n')
        self.assertEqual(lines("script", 'type T = {};\n/[//]/.test("/"); // a\n'), [2])

    def test_a_doc_comment_in_a_macro_call_is_refused(self):
        for doc in ('#[doc = "b"]', "/// b\n", "/** b */"):
            with self.assertRaises(lint.LexError):
                lines("rust", f"fn c() {{ show!({doc}); }}\n")
        self.assertEqual(lines("rust", "fn c() { show!(a, // b\n); if !(d) { /* e */ } }\n"), [1, 2])

    def test_windows_line_ends_in_a_yaml_command(self):
        self.assertEqual(lines("workflow", "steps:\r\n- run: |\r\n    echo a\\\r\n    #b\r\n"), [])
        self.assertEqual(
            stripped("workflow", "steps:\r\n- run: |\r\n    a\r\n    # b\r\n    c # d\r\n"), "steps:\r\n- run: |\r\n    a\r\n    c\r\n"
        )

    def test_a_directive_with_several_settings_stays_whole(self):
        for kept in (
            "pylint: disable=invalid-name,unused-variable", "pylint: disable=a, b", "pyright: strict, reportA=false",
            'mypy: disable-error-code="a, b", strict',
        ):
            self.assertEqual(stripped("python", f"a = 1  # {kept}\n"), f"a = 1  # {kept}\n")
        kept = "# shellcheck disable=SC1,SC2 source=a\nb\n"
        self.assertEqual(stripped("shell", kept), kept)

    def test_a_quote_in_a_default_inside_a_removed_pattern(self):
        self.assertEqual(lines("shell", "echo \"${b%${c:-'}'}}\" # d\n"), [1])
        self.assertEqual(lines("shell", "echo \"${b:-${c:-it's}}\" # d\n"), [1])

    def test_a_binding_named_of_far_from_its_declaration(self):
        for gap in (" " * 45, " /* a */ "):
            source = f'for (const{gap}of of /[//]/.exec("/")) {{}}\n'
            self.assertEqual(lines("script", source), [1] if "*" in gap else [])

    def test_only_the_regex_module_takes_a_verbose_pattern(self):
        call = '.sub(r"(?x)#literal", "TOKEN")\n'
        for kept in (f"import re\nobj.re{call}", f"re = compiled\nre{call}", f"from a import re\nre{call}", f"import regex as re\nre{call}"):
            self.assertEqual(stripped("python", kept), kept)
        self.assertEqual(stripped("python", f"import re\nx = re{call}"), 'import re\nx = re.sub(r"(?x)", "TOKEN")\n')

    def test_a_property_named_function_or_class_opens_no_body(self):
        after = 'function f() {} /[//]/.test("/"); // go\n'
        for start in ("const o = {a: 1, function: 2}; ", "const o = {a: 1, class /* c */ : 2}; ", 'export {a, class} from "b"; ', 'import {a, class as b} from "c"; '):
            out = stripped("script", start + after)
            self.assertTrue(out.endswith('/[//]/.test("/");\n'), out)
        self.assertEqual(stripped("script", "x = [a, class {} / 2]; // go\n"), "x = [a, class {} / 2];\n")

    def test_an_escaped_quote_in_arithmetic_ends_no_string(self):
        kept = "printf '%s\\n' $((a[$'a\\') ) #literal']))\n"
        self.assertEqual(stripped("shell", kept + "# go\n"), kept)
        with self.assertRaises(lint.LexError):
            stripped("shell", f'echo "$((a[$\'a\\\') #b\']))"\n')

    def test_text_in_a_toml_setting_is_never_read_as_code(self):
        for quote in ('"""', "'''"):
            kept = f"[messages]\nrun = {quote}\n# Run the report\n{quote}\n"
            self.assertEqual(stripped("toml", kept + "# a\n"), kept)

    def test_a_source_map_reference_stays(self):
        for kept in ("//# sourceMappingURL=a.js.map", "//# sourceURL=a.js", "/*# sourceMappingURL=a.js.map */"):
            self.assertEqual(stripped("script", f"a();\n{kept}\n"), f"a();\n{kept}\n")
        kept = "a { color: red }\n/*# sourceMappingURL=a.css.map */\n"
        self.assertEqual(stripped("css", kept), kept)
        self.assertEqual(stripped("script", "a(); //# sourceMappingURL is unset\n"), "a();\n")

    def test_only_a_workflow_step_holds_a_command(self):
        text = "messages:\n  run: |\n    # Run the report\n"
        for lang in ("yaml", "workflow"):
            self.assertEqual(lines(lang, text), [])
        self.assertEqual(lines("yaml", "steps:\n  - run: |\n      # a\n"), [])
        self.assertEqual(lines("workflow", "steps:\n  - env:\n      run: |\n        # a\n"), [])
        self.assertEqual(lines("workflow", "steps:\n- name: a\n  run: |\n    # b\n"), [4])
        for path in (".github/workflows/a.yml", "b/action.yaml"):
            self.assertEqual(lint.language(path, b""), "workflow")
        self.assertEqual(lint.language("a/workflows/action-b.yml", b""), "yaml")

    def test_a_spread_function_is_a_value(self):
        source = 'const x = {...function() {} / /[//]/.test("/")\n}; // a\n'
        self.assertEqual(lines("script", source), [2])
        self.assertEqual(lines("script", 'f(...a / 2, "/"); // b\n'), [1])

    def test_a_function_after_a_greater_sign_is_refused(self):
        for made in ("function() {}", "class {}"):
            for sign in (">", ">>", ">>>"):
                with self.assertRaises(lint.LexError):
                    lines("script", f'a(1 {sign} {made} / /[//]/.test("/"));\n')

    def test_text_that_html_shows_as_written_stays(self):
        for name in ("xmp", "iframe", "noembed", "noframes", "noscript"):
            kept = f"<!doctype html><{name}><!--a--></{name}>\n"
            self.assertEqual(stripped("markup", kept + "<!-- b -->\n"), kept)
        with self.assertRaises(lint.LexError):
            lines("markup", "<!doctype html><plaintext><!--a-->\n")

    def test_a_shell_comment_that_hides_a_windows_line_ending_is_refused(self):
        with self.assertRaises(lint.LexError):
            lines("shell", "printf a # b\r\n")
        self.assertEqual(stripped("shell", "# b\r\na\r\n"), "a\r\n")

    def test_awk_division_after_a_value_is_not_a_regex(self):
        self.assertEqual(lines("shell", "awk '{ a = i++ / 2 # b\nc = (d) / 2 # e\n}'\n"), [1, 2])

    def test_a_step_that_names_bash_is_still_read(self):
        self.assertEqual(lines("workflow", "steps:\n  - shell: bash -e {0}\n    run: |\n      a # b\n"), [4])

    def test_the_removal_keeps_every_other_character(self):
        self.assertEqual(stripped("script", "/* a */ f('b\0\ue000c');\n"), " f('b\0\ue000c');\n")

    def test_css_tokens_stay_apart_and_selectors_stay_together(self):
        for before, after in {
            "a { b: 1/**/.5; }": "a { b: 1 .5; }",
            "a { b: 1/* c *//* d */.5; }": "a { b: 1 .5; }",
            f".a{'1' * 60}/**/.b {{ c: d }}": f".a{'1' * 60}.b {{ c: d }}",
            ".a\\31 123/**/.b { c: d }": ".a\\31 123.b { c: d }",
            ".a\\31 /**/.b { c: d }": ".a\\31 .b { c: d }",
            ".a\\31 /**/ .b { c: d }": ".a\\31  .b { c: d }",
            ".a\\31/**/ .b { c: d }": ".a\\31  .b { c: d }",
            ".a\\31 /**/\n.b { c: d }": ".a\\31 \n.b { c: d }",
            "a { b: \\31 /**/2; }": "a { b: \\31  2; }",
            ".a\\+/**/.b { c: d }": ".a\\+.b { c: d }",
            ".a\\,12/**/.b { c: d }": ".a\\,12.b { c: d }",
            "a { b: 1/**/%; }": "a { b: 1 %; }",
            "a { b: c/**/(d); }": "a { b: c (d); }",
            "a { b: +/**/5; }": "a { b: + 5; }",
            ".a1/**/.b { c: d }": ".a1.b { c: d }",
            ".a/**/:not(b) { c: d }": ".a:not(b) { c: d }",
        }.items():
            self.assertEqual(stripped("css", before + "\n"), after + "\n")

    def test_a_line_break_before_a_comment_still_counts(self):
        self.assertEqual(stripped("script", "a()\n/* b */ !/[/*c*/]/.test(d);\n"), "a()\n !/[/*c*/]/.test(d);\n")

    def test_a_verbose_regex_comment_continues_past_an_escaped_line_break(self):
        before = 'P = re.compile(r"""(?x)a # b\\\nc\n(?#\\)#)d""")\n'
        self.assertEqual(stripped("python", before), 'P = re.compile(r"""(?x)a\n(?#\\)#)d""")\n')

    def test_a_dockerfile_with_another_escape_character_is_not_read(self):
        with self.assertRaises(lint.LexError):
            lines("dockerfile", "# syntax=a\n# escape=`\nFROM a\nLABEL b=c `\n  d=e\n")

    def test_each_step_is_read_in_its_own_shell(self):
        steps = "steps:\n  - run: |\n      a # b\n    shell: {}\n  - name: c\n    run: |\n      d # e\n"
        self.assertEqual(lines("workflow", steps.format("python")), [7])
        self.assertEqual(lines("workflow", "defaults:\n  run:\n    shell: pwsh\n" + steps.format("bash")), [6])
        self.assertEqual(lines("workflow", "defaults: { run: { shell: pwsh } }\n" + steps.format("sh")), [4])

    def test_a_default_shell_reaches_only_its_own_job(self):
        def job(name, default="", runner="ubuntu-latest"):
            return f"  {name}:\n    runs-on: {runner}\n{default}    steps:\n      - run: |\n          a # b\n"
        python = "    defaults:\n      run:\n        shell: python\n"
        bash = python.replace("python", "bash")
        self.assertEqual(lines("workflow", "jobs:\n" + job("a", python) + job("c")), [14])
        self.assertEqual(lines("workflow", "jobs:\n" + job("c") + job("a", python)), [6])
        self.assertEqual(lines("workflow", "defaults:\n  run:\n    shell: pwsh\njobs:\n" + job("a") + job("c", bash)), [17])
        self.assertEqual(lines("workflow", "jobs:\n" + job("a", runner="windows-latest") + job("c", bash, "windows-latest")), [14])
        two = "steps:\n  - run: |\n      a # b\n  - shell: python\n    run: |\n      d # e\n"
        self.assertEqual(lines("workflow", two), [3])

    def test_a_program_behind_a_wrapper_with_options_is_read(self):
        for command in ("env -i python3", "/usr/bin/env -u A B=c python3", "sudo -u a -E python3", "time -p python3", "nice -n 5 python3 -"):
            self.assertEqual(lines("shell", f"{command} <<'EOF'\n# a\nEOF\n"), [2])
        self.assertEqual(lines("shell", "env -u python3 cat <<'EOF'\n# a\nEOF\n"), [])

    def test_a_dockerfile_with_a_heredoc_is_not_read(self):
        with self.assertRaises(lint.LexError):
            lines("dockerfile", "FROM a\nCOPY <<EOF /b\n# c\nEOF\n")

    def test_a_script_with_a_character_reference_is_read_only_in_html(self):
        with self.assertRaises(lint.LexError):
            lines("markup", "<svg><script>a(&quot;//b&quot;);</script></svg>\n")
        self.assertEqual(lines("markup", "<!doctype html>\n<script>a('&lt;'); // b\n</script>\n"), [2])

    def test_a_python_comment_after_a_continuation_still_ends_the_statement(self):
        self.assertEqual(stripped("python", "x = 1 \\\n# b\n+ 2\n"), "x = 1 \\\n\n+ 2\n")

    def test_a_heredoc_delimiter_that_cannot_be_read_is_refused(self):
        with self.assertRaises(lint.LexError):
            lines("shell", "cat <<$'a'\n# b\na\n")

    def test_a_comment_where_spaces_count_takes_nothing_else(self):
        self.assertEqual(stripped("markup", "<pre>a\n<!-- b -->\nc <!-- d --> e</pre>\n"), "<pre>a\n\nc  e</pre>\n")
        self.assertEqual(stripped("markup", "<html><p>a\n<!-- b -->\nc</p></html>\n"), "<html><p>a\nc</p></html>\n")

    def test_an_escaped_space_before_a_comment_stays(self):
        self.assertEqual(stripped("shell", "echo a\\  # b\necho c\\\\  # d\n"), "echo a\\ \necho c\\\\\n")

    def test_a_script_comment_ends_at_every_line_end(self):
        for end in "\r\u2028\u2029":
            self.assertEqual(stripped("script", f"a(); // b{end}c();\n"), f"a(); {end}c();\n")

    def test_operators_on_both_sides_stay_apart(self):
        self.assertEqual(stripped("script", "f(a+/* b */++c)\n"), "f(a+ ++c)\n")
        self.assertEqual(stripped("rust", "f(a &/* b */&c)\n"), "f(a & &c)\n")
        self.assertEqual(stripped("css", ".a/* b */.c { d: e }\n"), ".a.c { d: e }\n")

    def test_a_comment_after_a_continuation_still_ends_the_command(self):
        self.assertEqual(stripped("shell", "echo a \\\n  # b\necho c\n"), "echo a \\\n\necho c\n")

    def test_a_nested_subshell_is_still_read(self):
        self.assertEqual(stripped("shell", "( (a) # b\n)\n((a) # b\n)\n"), "( (a)\n)\n((a)\n)\n")

    def test_a_comment_inside_a_doc_attribute_goes_with_it(self):
        self.assertEqual(stripped("rust", '#[doc = /* a */ "b"]\nfn f() {}\n'), "fn f() {}\n")

    def test_a_verbose_regex_keeps_its_closing_quotes(self):
        self.assertEqual(stripped("python", 'P = re.compile(r"""(?x) a  # b\n  # c\n  d # e""")\n'), 'P = re.compile(r"""(?x) a\n  d """)\n')

    def test_a_conditional_attribute_loses_only_its_doc(self):
        self.assertEqual(stripped("rust", '#[cfg_attr(all(), doc = "a", repr(C))]\nstruct A;\n'), "#[cfg_attr(all(), repr(C))]\nstruct A;\n")
        self.assertEqual(stripped("rust", '#[cfg_attr(a, cfg_attr(b, inline, doc = "c"))]\nfn f() {}\n'), "#[cfg_attr(a, cfg_attr(b, inline))]\nfn f() {}\n")
        self.assertEqual(stripped("rust", '#[cfg_attr(a, doc = "b", doc = "c",)]\nfn f() {}\n'), "fn f() {}\n")

    def test_a_comment_that_ends_a_statement_leaves_its_line_break(self):
        self.assertEqual(stripped("script", "f() { return /* a\n*/ 42; }\n"), "f() { return\n 42; }\n")

    def test_a_doc_attribute_ends_at_its_own_bracket(self):
        self.assertEqual(stripped("rust", '#[doc = "See [A] b"] fn f() {}\n#[doc = "[B]"]\nfn g() {}\n'), " fn f() {}\nfn g() {}\n")

    def test_code_beside_a_comment_keeps_its_indent(self):
        self.assertEqual(stripped("css", ".a {\n  /* b */ c: d;\n}\n"), ".a {\n  c: d;\n}\n")


class ScopeFile(unittest.TestCase):
    def test_an_entry_without_a_reason_is_refused(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "scope.toml"
            f.write_text('[[skip]]\npaths = ["a"]\n', encoding="utf-8")
            with self.assertRaises(ValueError):
                lint.Scope.read(f)

    def test_a_file_type_nobody_listed_fails(self):
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "a.zig").write_text("// x\n", encoding="utf-8")
            self.assertEqual(lint.main([d]), 1)


class Tree(unittest.TestCase):
    def test_the_tree_holds_no_comment(self):
        self.assertEqual(lint.main([]), 0)

    def test_a_file_with_a_comment_fails_the_run(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "a.rs"
            f.write_text("fn f() {} // x\n", encoding="utf-8")
            self.assertEqual(lint.main([str(f)]), 1)

    def test_a_file_the_removal_would_break_is_left_alone(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "a.py"
            f.write_text("a = 1  # b\n", encoding="utf-8")
            for broken in ("a = (\n", "a = 2\n"):
                with mock.patch.object(lint, "without", return_value=broken):
                    self.assertEqual(lint.main(["--fix", str(f)]), 1)
            self.assertEqual(f.read_text(encoding="utf-8"), "a = 1  # b\n")

    def test_a_directory_here_is_read_without_the_files_git_ignores(self):
        ignored = lint.HERE / "__pycache__" / "probe.pyc"
        ignored.parent.mkdir(exist_ok=True)
        ignored.write_bytes(b"")
        self.addCleanup(ignored.unlink)
        self.assertEqual(lint.main([str(lint.HERE)]), 0)

    def test_a_target_directory_is_skipped(self):
        with tempfile.TemporaryDirectory() as d:
            t = Path(d) / "target"
            t.mkdir()
            (t / "a.rs").write_text("// x\n", encoding="utf-8")
            self.assertEqual(lint.main([d]), 0)


if __name__ == "__main__":
    unittest.main()
