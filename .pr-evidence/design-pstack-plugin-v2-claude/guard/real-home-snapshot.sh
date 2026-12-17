#!/usr/bin/env bash
# Prints the state of the real home that an evidence run must not change. It only reads.
# The real home comes from the password database, not from $HOME.
# Usage: real-home-snapshot.sh > before.txt; later run it again and diff the two files.
set -uo pipefail
home=$(getent passwd "$(id -u)" | cut -d: -f6)
sum() { if [ -e "$1" ]; then sha256sum "$1" | cut -d' ' -f1; else echo missing; fi; }
echo "real home: $home"
echo "~/.agents/skills entries: $(find "$home/.agents/skills" -mindepth 1 -maxdepth 1 | wc -l)"
echo "~/.agents/skills names sha256: $(find "$home/.agents/skills" -mindepth 1 -maxdepth 1 -printf '%f\n' | LC_ALL=C sort | sha256sum | cut -d' ' -f1)"
echo "~/.agents/.skill-lock.json sha256: $(sum "$home/.agents/.skill-lock.json")"
# Counts and a hash only: the names in ~/.local/state are private, and the evidence is public.
echo "~/.local/state entries: $(find "$home/.local/state" -mindepth 1 -maxdepth 1 | wc -l)"
echo "~/.local/state names sha256: $(find "$home/.local/state" -mindepth 1 -maxdepth 1 -printf '%f\n' | LC_ALL=C sort | sha256sum | cut -d' ' -f1)"
echo "~/.claude/agents entries:"
find "$home/.claude/agents" -mindepth 1 -maxdepth 1 -printf '  %y %f\n' | LC_ALL=C sort
for f in poteto-agent.md comment-sicko.md; do
  echo "~/.claude/agents/$f sha256: $(sum "$home/.claude/agents/$f")"
done
echo "~/.paseo/config.json sha256: $(sum "$home/.paseo/config.json")"
echo "listener on 127.0.0.1:6767: $(ss -ltnpH 'sport = :6767' | grep -o 'pid=[0-9]*' | sort -u | tr '\n' ' ')"
