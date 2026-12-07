#!/usr/bin/env bash
# Fails when a commit in <head> and in none of the <base> revisions has an
# author or committer email that is not a GitHub noreply address.
# It prints short SHAs and field names, never an email or a name.
#
# Usage: check-commit-identity.sh <head> <base>...
set -euo pipefail

if (($# < 2)); then
  echo "usage: ${0##*/} <head> <base>..." >&2
  exit 2
fi

head=$1
shift
commits=$(git rev-list "$head" --not "$@" --)

checked=0
failed=0
for commit in $commits; do
  checked=$((checked + 1))
  short=$(git rev-parse --short "$commit")
  for field in author:%ae committer:%ce; do
    email=$(git show --no-patch --format="${field#*:}" "$commit")
    case $email in
      ?*@users.noreply.github.com | noreply@github.com) ;;
      *)
        echo "FAIL $short: ${field%:*} email is not a GitHub noreply address"
        failed=1
        ;;
    esac
  done
done

if ((failed)); then
  echo "Set your GitHub noreply address as user.email, then rewrite the commits named above."
  exit 1
fi
echo "OK: $checked commit(s) checked"
