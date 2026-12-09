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


def run(files: list[str], table: str) -> tuple[int, str]:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        assets = root / "docs" / "assets"
        for folder in ("icons", "logos"):
            (assets / folder).mkdir(parents=True)
        for name in files:
            (assets / name).write_text("<svg/>\n", encoding="utf-8")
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

    def test_ignores_tables_with_another_header(self) -> None:
        status, out = run(
            ["icons/bot.svg"],
            "| Name | Files | Source | Version | License |\n|---|---|---|---|---|\n"
            "| `icons/` | `bot` | Lucide | 1.0 | ISC |\n",
        )
        self.assertEqual(status, 1)
        self.assertIn("FAIL docs/assets/icons/bot.svg: no row", out)


if __name__ == "__main__":
    unittest.main()
