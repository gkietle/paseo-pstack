# paseo-pstack

paseo-pstack is an unofficial port of Lauren Tan's [pstack](https://github.com/cursor/plugins/tree/main/pstack) engineering skills to Paseo. It is not affiliated with Lauren Tan or with Cursor.

The plugin ships the 60 pstack skills, among them `poteto-mode` with its 22 playbooks and 24 principle skills. Claude Code, Codex and Antigravity agents in Paseo share this one copy. A Paseo adapter file tells agents which Paseo tool to use where a skill names a Cursor tool or path. A skill index lists each skill with its one-line description and its path.

## How it works

Installing the plugin changes no agent. Each part below starts only when you use it.

- The `/paseo-pstack <skill> [args]` slash command tells the current agent to read and follow that skill's `SKILL.md`, with your arguments. An unknown skill gets an error and sends nothing. Like a typed message, the command interrupts a running turn.
- With the `principles` setting on, the plugin adds one line to the system prompt of each agent that opens. A top-level agent gets the coordinator line, which points to `poteto-mode`, the skill index and the role models file. A child agent gets the worker line, which points to `poteto-mode/worker.md` and the skill index.
- The `roleModels` setting names a provider, a model and a thinking level for each pstack role, such as `bug-fix` or `arena runners`. Before it adds a coordinator line, the plugin writes these choices to a file. The coordinator line tells the coordinator to open each child agent with Paseo's `create_agent` tool on the model of its role. Multi-model panels in `arena` and `interrogate`, and fan-outs in `swarm`, run through Paseo's agent tools.

## Setup

The plugin needs Paseo 0.17.0 or newer, on the daemon and in the app, and plugins turned on for the daemon. Turn them on in the app under Settings, Plugins, or set `"pluginsEnabled": true` in the daemon's `config.json`. It needs at least one agent provider in Paseo, such as Claude Code, Codex or Antigravity. It needs no account, token or external tool of its own. Its CI and every recorded run used Linux. It has not been tested on macOS or Windows.

Change the settings in the app under Settings, Plugins, paseo-pstack. On a machine without the app, write `<paseo home>/plugin-settings/paseo-pstack/settings.json`. The Paseo home is `$PASEO_HOME`, or `~/.paseo` by default.

| Setting | Default | Effect |
|---|---|---|
| `principles` | `"off"` | `"on"` adds the coordinator or worker line to each agent that opens. |
| `excludeLabels` | `[]` | An agent with a label whose key is in this list gets no line. |
| `coordinatorLabels` | `[]` | A child agent with a listed `key=value` label gets the coordinator line, not the worker line. |
| `childMode` | `"no-wider"` | The permission mode the coordinator line asks for each child agent. `"no-wider"` asks for the coordinator's own mode for a child on its provider, else the highest mode no wider than the coordinator's own, or the provider's default mode when none fits. `"full-access"` asks for the mode that runs without permission prompts, where the provider has one. |
| `roleModels` | `{}` | The models of the roles you change. Each entry is `<provider>/<model> <thinking>` or `inherit-parent`. A role you leave out keeps pstack's default. A panel role needs at least two entries from two model families. |

## Limits

- Not every provider gets the line. Paseo's ACP adapter sends no system instructions. Antigravity gets the line only when `agy` reports that it can append to the system prompt. Codex needs version 0.121.0 or newer.
- The role models file is an instruction, and Paseo does not enforce it. The plugin does not check a provider, a model, a thinking level or quota against the machine, so a child agent on a missing provider fails to open. Agents read the file only through the coordinator line, so with `principles` off, no agent reads it.
- Paseo gives a plugin no path to its own folder. The plugin finds its folder in the `plugins` entry of `<paseo home>/config.json`, which is not a public Paseo contract. If a Paseo release changes that file, or two installs of paseo-pstack are on one daemon, the plugin adds no line and writes the reason to its plugin log.
- A child agent does not inherit its parent's labels, so `excludeLabels` does not reach the children of an excluded agent. A detached child loses its parent label and gets the coordinator line on its next open.
- Paseo's own commit, PR and branch name generators get no line.
- Cursor Automations, Bugbot and Cursor cloud agents do not exist in Paseo. The adapter tells agents to skip the steps that need them.
- Removing the plugin deletes its settings and leaves the role models file on disk.

## Data access

The plugin makes no network requests, collects no telemetry, and downloads or installs no software. Like every Paseo plugin, its server code runs with the access of the user who runs the Paseo daemon.

- It reads `<paseo home>/config.json` and keeps only the path and the enabled flag of each plugin entry. For each enabled entry, it reads that plugin's `paseo-plugin.json` and keeps only its `id`, to find its own folder. Of what it reads from these files, only the path of its own folder leaves the plugin, in the line it adds and in its log.
- For each agent that opens, it reads the labels, the workspace and the title that Paseo passes to the hook, to choose the line. It reads its settings through Paseo. It checks that its skill files exist but does not read them. Before it writes the role models file, it reads that file to skip a write of the same text.
- It writes one file, `<paseo home>/plugin-data/paseo-pstack/role-models.md`, with the role models and any warnings about the settings.
- Its log lines go to Paseo's plugin log. They hold agent IDs, the title of each helper agent it skips and warnings about the settings. When it adds no line, it logs the reason, which can name `config.json` or the folders of its own installs.
- The line it adds holds absolute paths on the machine. `/paseo-pstack` sends the skill file's path and your arguments to the current agent. Paseo sends system prompts and messages to your model provider. It also sends every file and tool result the agent reads, such as skill files, the role models file and workspace files.
