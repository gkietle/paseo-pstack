#!/usr/bin/env python3
"""Build pstack/ from upstream cursor/plugins at the pin, and check it.

pstack/ holds only skills/, in the layout an installer copies one to one to
~/.agents/skills/: each upstream skill in skills/<name>/, and every other
upstream file in the support skill skills/pstack/, at its upstream path. The
plugin manifests and automations/ are left out.

Python 3.11 or newer, standard library only. git must be on PATH.

  build             rebuild pstack/ from the pin and sync/rules.toml
  check             rebuild in a temporary folder, compare with pstack/
  lint              check the committed pstack/: adapter lines, adapter rows,
                    relative links, and the principle leaves in worker.md
  bump <sha|latest> write a new pin, then build
  summary <old> <new>
                    print the upstream change to pstack/ between two commits
  latest [--json]   print the newest upstream commit on main that touches
                    pstack/, with its committer date and subject
  export <sha> <out-dir>
                    build the port at <sha> into <out-dir>, a new folder,
                    after the checks bump runs and the lint; pstack/ and the
                    pin stay as they are

Every command that reads upstream first checks that the pin is reachable
from upstream main. Exit codes: 0 ok, 1 drift or lint failure of pstack/,
2 upstream content that the rules or the reader do not cover, or an export
whose build fails the lint, 3 git or network failure, 4 any other error,
5 pin error. The last line on stderr says what failed in one sentence, and
holds no text from git and no local path when the code is 2, 3 or 5.
"""

from __future__ import annotations

import argparse
import contextlib
import fcntl
import json
import os
import posixpath
import re
import shutil
import subprocess
import sys
import tempfile
import tomllib
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Literal, NoReturn

UPSTREAM_URL = "https://github.com/cursor/plugins"
UPSTREAM_SLUG = "cursor/plugins"
UPSTREAM_DIR = "pstack"
PORT_DIR = "pstack"
PIN_FILE = "pstack.pin"
# The tool writes the new port and the new pin in a stage folder next to them,
# then renames them into place. A stage folder's name starts with STAGE_PREFIX,
# and it holds STAGE_MARKER, which the tool writes first. A stage folder that
# is still there is left from a run that stopped, and the next build or bump
# removes it. The tool leaves anything else alone.
STAGE_PREFIX = ".pstack-sync-"
STAGE_MARKER = "stage"
STAGE_MARKER_TEXT = b"a stage folder of sync/pstack_sync.py\n"
# build and bump hold a lock on this file for their whole run, so a stage
# folder is never in use by a run while another run removes it.
LOCK_FILE = ".pstack-sync.lock"
RULES_FILE = "sync/rules.toml"
# The support skill: upstream's files that belong to no skill, the adapter,
# the skill index, and a SKILL.md the build writes. Every path below is
# relative to pstack/.
SUPPORT = "skills/pstack"
SUPPORT_SKILL = """---
name: pstack
description: Holds pstack's shared files for Paseo, which the other pstack skills read. Not a skill to run.
disable-model-invocation: true
---

# pstack

The other pstack skills link to the files in this folder. The paseo-pstack sync tool writes this file.

- [The Paseo adapter](docs/harness/paseo.md) maps the Cursor names in pstack to Paseo.
- [The skill index](skill-index.md) lists every pstack skill.
"""
# Codex's own switch for a skill that only the user starts. Codex ignores
# disable-model-invocation, so each skill that sets it gets this file too.
OPENAI_YAML = "agents/openai.yaml"
OPENAI_YAML_TEXT = b"policy:\n  allow_implicit_invocation: false\n"
# The Paseo adapter is the one file in pstack/ that a person writes.
ADAPTER = f"{SUPPORT}/docs/harness/paseo.md"
# The skill index, written by the sync tool from the ported skill folders.
INDEX = f"{SUPPORT}/skill-index.md"
# Upstream's adapters, named one by one. Their text names the Cursor terms on
# purpose, so they get no adapter line and no lint. Any other file under
# docs/harness/, an adapter upstream adds later among them, gets both.
UPSTREAM_ADAPTERS = frozenset({f"{SUPPORT}/docs/harness/claude-code.md"})
# Left out of the port: Cursor's plugin manifest and the agent-plugins.org
# manifest, since Paseo reads paseo-plugin.json at the repository root, and
# the Cursor Automations packs in automations/, which Paseo does not run. A
# pack holds SKILL.md files of its own, and Codex would list each one as a
# skill. A link to a path left out points at upstream's copy at the pin.
EXCLUDED_FOLDERS = (".cursor-plugin/", "automations/")
EXCLUDED_FILES = frozenset({"plugin.json"})
POTETO = "skills/poteto-mode"
PIN = re.compile(r"[0-9a-f]{40}")
LINK = re.compile(r"\]\(([^)\s]+)\)")

