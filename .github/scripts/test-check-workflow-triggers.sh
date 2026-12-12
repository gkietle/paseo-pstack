#!/usr/bin/env bash
# Tests check-workflow-triggers.sh on throwaway workflow folders.
set -euo pipefail

check=$(cd "$(dirname "$0")" && pwd)/check-workflow-triggers.sh
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
t=pull_request_target
docs=https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
reason="No workflow may trigger on $t. That trigger runs in the base repository's context with write access: $docs#pull_request_target
A PR from a fork runs pull_request. In a public repository, that run gets a read-only GITHUB_TOKEN and no secrets: $docs#pull_request
Use pull_request."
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

clean=$'on:\n  pull_request:\n  push:\n    branches: [main]'

d=$(folder clean ci.yml "$clean")
expect "pull_request and push pass" 0 "OK: 1 workflow file(s) checked" "$d"

mkdir "$tmp/empty"
expect "an empty folder passes" 0 "OK: no workflow files in $tmp/empty" "$tmp/empty"

d=$(folder key ci.yml $'on:\n  pull_request:\n  '"$t"$':\n    types: [opened]')
expect "a map key fails" 1 "FAIL $d/ci.yml:3: $t
$reason" "$d"

d=$(folder list ci.yml "on: [push, $t]")
expect "a list item fails" 1 "FAIL $d/ci.yml:1: $t
$reason" "$d"

d=$(folder single ci.yml "on: $t")
expect "a single event fails" 1 "FAIL $d/ci.yml:1: $t
$reason" "$d"

d=$(folder quoted ci.yml $'on:\n  "'"$t"$'":')
expect "a quoted key fails" 1 "FAIL $d/ci.yml:2: $t
$reason" "$d"

d=$(folder comment ci.yml $'# never use '"$t"$'\non: push')
expect "a comment fails" 1 "FAIL $d/ci.yml:1: $t
$reason" "$d"

d=$(folder yaml ci.yaml "on: $t")
printf '%s\n' "$clean" >"$d/other.yml"
expect "a .yaml file fails, and the clean file beside it is not named" 1 "FAIL $d/ci.yaml:1: $t
$reason" "$d"

d=$(folder two a.yml "on: $t")
printf 'on:\n  %s:\n' "$t" >"$d/b.yml"
expect "each file and line is named" 1 "FAIL $d/a.yml:1: $t
FAIL $d/b.yml:2: $t
$reason" "$d"

d=$(folder hidden .hidden.yml $'on:\n  '"$t"$':')
expect "a hidden file fails" 1 "FAIL $d/.hidden.yml:2: $t
$reason" "$d"

d=$(folder upper EVIL.YML $'on:\n  '"$t"$':')
expect "an upper-case file name fails" 1 "FAIL $d/EVIL.YML:2: $t
$reason" "$d"

# A folder named like a workflow file holds no workflow, and grep cannot read
# it. The check skips it and still reads the files beside it.
for name in .extra.yml extra.yml; do
  d=$(folder "dir$name" a.yml $'on:\n  '"$t"$':')
  mkdir "$d/$name"
  printf '%s\n' "$clean" >"$d/$name/nested.yml"
  expect "a folder named $name is skipped, and the file beside it fails" 1 "FAIL $d/a.yml:2: $t
$reason" "$d"
done

# A NUL byte makes grep take the file as binary. Without -a, grep prints no
# line for a match and still exits 0.
d=$(folder binary a.yml "on:")
printf '  %s:\n# \0\n' "$t" >>"$d/a.yml"
expect "a match in a file with a NUL byte fails" 1 "FAIL $d/a.yml:2: $t
$reason" "$d"

# A file that grep cannot read fails the check. Root reads any file, so the
# case is skipped when it runs as root.
d=$(folder unreadable a.yml "$clean")
chmod 000 "$d/a.yml"
if [[ -r $d/a.yml ]]; then
  echo "skip a file that grep cannot read fails: the file is readable"
else
  expect "a file that grep cannot read fails" 1 "grep: $d/a.yml: Permission denied
FAIL $d: grep could not read every workflow file" "$d"
fi
chmod 600 "$d/a.yml"

exit "$failures"
