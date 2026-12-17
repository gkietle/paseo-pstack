#!/usr/bin/env bash
# Starts or stops one isolated Paseo daemon in $PASEO_HOME, with paseo-pstack installed from one commit.
#
#   daemon.sh start <name> <port> <commit>
#   daemon.sh stop <name>
#
# start copies the plugin at <commit> into $PASEO_HOME/../plugin-src-<name> with git archive,
# writes $PASEO_HOME/config.json, starts the daemon on 127.0.0.1:<port>, installs the plugin from
# the copy, waits until the plugin runs, and prints the port and the pid.
# stop stops that daemon, then ends each process left behind whose environment holds this
# PASEO_HOME or this HOME.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage() { refuse "usage: daemon.sh start <name> <port> <commit> | daemon.sh stop <name>"; }

check_name() {
  [[ $1 =~ ^[a-z0-9][a-z0-9-]*$ ]] || refuse "name must be lowercase letters, digits and dashes, got: $1"
}

daemon_pid() {
  node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).pid)' "$PASEO_HOME/paseo.pid"
}

# Settings the brief asks for, merged into any config.json already there, so a restart keeps
# the plugin entry and the profiles that apply-settings wrote.
write_config() {
  node - "$PASEO_HOME/config.json" "$1" <<'EOF'
const fs = require("fs");
const [file, port] = process.argv.slice(2);
const config = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { version: 1 };
config.daemon = {
  ...config.daemon,
  listen: `127.0.0.1:${port}`,
  relay: { enabled: false },
  tools: { ...config.daemon?.tools, enabled: true },
  mcp: { enabled: true, injectIntoAgents: true },
};
config.pluginsEnabled = true;
config.features = {
  ...config.features,
  webUi: { enabled: true },
  dictation: { enabled: false },
  voiceMode: { enabled: false },
};
fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
EOF
}

plugin_status() {
  paseo plugin ls "$plugin_id" --home "$PASEO_HOME" --json 2>/dev/null |
    node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{try{const v=JSON.parse(s);const p=Array.isArray(v)?v.find(x=>x.id===process.argv[1]):v;console.log(p?.status??"missing")}catch{console.log("unreadable")}})' "$plugin_id"
}

start() {
  local name=$1 port=$2 commit=$3
  check_name "$name"
  check_port "$port"
  node "$repo/test/temp-home-guard.ts" --port "$port" >&2 || exit 1
  if [ -e "$PASEO_HOME/paseo.pid" ] && kill -0 "$(daemon_pid)" 2>/dev/null; then
    refuse "a daemon already runs in $PASEO_HOME"
  fi
  local sha src
  sha=$(git -C "$repo" rev-parse --verify "$commit^{commit}") || refuse "not a commit: $commit"
  src="$(dirname "$PASEO_HOME")/plugin-src-$name"
  [ ! -e "$src" ] || refuse "$src already exists; pick another name"
  mkdir "$src"
  git -C "$repo" archive --format=tar "$sha" | tar -x -C "$src"
  write_config "$port"
  paseo daemon start --home "$PASEO_HOME" --timeout 180 >&2
  paseo plugin install "$src" --home "$PASEO_HOME" --json >&2
  local status="" waited=0
  while [ "$waited" -lt 180 ]; do
    status=$(plugin_status)
    case "$status" in running | ready | active) break ;; error | failed | crashed) break ;; esac
    sleep 2
    waited=$((waited + 2))
  done
  case "$status" in
    running | ready | active) ;;
    *)
      paseo plugin logs "$plugin_id" --home "$PASEO_HOME" >&2 || true
      refuse "plugin $plugin_id did not start; status: $status"
      ;;
  esac
  echo "port=$port pid=$(daemon_pid) commit=$sha plugin=$status src=$src"
}

ppid_of() {
  local stat
  stat=$(cat "/proc/$1/stat" 2>/dev/null) || return 1
  stat=${stat##*) }
  set -- $stat
  echo "$2"
}

# True when <pid> is this script or runs below it, such as the pipes of this function.
below_self() {
  local pid=$1
  while [ "$pid" -gt 1 ]; do
    [ "$pid" = "$$" ] && return 0
    pid=$(ppid_of "$pid") || return 1
  done
  return 1
}

# Processes whose environment holds this PASEO_HOME or this HOME, except this script, what runs
# below it, and its callers.
leftovers() {
  local callers=" " pid=$$
  while [ "$pid" -gt 1 ]; do
    callers+="$pid "
    pid=$(ppid_of "$pid") || break
  done
  for dir in /proc/[0-9]*; do
    pid=${dir#/proc/}
    [ -O "$dir" ] || continue
    tr '\0' '\n' 2>/dev/null <"$dir/environ" | grep -qxF -e "PASEO_HOME=$PASEO_HOME" -e "HOME=$HOME" || continue
    [[ $callers == *" $pid "* ]] && continue
    below_self "$pid" && continue
    echo "$pid"
  done
}

stop() {
  local name=$1
  check_name "$name"
  [ -d "$(dirname "$PASEO_HOME")/plugin-src-$name" ] || refuse "no daemon named $name was started in $PASEO_HOME"
  if [ -e "$PASEO_HOME/paseo.pid" ]; then
    daemon_port >/dev/null
    paseo daemon stop --home "$PASEO_HOME" --timeout 30 >&2 || true
  fi
  local left
  left=$(leftovers)
  if [ -n "$left" ]; then
    echo "left behind, sending TERM: $(echo "$left" | while read -r p; do printf '%s(%s) ' "$p" "$(cat "/proc/$p/comm" 2>/dev/null)"; done)" >&2
    echo "$left" | xargs -r kill -TERM 2>/dev/null || true
    sleep 5
    left=$(leftovers)
    if [ -n "$left" ]; then
      echo "still running, sending KILL: $left" | tr '\n' ' ' >&2
      echo "$left" | xargs -r kill -KILL 2>/dev/null || true
    fi
  fi
  left=$(leftovers)
  [ -z "$left" ] || refuse "processes still run: $left"
  echo "stopped $name in $PASEO_HOME"
}

case "${1:-}" in
  start) [ $# -eq 4 ] || usage; start "$2" "$3" "$4" ;;
  stop) [ $# -eq 2 ] || usage; stop "$2" ;;
  *) usage ;;
esac
