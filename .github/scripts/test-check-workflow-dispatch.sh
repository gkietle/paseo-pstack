#!/usr/bin/env bash
# Tests check-workflow-dispatch.sh on the repository's workflows and on
# throwaway workflow folders.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
check=$here/check-workflow-dispatch.sh
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
reason="The weekly sync opens its PR with GITHUB_TOKEN, and the pull_request runs of a PR opened with GITHUB_TOKEN wait until someone with write access approves them. So the sync dispatches every .github/workflows/ci-*.yml on the PR's branch with workflow_dispatch, and no other workflow. A pull_request workflow with another name does not run on a sync PR until someone approves it. The dispatch of a ci-*.yml with no workflow_dispatch trigger fails.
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

form="This check has no YAML parser. It reads the events only from a file whose lines it splits and joins the same way YAML does, and it fails any other file. Write each workflow file this way:
- Use printable ASCII, tabs and LF line ends only. YAML also breaks lines at CR, NEL, U+2028 and U+2029.
- At the top level, write only GitHub's workflow keys, each as a plain key: name, run-name, on, permissions, env, defaults, concurrency, cache-mode, jobs.
- Up to the end of on:, close each quote and each [ ] or { } list on the line that opens it. Inside a list, quote only whole items. Write no anchor, tag or ? key there.
- Write on: alone on its line, with each event as a key of the block map below it, for example:
on:
  pull_request:
  workflow_dispatch:"
no_form="the top-level on: is not a block map of events"
no_bytes="holds a byte other than printable ASCII, tab and LF"
no_top="a top-level line that is not a GitHub workflow key written plain"
no_close="a quote or a [ ] or { } list does not close on this line"
in_item="a quote or a bracket inside a list item, or a bracket that closes the wrong list"
no_prop="an anchor, a tag or a ? key"
no_name="triggers on pull_request, and its name does not match ci-*.yml"
no_dispatch="has no workflow_dispatch trigger"

