"""Tests for pstack_sync.py. Run: python3 -m unittest discover -s sync

Each test builds a small upstream repository with git and drives the tool
through its command line, as a contributor or the weekly workflow does.
PSTACK_SYNC_NETWORK=1 also runs the pin checks against GitHub.
"""

from __future__ import annotations

import contextlib
import io
import json
import os
import resource
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import pstack_sync as tool

SUPPORT = tool.SUPPORT
LAST_WORKER_LINE = "- Put evidence logs in a file.\n"
# The real adapter's shape: rows that name longer paths than a file may use,
# and a heading and intro text that name a feature its row maps.
ADAPTER_TEXT = """# pstack in Paseo

| Cursor | Paseo |
| --- | --- |
| `Task` | `create_agent` |
| Run another pstack skill | Read it. |

## Paths

| Cursor | Paseo |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | `<pstack>/skills/` |
| `.cursor/rules/`, always-applied rules | `AGENTS.md` |
| `.cursor/settings.json`, which turns a plugin on | Skip with the line. |

## Cursor-only features

Paseo has no Bugbot. Skip with the line.

| Cursor | Paseo |
| --- | --- |
| Bugbot | Review threads. |
"""
RULES = '''[adapter_line]
text = "In Paseo, read [the Paseo adapter]({adapter}) before you follow this file."

[[replace]]
file = "skills/poteto-mode/worker.md"
find = """
- Put evidence logs in a file.
"""
replace = """
- Put evidence logs in a file.

## Principles

- [principle-alpha](../principle-alpha/SKILL.md)
- [principle-beta](../principle-beta/SKILL.md)
"""
'''
UPSTREAM_FILES = {
    "pstack/.cursor-plugin/plugin.json": '{"name": "pstack"}\n',
    "pstack/plugin.json": '{"name": "pstack"}\n',
    "pstack/README.md": "# pstack\n\nStart workers with the `Task` tool.\n",
    "pstack/docs/harness/claude-code.md": "# pstack in Claude Code\n\n| `Task` | `Agent` |\n",
    "pstack/skills/poteto-mode/SKILL.md": (
        "---\nname: poteto-mode\ndescription: \"Coordinate. Use for \\\"poteto mode\\\".\"\n"
        "disable-model-invocation: true\n---\n\n# Poteto mode\n\nUse the **plain** skill.\n"
    ),
    "pstack/skills/poteto-mode/worker.md": "You are a worker.\n\n" + LAST_WORKER_LINE,
    "pstack/skills/principle-alpha/SKILL.md": (
        "---\nname: principle-alpha\ndescription: Apply first. Plain text, no quotes.\n"
        "disable-model-invocation: true\n---\n\n# Alpha\n\nFirst principle.\n"
    ),
    "pstack/skills/principle-beta/SKILL.md": (
        "---\nname: principle-beta\ndescription: >-\n  Folded over\n  two lines.\n"
        "disable-model-invocation: true\n---\n\n# Beta\n\nSecond principle.\n"
    ),
    "pstack/skills/plain/SKILL.md": (
        "---\nname: plain\ndescription: A skill with no Cursor names.\n---\n\n"
        "# Plain\n\nNo Cursor names. See [alpha](../principle-alpha/SKILL.md).\n"
    ),
    "pstack/skills/plain/scripts/run.sh": "#!/bin/sh\necho run\n",
}


def git(cwd: Path, *args: str) -> str:
    return subprocess.run(
        ["git", "-c", "user.name=test", "-c", "user.email=test@example.com", *args],
        cwd=cwd, check=True, capture_output=True, text=True,
    ).stdout.strip()


class Fixture:
    """An upstream repository and a checkout of this repository's layout."""

    def __init__(self, base: Path) -> None:
        self.upstream = base / "upstream"
        self.root = base / "root"
        self.upstream.mkdir()
        git(self.upstream, "init", "--quiet", "--initial-branch=main")
        git(self.upstream, "config", "uploadpack.allowFilter", "true")
        git(self.upstream, "config", "uploadpack.allowAnySHA1InWant", "true")
        self.url = self.upstream.as_uri()
        self.first = self.commit(UPSTREAM_FILES, "first")
        (self.upstream / "pstack/skills/plain/scripts/run.sh").chmod(0o755)
        self.first = self.commit({}, "make run.sh executable")
        (self.root / "sync").mkdir(parents=True)
        (self.root / "sync/rules.toml").write_text(RULES)
        adapter = self.root / "pstack" / tool.ADAPTER
        adapter.parent.mkdir(parents=True)
        adapter.write_text(ADAPTER_TEXT)
        tool.write_pin(self.root, self.first)

    def commit(self, files: dict[str, str | None], message: str) -> str:
        for rel, text in files.items():
            path = self.upstream / rel
            if text is None:
                path.unlink()
                continue
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
        git(self.upstream, "add", "--all")
        git(self.upstream, "commit", "--quiet", "--allow-empty", "-m", message)
        return git(self.upstream, "rev-parse", "HEAD")

    def run(self, *args: str) -> tuple[int, str]:
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            code = tool.main(["--root", str(self.root), "--upstream", self.url, *args])
        return code, out.getvalue()

    def run_split(self, *args: str) -> tuple[int, str, str]:
        """The exit code, stdout and stderr."""
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = tool.main(["--root", str(self.root), "--upstream", self.url, *args])
        return code, out.getvalue(), err.getvalue()

    def port(self, rel: str) -> Path:
        return self.root / "pstack" / rel

    def snapshot(self) -> tool.Tree:
        return tool.read_tree(self.root / "pstack")


class SyncTest(unittest.TestCase):
    def setUp(self) -> None:
        self.base = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.base)
        self.fx = Fixture(self.base)

    def build(self) -> None:
        code, out = self.fx.run("build")
        self.assertEqual(code, 0, out)


class BuildTest(SyncTest):
    def test_port_mirrors_upstream_in_the_install_layout_without_the_manifests(self) -> None:
        self.build()
        self.assertEqual(os.listdir(self.fx.port("")), ["skills"])
        self.assertEqual(
            sorted(os.listdir(self.fx.port("skills"))),
            ["plain", "poteto-mode", "principle-alpha", "principle-beta", "pstack"],
        )
        support = self.fx.port(SUPPORT)
        self.assertEqual(
            sorted(p.relative_to(support).as_posix() for p in support.rglob("*") if p.is_file()),
            ["README.md", "SKILL.md", "agents/openai.yaml", "docs/harness/claude-code.md",
             "docs/harness/paseo.md", "skill-index.md"],
        )
        self.assertEqual(self.fx.port("skills/plain/SKILL.md").read_text(),
                         UPSTREAM_FILES["pstack/skills/plain/SKILL.md"])
        self.assertEqual(self.fx.port(f"{SUPPORT}/docs/harness/claude-code.md").read_text(),
                         UPSTREAM_FILES["pstack/docs/harness/claude-code.md"])
        self.assertTrue(os.access(self.fx.port("skills/plain/scripts/run.sh"), os.X_OK))
        self.assertEqual(self.fx.port(f"{SUPPORT}/docs/harness/paseo.md").read_text(),
                         ADAPTER_TEXT)

    def test_adapter_line_follows_the_h1_with_a_relative_link(self) -> None:
        self.build()
        self.assertEqual(
            self.fx.port(f"{SUPPORT}/README.md").read_text(),
            "# pstack\n\nIn Paseo, read [the Paseo adapter](docs/harness/paseo.md) before "
            "you follow this file.\n\nStart workers with the `Task` tool.\n",
        )
        self.assertEqual(
            self.fx.port("skills/poteto-mode/SKILL.md").read_text(),
            "---\nname: poteto-mode\ndescription: \"Coordinate. Use for \\\"poteto mode\\\".\"\n"
            "disable-model-invocation: true\n---\n\n# Poteto mode\n\nIn Paseo, read [the Paseo "
            "adapter](../pstack/docs/harness/paseo.md) before you follow this file.\n\n"
            "Use the **plain** skill.\n",
        )

    def test_worker_gets_the_principle_index(self) -> None:
        self.build()
        self.assertEqual(
            self.fx.port("skills/poteto-mode/worker.md").read_text(),
            "You are a worker.\n\n" + LAST_WORKER_LINE + "\n## Principles\n\n"
            "- [principle-alpha](../principle-alpha/SKILL.md)\n"
            "- [principle-beta](../principle-beta/SKILL.md)\n",
        )

    def test_build_twice_gives_the_same_bytes(self) -> None:
        self.build()
        first = self.fx.snapshot()
        self.build()
        self.assertEqual(tool.differences(first, self.fx.snapshot()), [])


    def test_upstream_paths_that_git_quotes_are_ported(self) -> None:
        names = ["skills/plain/caf\u00e9.md", 'skills/plain/a"b.md', "skills/plain/tab\there.md"]
        self.fx.commit({f"pstack/{name}": f"{name}\n" for name in names}, "odd names")
        tool.write_pin(self.fx.root, git(self.fx.upstream, "rev-parse", "HEAD"))
        self.build()
        for name in names:
            self.assertEqual(self.fx.port(name).read_text(), f"{name}\n")
        code, out = self.fx.run("check")
        self.assertEqual(code, 0, out)

    def test_upstream_path_that_is_not_utf8_fails_with_one_error_line(self) -> None:
        # The last name is too long to check out, so git fails on it if the
        # tool checks out before it reads the paths.
        cases = (
            (b"pstack/skills/plain/bad\xff.md", r"pstack/skills/plain/bad\xff.md"),
            (b"pstack/test\nline\xff", r"pstack/test\nline\xff"),
            (b"pstack/" + b"a" * 256 + b"\xff", "pstack/" + "a" * 256 + r"\xff"),
        )
        for number, (raw, escaped) in enumerate(cases):
            with self.subTest(escaped):
                (self.base / str(number)).mkdir()
                fx = Fixture(self.base / str(number))
                code, out = fx.run("build")
                self.assertEqual(code, 0, out)
                before = fx.snapshot()
                newer = commit_raw_path(fx, raw)
                expected = (f"error: upstream path {escaped} is not UTF-8; "
                            "the port takes UTF-8 paths only\n")
                runs = ((["build"], newer), (["check"], newer), (["bump", newer], fx.first))
                for command, pin in runs:
                    tool.write_pin(fx.root, pin)
                    self.assertEqual(fx.run(*command), (2, expected), command)
                self.assertEqual(fx.snapshot(), before)
                self.assertEqual(tool.read_pin(fx.root), fx.first)

    def test_git_output_that_is_not_utf8_goes_above_the_error_line(self) -> None:
        code, out = self.fx.run("summary", os.fsdecode(b"\xff"), self.fx.first)
        self.assertEqual(code, 3, out)
        *detail, last = out.splitlines()
        self.assertTrue(detail[0].startswith("git log "), out)
        self.assertIn("\\xff", detail[0])
        self.assertEqual(last, "error: git log failed with exit code 128")


