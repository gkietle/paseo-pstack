# The Agent profiles, criterion 4

This run proves that the Agent profiles `poteto-agent` and `comment-sicko` appear in `list_profiles` with the right modes once pstack is installed, and that a profile the plugin did not write stays as it was.

Rerun it from the repository root, in any shell:

```bash
.pr-evidence/design-pstack-plugin-v2-claude/c4/run-c4.sh
```

The script makes a new folder `T` under /tmp and runs every command with `HOME=$T/home` and `PASEO_HOME=$T/paseo`, through `../settings-common.sh`. It starts an isolated daemon at HEAD on 127.0.0.1:6852 with the scripts in `../harness/`. The install fetches pstack from GitHub, so the run needs network. It replaces the outputs in this folder.

The steps:

1. It writes the profile `my-existing-profile` into `config.json` before the daemon starts.
2. Before any install, it calls `apply-settings` and `list_profiles`. This is step `0-before-install`.
3. It calls `install-skills` with the reviewed commit, aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb.
4. It saves `childMode` as `no-wider`, then `full-access`, then `no-wider`. These are steps `1-no-wider`, `2-full-access` and `3-no-wider`. Each save calls `apply-settings` after it, as the settings page does. After each step it reads `list_profiles`, the profiles in `config.json` and the role models file.

The profiles after each step:

| step | poteto-agent | comment-sicko | my-existing-profile |
|---|---|---|---|
| 0-before-install | not written, `skills-missing` | not written, `skills-missing` | unchanged |
| 1-no-wider | `acceptEdits` | `plan` | unchanged |
| 2-full-access | `bypassPermissions` | `plan` | unchanged |
| 3-no-wider | `acceptEdits` | `plan` | unchanged |

Both profiles are `claude/claude-opus-5-5`. `poteto-agent` has thinking `xhigh`, and `comment-sicko` has `high`. The first line of each profile's notes is `Written by the paseo-pstack plugin from its settings page.` Each systemPrompt names an agent file in `$HOME/.agents/skills/pstack/agents/`, and the run checks that the file exists. `profiles-table.md` has every field.

The files:

- `output.txt` is the log. It has each command with its exit code and output, and the PASS and FAIL lines at the end.
- `profiles-table.md` has the provider, model, mode, thinking, first line of notes and systemPrompt files of each profile after each step.
- `apply-<step>.json`, `profiles-<step>.json` and `config-<step>.json` hold the `apply-settings` result, `list_profiles` and the profiles in `config.json` after each step.
- `role-models-<step>.md` is the role models file after each step. Its `childMode` line follows the saves.
- `install.json`, `install-status-0.json` and `install-status-1.json` hold the install and its status before and after.

At 409963b the run gave 54 PASS and 0 FAIL.

The real home before and after the runs is in `../settings-real-home.txt`.
