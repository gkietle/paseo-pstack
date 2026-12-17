# Every script in this folder sources this file first. The .mjs scripts run it as `lib.sh <command...>`.
#
# It refuses unless the caller set HOME and PASEO_HOME and they pass test/temp-home-guard.ts.
# Before that, it runs the calling script again, or <command...>, under `env -i` with only
# PATH, LANG, HOME, PASEO_HOME, and GITHUB_TOKEN when it is set. So every command below it
# sees no variable that points into the real home.

harness_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
repo=$(cd "$harness_dir/../../.." && pwd)
plugin_id=paseo-pstack
live_port=6767

refuse() {
  echo "REFUSE: $*" >&2
  exit 1
}

if [ -z "${HOME:-}" ] || [ -z "${PASEO_HOME:-}" ]; then
  refuse "set HOME and PASEO_HOME to folders under /tmp before you run this"
fi

# Bash itself exports PWD, SHLVL, _ and OLDPWD.
extra=$(compgen -e | grep -vxE 'PATH|LANG|HOME|PASEO_HOME|GITHUB_TOKEN|PWD|SHLVL|_|OLDPWD' || true)
if [ -n "$extra" ]; then
  keep=(PATH="$PATH" LANG="${LANG:-C.UTF-8}" HOME="$HOME" PASEO_HOME="$PASEO_HOME")
  if [ -n "${GITHUB_TOKEN:-}" ]; then keep+=(GITHUB_TOKEN="$GITHUB_TOKEN"); fi
  if [ "${BASH_SOURCE[0]}" = "$0" ]; then
    exec env -i "${keep[@]}" bash "${BASH_SOURCE[0]}" "$@"
  fi
  exec env -i "${keep[@]}" bash "${BASH_SOURCE[1]}" "$@"
fi

node "$repo/test/temp-home-guard.ts" >&2 || exit 1

# check_port <port>: refuses the live daemon's port and anything outside 6800 to 6899.
check_port() {
  case "$1" in
    "$live_port") refuse "port $live_port is the live daemon's port" ;;
    68[0-9][0-9]) ;;
    *) refuse "port must be from 6800 to 6899, got: $1" ;;
  esac
}

# daemon_port: the port of the daemon in $PASEO_HOME, from its pid file, after the same checks.
daemon_port() {
  local listen
  listen=$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).listen)' "$PASEO_HOME/paseo.pid" 2>/dev/null) ||
    refuse "no daemon runs in $PASEO_HOME"
  case "$listen" in
    127.0.0.1:*) ;;
    *) refuse "the daemon in $PASEO_HOME listens on $listen, not on 127.0.0.1" ;;
  esac
  check_port "${listen#127.0.0.1:}"
  echo "${listen#127.0.0.1:}"
}

# Run as a program: the checks above passed, so run the command.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  exec "$@"
fi