def commit_raw_path(fx: Fixture, raw: bytes) -> str:
    """Commit a file at the byte path raw without writing it to disk."""
    def plumbing(*args: bytes | str, data: bytes = b"") -> str:
        return subprocess.run(
            ["git", "-c", "user.name=test", "-c", "user.email=test@example.com", *args],
            cwd=fx.upstream, input=data, check=True, capture_output=True,
        ).stdout.decode().strip()
    blob = plumbing("hash-object", "-w", "--stdin", data=b"odd\n")
    plumbing("update-index", "--add", "--cacheinfo", b"100644," + blob.encode() + b"," + raw)
    plumbing("commit", "--quiet", "-m", "a path that is not UTF-8")
    return plumbing("rev-parse", "HEAD")


INDEX_HEAD = (
    "# pstack skills\n\n"
    "The sync tool writes this file from the skill folders of the port. Each path is relative "
    "to the folder of this file. To run a skill, read its SKILL.md in full and follow it.\n\n"
    'A skill marked "user only" sets `disable-model-invocation: true`. Start it only when the '
    "user asks for it, by name or with `/paseo-pstack <skill>`. You may start any other skill "
    "when its description fits the task.\n\n"
)


class IndexTest(SyncTest):
    def index(self) -> str:
        return self.fx.port(tool.INDEX).read_text()

    def test_index_lists_each_skill_with_its_description_and_path(self) -> None:
        self.build()
        self.assertEqual(
            self.index(),
            INDEX_HEAD
            + "- [plain](../plain/SKILL.md): A skill with no Cursor names.\n"
            '- [poteto-mode](../poteto-mode/SKILL.md), user only: Coordinate. Use for '
            '"poteto mode".\n'
            "- [principle-alpha](../principle-alpha/SKILL.md), user only: Apply first. "
            "Plain text, no quotes.\n"
            "- [principle-beta](../principle-beta/SKILL.md), user only: Folded over two "
            "lines.\n",
        )

    def test_added_skill_gets_an_entry_and_removed_one_drops_out(self) -> None:
        self.build()
        rules = (self.fx.root / "sync/rules.toml").read_bytes()
        newer = self.fx.commit({
            "pstack/skills/fresh/SKILL.md": (
                "---\nname: fresh\ndescription: \"A new skill, \\\"quoted\\\" once.\"\n---\n\n"
                "# Fresh\n"
            ),
            "pstack/skills/plain/SKILL.md": None,
            "pstack/skills/plain/scripts/run.sh": None,
        }, "add fresh, remove plain")
        code, out = self.fx.run("bump", newer)
        self.assertEqual(code, 0, out)
        self.assertIn(
            '- [fresh](../fresh/SKILL.md): A new skill, "quoted" once.\n', self.index()
        )
        self.assertNotIn("../plain/", self.index())
        self.assertEqual((self.fx.root / "sync/rules.toml").read_bytes(), rules)
        code, out = self.fx.run("check")
        self.assertEqual(code, 0, out)

    def test_index_with_a_cursor_name_gets_the_adapter_line(self) -> None:
        tool.write_pin(self.fx.root, self.fx.commit({
            "pstack/skills/fresh/SKILL.md": (
                "---\nname: fresh\ndescription: Start it with the `Task` tool.\n---\n"
            ),
        }, "description with a Cursor name"))
        self.build()
        self.assertTrue(self.index().startswith(
            "# pstack skills\n\nIn Paseo, read [the Paseo adapter](docs/harness/paseo.md) "
            "before you follow this file.\n\n"
        ))
        code, out = self.fx.run("lint")
        self.assertEqual(code, 0, out)

    def test_front_matter_outside_the_accepted_forms_fails_build_and_check(self) -> None:
        self.build()
        before = self.fx.snapshot()
        tool.write_pin(self.fx.root, self.fx.commit({
            "pstack/skills/fresh/SKILL.md": "﻿" + skill_text(
                "description: Describe it.\ndisable-model-invocation: true\n"
            ),
        }, "byte-order mark"))
        for command in ("build", "check"):
            with self.subTest(command):
                code, out = self.fx.run(command)
                self.assertEqual(code, 2, out)
                self.assertIn(
                    "skills/fresh/SKILL.md:1: front matter: the file starts with a byte order mark",
                    out,
                )
                self.assertEqual(tool.differences(before, self.fx.snapshot()), [])


    def test_upstream_file_at_the_index_path_fails(self) -> None:
        tool.write_pin(self.fx.root, self.fx.commit(
            {"pstack/skill-index.md": "# Upstream's own\n"}, "index upstream"
        ))
        code, out = self.fx.run("build")
        self.assertEqual(code, 2, out)


def skill_text(front: str, name: str = "fresh") -> str:
    return f"---\nname: {name}\n{front}---\n\n# Fresh\n"


def read_fresh(text: str) -> tool.SkillEntry:
    [entry] = tool.skill_entries({"skills/fresh/SKILL.md": text}, frozenset({"fresh"}))
    return entry


# Each front matter form the reader accepts, with edge cases, and the
# description PyYAML 6.0.3 reads for it, folded to one line as the index folds
# it. The values came from PyYAML; the tests do not import it.
ACCEPTED_FRONT = (
    ("double quotes with escaped quotes",
     'description: "Use for \\"poteto mode\\" and \\"pm\\"."\n',
     'Use for "poteto mode" and "pm".'),
    ("double quotes around #, colon and single quotes",
     "description: \"Has # and: a colon, 'single' quotes.\"\n",
     "Has # and: a colon, 'single' quotes."),
    ("double quotes with inner edge spaces",
     'description: "  Spaces   inside  "\n',
     "Spaces inside"),
    ("double quotes that start and end with an escaped quote",
     'description: "\\"Quoted\\" at both \\"ends\\""\n',
     '"Quoted" at both "ends"'),
    ("double quotes with non-ASCII text",
     'description: "Café → naïve."\n',
     "Café → naïve."),
    ("plain sentence",
     "description: Apply first. Plain text, no quotes.\n",
     "Apply first. Plain text, no quotes."),
    ("plain with inner indicator characters",
     "description: Use C# and a-b, [x] {y} *z* &w !v %u @t `code`, a|b > c.\n",
     "Use C# and a-b, [x] {y} *z* &w !v %u @t `code`, a|b > c."),
    ("plain with trailing spaces",
     "description: Trailing spaces.   \n",
     "Trailing spaces."),
    ("plain with quotes and a URL",
     "description: It's \"quoted\", see https://example.com/a:b for more.\n",
     'It\'s "quoted", see https://example.com/a:b for more.'),
    ("plain that starts with a YAML word",
     "description: Yes please, true or null.\n",
     "Yes please, true or null."),
    ("folded two lines",
     "description: >-\n  Folded over\n  two lines.\n",
     "Folded over two lines."),
    ("folded with four spaces of indent",
     "description: >-\n    Four spaces\n    of indent.\n",
     "Four spaces of indent."),
    ("folded with # and colon content",
     "description: >-\n  First line\n  # not a comment\n  a: b, c #d\n",
     "First line # not a comment a: b, c #d"),
    ("folded one line",
     "description: >-\n  Only one line.\n",
     "Only one line."),
    ("key with digits after a letter",
     "description: Describe it.\nrelease-2026-02-29: shipped\n",
     "Describe it."),
)

def at(line: int, cause: str) -> str:
    """The reader's message for skills/fresh/SKILL.md."""
    return f"skills/fresh/SKILL.md:{line}: front matter: {cause}"


DOUBLE_QUOTED_CAUSE = (
    'description in double quotes must be one line with \\" as its only escape '
    "and nothing after the closing quote"
)
PLAIN_CAUSE = (
    'description plain value must start with a letter, hold a space, and have no ": ", '
    'no " #" and no ":" at its end'
)
OTHER_CAUSE = "is not one plain word or a flow list of double-quoted strings"
FLAG_CAUSE = "; it must be true or absent"
TRAILING_CAUSE = "value ends with a space; only a plain description may end with spaces"

