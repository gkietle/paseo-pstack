#!/usr/bin/env bash
# Tests check-generated-html.sh on throwaway repositories with a fake
# generator. A case also fails when the check changes any file of the
# repository it runs in, .git included.
set -euo pipefail

check=$(cd "$(dirname "$0")" && pwd)/check-generated-html.sh
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# Keep the caller's repository and git settings out of the throwaway ones.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=Fake GIT_AUTHOR_EMAIL=fake@example.com
export GIT_COMMITTER_NAME=Fake GIT_COMMITTER_EMAIL=fake@example.com

failures=0
ok="ok   docs/assets/*.html match their generators, and a second run changes nothing"
hint='Edit a generator in docs/assets/, never the HTML it writes. A generator
writes only HTML files under docs/assets/. Then run
  for g in docs/assets/gen_*.py; do python3 "$g"; done
and commit the HTML it writes.'

# The fake generator writes a.html beside itself.
gen='from pathlib import Path
here = Path(__file__).resolve().parent
(here / "a.html").write_text("<p>a</p>\n")'
extra=$gen$'\n''(here.parent / "extra.html").write_text("<p>extra</p>\n")'

# repo <name> <generator> [<path> <content>]...: a fresh repository with
# <generator> as docs/assets/gen_a.py, the a.html that the fake generator
# writes, and the files given, all committed. Prints its folder.
repo() {
  local d=$tmp/$1
  mkdir -p "$d/docs/assets"
  git -C "$d" init --quiet --initial-branch=main
  printf '%s\n' "$2" >"$d/docs/assets/gen_a.py"
  printf '<p>a</p>\n' >"$d/docs/assets/a.html"
  shift 2
  while (($#)); do
    mkdir -p "$(dirname "$d/$1")"
    printf '%s\n' "$2" >"$d/$1"
    shift 2
  done
  git -C "$d" add --all
  git -C "$d" commit --quiet --message case
  echo "$d"
}

# snapshot <folder>: the type, permissions, modification time and size of
# every path in <folder>, the target of every symlink, and a checksum of
# every file.
snapshot() {
  (cd "$1" && find . -printf '%y %m %T@ %s %p -> %l\n' && find . -type f -exec cksum {} +) | sort
}

# expect <name> <exit status> <exact output> <folder>: runs the check in
# <folder>, and fails the case unless it gives that status and output and
# leaves every file in <folder> as it was.
expect() {
  local name=$1 want_status=$2 want_output=$3 dir=$4 status=0 output before passed=1
  before=$(snapshot "$dir")
  output=$(cd "$dir" && "$check" 2>&1) || status=$?
  if [[ $status != "$want_status" || $output != "$want_output" ]]; then
    echo "FAIL $name: exit $status and the output marked |, wanted exit $want_status and the output marked >"
    sed 's/^/     > /' <<<"$want_output"
    passed=0
  fi
  if [[ $(snapshot "$dir") != "$before" ]]; then
    echo "FAIL $name: the check changed the repository it ran in"
    passed=0
  fi
  if ((passed)); then echo "ok   $name"; else failures=1; fi
  sed 's/^/     | /' <<<"$output"
}

d=$(repo clean "$gen")
expect "the clean case passes" 0 "$ok" "$d"

# Python must not leave __pycache__ beside the module, as the generators
# here import diagram_style.
d=$(repo import 'from pathlib import Path
from style_a import A
(Path(__file__).resolve().parent / "a.html").write_text(A)' \
  docs/assets/style_a.py 'A = "<p>a</p>\n"' .gitignore '__pycache__/')
expect "a generator that imports a module beside it passes" 0 "$ok" "$d"

d=$(repo edits "$gen")
printf 'hand edit\n' >"$d/docs/assets/a.html"
printf '<p>untracked</p>\n' >"$d/docs/assets/b.html"
expect "an untracked HTML file and a hand edit survive a failing run" 1 "FAIL docs/assets/a.html: differs from what its generator writes (first run)
FAIL docs/assets/b.html: no generator writes it (first run)
$hint" "$d"

# .git/info/exclude and core.excludesFile are not .gitignore, so the check
# still copies what they list.
d=$(repo excludes "$gen")
printf 'docs/assets/b.html\n' >>"$d/.git/info/exclude"
printf 'docs/assets/c.html\n' >"$tmp/excludes-file"
git -C "$d" config core.excludesFile "$tmp/excludes-file"
printf '<p>b</p>\n' >"$d/docs/assets/b.html"
printf '<p>c</p>\n' >"$d/docs/assets/c.html"
expect "HTML that only .git/info/exclude or core.excludesFile ignores fails" 1 "FAIL docs/assets/b.html: no generator writes it (first run)
FAIL docs/assets/c.html: no generator writes it (first run)
$hint" "$d"

d=$(repo failing 'from pathlib import Path
(Path(__file__).resolve().parent / "a.html").write_text("partial")
raise SystemExit(3)')
expect "a failing generator leaves the tree as it was" 1 "FAIL docs/assets/gen_a.py: exit 3 (first run)" "$d"

# The generator leaves a mark outside the repository on its first run, and
# writes other HTML when it finds the mark.
export SECOND_RUN_MARK=$tmp/second-run-mark
d=$(repo second-run 'import os
from pathlib import Path
here = Path(__file__).resolve().parent
mark = Path(os.environ["SECOND_RUN_MARK"])
first = not mark.exists()
mark.touch()
(here / "a.html").write_text("<p>a</p>\n" if first else "<p>again</p>\n")')
expect "a generator that writes other HTML on its second run fails" 1 "FAIL docs/assets/a.html: differs from what its generator writes (second run)
$hint" "$d"

d=$(repo new-html "$gen"$'\n''(here / "b.html").write_text("<p>b</p>\n")')
expect "an HTML file that a generator writes and that was not there fails" 1 "FAIL docs/assets/b.html: a generator writes it, but it was not there (first run)
$hint" "$d"

# Line endings count even where .gitattributes tells git to convert them.
d=$(repo eol 'from pathlib import Path
(Path(__file__).resolve().parent / "a.html").write_bytes(b"<p>a</p>\r\n")' \
  .gitattributes 'docs/assets/*.html text eol=lf')
expect "HTML that differs only in line endings fails" 1 "FAIL docs/assets/a.html: differs from what its generator writes (first run)
$hint" "$d"

# The files a generator adds count even where .gitignore ignores them.
d=$(repo ignored "$gen"$'\n''(here / "b.html").write_text("<p>b</p>\n")'$'\n''(here.parent / "extra.html").write_text("<p>extra</p>\n")' \
  .gitignore $'docs/assets/b.html\ndocs/extra.html')
expect "files that a generator adds and .gitignore ignores fail" 1 "FAIL docs/assets/b.html: a generator writes it, but it was not there (first run)
FAIL docs/extra.html: a generator added it (first run)
$hint" "$d"

d=$(repo subfolder "$gen" docs/assets/sub/x.html '<p>x</p>')
expect "an HTML file in a subfolder of docs/assets/ that no generator writes fails" 1 "FAIL docs/assets/sub/x.html: no generator writes it (first run)
$hint" "$d"

d=$(repo extra "$extra")
expect "a generator that writes docs/extra.html fails" 1 "FAIL docs/extra.html: a generator added it (first run)
$hint" "$d"

# The snapshot shows whether a write through the symlink reached source.md.
d=$(repo symlink "$extra" docs/source.md before)
ln -s "$d/docs/source.md" "$d/docs/extra.html"
expect "a generator that writes to an absolute symlink fails and leaves its target as it was" 1 "FAIL docs/extra.html: a generator changed it (first run)
$hint" "$d"

d=$(repo extra-edit "$extra" docs/extra.html '<p>hand edit</p>')
expect "a hand edit to docs/extra.html, which a generator writes, fails" 1 "FAIL docs/extra.html: a generator changed it (first run)
$hint" "$d"

exit "$failures"
