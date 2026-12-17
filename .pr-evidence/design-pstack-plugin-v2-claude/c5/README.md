# Criterion 5: re-sync, Update, name clash and failed fetch

Acceptance criterion 5 of the V2 PR says that re-syncing never re-adds a deleted skill and never touches other skills. `run-c5.sh` proves it on an isolated Paseo daemon in a temp HOME. It also shows what Update, a name clash and a failed fetch do. The run in `c5-output.txt` passed all 48 checks.

## Rerun

From the repository root, in your normal shell:

```bash
.pr-evidence/design-pstack-plugin-v2-claude/c5/run-c5.sh 6851
```

The script makes a new `T=$(mktemp -d /tmp/pstack-v2-c5.XXXXXX)` and runs each script of `harness/` as `env -i PATH LANG HOME=$T/home PASEO_HOME=$T/paseo`, so `test/temp-home-guard.ts` checks every command. The script starts the daemon from HEAD on port 6851. It needs network access to GitHub. It writes only below `$T` and into this folder, and it overwrites the files listed below.

## Files

| File | What it holds |
|---|---|
| `run-c5.sh` | The script. |
| `c5-output.txt` | The full run, with one `PASS` or `FAIL` line per check. The real home shows as `~`. |
| `rpc/<step>-<method>.json` | The JSON result of each RPC call. |
| `03-backup-manifest.json`, `06-backup-manifest.json` | The backup manifests of the installs in steps 3 and 6. |
| `diff-04-05-agents.txt`, `diff-04-05-state.txt` | The treesum diffs of `.agents` and of the plugin's state folder across the re-sync. |
| `diff-05-06-agents.txt` | The treesum diff of `.agents` across Update. |
| `diff-06-07-agents.txt`, `diff-06-07-state.txt` | The treesum diffs across the failed fetch. |
| `real-home-snapshot.txt` | The diff of `../guard/real-home-snapshot.sh` before the first run and after the last run of this evidence. |

## What each step proves

1. **Seed.** The temp HOME gets two skills of the user, `my-notes` and `team-deploy`, then `bro`, a folder with a pstack skill's name and no marker, then `correct`. A `.skill-lock.json` in the shape of a real version 3 lock file, with made-up values, lists `correct` and `team-deploy`.
2. **Start.** `check-upstream` reports `aa9d1df` as the reviewed commit, which is `pstack.pin`. `install-status` reports nothing installed.
3. **First install of the older commit `eb55343`.** 58 skills are `added` and carry a `.paseo-pstack-install` marker. `bro` is a `clash` because the plugin did not install it. `correct` is a `clash` because the lock file lists it. The four seeded folders and the lock file keep the same bytes, and neither clash folder gets a marker. The run writes a backup that holds only a manifest. Its `copies` list is empty and its `creates` list names each added folder.
4. **Delete.** The script deletes the installed skill `how`, which both commits have.
5. **Re-sync of the same commit.** This step proves criterion 5. `how` is `kept-deleted` and stays absent. Every other pstack skill is `unchanged`. The `.agents` treesum is identical to step 4, so the run wrote nothing under `.agents`. Only `state.json` changed, and it now records `how` as `deleted`. `backup` is null and no backup folder appears.
6. **Update to the reviewed commit `aa9d1df`.** `no-prose`, the one new upstream skill, is `added`. `poteto-help`, `poteto-mode` and `pstack` are `updated`. The backup holds exactly those three folders, each with the content it had in step 5, and its manifest lists them under `copies` with `fromCommit` `eb55343` and `toCommit` `aa9d1df`. The other 54 skills keep the same bytes and modes. `how` is still `kept-deleted`. `bro` and `correct` are still a `clash`. The four seeded folders and the lock file keep the bytes they had in step 1.
7. **Failed fetch of commit `0000000`.** `install-skills` returns `kind: "error"` with the message `upstream has no commit 0000000000000000000000000000000000000000. The installed skills were not changed.` `install-status` matches step 6 byte for byte. Both treesums match step 6. The run leaves no staging folder in `.agents`, no new backup and no build folder.
8. **Stop.** The daemon stops and nothing listens on the port.
9. **Real home.** `real-home-snapshot.sh` prints the same output before and after the run.
