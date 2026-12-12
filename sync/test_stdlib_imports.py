"""Fails when a Python file of the repository imports a module outside the
standard library. Run: python3 -m unittest discover -s sync

It reads each .py file in the folders below, at any depth, with ast, without
running it. It skips __pycache__ folders. An import passes when its top module
is in sys.stdlib_module_names of the Python that runs the test, or is a
sibling. A sibling is a .py file, or a package folder with an __init__.py
file, in the same folder as the importing file. CI runs it on Python 3.11 as
well, so a module added to the standard library after 3.11 fails.

A call to __import__ or import_module, by name or as an attribute such as
importlib.import_module("yaml"), fails too, since this test cannot see which
module it loads.
"""

from __future__ import annotations

import ast
import sys
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
FOLDERS = ("sync", "docs/assets", ".github/scripts")
DYNAMIC = {"__import__", "import_module"}


def foreign_imports(root: Path, folder: str) -> list[str]:
    """One line per import in a .py file under root/folder that is not
    standard library, and one per call to __import__ or import_module. The
    lines name each file relative to root, in line order."""
    files = sorted(
        p
        for p in (root / folder).rglob("*.py")
        if p.is_file() and "__pycache__" not in p.relative_to(root / folder).parts
    )
    found = []
    for path in files:
        siblings = {p.stem for p in path.parent.glob("*.py") if p.is_file()}
        siblings |= {
            p.parent.name for p in path.parent.glob("*/__init__.py") if p.is_file()
        }
        allowed = set(sys.stdlib_module_names) | siblings
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        lines = []
        for node in ast.walk(tree):
            if isinstance(node, ast.Call):
                func = node.func
                called = (
                    func.id if isinstance(func, ast.Name)
                    else func.attr if isinstance(func, ast.Attribute)
                    else None
                )
                if called in DYNAMIC:
                    lines.append((
                        node.lineno,
                        f"{path.relative_to(root)}:{node.lineno}: a call to"
                        f" {called} loads a module this test cannot check; use"
                        " an import statement",
                    ))
                continue
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom) and node.level == 0:
                names = [node.module]
            else:
                continue
            for name in names:
                if name.split(".")[0] not in allowed:
                    lines.append((
                        node.lineno,
                        f"{path.relative_to(root)}:{node.lineno}: {name} is not"
                        f" in the standard library of Python {sys.version.split()[0]}",
                    ))
        found += [line for _, line in sorted(lines)]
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

    def test_reads_files_at_any_depth_and_counts_package_folders(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            lib = Path(tmp, "lib")
            for name, text in {
                "top.py": (
                    "import helper\nimport pkg\nimport deep_helper\nimport data\nimport vendor\n"
                ),
                "helper.py": "X = 1\n",
                # A package initializer is read like any other file.
                "pkg/__init__.py": "import yaml\n",
                # A folder without __init__.py is not a package folder.
                "data/table.json": "{}\n",
                # Nor is a folder that holds a folder named __init__.py.
                "vendor/__init__.py/data.json": "{}\n",
                # A sibling is in the same folder as the importing file.
                "a/b/deep.py": (
                    "import deep_helper\nimport helper\nimport requests\nimport example\n"
                ),
                "a/b/deep_helper.py": "X = 1\n",
                # A folder whose name ends in .py is neither read nor a sibling.
                "a/b/example.py/data.json": "{}\n",
                "__pycache__/stale.py": "import requests\n",
            }.items():
                (lib / name).parent.mkdir(parents=True, exist_ok=True)
                (lib / name).write_text(text, encoding="utf-8")
            found = foreign_imports(Path(tmp), "lib")
        version = sys.version.split()[0]
        deep, top = Path("lib", "a", "b", "deep.py"), Path("lib", "top.py")
        init = Path("lib", "pkg", "__init__.py")
        self.assertEqual(
            found,
            [
                f"{deep}:2: helper is not in the standard library of Python {version}",
                f"{deep}:3: requests is not in the standard library of Python {version}",
                f"{deep}:4: example is not in the standard library of Python {version}",
                f"{init}:1: yaml is not in the standard library of Python {version}",
                f"{top}:3: deep_helper is not in the standard library of Python {version}",
                f"{top}:4: data is not in the standard library of Python {version}",
                f"{top}:5: vendor is not in the standard library of Python {version}",
            ],
        )

    def test_refuses_a_call_that_imports_a_module_by_name(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp, "lib")
            folder.mkdir()
            (folder / "tool.py").write_text(
                "import builtins\n"
                "import importlib\n"
                "from importlib import import_module\n"
                'importlib.import_module("yaml")\n'
                'import_module("requests")\n'
                'x = __import__("numpy")\n'
                "def f():\n"
                '    return builtins.__import__("toml")\n'
                # Other calls on importlib, and other names, pass.
                'importlib.util.find_spec("yaml")\n'
                "importlib.reload(builtins)\n"
                "import_modules()\n",
                encoding="utf-8",
            )
            found = foreign_imports(Path(tmp), "lib")
        tool = Path("lib", "tool.py")
        hint = "loads a module this test cannot check; use an import statement"
        self.assertEqual(
            found,
            [
                f"{tool}:4: a call to import_module {hint}",
                f"{tool}:5: a call to import_module {hint}",
                f"{tool}:6: a call to __import__ {hint}",
                f"{tool}:8: a call to __import__ {hint}",
            ],
        )


if __name__ == "__main__":
    unittest.main()