# Front matter outside the accepted forms: the whole file, and the exact
# message. The message names the line and the form. PyYAML reads some of
# these, and rejects others; the reader rejects all of them.
REJECTED_FRONT = (
    ("byte-order mark", "﻿" + skill_text(
        "description: Describe it.\ndisable-model-invocation: true\n"),
     at(1, "the file starts with a byte order mark")),
    ("CRLF line endings", skill_text(
        "description: Describe it.\ndisable-model-invocation: true\n").replace("\n", "\r\n"),
     at(1, "CRLF line ending; the reader takes LF line endings only")),
    ("no front matter", "# Fresh\n\nNo front matter.\n",
     at(1, "the file does not start with a --- line")),
    ("no closing line", "---\nname: fresh\ndescription: Describe it.\n\n# Fresh\n",
     at(1, "no closing --- line")),
    ("no description", skill_text(""), at(1, "no description")),
    ("no name", "---\ndescription: Describe it.\n---\n", at(1, "no name")),
    ("name that is not the folder's", skill_text("description: Describe it.\n").replace(
        "name: fresh", "name: stale"),
     at(2, "name is stale; it must be fresh, the name of its folder")),
    ("description twice", skill_text("description: One here.\ndescription: Two here.\n"),
     at(4, "description appears twice")),
    ("blank line", skill_text("description: Describe it.\n\ndisable-model-invocation: true\n"),
     at(4, "blank line")),
    ("comment line", skill_text("# a note\ndescription: Describe it.\n"),
     at(3, "comment line")),
    ("single quotes", skill_text("description: 'It''s quoted.'\n"),
     at(3, "description in single quotes; the reader takes double quotes only")),
    ("escaped backslash", skill_text('description: "Ends with a backslash\\\\"\n'),
     at(3, DOUBLE_QUOTED_CAUSE)),
    ("other escape", skill_text('description: "A tab\\there."\n'), at(3, DOUBLE_QUOTED_CAUSE)),
    ("unclosed double quote", skill_text('description: "Ends with a backslash\\"\n'),
     at(3, DOUBLE_QUOTED_CAUSE)),
    ("comment after the quote", skill_text('description: "Quoted." # a note\n'),
     at(3, DOUBLE_QUOTED_CAUSE)),
    ("text after the quote", skill_text('description: "a" b\n'), at(3, DOUBLE_QUOTED_CAUSE)),
    ("double quotes over two lines",
     skill_text('description: "Starts here\n  and ends here."\n'), at(3, DOUBLE_QUOTED_CAUSE)),
    ("empty double quotes", skill_text('description: "  "\n'), at(3, "description is empty")),
    ("plain with a mapping", skill_text("description: Use: this\n"), at(3, PLAIN_CAUSE)),
    ("plain with a comment", skill_text("description: Describe it. # a note\n"),
     at(3, PLAIN_CAUSE)),
    ("plain ending in a colon", skill_text("description: Ends with:\n"), at(3, PLAIN_CAUSE)),
    ("plain over two lines", skill_text("description: Starts here\n  and ends here.\n"),
     at(4, "indented line; only a >- description continues on the next line")),
    ("plain one word", skill_text("description: Describe\n"), at(3, PLAIN_CAUSE)),
    ("plain true", skill_text("description: true\n"), at(3, PLAIN_CAUSE)),
    ("plain null", skill_text("description: null\n"), at(3, PLAIN_CAUSE)),
    ("plain tilde", skill_text("description: ~\n"), at(3, PLAIN_CAUSE)),
    ("plain that starts with a digit", skill_text("description: 3 ways to start\n"),
     at(3, PLAIN_CAUSE)),
    ("plain sequence item", skill_text("description: - item one\n"),
     at(3, "description starts with the YAML indicator -")),
    ("flow sequence", skill_text("description: [a, b]\n"),
     at(3, "description starts with the YAML indicator [")),
    ("tab", skill_text("description: Has\ta tab.\n"), at(3, "unprintable character U+0009")),
    ("no-break space", skill_text("description: No break here.\n"),
     at(3, "unprintable character U+00A0")),
    ("line separator", skill_text("description: Line separator here.\n"),
     at(3, "unprintable character U+2028")),
    ("folded keep", skill_text("description: >\n  Folded.\n"),
     at(3, "description block header >; only >- is accepted")),
    ("literal", skill_text("description: |\n  Kept as is.\n"),
     at(3, "description block header |; only >- is accepted")),
    ("indentation indicator", skill_text("description: >2\n  Folded here.\n"),
     at(3, "description block header >2; only >- is accepted")),
    ("literal too shallow", skill_text("description: |4\n  Too shallow\n"),
     at(3, "description block header |4; only >- is accepted")),
    ("header comment", skill_text("description: >- # a note\n  Folded here.\n"),
     at(3, "description block header >- # a note; only >- is accepted")),
    ("folded with no lines", skill_text("description: >-\n"),
     at(3, "description >- block has no lines")),
    ("folded line less indented", skill_text(
        "description: >-\n  Describe the build.\n # editorial note\n"
        "disable-model-invocation: true\n"),
     at(5, "description >- block lines do not share one indentation")),
    ("folded line more indented", skill_text("description: >-\n  One\n    two.\n"),
     at(5, "description >- block lines do not share one indentation")),
    ("blank line in a folded block", skill_text("description: >-\n  One.\n\n  Two.\n"),
     at(5, "blank line")),
    ("tab in a folded block", skill_text("description: >-\n  Has\ta tab.\n"),
     at(4, "unprintable character U+0009")),
    ("flag True", skill_text("description: Describe it.\ndisable-model-invocation: True\n"),
     at(4, "disable-model-invocation is True" + FLAG_CAUSE)),
    ("flag false", skill_text("description: Describe it.\ndisable-model-invocation: false\n"),
     at(4, "disable-model-invocation is false" + FLAG_CAUSE)),
    ("flag yes", skill_text("description: Describe it.\ndisable-model-invocation: yes\n"),
     at(4, "disable-model-invocation is yes" + FLAG_CAUSE)),
    ("flag quoted", skill_text(
        'description: Describe it.\ndisable-model-invocation: "true"\n'),
     at(4, 'disable-model-invocation is "true"' + FLAG_CAUSE)),
    ("flag comment", skill_text(
        "description: Describe it.\ndisable-model-invocation: true # a note\n"),
     at(4, "disable-model-invocation is true # a note" + FLAG_CAUSE)),
    ("flag on two lines", skill_text(
        "description: Describe it.\ndisable-model-invocation:\n  true\n"),
     at(4, "disable-model-invocation has no value on its line")),
    ("block list", skill_text("description: Describe it.\npaths:\n  - a.ts\n"),
     at(4, "paths has no value on its line")),
    ("unclosed flow list", skill_text('description: Describe it.\npaths: ["a.ts"\n'),
     at(4, f"paths {OTHER_CAUSE}")),
    ("single-quoted value", skill_text("description: Describe it.\nicon: 'crown'\n"),
     at(4, f"icon {OTHER_CAUSE}")),
    ("value with a mapping", skill_text("description: Describe it.\ncolor: a: b\n"),
     at(4, f"color {OTHER_CAUSE}")),
    ("impossible date as a key", skill_text("description: Describe it.\n2026-02-29: release\n"),
     at(4, "key 2026-02-29 does not start with a letter")),
    ("real date as a key", skill_text("description: Describe it.\n2026-02-28: release\n"),
     at(4, "key 2026-02-28 does not start with a letter")),
    ("number as a key", skill_text("description: Describe it.\n0b_: x\n"),
     at(4, "key 0b_ does not start with a letter")),
    ("indented comment line", skill_text("description: Describe it.\n  # a note\n"),
     at(4, "comment line")),
    ("no space after the colon", skill_text("description: Describe it.\nicon:crown\n"),
     at(4, "not a key: value line")),
    ("two spaces after the colon", skill_text("description:  Two spaces.\n"),
     at(3, "description has more than one space after its colon")),
    ("carriage return inside a line", skill_text("description: A\rB here.\n"),
     at(3, "unprintable character U+000D")),
    ("comment as the value", skill_text("description: # a note\n"),
     at(3, "description starts with the YAML indicator #")),
    ("flow mapping", skill_text("description: {a: b}\n"),
     at(3, "description starts with the YAML indicator {")),
    ("closing line without a newline", "---\nname: fresh\ndescription: Describe it.\n---",
     at(1, "no closing --- line")),
    ("empty front matter", "---\n---\n\n# Fresh\n", at(1, "no description")),
    ("CRLF on one line only", skill_text("description: Describe it.\r\n"),
     at(3, "CRLF line ending; the reader takes LF line endings only")),
    ("spaces-only line in a folded block", skill_text("description: >-\n  One.\n  \n  Two.\n"),
     at(5, "blank line")),
    ("spaces-only line first in a folded block",
     skill_text("description: >-\n  \n  One.\n"), at(4, "blank line")),
    ("spaces-only line outside a folded block",
     skill_text("description: Describe it.\n  \nicon: crown\n"), at(4, "blank line")),
    ("folded block of spaces only", skill_text("description: >-\n  \n   \n"),
     at(3, "description is empty")),
    ("flag with a trailing space",
     skill_text("description: Describe it.\ndisable-model-invocation: true \n"),
     at(4, f"disable-model-invocation {TRAILING_CAUSE}")),
    ("flag yes with a trailing space",
     skill_text("description: Describe it.\ndisable-model-invocation: yes \n"),
     at(4, "disable-model-invocation is yes" + FLAG_CAUSE)),
    ("block header with a trailing space", skill_text("description: >- \n  Folded here.\n"),
     at(3, f"description {TRAILING_CAUSE}")),
    ("rejected block header with a trailing space", skill_text("description: > \n  Folded.\n"),
     at(3, "description block header >; only >- is accepted")),
    ("double quotes with a trailing space", skill_text('description: "Quoted here." \n'),
     at(3, f"description {TRAILING_CAUSE}")),
    ("other value with a trailing space", skill_text("description: Describe it.\nicon: crown \n"),
     at(4, f"icon {TRAILING_CAUSE}")),
)


class FrontMatterTest(unittest.TestCase):
    """The reader accepts only the forms the skills at the pin use, and reads
    each as PyYAML does. Anything else fails and names the file, the line and
    the form."""

    def test_each_accepted_form_reads_as_pyyaml_reads_it(self) -> None:
        for name, front, description in ACCEPTED_FRONT:
            with self.subTest(name):
                entry = read_fresh(skill_text(front))
                self.assertEqual(entry.description, description)
                self.assertFalse(entry.user_only)

    def test_the_flag_is_true_or_absent(self) -> None:
        self.assertTrue(read_fresh(skill_text(
            "description: Fine here.\ndisable-model-invocation: true\n")).user_only)
        self.assertFalse(read_fresh(skill_text("description: Fine here.\n")).user_only)

    def test_the_other_keys_the_skills_use_are_accepted(self) -> None:
        entry = read_fresh(skill_text(
            "description: Fine here.\nicon: crown\ncolor: yellow\n"
            'paths: ["**/*.ts", "**/*.tsx"]\ndisable-model-invocation: true\n'
        ))
        self.assertEqual((entry.description, entry.user_only), ("Fine here.", True))

    def test_every_other_form_fails_and_names_the_file_the_line_and_the_form(self) -> None:
        for name, text, message in REJECTED_FRONT:
            with self.subTest(name):
                with self.assertRaises(tool.SyncError) as caught:
                    read_fresh(text)
                self.assertEqual(str(caught.exception), message)


class SymlinkTest(SyncTest):
    """build and bump never write through a symbolic link in pstack/."""

    def setUp(self) -> None:
        super().setUp()
        self.build()
        self.outside = self.base / "outside"
        self.outside.mkdir()

    def assert_refused(self, *args: str) -> None:
        before = {p: p.read_bytes() for p in self.outside.rglob("*") if p.is_file()}
        code, out = self.fx.run(*args)
        self.assertEqual(code, 4, out)
        self.assertIn("symbolic link", out)
        after = {p: p.read_bytes() for p in self.outside.rglob("*") if p.is_file()}
        self.assertEqual(after, before)

    def test_file_symlink(self) -> None:
        (self.outside / "victim.md").write_text("mine\n")
        self.fx.port(f"{SUPPORT}/README.md").unlink()
        self.fx.port(f"{SUPPORT}/README.md").symlink_to(self.outside / "victim.md")
        self.assert_refused("build")
        self.assert_refused("bump", self.fx.first)

    def test_folder_symlink(self) -> None:
        (self.outside / "keep.md").write_text("mine\n")
        shutil.rmtree(self.fx.port("skills/plain"))
        self.fx.port("skills/plain").symlink_to(self.outside, target_is_directory=True)
        self.assert_refused("build")
        self.assert_refused("bump", self.fx.first)

    def test_empty_folder_symlink(self) -> None:
        shutil.rmtree(self.fx.port("skills/plain"))
        self.fx.port("skills/plain").symlink_to(self.outside, target_is_directory=True)
        self.assert_refused("build")

    def test_port_folder_symlink(self) -> None:
        real = self.base / "real-port"
        self.fx.port("").rename(real)
        (self.fx.root / "pstack").symlink_to(real, target_is_directory=True)
        self.outside = real
        self.assert_refused("build")

    def test_dangling_symlink(self) -> None:
        self.fx.port(f"{SUPPORT}/README.md").unlink()
        self.fx.port(f"{SUPPORT}/README.md").symlink_to(self.outside / "new.md")
        self.assert_refused("build")
        self.assertFalse((self.outside / "new.md").exists())

    def test_refused_bump_keeps_the_pin(self) -> None:
        newer = self.fx.commit({"pstack/skills/plain/notes.md": "notes\n"}, "newer")
        self.fx.port(f"{SUPPORT}/README.md").unlink()
        self.fx.port(f"{SUPPORT}/README.md").symlink_to(self.outside / "victim.md")
        self.assert_refused("bump", newer)
        self.assertEqual(tool.read_pin(self.fx.root), self.fx.first)

    def test_symlinked_pin_file(self) -> None:
        newer = self.fx.commit({"pstack/skills/plain/notes.md": "notes\n"}, "newer")
        (self.outside / "pin").write_text(self.fx.first + "\n")
        pin = self.fx.root / tool.PIN_FILE
        pin.unlink()
        pin.symlink_to(self.outside / "pin")
        before = self.fx.snapshot()
        self.assert_refused("bump", newer)
        self.assertEqual(tool.differences(before, self.fx.snapshot()), [])