# Cursor-only names, after upstream's TERMS table in
# scripts/generate-pstack-harness-trees.mjs at the pin, plus `/pstack:` and
# the leftover terms P2 added. A use is covered when a row of the adapter
# gives the same key: the same pattern, run on the row's Cursor cell, must
# find it. A `.cursor` path takes its key from its text through path_keys(),
# so a new `.cursor/` path needs its own adapter row.
TERMS: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (key, re.compile(pattern))
    for key, pattern in (
        ("`Task`", r"`Task`|\bTask (tool|subagent|call)"),
        ("`AskQuestion`", r"AskQuestion"),
        ("todolist", r"(?i)\btodo ?list\b"),
        ("subagent_type", r"subagent_type"),
        ("generalPurpose", r"generalPurpose"),
        ("poteto-agent", r"poteto-agent"),
        ("comment-sicko", r"comment-sicko"),
        ("`readonly: true`", r"readonly: (true|false)|readonly/Ask"),
        ('`environment: "cloud"`', r'environment: "(cloud|local)"'),
        ("cloud_base_branch", r"cloud_base_branch"),
        ("`run_in_background: true`", r"run_in_background"),
        ("`resume`", r"`resume`"),
        ("`file_attachments`", r"file_attachments"),
        ("claude-", r"\bclaude-(\d|[a-z]+-(\d|\*|(low|medium|high|xhigh|max)\b))"),
        # The adapter writes these two slugs as `grok-*` and `gpt-*`.
        ("grok-", r"\bgrok-[\d*]"),
        ("gpt-", r"\bgpt-[\d*]"),
        ("gemini-", r"\bgemini-\d"),
        ("composer-", r"\bcomposer-\d"),
        ("inherit-parent", r"inherit-parent"),
        (".mdc", r"\.mdc\b"),
        (".cursor-plugin", r"\.cursor-plugin"),
        ("always-applied rule", r"always-applied rule"),
        ("agent-transcripts", r"agent-transcripts"),
        ("SendToUser", r"SendToUser"),
        ("update_state", r"update_state"),
        ("Bugbot", r"Bugbot"),
        ("Cursor Automations", r"(?i:cursor automation)|cursor\.(sh|com)/automations"),
        ("cloud agents", r"[Cc]loud [Aa]gent"),
        ("built-in PR tool", r"built-in PR tool"),
        ("/pstack:<skill>", r"/pstack:"),
    )
)
# The path contract in docs/architecture.md. A path starts at `.cursor` or
# `~/.cursor` with no letter, digit or `-` before it, and with no letter,
# digit, `_` or `-` after it, alone or after a `.`.
PATH_START = re.compile(r"(?<![^\W_])(?<!-)(~/)?\.cursor(?![\w-]|\.[\w-])")
# A run of backticks up to the next run of the same length.
CODE_SPAN = re.compile(r"(?<!`)(`+)(?!`)(.*?)(?<!`)\1(?!`)")
# Where a segment ends inside a code span, and outside one.
SEGMENT_END = {True: re.compile(r"/"), False: re.compile(r"/|[ \t]|\]\(")}
# What the last segment of a path outside a code span drops at its end.
TRAILING = re.compile(r"""[.,;:!?)\]}>"'*_`|]+$""")
# A skill named in bold or as a slash command, on a line with no link to it.
ROUTE_KEY = "Run another pstack skill"

Tree = dict[str, "Entry"]


@dataclass(frozen=True)
class Entry:
    data: bytes
    executable: bool


@dataclass(frozen=True)
class Hit:
    """A Cursor-only name on one line of a file."""
    key: str
    line: int


def path_keys(line: str) -> list[str]:
    """The key of each `.cursor` path on a line: `.cursor/<first segment>`,
    else `~/.cursor` or `.cursor`. Code spans and the text between them each
    follow their own rule of the path contract."""
    keys = []
    start = 0
    for span in CODE_SPAN.finditer(line):
        keys += keys_in_text(line[start:span.start()], code=False)
        content = span.group(2)
        # CommonMark strips one space from each side of a padded span.
        if content.startswith(" ") and content.endswith(" ") and content.strip(" "):
            content = content[1:-1]
        keys += keys_in_text(content, code=True)
        start = span.end()
    return keys + keys_in_text(line[start:], code=False)


def keys_in_text(text: str, code: bool) -> list[str]:
    keys = []
    position = 0
    while match := PATH_START.search(text, position):
        bare = "~/.cursor" if match.group(1) else ".cursor"
        position = match.end()
        if not text.startswith("/", position):
            keys.append(bare)
            continue
        end = SEGMENT_END[code].search(text, position + 1)
        stop = end.start() if end else len(text)
        segment = text[position + 1:stop]
        if not code and (not end or end.group() != "/"):
            segment = TRAILING.sub("", segment)
        keys.append(f".cursor/{segment}" if segment else bare)
        position = stop
    return keys


@dataclass(frozen=True)
class SkillEntry:
    name: str
    description: str
    user_only: bool


@dataclass(frozen=True)
class Replace:
    file: str
    find: str
    replace: str


@dataclass(frozen=True)
class Allow:
    """One Cursor term in one ported file that cannot carry the adapter line."""
    file: str
    term: str
    reason: str


@dataclass(frozen=True)
class Rules:
    adapter_line: str
    replacements: tuple[Replace, ...]
    allows: tuple[Allow, ...] = ()


class SyncError(Exception):
    """message is the last line on stderr; detail, when given, goes above it."""
    exit_code = 4

    def __init__(self, message: str, detail: str = "") -> None:
        super().__init__(message)
        self.detail = detail


class RuleError(SyncError):
    """Upstream content that the rules, the reader or the lint do not cover."""
    exit_code = 2


class FetchError(SyncError):
    exit_code = 3


class PinError(SyncError):
    exit_code = 5


CompareStatus = Literal["identical", "behind", "ahead", "diverged"]


@dataclass(frozen=True)
class Latest:
    """An upstream commit, its committer date in ISO 8601, and its subject."""
    commit: str
    date: str
    subject: str


# ---------------------------------------------------------------- inputs


def read_pin(root: Path) -> str:
    text = (root / PIN_FILE).read_text()
    pin = text.strip()
    if text != pin + "\n" or not PIN.fullmatch(pin):
        raise PinError(f"{PIN_FILE} must hold one 40-character commit and a newline")
    return pin


def require_pin(pin: str) -> str:
    if not PIN.fullmatch(pin):
        raise PinError(f"not a 40-character commit: {pin}")
    return pin


def pin_path(root: Path) -> Path:
    path = root / PIN_FILE
    if path.is_symlink():
        raise SyncError(f"{PIN_FILE} is a symbolic link")
    return path


def write_pin(root: Path, pin: str) -> None:
    path = pin_path(root)
    data = (require_pin(pin) + "\n").encode()
    stage = new_stage(root)
    try:
        write_tree(stage, {PIN_FILE: Entry(data, False)})
        os.replace(stage / PIN_FILE, path)
    finally:
        remove_stage(root, stage)


def read_rules(root: Path) -> Rules:
    raw = tomllib.loads((root / RULES_FILE).read_text())
    if not {"adapter_line", "replace"} <= set(raw) <= {"adapter_line", "replace", "allow"}:
        raise RuleError(f"{RULES_FILE} holds [adapter_line], [[replace]] and [[allow]] only")
    line = raw["adapter_line"].get("text")
    if not isinstance(line, str) or "{adapter}" not in line or "\n" in line:
        raise RuleError("[adapter_line] text is one line with {adapter} in it")
    replacements = []
    for item in raw["replace"]:
        if set(item) != {"file", "find", "replace"} or not all(
            isinstance(v, str) and v for v in item.values()
        ):
            raise RuleError("each [[replace]] has a non-empty file, find and replace")
        replacements.append(Replace(item["file"], item["find"], item["replace"]))
    allows = []
    for item in raw.get("allow", []):
        if set(item) != {"file", "term", "reason"} or not all(
            isinstance(v, str) and v for v in item.values()
        ):
            raise RuleError("each [[allow]] has a non-empty file, term and reason")
        if item["file"].endswith(".md"):
            raise RuleError(
                f"[[allow]] names {item['file']}, a Markdown file; it gets the adapter line"
            )
        allows.append(Allow(item["file"], item["term"], item["reason"]))
    return Rules(line, tuple(replacements), tuple(allows))