repo=$(cd "$here/../workflows" && pwd)
shopt -s nullglob dotglob nocaseglob
repo_files=("$repo"/*.yml "$repo"/*.yaml)
shopt -u nullglob dotglob nocaseglob
expect "the repository's workflows pass" 0 "OK: ${#repo_files[@]} workflow file(s) checked" "$repo"

mkdir "$tmp/empty"
expect "an empty folder passes" 0 "OK: no workflow files in $tmp/empty" "$tmp/empty"

d=$(folder key ci-a.yml $'on:\n  pull_request:\n  workflow_dispatch:\n    inputs: {}')
expect "ci-*.yml with both map keys passes" 0 "OK: 1 workflow file(s) checked" "$d"

d=$(folder block ci-a.yml $'on: # triggers\n  # pull_request: runs on each PR\n  pull_request:\t# note: "x\n    types: [opened, edited]\n\n  push: {branches: [main]}\n# workflow_dispatch: by hand\n  workflow_dispatch:\njobs:\n  a:\n    runs-on: ubuntu-latest')
expect "comments, blank lines, values and nested keys in the on: block pass" 0 "OK: 1 workflow file(s) checked" "$d"

d=$(folder quotes ci-a.yml $'run-name: ci on ${{ github.ref_name }} (it\'s [x)\non:\n  pull_request:\n    branches: ["[x", "y]", \'it\'\'s\', "a\\"b"]\n    paths: [docs/**, {a: "b"}]\n    tags:\n      - "v1"\n      - \'v2\' # it\'s\n  workflow_dispatch:\n    inputs:\n      note:\n        description: don\'t [stop] {now}')
expect "quotes and lists that close on their line pass, and quotes and brackets inside plain text outside a list are text" 0 "OK: 1 workflow file(s) checked" "$d"

d=$(folder manual ci-a.yml $'on:\n  workflow_dispatch:')
expect "a ci-*.yml with workflow_dispatch and no pull_request passes" 0 "OK: 1 workflow file(s) checked" "$d"

d=$(folder other weekly.yml $'# not on pull_request\non:\n  schedule:\n    - cron: "0 0 * * 1"\n  pull_request_target:')
expect "a file that names pull_request only in a comment or in a longer word passes" 0 "OK: 1 workflow file(s) checked" "$d"

d=$(folder run report.yml $'on:\n  workflow_run:\n    workflows: [ci-port]\n    types: [completed]\njobs:\n  report:\n    if: github.event.workflow_run.event == \'pull_request\'\n    runs-on: ubuntu-latest')
expect "pull_request in an if: expression of a workflow_run file does not count" 0 "OK: 1 workflow file(s) checked" "$d"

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

d=$(folder comment ci-a.yml $'on:\n  pull_request: # not workflow_dispatch\n  # workflow_dispatch:')
expect "workflow_dispatch in a comment does not count" 1 "FAIL $d/ci-a.yml: $no_dispatch
$reason" "$d"

d=$(folder job ci-a.yml $'on:\n  pull_request:\njobs:\n  workflow_dispatch:\n    runs-on: ubuntu-latest')
expect "a job named workflow_dispatch does not count" 1 "FAIL $d/ci-a.yml: $no_dispatch
$reason" "$d"

d=$(folder branches ci-a.yml $'on:\n  pull_request:\n    branches:\n      - workflow_dispatch')
expect "a branch filter that names workflow_dispatch does not count" 1 "FAIL $d/ci-a.yml: $no_dispatch
$reason" "$d"

d=$(folder words ci-a.yml $'on:\n  pull_request:\njobs:\n  a:\n    if: github.event_name != \'workflow_dispatch\'\n    steps:\n      - run: |\n          case $E in\n            workflow_dispatch) exit 1 ;;\n          esac')
expect "workflow_dispatch in an expression or a case label does not count" 1 "FAIL $d/ci-a.yml: $no_dispatch
$reason" "$d"

d=$(folder both lint.yml $'on:\n  push:\n  pull_request:')
printf 'on:\n  workflow_dispatch:\n' >"$d/manual.yml"
expect "a file that breaks both rules gets both lines, and a file beside it is not named" 1 "FAIL $d/lint.yml: $no_name
FAIL $d/lint.yml: $no_dispatch
$reason" "$d"

# form_case <folder> <name> <content>: a ci-a.yml whose on: cannot be read.
form_case() {
  local d
  d=$(folder "$1" ci-a.yml "$3")
  expect "$2" 1 "FAIL $d/ci-a.yml: $no_form
$form" "$d"
}
form_case single "a single event on the on: line fails" "on: pull_request"
form_case flow "a flow list fails" "on: [pull_request, workflow_dispatch]"
form_case flow2 "a flow list over two lines fails" $'on: [pull_request,\n  workflow_dispatch]'
form_case list "a block list under on: fails" $'on:\n  - pull_request\n  - workflow_dispatch'
form_case quoted "a quoted event key fails" $'on:\n  "pull_request":\n  workflow_dispatch:'
form_case empty "an on: with no events fails" $'on:\njobs:\n  a:\n    runs-on: ubuntu-latest'
form_case shallow "a line indented less than the first event fails" $'on:\n    pull_request:\n  workflow_dispatch:'
form_case twice "a second on: key fails" $'on:\n  pull_request:\non:\n  workflow_dispatch:'
form_case uesc "a double-quoted event key with a unicode escape for an underscore fails" $'on:\n  "pull_request\\u005ftarget":\n  workflow_dispatch:'
form_case xesc "a flow list on the on: line with a hex escape for an underscore fails" $'on: ["pull_request\\x5ftarget"]'

d=$(folder flowmap release.yml 'on: {push: {paths: ["docs/issue #1.md"]}, pull_request: {}}')
expect "a flow map fails, also when a # inside a string comes before pull_request" 1 "FAIL $d/release.yml: $no_form
$form" "$d"

d=$(folder flowmap2 release.yml $'on: {pull_request: {},\n  workflow_dispatch: {}}')
expect "a flow map over two lines fails, so its second line is not read as an event key" 1 "FAIL $d/release.yml: $no_form
$form" "$d"

d=$(folder mixed ci-a.yml "on: push")
printf 'on:\n  pull_request:\n  workflow_dispatch:\n' >"$d/release.yml"
expect "a form failure and a rule failure print both messages" 1 "FAIL $d/ci-a.yml: $no_form
FAIL $d/release.yml: $no_name
$form
$reason" "$d"

d=$(folder hidden .ci.yml $'on:\n  pull_request:')
expect "a hidden file is checked" 1 "FAIL $d/.ci.yml: $no_name
FAIL $d/.ci.yml: $no_dispatch
$reason" "$d"

d=$(folder upper CI-A.YML $'on:\n  pull_request:\n  workflow_dispatch:')
expect "an upper-case file name is checked" 1 "FAIL $d/CI-A.YML: $no_name
$reason" "$d"

# bytes_case <folder> <name> <file> <content>: a file that holds a byte the
# check does not read.
bytes_case() {
  local d
  d=$(folder "$1" "$3" "$4")
  expect "$2" 1 "FAIL $d/$3: $no_bytes
$form" "$d"
}
bytes_case cr "a lone CR fails" release.yml $'on:\n  push:\r  pull_request:'
bytes_case nel "a NEL fails" release.yml $'on:\n  push:\xc2\x85  pull_request:'
bytes_case ls "a U+2028 line separator fails" release.yml $'on:\n  push:\xe2\x80\xa8  pull_request:'
bytes_case bom "a byte order mark fails" ci-a.yml $'\xef\xbb\xbfon:\n  pull_request:\n  workflow_dispatch:'

# utf16 <text>: prints <text> as UTF-16LE with a byte order mark. A shell
# variable cannot hold the NUL bytes, so this writes the file itself.
utf16() {
  local s=$1 i
  printf '\xff\xfe'
  for ((i = 0; i < ${#s}; i++)); do
    printf '%s\0' "${s:i:1}"
  done
}
mkdir "$tmp/utf16"
utf16 $'on:\n  pull_request_target:\n' >"$tmp/utf16/release.yml"
expect "a UTF-16 file with a byte order mark fails" 1 "FAIL $tmp/utf16/release.yml: $no_bytes
$form" "$tmp/utf16"

# line_case <folder> <name> <line> <message> <content>: a ci-a.yml that fails
# on line <line>.
line_case() {
  local d
  d=$(folder "$1" ci-a.yml "$5")
  expect "$2" 1 "FAIL $d/ci-a.yml:$3: $4
$form" "$d"
}
line_case noon "a quoted on key fails" 1 "$no_top" $'"on":\n  pull_request:\n  workflow_dispatch:'
line_case dupq "a second on key in quotes fails" 4 "$no_top" $'on:\n  pull_request:\n  workflow_dispatch:\n"on":\n  pull_request:'
line_case dupb "a second on key that YAML 1.1 reads as the same key fails" 4 "$no_top" $'on:\n  pull_request:\n  workflow_dispatch:\nOn:\n  pull_request:'
line_case dq "a double-quoted value that goes on to the events' level fails" 3 "$no_close" $'on:\n  pull_request:\n    branches: "x\n  workflow_dispatch: y"'
line_case sq "a single-quoted value that goes on to the events' level fails" 3 "$no_close" $'on:\n  pull_request:\n    branches: \'x\n  workflow_dispatch: y\''
line_case fl "a list that goes on to the events' level fails" 3 "$no_close" $'on:\n  pull_request:\n    branches: [x,\n  workflow_dispatch: y]'
line_case esc "an escaped double quote does not close the value" 3 "$no_close" $'on:\n  pull_request:\n    branches: "a\\"\n  workflow_dispatch: b"'
line_case two "two single quotes do not close the value" 3 "$no_close" $'on:\n  pull_request:\n    branches: \'it\'\'\n  workflow_dispatch: b\''
line_case seq "a quoted list entry that goes on fails" 4 "$no_close" $'on:\n  pull_request:\n    branches:\n      - "x\n  workflow_dispatch: y"'
line_case hash "a # inside a key does not start a comment" 3 "$no_close" $'on:\n  pull_request:\n    a#b: "x\n  workflow_dispatch: y"'
line_case before "a quoted value that opens before on: fails" 1 "$no_close" $'name: "x\non:\n  pull_request:\n  workflow_dispatch:\njobs: y"'
line_case midq "a quote inside a list item fails" 3 "$in_item" $'on:\n  pull_request:\n    branches: [a\'b, [c, d\'e]\n  workflow_dispatch: x]'
line_case midb "a bracket inside a list item fails" 3 "$in_item" $'on:\n  pull_request:\n    branches: [a[b]\n  workflow_dispatch: x]'
line_case wrong "a bracket that closes the wrong list fails" 3 "$in_item" $'on:\n  pull_request:\n    branches: {a]\n  workflow_dispatch: x}'
line_case anchor "an anchor fails" 3 "$no_prop" $'on:\n  pull_request:\n    branches: &b [x,\n  workflow_dispatch: y]'
line_case qkey "a ? key fails" 3 "$no_prop" $'on:\n  pull_request:\n    ? [x,\n  workflow_dispatch: y]'
line_case split "a double-quoted event key split by a backslash at the end of its first line fails" 2 "$no_close" $'on:\n  "pull_request_\\\n  target":\n  workflow_dispatch:'

exit "$failures"