def crash_after(owner: str, method: str, call: int, then: str = "os._exit(9)") -> str:
    """Python that runs the tool and runs then right after the given call of
    owner.method, where owner is Path or os. By default then ends the process
    at once, as a kill would. When the tool stops calling owner.method, the
    process exits on its own and the test fails."""
    return f"""
import os, sys
from pathlib import Path
sys.path.insert(0, {str(Path(tool.__file__).parent)!r})
import pstack_sync
real = getattr({owner}, {method!r})
calls = []
def stop_after(*args, **kwargs):
    result = real(*args, **kwargs)
    calls.append(args)
    if len(calls) == {call}:
        {then}
    return result
setattr({owner}, {method!r}, stop_after)
sys.exit(pstack_sync.main(sys.argv[1:]))
"""


# A [[replace]] that makes worker.md about 240 KB. Only the tool writes that
# file, so a file size limit under that stops the tool and not git.
BIG_RULES = RULES.replace(
    '- [principle-beta](../principle-beta/SKILL.md)\n"""',
    '- [principle-beta](../principle-beta/SKILL.md)\n' + "Filler line.\n" * 20000 + '"""',
)
SIZE_LIMIT = 64 * 1024


def run_with_size_limit(fx: Fixture, *args: str) -> subprocess.CompletedProcess:
    """Run the tool in a process that cannot write a file over SIZE_LIMIT.
    A write over it fails as on a full disk. Python ignores SIGXFSZ, so the
    write fails instead of ending the process."""
    def limit() -> None:
        resource.setrlimit(resource.RLIMIT_FSIZE, (SIZE_LIMIT, SIZE_LIMIT))
    return subprocess.run(
        [sys.executable, tool.__file__, "--root", str(fx.root), "--upstream", fx.url, *args],
        capture_output=True, text=True, check=False, preexec_fn=limit,
    )


@contextlib.contextmanager
def on_upstream_checkout(base: Path, script: str):
    """Run script as a git post-checkout hook, so it runs while the tool
    reads upstream: after it has read pstack/ and before it writes."""
    hooks = base / "hooks"
    hooks.mkdir(exist_ok=True)
    hook = hooks / "post-checkout"
    hook.write_text("#!/bin/sh\n" + script)
    hook.chmod(0o755)
    config = base / "gitconfig"
    config.write_text(f"[core]\n\thooksPath = {hooks}\n")
    with mock.patch.dict(os.environ, {"GIT_CONFIG_GLOBAL": str(config)}):
        yield


class WriteTest(SyncTest):
    """build and bump either replace pstack/ and pstack.pin whole or leave
    them as they were, and leave nothing else next to them."""

    def setUp(self) -> None:
        super().setUp()
        self.build()
        self.newer = self.fx.commit({
            "pstack/README.md": "# pstack\n\nChanged upstream.\n",
            "pstack/skills/plain/notes.md": "notes\n",
        }, "newer")

    def state(self) -> tuple[tool.Tree, bytes, list[str]]:
        root = self.fx.root
        return self.fx.snapshot(), (root / tool.PIN_FILE).read_bytes(), sorted(os.listdir(root))

    def test_a_write_that_fails_changes_nothing(self) -> None:
        before = self.state()
        (self.fx.root / tool.RULES_FILE).write_text(BIG_RULES)
        result = run_with_size_limit(self.fx, "bump", self.newer)
        self.assertEqual(result.returncode, 4, result.stderr)
        self.assertRegex(result.stderr,
                         r"^error: could not write the new pstack/: .*File too large")
        self.assertEqual(self.state(), before)

    def test_a_run_that_was_killed_is_finished_by_the_next_run(self) -> None:
        # Killed after the marker and two files of the port, after it moved
        # pstack/ aside, and after it moved the new pstack/ in.
        for kill in (("os", "fchmod", 3), ("Path", "rename", 1), ("Path", "rename", 2)):
            with self.subTest(kill):
                tool.write_pin(self.fx.root, self.fx.first)
                self.build()
                killed = self.run_killed_after(*kill)
                self.assertEqual(killed.returncode, 9, killed.stderr)
                code, out = self.fx.run("bump", self.newer)
                self.assertEqual(code, 0, out)
                code, out = self.fx.run("check")
                self.assertEqual(code, 0, out)
                self.assertEqual(tool.read_pin(self.fx.root), self.newer)
                self.assertEqual(sorted(os.listdir(self.fx.root)),
                                 [tool.LOCK_FILE, "pstack", "pstack.pin", "sync"])
                self.assertEqual(self.fx.port("").stat().st_mode & 0o777, 0o755)

    def run_killed_after(self, owner: str, method: str, call: int) -> subprocess.CompletedProcess:
        return subprocess.run(
            [sys.executable, "-c", crash_after(owner, method, call), "--root",
             str(self.fx.root), "--upstream", self.fx.url, "bump", self.newer],
            capture_output=True, text=True, check=False,
        )

    def test_a_new_pstack_after_a_kill_mid_swap_keeps_both_ports(self) -> None:
        adapter = self.fx.port(tool.ADAPTER)
        adapter.write_text(ADAPTER_TEXT + "\nAn edit of the adapter.\n")
        killed = self.run_killed_after("Path", "rename", 1)
        self.assertEqual(killed.returncode, 9, killed.stderr)
        (self.fx.root / "pstack").mkdir()
        code, out = self.fx.run("build")
        self.assertEqual(code, 4, out)
        self.assertRegex(out, r"^error: both \S+/pstack and \S+/old exist")
        self.assertEqual(out.count("\n"), 1, out)
        self.assertTrue((self.fx.root / "pstack").is_dir())
        kept = [p for p in self.fx.root.rglob("paseo.md")
                if p.read_text().endswith("An edit of the adapter.\n")]
        self.assertNotEqual(kept, [], out)

    def test_a_second_run_fails_while_the_first_one_runs(self) -> None:
        paused, go = self.base / "paused", self.base / "go"
        # Run A stops after it moved pstack/ aside, until the test lets it go.
        wait = (f"Path({str(paused)!r}).touch()\n"
                f"        while not Path({str(go)!r}).exists(): __import__('time').sleep(0.05)")
        first = subprocess.Popen(
            [sys.executable, "-c", crash_after("Path", "rename", 1, wait), "--root",
             str(self.fx.root), "--upstream", self.fx.url, "bump", self.newer],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        )
        self.addCleanup(first.kill)
        while not paused.exists():
            if first.poll() is not None:
                self.fail(first.communicate()[1])
            time.sleep(0.05)
        for command in (["build"], ["bump", self.fx.first]):
            self.assertEqual(self.fx.run(*command),
                             (4, "error: another build or bump is running in this checkout\n"))
        go.touch()
        out, err = first.communicate(timeout=60)
        self.assertEqual(first.returncode, 0, err)
        self.assertEqual(tool.read_pin(self.fx.root), self.newer)
        code, out = self.fx.run("check")
        self.assertEqual(code, 0, out)

    def test_names_the_tool_did_not_make_are_left_alone(self) -> None:
        mine = self.fx.root / ".pstack-sync-backup"
        mine.mkdir()
        (mine / "manual").write_text("mine\n")
        # A stage whose marker write was cut short: the next run does not
        # know it, so it leaves it and the ports in it alone.
        cut = self.fx.root / ".pstack-sync-cut"
        shutil.copytree(self.fx.port(""), cut / "old")
        shutil.copytree(self.fx.port(""), cut / "pstack")
        (cut / tool.STAGE_MARKER).write_bytes(tool.STAGE_MARKER_TEXT[:10])
        left = tool.read_tree(cut)
        (self.fx.root / ".pstack-sync-note").write_text("mine too\n")
        self.build()
        code, out = self.fx.run("bump", self.newer)
        self.assertEqual(code, 0, out)
        self.assertEqual((mine / "manual").read_text(), "mine\n")
        self.assertEqual((self.fx.root / ".pstack-sync-note").read_text(), "mine too\n")
        self.assertEqual(tool.read_tree(cut), left)
        code, out = self.fx.run("check")
        self.assertEqual(code, 0, out)

    def test_an_adapter_edit_made_during_a_build_is_kept(self) -> None:
        adapter = self.fx.port(tool.ADAPTER)
        save = f"printf 'Saved during the build.\\n' >> '{adapter}'\n"
        with on_upstream_checkout(self.base, save):
            self.build()
        self.assertEqual(adapter.read_text(), ADAPTER_TEXT + "Saved during the build.\n")

    def test_a_symlink_planted_during_a_build_is_not_followed(self) -> None:
        outside = self.base / "outside"
        outside.mkdir()
        (outside / "victim.md").write_text("mine\n")
        planted = self.fx.port("skills/plain/SKILL.md")
        with on_upstream_checkout(
            self.base, f"rm '{planted}' && ln -s '{outside / 'victim.md'}' '{planted}'\n"
        ):
            self.build()
        self.assertEqual((outside / "victim.md").read_text(), "mine\n")
        self.assertEqual(os.listdir(outside), ["victim.md"])
        self.assertFalse(planted.is_symlink())
        code, out = self.fx.run("check")
        self.assertEqual(code, 0, out)

    def test_a_symlink_in_the_folder_being_written_is_not_followed(self) -> None:
        outside = self.base / "outside"
        outside.mkdir()
        tree = {"a.md": tool.Entry(b"new\n", False), "sub/b.md": tool.Entry(b"new\n", False)}
        for planted, target in (("a.md", outside / "a.md"), ("sub", outside)):
            with self.subTest(planted):
                folder = Path(tempfile.mkdtemp(dir=self.base))
                (outside / "a.md").write_text("mine\n")
                (folder / planted).symlink_to(target)
                with self.assertRaises(OSError):
                    tool.write_tree(folder, tree)
                self.assertEqual(sorted(os.listdir(outside)), ["a.md"])
                self.assertEqual((outside / "a.md").read_text(), "mine\n")

    def test_a_pin_write_never_changes_the_old_pin_file(self) -> None:
        # A copy of the pin file that shares its inode sees any write into
        # the file. It keeps the old bytes only when the tool writes a new
        # file and renames it over the pin.
        old = (self.fx.root / tool.PIN_FILE).read_bytes()
        os.link(self.fx.root / tool.PIN_FILE, self.base / "pin-link")
        code, out = self.fx.run("bump", self.newer)
        self.assertEqual(code, 0, out)
        self.assertEqual((self.base / "pin-link").read_bytes(), old)
        self.assertEqual(tool.read_pin(self.fx.root), self.newer)

    @unittest.skipIf(os.geteuid() == 0, "root writes to a read-only folder")
    def test_a_read_only_root_gives_an_error_line(self) -> None:
        before = self.state()
        self.fx.root.chmod(0o555)
        self.addCleanup(self.fx.root.chmod, 0o755)
        code, out = self.fx.run("bump", self.newer)
        self.assertEqual(code, 4, out)
        self.assertRegex(out, r"^error: .*Permission denied")
        self.assertEqual(out.count("\n"), 1, out)
        self.assertEqual(self.state(), before)


