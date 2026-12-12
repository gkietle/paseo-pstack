r"""Reads each tracked file outside pstack/ whose name ends in .md or
.markdown, in any case. Fails when a relative link in one points at no
tracked file, or when its #L<a> or #L<a>-L<b> fragment names lines the file
does not have: a greater than b, line 0, or a line past the file's last line.
The check skips links in code spans and fenced code blocks. It does not read
links to other sites, with a scheme such as https: or mailto:. The sync
tool's lint checks the links of the port in pstack/.

A link is an inline link or image, [text](target) or ![text](target), or a
reference definition, [label]: target. The check reads a target that starts
with / from the repository root, as GitHub does. A backslash before
punctuation makes that character text, as in Markdown, so \[a](b) is no
link and [a](b\_c.md) points at b_c.md. It does not read HTML tags.
A target counts only when git tracks it, so a file that is only in the work
tree fails. The check lists files with git ls-files and writes no file.

Usage: check-doc-links.py [<repository root>]
"""

from __future__ import annotations

import posixpath
import re
import subprocess
import sys
from pathlib import Path, PurePosixPath
from urllib.parse import unquote

# A fence line, after the quote markers and list markers of the blocks that
# hold it. A fence closes only at the quote depth where it opened.
OPENER = re.compile(
    r"((?:[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t])))*)[ \t]*(`{3,}|~{3,})(.*)"
)
CLOSER = re.compile(r"((?:[ \t]*>)*)[ \t]*(`{3,}|~{3,})\s*$")
# A run of backticks opens a code span that the next run of the same length
# closes, within one paragraph.
CODE_SPAN = re.compile(r"(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n).)*?(?<!`)\1(?!`)", re.S)
TARGET = r"(?:<([^<>\n]*)>|((?:[^\s()]|\([^\s()]*\))+))"
# In a lookahead, so a match starts at each link, also at an image in the
# text of another link. A [ after a ! starts only the image.
INLINE = re.compile(
    r"(?=(?:!|(?<!!))\[(?:[^\[\]]|\[[^\[\]]*\])*\]\(\s*" + TARGET
    + r"""(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\))"""
)
# [^note]: is a footnote, not a link. The target can start on the next line.
REFERENCE = re.compile(r"^ {0,3}\[(?!\^)[^\]]+\]:[ \t]*(?:\n[ \t]*)?" + TARGET, re.M)
# A backslash before ASCII punctuation makes that character text.
ESCAPE = re.compile(r"\\([!-/:-@\[-`{-~])")
SCHEME = re.compile(r"[A-Za-z][A-Za-z0-9+.-]*:")
LINES = re.compile(r"L(\d+)(?:-L(\d+))?")


def without_code(text: str) -> str:
    """text with fenced code blocks and code spans blanked, so line numbers
    stay the same. A fenced line becomes an empty line."""
    lines = text.split("\n")
    fence, quotes = "", 0
    for i, line in enumerate(lines):
        if not fence:
            found = OPENER.match(line)
            # The info string of a backtick fence holds no backtick, so a
            # line that starts with ```a``` starts with a code span.
            if found and not (found.group(2)[0] == "`" and "`" in found.group(3)):
                fence, quotes = found.group(2), found.group(1).count(">")
                lines[i] = ""
        else:
            found = CLOSER.match(line)
            if (
                found
                and found.group(1).count(">") == quotes
                and found.group(2)[0] == fence[0]
                and len(found.group(2)) >= len(fence)
            ):
                fence = ""
            lines[i] = ""
    return CODE_SPAN.sub(
        lambda span: re.sub(r"[^\n]", " ", span.group(0)), "\n".join(lines)
    )


def links(text: str) -> list[tuple[int, str]]:
    """Each link's line number and target as written, in the order they
    appear."""
    text = without_code(text)
    # The patterns read the text with each escape blanked, so an escaped
    # bracket starts or ends no link. The target comes from the text itself.
    masked = ESCAPE.sub("\0\0", text)
    found = []
    for pattern in (INLINE, REFERENCE):
        for match in pattern.finditer(masked):
            group = 1 if match.group(1) is not None else 2
            found.append((match.start(), text[match.start(group) : match.end(group)]))
    return [(text.count("\n", 0, start) + 1, target) for start, target in sorted(found)]


def line_count(data: bytes) -> int:
    """The number of lines GitHub shows for a file."""
    return data.count(b"\n") + (0 if data.endswith(b"\n") or not data else 1)


def main() -> int:
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.cwd()
    listed = subprocess.run(
        ["git", "-C", str(root), "ls-files", "-z"],
        capture_output=True,
        check=True,
    ).stdout.decode("utf-8")
    # A file deleted from the work tree but not from the index is not there.
    tracked = {p for p in listed.split("\0") if p and (root / p).exists()}
    folders = {str(parent) for p in tracked for parent in PurePosixPath(p).parents}
    found = []
    checked = ranges = 0
    for source in sorted(tracked):
        if not source.lower().endswith((".md", ".markdown")) or source.startswith("pstack/"):
            continue
        text = (root / source).read_text(encoding="utf-8")
        for number, target in links(text):
            if SCHEME.match(target) or target.startswith("//"):
                continue
            checked += 1
            path, _, fragment = ESCAPE.sub(r"\1", target).partition("#")
            path = unquote(path.partition("?")[0])
            if path.startswith("/"):
                name = posixpath.normpath(path.lstrip("/") or ".")
            elif path:
                name = posixpath.normpath(posixpath.join(posixpath.dirname(source), path))
            else:
                name = source
            where = f"FAIL {source}:{number}: {target}:"
            if name not in tracked and name not in folders:
                found.append(f"{where} no tracked file {name}")
                continue
            span = LINES.fullmatch(fragment)
            if not span:
                continue
            ranges += 1
            first = int(span.group(1))
            last = int(span.group(2) or first)
            if name in folders:
                found.append(f"{where} {name} is a folder, so it has no lines")
            elif first > last:
                found.append(f"{where} the range starts at line {first}, after its end at line {last}")
            elif first == 0:
                found.append(f"{where} there is no line 0; the first line is 1")
            else:
                count = line_count((root / name).read_bytes())
                if last > count:
                    found.append(f"{where} line {last} is past the last line of {name}, line {count}")
    if found:
        print("\n".join(found))
        print(
            "Point each relative link at a tracked file, and each #L fragment at"
            " lines that file has."
        )
        return 1
    print(f"ok   {checked} relative links, {ranges} of them with line ranges, none broken")
    return 0


if __name__ == "__main__":
    sys.exit(main())