def reject_symlinks(folder: Path) -> None:
    """Fail on a symbolic link at folder or anywhere inside it, so that
    nothing reads or writes through one to a path outside folder."""
    if folder.is_symlink():
        raise SyncError(f"{folder} is a symbolic link")
    for path in folder.rglob("*"):
        if path.is_symlink():
            raise SyncError(f"symbolic link in {folder}: {path}")


def read_tree(folder: Path) -> Tree:
    reject_symlinks(folder)
    tree: Tree = {}
    for path in sorted(folder.rglob("*")):
        if path.is_file():
            rel = path.relative_to(folder).as_posix()
            tree[rel] = Entry(path.read_bytes(), os.access(path, os.X_OK))
    return tree


# ---------------------------------------------------------------- upstream


def git(*args: str, cwd: Path | None = None) -> str:
    """git's output, with any byte that is not UTF-8 escaped."""
    return git_bytes(*args, cwd=cwd).decode("utf-8", "backslashreplace")


def git_bytes(*args: str, cwd: Path | None = None) -> bytes:
    result = subprocess.run(["git", *args], cwd=cwd, capture_output=True, check=False)
    if result.returncode != 0:
        stderr = result.stderr.decode("utf-8", "backslashreplace").strip()
        subcommand = list(args)
        while subcommand[0] == "-c":
            subcommand = subcommand[2:]
        # git's text and the arguments can hold local paths, so they go above the last line.
        raise FetchError(f"git {subcommand[0]} failed with exit code {result.returncode}",
                         detail=f"git {' '.join(args)}: {stderr}")
    return result.stdout


def shown(raw: bytes) -> str:
    """A path as one line of text: bytes that are not UTF-8 and characters
    that do not print are escaped."""
    text = raw.decode("utf-8", "backslashreplace")
    return "".join(c if c.isprintable() else c.encode("unicode_escape").decode() for c in text)


def upstream_path(raw: bytes) -> str:
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        raise RuleError(
            f"upstream path {shown(raw)} is not UTF-8; the port takes UTF-8 paths only"
        ) from None


class Upstream:
    """A partial clone of the upstream repository: commits and trees, and
    blobs only for the checked-out pstack/ folder."""

    def __init__(self, url: str, work: Path) -> None:
        self.url = url
        self.repo = work / "upstream"
        git("clone", "--quiet", "--filter=blob:none", "--no-checkout", "--sparse",
            url, str(self.repo))
        git("sparse-checkout", "set", UPSTREAM_DIR, cwd=self.repo)

    def latest(self) -> Latest:
        """The newest commit on main that touches pstack/."""
        line = git("log", "-1", "--format=%H%x00%cI%x00%s", "origin/main", "--", UPSTREAM_DIR,
                   cwd=self.repo).strip()
        commit, date, subject = line.split("\0") if line else ("", "", "")
        return Latest(require_pin(commit), date, subject)

    def compare(self, pin: str) -> CompareStatus:
        """Status of main...pin in GitHub's compare terms, from local history."""
        main = git("rev-parse", "origin/main", cwd=self.repo).strip()
        if pin == main:
            return "identical"
        if self._is_ancestor(pin, main):
            return "behind"
        if self._is_ancestor(main, pin):
            return "ahead"
        return "diverged"

    def _is_ancestor(self, older: str, newer: str) -> bool:
        return subprocess.run(
            ["git", "merge-base", "--is-ancestor", older, newer], cwd=self.repo,
            capture_output=True, check=False,
        ).returncode == 0

    def tree(self, commit: str) -> Tree:
        # Read the paths before the checkout writes them, so that a path the
        # port refuses fails here with its own message.
        modes = {}
        listing = git_bytes("ls-tree", "-r", "-z", commit, "--", UPSTREAM_DIR, cwd=self.repo)
        for line in listing.split(b"\0")[:-1]:
            meta, raw = line.split(b"\t", 1)
            path = upstream_path(raw)
            mode, kind, _ = meta.decode("ascii").split()
            if kind != "blob" or mode not in ("100644", "100755"):
                raise RuleError(f"upstream {shown(raw)} is a {kind} with mode {mode}")
            modes[path.removeprefix(UPSTREAM_DIR + "/")] = mode == "100755"
        git("-c", "advice.detachedHead=false", "checkout", "--quiet", commit, cwd=self.repo)
        tree = {
            rel: Entry((self.repo / UPSTREAM_DIR / rel).read_bytes(), executable)
            for rel, executable in sorted(modes.items())
        }
        return tree

    def summary(self, old: str, new: str) -> str:
        log = git("log", "--format=- %h %s", f"{old}..{new}", "--", UPSTREAM_DIR,
                  cwd=self.repo).strip()
        names = git("diff", "--name-status", old, new, "--", UPSTREAM_DIR,
                    cwd=self.repo).strip()
        return (
            f"Upstream `{UPSTREAM_DIR}/` from {old} to {new}. In this repository, upstream "
            f"`{UPSTREAM_DIR}/skills/<name>/<path>` is `{PORT_DIR}/skills/<name>/<path>`, and "
            f"any other upstream `{UPSTREAM_DIR}/<path>` is `{PORT_DIR}/{SUPPORT}/<path>`. "
            f"The port leaves out `{UPSTREAM_DIR}/automations/` and the plugin manifests.\n\n"
            f"Commits:\n\n{log or '- none'}\n\n"
            f"Files:\n\n```text\n{names or 'none'}\n```\n"
        )


