#!/usr/bin/env bash
# The PNGs of the paseo-pstack settings page, from the Paseo web UI of an isolated daemon.
# Usage, from any folder and any shell: .pr-evidence/design-pstack-plugin-v2-claude/screenshots/run-screenshots.sh
# It makes a new T under /tmp, installs playwright-core 1.61.0 there with HOME=$T/home, runs an
# isolated daemon at HEAD on 127.0.0.1:6852 with PASEO_HOME=$T/paseo, and runs shoot.mjs with the
# Chromium headless shell 1228 from the real ~/.cache/ms-playwright, which it only reads, and a
# browser profile in $T. The install button on the page fetches pstack from GitHub, so it needs network.
source "$(dirname "${BASH_SOURCE[0]}")/../settings-common.sh"
here=$ev_dir/screenshots
NAME=shots
PLAYWRIGHT=playwright-core@1.61.0
SHELL_BIN=$real/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell

cleanup() {
  if [ -d "$T/plugin-src-$NAME" ] && [ -e "$PASEO_HOME/paseo.pid" ]; then daemon stop "$NAME" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

main() {
  echo "# Screenshots of the settings page, $(date -Iseconds), at commit $(git -C "$repo" rev-parse HEAD)"
  echo "T=$T, port $PORT. HOME=\$T/home, PASEO_HOME=\$T/paseo. The real home shows as ~."
  echo
  rm -f "$here"/*.png "$here/network.txt" "$here/page-text.txt"
  mkdir "$T/pw" "$T/browser"
  step "install $PLAYWRIGHT in \$T/pw" - npm --no-update-notifier --no-fund --no-audit install --prefix "$T/pw" "$PLAYWRIGHT"
  step "the browser binary, only read" - stat -c "%s bytes, %A: %n" "$SHELL_BIN"
  step "daemon.sh start" - daemon start "$NAME" "$PORT" HEAD
  wait_providers
  echo
  local code=0
  step "shoot.mjs" - node "$here/shoot.mjs" "$T/pw" "$SHELL_BIN" "$T/browser" "$here" || code=$?
  step "daemon.sh stop" - daemon stop "$NAME"
  echo "listeners on $PORT after the stop: $(ss -ltnH "sport = :$PORT" | wc -l)"
  echo

  echo "## Results"
  local png
  for png in 1-before-install.png 2-after-install.png 3-child-agents.png 4-written-by-this-page.png; do
    check "$png was taken" test -s "$here/$png"
  done
  check "shoot.mjs finished without an error" test "$code" -eq 0
  check "the browser reached nothing but 127.0.0.1:$PORT" bash -c "! grep -E '^[^#].* ALLOW ' '$here/network.txt' | grep -vF ' ws://127.0.0.1:$PORT/'"
  check "the browser's tries at port 6767 were aborted" bash -c "! grep -F ':6767' '$here/network.txt' | grep -v ' ABORT '"
  echo
  echo "fails: $fails"
}

run_main "$here"
