#!/usr/bin/env bash
# Prints one line per entry below <dir>: its type, its mode, its sha256 and its path relative to <dir>.
# It does not follow links. A link's sha256 is that of its target text, a folder's is "-".
# It only reads, so it may read the real home. Compare two runs with diff.
# Usage: treesum.sh <dir>
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

[ $# -eq 1 ] && [ -d "$1" ] || refuse "usage: treesum.sh <dir>"
cd "$1"
find . -mindepth 1 -printf '%y %m %P\0' | LC_ALL=C sort -z -k3 | while IFS= read -r -d '' entry; do
  type=${entry%% *}
  rest=${entry#* }
  mode=${rest%% *}
  file=${rest#* }
  case "$type" in
    f) sum=$(sha256sum <"$file" | cut -d' ' -f1) ;;
    l) sum=$(printf '%s' "$(readlink "$file")" | sha256sum | cut -d' ' -f1) ;;
    *) sum=- ;;
  esac
  printf '%s %s %s %s\n' "$type" "$mode" "$sum" "$file"
done
