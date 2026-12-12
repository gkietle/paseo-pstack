"""Tests check-asset-notice.py on throwaway folders.
Run: python3 -m unittest discover -s .github/scripts
"""

from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

CHECK = Path(__file__).resolve().parent / "check-asset-notice.py"
HEADER = "| Folder | Files | Source | Version | License |\n|---|---|---|---|---|\n"
HINT = (
    "List each icon or logo in docs/assets/NOTICE.md with its source, version"
    " and license."
)


def run(
    files: list[str], table: str, links: dict[str, str] | None = None
) -> tuple[int, str]:
    """links maps a symlink to its target, both relative to docs/assets/."""
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        assets = root / "docs" / "assets"
        for folder in ("icons", "logos"):
            (assets / folder).mkdir(parents=True)
        for name in files:
            (assets / name).parent.mkdir(parents=True, exist_ok=True)
            (assets / name).write_text("<svg/>\n", encoding="utf-8")
        for link, target in (links or {}).items():
            (assets / link).symlink_to(assets / target, target_is_directory=True)
        (assets / "NOTICE.md").write_text(
            "# Third-party files\n\nIntro.\n\n" + table + "\nAfter.\n",
            encoding="utf-8",
        )
        done = subprocess.run(
            [sys.executable, "-E", "-S", str(CHECK), str(root)],
            capture_output=True,
            text=True,
        )
    return done.returncode, done.stdout + done.stderr


