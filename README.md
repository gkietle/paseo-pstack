# paseo-pstack

An unofficial [Paseo](https://github.com/getpaseo/paseo) plugin that ports Lauren Tan's [pstack](https://github.com/cursor/plugins/tree/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack) skills, so that Claude Code, Codex and Antigravity agents in Paseo can use them. It is not affiliated with Lauren Tan or with Cursor.

> Status: P3 in progress. The port, the sync tool, the plugin with its principle hook and settings screen, the skill index, the `/paseo-pstack` command, `roleModels` with fallback lists, and CI exist. The P2 provider checks ran in the web app. The Role models section and the `coordinatorLabels` field passed in the web app too. The desktop app is still to be proven. P3's runs with Claude Code and Antigravity coordinators passed on a scratch daemon. The fallback rules and the Codex runs are still to be proven. The [roadmap](docs/roadmap.md) lists the steps and the platform checks still to prove.

## What it does

- **Ports the skills.** A sync tool builds the `pstack/` folder from upstream `cursor/plugins` folder `pstack/` at a pinned commit. A Paseo adapter file maps the Cursor names in the skills, and a short rules file adds the few lines the port needs. CI rebuilds the folder on every PR and fails if one byte differs, or if a ported file uses a Cursor name that the adapter does not map.
- **Adds one principle line, if you ask.** With the setting `principles` on, each agent that opens gets one line. The coordinator line tells a top-level agent to read `poteto-mode/SKILL.md`. The worker line tells a child agent to read `poteto-mode/worker.md`. A child with a label that you list in `coordinatorLabels` gets the coordinator line instead. The setting `principles` is off by default.
- **Lists the skills.** The sync tool writes `pstack/skill-index.md`, with each skill's name, its one-line description and its path. The principle line gives agents its path. Skills that upstream marks `disable-model-invocation: true` stay ones the user asks for.
- **Runs one skill on demand.** In the Paseo apps, `/paseo-pstack <skill> [args]` tells the current agent to read and follow that skill's `SKILL.md`, with the arguments. It works with `principles` off. An unknown skill gets an error and sends nothing. Like a typed message, it interrupts a running turn.
- **Names the models of each pstack role, with fallbacks.** The setting `roleModels` holds an ordered list of entries for each pstack role, such as `bug-fix` or `arena runners`. An entry is a provider, a model and a thinking level, a profile, or the coordinator's own model. A default list that you set comes last in every role's list. A role you leave out keeps pstack's default. The plugin marks each entry from what the host shows, writes the lists and the marks to a file, and names the file in the coordinator line. A coordinator opens each child with `create_agent` on the first available entry of its seat. When an entry is marked not available or a child fails, it opens the seat's next entry and reports each fallback. `arena`, `interrogate` and `swarm` run as their skill text says, through `create_agent`, `send_agent_prompt` and `get_agent_activity`, as the adapter maps them.

It uses only pstack's own concepts. A coordinator starts workers, and a panel runs several agents on one question at once.

## How it works

![Overview in three parts. Upstream pstack at a pinned commit. This repository with the rules file, the Paseo adapter, the sync tool, the port folder, CI and the weekly sync. The plugin in the Paseo daemon with the principle hook, the settings, the coordinator and worker agents, the skill index and /paseo-pstack](docs/assets/overview.png)

The [architecture](docs/architecture.md) explains each part and flow.

A role's list is tried in order, and the coordinator does the falling back:

![Role models: the settings, what the hook writes at each coordinator open, and how the coordinator walks a seat's entries until one opens](docs/assets/role-fallback.png)

## Other ways to get pstack

pstack comes in four forms, Lauren Tan's original and three ports. Each targets a different tool.

| Project | What you install | What you get |
|---|---|---|
| [pstack](https://github.com/cursor/plugins/tree/main/pstack), for Cursor and Claude Code | In Cursor, `/add-plugin pstack`. In Claude Code, `/plugin marketplace add cursor/plugins`, then `/plugin install pstack@cursor-plugins`. | The original skills and subagents. Claude Code gets a generated copy with an adapter that maps the Cursor names and skips the steps that need a Cursor-only feature. |
| [t3-pstack](https://github.com/chhoumann/t3-pstack), for T3 Code | `npx -y github:chhoumann/t3-pstack install`, which installs a plugin into each agent home that T3 Code runs. | The skills with their Cursor calls rewritten for T3 Code's `t3-code` MCP tools, more skills from other `cursor/plugins` folders, a session-start hook that sends T3 chats into `poteto-mode`, and a per-role model sheet. It works only inside T3 Code. |
| [pstack-codex](https://github.com/hoangnb24/pstack-codex), for Codex | The local Codex plugin `pstack-codex@pstack-local`, or a copy of the skills in one workspace with `python3 tools/stage.py`. | Skills adapted by hand for Codex, each named `pstack-<skill>`. It uses the model settings of Codex, and its author updates it by hand against a pinned upstream version. |
| paseo-pstack, this repository, for Paseo | One plugin on the Paseo daemon, as [Install](#install) shows. | A generated copy of the upstream skills with a Paseo adapter, shared by the Claude Code, Codex and Antigravity agents in Paseo. It adds the optional principle line, `/paseo-pstack` and `roleModels`. |

## Install

```bash
paseo plugin add git:gkietle/paseo-pstack
```

The plugin needs Paseo 0.17.0 or newer, on the daemon and in the app. Plugins must be on for the daemon. Turn them on in the app under Settings, Plugins, or set `"pluginsEnabled": true` in the daemon's `config.json`.

The plugin is trusted code. Its server code runs with your user's access, like every Paseo plugin. Read it before you install it.

## Settings

| Setting | Type | Default | Effect |
|---|---|---|---|
| `principles` | `"off"` or `"on"` | `"off"` | `"on"` adds one principle line, with the skill index path, to each agent that opens. `"off"` adds nothing. `/paseo-pstack` works either way. |
| `excludeLabels` | list of label keys | `[]` | An agent with a label whose key is in this list, whatever the label's value, gets no line from this plugin. |
| `coordinatorLabels` | list of `key=value` entries | `[]` | A child agent with a label that has a listed key and exactly the listed value, case included, gets the coordinator line, not the worker line. An entry splits at its first `=`. One with an empty key or value, or a space at either end of one, matches no agent, and the plugin log and the settings screen say so. |
| `roleModels` | map from pstack role, and `default`, to a list of entries | `{}` | The models of the roles you change, in the order to try them. `default` is a list that every role tries after its own. A panel such as `arena runners` holds a list of seats, and a seat can hold its own list. A role with no key keeps pstack's default. A role that breaks the rules in a hand-edited file is not used, with a warning. The [architecture](docs/architecture.md#role-models) gives the rules and the defaults. |
| `childMode` | `"no-wider"` or `"full-access"` | `"no-wider"` | The permission mode that the coordinator line tells a coordinator to open each child agent in. `"no-wider"` asks for the coordinator's own mode for a child on the coordinator's provider, else for the highest mode whose `permissionTier` is no higher than the coordinator's own mode's. `"full-access"` asks for the mode that Paseo marks `isUnattended`, such as Claude Code's `bypassPermissions` or Codex's `full-access`, else for the provider's mode with the id `default`, else for its first mode. When the coordinator's harness refuses that, the coordinator opens the child as `"no-wider"` would and says so. For a child on another provider, when no mode fits, a mode has no tier, or the coordinator's own mode has none, the child gets that provider's mode with the id `default`, else its first mode, and the coordinator says so. That mode can be wider than the coordinator's: a Codex child of a coordinator in Claude Code's `default` gets Codex's `auto`. A `profile:` entry keeps its own mode, except under `"no-wider"` when `inspect_provider` gives that mode a higher `permissionTier` than the coordinator's own mode's. A settings file without the key uses `"no-wider"`. The worker line does not change. |

**In the Paseo app.** The Role models section below passed in the web app at `e37dc57`. Its rendering in the desktop app is still to be proven, as the [roadmap](docs/roadmap.md#to-be-proven-in-p3) says. Open Settings, Plugins, then the paseo-pstack row. Choose Off or On for the principle line, and No wider than the coordinator or Full access for the child agent mode. Each change saves at once. The child agent mode menu was typechecked, not rendered. Type the excluded label keys separated by commas, then press Save. The coordinator labels field works the same way, with `key=value` entries and its own Save, and it refuses an entry that is not `key=value`. Under Role models, a Default list card comes first, then one card for each role. **Add** opens a picker, laid out as Paseo's own model picker, with your profiles, your providers and the coordinator's own model. Each row has up, down and remove buttons. A role with no list of its own says what it uses, and a **Start own list** button. Under a role's entries, a grey block shows the default list as that role tries it, with a struck row and its reason for each entry the role leaves out. A row that the host cannot open carries a warning, and a warning never stops a save. One **Save** covers the section, and a value the rules refuse is not saved. The message names the role.

**On a host without the app.** Write the settings file at `<paseo home>/plugin-settings/paseo-pstack/settings.json`. The Paseo home is `$PASEO_HOME`, or `~/.paseo` by default. The file holds `version` and `values`:

```json
{"version": 1, "values": {"principles": "on", "excludeLabels": ["my-plugin.agent"], "coordinatorLabels": ["role=main"], "roleModels": {
  "default": [{"provider": "claude", "model": "claude-opus-5-5", "thinking": "xhigh"}],
  "swarm workers": [
    {"provider": "codex", "model": "gpt-6.2-sol", "thinking": "high"},
    {"provider": "claude-alt", "model": "claude-opus-5-5", "thinking": "high"}
  ]
}}}
```

The next agent that opens reads the new values. If you installed the plugin with `--id <id>`, the folder is `plugin-settings/<id>/`. Removing the plugin deletes this file, and a new install starts from the defaults.

## The principle line

`<abs>` stands for the absolute path of the folder where Paseo installed the plugin, `<home>` for the Paseo home, and `<mode>` for the sentences that `childMode` picks, given below the table. The hook adds the line at the end of the agent's `appendSystemPrompt`. Before it adds the coordinator line, it reads the host's providers and profiles and writes the role models file from `roleModels`.

| Setting value and agent | Line added |
|---|---|
| `principles: "off"`, the default | none |
| `principles: "on"`, agent with a label whose key is in `excludeLabels` | none |
| `principles: "on"`, top-level agent with no `paseo.parent-agent-id` label, or any agent with a label in `coordinatorLabels` | `Read <abs>/pstack/skills/poteto-mode/SKILL.md before anything else and follow its principles and reply rules. The pstack skills are listed in <abs>/pstack/skill-index.md. Enter poteto-mode. The models of each pstack role are in <home>/plugin-data/paseo-pstack/role-models.md. Open each child agent with `create_agent` on the first available entry of its seat in that file, never with your harness's own subagent. <mode> The last line of every brief to a child opened from that file is "End every reply with the line `pstack: brief read`." Check the last line of each reply from such a child by the file's rules. When an entry is marked not available, `create_agent` fails, the child errors, or its reply still does not end with `pstack: brief read` after one follow-up, open the seat's next entry by the file's rules. Decide from the call's result, the child's status and the reply's last line, never from Paseo's error text or the rest of the reply, and never copy Paseo's error text into a reply. End the reply that reports the children's work with the `Fallback:` and `Family check:` lines that the file's rules call for, and write no other line of either kind.` |
| `principles: "on"`, any other child agent, with a `paseo.parent-agent-id` label | `Read <abs>/pstack/skills/poteto-mode/worker.md before anything else. The pstack skills are listed in <abs>/pstack/skill-index.md.` |

The first rule that fits wins: `principles` off, then `excludeLabels`, then the [helper agent rule](#limits), then `coordinatorLabels`, then the parent label.

`<mode>` stands for these sentences, by the value of `childMode`:

| `childMode` | `<mode>` |
|---|---|
| `"no-wider"`, the default | `Set each child's `settings.modeId` in `create_agent` to your own mode when the child's provider is yours, else the first mode that `inspect_provider` lists for the child's provider at the highest `permissionTier` no higher than your own mode's, in the order planning, safe, moderate, dangerous. When you cannot pick a mode this way for a child on another provider because no mode fits, a mode of that provider has no `permissionTier`, or your own mode has none, open the child in that provider's mode with the id `default`, else its first mode, and say so in your reply. Your own mode is `currentModeId` in `get_agent_status` for the agent ID in the environment variable `PASEO_AGENT_ID`, and its tier is in `inspect_provider` for your provider. A `profile:` entry keeps its own mode unless `inspect_provider` gives that mode a higher `permissionTier` than your own mode's, in which case it gets one like any other child.` |
| `"full-access"` | `Set each child's `settings.modeId` in `create_agent` to the mode that `inspect_provider` marks `isUnattended` for the child's provider, else to its mode with the id `default`, else to its first mode. When your harness refuses that call, open the child in your own mode when the child's provider is yours, else the first mode that `inspect_provider` lists for the child's provider at the highest `permissionTier` no higher than your own mode's, in the order planning, safe, moderate, dangerous, and say so in your reply. When you cannot pick a mode this way for a child on another provider because no mode fits, a mode of that provider has no `permissionTier`, or your own mode has none, open the child in that provider's mode with the id `default`, else its first mode, and say so in your reply. Your own mode is `currentModeId` in `get_agent_status` for the agent ID in the environment variable `PASEO_AGENT_ID`, and its tier is in `inspect_provider` for your provider. A `profile:` entry keeps its own mode.` |

### Limits

- **Another plugin that adds its own line.** List that plugin's label key in `excludeLabels`. Agents with the label then get only the other plugin's line. Without that entry, both lines appear in plugin-ID order, because Paseo runs the `agent.open.before` hooks of different plugins in that order. This order is a fallback, not an interface. `test/fixtures/ordering-plugin/` is a test plugin whose ID sorts before `paseo-pstack`, for checking the order.
- **A child that loses its parent label.** Detaching a child agent removes its `paseo.parent-agent-id` label. Archiving a parent also detaches a child that sits in another workspace or is open in a tab. From its next open, such an agent counts as top-level and gets the `SKILL.md` line.
- **A child of an excluded agent.** A child agent does not inherit its parent's labels. It carries only `paseo.parent-agent-id` and `paseo.parent-server-id`. A label key in `excludeLabels` keeps the line from the agent with that label, not from its children. A child of an excluded agent gets the `worker.md` line, unless a label of its own puts it in `excludeLabels` or `coordinatorLabels`.
- **Paseo's own helper agents.** Paseo opens short-lived agents of its own: the branch name generator, and the commit message and PR text generators. They are marked `internal` ([worktree-branch-name-generator.ts line 131](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/worktree-branch-name-generator.ts#L131), [git-metadata-generator.ts line 228](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/session/checkout/git-metadata-generator.ts#L228)). Paseo runs `agent.open.before` for them as for any agent ([agent-manager.ts lines 8226 to 8250](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/agent/agent-manager.ts#L8226-L8250)). The hook's request has no `internal` field ([plugins/lifecycle/index.ts lines 111 to 131](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/lifecycle/index.ts#L111-L131)), and these agents carry no labels, so `excludeLabels` cannot reach them. The plugin adds nothing to an agent that has all three marks of a helper: no `paseo.parent-agent-id` label, no workspace, and the title `Commit generator`, `PR generator` or `Branch name generator`, exactly. Each mark alone is not enough. A child agent keeps the worker line, and an agent in a workspace or with another title keeps its line. So a change in Paseo can at worst give a helper the line back, and a normal agent never loses it.
- **How the plugin finds its folder.** Paseo gives a plugin no path to its own folder. At each agent open, the hook reads the `plugins` key of `<paseo home>/config.json` and looks for the one enabled entry whose folder holds this plugin, with both poteto-mode files and the skill index. It reads no other key of that file. With no entry or several, for example a git install and a local copy on one daemon, it adds no line and writes the reason to the plugin log, `paseo plugin logs paseo-pstack`. `config.json` is not a public Paseo contract, so a Paseo release that changes it can stop the line.
- **Providers.** Paseo's ACP adapter does not send system instructions, and a plugin provider must apply them itself. On 2026-12-07 the line reached Claude Code, Codex and Antigravity agents. The [roadmap](docs/roadmap.md#proven-in-p1) has the evidence, and it lists the two Codex checks still to run. The [architecture](docs/architecture.md#trust-model-and-limits) lists what this means for each provider.

- **Role models.** The file reaches agents only through the coordinator line, so with `principles` off no agent reads it, and `/paseo-pstack` does not name it. A coordinator follows the file and falls back because the line tells it to. Nothing in Paseo makes it. The marks are a hint from the host at the open. The plugin reads no quota, so a usage limit shows only as a child that errors, and the coordinator then opens the seat's next entry. In a settings file written by hand, a role that breaks the rules is not used, and a `roleModels` that is not an object gives every role its default. The settings screen shows the warning. A coordinator that opens with `principles` on gets it in the role models file, and the plugin log records it. A Role models save on the screen drops a broken role and an unknown key, and keeps a retired role name. The file and the log hold provider IDs and profile IDs, never a provider label, a profile name or the text of Paseo's error when the host read fails. The file has mode 0600, so only its owner can read it. A provider ID that holds an account name appears in the file when you pick it. Pick the entry through a profile with a neutral ID to keep it out. Removing the plugin leaves the role models file in `<home>/plugin-data/paseo-pstack/`. A role name that pstack retired is accepted, changes no role and gets a warning. The fallback rules have not run on a daemon yet, as the [roadmap](docs/roadmap.md#to-be-proven-in-p3) says.

The [hook flow](docs/architecture.md#principle-hook-flow) gives the details.

## Review rule

The [architecture](docs/architecture.md#review-rule) states the review rule and the code owner paths.

## Documentation

| Document | What it covers |
|---|---|
| [Architecture](docs/architecture.md) | Why Paseo, the components, the sync flow, the review rule, the principle hook, the skill index and `/paseo-pstack`, the leftover Cursor terms, the role models and their fallbacks, the trust model and the settings |
| [Glossary](docs/glossary.md) | The Paseo, pstack and project terms used in these documents |
| [Roadmap](docs/roadmap.md) | The steps P0 to P4, what is not planned, and the platform checks |
| [AGENTS.md](AGENTS.md) | Rules for agents and people who work on this repository |
| [Diagram assets](docs/assets/NOTICE.md) | The icons and logos in the diagrams, with their sources and licenses |

## License

P1 adds the license. The whole repository is under MIT and keeps Lauren Tan's copyright on the upstream skills. A `NOTICE` file says what came from upstream and at which commit.
