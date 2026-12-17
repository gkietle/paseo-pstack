#!/usr/bin/env bash
# Proves that the guard and the evidence scripts refuse the real home, and that they work in a temp home.
# Run it from the repository root in your normal shell: section b runs in that environment on purpose.
# Usage: run-proof.sh <port from 6800 to 6899> [<earlier snapshot>] > guard-proof.txt
# With <earlier snapshot>, an output of real-home-snapshot.sh, section e compares against it too.
# It writes only below a new mktemp folder in /tmp. npm's cache and logs go there too.
# The output shows the real home as ~ and the value of CLAUDE_CONFIG_DIR by its name, so it holds
# no account name. The checks themselves compare the real paths.
set -uo pipefail
port=${1:?usage: run-proof.sh <port> [<earlier snapshot>]}
earlier=${2:-}
here=.pr-evidence/design-pstack-plugin-v2-claude
H=$here/harness
T=$(mktemp -d /tmp/pstack-v2-guard-proof.XXXXXX)
mkdir "$T/home" "$T/paseo"
real=$(getent passwd "$(id -u)" | cut -d: -f6)

# run <label> <command text>: prints the command as written, the time, the exit code and the output.
run() {
  echo "### $1"
  echo "\$ $2"
  echo "time: $(date -Iseconds)"
  local out code
  out=$(eval "$2" 2>&1)
  code=$?
  echo "exit: $code"
  printf '%s\n\n' "$out"
}

daemons() { pgrep -d' ' -x 'Paseo Daemon'; }

literal() { printf '%s' "$1" | sed 's/[][\\.*^$|]/\\&/g'; }
redact() {
  if [ -n "${CLAUDE_CONFIG_DIR:-}" ]; then
    sed "s|$(literal "$CLAUDE_CONFIG_DIR")|\$CLAUDE_CONFIG_DIR|g; s|$(literal "$real")|~|g"
  else
    sed "s|$(literal "$real")|~|g"
  fi
}

main() {
echo "# Guard proof, $(date -Iseconds), at commit $(git rev-parse HEAD)"
echo "T=$T. real is the real home from the password database. The output shows it as ~."
echo
echo "## a. The real home before"
run "snapshot" "$here/guard/real-home-snapshot.sh | tee \$T/before.txt"

echo "## b. The inherited environment: the real HOME and PASEO_HOME"
run "the guard refuses" "node test/temp-home-guard.ts"
run "npm test refuses before any test runs" \
  "npm_config_cache=\$T/npm-cache npm_config_logs_dir=\$T/npm-logs npm --no-update-notifier test"
before=$(daemons)
run "daemon.sh start refuses" "$H/daemon.sh start proof $port HEAD"
run "and starts no process" "ss -ltnH 'sport = :$port' | wc -l; ls -d \"\$real/plugin-src-proof\" 2>&1; echo \"Paseo Daemon pids before: $before\"; echo \"Paseo Daemon pids after:  \$(daemons)\""

echo "## c. Each refusal on its own, with everything else safe"
ln -s "$real" "$T/link-home"
ln -s "$real/.paseo" "$T/link-paseo"
E='env -i PATH="$PATH" LANG=C.UTF-8'
run "HOME unset" "$E PASEO_HOME=\$T/paseo node test/temp-home-guard.ts"
run "PASEO_HOME unset" "$E HOME=\$T/home node test/temp-home-guard.ts"
run "a /tmp link to the real home as HOME" "$E HOME=\$T/link-home PASEO_HOME=\$T/paseo node test/temp-home-guard.ts"
run "a /tmp link to the real ~/.paseo as PASEO_HOME" "$E HOME=\$T/home PASEO_HOME=\$T/link-paseo node test/temp-home-guard.ts"
run "CLAUDE_CONFIG_DIR in the real home with a temp HOME" \
  "$E HOME=\$T/home PASEO_HOME=\$T/paseo CLAUDE_CONFIG_DIR=\$real/.claude node test/temp-home-guard.ts"
run "port 6767" "$E HOME=\$T/home PASEO_HOME=\$T/paseo node test/temp-home-guard.ts --port 6767"
run "daemon.sh with port 6767" "$E HOME=\$T/home PASEO_HOME=\$T/paseo $H/daemon.sh start proof 6767 HEAD"

echo "## d. The positive control: a temp HOME and PASEO_HOME"
S="$E HOME=\$T/home PASEO_HOME=\$T/paseo"
run "the guard passes" "$S node test/temp-home-guard.ts --port $port"
run "npm test passes (the guard line and the counts)" "$S npm test 2>&1 | grep -E '^(OK|REFUSE)|^ℹ (tests|suites|pass|fail|cancelled|skipped|todo)'"
run "daemon.sh start" "$S $H/daemon.sh start smoke $port HEAD"
run "rpc.mjs install-status" "$S $H/rpc.mjs install-status"
run "mcp.mjs list_profiles" "$S $H/mcp.mjs list_profiles"
run "daemon.sh stop" "$S $H/daemon.sh stop smoke"
run "nothing listens on the port" "ss -ltnH 'sport = :$port' | wc -l"

echo "## e. The real home after"
run "snapshot" "$here/guard/real-home-snapshot.sh > \$T/after.txt; diff \$T/before.txt \$T/after.txt && echo 'same as section a'"
if [ -n "$earlier" ]; then
  cp "$earlier" "$T/earlier.txt"
  run "against the earlier snapshot from $(date -Iseconds -r "$earlier")" "diff \$T/earlier.txt \$T/after.txt && echo 'same as the earlier snapshot'"
fi
}

main | redact
