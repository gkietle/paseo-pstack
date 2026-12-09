#!/usr/bin/env bash
# Fails when the HTML files in docs/assets/ are not what the generators
# docs/assets/gen_*.py write, or when a second run of the generators changes
# them. Each run deletes the HTML first, so a file that no generator writes
# is missing after it.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
snap=$(mktemp -d)
trap 'rm -rf "$snap"' EXIT

# run <name>: copies the HTML aside, reruns every generator, and compares.
run() {
  rm -rf "$snap/html" && mkdir "$snap/html"
  cp docs/assets/*.html "$snap/html/" 2>/dev/null || true
  rm -f docs/assets/*.html
  for g in docs/assets/gen_*.py; do
    python3 -E -S "$g" || { echo "FAIL $g: exit $? ($1 run)"; exit 1; }
  done
  local f name out
  out=$(
    for f in "$snap"/html/*.html docs/assets/*.html; do
      [[ -e $f ]] || continue
      name=docs/assets/$(basename "$f")
      if [[ ! -e $name ]]; then
        echo "FAIL $name: no generator writes it ($1 run)"
      elif [[ ! -e $snap/html/$(basename "$f") ]]; then
        echo "FAIL $name: a generator writes it, but it was not there ($1 run)"
      elif ! cmp -s "$snap/html/$(basename "$f")" "$name"; then
        echo "FAIL $name: differs from what its generator writes ($1 run)"
      fi
    done | sort -u
  )
  if [[ -n $out ]]; then
    echo "$out"
    echo "Edit a generator in docs/assets/, never the HTML it writes. Then run"
    echo "  for g in docs/assets/gen_*.py; do python3 \"\$g\"; done"
    echo "and commit the HTML it writes."
    exit 1
  fi
}

run first
run second
echo "ok   docs/assets/*.html match their generators, and a second run changes nothing"
