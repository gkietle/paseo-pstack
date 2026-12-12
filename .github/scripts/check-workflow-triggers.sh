#!/usr/bin/env bash
# Fails when a workflow file in <folder> names the pull_request_target trigger.
# With no YAML parser, the script matches the plain word. That catches a map
# key, a list item, a single event and a quoted key, and a comment that names
# the trigger fails too. It misses the name written with an escape, split by a
# backslash at the end of a line, or in an encoding other than ASCII.
# check-workflow-dispatch.sh, in the same ci-workflows job, fails each of those
# files: it reads only printable ASCII, tabs and LF, and only plain event keys.
# The script reads every *.yml and *.yaml file, hidden files and upper-case
# names too, the same files as check-workflow-dispatch.sh. It skips a folder,
# and it fails when grep cannot read a file.
#
# Usage: check-workflow-triggers.sh [<folder>]   (default .github/workflows)
set -euo pipefail
shopt -s nullglob dotglob nocaseglob

folder=${1:-.github/workflows}
files=()
for file in "$folder"/*.yml "$folder"/*.yaml; do
  if [[ -f $file ]]; then
    files+=("$file")
  fi
done
trigger=pull_request_target
docs=https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows

if ((${#files[@]} == 0)); then
  echo "OK: no workflow files in $folder"
  exit 0
fi

status=0
hits=$(grep -n -F -- "$trigger" "${files[@]}" /dev/null) || status=$?
if [[ -n $hits ]]; then
  while IFS=: read -r file line _; do
    echo "FAIL $file:$line: $trigger"
  done <<<"$hits"
fi
if ((status > 1)); then
  echo "FAIL $folder: grep could not read every workflow file"
fi
if [[ -n $hits ]]; then
  cat <<MSG
No workflow may trigger on $trigger. That trigger runs in the base repository's context with write access: $docs#pull_request_target
A PR from a fork runs pull_request. In a public repository, that run gets a read-only GITHUB_TOKEN and no secrets: $docs#pull_request
Use pull_request.
MSG
fi
if [[ -n $hits ]] || ((status > 1)); then
  exit 1
fi
echo "OK: ${#files[@]} workflow file(s) checked"