class CheckTest(SyncTest):
    def setUp(self) -> None:
        super().setUp()
        self.build()

    def test_fresh_port_passes(self) -> None:
        code, out = self.fx.run("check")
        self.assertEqual(code, 0, out)

    def test_one_byte_edit_fails(self) -> None:
        path = self.fx.port("skills/plain/SKILL.md")
        path.write_bytes(path.read_bytes().replace(b"No", b"no", 1))
        code, out = self.fx.run("check")
        self.assertEqual(code, 1)
        self.assertIn("differs  skills/plain/SKILL.md", out)

    def test_one_byte_edit_to_the_index_fails(self) -> None:
        path = self.fx.port(tool.INDEX)
        path.write_bytes(path.read_bytes().replace(b"Folded", b"folded", 1))
        code, out = self.fx.run("check")
        self.assertEqual(code, 1)
        self.assertIn(f"differs  {tool.INDEX}", out)

    def test_mode_change_fails(self) -> None:
        self.fx.port("skills/plain/scripts/run.sh").chmod(0o644)
        code, out = self.fx.run("check")
        self.assertEqual(code, 1)
        self.assertIn("mode     skills/plain/scripts/run.sh", out)

    def test_extra_and_missing_files_fail(self) -> None:
        self.fx.port("skills/plain/extra.md").write_text("extra\n")
        self.fx.port("skills/principle-beta/SKILL.md").unlink()
        code, out = self.fx.run("check")
        self.assertEqual(code, 1)
        self.assertIn("extra    skills/plain/extra.md", out)
        self.assertIn("missing  skills/principle-beta/SKILL.md", out)


class RuleTest(SyncTest):
    def assert_rule_error(self, files: dict[str, str | None]) -> str:
        self.build()
        before = self.fx.snapshot()
        tool.write_pin(self.fx.root, self.fx.commit(files, "upstream change"))
        code, out = self.fx.run("build")
        self.assertEqual(code, 2, out)
        self.assertEqual(tool.differences(before, self.fx.snapshot()), [])
        return out

    def test_replace_that_stops_matching_fails(self) -> None:
        out = self.assert_rule_error(
            {"pstack/skills/poteto-mode/worker.md": "You are a worker.\n- Logs go in a file.\n"}
        )
        self.assertIn("find occurs 0 times", out)

    def test_replace_that_matches_twice_fails(self) -> None:
        out = self.assert_rule_error(
            {"pstack/skills/poteto-mode/worker.md": LAST_WORKER_LINE * 2}
        )
        self.assertIn("find occurs 2 times", out)

    def test_replace_on_a_file_upstream_removed_fails(self) -> None:
        out = self.assert_rule_error({"pstack/skills/poteto-mode/worker.md": None})
        self.assertIn("which the port does not have", out)

    def test_adapter_line_that_matches_no_file_fails(self) -> None:
        out = self.assert_rule_error({
            "pstack/README.md": "# pstack\n\nStart workers.\n",
            "pstack/skills/poteto-mode/SKILL.md": (
                "---\nname: poteto-mode\ndescription: Coordinate the work.\n---\n\n"
                "# Poteto mode\n\nWork.\n"
            ),
        })
        self.assertIn("[adapter_line] matches no upstream file", out)

    def test_upstream_file_at_the_adapter_path_fails(self) -> None:
        self.assert_rule_error({"pstack/docs/harness/paseo.md": "# Upstream's own\n"})

    def test_upstream_file_at_the_support_skill_path_fails(self) -> None:
        out = self.assert_rule_error({"pstack/SKILL.md": "upstream's own\n"})
        self.assertIn(f"upstream now has {SUPPORT}/SKILL.md; it would replace a file the build", out)

    def test_upstream_file_at_a_codex_switch_path_fails(self) -> None:
        out = self.assert_rule_error({"pstack/skills/poteto-mode/agents/openai.yaml": "own\n"})
        self.assertIn("upstream now has skills/poteto-mode/agents/openai.yaml; it would replace", out)

    def test_skill_md_below_the_top_folder_of_a_skill_fails(self) -> None:
        for upstream, ported in (
            ("pstack/skills/plain/examples/SKILL.md", "skills/plain/examples/SKILL.md"),
            ("pstack/docs/example/SKILL.md", f"{SUPPORT}/docs/example/SKILL.md"),
        ):
            with self.subTest(upstream):
                out = self.assert_rule_error({upstream: skill_text("description: Nested here.\n")})
                self.assertIn(f"upstream now has {ported}, a SKILL.md below the top folder", out)
                self.fx.commit({upstream: None}, "remove it")
                tool.write_pin(self.fx.root, self.fx.first)

    def test_upstream_skill_named_like_the_support_skill_fails(self) -> None:
        out = self.assert_rule_error({"pstack/skills/pstack/notes.md": "# Notes\n"})
        self.assertIn(f"upstream now has {SUPPORT}/; the support skill takes that folder", out)

    def test_a_replace_names_the_file_by_its_path_in_the_port(self) -> None:
        rules = self.fx.root / "sync/rules.toml"
        rule = '\n[[replace]]\nfile = "{}"\nfind = "Start workers"\nreplace = "Open children"\n'
        rules.write_text(RULES + rule.format(f"{SUPPORT}/README.md"))
        self.build()
        self.assertIn("Open children with the `Task` tool.",
                      self.fx.port(f"{SUPPORT}/README.md").read_text())
        rules.write_text(RULES + rule.format("README.md"))
        code, out = self.fx.run("build")
        self.assertEqual(code, 2, out)
        self.assertIn("[[replace]] names README.md, which the port does not have", out)


class PinTest(SyncTest):
    def test_bump_to_an_older_commit_and_back_reproduces_the_port(self) -> None:
        newer = self.fx.commit(
            {"pstack/skills/plain/SKILL.md": skill_text("description: Changed upstream.\n", "plain")},
            "newer",
        )
        tool.write_pin(self.fx.root, newer)
        self.build()
        committed = self.fx.snapshot()
        code, out = self.fx.run("bump", self.fx.first)
        self.assertEqual(code, 0, out)
        self.assertNotEqual(tool.differences(committed, self.fx.snapshot()), [])
        code, out = self.fx.run("bump", newer)
        self.assertEqual(code, 0, out)
        self.assertEqual(tool.differences(committed, self.fx.snapshot()), [])
        self.assertEqual(tool.read_pin(self.fx.root), newer)

    def test_bump_latest_takes_the_newest_commit_that_touches_pstack(self) -> None:
        touching = self.fx.commit({"pstack/skills/plain/notes.md": "notes\n"}, "pstack")
        self.fx.commit({"other/README.md": "other\n"}, "outside pstack")
        code, out = self.fx.run("bump", "latest")
        self.assertEqual(code, 0, out)
        self.assertEqual(tool.read_pin(self.fx.root), touching)
        self.assertEqual(self.fx.port("skills/plain/notes.md").read_text(), "notes\n")

    def test_pin_off_upstream_main_fails(self) -> None:
        self.build()
        before = self.fx.snapshot()
        git(self.fx.upstream, "checkout", "--quiet", "-b", "fork")
        fork_only = self.fx.commit({"pstack/README.md": "# pstack\n\n`Task`, forked.\n"}, "fork")
        git(self.fx.upstream, "checkout", "--quiet", "main")
        for command in (["check"], ["build"], ["bump", fork_only]):
            tool.write_pin(self.fx.root, fork_only)
            code, out = self.fx.run(*command)
            self.assertEqual(code, 5, (command, out))
            self.assertIn("not reachable from upstream main: compare gave 'ahead'", out)
        self.assertEqual(tool.differences(before, self.fx.snapshot()), [])

    def assert_bump_refused(self, target: str, url: str | None = None) -> str:
        self.build()
        before = self.fx.snapshot()
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            code = tool.main(["--root", str(self.fx.root), "--upstream", url or self.fx.url,
                              "bump", target])
        self.assertEqual(code, 5, out.getvalue())
        self.assertEqual(tool.differences(before, self.fx.snapshot()), [])
        self.assertEqual(tool.read_pin(self.fx.root), self.fx.first)
        return out.getvalue()

    def test_bump_to_a_short_commit_changes_nothing(self) -> None:
        newer = self.fx.commit({"pstack/skills/plain/new.md": "new\n"}, "newer")
        out = self.assert_bump_refused(newer[:12])
        self.assertIn(f"not a 40-character commit: {newer[:12]}", out)

    def test_bump_to_a_branch_name_changes_nothing(self) -> None:
        self.fx.commit({"pstack/skills/plain/new.md": "new\n"}, "newer")
        out = self.assert_bump_refused("main")
        self.assertIn("not a 40-character commit: main", out)

    def test_bump_rejects_a_bad_target_before_any_network_call(self) -> None:
        missing = (self.base / "no-such-upstream").as_uri()
        out = self.assert_bump_refused("main", url=missing)
        self.assertIn("not a 40-character commit: main", out)

    def test_malformed_pin_file_fails(self) -> None:
        (self.fx.root / "pstack.pin").write_text(self.fx.first)
        code, out = self.fx.run("build")
        self.assertEqual(code, 5, out)

    def test_summary_lists_upstream_commits_and_files(self) -> None:
        newer = self.fx.commit({"pstack/skills/plain/notes.md": "notes\n"}, "add notes")
        code, out = self.fx.run("summary", self.fx.first, newer)
        self.assertEqual(code, 0, out)
        self.assertIn("add notes", out)
        self.assertIn("A\tpstack/skills/plain/notes.md", out)
        self.assertIn(
            "In this repository, upstream `pstack/skills/<name>/<path>` is "
            "`pstack/skills/<name>/<path>`, and any other upstream `pstack/<path>` is "
            "`pstack/skills/pstack/<path>`. The port leaves out `pstack/automations/` and the "
            "plugin manifests.", out,
        )


class LintTest(SyncTest):
    def setUp(self) -> None:
        super().setUp()
        self.build()

    def lint(self) -> tuple[int, str]:
        return self.fx.run("lint")

    def test_fresh_port_passes(self) -> None:
        code, out = self.lint()
        self.assertEqual(code, 0, out)

    def test_file_without_its_adapter_line_fails(self) -> None:
        readme = self.fx.port(f"{SUPPORT}/README.md")
        readme.write_text(UPSTREAM_FILES["pstack/README.md"])
        code, out = self.lint()
        self.assertEqual(code, 1)
        self.assertIn(f"FAIL {SUPPORT}/README.md:3: `Task`: the file lacks the adapter line", out)

    def test_term_without_an_adapter_row_fails(self) -> None:
        adapter = self.fx.port(tool.ADAPTER)
        adapter.write_text(ADAPTER_TEXT.replace("| `Task` | `create_agent` |\n", ""))
        code, out = self.lint()
        self.assertEqual(code, 1)
        self.assertIn(
            f"FAIL {SUPPORT}/README.md:5: `Task`: {SUPPORT}/docs/harness/paseo.md has no row for it",
            out,
        )

    def test_missing_principle_leaf_fails(self) -> None:
        shutil.rmtree(self.fx.port("skills/principle-beta"))
        code, out = self.lint()
        self.assertEqual(code, 1)
        self.assertIn("names ../principle-beta/SKILL.md, which is not in the port", out)

    def test_principle_leaf_that_worker_does_not_name_fails(self) -> None:
        leaf = self.fx.port("skills/principle-gamma/SKILL.md")
        leaf.parent.mkdir()
        leaf.write_text("# Gamma\n")
        code, out = self.lint()
        self.assertEqual(code, 1)
        self.assertIn("does not name the principle leaf principle-gamma", out)

    def test_broken_relative_link_fails(self) -> None:
        shutil.rmtree(self.fx.port("skills/principle-alpha"))
        code, out = self.lint()
        self.assertEqual(code, 1)
        self.assertIn("skills/plain/SKILL.md links ../principle-alpha/SKILL.md", out)


