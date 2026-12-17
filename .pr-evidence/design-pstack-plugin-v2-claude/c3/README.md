# The role models file on save, criterion 3

This run proves that a save of the settings writes the role models file that the skills read, and that opening an agent does not rewrite that file.

Rerun it from the repository root, in any shell:

```bash
.pr-evidence/design-pstack-plugin-v2-claude/c3/run-c3.sh
```

The script makes a new folder `T` under /tmp and runs every command with `HOME=$T/home` and `PASEO_HOME=$T/paseo`, through `../settings-common.sh`. It starts an isolated daemon at HEAD on 127.0.0.1:6852 with the scripts in `../harness/`. It needs no network. It replaces the outputs in this folder.

The steps:

1. It writes the profile `my-existing-profile` into `config.json` before the daemon starts.
2. It calls `apply-settings` once on the stored settings, with no save. This is step `0-original`, the file that the original settings give.
3. It saves `bug-fix` as `codex/gpt-6.3-astra high`, step `1-save-a`. It then saves `perf-issue` as `codex/gpt-6.3-astra xhigh`, step `2-save-b`, and then the original empty `roleModels`, step `3-original-back`. Each save calls `apply-settings` after it, as the settings page does.
4. It opens a `claude/default` agent in `plan` mode, waits until the agent stops, and archives it. A temp HOME has no provider login, so the agent ends in `error`.
5. It reads `my-existing-profile` again.

The files:

- `output.txt` is the log. It has each command with its exit code and output, and the PASS and FAIL lines at the end.
- `timeline.txt` has the file's mtime and sha256 after each step.
- `role-models-<step>.md` is the file after each step.
- `diff-<from>-to-<to>.diff` compares two of those copies.
- `apply-<step>.json` holds the save result and the `apply-settings` result.
- `settings-*.json`, `profiles-*.json`, `config-seeded.json`, `create-agent.json` and `archive-agent.json` hold the other results.

At 409963b the run gave 22 PASS and 0 FAIL. The file after `3-original-back` has the sha256 of `0-original`. Opening the agent left the file's mtime and sha256 as they were.

The real home before and after the runs is in `../settings-real-home.txt`.
