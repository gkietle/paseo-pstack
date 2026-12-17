#!/usr/bin/env bash
# Proves acceptance criterion 5 of the V2 PR on an isolated daemon in a temp HOME: re-syncing never
# re-adds a deleted skill and never touches other skills. It also shows what Update, a name clash and
# a failed fetch do.
#
# Run it from the repository root in your normal shell:
#   .pr-evidence/design-pstack-plugin-v2-claude/c5/run-c5.sh [<port>]
# The port defaults to 6851. It makes a new T=$(mktemp -d /tmp/pstack-v2-c5.XXXXXX) and runs every
# harness command as env -i PATH LANG HOME=$T/home PASEO_HOME=$T/paseo. It writes only below $T and
# into this folder: c5-output.txt, rpc/*.json, the backup manifest and the treesum diffs. The output
# shows the real home as ~.
set -uo pipefail
port=${1:-6851}
here=.pr-evidence/design-pstack-plugin-v2-claude
H=$here/harness
out=$here/c5
[ -x "$H/daemon.sh" ] || { echo "run this from the repository root" >&2; exit 1; }

OLD=eb55343ae3a4756eb49fee9367d1e870992414b4
REVIEWED=aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb
ZERO=0000000000000000000000000000000000000000
DELETED=how
SEEDED='^(skills/(my-notes|team-deploy|bro|correct)(/|$)|\.skill-lock\.json$)'

T=$(mktemp -d /tmp/pstack-v2-c5.XXXXXX)
mkdir "$T/home" "$T/paseo" "$T/sums"
E=(env -i PATH="$PATH" LANG=C.UTF-8 HOME="$T/home" PASEO_HOME="$T/paseo")
A=$T/home/.agents
STATE=$T/home/.local/state/paseo-pstack
DATA=$T/paseo/plugin-data/paseo-pstack
real=$(getent passwd "$(id -u)" | cut -d: -f6)
fails=0

literal() { printf '%s' "$1" | sed 's/[][\\.*^$|]/\\&/g'; }
redact() { sed "s|$(literal "$real")|~|g"; }

check() {
  local name=$1
  shift
  if "$@" >/dev/null 2>&1; then echo "PASS $name"; else echo "FAIL $name"; fails=$((fails + 1)); fi
}

# rpc <step> <method> [json]: calls the RPC, keeps its JSON in rpc/<step>-<method>.json and prints it.
rpc() {
  local file="$out/rpc/$1-$2.json"
  echo "\$ rpc.mjs $2 ${3:-}"
  "${E[@]}" "$H/rpc.mjs" "$2" ${3:+"$3"} >"$file" 2>"$T/rpc.err"
  echo "exit: $?"
  cat "$file" "$T/rpc.err"
}

# q <file> <js expression over r, the parsed file>: prints the value; exits 1 when it is false.
# The expressions are the fixed checks written in this script; eval runs nothing from the files.
q() {
  "${E[@]}" node -e '
    const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const v = eval(process.argv[2]);
    if (typeof v !== "boolean") console.log(typeof v === "string" ? v : JSON.stringify(v));
    process.exit(v === false ? 1 : 0);' "$1" "$2"
}
names() { q "$out/rpc/$1-install-skills.json" "r.skills.filter(s => s.action === '$2').map(s => s.name).join(' ')"; }

sum() { "${E[@]}" "$H/treesum.sh" "$1"; }
snap() {
  sum "$A" >"$T/sums/$1-agents.txt"
  if [ -d "$STATE" ]; then sum "$STATE" >"$T/sums/$1-state.txt"; else : >"$T/sums/$1-state.txt"; fi
}
seeded() { awk -v re="$SEEDED" '$4 ~ re' "$T/sums/$1-agents.txt"; }
# skill <step> <name>: the treesum lines below one skill folder, with paths relative to it.
skill() { awk -v n="skills/$2/" 'index($4, n) == 1 { $4 = substr($4, length(n) + 1); print }' "$T/sums/$1-agents.txt"; }
content() { cut -d' ' -f1,3-; }
# backed_up <backup> <names...>: each folder in the backup has the content (type, sha256, path) of step 5.
backed_up() {
  local backup=$1 n
  shift
  for n in "$@"; do
    [ -d "$backup/skills/$n" ] || return 1
    diff <(skill 05 "$n" | content) <(sum "$backup/skills/$n" | content) >&2 || return 1
  done
}
# kept <names...>: each folder is byte-identical, modes included, from step 5 to step 6.
kept() {
  local n
  for n in "$@"; do diff <(skill 05 "$n") <(skill 06 "$n") >&2 || return 1; done
}
same() { cmp -s "$1" "$2"; }
absent() { [ ! -e "$1" ]; }
backups() { find "$DATA/backups" -mindepth 1 -maxdepth 1 2>/dev/null | wc -l; }
builds_empty() { [ -z "$(find "$DATA/builds" -mindepth 1 2>/dev/null)" ]; }
# changed_only <diff file> <allowed regex>: every changed path in the diff matches the regex.
changed_only() { ! grep -E '^[<>]' "$1" | awk '{print $5}' | grep -vqE "$2"; }

