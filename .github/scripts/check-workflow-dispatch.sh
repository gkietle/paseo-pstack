#!/usr/bin/env bash
# Fails when a workflow file in <folder> triggers on pull_request and its name
# does not match ci-*.yml, or when a ci-*.yml file or a pull_request workflow
# has no workflow_dispatch trigger. The weekly sync opens its PR with
# GITHUB_TOKEN, and the pull_request runs of such a PR wait until someone with
# write access approves them. So the sync dispatches every ci-*.yml on its
# branch, and the dispatch of a workflow with no workflow_dispatch trigger fails.
#
# With no YAML parser, the script reads the events only from a file whose lines
# it splits and joins the same way YAML does, and fails any other file. The
# file holds printable ASCII, tabs and LF line ends only. Each top-level line is
# one of GitHub's workflow keys, written plain. Up to the end of on:, each
# quote and each flow list closes on the line that opens it, and no line holds
# an anchor, a tag or a ? key. The on: key stands alone on its line, and the
# keys of the block map below it, at its first indentation level, are the
# events. The script reads every *.yml and *.yaml file, hidden files and
# upper-case names too.
#
# Usage: check-workflow-dispatch.sh [<folder>]   (default .github/workflows)
set -euo pipefail
shopt -s nullglob dotglob nocaseglob

folder=${1:-.github/workflows}
files=("$folder"/*.yml "$folder"/*.yaml)

if ((${#files[@]} == 0)); then
  echo "OK: no workflow files in $folder"
  exit 0
fi

# The top-level keys of a GitHub workflow, from GitHub's workflow syntax page.
top='^(name|run-name|on|permissions|env|defaults|concurrency|cache-mode|jobs):([[:space:]]|$)'

# scan <line>: returns 1 when a quote or a [ ] or { } list opens on the line
# and does not close on it, 2 when a quote or a bracket sits inside a list item
# or a bracket closes the wrong list, and 3 on an anchor, a tag or a ? key. A
# quote or a list opens only where a value starts: after the indentation, "- ",
# ": " and, in a list, "[", "{" or ",". Outside a list, YAML reads a quote or a
# bracket inside a plain value as text.
scan() {
  local s=$1 c q next open='' start=1 prev=' ' i=0 closed
  while ((i < ${#s})); do
    c=${s:i:1}
    next=${s:i+1:1}
    i=$((i + 1))
    if [[ $c == [$' \t'] ]]; then
      prev=$c
      continue
    fi
    [[ $c == '#' && $prev == [$' \t'] ]] && break
    prev=$c
    if ((start)); then
      case $c in
        \" | \')
          q=$c closed=0
          while ((i < ${#s})); do
            c=${s:i:1}
            i=$((i + 1))
            if [[ $q == '"' && $c == '\' ]]; then
              i=$((i + 1))
            elif [[ $c == "$q" ]]; then
              if [[ $q == "'" && ${s:i:1} == "'" ]]; then
                i=$((i + 1))
              else
                closed=1
                break
              fi
            fi
          done
          ((closed)) || return 1
          start=0
          continue
          ;;
        '[' | '{')
          open+=$c
          continue
          ;;
        '&' | '!') return 3 ;;
        '?') [[ $next == [$' \t'] || -z $next ]] && return 3 ;;
        -) [[ -z $open && ($next == [$' \t'] || -z $next) ]] && continue ;;
      esac
    fi
    case $c in
      \" | \' | '[' | '{') [[ -z $open ]] || return 2 ;;
      ']' | '}')
        if [[ -n $open ]]; then
          [[ ${open: -1}$c == '[]' || ${open: -1}$c == '{}' ]] || return 2
          open=${open%?}
        fi
        ;;
      ,)
        if [[ -n $open ]]; then
          start=1
          continue
        fi
        ;;
      :)
        if [[ $next == [$' \t'] || -z $next ]]; then
          start=1
          continue
        fi
        ;;
    esac
    start=0
  done
  [[ -z $open ]] || return 1
}

# events <file>: prints the events of the file's top-level on: block map, one
# per line. Prints one FAIL line instead, and returns 1, when the file breaks a
# rule of the form.
events() {
  local line n=0 lead indent=0 state=before found=0 list='' bad=0 rc
  while IFS= read -r line || [[ -n $line ]]; do
    n=$((n + 1))
    # A blank line or a comment line, at any indentation.
    [[ $line =~ ^[[:space:]]*(#.*)?$ ]] && continue
    if [[ $line =~ ^[^[:space:]] ]]; then
      if [[ ! $line =~ $top ]]; then
        echo "FAIL $1:$n: a top-level line that is not a GitHub workflow key written plain"
        return 1
      fi
      if [[ $line =~ ^on: ]]; then
        found=$((found + 1))
        if [[ ! $line =~ ^on:[[:space:]]*(#.*)?$ ]]; then
          bad=1
          break
        fi
        state=block
        continue
      fi
      [[ $state == block ]] && state=after
    fi
    if [[ $state != after ]]; then
      rc=0
      scan "$line" || rc=$?
      case $rc in
        1) echo "FAIL $1:$n: a quote or a [ ] or { } list does not close on this line" ;;
        2) echo "FAIL $1:$n: a quote or a bracket inside a list item, or a bracket that closes the wrong list" ;;
        3) echo "FAIL $1:$n: an anchor, a tag or a ? key" ;;
      esac
      ((rc == 0)) || return 1
    fi
    [[ $state == block ]] || continue
    lead=${line%%[! ]*}
    ((indent)) || indent=${#lead}
    if ((${#lead} < indent)); then
      bad=1
      break
    elif ((${#lead} == indent)); then
      if [[ ! $line =~ ^\ +([a-z_]+):([[:space:]]|$) ]]; then
        bad=1
        break
      fi
      list+="${BASH_REMATCH[1]}"$'\n'
    fi
  done <"$1"
  if ((bad || found != 1)) || [[ -z $list ]]; then
    echo "FAIL $1: the top-level on: is not a block map of events"
    return 1
  fi
  printf '%s' "$list"
}

form=0
failed=0
for file in "${files[@]}"; do
  bytes=$(LC_ALL=C tr -d '\t\n\040-\176' <"$file" | wc -c)
  if ((bytes)); then
    echo "FAIL $file: holds a byte other than printable ASCII, tab and LF"
    form=1
    continue
  fi
  if ! list=$(events "$file"); then
    echo "$list"
    form=1
    continue
  fi
  if grep -q -x pull_request <<<"$list"; then pr=true; else pr=false; fi
  if [[ ${file##*/} == ci-*.yml ]]; then ci=true; else ci=false; fi
  if $pr && ! $ci; then
    echo "FAIL $file: triggers on pull_request, and its name does not match ci-*.yml"
    failed=1
  fi
  if { $pr || $ci; } && ! grep -q -x workflow_dispatch <<<"$list"; then
    echo "FAIL $file: has no workflow_dispatch trigger"
    failed=1
  fi