def github_compare(pin: str) -> CompareStatus:
    """GitHub's compare of upstream main...pin. No login needed; GITHUB_TOKEN,
    when set, raises the rate limit."""
    url = f"https://api.github.com/repos/{UPSTREAM_SLUG}/compare/main...{pin}?per_page=1"
    request = urllib.request.Request(url, headers={"Accept": "application/vnd.github+json"})
    token = os.environ.get("GITHUB_TOKEN")
    if token:
        request.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            status = json.load(response).get("status")
    except urllib.error.HTTPError as error:
        # 404 is a commit GitHub does not have; any other code says nothing about the pin.
        if error.code == 404:
            raise PinError(f"upstream has no commit {pin}") from error
        raise FetchError(f"GitHub's compare endpoint answered HTTP {error.code}") from error
    except (OSError, ValueError) as error:
        # The connection failed or timed out, or the answer was not JSON.
        raise FetchError("GitHub's compare endpoint gave no answer", detail=str(error)) from error
    if status not in ("identical", "behind", "ahead", "diverged"):
        raise FetchError(f"GitHub compare main...{pin} gave no status")
    return status


def check_pin(pin: str, compare: Callable[[str], CompareStatus]) -> None:
    status = compare(pin)
    if status not in ("behind", "identical"):
        raise PinError(
            f"pin {pin} is not reachable from upstream main: compare gave {status!r}"
        )


def pin_compare(upstream: Upstream) -> Callable[[str], CompareStatus]:
    """GitHub's compare endpoint for the real upstream; local history for a
    test repository, with the same statuses."""
    return github_compare if upstream.url == UPSTREAM_URL else upstream.compare


# ---------------------------------------------------------------- build


def skill_of(path: str) -> str | None:
    parts = path.split("/")
    return parts[1] if len(parts) > 2 and parts[0] == "skills" else None


def place(path: str, folder: bool = False) -> str:
    """Where an upstream file, or with folder an upstream folder, lands in
    the port. skills/ and each skill's folder keep their paths; every other
    path moves into the support skill."""
    if path.split("/")[0] == "skills" and (folder or path.count("/") > 1):
        return path
    return SUPPORT if path == "." else f"{SUPPORT}/{path}"


def ported(path: str) -> bool:
    return not path.startswith(EXCLUDED_FOLDERS) and path not in EXCLUDED_FILES


def link_targets(paths: frozenset[str], pin: str) -> dict[str, str]:
    """Where a link to each upstream file and folder goes: its place in the
    port, or upstream's copy at the pin for a path the port leaves out."""
    targets = {".": place(".", folder=True)}
    for path in paths:
        parts = path.split("/")
        for end in range(1, len(parts) + 1):
            sub, folder = "/".join(parts[:end]), end < len(parts)
            if ported(sub + "/" if folder else sub):
                targets[sub] = place(sub, folder)
            else:
                kind = "tree" if folder else "blob"
                targets[sub] = f"{UPSTREAM_URL}/{kind}/{pin}/{UPSTREAM_DIR}/{sub}"
    return targets


def relink(text: str, source: str, targets: dict[str, str]) -> str:
    """The Markdown text of the upstream file source, with each relative
    link pointed where link_targets() says its target went. A link keeps its
    text when the move leaves it right, and a link to a path upstream lacks
    stays for the lint to report."""
    here, there = posixpath.dirname(source) or ".", posixpath.dirname(place(source)) or "."

    def moved(match: re.Match[str]) -> str:
        href = match.group(1)
        target = re.split(r"[#?]", href, maxsplit=1)[0]
        if not target or re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I):
            return match.group(0)
        resolved = posixpath.normpath(posixpath.join(here, target))
        new = targets.get(resolved)
        if new is None:
            return match.group(0)
        if new.startswith(UPSTREAM_URL):
            return f"]({new}{href[len(target):]})"
        link = posixpath.relpath(new, there)
        if link == posixpath.relpath(resolved, here):
            return match.group(0)
        slash = "/" if target.endswith("/") else ""
        return f"]({link}{slash}{href[len(target):]})"

    return LINK.sub(moved, text)


def terms_in(path: str, text: str, skills: frozenset[str]) -> list[Hit]:
    """Each Cursor-only name that a file of the port uses, with its line,
    once per key and line."""
    others = sorted(skills - {skill_of(path)})
    names = "|".join(map(re.escape, others))
    route = (re.compile(rf"the \*\*(?P<bold>{names})\*\* skill|`/(?P<command>{names})`")
             if others else None)
    hits: dict[Hit, None] = {}
    for number, line in enumerate(text.split("\n"), start=1):
        for key, pattern in TERMS:
            for match in pattern.finditer(line):
                hits[Hit(key, number)] = None
        for key in path_keys(line):
            hits[Hit(key, number)] = None
        for match in route.finditer(line) if route else ():
            name = match.group("bold") or match.group("command")
            if f"(../{name}/" not in line:
                hits[Hit(ROUTE_KEY, number)] = None
    return list(hits)


def skills_in(tree: Tree) -> frozenset[str]:
    """The upstream skills in a port: each skill folder but the support skill."""
    return frozenset(
        path.split("/")[1] for path in tree
        if path.startswith("skills/") and path.count("/") == 2 and path.endswith("/SKILL.md")
        and path != f"{SUPPORT}/SKILL.md"
    )


def needs_adapter(path: str) -> bool:
    return path.endswith(".md") and path != ADAPTER and path not in UPSTREAM_ADAPTERS


def adapter_line_for(path: str, template: str) -> str:
    link = posixpath.relpath(ADAPTER, posixpath.dirname(path) or ".")
    return template.replace("{adapter}", link)


H1 = re.compile(r"^(# .*)\n+", re.M)
FRONT_MATTER = re.compile(r"\A---\n.*?\n---\n", re.S)


def insert_line(text: str, line: str) -> str:
    """After the first H1, else after the front matter, else at the top."""
    if H1.search(text):
        return H1.sub(lambda m: f"{m.group(1)}\n\n{line}\n\n", text, count=1)
    front = FRONT_MATTER.match(text)
    if front:
        return f"{front.group(0)}\n{line}\n\n{text[front.end():].lstrip(chr(10))}"
    return f"{line}\n\n{text}"


def decode(path: str, data: bytes) -> str:
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError as error:
        raise RuleError(f"{path} is not UTF-8") from error


