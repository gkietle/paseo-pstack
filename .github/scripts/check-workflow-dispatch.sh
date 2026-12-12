#!/usr/bin/env bash
# Fails when a workflow file in <folder> triggers on pull_request and its name
# does not match ci-*.yml, or when a ci-*.yml file or a pull_request workflow
# has no workflow_dispatch trigger. The weekly sync opens its PR with
# GITHUB_TOKEN, and such a PR starts no pull_request run. So the sync
# dispatches every ci-*.yml on its branch, and the dispatch of a workflow with
# no workflow_dispatch trigger fails.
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
  if grep -q -w -- pull_request <<<"$text"; then pr=true; else pr=false; fi
  if [[ ${file##*/} == ci-*.yml ]]; then ci=true; else ci=false; fi
  if $pr && ! $ci; then
    echo "FAIL $file: triggers on pull_request, and its name does not match ci-*.yml"
    failed=1
  fi
  if { $pr || $ci; } && ! grep -q -E -- "$dispatch" <<<"$text"; then
    echo "FAIL $file: has no workflow_dispatch trigger"
    failed=1
  fi
done

if ((failed)); then
  cat <<'MSG'
The weekly sync opens its PR with GITHUB_TOKEN, and a PR opened with GITHUB_TOKEN starts no pull_request run. So the sync dispatches every .github/workflows/ci-*.yml on the PR's branch with workflow_dispatch, and no other workflow. A pull_request workflow with another name never runs on a sync PR. The dispatch of a ci-*.yml with no workflow_dispatch trigger fails.
Name each pull_request workflow ci-<name>.yml, and give every ci-*.yml the workflow_dispatch trigger.
MSG
  exit 1
fi
echo "OK: ${#files[@]} workflow file(s) checked"