# Each leftover Cursor term P2 adds: its key, a line that uses it, and the
# Cursor cell of an adapter row that maps it.
LEFTOVER_TERMS = (
    ("subagent_type", "Pass subagent_type: explore to the call.", "`subagent_type`"),
    ("SendToUser", "Ask for the key with SendToUser.", "`SendToUser`"),
    ("update_state", "The routine calls update_state when it ends.", "`update_state`"),
    (".mdc", "Write the rule to models.mdc in the repository.", "A `.mdc` rule"),
    ("gemini-", "Run the reviewer on gemini-4-neon.", "A `gemini-*` slug, such as `gemini-4`"),
    ("composer-", "Run the worker on composer-2.", "`composer-2`"),
    (".cursor/hooks.json", "Add the hook to .cursor/hooks.json first.", "`.cursor/hooks.json`"),
    (".cursor/worktrees", "It lives at ~/.cursor/worktrees/repo/x.", "`.cursor/worktrees/`"),
    ("~/.cursor", "Settings live in ~/.cursor, outside the repository.", "`~/.cursor`"),
)

# A path that only a longer adapter row names, and the key it must get. The
# fixture adapter maps .cursor/skills, ~/.cursor/skills, .cursor/rules and
# .cursor/settings.json, and nothing shorter.
UNMAPPED_PATHS = (
    (".cursor/rule", "Read .cursor/rule/x first."),
    (".cursor/settings", "Edit .cursor/settings to turn it on."),
    ("~/.cursor", "Settings live in ~/.cursor, outside the repository."),
    (".cursor", "Create the .cursor directory first."),
    (".cursor/.env", "Keys live in .cursor/.env here."),
)

# The path contract in docs/architecture.md, a line on each side of each of
# its rules: the rule's number, a line, and the keys the line must get. A
# fourth item gives the keys before the contract, where they differ.
PATH_RULES = (
    (1, "See (.cursor/rules@v2) here.", (".cursor/rules@v2",)),
    (1, "See $HOME/.cursor/projects/x here.", (".cursor/projects",)),
    (1, "See _.cursor/rules_ here.", (".cursor/rules",), ()),
    (1, "See *.cursor/rules* here.", (".cursor/rules",)),
    (1, "See foo.cursor/rules here.", ()),
    (1, "See x-.cursor/rules here.", ()),
    (1, "Settings live in ~/.cursor.", ("~/.cursor",), ()),
    (1, "Settings live in ~/.cursor...", ("~/.cursor",), ()),
    (1, "Settings live in ~/.cursor, outside.", ("~/.cursor",)),
    (1, "See ~/.cursor.sh here.", ()),
    (1, "See .cursor.json here.", ()),
    (1, "See the .cursor-plugin folder.", (".cursor-plugin",)),
    (1, "See .cursor+x here.", (".cursor",)),
    (1, "See 1.cursor/rules here.", ()),
    (1, "See .cursor_x here.", ()),
    (1, "See .cursor2 here.", ()),
    (1, "See .cursor.2 here.", ()),
    (1, "See .cursor._x here.", ()),
    (
        2,
        "Read `.cursor/rules archive/file.md` first.",
        (".cursor/rules archive",),
        (".cursor/rules",),
    ),
    (2, "Read `.cursor/rules/archive file.md` first.", (".cursor/rules",)),
    (2, "Read `ls .cursor/rules | head` first.", (".cursor/rules | head",), (".cursor/rules",)),
    (2, "See ``.cursor/a `b` c/x`` here.", (".cursor/a `b` c",), (".cursor/a",)),
    (
        2,
        "See `.cursor/rules` and `.cursor/skills x/` here.",
        (".cursor/rules", ".cursor/skills x"),
        (".cursor/rules", ".cursor/skills"),
    ),
    (2, "See `[.cursor/rules](x/y)` here.", (".cursor/rules](x",)),
    (2, "See `.cursor/rules here.", (".cursor/rules",)),
    (2, "See ` .cursor/rules ` here.", (".cursor/rules",)),
    (2, "See `.cursor/rules ` here.", (".cursor/rules ",), (".cursor/rules",)),
    (2, "See ` .cursor/rules  ` here.", (".cursor/rules ",), (".cursor/rules",)),
    (3, "Read .cursor/rules archive/file.md first.", (".cursor/rules",)),
    (3, "Read .cursor/rules\tarchive/file.md first.", (".cursor/rules",)),
    (3, "See [.cursor/rules](../../README.md) here.", (".cursor/rules",), (".cursor/rules](..",)),
    (3, "See [see .cursor/rules](../a/b.md) here.", (".cursor/rules",), (".cursor/rules](..",)),
    (
        3,
        "See [`.cursor/rules`](../../README.md) here.",
        (".cursor/rules",),
        (".cursor/rules`](..",),
    ),
    (3, "See [.cursor/rules/](x) here.", (".cursor/rules",)),
    (3, "See [x](.cursor/rules/a.md) here.", (".cursor/rules",)),
    (3, "See [x](../.cursor/rules/a.md) here.", (".cursor/rules",)),
    (3, "See [x](.cursor/rules) here.", (".cursor/rules",)),
    (3, "See <.cursor/rules/a.md> here.", (".cursor/rules",)),
    (3, "See .cursor/rules(local)/file here.", (".cursor/rules(local)",)),
    (4, "See .cursor/rules.", (".cursor/rules",)),
    (4, "See '.cursor/rules'. Then go.", (".cursor/rules",)),
    (4, "See |.cursor/rules| here.", (".cursor/rules",)),
    (4, "See .cursor/settings.json`).", (".cursor/settings.json",)),
    (4, "See .cursor/rules+.", (".cursor/rules+",), (".cursor/rules",)),
    (4, "See .cursor/rules-", (".cursor/rules-",), (".cursor/rules",)),
    (4, "See .cursor/rules.bak here.", (".cursor/rules.bak",)),
    (4, "See .cursor/rules./file here.", (".cursor/rules.",)),
    (4, "See `.cursor/rules_` here.", (".cursor/rules_",)),
    (4, "See `.cursor/rules.` here.", (".cursor/rules.",), (".cursor/rules",)),
    (4, "See .cursor/rules_ here.", (".cursor/rules",), (".cursor/rules_",)),
    (4, "See .cursor/ here.", (".cursor",)),
    (4, "See ~/.cursor/ here.", ("~/.cursor",)),
    (4, "See ~/.cursor/skills/x here.", (".cursor/skills",)),
    (4, "Keys live in .cursor/.env here.", (".cursor/.env",)),
)

# Forms on both sides of a term's pattern: the key, text the pattern must
# find, and text it must not.
TERM_FORMS = (
    (
        "claude-",
        (
            "claude-opus-5-5-xhigh-fast", "claude-4-sonnet", "claude-3-5-haiku",
            "claude-fable-high", "claude-opus-xhigh-fast", "claude-opus-*", "claude-fable-*",
            "claude-opus-low", "claude-sonnet-medium", "claude-opus-max",
        ),
        ("claude-code", "claude-code.md", ".claude-plugin", "claude-plugin", "claude-fable"),
    ),
    (
        "Cursor Automations",
        (
            "Cursor Automations", "cursor automation", "CURSOR AUTOMATION",
            "cursor.sh/automations", "cursor.com/automations",
        ),
        (".cursor/automations/",),
    ),
)


class LeftoverTermTest(SyncTest):
    """A new upstream file that uses a Cursor term the adapter does not map."""

    def add_upstream_file(self, line: str) -> None:
        tool.write_pin(self.fx.root, self.fx.commit(
            {"pstack/skills/plain/notes.md": f"# Notes\n\nFirst line.\n{line}\n"}, "notes"
        ))
        self.build()

    def add_adapter_row(self, cell: str) -> None:
        adapter = self.fx.port(tool.ADAPTER)
        adapter.write_text(adapter.read_text() + f"| {cell} | mapped |\n")

    def assert_no_row(self, key: str) -> None:
        code, out = self.fx.run("lint")
        self.assertEqual(code, 1, out)
        # build added the adapter line and a blank line after the H1.
        self.assertIn(f"FAIL skills/plain/notes.md:6: {key}: {tool.ADAPTER} has no row for it", out)

    def test_each_term_without_a_row_fails_with_file_line_and_term(self) -> None:
        for key, line, cell in LEFTOVER_TERMS:
            with self.subTest(key=key):
                self.add_upstream_file(line)
                self.assert_no_row(key)
                self.add_adapter_row(cell)
                code, out = self.fx.run("lint")
                self.assertEqual(code, 0, out)
                self.fx.port(tool.ADAPTER).write_text(ADAPTER_TEXT)

    def test_a_row_for_a_longer_path_does_not_cover_a_shorter_one(self) -> None:
        for key, line in UNMAPPED_PATHS:
            with self.subTest(key=key):
                self.add_upstream_file(line)
                self.assert_no_row(key)

    def test_the_mapped_paths_pass(self) -> None:
        self.add_upstream_file(
            "Copy ~/.cursor/skills/x to .cursor/rules/y and edit .cursor/settings.json."
        )
        code, out = self.fx.run("lint")
        self.assertEqual(code, 0, out)

    def test_a_heading_does_not_stand_in_for_a_deleted_row(self) -> None:
        self.add_upstream_file("Wait for the Bugbot review.")
        code, out = self.fx.run("lint")
        self.assertEqual(code, 0, out)
        adapter = self.fx.port(tool.ADAPTER)
        adapter.write_text(ADAPTER_TEXT.replace("| Bugbot | Review threads. |\n", ""))
        self.assert_no_row("Bugbot")

    def test_a_row_in_the_paseo_column_does_not_count(self) -> None:
        self.add_upstream_file("Ask for the key with SendToUser.")
        self.add_adapter_row("A secret request, not `SendToUser` | `SendToUser` has no tool")
        code, out = self.fx.run("lint")
        self.assertEqual(code, 0, out)
        adapter = self.fx.port(tool.ADAPTER)
        adapter.write_text(ADAPTER_TEXT + "| A secret request | `SendToUser` has no tool |\n")
        self.assert_no_row("SendToUser")

    def test_term_in_a_file_without_the_adapter_line_fails(self) -> None:
        self.add_upstream_file("Ask for the key with SendToUser.")
        self.add_adapter_row("`SendToUser`")
        notes = self.fx.port("skills/plain/notes.md")
        notes.write_text("# Notes\n\nFirst line.\nAsk for the key with SendToUser.\n")
        code, out = self.fx.run("lint")
        self.assertEqual(code, 1, out)
        self.assertIn(
            "FAIL skills/plain/notes.md:4: SendToUser: the file lacks the adapter line", out
        )

    def test_a_rule_that_rewrites_the_term_covers_it(self) -> None:
        rules = self.fx.root / "sync/rules.toml"
        rules.write_text(rules.read_text() + (
            '\n[[replace]]\nfile = "skills/plain/notes.md"\n'
            'find = "Ask for the key with SendToUser."\n'
            'replace = "Ask the user for the key."\n'
        ))
        self.add_upstream_file("Ask for the key with SendToUser.")
        code, out = self.fx.run("lint")
        self.assertEqual(code, 0, out)

    def test_each_path_rule_holds_on_both_sides(self) -> None:
        for rule, line, keys, *_ in PATH_RULES:
            with self.subTest(rule=rule, line=line):
                hits = tool.terms_in("notes.md", line, frozenset())
                self.assertEqual({hit.key for hit in hits}, set(keys))

    def test_each_term_finds_its_forms_and_no_other(self) -> None:
        for key, found, missed in TERM_FORMS:
            for form in found + missed:
                with self.subTest(form=form):
                    hits = tool.terms_in("notes.md", f"See {form} here.", frozenset())
                    self.assertEqual(key in {hit.key for hit in hits}, form in found)

    def test_a_space_in_a_code_span_stays_in_the_path(self) -> None:
        self.add_upstream_file("Read `.cursor/rules archive/file.md` first.")
        self.assert_no_row(".cursor/rules archive")
        self.add_adapter_row("`.cursor/rules archive/`")
        code, out = self.fx.run("lint")
        self.assertEqual(code, 0, out)

    def test_a_path_as_link_text_ends_with_the_link_text(self) -> None:
        self.add_upstream_file("See [.cursor/rules](../../README.md) here.")
        code, out = self.fx.run("lint")
        self.assertEqual(code, 0, out)

    def test_a_path_that_ends_a_sentence_is_read(self) -> None:
        self.add_upstream_file("Settings live in ~/.cursor.")
        self.assert_no_row("~/.cursor")
        self.add_adapter_row("`~/.cursor`")
        code, out = self.fx.run("lint")
        self.assertEqual(code, 0, out)

    def test_cursor_names_that_are_not_paths_get_no_path_key(self) -> None:
        text = "See api2.cursor.sh/automations, the .cursor-plugin folder and .cursor/rules/x.mdc."
        keys = {hit.key for hit in tool.terms_in("notes.md", text, frozenset())}
        self.assertEqual(keys, {"Cursor Automations", ".cursor-plugin", ".cursor/rules", ".mdc"})

    def test_a_path_key_is_the_whole_first_segment(self) -> None:
        self.add_upstream_file("Read `.cursor/rules+local/file` first.")
        self.assert_no_row(".cursor/rules+local")
        cases = {
            "See .cursor/rules.": ".cursor/rules",
            "See .cursor/my.rules/x here.": ".cursor/my.rules",
            "See (.cursor/rules@v2) here.": ".cursor/rules@v2",
            "See `.cursor/rules/*.mdc` here.": ".cursor/rules",
        }
        for text, key in cases.items():
            with self.subTest(text):
                keys = [hit.key for hit in tool.terms_in("notes.md", text, frozenset())]
                self.assertIn(key, keys)


    def test_a_segment_followed_by_a_slash_is_its_own_key(self) -> None:
        # Against a .cursor/rules/ row: a different first segment fails, and
        # punctuation where the path ends does not make it a different path.
        for text, key in (
            ("Read `.cursor/rules(local)/file` first.", ".cursor/rules(local)"),
            ("Read `.cursor/rules./file` first.", ".cursor/rules."),
            ("Read `.cursor/rules+local/x` first.", ".cursor/rules+local"),
            ("Read `.cursor/rules@dev/x` first.", ".cursor/rules@dev"),
            ("Read `.cursor/rules.bak` first.", ".cursor/rules.bak"),
        ):
            with self.subTest(text):
                self.add_upstream_file(text)
                self.assert_no_row(key)
        for text in (
            "Read the rules in .cursor/rules.",
            "Read the rules (.cursor/rules) first.",
            "Read the rules in *.cursor/rules* first.",
        ):
            with self.subTest(text):
                self.add_upstream_file(text)
                code, out = self.fx.run("lint")
                self.assertEqual(code, 0, out)


