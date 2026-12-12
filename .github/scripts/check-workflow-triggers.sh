#!/usr/bin/env bash
# Fails when a workflow file in <folder> names the pull_request_target trigger.
# With no YAML parser, a plain word match is the one test that catches every
# form: a map key, a list item, a single event, quoted. So a comment that names
# the trigger fails too. The script reads every *.yml and *.yaml file, hidden
# files and upper-case names too, the same files as check-workflow-dispatch.sh.
#
# Usage: check-workflow-triggers.sh [<folder>]   (default .github/workflows)
set -euo pipefail
shopt -s nullglob dotglob nocaseglob

folder=${1:-.github/workflows}
files=("$folder"/*.yml "$folder"/*.yaml)
trigger=pull_request_target
docs=https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows

if ((${#files[@]} == 0)); then
  echo "OK: no workflow files in $folder"
  exit 0
fi

if hits=$(grep -n -F -- "$trigger" "${files[@]}" /dev/null); then
  while IFS=: read -r file line _; do
    echo "FAIL $file:$line: $trigger"
  done <<<"$hits"
  cat <<MSG
No workflow may trigger on $trigger. That trigger runs in the base repository's context with write access: $docs#pull_request_target
A PR from a fork runs pull_request. In a public repository, that run gets a read-only GITHUB_TOKEN and no secrets: $docs#pull_request
Use pull_request.
MSG
  exit 1
fi
echo "OK: ${#files[@]} workflow file(s) checked"