seed() {
  mkdir -p "$A/skills/my-notes" "$A/skills/team-deploy" "$A/skills/bro" "$A/skills/correct"
  printf -- '---\nname: my-notes\ndescription: Notes the user keeps for their own work.\n---\n\nKeep notes in notes.md.\n' >"$A/skills/my-notes/SKILL.md"
  printf -- '---\nname: team-deploy\ndescription: How the team deploys its services.\n---\n\nDeploy from main only.\n' >"$A/skills/team-deploy/SKILL.md"
  printf -- '---\nname: bro\ndescription: A skill of the user that has a pstack skill name.\n---\n\nThis bro is not pstack.\n' >"$A/skills/bro/SKILL.md"
  printf -- '---\nname: correct\ndescription: A skill that the skills CLI installed.\n---\n\nInstalled by npx skills.\n' >"$A/skills/correct/SKILL.md"
  # The shape of a real ~/.agents/.skill-lock.json, version 3, with made-up values.
  cat >"$A/.skill-lock.json" <<'EOF'
{
  "version": 3,
  "skills": {
    "correct": {
      "source": "example-org/example-skills",
      "sourceType": "github",
      "sourceUrl": "https://github.com/example-org/example-skills.git",
      "skillPath": "skills/correct/SKILL.md",
      "skillFolderHash": "1111111111111111111111111111111111111111",
      "commit": "2222222222222222222222222222222222222222",
      "installedAt": "2026-01-02T03:04:05.000Z",
      "updatedAt": "2026-01-02T03:04:05.000Z"
    },
    "team-deploy": {
      "source": "example-org/team-skills",
      "sourceType": "github",
      "sourceUrl": "https://github.com/example-org/team-skills.git",
      "skillPath": "skills/team-deploy/SKILL.md",
      "skillFolderHash": "3333333333333333333333333333333333333333",
      "commit": "4444444444444444444444444444444444444444",
      "installedAt": "2026-01-02T03:04:05.000Z",
      "updatedAt": "2026-01-02T03:04:05.000Z"
    }
  },
  "dismissed": {
    "findSkillsPrompt": true
  },
  "lastSelectedAgents": [
    "claude-code",
    "codex"
  ]
}
EOF
}

