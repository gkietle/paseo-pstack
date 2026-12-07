#!/usr/bin/env bash
# Tests check-commit-identity.sh on a throwaway repository with fake identities.
set -euo pipefail

check=$(cd "$(dirname "$0")" && pwd)/check-commit-identity.sh
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"

# Keep the caller's repository and git settings out of the throwaway one.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1

noreply=1+bot@users.noreply.github.com
other=a@example.com
failures=0

# commit <author email> <committer email>
commit() {
  GIT_AUTHOR_NAME=Fake GIT_AUTHOR_EMAIL=$1 \
    GIT_COMMITTER_NAME=Fake GIT_COMMITTER_EMAIL=$2 \
    git commit --quiet --allow-empty --message case
}

# expect <name> <exit status> <exact output> <head> <base>...
expect() {
  local name=$1 want_status=$2 want_output=$3 status=0 output
  shift 3
  output=$("$check" "$@" 2>&1) || status=$?
  if [[ $status == "$want_status" && $output == "$want_output" ]]; then
    echo "ok   $name"
  else
    echo "FAIL $name: exit $status, wanted $want_status"
    failures=1
  fi
  sed 's/^/     | /' <<<"$output"
}

hint="Set your GitHub noreply address as user.email, then rewrite the commits named above."
bad() { echo "FAIL $(git rev-parse --short "$1"): $2 email is not a GitHub noreply address"; }

git init --quiet --initial-branch=main
# The base has a bad commit of its own: old history must never fail a PR.
commit "$other" "$other"
git tag base

# case_branch <name> <author email> <committer email>
case_branch() {
  git switch --quiet --create "$1" base
  commit "$2" "$3"
}

case_branch noreply "$noreply" "$noreply"
expect "noreply author and committer pass" 0 "OK: 1 commit(s) checked" noreply base

case_branch web "$noreply" noreply@github.com
expect "noreply@github.com committer passes" 0 "OK: 1 commit(s) checked" web base

case_branch bad-author "$other" "$noreply"
expect "other author fails" 1 "$(bad bad-author author)
$hint" bad-author base

case_branch bad-committer "$noreply" "$other"
expect "other committer fails" 1 "$(bad bad-committer committer)
$hint" bad-committer base

case_branch lookalike "$noreply.example.com" xnoreply@github.com
expect "look-alike addresses fail" 1 "$(bad lookalike author)
$(bad lookalike committer)
$hint" lookalike base

# A noreply-looking suffix must not carry another address or any whitespace.
domain=users.noreply.github.com
# bad_author_case <branch> <name> <author email>
bad_author_case() {
  case_branch "$1" "$3" "$noreply"
  expect "$2" 1 "$(bad "$1" author)
$hint" "$1" base
}
bad_author_case two-ats "a second @ in the local part fails" "$other@$domain"
bad_author_case space "a space in the local part fails" "real person@$domain"
bad_author_case tab "a tab in the local part fails" "a"$'\t'"b@$domain"

# git commit strips outer spaces from an email, so write this commit by hand.
leading=$(printf 'tree %s\nparent %s\nauthor Fake < %s> 0 +0000\ncommitter Fake <%s> 0 +0000\n\ncase\n' \
  "$(git rev-parse 'base^{tree}')" "$(git rev-parse base)" "$noreply" "$noreply" |
  git hash-object -t commit -w --stdin)
expect "a leading space in the local part fails" 1 "$(bad "$leading" author)
$hint" "$leading" base

git switch --quiet bad-author
commit "$noreply" "$noreply"
expect "a bad commit below a good head fails" 1 "$(bad bad-author~1 author)
$hint" bad-author base

# The base branch moves past the base SHA, and the PR merges it in.
git switch --quiet main
commit "$other" "$other"
git switch --quiet noreply
GIT_AUTHOR_NAME=Fake GIT_AUTHOR_EMAIL=$noreply \
  GIT_COMMITTER_NAME=Fake GIT_COMMITTER_EMAIL=$noreply \
  git merge --quiet --no-ff --message merge main
expect "commits that came from the base branch are not checked" 0 "OK: 2 commit(s) checked" noreply base main

status=0
"$check" noreply no-such-revision >/dev/null 2>&1 || status=$?
if ((status)); then
  echo "ok   a missing base fails"
else
  echo "FAIL a missing base passed"
  failures=1
fi

exit "$failures"
