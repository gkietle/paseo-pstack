#!/usr/bin/env bash
# Fails when a workflow file in <folder> triggers on pull_request and its name
# does not match ci-*.yml, or when a ci-*.yml file or a pull_request workflow
# has no workflow_dispatch trigger. The weekly sync opens its PR with
# GITHUB_TOKEN, and such a PR starts no pull_request run. So the sync
# dispatches every ci-*.yml on its branch, and the dispatch of a workflow with
# no workflow_dispatch trigger fails.
#
# With no YAML parser, the script reads the events from one form only. The
# top-level on: key stands alone on its line, and the keys of the block map
# below it, at its first indentation level, are the events. A file in any other
# form fails, so the script never takes a word elsewhere in the file for an
# event.
#
# Usage: check-workflow-dispatch.sh [<folder>]   (default .github/workflows)
set -euo pipefail
shopt -s nullglob

folder=${1:-.github/workflows}
files=("$folder"/*.yml "$folder"/*.yaml)

if ((${#files[@]} == 0)); then
  echo "OK: no workflow files in $folder"
  exit 0
fi

# events <file>: prints the events of the file's top-level on: block map, one
# per line. Returns 1 when on: is missing, repeated, not alone on its line, or
# has a line at the events' level that is not an event key.
events() {
  local line lead n indent=0 state=before found=0 listed=0
  while IFS= read -r line || [[ -n $line ]]; do
    if [[ $line =~ ^on: ]]; then
      found=$((found + 1))
      [[ $line =~ ^on:[[:space:]]*(#.*)?$ ]] || return 1
      state=block
      continue
    fi
    [[ $state == block ]] || continue
    # A blank line or a comment line, at any indentation.
    [[ $line =~ ^[[:space:]]*(#.*)?$ ]] && continue
    # The next top-level key ends the block.
    if [[ $line =~ ^[^[:space:]] ]]; then
      state=after
      continue
    fi
    lead=${line%%[! ]*}
    n=${#lead}
    ((indent)) || indent=$n
    if ((n < indent)); then
      return 1
    elif ((n == indent)); then
      [[ $line =~ ^\ +([a-z_]+):([[:space:]]|$) ]] || return 1
      echo "${BASH_REMATCH[1]}"
      listed=1
    fi
  done <"$1"
  ((found == 1 && listed))
}

form=0
failed=0
for file in "${files[@]}"; do
  if ! list=$(events "$file"); then
    echo "FAIL $file: the top-level on: is not a block map of events"
    form=1
    continue
  fi
  if grep -q -x pull_request <<<"$list"; then pr=true; else pr=false; fi
  if [[ ${file##*/} == ci-*.yml ]]; then ci=true; else ci=false; fi
  if $pr && ! $ci; then
    echo "FAIL $file: triggers on pull_request, and its name does not match ci-*.yml"
    failed=1
  fi
  if { $pr || $ci; } && ! grep -q -x workflow_dispatch <<<"$list"; then
    echo "FAIL $file: has no workflow_dispatch trigger"
    failed=1
  fi
done

if ((form)); then
  cat <<'MSG'
This check reads the triggers only from a top-level on: block map, with each event as a key on its own line, for example:
on:
  pull_request:
  workflow_dispatch:
Write on: in that form. The check cannot read a single event, a list or a flow map on the on: line.
MSG
fi
if ((failed)); then
  cat <<'MSG'
The weekly sync opens its PR with GITHUB_TOKEN, and a PR opened with GITHUB_TOKEN starts no pull_request run. So the sync dispatches every .github/workflows/ci-*.yml on the PR's branch with workflow_dispatch, and no other workflow. A pull_request workflow with another name never runs on a sync PR. The dispatch of a ci-*.yml with no workflow_dispatch trigger fails.
Name each pull_request workflow ci-<name>.yml, and give every ci-*.yml the workflow_dispatch trigger.
MSG
fi
if ((form || failed)); then
  exit 1
fi
echo "OK: ${#files[@]} workflow file(s) checked"
