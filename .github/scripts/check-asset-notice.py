r"""Fails when a file in docs/assets/icons/ or docs/assets/logos/, at any depth,
has no row in docs/assets/NOTICE.md with its source, version and license.
Files whose name starts with a dot are skipped. A symlink to a folder fails,
since the check does not follow it. A symlink to a file is checked as a file.

A row covers a file when its Folder cell is the file's folder relative to
docs/assets/, such as icons/ or icons/vendor/, its Files cell names the file
with or without .svg, and its Source, Version and License cells are not
empty. Only tables whose header is Folder | Files | Source | Version |
License count. A row splits on each | with no \ before it, and \| reads as |
inside a cell. A cell counts as empty when, without backticks and spaces, it
is only dashes, only ?, or one of TBD, TODO, n/a, none or unknown in any
case. A dash is -, – or —.

A file directly in docs/assets/ fails unless it is NOTICE.md, a .py file, an
.html file, or a .png file beside an .html file of the same name. Files whose
name starts with a dot are skipped there too. A third-party file goes under
icons/ or logos/.

Usage: check-asset-notice.py [<repository root>]
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

HEADER = ["Folder", "Files", "Source", "Version", "License"]
FOLDERS = ("icons", "logos")
EMPTY = re.compile(r"[-–—]*|\?+|tbd|todo|n/a|none|unknown", re.IGNORECASE)


def cells(line: str) -> list[str]:
    parts = re.split(r"(?<!\\)\|", line.strip())
    # The pipes at the two ends of a row open and close it.
    if parts[0] == "":
        parts = parts[1:]
    if parts and parts[-1] == "":
        parts = parts[:-1]
    return [c.strip().replace("\\|", "|") for c in parts]


def plain(cell: str) -> str:
    return cell.replace("`", "").strip()


def empty(cell: str) -> bool:
    return EMPTY.fullmatch("".join(plain(cell).split())) is not None


def rows(notice: str) -> list[dict[str, str]]:
    """The rows of every table in notice that has HEADER."""
    found = []
    in_table = False
    for line in notice.splitlines():
        if not line.lstrip().startswith("|"):
            in_table = False
            continue
        row = cells(line)
        if row == HEADER:
            in_table = True
        elif in_table and not all(set(c) <= set("-: ") for c in row):
            found.append(dict(zip(HEADER, row + [""] * len(HEADER))))
    return found


def problems(root: Path) -> list[str]:
    assets = root / "docs" / "assets"
    notice = assets / "NOTICE.md"
    table = rows(notice.read_text(encoding="utf-8"))
    found = []
    for path in sorted(assets.iterdir()):
        if path.name.startswith(".") or not path.is_file():
            continue
        if path.name == "NOTICE.md" or path.suffix in (".py", ".html"):
            continue
        if path.suffix == ".png" and path.with_suffix(".html").is_file():
            continue
        found.append(
            f"FAIL {path.relative_to(root).as_posix()}: not NOTICE.md, a .py or"
            " .html file, or a .png beside the .html of its name; put a"
            " third-party file under icons/ or logos/"
        )
    for folder in FOLDERS:
        for path in sorted((assets / folder).rglob("*")):
            if path.is_symlink() and path.is_dir():
                found.append(
                    f"FAIL {path.relative_to(root).as_posix()}: a symlink to a"
                    " folder; copy its files in instead"
                )
                continue
            if path.name.startswith(".") or not path.is_file():
                continue
            names = {path.name, path.stem}
            parent = path.parent.relative_to(assets).as_posix()
            matches = [
                r
                for r in table
                if plain(r["Folder"]).rstrip("/") == parent
                and names & {plain(f) for f in r["Files"].split(",")}
            ]
            name = path.relative_to(root).as_posix()
            if not matches:
                found.append(
                    f"FAIL {name}: no row in docs/assets/NOTICE.md with its"
                    " source, version and license"
                )
                continue
            for r in matches:
                for key in ("Source", "Version", "License"):
                    if empty(r[key]):
                        found.append(
                            f"FAIL {name}: its row in docs/assets/NOTICE.md has"
                            f" no {key.lower()}"
                        )
    return found


def main() -> int:
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.cwd()
    found = problems(root)
    if found:
        print("\n".join(found))
        print(
            "List each icon or logo in docs/assets/NOTICE.md with its source,"
            " version and license."
        )
        return 1
    print("ok   every icon and logo has a row in docs/assets/NOTICE.md")
    return 0


if __name__ == "__main__":
    sys.exit(main())
