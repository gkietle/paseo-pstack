# paseo-pstack

paseo-pstack is an unofficial port of Lauren Tan's [pstack](https://github.com/cursor/plugins/tree/main/pstack) engineering skills to Paseo. It is not affiliated with Lauren Tan or with Cursor.

The plugin installs the 60 pstack skills in `~/.agents/skills`, among them `poteto-mode` with its 22 playbooks and 24 principle skills. Claude Code, Codex and Antigravity agents in Paseo share this one copy. A Paseo adapter file tells agents which Paseo tool to use where a skill names a Cursor tool or path. A skill index lists each skill with its one-line description and its path.

## How it works

Adding the plugin changes no agent and writes no skill. Each part below starts only when you use it.

- The plugin's settings page has an **Install** button. It fetches upstream pstack at the newest commit that touches it, builds it, and copies one folder per skill into `~/.agents/skills`. **Update** does the same for a newer commit. The page also offers the commit that this repository reviewed.
- The `/paseo-pstack <skill> [args]` slash command tells the current agent to read and follow that skill's `SKILL.md`, with your arguments. In Claude Code `/<skill>` works too, and in Codex `$<skill>`.
- The `roleModels` setting names a provider, a model and a thinking level for each pstack role, such as `bug-fix` or `arena runners`. Each save writes these choices to the role models file. A coordinator opens each child agent with Paseo's `create_agent` tool on the model of its role, on any provider. Multi-model panels in `arena` and `interrogate`, and fan-outs in `swarm`, run through Paseo's agent tools.
- The page writes two Agent profiles, `poteto-agent` and `comment-sicko`, which pstack's skills open as delegates.
- Each Codex agent gets approval for Paseo's tools when Paseo creates it, so a Codex lead opens children with no prompt.

## Setup

The plugin needs Paseo 0.21.3 or newer, on the daemon and in the app, and plugins turned on for the daemon. Turn them on in the app under Settings, Plugins, or set `"pluginsEnabled": true` in the daemon's `config.json`. It needs at least one agent provider in Paseo, such as Claude Code, Codex or Antigravity. **Install** needs Python 3.11 or newer, `git` and network access to GitHub. Claude Code sees the skills only through the Skillsly Paseo plugin, which links each folder in `~/.agents/skills` into each provider. Codex reads the folder itself. Its CI and every recorded run used Linux. It has not been tested on macOS or Windows.

Open the settings page in the app under Settings, Plugins, paseo-pstack. On a machine without the app, write `<paseo home>/plugin-settings/paseo-pstack/settings.json`. The Paseo home is `$PASEO_HOME`, or `~/.paseo` by default. Only the page installs skills and writes the role models file and the profiles.

| Setting | Default | Effect |
|---|---|---|
| `childMode` | `"no-wider"` | The permission mode that the role models file asks for each child agent, and the mode of the `poteto-agent` profile. `"no-wider"` asks for the coordinator's own mode for a child on its provider, else the highest mode no wider than the coordinator's own, or the provider's default mode when none fits. `"full-access"` asks for the mode that runs without permission prompts, where the provider has one. |
| `roleModels` | `{}` | The models of the roles you change. Each entry is `<provider>/<model> <thinking>`, a profile, or `inherit-parent`. A role you leave out keeps pstack's default. A panel role needs at least two entries from two model families. |

## Limits

- Without Skillsly, Claude Code does not see pstack.
- Update installs the newest upstream commit, which this repository has not reviewed. The page also offers the reviewed commit.
- Update overwrites your edits in the folders it installed. It backs them up first.
- Every Codex agent may call each of Paseo's tools without a prompt, unless its create request denies every tool it does not list.
- The role models file is an instruction, and Paseo does not enforce it. The marks in it are a hint from the host at the last save. The plugin reads no quota, so a child on a provider out of quota fails, and the coordinator opens the next entry.
- A settings file edited by hand reaches the role models file and the profiles only at the next save, reset or install on the settings page.
- Cursor Automations, Bugbot and Cursor cloud agents do not exist in Paseo. The adapter tells agents to skip the steps that need them.
- Removing the plugin deletes its settings and leaves the installed skills, the profiles, the role models file, the backups and the install state.

## Data access

Like every Paseo plugin, its server code runs with the access of the user who runs the Paseo daemon. It collects no telemetry.

- **Install** and **Update** fetch `cursor/plugins` from GitHub and run `git` and Python on the daemon's host to build it. The page reads the newest upstream commit from GitHub when it opens. To find the sync tool and `pstack.pin`, it reads the plugin entries in Paseo's `config.json`.
- It writes skill folders in `~/.agents/skills`, and staging folders in `~/.agents/.paseo-pstack-staging/`. It reads `~/.agents/.skill-lock.json` and never writes it. It writes its install state and lock in `~/.local/state/paseo-pstack/`, and its backups in `<paseo home>/plugin-data/paseo-pstack/backups/`.
- It writes `<paseo home>/plugin-data/paseo-pstack/role-models.md`, with the role models and any warnings about the settings.
- It reads Paseo's providers, models and profiles through Paseo's API, and writes the two Agent profiles into Paseo's `config.json` through it. Paseo's `config.patch` replaces the whole profile list, so the plugin writes every other profile back as it was. For the role models file, it keeps only each profile's ID, provider, model and thinking level.
- For each agent that Paseo creates, it reads the provider and the tool policy in the create request, and Paseo's custom provider entries, to find Codex agents.
- Its log lines go to Paseo's plugin log. They hold warnings about the settings, and a fixed line when the Codex grant fails.
- `/paseo-pstack` sends the skill file's path and your arguments to the current agent. Paseo sends messages to your model provider. It also sends every file and tool result the agent reads, such as skill files, the role models file and workspace files.