class HarnessFolderTest(SyncTest):
    """Only the adapters named in UPSTREAM_ADAPTERS skip the adapter line and
    the lint. Any other file under docs/harness/ gets both."""

    def test_other_files_under_docs_harness_get_the_line_and_the_lint(self) -> None:
        for path, link in (
            ("docs/harness/guide/quickstart.md", "../paseo.md"),
            ("docs/harness/codex.md", "paseo.md"),
        ):
            with self.subTest(path):
                tool.write_pin(self.fx.root, self.fx.commit({
                    f"pstack/{path}": "# A guide\n\nAskQuestion prompts the user.\n",
                }, path))
                self.build()
                ported = f"{SUPPORT}/{path}"
                self.assertIn(f"read [the Paseo adapter]({link})", self.fx.port(ported).read_text())
                code, out = self.fx.run("lint")
                self.assertEqual(code, 1, out)
                self.assertIn(
                    f"FAIL {ported}:5: `AskQuestion`: {tool.ADAPTER} has no row for it", out
                )

    def test_the_named_upstream_adapter_is_ported_as_is(self) -> None:
        self.build()
        self.assertEqual(
            self.fx.port(f"{SUPPORT}/docs/harness/claude-code.md").read_text(),
            UPSTREAM_FILES["pstack/docs/harness/claude-code.md"],
        )
        code, out = self.fx.run("lint")
        self.assertEqual(code, 0, out)


REAL_ADAPTER = Path(__file__).resolve().parent.parent / "pstack" / tool.ADAPTER
# Adapter rows whose Cursor cell names no term: a table's header and
# separator, and two rows about pstack itself.
CELLS_WITH_NO_TERM = frozenset({
    "Cursor",
    "---",
    "A role value `<model> <effort>`, such as `opus high`",
    "`https://github.com/cursor/plugins/blob/main/pstack/<path>`",
})


class RealAdapterTest(SyncTest):
    """The committed adapter maps each term it has a row for."""

    def setUp(self) -> None:
        super().setUp()
        self.adapter = REAL_ADAPTER.read_text()

    def test_each_row_yields_a_key(self) -> None:
        for line in self.adapter.split("\n"):
            cell = line.split("|")[1].strip() if line.startswith("|") else None
            if cell is None or cell in CELLS_WITH_NO_TERM:
                continue
            with self.subTest(cell):
                self.assertTrue(tool.adapter_keys(line), f"{line} gives no key")

    def test_the_adapter_maps_every_fixed_term_but_composer(self) -> None:
        fixed = {key for key, _ in tool.TERMS} - {"composer-"}
        keys = tool.adapter_keys(self.adapter)
        self.assertEqual(fixed - keys, set())
        self.assertIn(tool.ROUTE_KEY, keys)

    def test_model_slugs_pass_the_lint(self) -> None:
        self.build()
        self.fx.port(tool.ADAPTER).write_text(self.adapter)
        tool.write_pin(self.fx.root, self.fx.commit({
            "pstack/skills/plain/notes.md": "# Notes\n\nRun it on gpt-5 or grok-4.\n",
        }, "model slugs"))
        self.build()
        code, out = self.fx.run("lint")
        self.assertEqual(code, 0, out)


class NonMarkdownTest(SyncTest):
    """A file that is not Markdown cannot carry the adapter line, so each
    Cursor term in it needs an [[allow]] rule for that term in that file."""

    SCRIPT = "skills/plain/scripts/check.sh"

    def add_script(self, text: str = "#!/bin/sh\n# AskQuestion\n") -> None:
        tool.write_pin(self.fx.root, self.fx.commit({f"pstack/{self.SCRIPT}": text}, "script"))
        self.build()

    def add_allow(self, file: str, term: str) -> None:
        rules = self.fx.root / "sync/rules.toml"
        rules.write_text(rules.read_text() + (
            f'\n[[allow]]\nfile = "{file}"\nterm = "{term}"\nreason = "Checked by hand."\n'
        ))

    def test_term_in_a_script_fails_with_file_line_and_term(self) -> None:
        self.add_script()
        code, out = self.fx.run("lint")
        self.assertEqual(code, 1, out)
        self.assertIn(
            f"FAIL {self.SCRIPT}:2: `AskQuestion`: the file is not Markdown, so it cannot carry "
            "the adapter line; add an [[allow]] rule to sync/rules.toml", out,
        )
        self.assertEqual(self.fx.port(self.SCRIPT).read_text(), "#!/bin/sh\n# AskQuestion\n")

    def test_an_adapter_row_does_not_cover_a_script(self) -> None:
        self.add_script("#!/bin/sh\n# Start it with the `Task` tool.\n")
        code, out = self.fx.run("lint")
        self.assertEqual(code, 1, out)
        self.assertIn(f"FAIL {self.SCRIPT}:2: `Task`: the file is not Markdown", out)

    def test_an_allow_rule_for_that_term_in_that_file_covers_it(self) -> None:
        self.add_script()
        self.add_allow(self.SCRIPT, "`AskQuestion`")
        code, out = self.fx.run("lint")
        self.assertEqual(code, 0, out)

    def test_an_allow_rule_covers_only_its_own_term_and_file(self) -> None:
        self.add_script("#!/bin/sh\n# AskQuestion\n# SendToUser\n")
        self.add_allow(self.SCRIPT, "`AskQuestion`")
        self.add_allow("skills/plain/scripts/run.sh", "SendToUser")
        code, out = self.fx.run("lint")
        self.assertEqual(code, 1, out)
        self.assertIn(f"FAIL {self.SCRIPT}:3: SendToUser: the file is not Markdown", out)
        self.assertNotIn(f"{self.SCRIPT}:2:", out)

    def test_an_allow_rule_that_matches_nothing_fails(self) -> None:
        self.build()
        self.add_allow("skills/plain/scripts/run.sh", "SendToUser")
        code, out = self.fx.run("lint")
        self.assertEqual(code, 1, out)
        self.assertIn(
            "FAIL sync/rules.toml: [[allow]] for SendToUser in skills/plain/scripts/run.sh "
            "matches nothing in the port", out,
        )

    def test_an_allow_rule_on_a_markdown_file_is_a_rule_error(self) -> None:
        self.build()
        self.add_allow("README.md", "`Task`")
        code, out = self.fx.run("lint")
        self.assertEqual(code, 2, out)
        self.assertIn("README.md", out)


CODEX_SWITCH = "policy:\n  allow_implicit_invocation: false\n"


class SupportSkillTest(SyncTest):
    """The support skill holds upstream's files that belong to no skill, and
    each skill that only the user starts gets Codex's switch."""

    def test_support_skill_is_named_for_its_folder_and_only_the_user_starts_it(self) -> None:
        self.build()
        text = self.fx.port(f"{SUPPORT}/SKILL.md").read_text()
        self.assertTrue(text.startswith(
            "---\nname: pstack\ndescription: Holds pstack's shared files for Paseo, which the "
            "other pstack skills read. Not a skill to run.\ndisable-model-invocation: true\n---\n"
        ), text)
        self.assertNotIn("[pstack]", self.fx.port(tool.INDEX).read_text())
        code, out = self.fx.run("lint")
        self.assertEqual(code, 0, out)

    def test_each_skill_that_only_the_user_starts_gets_the_codex_switch(self) -> None:
        self.build()
        for folder in ("skills/poteto-mode", "skills/principle-alpha", "skills/principle-beta",
                       SUPPORT):
            with self.subTest(folder):
                self.assertEqual(self.fx.port(f"{folder}/agents/openai.yaml").read_text(),
                                 CODEX_SWITCH)
        self.assertFalse(self.fx.port("skills/plain/agents").exists())

    def test_a_skill_that_drops_the_flag_drops_the_switch(self) -> None:
        self.build()
        newer = self.fx.commit({"pstack/skills/principle-alpha/SKILL.md": skill_text(
            "description: Apply first, on any task.\n", "principle-alpha")}, "drop the flag")
        code, out = self.fx.run("bump", newer)
        self.assertEqual(code, 0, out)
        self.assertFalse(self.fx.port("skills/principle-alpha/agents").exists())
        code, out = self.fx.run("check")
        self.assertEqual(code, 0, out)


