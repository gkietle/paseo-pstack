#!/usr/bin/env bash
# C4: the Agent profiles poteto-agent and comment-sicko appear in list_profiles with the right modes.
# Usage, from any folder and any shell: .pr-evidence/design-pstack-plugin-v2-claude/c4/run-c4.sh
# It makes a new T under /tmp, runs an isolated daemon at HEAD on 127.0.0.1:6852 with HOME=$T/home
# and PASEO_HOME=$T/paseo, installs pstack at the reviewed commit from GitHub, so it needs network,
# and writes its outputs next to itself, replacing those of a run before.
source "$(dirname "${BASH_SOURCE[0]}")/../settings-common.sh"
here=$ev_dir/c4
NAME=c4
REVIEWED=aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb
MARK='Written by the paseo-pstack plugin from its settings page.'
SKILLS=$HOME/.agents/skills

cleanup() {
  if [ -d "$T/plugin-src-$NAME" ] && [ -e "$PASEO_HOME/paseo.pid" ]; then daemon stop "$NAME" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

seeded=$(jq -cS -n --argjson p "$SEEDED" '$p')

# The apply-settings result of a step: the save's second object, or a bare result.
applied() { jq -r "if type == \"array\" then .[1][\"apply-settings\"] else . end | $2" "$here/apply-$1.json"; }
# profile <step> <id> <jq filter>: a field of that profile in the step's list_profiles.
profile() { jq -r --arg id "$2" ".structuredContent.profiles[] | select(.id == \$id) | $3" "$here/profiles-$1.json"; }
outcome() { [ "$(applied "$1" "[.profiles[] | select(.id == \"$2\") | .kind, .reason // empty] | join(\" \")")" = "$3" ]; }
field_is() { [ "$(profile "$1" "$2" "$3")" = "$4" ]; }
only_seeded() { [ "$(jq -c '[.structuredContent.profiles[].id]' "$here/profiles-$1.json")" = '["my-existing-profile"]' ]; }
seeded_same() {
  [ "$(jq -cS '.structuredContent.profiles[] | select(.id == "my-existing-profile")' "$here/profiles-$1.json")" = "$seeded" ] &&
    [ "$(jq -cS '.agentProfiles[] | select(.id == "my-existing-profile")' "$here/config-$1.json")" = "$seeded" ]
}
# prompt_files <step> <id>: the paths ending in .md in the profile's systemPrompt.
prompt_files() { profile "$1" "$2" .systemPrompt | grep -oE '/[^ ]+\.md'; }
prompt_names() {
  local step=$1 id=$2 want=$3
  [ "$(prompt_files "$step" "$id" | tr '\n' ' ')" = "$want " ]
}
files_exist() { local f; for f in $(prompt_files "$1" "$2"); do [ -f "$f" ] || return 1; done; }
file_child_mode() { grep -qF "The \`childMode\` setting is \`$2\`" "$here/role-models-$1.md"; }

# record <step>: list_profiles, config.json's profiles and the role models file after a step, and a row per profile.
record() {
  step "list_profiles after $1" "$here/profiles-$1.json" mcp list_profiles
  jq '{agentProfiles: .daemon.agentProfiles}' "$PASEO_HOME/config.json" >"$here/config-$1.json"
  if [ -f "$PASEO_HOME/plugin-data/paseo-pstack/role-models.md" ]; then
    cp "$PASEO_HOME/plugin-data/paseo-pstack/role-models.md" "$here/role-models-$1.md"
  fi
  local id
  for id in poteto-agent comment-sicko my-existing-profile; do
    jq -r --arg step "$1" --arg id "$id" '
      [.structuredContent.profiles[] | select(.id == $id)] as $p
      | if $p == [] then "| \($step) | \($id) | absent | | | | | |"
        else $p[0] | "| \($step) | \(.id) | \(.provider) | \(.model // "") | \(.modeId // "") | \(.thinkingOptionId // "") | \((.notes // "") | split("\n")[0]) | \((.systemPrompt // "") | [scan("/[^ ]+\\.md")] | join(", ")) |"
        end' "$here/profiles-$1.json" >>"$here/profiles-table.md"
  done
}

save_mode() {
  step "save childMode $2" "$T/save.out" settings save "{\"childMode\":\"$2\"}" --then apply-settings
  jq -s . "$T/save.out" >"$here/apply-$1.json"
  record "$1"
}

main() {
  echo "# C4: the Agent profiles, $(date -Iseconds), at commit $(git -C "$repo" rev-parse HEAD)"
  echo "T=$T, port $PORT. HOME=\$T/home, PASEO_HOME=\$T/paseo. The real home shows as ~."
  echo
  rm -f "$here"/*.json "$here"/role-models-*.md "$here/profiles-table.md"
  printf '%s\n' "| step | id | provider | model | mode | thinking | first line of notes | systemPrompt files |" "|---|---|---|---|---|---|---|---|" >"$here/profiles-table.md"

  echo "## 1. Seed a profile that the plugin did not write, then start the daemon at HEAD"
  seed_profile
  jq . "$PASEO_HOME/config.json" | tee "$here/config-seeded.json"
  step "daemon.sh start" - daemon start "$NAME" "$PORT" HEAD
  wait_providers
  echo

  echo "## 2. Before any install"
  step "install-status" "$here/install-status-0.json" rpc install-status
  step "apply-settings" "$here/apply-0-before-install.json" rpc apply-settings
  record 0-before-install

  echo "## 3. Install pstack at the reviewed commit"
  step "install-skills $REVIEWED" "$here/install.json" rpc install-skills "{\"commit\":\"$REVIEWED\"}" || true
  step "install-status" "$here/install-status-1.json" rpc install-status
  echo "### the skill folders in \$T/home/.agents/skills"
  ls -1 "$SKILLS" | tr '\n' ' '
  echo
  echo "pstack/agents: $(ls -1 "$SKILLS/pstack/agents" 2>&1 | tr '\n' ' ')"
  echo

  echo "## 4. Save childMode no-wider, full-access, no-wider, each with apply-settings"
  save_mode 1-no-wider no-wider
  save_mode 2-full-access full-access
  save_mode 3-no-wider no-wider

  echo "## 5. The profiles after each step"
  cat "$here/profiles-table.md"
  echo

  echo "## 6. Stop the daemon"
  step "daemon.sh stop" - daemon stop "$NAME"
  echo "listeners on $PORT after the stop: $(ss -ltnH "sport = :$PORT" | wc -l)"
  echo

  echo "## Results"
  local id s mode want
  for id in poteto-agent comment-sicko; do
    check "0-before-install: apply-settings says $id not-written, reason skills-missing" outcome 0-before-install "$id" "not-written skills-missing"
  done
  check "0-before-install: list_profiles holds only my-existing-profile" only_seeded 0-before-install
  check "install-skills finished: kind done" test "$(jq -r .kind "$here/install.json")" = done
  check "install-status: the installed commit is $REVIEWED" grep -q "$REVIEWED" "$here/install-status-1.json"
  for s in 1-no-wider:acceptEdits 2-full-access:bypassPermissions 3-no-wider:acceptEdits; do
    want=${s#*:}
    s=${s%%:*}
    for id in poteto-agent comment-sicko; do
      check "$s: apply-settings wrote $id" outcome "$s" "$id" "written"
      check "$s: $id is provider claude, model claude-opus-5-5" field_is "$s" "$id" '"\(.provider) \(.model)"' "claude claude-opus-5-5"
      check "$s: the first line of $id's notes is the plugin's mark" field_is "$s" "$id" '.notes | split("\n")[0]' "$MARK"
      check "$s: the files that $id's systemPrompt names exist" files_exist "$s" "$id"
    done
    check "$s: poteto-agent mode is $want" field_is "$s" poteto-agent .modeId "$want"
    check "$s: poteto-agent thinking is xhigh" field_is "$s" poteto-agent .thinkingOptionId xhigh
    check "$s: poteto-agent's systemPrompt names \$HOME/.agents/skills/pstack/agents/poteto-agent.md and poteto-mode/SKILL.md" \
      prompt_names "$s" poteto-agent "$SKILLS/pstack/agents/poteto-agent.md $SKILLS/poteto-mode/SKILL.md"
    check "$s: comment-sicko mode is plan" field_is "$s" comment-sicko .modeId plan
    check "$s: comment-sicko thinking is high" field_is "$s" comment-sicko .thinkingOptionId high
    check "$s: comment-sicko's systemPrompt names \$HOME/.agents/skills/pstack/agents/comment-sicko.md" \
      prompt_names "$s" comment-sicko "$SKILLS/pstack/agents/comment-sicko.md"
    mode=${s#*-}
    check "$s: the role models file says childMode $mode" file_child_mode "$s" "$mode"
  done
  for s in 0-before-install 1-no-wider 2-full-access 3-no-wider; do
    check "$s: my-existing-profile is unchanged in list_profiles and config.json" seeded_same "$s"
  done
  echo
  echo "fails: $fails"
}

run_main "$here"