# The reader accepts the front matter forms that the 60 skills at the pin use,
# and no other. It reads each one as PyYAML does. Anything else fails the
# build with the file, the line and the form, so a new upstream form fails the
# sync PR's CI instead of writing a wrong entry. The check order decides which
# message a file gets.
KEY_LINE = re.compile(r"([A-Za-z0-9_-]+):(?: (.*))?")
KEY_NAME = re.compile(r"[A-Za-z][A-Za-z0-9_-]*")
# One line in double quotes, with \" as its only escape.
DOUBLE_QUOTED = re.compile(r'"((?:[^"\\]|\\")*)"')
# One plain line: starts with a letter and holds a space, so YAML cannot read
# it as a bool, null, number or date. A ": " or " #" would end it.
PLAIN = re.compile(r"[A-Za-z](?!.*: )(?!.*[ \t]#)[^\t]* [^\t]*(?<!:)")
FOLDED = ">-"
FOLDED_LINE = re.compile(r"( +)\S.*")
# A plain value that starts with one of these is not plain text in YAML.
INDICATORS = "-?:,[]{}#&*!%@`"
# The index reads no other key, but its value must still be YAML that parses:
# one plain word, or a flow list of double-quoted strings.
OTHER_VALUE = re.compile(r'[A-Za-z][\w-]*|\[("(?:[^"\\]|\\")*"(, "(?:[^"\\]|\\")*")*)?\]')


def front_matter_error(path: str, number: int, cause: str) -> RuleError:
    return RuleError(f"{path}:{number}: front matter: {cause}")


def description_text(path: str, number: int, value: str) -> str:
    """A one-line description value, read as PyYAML reads it."""
    first = value[:1]
    if first == '"':
        quoted = DOUBLE_QUOTED.fullmatch(value.rstrip(" "))
        if not quoted:
            raise front_matter_error(
                path, number, 'description in double quotes must be one line with \\" as its '
                "only escape and nothing after the closing quote",
            )
        return quoted.group(1).replace('\\"', '"')
    if first in (">", "|"):
        raise front_matter_error(
            path, number, f"description block header {value.rstrip(' ')}; only >- is accepted"
        )
    if first == "'":
        raise front_matter_error(
            path, number, "description in single quotes; the reader takes double quotes only"
        )
    if first in INDICATORS:
        raise front_matter_error(
            path, number, f"description starts with the YAML indicator {first}"
        )
    if not PLAIN.fullmatch(value.rstrip(" ")):
        raise front_matter_error(
            path, number, 'description plain value must start with a letter, hold a space, '
            'and have no ": ", no " #" and no ":" at its end',
        )
    return value


def read_front_matter(path: str, text: str) -> tuple[str, bool]:
    """The description folded to one line, and whether the skill is user only.
    The name must be the skill's folder name, since Skillsly toggles a skill
    by its name. Line 1 is the opening `---` line."""
    if text.startswith("\ufeff"):
        raise front_matter_error(path, 1, "the file starts with a byte order mark")
    lines = text.split("\n")
    fences = ("---", "---\r")
    if lines[0] not in fences:
        raise front_matter_error(path, 1, "the file does not start with a --- line")
    # A closing line needs a newline after it, so it is never the last item.
    closing = next((i for i in range(1, len(lines) - 1) if lines[i] in fences), None)
    if closing is None:
        raise front_matter_error(path, 1, "no closing --- line")
    for index in range(closing + 1):
        if lines[index].endswith("\r"):
            raise front_matter_error(
                path, index + 1, "CRLF line ending; the reader takes LF line endings only"
            )
    seen: set[str] = set()
    description: str | None = None
    description_number = 1
    block: list[tuple[int, str]] | None = None
    in_block = False
    user_only = False
    for index in range(1, closing):
        number, line = index + 1, lines[index]
        # A line of spaces only is a blank line to PyYAML. In a >- block it
        # waits for the block's end, which tells it from an empty block.
        if not line.strip(" ") and not (in_block and line):
            raise front_matter_error(path, number, "blank line")
        unprintable = next((char for char in line if not char.isprintable()), None)
        if unprintable:
            raise front_matter_error(
                path, number, f"unprintable character U+{ord(unprintable):04X}"
            )
        if in_block and line.startswith(" "):
            block.append((number, line))
            continue
        in_block = False
        if line.lstrip(" ").startswith("#"):
            raise front_matter_error(path, number, "comment line")
        if line.startswith(" "):
            raise front_matter_error(
                path, number, "indented line; only a >- description continues on the next line"
            )
        match = KEY_LINE.fullmatch(line)
        if not match:
            raise front_matter_error(path, number, "not a key: value line")
        key, value = match.group(1), match.group(2) or ""
        bare = value.rstrip(" ")
        if not KEY_NAME.fullmatch(key):
            raise front_matter_error(path, number, f"key {key} does not start with a letter")
        if not value.strip(" "):
            raise front_matter_error(path, number, f"{key} has no value on its line")
        if value.startswith(" "):
            raise front_matter_error(
                path, number, f"{key} has more than one space after its colon"
            )
        if key in seen:
            raise front_matter_error(path, number, f"{key} appears twice")
        seen.add(key)
        if key == "disable-model-invocation":
            if bare != "true":
                raise front_matter_error(
                    path, number, f"disable-model-invocation is {bare}; it must be true or absent"
                )
            user_only = True
        elif key == "description":
            description_number = number
            if bare == FOLDED:
                block, in_block = [], True
            else:
                description = description_text(path, number, value)
        elif key == "name" and bare != posixpath.basename(posixpath.dirname(path)):
            raise front_matter_error(
                path, number,
                f"name is {bare}; it must be {posixpath.basename(posixpath.dirname(path))}, "
                "the name of its folder",
            )
        elif not OTHER_VALUE.fullmatch(bare):
            raise front_matter_error(
                path, number, f"{key} is not one plain word or a flow list of double-quoted strings"
            )
        plain = key == "description" and bare != FOLDED and not bare.startswith('"')
        if bare != value and not plain:
            raise front_matter_error(
                path, number,
                f"{key} value ends with a space; only a plain description may end with spaces",
            )
    if "description" not in seen:
        raise front_matter_error(path, 1, "no description")
    if "name" not in seen:
        raise front_matter_error(path, 1, "no name")
    if block is not None:
        if not block:
            raise front_matter_error(path, description_number, "description >- block has no lines")
        texts = [line for _, line in block if line.strip(" ")]
        if texts:
            indent = FOLDED_LINE.fullmatch(texts[0]).group(1)
            for number, line in block:
                if not line.strip(" "):
                    raise front_matter_error(path, number, "blank line")
                if FOLDED_LINE.fullmatch(line).group(1) != indent:
                    raise front_matter_error(
                        path, number, "description >- block lines do not share one indentation"
                    )
        description = " ".join(texts)
    description = " ".join(description.split())
    if not description:
        raise front_matter_error(path, description_number, "description is empty")
    return description, user_only


