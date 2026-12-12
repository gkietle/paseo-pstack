#!/usr/bin/env bash
# Tests check-workflow-dispatch.sh on the repository's workflows and on
# throwaway workflow folders.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
check=$here/check-workflow-dispatch.sh
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
reason="The weekly sync opens its PR with GITHUB_TOKEN, and a PR opened with GITHUB_TOKEN starts no pull_request run. So the sync dispatches every .github/workflows/ci-*.yml on the PR's branch with workflow_dispatch, and no other workflow. A pull_request workflow with another name never runs on a sync PR. The dispatch of a ci-*.yml with no workflow_dispatch trigger fails.
Name each pull_request workflow ci-<name>.yml, and give every ci-*.yml the workflow_dispatch trigger."
failures=0

# expect <name> <exit status> <exact output> <folder>
expect() {
  local name=$1 want_status=$2 want_output=$3 status=0 output
  output=$("$check" "$4" 2>&1) || status=$?
  if [[ $status == "$want_status" && $output == "$want_output" ]]; then
    echo "ok   $name"
  else
    echo "FAIL $name: exit $status, wanted $want_status"
    failures=1
  fi
  sed 's/^/     | /' <<<"$output"
}

# folder <name> <file> <content>: a fresh folder with one workflow file.
folder() {
  mkdir -p "$tmp/$1"
  printf '%s\n' "$3" >"$tmp/$1/$2"
  echo "$tmp/$1"
}

no_name="triggers on pull_request, and its name does not match ci-*.yml"
no_dispatch="has no workflow_dispatch trigger"

repo=$(cd "$here/../workflows" && pwd)
shopt -s nullglob
repo_files=("$repo"/*.yml "$repo"/*.yaml)
shopt -u nullglob
expect "the repository's workflows pass" 0 "OK: ${#repo_files[@]} workflow file(s) checked" "$repo"

mkdir "$tmp/empty"
expect "an empty folder passes" 0 "OK: no workflow files in $tmp/empty" "$tmp/empty"

d=$(folder key ci-a.yml $'on:\n  pull_request:\n  workflow_dispatch:\n    inputs: {}')
expect "ci-*.yml with both map keys passes" 0 "OK: 1 workflow file(s) checked" "$d"

d=$(folder flow ci-a.yml "on: [pull_request, workflow_dispatch]")
expect "ci-*.yml with both in a flow list passes" 0 "OK: 1 workflow file(s) checked" "$d"

d=$(folder list ci-a.yml $'on:\n  - pull_request\n  - "workflow_dispatch" # by hand')
expect "ci-*.yml with both in a block list passes" 0 "OK: 1 workflow file(s) checked" "$d"

d=$(folder manual ci-a.yml "on: workflow_dispatch")
expect "a ci-*.yml with workflow_dispatch and no pull_request passes" 0 "OK: 1 workflow file(s) checked" "$d"

d=$(folder other weekly.yml $'# not on pull_request\non:\n  schedule:\n    - cron: "0 0 * * 1"\n  pull_request_target:')
expect "a file that names pull_request only in a comment or in a longer word passes" 0 "OK: 1 workflow file(s) checked" "$d"

d=$(folder name release.yml $'on:\n  pull_request:\n  workflow_dispatch:')
expect "a pull_request workflow not named ci-*.yml fails" 1 "FAIL $d/release.yml: $no_name
$reason" "$d"

d=$(folder yaml ci-a.yaml $'on:\n  pull_request:\n  workflow_dispatch:')
expect "a ci-*.yaml file fails the name rule" 1 "FAIL $d/ci-a.yaml: $no_name
$reason" "$d"

d=$(folder dispatch ci-a.yml $'on:\n  pull_request:\n  push:')
expect "a ci-*.yml without workflow_dispatch fails" 1 "FAIL $d/ci-a.yml: $no_dispatch
$reason" "$d"

d=$(folder push ci-release.yml $'on:\n  push:\n    branches: [main]')
expect "a ci-*.yml that triggers on push only fails" 1 "FAIL $d/ci-release.yml: $no_dispatch
$reason" "$d"

d=$(folder single ci-a.yml "on: pull_request")
expect "a single pull_request event fails" 1 "FAIL $d/ci-a.yml: $no_dispatch
$reason" "$d"

d=$(folder comment ci-a.yml $'# workflow_dispatch:\non: [pull_request] # not workflow_dispatch')
expect "workflow_dispatch in a comment does not count" 1 "FAIL $d/ci-a.yml: $no_dispatch
$reason" "$d"

d=$(folder words ci-a.yml $'on: pull_request\njobs:\n  a:\n    if: github.event_name != \'workflow_dispatch\'\n    steps:\n      - run: |\n          case $E in\n            workflow_dispatch) exit 1 ;;\n          esac')
expect "workflow_dispatch in an expression or a case label does not count" 1 "FAIL $d/ci-a.yml: $no_dispatch
$reason" "$d"

d=$(folder both lint.yml "on: [push, pull_request]")
printf 'on: workflow_dispatch\n' >"$d/manual.yml"
expect "a file that breaks both rules gets both lines, and a file beside it is not named" 1 "FAIL $d/lint.yml: $no_name
FAIL $d/lint.yml: $no_dispatch
$reason" "$d"

exit "$failures"
