#!/usr/bin/env bash
# C3: saving the settings writes the role models file that the skills read, and opening an agent
# does not rewrite it.
# Usage, from any folder and any shell: .pr-evidence/design-pstack-plugin-v2-claude/c3/run-c3.sh
# It makes a new T under /tmp, runs an isolated daemon at HEAD on 127.0.0.1:6852 with HOME=$T/home
# and PASEO_HOME=$T/paseo, and writes its outputs next to itself, replacing those of a run before.
source "$(dirname "${BASH_SOURCE[0]}")/../settings-common.sh"
here=$ev_dir/c3
NAME=c3
FILE=$PASEO_HOME/plugin-data/paseo-pstack/role-models.md
ADAPTER=pstack/skills/pstack/docs/harness/paseo.md

ORIGINAL='{"roleModels":{}}'
SAVE_A='{"roleModels":{"bug-fix":[{"provider":"codex","model":"gpt-6.3-astra","thinking":"high"}]}}'
SAVE_B='{"roleModels":{"perf-issue":[{"provider":"codex","model":"gpt-6.3-astra","thinking":"xhigh"}]}}'

# On an early exit, stop the daemon this run started.
cleanup() {
  if [ -d "$T/plugin-src-$NAME" ] && [ -e "$PASEO_HOME/paseo.pid" ]; then daemon stop "$NAME" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

declare -A MTIME SHA
# stamp <n-name>: adds the file's mtime and sha256 to the timeline. keep also copies the file.
stamp() {
  MTIME[$1]=$(stat -c %y "$FILE")
  SHA[$1]=$(sha256sum <"$FILE" | cut -d' ' -f1)
  printf '%-18s mtime=%s sha256=%s\n' "$1" "${MTIME[$1]}" "${SHA[$1]}" | tee -a "$here/timeline.txt"
}
keep() {
  cp "$FILE" "$here/role-models-$1.md"
  stamp "$1"
}

# save <n-name> <json>: saves as the settings page does, then applies. Keeps both results as one JSON list.
save() {
  step "save $1: $2" "$T/save.out" settings save "$2" --then apply-settings
  jq -s . "$T/save.out" >"$here/apply-$1.json"
}

# The apply-settings result of a step: the save's second object, or the bare result of step 0.
applied() { jq -r "if type == \"array\" then .[1][\"apply-settings\"] else . end | $2" "$here/apply-$1.json"; }
same_path() { [ "$(applied "$1" .roleModelsFile.kind)" = written ] && [ "$(applied "$1" .roleModelsFile.path)" = "$FILE" ]; }
later() { [[ ${MTIME[$2]} > ${MTIME[$1]} ]]; }
# section <role> <file>: that role's lines in a role models file.
section() { awk -v h="### $1" '$0 == h {on = 1; next} on && /^### / {exit} on && NF' "$2"; }
# opens <role> <n-name> <regex>: the role's seat in that copy has a line that matches.
opens() { section "$1" "$here/role-models-$2.md" | grep -q -- "$3"; }
same_values() { [ "$(jq -cS .values "$here/settings-original.json")" = "$(jq -cS .values "$here/settings-after.json")" ]; }
archived() { [ "$(jq -r .structuredContent.success "$here/archive-agent.json")" = true ]; }

main() {
  echo "# C3: the role models file on save, $(date -Iseconds), at commit $(git -C "$repo" rev-parse HEAD)"
  echo "T=$T, port $PORT. HOME=\$T/home, PASEO_HOME=\$T/paseo. The real home shows as ~."
  echo
  rm -f "$here"/role-models-*.md "$here"/*.json "$here"/*.diff "$here/timeline.txt"

  echo "## 1. Seed a profile that the plugin did not write, before the daemon starts"
  seed_profile
  jq . "$PASEO_HOME/config.json" | tee "$here/config-seeded.json"
  echo

  echo "## 2. Start the daemon at HEAD"
  step "daemon.sh start" - daemon start "$NAME" "$PORT" HEAD
  wait_providers
  echo
  step "list_profiles before" "$here/profiles-before.json" mcp list_profiles
  step "the stored settings, the original values" "$here/settings-original.json" settings read

  echo "## 3. Apply the original settings once, then save A, save B, and save the original back"
  step "0-original: apply-settings on the stored settings, with no save" "$here/apply-0-original.json" rpc apply-settings
  keep 0-original
  echo
  save 1-save-a "$SAVE_A"
  keep 1-save-a
  echo
  save 2-save-b "$SAVE_B"
  keep 2-save-b
  echo
  save 3-original-back "$ORIGINAL"
  keep 3-original-back
  echo
  step "the stored settings after saving the original back" "$here/settings-after.json" settings read

  echo "## 4. The diffs"
  local pair from to
  for pair in 0-original:1-save-a 1-save-a:2-save-b 2-save-b:3-original-back 0-original:3-original-back; do
    from=${pair%%:*}
    to=${pair#*:}
    diff -u --label "role-models-$from.md" --label "role-models-$to.md" \
      "$here/role-models-$from.md" "$here/role-models-$to.md" >"$here/diff-$from-to-$to.diff" || true
    echo "### diff $from -> $to: $(grep -c '^[-+][^-+]' "$here/diff-$from-to-$to.diff" || true) changed lines"
    cat "$here/diff-$from-to-$to.diff"
    echo
  done

  echo "## 5. Opening an agent does not rewrite the file"
  mkdir -p "$T/work"
  local create agent status="" waited=0
  create=$(jq -cn --arg cwd "$T/work" '{title: "c3 open an agent", provider: "claude/default", initialPrompt: "Reply with the word ok.", settings: {modeId: "plan"}, cwd: $cwd, notifyOnFinish: false}')
  step "create_agent" "$here/create-agent.json" mcp create_agent "$create" || true
  agent=$(jq -r '.structuredContent.agentId // empty' "$here/create-agent.json")
  if [ -n "$agent" ]; then
    while [ "$waited" -lt 60 ]; do
      status=$(mcp get_agent_status "$(jq -cn --arg id "$agent" '{agentId: $id}')" 2>/dev/null | jq -r '.structuredContent.status')
      case "$status" in initializing | running) sleep 2; waited=$((waited + 2)) ;; *) break ;; esac
    done
    echo "agent $agent status after ${waited}s: $status. A temp HOME has no provider login, so an error is expected."
    sleep 3
  fi
  stamp 4-after-agent
  step "archive_agent" "$here/archive-agent.json" mcp archive_agent "$(jq -cn --arg id "$agent" '{agentId: $id}')" || true

  echo "## 6. The seeded profile"
  step "list_profiles after" "$here/profiles-after.json" mcp list_profiles
  local seeded in_config in_list
  seeded=$(jq -cS -n --argjson p "$SEEDED" '$p')
  in_config=$(jq -cS '.daemon.agentProfiles[] | select(.id == "my-existing-profile")' "$PASEO_HOME/config.json")
  in_list=$(jq -cS '.structuredContent.profiles[] | select(.id == "my-existing-profile")' "$here/profiles-after.json")
  echo "seeded:          $seeded"
  echo "config.json now: $in_config"
  echo "list_profiles:   $in_list"
  echo

  echo "## 7. Stop the daemon"
  step "daemon.sh stop" - daemon stop "$NAME"
  echo "listeners on $PORT after the stop: $(ss -ltnH "sport = :$PORT" | wc -l)"
  echo

  echo "## Results"
  check "the adapter names <paseo home>/plugin-data/paseo-pstack/role-models.md as the file the skills read ($ADAPTER)" \
    grep -qF '`<paseo home>/plugin-data/paseo-pstack/role-models.md`, where `<paseo home>` is `$PASEO_HOME`' "$repo/$ADAPTER"
  local n
  for n in 0-original 1-save-a 2-save-b 3-original-back; do
    check "$n: apply-settings wrote the file at \$PASEO_HOME/plugin-data/paseo-pstack/role-models.md" same_path "$n"
  done
  check "1-save-a: the file changed (sha256 differs from 0-original)" test "${SHA[1-save-a]}" != "${SHA[0-original]}"
  check "1-save-a: the mtime moved past 0-original" later 0-original 1-save-a
  check "1-save-a: bug-fix opens codex/gpt-6.3-astra high, from setting" \
    opens bug-fix 1-save-a '^1\. codex/gpt-6\.3-astra high; .*; from setting'
  check "1-save-a: perf-issue keeps pstack's default, claude/claude-opus-5-5 xhigh" \
    opens perf-issue 1-save-a '^1\. claude/claude-opus-5-5 xhigh; .*; from pstack'
  check "2-save-b: the file changed (sha256 differs from 1-save-a)" test "${SHA[2-save-b]}" != "${SHA[1-save-a]}"
  check "2-save-b: the mtime moved past 1-save-a" later 1-save-a 2-save-b
  check "2-save-b: perf-issue opens codex/gpt-6.3-astra xhigh, from setting" \
    opens perf-issue 2-save-b '^1\. codex/gpt-6\.3-astra xhigh; .*; from setting'
  check "2-save-b: bug-fix is back on pstack's default, claude/claude-opus-5-5 xhigh" \
    opens bug-fix 2-save-b '^1\. claude/claude-opus-5-5 xhigh; .*; from pstack'
  check "3-original-back: the mtime moved past 2-save-b" later 2-save-b 3-original-back
  check "3-original-back: the file is byte for byte 0-original (same sha256)" test "${SHA[3-original-back]}" = "${SHA[0-original]}"
  check "3-original-back: the stored settings equal the original values" same_values
  check "create_agent made an agent" test -n "$agent"
  check "opening an agent left the file's mtime as it was" test "${MTIME[4-after-agent]}" = "${MTIME[3-original-back]}"
  check "opening an agent left the file's sha256 as it was" test "${SHA[4-after-agent]}" = "${SHA[3-original-back]}"
  check "archive_agent archived it" archived
  check "my-existing-profile in config.json is unchanged" test "$in_config" = "$seeded"
  check "my-existing-profile in list_profiles is unchanged" test "$in_list" = "$seeded"
  echo
  echo "fails: $fails"
}

run_main "$here"
