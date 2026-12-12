"""Tests check-doc-links.py on throwaway git repositories.
Run: python3 -m unittest discover -s .github/scripts
"""

from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

CHECK = Path(__file__).resolve().parent / "check-doc-links.py"
HINT = (
    "Point each relative link at a tracked file, and each #L fragment at lines"
    " that file has."
)
THREE_LINES = "one\ntwo\nthree\n"


def write(root: Path, files: dict[str, str]) -> None:
    for name, text in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text(text, encoding="utf-8")


def snapshot(root: Path) -> dict[str, bytes]:
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in root.rglob("*") if p.is_file()}


def run(
    files: dict[str, str], untracked: dict[str, str] | None = None
) -> tuple[int, str]:
    """Adds files to the index of a new repository, and leaves untracked out
    of it. Fails the test when the run changes any file, .git included."""
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        write(root, files)
        for args in (["init", "-q"], ["add", "-A"]):
            subprocess.run(["git", "-C", tmp, *args], check=True, capture_output=True)
        write(root, untracked or {})
        before = snapshot(root)
        done = subprocess.run(
            [sys.executable, "-E", "-S", str(CHECK), tmp],
            capture_output=True,
            text=True,
        )
        if snapshot(root) != before:
            raise AssertionError("the check changed the repository it ran in")
    return done.returncode, done.stdout + done.stderr


def fails(*lines: str) -> tuple[int, str]:
    return 1, "".join(f"FAIL {line}\n" for line in lines) + HINT + "\n"