def skill_entries(texts: dict[str, str], skills: frozenset[str]) -> list[SkillEntry]:
    entries = []
    for name in sorted(skills):
        path = f"skills/{name}/SKILL.md"
        description, user_only = read_front_matter(path, texts[path])
        entries.append(SkillEntry(name=name, description=description, user_only=user_only))
    return entries


def render_index(entries: list[SkillEntry]) -> str:
    lines = [
        "# pstack skills",
        "",
        "The sync tool writes this file from the skill folders of the port. Each path is "
        "relative to the folder of this file. To run a skill, read its SKILL.md in full and "
        "follow it.",
        "",
        'A skill marked "user only" sets `disable-model-invocation: true`. Start it only when '
        "the user asks for it, by name or with `/paseo-pstack <skill>`. You may start any "
        "other skill when its description fits the task.",
        "",
    ]
    for entry in entries:
        flag = ", user only" if entry.user_only else ""
        link = posixpath.relpath(f"skills/{entry.name}/SKILL.md", posixpath.dirname(INDEX))
        lines.append(f"- [{entry.name}]({link}){flag}: {entry.description}")
    return "\n".join(lines) + "\n"


def build(upstream: Tree, rules: Rules, adapter: bytes, pin: str) -> Tree:
    """The port: upstream minus what EXCLUDED_* names, each file at its place
    in the install layout with its links moved, the rules applied, plus the
    adapter, the skill index, the support skill and the openai.yaml files."""
    kept = {path: entry for path, entry in upstream.items() if ported(path)}
    if any(path.startswith(f"{SUPPORT}/") for path in kept):
        raise RuleError(f"upstream now has {SUPPORT}/; the support skill takes that folder")
    port = {place(path): entry for path, entry in kept.items()}
    nested = sorted(
        path for path in port if path.endswith("/SKILL.md") and path.count("/") > 2
    )
    if nested:
        raise RuleError(
            f"upstream now has {nested[0]}, a SKILL.md below the top folder of a skill; "
            "Codex would list it as a skill of its own"
        )
    targets = link_targets(frozenset(upstream), pin)
    texts = {
        place(path): relink(decode(path, entry.data), path, targets)
        for path, entry in kept.items() if path.endswith(".md")
    }
    skills = skills_in(port)
    for rule in rules.replacements:
        if rule.file not in texts:
            raise RuleError(f"[[replace]] names {rule.file}, which the port does not have")
        count = texts[rule.file].count(rule.find)
        if count != 1:
            raise RuleError(f"[[replace]] in {rule.file}: find occurs {count} times, not once")
        texts[rule.file] = texts[rule.file].replace(rule.find, rule.replace)
    texts[f"{SUPPORT}/SKILL.md"] = SUPPORT_SKILL
    switches = {
        posixpath.join(posixpath.dirname(path), OPENAI_YAML) for path, text in texts.items()
        if path.endswith("/SKILL.md") and read_front_matter(path, text)[1]
    }
    taken = sorted(({ADAPTER, INDEX, f"{SUPPORT}/SKILL.md"} | switches) & port.keys())
    if taken:
        raise RuleError(f"upstream now has {taken[0]}; it would replace a file the build writes")
    texts[INDEX] = render_index(skill_entries(texts, skills))
    tagged = sorted(
        path for path, text in texts.items()
        if needs_adapter(path) and terms_in(path, text, skills)
    )
    if not tagged:
        raise RuleError("[adapter_line] matches no upstream file")
    for path in tagged:
        texts[path] = insert_line(texts[path], adapter_line_for(path, rules.adapter_line))
    for path, text in texts.items():
        if path not in port or text.encode() != port[path].data:
            port[path] = Entry(text.encode(), path in port and port[path].executable)
    port[ADAPTER] = Entry(adapter, False)
    port |= {path: Entry(OPENAI_YAML_TEXT, False) for path in switches}
    return dict(sorted(port.items()))


# ---------------------------------------------------------------- write, compare


FOLDER_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW


def open_folder(top: int, parts: list[str], create: bool) -> int:
    """A descriptor of the folder top/parts. No part may be a symbolic link."""
    fd = os.dup(top)
    for part in parts:
        if create:
            with contextlib.suppress(FileExistsError):
                os.mkdir(part, 0o755, dir_fd=fd)
        try:
            child = os.open(part, FOLDER_FLAGS, dir_fd=fd)
        finally:
            os.close(fd)
        fd = child
    return fd


def write_tree(folder: Path, tree: Tree) -> None:
    """Write tree into folder, which the tool made. Each file is created new
    and no folder or file is opened through a symbolic link, so a link
    planted in folder makes the write fail instead of leaving folder."""
    top = os.open(folder, FOLDER_FLAGS)
    try:
        for rel, entry in tree.items():
            *parts, name = rel.split("/")
            parent = open_folder(top, parts, create=True)
            try:
                fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                             0o600, dir_fd=parent)
            finally:
                os.close(parent)
            with os.fdopen(fd, "wb") as file:
                file.write(entry.data)
                os.fchmod(file.fileno(), 0o755 if entry.executable else 0o644)
    finally:
        os.close(top)


def read_file(folder: Path, rel: str) -> bytes:
    """folder/rel, read without following a symbolic link."""
    *parts, name = rel.split("/")
    top = os.open(folder, FOLDER_FLAGS)
    try:
        parent = open_folder(top, parts, create=False)
    finally:
        os.close(top)
    try:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW, dir_fd=parent)
    finally:
        os.close(parent)
    with os.fdopen(fd, "rb") as file:
        return file.read()


def new_stage(root: Path) -> Path:
    stage = Path(tempfile.mkdtemp(prefix=STAGE_PREFIX, dir=root))
    write_tree(stage, {STAGE_MARKER: Entry(STAGE_MARKER_TEXT, False)})
    return stage


def remove_stage(root: Path, stage: Path) -> None:
    """Remove a stage folder. When a run stopped between moving pstack/ aside
    and moving the new one in, move pstack/ back first. When pstack/ exists
    again by then, remove neither and fail."""
    live, old = root / PORT_DIR, stage / "old"
    moved_aside = old.is_dir() and not old.is_symlink()
    if moved_aside and (stage / PORT_DIR).exists():
        if live.exists() or live.is_symlink():
            raise SyncError(
                f"both {live} and {old} exist: a build or bump stopped after it moved "
                f"{PORT_DIR}/ aside to {old}. Keep the one you want at {live}, "
                f"then remove {stage}"
            )
        old.rename(live)
    shutil.rmtree(stage)