class AssetNotice(unittest.TestCase):
    def test_passes_when_every_file_has_a_full_row(self) -> None:
        status, out = run(
            ["icons/bot.svg", "icons/list.svg", "logos/github.svg"],
            HEADER
            + "| `icons/` | `bot`, `list` | [Lucide](https://lucide.dev) | 1.0 | ISC |\n"
            + "| `logos/` | `github.svg` | Simple Icons | 16.0 | CC0-1.0 |\n",
        )
        self.assertEqual((status, out), (0, "ok   every icon and logo has a row in docs/assets/NOTICE.md\n"))

    def test_fails_on_a_file_with_no_row(self) -> None:
        status, out = run(
            ["icons/bot.svg", "icons/new.svg", "logos/x.svg"],
            HEADER + "| `icons/` | `bot` | Lucide | 1.0 | ISC |\n"
            # The right name in the wrong folder does not count.
            + "| `icons/` | `x` | Lucide | 1.0 | ISC |\n",
        )
        self.assertEqual(status, 1)
        self.assertEqual(
            out,
            "FAIL docs/assets/icons/new.svg: no row in docs/assets/NOTICE.md"
            " with its source, version and license\n"
            "FAIL docs/assets/logos/x.svg: no row in docs/assets/NOTICE.md"
            " with its source, version and license\n" + HINT + "\n",
        )

    def test_fails_on_a_row_with_an_empty_cell(self) -> None:
        status, out = run(
            ["icons/bot.svg", "logos/github.svg"],
            HEADER + "| `icons/` | `bot` | Lucide |  | ISC |\n"
            + "| `logos/` | `github.svg` | `` | 16.0 |\n",
        )
        self.assertEqual(status, 1)
        self.assertEqual(
            out,
            "FAIL docs/assets/icons/bot.svg: its row in docs/assets/NOTICE.md has no version\n"
            "FAIL docs/assets/logos/github.svg: its row in docs/assets/NOTICE.md has no source\n"
            "FAIL docs/assets/logos/github.svg: its row in docs/assets/NOTICE.md has no license\n"
            + HINT + "\n",
        )

    def test_fails_on_a_file_in_a_subfolder_with_no_row(self) -> None:
        status, out = run(
            ["icons/bot.svg", "icons/vendor/review.svg"],
            # A row for the top folder does not cover a file in a subfolder.
            HEADER + "| `icons/` | `bot`, `review` | Lucide | 1.0 | ISC |\n",
        )
        self.assertEqual(status, 1)
        self.assertEqual(
            out,
            "FAIL docs/assets/icons/vendor/review.svg: no row in"
            " docs/assets/NOTICE.md with its source, version and license\n"
            + HINT + "\n",
        )

    def test_passes_when_a_file_in_a_subfolder_has_a_row(self) -> None:
        files = ["icons/bot.svg", "icons/vendor/review.svg"]
        bot = HEADER + "| `icons/` | `bot` | Lucide | 1.0 | ISC |\n"
        status, out = run(
            files, bot + "| `icons/vendor/` | `review` | Lucide | 1.0 | ISC |\n"
        )
        self.assertEqual((status, out), (0, "ok   every icon and logo has a row in docs/assets/NOTICE.md\n"))
        # Without that row the same files fail, so the row is what passes.
        status, out = run(files, bot)
        self.assertEqual(status, 1)
        self.assertIn("FAIL docs/assets/icons/vendor/review.svg: no row", out)

    def test_fails_on_a_file_two_folders_down_with_no_row(self) -> None:
        files = ["icons/a/b/x.svg"]
        status, out = run(
            files,
            # Rows for the folders above it do not cover it.
            HEADER + "| `icons/` | `x` | Lucide | 1.0 | ISC |\n"
            + "| `icons/a/` | `x` | Lucide | 1.0 | ISC |\n",
        )
        self.assertEqual(status, 1)
        self.assertEqual(
            out,
            "FAIL docs/assets/icons/a/b/x.svg: no row in"
            " docs/assets/NOTICE.md with its source, version and license\n"
            + HINT + "\n",
        )
        status, out = run(files, HEADER + "| `icons/a/b/` | `x` | Lucide | 1.0 | ISC |\n")
        self.assertEqual((status, out), (0, "ok   every icon and logo has a row in docs/assets/NOTICE.md\n"))

    def test_fails_on_a_file_in_a_subfolder_without_svg_suffix(self) -> None:
        status, out = run(
            ["icons/vendor/review.png", "icons/vendor/review"],
            HEADER + "| `icons/` | `review` | Lucide | 1.0 | ISC |\n",
        )
        self.assertEqual(status, 1)
        self.assertEqual(
            out,
            "FAIL docs/assets/icons/vendor/review: no row in"
            " docs/assets/NOTICE.md with its source, version and license\n"
            "FAIL docs/assets/icons/vendor/review.png: no row in"
            " docs/assets/NOTICE.md with its source, version and license\n"
            + HINT + "\n",
        )

    def test_a_row_for_the_same_subfolder_name_in_logos_does_not_cover_icons(
        self,
    ) -> None:
        status, out = run(
            ["icons/vendor/review.svg"],
            # The Folder cell matches the whole path under docs/assets/,
            # not the last folder name.
            HEADER + "| `logos/vendor/` | `review` | Lucide | 1.0 | ISC |\n",
        )
        self.assertEqual(status, 1)
        self.assertEqual(
            out,
            "FAIL docs/assets/icons/vendor/review.svg: no row in"
            " docs/assets/NOTICE.md with its source, version and license\n"
            + HINT + "\n",
        )

    def test_fails_on_a_symlink_to_a_folder(self) -> None:
        # The generator follows icons/vendor to read vendor-src/review.svg,
        # which has no row. Files outside icons/ and logos/ are not checked,
        # so only the link can fail.
        status, out = run(
            ["icons/bot.svg", "vendor-src/review.svg"],
            HEADER + "| `icons/` | `bot` | Lucide | 1.0 | ISC |\n",
            links={"icons/vendor": "vendor-src"},
        )
        self.assertEqual(status, 1)
        self.assertEqual(
            out,
            "FAIL docs/assets/icons/vendor: a symlink to a folder; copy its"
            " files in instead\n" + HINT + "\n",
        )

    def test_ignores_tables_with_another_header(self) -> None:
        status, out = run(
            ["icons/bot.svg"],
            "| Name | Files | Source | Version | License |\n|---|---|---|---|---|\n"
            "| `icons/` | `bot` | Lucide | 1.0 | ISC |\n",
        )
        self.assertEqual(status, 1)
        self.assertIn("FAIL docs/assets/icons/bot.svg: no row", out)

    def test_fails_on_a_file_directly_in_assets_that_no_rule_allows(self) -> None:
        files = [
            "gen_view.py",
            "view.html",
            "view.png",
            ".gitignore",
            "__pycache__/gen_view.cpython-311.pyc",
            "icons/bot.svg",
        ]
        table = HEADER + "| `icons/` | `bot` | Lucide | 1.0 | ISC |\n"
        status, out = run(files, table)
        self.assertEqual((status, out), (0, "ok   every icon and logo has a row in docs/assets/NOTICE.md\n"))
        # A .png needs an .html of the same name beside it. A name that
        # starts with a dot gets no pass, except .gitignore.
        status, out = run(
            files
            + ["logo.svg", "orphan.png", "notes.md", "README", ".vendor.svg", ".orphan.png"],
            table,
        )
        rule = (
            ": not NOTICE.md, a .py or .html file, or a .png beside the .html of"
            " its name; put a third-party file under icons/ or logos/\n"
        )
        self.assertEqual(status, 1)
        self.assertEqual(
            out,
            "FAIL docs/assets/.orphan.png" + rule
            + "FAIL docs/assets/.vendor.svg" + rule
            + "FAIL docs/assets/README" + rule
            + "FAIL docs/assets/logo.svg" + rule
            + "FAIL docs/assets/notes.md" + rule
            + "FAIL docs/assets/orphan.png" + rule
            + HINT + "\n",
        )

    def test_counts_a_placeholder_cell_as_empty(self) -> None:
        files = ["icons/a.svg", "icons/b.svg", "icons/c.svg", "icons/d.svg"]
        status, out = run(
            files,
            HEADER
            + "| `icons/` | `a` | Unknown Labs | 1.0-rc | CC0-1.0 |\n"
            + "| `icons/` | `b` | TBD Icons | 2.0? | n/a-1 |\n"
            + "| `icons/` | `c, d` | Lucide | 1.0 | ISC |\n",
        )
        self.assertEqual((status, out), (0, "ok   every icon and logo has a row in docs/assets/NOTICE.md\n"))
        status, out = run(
            files,
            HEADER
            + "| `icons/` | `a` | --- | – | `—` |\n"
            + "| `icons/` | `b` | ? | ?? | TBD |\n"
            + "| `icons/` | `c` | ` todo ` | N / A | None |\n"
            + "| `icons/` | `d` | UNKNOWN | 1.0 | ISC |\n",
        )
        self.assertEqual(status, 1)
        self.assertEqual(
            out,
            "".join(
                f"FAIL docs/assets/icons/{f}.svg: its row in docs/assets/NOTICE.md"
                f" has no {key}\n"
                for f, key in [
                    ("a", "source"), ("a", "version"), ("a", "license"),
                    ("b", "source"), ("b", "version"), ("b", "license"),
                    ("c", "source"), ("c", "version"), ("c", "license"),
                    ("d", "source"),
                ]
            )
            + HINT + "\n",
        )

    def test_splits_a_row_only_on_a_pipe_with_no_backslash_before_it(self) -> None:
        # The escaped pipe stays in the Source cell, so the License cell is
        # the empty one.
        status, out = run(
            ["icons/bot.svg"],
            HEADER + r"| `icons/` | `bot` | Lucide \| npm | 1.0 |  |" + "\n",
        )
        self.assertEqual(
            (status, out),
            (
                1,
                "FAIL docs/assets/icons/bot.svg: its row in docs/assets/NOTICE.md"
                " has no license\n" + HINT + "\n",
            ),
        )
        # \| reads as | in the Files cell, so the row names a|b.
        status, out = run(
            ["icons/bot.svg", "icons/a|b.svg"],
            HEADER + r"| `icons/` | `bot`, `a\|b` | Lucide \| npm | 1.0 | ISC |" + "\n",
        )
        self.assertEqual((status, out), (0, "ok   every icon and logo has a row in docs/assets/NOTICE.md\n"))


if __name__ == "__main__":
    unittest.main()