main() {
  echo "# Criterion 5 run, $(date -Iseconds), at commit $(git rev-parse HEAD)"
  echo "T=$T, port $port. The output shows the real home as ~."
  echo
  echo "## 0. The real home before"
  "$here/guard/real-home-snapshot.sh" >"$T/real-home-before.txt"
  cat "$T/real-home-before.txt"
  echo

  echo "## 1. Seed the temp HOME"
  seed
  snap 01
  cat "$T/sums/01-agents.txt"
  echo

  echo "## 2. Start the daemon at HEAD on $port"
  "${E[@]}" "$H/daemon.sh" start c5 "$port" HEAD 2>"$T/daemon-start.err" || { cat "$T/daemon-start.err"; echo "FAIL 02 the daemon did not start"; "${E[@]}" "$H/daemon.sh" stop c5; exit 1; }
  rpc 02 check-upstream
  rpc 02 install-status
  check "02 check-upstream: reviewed is the pin $REVIEWED" q "$out/rpc/02-check-upstream.json" "r.reviewed.commit === '$REVIEWED'"
  check "02 install-status: nothing installed yet" q "$out/rpc/02-install-status.json" "r.installed === null"
  echo

  echo "## 3. Install the older commit $OLD"
  rpc 03 install-skills "{\"commit\":\"$OLD\"}"
  rpc 03 install-status
  snap 03
  local f3=$out/rpc/03-install-skills.json
  echo "added: $(names 03 added | wc -w), clash: $(names 03 clash)"
  check "03 install-skills: done at $OLD" q "$f3" "r.kind === 'done' && r.commit === '$OLD'"
  check "03 every pstack skill is added except bro and correct" q "$f3" "r.skills.every(s => ['bro','correct'].includes(s.name) ? s.action === 'clash' : s.action === 'added')"
  check "03 bro and correct are clash" q "$f3" "['bro','correct'].every(n => r.skills.some(s => s.name === n && s.action === 'clash'))"
  check "03 my-notes and team-deploy are not in the result" q "$f3" "!r.skills.some(s => ['my-notes','team-deploy'].includes(s.name))"
  check "03 each added folder has a .paseo-pstack-install marker" bash -c 'for n in '"$(names 03 added)"'; do [ -f "'"$A"'/skills/$n/.paseo-pstack-install" ] || exit 1; done'
  check "03 bro and correct have no marker" bash -c '[ ! -e "'"$A"'/skills/bro/.paseo-pstack-install" ] && [ ! -e "'"$A"'/skills/correct/.paseo-pstack-install" ]'
  seeded 01 >"$T/seeded-01.txt"
  seeded 03 >"$T/seeded-03.txt"
  check "03 my-notes, team-deploy, bro, correct and .skill-lock.json are byte-identical to step 1" same "$T/seeded-01.txt" "$T/seeded-03.txt"
  check "03 install-status: installed commit is $OLD" q "$out/rpc/03-install-status.json" "r.installed?.commit === '$OLD'"
  check "03 no staging folder left in .agents" absent "$A/.paseo-pstack-staging"
  local m3
  m3=$(q "$f3" "r.backup ?? ''")/manifest.json
  if [ -f "$m3" ]; then cp "$m3" "$out/03-backup-manifest.json"; fi
  check "03 the first install's backup copies nothing and lists each added folder in creates" q "$m3" "
    r.copies.length === 0 && r.state === null && r.fromCommit === null &&
    JSON.stringify(r.creates.map(c => c.folder.split('/').pop()).sort()) === JSON.stringify('$(names 03 added)'.split(' ').sort())"
  echo "backups after step 3: $(backups)"
  echo

  echo "## 4. Delete the installed skill $DELETED"
  check "04 $DELETED was added in step 3" q "$f3" "r.skills.some(s => s.name === '$DELETED' && s.action === 'added')"
  check "04 $DELETED is in the reviewed commit too (pstack/skills/$DELETED in the port at HEAD)" git cat-file -e "HEAD:pstack/skills/$DELETED/SKILL.md"
  rm -rf "$A/skills/$DELETED"
  snap 04
  local backups4
  backups4=$(backups)
  echo "backups after step 4: $backups4"
  echo

  echo "## 5. Re-sync: install $OLD again"
  rpc 05 install-skills "{\"commit\":\"$OLD\"}"
  rpc 05 install-status
  snap 05
  local f5=$out/rpc/05-install-skills.json
  diff "$T/sums/04-agents.txt" "$T/sums/05-agents.txt" >"$out/diff-04-05-agents.txt"
  diff "$T/sums/04-state.txt" "$T/sums/05-state.txt" >"$out/diff-04-05-state.txt"
  echo "--- diff-04-05-agents.txt"
  cat "$out/diff-04-05-agents.txt"
  echo "--- diff-04-05-state.txt"
  cat "$out/diff-04-05-state.txt"
  echo "--- the state.json entry for $DELETED after step 5"
  q "$STATE/state.json" "r.skills['$DELETED']"
  check "05 install-skills: done at $OLD" q "$f5" "r.kind === 'done' && r.commit === '$OLD'"
  check "05 $DELETED is kept-deleted" q "$f5" "r.skills.some(s => s.name === '$DELETED' && s.action === 'kept-deleted')"
  check "05 $DELETED is still absent" absent "$A/skills/$DELETED"
  check "05 bro and correct are clash" q "$f5" "['bro','correct'].every(n => r.skills.some(s => s.name === n && s.action === 'clash'))"
  check "05 every other skill is unchanged" q "$f5" "r.skills.every(s => ['$DELETED','bro','correct'].includes(s.name) || s.action === 'unchanged')"
  check "05 the .agents treesum is identical to step 4 (diff-04-05-agents.txt empty)" same "$T/sums/04-agents.txt" "$T/sums/05-agents.txt"
  check "05 the state folder changed only in state.json" changed_only "$out/diff-04-05-state.txt" '^state\.json$'
  check "05 state.json records $DELETED as deleted" q "$STATE/state.json" "r.skills['$DELETED']?.status === 'deleted'"
  check "05 no backup was made (backup is null)" q "$f5" "r.backup === null"
  check "05 no backup folder was added" test "$(backups)" -eq "$backups4"
  check "05 no staging folder left in .agents" absent "$A/.paseo-pstack-staging"
  echo

  echo "## 6. Update: install the reviewed commit $REVIEWED"
  rpc 06 install-skills "{\"commit\":\"$REVIEWED\"}"
  rpc 06 install-status
  snap 06
  local f6=$out/rpc/06-install-skills.json backup manifest
  backup=$(q "$f6" "r.backup ?? ''")
  manifest=$backup/manifest.json
  if [ -f "$manifest" ]; then cp "$manifest" "$out/06-backup-manifest.json"; fi
  diff "$T/sums/05-agents.txt" "$T/sums/06-agents.txt" >"$out/diff-05-06-agents.txt"
  echo "--- diff-05-06-agents.txt: $(grep -c '^[<>]' "$out/diff-05-06-agents.txt") changed lines, in diff-05-06-agents.txt"
  echo "--- backup manifest (06-backup-manifest.json)"
  cat "$out/06-backup-manifest.json" 2>/dev/null || echo "no manifest at $manifest"
  echo
  local added updated unchanged removed
  added=$(names 06 added)
  updated=$(names 06 updated)
  unchanged=$(names 06 unchanged)
  removed=$(names 06 removed)
  echo "added: $added"
  echo "updated: $updated"
  echo "removed: $removed"
  echo "unchanged: $(echo "$unchanged" | wc -w) skills"
  check "06 install-skills: done at $REVIEWED" q "$f6" "r.kind === 'done' && r.commit === '$REVIEWED'"
  check "06 no-prose is added" q "$f6" "r.skills.some(s => s.name === 'no-prose' && s.action === 'added')"
  check "06 the added skills are exactly those not in the step 3 result" q "$f6" "
    const old = new Set(JSON.parse(require('fs').readFileSync('$f3', 'utf8')).skills.map(s => s.name));
    r.skills.every(s => (s.action === 'added') === !old.has(s.name))"
  check "06 at least one skill is updated" test -n "$updated"
  check "06 the manifest copies list exactly the updated folders" q "$manifest" "
    JSON.stringify(r.copies.map(c => c.backup).sort()) === JSON.stringify('$updated'.split(' ').filter(Boolean).map(n => 'skills/' + n).sort())"
  # shellcheck disable=SC2086
  check "06 each updated folder is in the backup, with the content it had in step 5" backed_up "$backup" $updated
  check "06 the manifest records the move from $OLD to $REVIEWED" q "$manifest" "r.fromCommit === '$OLD' && r.toCommit === '$REVIEWED'"
  check "06 $DELETED is kept-deleted" q "$f6" "r.skills.some(s => s.name === '$DELETED' && s.action === 'kept-deleted')"
  check "06 $DELETED is still absent" absent "$A/skills/$DELETED"
  check "06 bro and correct are clash" q "$f6" "['bro','correct'].every(n => r.skills.some(s => s.name === n && s.action === 'clash'))"
  seeded 06 >"$T/seeded-06.txt"
  check "06 my-notes, team-deploy, bro, correct and .skill-lock.json are byte-identical to step 1" same "$T/seeded-01.txt" "$T/seeded-06.txt"
  # shellcheck disable=SC2086
  check "06 each unchanged skill is byte-identical to step 5" kept $unchanged
  check "06 install-status: installed commit is $REVIEWED" q "$out/rpc/06-install-status.json" "r.installed?.commit === '$REVIEWED'"
  check "06 no staging folder left in .agents" absent "$A/.paseo-pstack-staging"
  echo

  echo "## 7. Failed fetch: install $ZERO"
  local backups6
  backups6=$(backups)
  rpc 07 install-skills "{\"commit\":\"$ZERO\"}"
  rpc 07 install-status
  snap 07
  diff "$T/sums/06-agents.txt" "$T/sums/07-agents.txt" >"$out/diff-06-07-agents.txt"
  diff "$T/sums/06-state.txt" "$T/sums/07-state.txt" >"$out/diff-06-07-state.txt"
  check "07 install-skills returns an error" q "$out/rpc/07-install-skills.json" "r.kind === 'error' && r.message.length > 0"
  check "07 install-status is unchanged from step 6" same "$out/rpc/06-install-status.json" "$out/rpc/07-install-status.json"
  check "07 the .agents treesum is identical to step 6 (diff-06-07-agents.txt empty)" same "$T/sums/06-agents.txt" "$T/sums/07-agents.txt"
  check "07 the state folder is identical to step 6 (diff-06-07-state.txt empty)" same "$T/sums/06-state.txt" "$T/sums/07-state.txt"
  check "07 no staging folder left in .agents" absent "$A/.paseo-pstack-staging"
  check "07 no backup folder was added" test "$(backups)" -eq "$backups6"
  check "07 no build folder left in the plugin data" builds_empty
  echo

  echo "## 8. Stop the daemon"
  "${E[@]}" "$H/daemon.sh" stop c5
  echo "exit: $?"
  check "08 nothing listens on $port" bash -c "[ \"\$(ss -ltnH 'sport = :$port' | wc -l)\" = 0 ]"
  echo

  echo "## 9. The real home after"
  "$here/guard/real-home-snapshot.sh" >"$T/real-home-after.txt"
  if diff "$T/real-home-before.txt" "$T/real-home-after.txt"; then echo "real home: same"; else echo "real home: DIFFERS"; fi
  check "09 the real home is the same as before the run" same "$T/real-home-before.txt" "$T/real-home-after.txt"
  echo
  echo "fails: $fails"
}

mkdir -p "$out/rpc"
main 2>&1 | redact | tee "$out/c5-output.txt"
