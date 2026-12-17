# Sourced by c3/run-c3.sh, c4/run-c4.sh and screenshots/run-screenshots.sh, as their first command.
#
# First pass, in any shell: makes T=$(mktemp -d /tmp/pstack-v2-settings.XXXXXX) with home/ and
# paseo/ in it, and runs the calling script again under
# env -i PATH LANG=C.UTF-8 HOME=$T/home PASEO_HOME=$T/paseo.
# Second pass: checks that HOME and PASEO_HOME are that pair, runs test/temp-home-guard.ts with the
# port, and defines the helpers below. So everything after it, npm and git included, sees only the
# temp HOME. Each run gets a new T.
set -euo pipefail

ev_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
repo=$(cd "$ev_dir/../.." && pwd)
H=$ev_dir/harness
PORT=6852

case "${HOME:-}" in
  /tmp/pstack-v2-settings.*/home) ;;
  *)
    T=$(mktemp -d /tmp/pstack-v2-settings.XXXXXX)
    mkdir "$T/home" "$T/paseo"
    exec env -i PATH="$PATH" LANG=C.UTF-8 HOME="$T/home" PASEO_HOME="$T/paseo" bash "${BASH_SOURCE[1]}" "$@"
    ;;
esac
T=$(dirname "$HOME")
if [ "${PASEO_HOME:-}" != "$T/paseo" ]; then
  echo "REFUSE: PASEO_HOME must be $T/paseo" >&2
  exit 1
fi
node "$repo/test/temp-home-guard.ts" --port "$PORT" >&2

# The real home, from the password database, only to write it as ~ in the outputs.
real=$(getent passwd "$(id -u)" | cut -d: -f6)
literal() { printf '%s' "$1" | sed 's/[][\\.*^$|]/\\&/g'; }
redact() { sed "s|$(literal "$real")|~|g"; }

# shown <args...>: the command as the log shows it, with $T and $H for those folders.
shown() {
  printf '%q ' "$@" | sed "s|$(literal "$H")|\$H|g; s|$(literal "$T")|\$T|g; s| $||"
}

# step <label> <json out file or -> <command...>
# Logs the label, the command, the time, the exit code, stderr and stdout. With a file, stdout
# also goes there. Returns the command's exit code.
step() {
  local label=$1 out=$2 code=0
  shift 2
  echo "### $label"
  echo "\$ $(shown "$@")"
  echo "time: $(date -Iseconds)"
  "$@" >"$T/step.out" 2>"$T/step.err" || code=$?
  echo "exit: $code"
  cat "$T/step.err" "$T/step.out"
  echo
  if [ "$out" != "-" ]; then cp "$T/step.out" "$out"; fi
  return "$code"
}

# The calls into the isolated daemon. The harness scripts refuse any other HOME, PASEO_HOME or port.
daemon() { "$H/daemon.sh" "$@"; }
rpc() { "$H/rpc.mjs" "$@"; }
settings() { "$H/settings.mjs" "$@"; }
mcp() { "$H/mcp.mjs" "$@"; }

# seed_profile: writes config.json with one profile that the plugin did not write, before the daemon
# starts. daemon.sh merges its own keys into this file and keeps daemon.agentProfiles.
SEEDED='{"id":"my-existing-profile","name":"My existing profile","provider":"claude","model":"claude-sonnet-5-5","modeId":"default","notes":"Seeded by the evidence script before the plugin runs."}'
seed_profile() {
  jq -n --argjson p "$SEEDED" '{version: 1, daemon: {agentProfiles: [$p]}}' >"$PASEO_HOME/config.json"
}

# wait_providers: waits up to 90 s until no provider in list_providers is still loading, so the
# marks in the role models file do not depend on how fast a provider starts.
wait_providers() {
  local waited=0 loading
  while [ "$waited" -lt 90 ]; do
    loading=$(mcp list_providers 2>/dev/null | jq -r '[.structuredContent.providers[] | select(.status == "loading") | .id] | join(",")')
    if [ -z "$loading" ]; then
      echo "providers settled after ${waited}s: $(mcp list_providers 2>/dev/null | jq -r '[.structuredContent.providers[] | "\(.id)=\(.status)"] | join(" ")')"
      return 0
    fi
    sleep 2
    waited=$((waited + 2))
  done
  echo "providers still loading after 90s: $loading"
}

# check <text> <command...>: prints PASS when the command succeeds, else FAIL, with the text. Counts the FAILs.
fails=0
check() {
  local text=$1
  shift
  if "$@"; then
    echo "PASS: $text"
  else
    echo "FAIL: $text"
    fails=$((fails + 1))
  fi
}

# run_main <out dir>: runs the script's main with its output in a raw log, then writes the log to
# <out dir>/output.txt with the real home as ~, does the same to each output file there, and
# prints the PASS and FAIL lines. main runs in a subshell, not in a pipe: daemon.sh stop ends each
# process whose environment holds this HOME and that is not its caller, and the reader of a pipe
# would be one.
run_main() {
  local code f
  set +e
  (main) >"$T/output.raw" 2>&1
  code=$?
  set -e
  [ "$code" -eq 0 ] || echo "the run stopped early, exit $code" >>"$T/output.raw"
  redact <"$T/output.raw" >"$1/output.txt"
  for f in "$1"/*; do
    case "$f" in *.sh | *.mjs | */README.md | */GAP.md | *.png | */output.txt) continue ;; esac
    [ -f "$f" ] || continue
    redact <"$f" >"$T/redacted" && cat "$T/redacted" >"$f"
  done
  grep -E '^(PASS|FAIL|fails|the run stopped)' "$1/output.txt"
}