class DocLinks(unittest.TestCase):
    def test_passes_when_every_link_and_range_resolves(self) -> None:
        status, out = run(
            {
                "README.md": "# Readme\n\n"
                "See [a](docs/a.md), [its end](docs/a.md#L3) and"
                " [all of it](docs/a.md#L1-L3 \"title\").\n"
                "![the folder](docs/) and [this file](#L2) and"
                " [from the root](/docs/a.md#L2-L2).\n"
                "\n[ref]: <docs/a.md#L1>\n",
                # Line 3 has no newline at its end and still counts.
                "docs/a.md": "one\ntwo\nthree",
                "docs/b.md": "[up](../README.md#L5) and [a heading](a.md#usage)\n",
            }
        )
        self.assertEqual(
            (status, out),
            (0, "ok   9 relative links, 6 of them with line ranges, none broken\n"),
        )

    def test_fails_on_a_target_that_is_not_there(self) -> None:
        self.assertEqual(
            run(
                {
                    "README.md": "Intro.\n\n[gone](docs/gone.md#L1)\n",
                    "docs/a.md": "[out of the repository](../../a.md) [case](A.md)\n",
                }
            ),
            fails(
                "README.md:3: docs/gone.md#L1: no tracked file docs/gone.md",
                "docs/a.md:1: ../../a.md: no tracked file ../a.md",
                "docs/a.md:1: A.md: no tracked file docs/A.md",
            ),
        )

    def test_fails_on_a_link_to_a_file_that_is_not_tracked(self) -> None:
        self.assertEqual(
            run({"README.md": "[notes](notes.txt)\n"}, untracked={"notes.txt": "x\n"}),
            fails("README.md:1: notes.txt: no tracked file notes.txt"),
        )

    def test_fails_on_a_range_that_starts_after_it_ends(self) -> None:
        self.assertEqual(
            run({"README.md": "[a](a.txt#L3-L2)\n", "a.txt": THREE_LINES}),
            fails("README.md:1: a.txt#L3-L2: the range starts at line 3, after its end at line 2"),
        )

    def test_fails_on_a_line_past_the_last_line(self) -> None:
        self.assertEqual(
            run(
                {
                    "README.md": "[a](a.txt#L4) [b](a.txt#L2-L4) [c](a.txt#L3)\n"
                    "[d](b.txt#L3) [e](empty.txt#L1)\n",
                    "a.txt": THREE_LINES,
                    "b.txt": "one\ntwo",
                    "empty.txt": "",
                }
            ),
            fails(
                "README.md:1: a.txt#L4: line 4 is past the last line of a.txt, line 3",
                "README.md:1: a.txt#L2-L4: line 4 is past the last line of a.txt, line 3",
                "README.md:2: b.txt#L3: line 3 is past the last line of b.txt, line 2",
                "README.md:2: empty.txt#L1: line 1 is past the last line of empty.txt, line 0",
            ),
        )

    def test_fails_on_line_0(self) -> None:
        self.assertEqual(
            run({"README.md": "[a](a.txt#L0-L2)\n", "a.txt": THREE_LINES}),
            fails("README.md:1: a.txt#L0-L2: there is no line 0; the first line is 1"),
        )

    def test_fails_on_a_range_in_a_folder(self) -> None:
        self.assertEqual(
            run({"README.md": "[docs](docs/#L1)\n", "docs/a.txt": THREE_LINES}),
            fails("README.md:1: docs/#L1: docs is a folder, so it has no lines"),
        )

    def test_skips_links_in_code_spans_and_fenced_blocks(self) -> None:
        self.assertEqual(
            run(
                {
                    "README.md": "`[a](gone.md)` and ``[b](gone.md) ` x`` and `two\n"
                    "lines [c](gone.md)`\n"
                    # A shorter fence does not close a longer one.
                    "````markdown\n[d](gone.md)\n```\nstill [e](gone.md)\n````\n"
                    "  ~~~\n  [f](gone.md)\n  ~~~\n"
                    # A backtick with no partner opens no span.
                    "` [g](bad.md)\n"
                    # A blank line ends the paragraph, and with it any span.
                    "\n`a span cannot cross a blank line\n\n[h](after.md#L9)`\n",
                    "after.md": "x\n",
                }
            ),
            fails(
                "README.md:11: bad.md: no tracked file bad.md",
                "README.md:15: after.md#L9: line 9 is past the last line of after.md, line 1",
            ),
        )

    def test_skips_fences_in_list_items_and_quotes(self) -> None:
        self.assertEqual(
            run(
                {
                    "README.md": "1. ```markdown\n   [a](gone.md)\n   ```\n[b](bad.md)\n"
                    "> - ~~~\n>   [c](gone.md)\n>   ~~~\n[d](bad.md)\n"
                    # In a fence outside a quote, a fence line in a quote is
                    # text, so it does not close the fence, even at the
                    # fence's own length.
                    "````markdown\n> ````\n[e](gone.md)\n````\n[f](bad.md)\n",
                }
            ),
            fails(
                "README.md:4: bad.md: no tracked file bad.md",
                "README.md:8: bad.md: no tracked file bad.md",
                "README.md:13: bad.md: no tracked file bad.md",
            ),
        )

    def test_a_code_span_of_three_backticks_opens_no_fence(self) -> None:
        # The info string of a backtick fence holds no backtick.
        self.assertEqual(
            run({"README.md": "```sample``` and more.\n\n[a](bad.md)\n"}),
            fails("README.md:3: bad.md: no tracked file bad.md"),
        )

    def test_reads_an_image_inside_a_link(self) -> None:
        self.assertEqual(
            run(
                {
                    "README.md": "[![logo](gone.png)](https://example.org)\n"
                    "[![logo](logo.png)](gone.md)\n",
                    "logo.png": "",
                }
            ),
            fails(
                "README.md:1: gone.png: no tracked file gone.png",
                "README.md:2: gone.md: no tracked file gone.md",
            ),
        )

    def test_reads_a_reference_destination_on_the_next_line(self) -> None:
        self.assertEqual(
            run({"README.md": "See [src].\n\n[src]:\n    gone.md\n[empty]:\n\n[x](a.md)\n", "a.md": ""}),
            fails("README.md:3: gone.md: no tracked file gone.md"),
        )

    def test_reads_backslash_escapes_as_text(self) -> None:
        self.assertEqual(
            run(
                {
                    "README.md": "[a](README\\.md) resolves, and \\[b](gone.md) is no link.\n"
                    "[c\\]d](bad\\_name.md)\n",
                }
            ),
            fails("README.md:2: bad\\_name.md: no tracked file bad_name.md"),
        )

    def test_reads_markdown_files_with_any_case_of_md_or_markdown(self) -> None:
        self.assertEqual(
            run({"a.MD": "[a](gone.md)\n", "b.markdown": "[b](gone.md)\n", "c.Markdown": "[c](gone.md)\n"}),
            fails(
                "a.MD:1: gone.md: no tracked file gone.md",
                "b.markdown:1: gone.md: no tracked file gone.md",
                "c.Markdown:1: gone.md: no tracked file gone.md",
            ),
        )

    def test_does_not_read_links_to_other_sites(self) -> None:
        status, out = run(
            {
                "README.md": "[a](https://example.com/gone.md#L9-L1)"
                " [b](mailto:someone@example.com) [c](//example.com/gone.md)\n"
            }
        )
        self.assertEqual(
            (status, out), (0, "ok   0 relative links, 0 of them with line ranges, none broken\n")
        )

    def test_reads_only_tracked_markdown_outside_pstack(self) -> None:
        self.assertEqual(
            run(
                {
                    "pstack/skills/a/SKILL.md": "[gone](gone.md)\n",
                    "notes.txt": "[gone](gone.md)\n",
                    "README.md": "[port](pstack/skills/a/SKILL.md#L2)\n",
                },
                untracked={"draft.md": "[gone](gone.md)\n"},
            ),
            fails(
                "README.md:1: pstack/skills/a/SKILL.md#L2: line 2 is past the"
                " last line of pstack/skills/a/SKILL.md, line 1"
            ),
        )


if __name__ == "__main__":
    unittest.main()