class LinkTest(SyncTest):
    """Each relative link follows its target to the target's place in the
    install layout, so it resolves from ~/.agents/skills/ too."""

    FILES = {
        "pstack/README.md": (
            "# pstack\n\nSee [plain](./skills/plain/SKILL.md), [the guide](docs/guide/intro.md#start), "
            "[the pack](./automations/pack/), [its readme](automations/pack/README.md#use) and "
            "[the skills](skills/).\n"
        ),
        "pstack/docs/guide/intro.md": (
            "# Intro\n\nRun [plain](../../skills/plain/SKILL.md) from [its folder](../../skills/plain/). "
            "See [a picture](./images/a.jpg), [the site](https://example.com/skills/a.md) "
            "and [the top](#intro).\n"
        ),
        "pstack/docs/guide/images/a.jpg": "jpg\n",
        "pstack/automations/pack/README.md": "# Pack\n",
        "pstack/automations/pack/skills/setup-pack/SKILL.md": skill_text(
            "description: Set up the pack.\n", "setup-pack"),
        "pstack/skills/plain/SKILL.md": (
            "---\nname: plain\ndescription: A skill with no Cursor names.\n---\n\n# Plain\n\n"
            "See [the README](../../README.md), [the guide](../../docs/guide/intro.md#start) and "
            "[alpha](../principle-alpha/SKILL.md).\n"
        ),
    }

    def test_each_link_points_at_its_targets_new_place(self) -> None:
        pin = self.fx.commit(self.FILES, "links")
        tool.write_pin(self.fx.root, pin)
        self.build()
        upstream = f"https://github.com/cursor/plugins/%s/{pin}/pstack/automations/pack"
        self.assertEqual(
            self.fx.port(f"{SUPPORT}/README.md").read_text(),
            "# pstack\n\nSee [plain](../plain/SKILL.md), [the guide](docs/guide/intro.md#start), "
            f"[the pack]({upstream % 'tree'}), [its readme]({upstream % 'blob'}/README.md#use) "
            "and [the skills](../).\n",
        )
        self.assertFalse(self.fx.port(f"{SUPPORT}/automations").exists())
        self.assertEqual(
            self.fx.port(f"{SUPPORT}/docs/guide/intro.md").read_text(),
            "# Intro\n\nRun [plain](../../../plain/SKILL.md) from [its folder](../../../plain/). "
            "See [a picture](./images/a.jpg), [the site](https://example.com/skills/a.md) "
            "and [the top](#intro).\n",
        )
        self.assertEqual(
            self.fx.port("skills/plain/SKILL.md").read_text(),
            "---\nname: plain\ndescription: A skill with no Cursor names.\n---\n\n# Plain\n\n"
            "See [the README](../pstack/README.md), [the guide](../pstack/docs/guide/intro.md#start) "
            "and [alpha](../principle-alpha/SKILL.md).\n",
        )
        code, out = self.fx.run("lint")
        self.assertEqual(code, 0, out)

    def test_a_link_to_a_path_upstream_lacks_stays_and_fails_the_lint(self) -> None:
        tool.write_pin(self.fx.root, self.fx.commit({
            "pstack/docs/guide/intro.md": "# Intro\n\nRun [gone](../../skills/gone/SKILL.md).\n",
        }, "a link to nothing"))
        self.build()
        self.assertEqual(self.fx.port(f"{SUPPORT}/docs/guide/intro.md").read_text(),
                         "# Intro\n\nRun [gone](../../skills/gone/SKILL.md).\n")
        code, out = self.fx.run("lint")
        self.assertEqual(code, 1, out)
        self.assertIn(
            f"FAIL {SUPPORT}/docs/guide/intro.md links ../../skills/gone/SKILL.md, which is not "
            "in the port", out,
        )


class LatestTest(SyncTest):
    def test_json_names_the_newest_commit_that_touches_pstack(self) -> None:
        touching = self.fx.commit({"pstack/skills/plain/notes.md": "notes\n"}, 'Add "notes" \u2713')
        self.fx.commit({"other/README.md": "other\n"}, "outside pstack")
        code, out, err = self.fx.run_split("latest", "--json")
        self.assertEqual(code, 0, err)
        self.assertEqual(json.loads(out), {
            "commit": touching,
            "date": git(self.fx.upstream, "log", "-1", "--format=%cI", touching),
            "subject": 'Add "notes" \u2713',
        })

    def test_an_upstream_git_cannot_read_exits_3_with_a_last_line_of_its_own(self) -> None:
        self.fx.url = (self.base / "no-such-upstream").as_uri()
        code, out, err = self.fx.run_split("latest", "--json")
        self.assertEqual((code, out), (3, ""), err)
        *detail, last = err.splitlines()
        self.assertIn("no-such-upstream", "\n".join(detail))
        self.assertEqual(last, "error: git clone failed with exit code 128")


class ExportTest(SyncTest):
    """export writes the port at a commit into a new folder, or nothing, and
    never changes pstack/ or the pin."""

    def setUp(self) -> None:
        super().setUp()
        self.build()
        self.newer = self.fx.commit({
            "pstack/README.md": "# pstack\n\nChanged upstream.\n",
            "pstack/skills/plain/notes.md": "notes\n",
        }, "newer")
        self.parent = self.base / "exports"
        self.parent.mkdir()
        self.out = self.parent / "port"

    def repository(self) -> tuple[tool.Tree, bytes, list[str]]:
        root = self.fx.root
        return self.fx.snapshot(), (root / tool.PIN_FILE).read_bytes(), sorted(os.listdir(root))

    def export(self, commit: str) -> tuple[int, str, str]:
        return self.fx.run_split("export", commit, str(self.out))

    def assert_refused(self, commit: str, code: int) -> str:
        """Run an export that must fail with code; return its last stderr line."""
        before = self.repository()
        result, _, err = self.export(commit)
        self.assertEqual(result, code, err)
        self.assertEqual(os.listdir(self.parent), [])
        self.assertEqual(self.repository(), before)
        return err.splitlines()[-1]

    def test_export_writes_what_bump_builds_and_leaves_the_repository_alone(self) -> None:
        before = self.repository()
        code, _, err = self.export(self.newer)
        self.assertEqual(code, 0, err)
        self.assertEqual(os.listdir(self.parent), ["port"])
        self.assertEqual(self.out.stat().st_mode & 0o777, 0o755)
        self.assertEqual(self.repository(), before)
        code, out = self.fx.run("bump", self.newer)
        self.assertEqual(code, 0, out)
        self.assertEqual(tool.differences(self.fx.snapshot(), tool.read_tree(self.out)), [])

    def test_an_existing_out_dir_is_refused_and_kept(self) -> None:
        self.out.mkdir()
        (self.out / "mine.txt").write_text("mine\n")
        code, _, err = self.export(self.newer)
        self.assertEqual(code, 4, err)
        self.assertEqual(os.listdir(self.parent), ["port"])
        self.assertEqual(os.listdir(self.out), ["mine.txt"])

    def test_upstream_the_rules_do_not_cover_exits_2(self) -> None:
        dropped = self.fx.commit(
            {"pstack/skills/poteto-mode/worker.md": "You are a worker.\n"}, "drop the found line"
        )
        self.assertEqual(
            self.assert_refused(dropped, 2),
            "error: [[replace]] in skills/poteto-mode/worker.md: find occurs 0 times, not once",
        )

    def test_a_build_that_fails_the_lint_exits_2_with_each_problem_above(self) -> None:
        unmapped = self.fx.commit({
            "pstack/skills/plain/ask.md": "# Ask\n\nCall AskQuestion.\n",
            "pstack/skills/plain/ask-again.md": "# Ask again\n\nCall AskQuestion.\n",
        }, "a term the adapter has no row for")
        before = self.repository()
        code, _, err = self.export(unmapped)
        self.assertEqual(code, 2, err)
        problem = f"skills/plain/ask-again.md:5: `AskQuestion`: {tool.ADAPTER} has no row for it"
        *detail, last = err.splitlines()
        self.assertIn(f"FAIL {problem}", detail)
        self.assertIn(f"FAIL {problem.replace('ask-again', 'ask')}", detail)
        self.assertEqual(
            last, f"error: the build at {unmapped} fails the lint: {problem} (problem 1 of 2)",
        )
        self.assertEqual(os.listdir(self.parent), [])
        self.assertEqual(self.repository(), before)

    def test_an_upstream_git_cannot_read_exits_3(self) -> None:
        self.fx.url = (self.base / "no-such-upstream").as_uri()
        self.assertEqual(self.assert_refused(self.newer, 3),
                         "error: git clone failed with exit code 128")

    def test_a_commit_off_upstream_main_exits_5(self) -> None:
        git(self.fx.upstream, "checkout", "--quiet", "-b", "fork")
        fork_only = self.fx.commit({"pstack/README.md": "# pstack\n\nForked.\n"}, "fork")
        git(self.fx.upstream, "checkout", "--quiet", "main")
        self.assertEqual(
            self.assert_refused(fork_only, 5),
            f"error: pin {fork_only} is not reachable from upstream main: compare gave 'ahead'",
        )

    def test_a_short_commit_exits_5(self) -> None:
        self.assertEqual(self.assert_refused(self.newer[:12], 5),
                         f"error: not a 40-character commit: {self.newer[:12]}")

    def test_a_usage_error_exits_4(self) -> None:
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit) as caught:
            self.fx.run("export", self.newer)
        self.assertEqual(caught.exception.code, 4)

    def test_a_killed_export_writes_no_out_dir_and_the_next_one_succeeds(self) -> None:
        # Killed after the first file of the port is written.
        killed = subprocess.run(
            [sys.executable, "-c", crash_after("os", "fchmod", 1), "--root", str(self.fx.root),
             "--upstream", self.fx.url, "export", self.newer, str(self.out)],
            capture_output=True, text=True, check=False,
        )
        self.assertEqual(killed.returncode, 9, killed.stderr)
        self.assertFalse(self.out.exists())
        code, _, err = self.export(self.newer)
        self.assertEqual(code, 0, err)
        self.assertTrue((self.out / tool.INDEX).is_file())


@unittest.skipUnless(os.environ.get("PSTACK_SYNC_NETWORK") == "1", "set PSTACK_SYNC_NETWORK=1")
class GitHubPinTest(unittest.TestCase):
    """The real compare endpoint of cursor/plugins."""

    def test_pinned_upstream_commit_passes(self) -> None:
        tool.check_pin("aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb", tool.github_compare)

    def test_commit_that_exists_only_in_a_fork_fails(self) -> None:
        # From a fork of cursor/plugins. GitHub serves it under cursor/plugins
        # too, and its compare with main is "ahead".
        with self.assertRaises(tool.PinError):
            tool.check_pin("3a5931ffc776ebdd439edb8f2545220fd5294ec8", tool.github_compare)


if __name__ == "__main__":
    unittest.main()
