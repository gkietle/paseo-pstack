#!/usr/bin/env bash
# Fails when a workflow file in <folder> names the pull_request trigger and
# either its name does not match ci-*.yml or it has no workflow_dispatch
# trigger. The weekly sync opens its PR with GITHUB_TOKEN, and such a PR starts
# no pull_request run, so the sync dispatches every ci-*.yml on its branch.
#
# With no YAML parser, the script cuts comments and then matches words. Any
# whole word pull_request counts, an expression such as
# github.event.pull_request too, so a doubtful file is checked. workflow_dispatch
# counts only as a map key, a list item or a word on the on: line, so a shell
# case label or an if: expression that names it does not pass a file.
#
# Usage: check-workflow-dispatch.sh [<folder>]   (default .github/workflows)
set -euo pipefail
shopt -s nullglob

folder=${1:-.github/workflows}
files=("$folder"/*.yml "$folder"/*.yaml)
q=\''"'
dispatch="^[[:space:]]*(-[[:space:]]+)?[$q]?workflow_dispatch[$q]?[[:space:]]*(:|\$)|^[$q]?on[$q]?[[:space:]]*:.*[^[:alnum:]_]workflow_dispatch([^[:alnum:]_]|\$)"

if ((${#files[@]} == 0)); then
  echo "OK: no workflow files in $folder"
  exit 0
fi

failed=0
for file in "${files[@]}"; do
  text=$(sed -E 's/(^|[[:space:]])#.*//' "$file")
  grep -q -w -- pull_request <<<"$text" || continue
  if [[ ${file##*/} != ci-*.yml ]]; then
    echo "FAIL $file: triggers on pull_request, and its name does not match ci-*.yml"
    failed=1
  fi
  if ! grep -q -E -- "$dispatch" <<<"$text"; then
    echo "FAIL $file: triggers on pull_request, and has no workflow_dispatch trigger"
    failed=1
  fi
done

if ((failed)); then
  cat <<'MSG'
The weekly sync opens its PR with GITHUB_TOKEN, and a PR opened with GITHUB_TOKEN starts no pull_request run. So the sync dispatches only .github/workflows/ci-*.yml on the PR's branch, with workflow_dispatch. A pull_request workflow outside that list never runs on a sync PR.
Name the file ci-<name>.yml and give it the workflow_dispatch trigger.
MSG
  exit 1
fi
echo "OK: ${#files[@]} workflow file(s) checked"