def recover(root: Path) -> None:
    """Remove the stage folders that a build or bump that stopped left in
    root. Leave every other name alone."""
    for stray in sorted(root.glob(STAGE_PREFIX + "*")):
        if not stray.is_dir() or stray.is_symlink():
            continue
        marker = stray / STAGE_MARKER
        if marker.is_file() and not marker.is_symlink() \
                and marker.read_bytes() == STAGE_MARKER_TEXT:
            remove_stage(root, stray)
        elif not any(stray.iterdir()):
            # Made by mkdtemp in a run that stopped before it wrote the marker.
            stray.rmdir()


def write_port(root: Path, tree: Tree) -> None:
    """Make pstack/ hold exactly tree, with the adapter that pstack/ holds
    right before the swap. The tree goes into a new folder next to pstack/,
    which then takes the place of pstack/, so a write that fails leaves
    pstack/ as it was."""
    live = root / PORT_DIR
    stage = new_stage(root)
    new = stage / PORT_DIR
    try:
        new.mkdir()
        new.chmod(0o755)
        write_tree(new, {rel: entry for rel, entry in tree.items() if rel != ADAPTER})
        # The adapter is a person's file, so take the copy they last saved.
        write_tree(new, {ADAPTER: Entry(read_file(live, ADAPTER), False)})
        live.rename(stage / "old")
        new.rename(live)
    except OSError as error:
        raise SyncError(f"could not write the new {PORT_DIR}/: {error}") from error
    finally:
        remove_stage(root, stage)


def differences(expected: Tree, actual: Tree) -> list[str]:
    lines = []
    for path in sorted(expected.keys() | actual.keys()):
        if path not in actual:
            lines.append(f"missing  {path}")
        elif path not in expected:
            lines.append(f"extra    {path}")
        elif expected[path].data != actual[path].data:
            lines.append(f"differs  {path}")
        elif expected[path].executable != actual[path].executable:
            lines.append(f"mode     {path}")
    return lines


# ---------------------------------------------------------------- lint


def adapter_keys(adapter: str) -> frozenset[str]:
    """The keys that the adapter maps: those that terms_in() finds in the
    Cursor cell, the first column, of each table row. Headings, intro text
    and the Paseo column never count."""
    keys: set[str] = set()
    for line in adapter.split("\n"):
        if not line.startswith("|"):
            continue
        cell = line.split("|")[1].strip()
        keys.update(hit.key for hit in terms_in(ADAPTER, cell, frozenset()))
        if cell.startswith(ROUTE_KEY):
            keys.add(ROUTE_KEY)
    return frozenset(keys)


def lint(port: Tree, rules: Rules) -> list[str]:
    """Problems in a committed port. Reads only the port and the rules."""
    problems = []
    if ADAPTER not in port:
        return [f"{ADAPTER} is missing"]
    mapped = adapter_keys(decode(ADAPTER, port[ADAPTER].data))
    allowed = {(allow.file, allow.term) for allow in rules.allows}
    used: set[tuple[str, str]] = set()
    skills = skills_in(port)
    for path, entry in sorted(port.items()):
        if not path.endswith(".md"):
            # Not Markdown, so no adapter line: each term needs an [[allow]].
            text = entry.data.decode("utf-8", errors="replace")
            for hit in terms_in(path, text, skills):
                if (path, hit.key) in allowed:
                    used.add((path, hit.key))
                else:
                    problems.append(
                        f"{path}:{hit.line}: {hit.key}: the file is not Markdown, so it cannot "
                        f"carry the adapter line; add an [[allow]] rule to {RULES_FILE}"
                    )
            continue
        text = decode(path, entry.data)
        problems.extend(broken_links(path, text, port))
        if not needs_adapter(path):
            continue
        line = adapter_line_for(path, rules.adapter_line)
        # Removing the line leaves its newline, so line numbers stay those of the file.
        for hit in terms_in(path, text.replace(line, ""), skills):
            if line not in text:
                problems.append(f"{path}:{hit.line}: {hit.key}: the file lacks the adapter line")
            if hit.key not in mapped:
                problems.append(f"{path}:{hit.line}: {hit.key}: {ADAPTER} has no row for it")
    for file, term in sorted(allowed - used):
        problems.append(f"{RULES_FILE}: [[allow]] for {term} in {file} matches nothing in the port")
    problems.extend(leaf_problems(port))
    return problems


def broken_links(path: str, text: str, port: Tree) -> list[str]:
    problems = []
    for href in LINK.findall(text):
        target = re.sub(r"[#?].*", "", href)
        if not target or re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I):
            continue
        resolved = posixpath.normpath(posixpath.join(posixpath.dirname(path), target))
        if resolved.startswith("..") or not (
            resolved in port or any(p.startswith(resolved + "/") for p in port)
        ):
            problems.append(f"{path} links {href}, which is not in the port")
    return problems


def leaf_problems(port: Tree) -> list[str]:
    """worker.md must name every principle leaf by a path that resolves from
    its own folder, and no other."""
    worker = f"{POTETO}/worker.md"
    if worker not in port:
        return [f"{worker} is missing"]
    text = decode(worker, port[worker].data)
    named = set(re.findall(r"\]\(\.\./(principle-[a-z0-9-]+)/SKILL\.md\)", text))
    leaves = {s for s in skills_in(port) if s.startswith("principle-")}
    problems = [f"{worker} names ../{n}/SKILL.md, which is not in the port"
                for n in sorted(named - leaves)]
    problems += [f"{worker} does not name the principle leaf {n}" for n in sorted(leaves - named)]
    if not leaves:
        problems.append("the port has no principle leaves")
    return problems


# ---------------------------------------------------------------- commands


def read_adapter(root: Path) -> bytes:
    reject_symlinks(root / PORT_DIR)
    return (root / PORT_DIR / ADAPTER).read_bytes()


def built_port(root: Path, upstream_url: str, work: Path, pin: str | None = None) -> Tree:
    pin = pin or read_pin(root)
    rules = read_rules(root)
    adapter = read_adapter(root)
    upstream = Upstream(upstream_url, work)
    check_pin(pin, pin_compare(upstream))
    return build(upstream.tree(pin), rules, adapter, pin)