done

if ((form)); then
  cat <<'MSG'
This check has no YAML parser. It reads the events only from a file whose lines it splits and joins the same way YAML does, and it fails any other file. Write each workflow file this way:
- Use printable ASCII, tabs and LF line ends only. YAML also breaks lines at CR, NEL, U+2028 and U+2029.
- At the top level, write only GitHub's workflow keys, each as a plain key: name, run-name, on, permissions, env, defaults, concurrency, cache-mode, jobs.
- Up to the end of on:, close each quote and each [ ] or { } list on the line that opens it. Inside a list, quote only whole items. Write no anchor, tag or ? key there.
- Write on: alone on its line, with each event as a key of the block map below it, for example:
on:
  pull_request:
  workflow_dispatch:
MSG
fi
if ((failed)); then
  cat <<'MSG'
The weekly sync opens its PR with GITHUB_TOKEN, and the pull_request runs of a PR opened with GITHUB_TOKEN wait until someone with write access approves them. So the sync dispatches every .github/workflows/ci-*.yml on the PR's branch with workflow_dispatch, and no other workflow. A pull_request workflow with another name does not run on a sync PR until someone approves it. The dispatch of a ci-*.yml with no workflow_dispatch trigger fails.
Name each pull_request workflow ci-<name>.yml, and give every ci-*.yml the workflow_dispatch trigger.
MSG
fi
if ((form || failed)); then
  exit 1
fi
echo "OK: ${#files[@]} workflow file(s) checked"
