"""Fails when a Python file of the repository imports a module outside the
standard library. Run: python3 -m unittest discover -s sync

It reads each .py file in the folders below with ast, without running it. An
import passes when its top module is in sys.stdlib_module_names of the Python
that runs the test, or is a .py file in the same folder. CI runs it on Python
3.11 as well, so a module added to the standard library after 3.11 fails.
"""

from __future__ import annotations

import ast
import sys
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
FOLDERS = ("sync", "docs/assets", ".github/scripts")


def foreign_imports(root: Path, folder: str) -> list[str]:
    """One line per import in root/folder/*.py that is not standard library.
    The lines name each file relative to root."""
    files = sorted((root / folder).glob("*.py"))
    siblings = {p.stem for p in files}
    allowed = set(sys.stdlib_module_names) | siblings
    found = []
    for path in files:
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom) and node.level == 0:
                names = [node.module]
            else:
                continue
            for name in names:
                if name.split(".")[0] not in allowed:
                    found.append(
                        f"{path.relative_to(root)}:{node.lineno}: {name} is not"
                        f" in the standard library of Python {sys.version.split()[0]}"
                    )
    return found


class StdlibImports(unittest.TestCase):
    def test_repository_imports_only_the_standard_library(self) -> None:
        found = []
        for folder in FOLDERS:
            found += foreign_imports(REPO, folder)
        if found:
            self.fail(
                "\n" + "\n".join(found) + "\nThe sync tool, its tests, the"
                " diagram generators and the CI scripts use the standard library"
                " only."
            )

    def test_refuses_a_module_outside_the_standard_library(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            folder = root / "lib"
            folder.mkdir()
            (folder / "helper.py").write_text("X = 1\n", encoding="utf-8")
            (folder / "tool.py").write_text(
                "import json\n"
                "import helper\n"
                "import requests\n"
                "from yaml import safe_load\n"
                "from os import path\n"
                "from . import local\n"
                "def f():\n"
                "    import numpy.linalg\n",
                encoding="utf-8",
            )
            found = foreign_imports(root, "lib")
        version = sys.version.split()[0]
        tool = Path("lib", "tool.py")
        self.assertEqual(
            found,
            [
                f"{tool}:3: requests is not in the standard library of Python {version}",
                f"{tool}:4: yaml is not in the standard library of Python {version}",
                f"{tool}:8: numpy.linalg is not in the standard library of Python {version}",
            ],
        )


if __name__ == "__main__":
    unittest.main()
