#!/usr/bin/env bash
# The weekly sync. Run from a clean checkout of main.
#
#   sync/weekly_sync.sh            move the pin to the newest upstream commit
#                                  that touches pstack/, commit on a branch,
#                                  push it, open the PR, dispatch every
#                                  .github/workflows/ci-*.yml on it
#   sync/weekly_sync.sh --dry-run  stop after the commit and print the branch,
#                                  the commit, the PR body and the workflows
#                                  it would dispatch
#
# Needs git, python3 and, without --dry-run, gh with GH_TOKEN.
set -euo pipefail

dry_run=false
[[ "${1:-}" == "--dry-run" ]] && dry_run=true

cd "$(git rev-parse --show-toplevel)"
if [[ -n "$(git status --porcelain)" ]]; then
  echo "error: the checkout has local changes" >&2
  exit 4
fi

# The pull_request runs of a PR that GITHUB_TOKEN opens wait until someone with
# write access approves them, so the sync dispatches every CI workflow on its
# branch. ci-workflows fails a workflow
# that triggers on pull_request and is left out of this list, and a workflow in
# this list that has no workflow_dispatch trigger.
workflows=(.github/workflows/ci-*.yml)
workflows=("${workflows[@]##*/}")

old=$(cat pstack.pin)
python3 sync/pstack_sync.py bump latest
new=$(cat pstack.pin)
if [[ "$old" == "$new" ]]; then
  echo "pstack/ is up to date at $new"
  exit 0
fi

branch="sync/pstack-${new:0:12}"
listed=0
git ls-remote --exit-code --heads origin "$branch" >/dev/null || listed=$?
case $listed in
  0)
    echo "branch $branch already exists on origin; its PR covers $new"
    git checkout --quiet -- pstack.pin pstack
    git clean --quiet -fd pstack
    exit 0
    ;;
  2) ;; # no branch of that name on origin
  *)
    echo "error: could not list branches on origin (git ls-remote exit $listed)" >&2
    git checkout --quiet -- pstack.pin pstack
    git clean --quiet -fd pstack
    exit 4
    ;;
esac

git switch --quiet -c "$branch"
git add pstack.pin pstack
git -c user.name="github-actions[bot]" \
    -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
    commit --quiet -m "chore(sync): move the pstack pin to ${new:0:12}"

body=$(mktemp)
{
  echo "The weekly sync moved \`pstack.pin\` from \`$old\` to \`$new\` and rebuilt \`pstack/\` with \`sync/pstack_sync.py\`."
  echo
  runs=$(printf '`%s`, ' "${workflows[@]%.yml}")
  echo "The checks that count are the \`workflow_dispatch\` runs on this PR's head commit, one for each workflow: ${runs%, }. The \`pull_request\` run waits for approval and does not count. The review rule is in docs/architecture.md."
  echo
  python3 sync/pstack_sync.py summary "$old" "$new"
} > "$body"

echo "branch: $branch"
echo "commit: $(git rev-parse HEAD)"
git show --stat --stat-count=15 --format='%an <%ae>%n%s' HEAD

if $dry_run; then
  echo "--- PR body ---"
  cat "$body"
  echo "--- would dispatch on $branch ---"
  printf '%s\n' "${workflows[@]}"
  echo "dry run: nothing pushed, no PR opened, no CI dispatched"
  exit 0
fi

git push --quiet origin "$branch"
gh pr create --base main --head "$branch" \
  --title "chore(sync): move the pstack pin to ${new:0:12}" --body-file "$body"
# Try every dispatch before failing. A rerun of this script stops at the branch
# check above and dispatches nothing, so a skipped dispatch would stay skipped.
failed=0
for workflow in "${workflows[@]}"; do
  if ! gh workflow run "$workflow" --ref "$branch"; then
    echo "error: could not dispatch $workflow on $branch; run: gh workflow run $workflow --ref $branch" >&2
    failed=1
  fi
done
exit "$failed"
