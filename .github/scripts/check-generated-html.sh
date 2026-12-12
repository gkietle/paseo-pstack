#!/usr/bin/env bash
# Fails when the HTML files under docs/assets/ are not what the generators
# docs/assets/gen_*.py write, when a second run of the generators changes
# them, or when a run adds, changes or deletes any other file, ignored or
# not. It never writes the checkout it runs in. It copies the tracked files
# and the untracked files that .gitignore does not ignore into a scratch
# folder with its own git index, and works there. In the copy, a symlink is
# a file that holds its target path. Each run deletes every HTML file under
# docs/assets/ in the copy first, so a file that no generator writes is
# missing after it.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# A tracked file can be missing from the working tree, so list what exists.
git ls-files -z --cached --others --exclude-per-directory=.gitignore |
  while IFS= read -r -d '' f; do
    if [[ -f $f || -L $f ]]; then printf '%s\0' "$f"; fi
  done >"$work/files"
mkdir "$work/copy"
tar --null --files-from="$work/files" -cf - | tar -C "$work/copy" -xf -
# A symlink in the copy could lead a generator back into the checkout, so
# each one becomes a file that holds its target, as git writes a symlink
# where core.symlinks is false.
find "$work/copy" -type l -print0 |
  while IFS= read -r -d '' l; do
    t=$(readlink "$l")
    rm "$l"
    printf '%s' "$t" >"$l"
  done

# From here on, git works on the copy only, without the caller's repository
# or settings.
unset $(git rev-parse --local-env-vars)
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
cd "$work/copy"
git init --quiet --initial-branch=main
# .git/info/attributes wins over .gitattributes, so git compares the bytes
# on disk, with no line-ending conversion or filter.
mkdir -p .git/info
echo '* -text -eol -crlf -filter -ident -working-tree-encoding' >.git/info/attributes
git update-index --add -z --stdin <"$work/files"
base=$(git write-tree)

# run <name>: deletes the HTML, reruns every generator, and compares every
# file of the copy with the files it started with.
run() {
  find docs/assets -name '*.html' ! -type d -delete
  local g out
  # With -B, Python writes no __pycache__, so each new file that git add
  # --force finds came from a generator, even one that .gitignore ignores.
  for g in docs/assets/gen_*.py; do
    python3 -E -S -B "$g" || { echo "FAIL $g: exit $? ($1 run)"; exit 1; }
  done
  git add --all --force
  out=$(
    git diff-index -z --cached --name-status --no-renames "$base" |
      while IFS= read -r -d '' status && IFS= read -r -d '' path; do
        case $status:$path in
          D:docs/assets/*.html) echo "FAIL $path: no generator writes it ($1 run)" ;;
          A:docs/assets/*.html) echo "FAIL $path: a generator writes it, but it was not there ($1 run)" ;;
          *:docs/assets/*.html) echo "FAIL $path: differs from what its generator writes ($1 run)" ;;
          A:*) echo "FAIL $path: a generator added it ($1 run)" ;;
          D:*) echo "FAIL $path: a generator deleted it ($1 run)" ;;
          *) echo "FAIL $path: a generator changed it ($1 run)" ;;
        esac
      done
  )
  if [[ -n $out ]]; then
    echo "$out"
    echo "Edit a generator in docs/assets/, never the HTML it writes. A generator"
    echo "writes only HTML files under docs/assets/. Then run"
    echo "  for g in docs/assets/gen_*.py; do python3 \"\$g\"; done"
    echo "and commit the HTML it writes."
    exit 1
  fi
}

run first
run second
echo "ok   docs/assets/*.html match their generators, and a second run changes nothing"
