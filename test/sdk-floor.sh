#!/usr/bin/env bash
# Typechecks the plugin against one @getpaseo/plugin release in a scratch copy.
# Usage: test/sdk-floor.sh [version]. The default is the floor in paseo-plugin.json's
# requirements.paseo. Exit 0 means every API the plugin uses exists in that release.
# It refuses to run unless HOME and PASEO_HOME are temp folders, because npm install writes under HOME.
set -euo pipefail
src=$(cd "$(dirname "$0")/.." && pwd)
node "$src/test/temp-home-guard.ts"
floor=$(node -p 'require(process.argv[1]).requirements.paseo.replace(/^>=/, "")' "$src/paseo-plugin.json")
version=${1:-$floor}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
(cd "$src" && tar --exclude=node_modules --exclude=.git --exclude=pstack -cf - .) | tar -xf - -C "$work"
cd "$work"
node -e '
  const fs = require("node:fs");
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  pkg.devDependencies["@getpaseo/plugin"] = process.argv[1];
  fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2));
' "$version"
rm -f package-lock.json
npm install --no-audit --no-fund --loglevel=error >/dev/null
echo "@getpaseo/plugin $(node -p 'require("./node_modules/@getpaseo/plugin/package.json").version')"
npx tsc --noEmit