@contextlib.contextmanager
def one_run(root: Path):
    """Hold the lock on LOCK_FILE, or fail at once when another run holds it."""
    fd = os.open(root / LOCK_FILE, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o644)
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SyncError("another build or bump is running in this checkout") from None
        yield
    finally:
        os.close(fd)


def cmd_build(root: Path, url: str) -> int:
    with one_run(root):
        return locked_build(root, url)


def locked_build(root: Path, url: str) -> int:
    recover(root)
    with tempfile.TemporaryDirectory() as work:
        port = built_port(root, url, Path(work))
    write_port(root, port)
    print(f"built {PORT_DIR}/: {len(port)} files at {read_pin(root)}")
    return 0


def cmd_check(root: Path, url: str) -> int:
    with tempfile.TemporaryDirectory() as work:
        expected = built_port(root, url, Path(work))
    diff = differences(expected, read_tree(root / PORT_DIR))
    for line in diff:
        print(line)
    if diff:
        print(f"{PORT_DIR}/ differs from a fresh build at the pin: {len(diff)} paths. "
              "Run the build; never edit a ported file by hand.")
        return 1
    print(f"{PORT_DIR}/ matches a fresh build at {read_pin(root)}: {len(expected)} files")
    return 0


def cmd_lint(root: Path) -> int:
    problems = lint(read_tree(root / PORT_DIR), read_rules(root))
    for problem in problems:
        print(f"FAIL {problem}")
    if problems:
        return 1
    print(f"{PORT_DIR}/ passes the lint: adapter lines and rows, relative links, principle leaves")
    return 0


def cmd_bump(root: Path, url: str, target: str) -> int:
    with one_run(root):
        return locked_bump(root, url, target)


def locked_bump(root: Path, url: str, target: str) -> int:
    # Every check runs before the first write, so a bump that fails leaves
    # pstack/ and the pin file as they were.
    if target != "latest":
        require_pin(target)
    pin_path(root)
    recover(root)
    old = read_pin(root)
    with tempfile.TemporaryDirectory() as work:
        upstream = Upstream(url, Path(work))
        pin = upstream.latest().commit if target == "latest" else target
        check_pin(pin, pin_compare(upstream))
        port = build(upstream.tree(pin), read_rules(root), read_adapter(root), pin)
    write_port(root, port)
    write_pin(root, pin)
    print(f"pin moved from {old} to {pin}" if old != pin else f"pin unchanged at {pin}")
    return 0


def cmd_summary(url: str, old: str, new: str) -> int:
    with tempfile.TemporaryDirectory() as work:
        print(Upstream(url, Path(work)).summary(old, new), end="")
    return 0


def cmd_latest(url: str, as_json: bool) -> int:
    with tempfile.TemporaryDirectory() as work:
        latest = Upstream(url, Path(work)).latest()
    if as_json:
        print(json.dumps({"commit": latest.commit, "date": latest.date, "subject": latest.subject}))
    else:
        print(f"{latest.commit} {latest.date} {latest.subject}")
    return 0


def cmd_export(root: Path, url: str, commit: str, out: Path) -> int:
    """Build the port at commit into out, a new folder, with root's rules and
    adapter. out appears whole, once every check has passed, or not at all.
    Everything else the run makes is in one stage folder next to out, which
    a run that stops leaves behind."""
    require_pin(commit)
    if out.exists() or out.is_symlink():
        raise SyncError(f"{out} exists; export writes a new folder")
    rules, adapter = read_rules(root), read_adapter(root)
    stage = Path(tempfile.mkdtemp(prefix=STAGE_PREFIX, dir=out.parent))
    try:
        upstream = Upstream(url, stage)
        check_pin(commit, pin_compare(upstream))
        port = build(upstream.tree(commit), rules, adapter, commit)
        problems = lint(port, rules)
        if problems:
            count = f" (problem 1 of {len(problems)})" if len(problems) > 1 else ""
            raise RuleError(
                f"the build at {commit} fails the lint: {problems[0]}{count}",
                detail="\n".join(f"FAIL {problem}" for problem in problems),
            )
        new = stage / PORT_DIR
        new.mkdir()
        new.chmod(0o755)
        write_tree(new, port)
        new.rename(out)
    finally:
        shutil.rmtree(stage)
    print(f"exported {len(port)} files at {commit}")
    return 0


class Parser(argparse.ArgumentParser):
    """Exits 4 on a usage error, since 2 means upstream content."""

    def error(self, message: str) -> NoReturn:
        self.print_usage(sys.stderr)
        self.exit(4, f"error: {message}\n")


def main(argv: list[str] | None = None) -> int:
    parser = Parser(description=__doc__.split("\n")[0])
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parent.parent,
                        help=argparse.SUPPRESS)
    parser.add_argument("--upstream", default=UPSTREAM_URL, help=argparse.SUPPRESS)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("build")
    sub.add_parser("check")
    sub.add_parser("lint")
    bump = sub.add_parser("bump")
    bump.add_argument("target", help="a 40-character upstream commit, or latest")
    summary = sub.add_parser("summary")
    summary.add_argument("old")
    summary.add_argument("new")
    latest = sub.add_parser("latest")
    latest.add_argument("--json", action="store_true")
    export = sub.add_parser("export")
    export.add_argument("commit", help="a 40-character upstream commit")
    export.add_argument("out_dir", type=Path, help="a folder that does not exist yet")
    args = parser.parse_args(argv)
    try:
        match args.command:
            case "build":
                return cmd_build(args.root, args.upstream)
            case "check":
                return cmd_check(args.root, args.upstream)
            case "lint":
                return cmd_lint(args.root)
            case "bump":
                return cmd_bump(args.root, args.upstream, args.target)
            case "summary":
                return cmd_summary(args.upstream, args.old, args.new)
            case "latest":
                return cmd_latest(args.upstream, args.json)
            case "export":
                return cmd_export(args.root, args.upstream, args.commit, args.out_dir)
    except SyncError as error:
        if error.detail:
            print(error.detail, file=sys.stderr)
        print(f"error: {error}", file=sys.stderr)
        return error.exit_code
    except OSError as error:
        print(f"error: {error}", file=sys.stderr)
        return 4
    return 4


if __name__ == "__main__":
    sys.exit(main())
