# paseo-pstack

An unofficial [Paseo](https://github.com/getpaseo/paseo) plugin that ports Lauren Tan's [pstack](https://github.com/cursor/plugins/tree/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack) skills, so that Claude Code, Codex and Antigravity agents in Paseo can use them. It is not affiliated with Lauren Tan or with Cursor.

> Status: V2. The plugin installs pstack as ordinary skills in `~/.agents/skills` from its settings page, and no longer adds a line to any prompt. The port, the sync tool, the installer, the settings page, the skill index, `/paseo-pstack`, `roleModels`, the Agent profiles, the Codex tool grants and CI exist. The P2 and P3 checks ran in the web app and on scratch daemons before V2. The desktop app, the Codex runs and V2 on a real daemon are still to be proven. The [roadmap](docs/roadmap.md) lists the steps and the platform checks.

## What it does

- **Ports the skills.** A sync tool builds the `pstack/` folder from upstream `cursor/plugins` folder `pstack/` at a pinned commit. `pstack/skills/` holds one folder per skill, in the layout of `~/.agents/skills`, and a support skill `pstack` with the Paseo adapter, the agent files and the skill index. The adapter maps the Cursor names in the skills, and a short rules file adds the few lines the port needs. CI rebuilds the folder on every PR and fails if one byte differs, or if a ported file uses a Cursor name that the adapter does not map.
- **Installs and updates the skills.** **Install** and **Update** on the plugin's settings page build upstream pstack at the newest commit that touches it, and copy each skill folder into `~/.agents/skills`. The page also offers the reviewed commit in `pstack.pin`. The plugin backs up what it replaces, leaves alone every folder it did not install, and never puts back a skill you deleted.
- **Lists the skills.** The sync tool writes `pstack/skills/pstack/skill-index.md`, with each skill's name, its one-line description and its path. Skills that upstream marks `disable-model-invocation: true` stay ones the user asks for. For Codex, the build marks them with `agents/openai.yaml` too.
- **Runs one skill on demand.** In the Paseo apps, `/paseo-pstack <skill> [args]` tells the current agent to read and follow that skill's `SKILL.md` in `~/.agents/skills`, with the arguments. It works only for a skill the plugin installed. An unknown skill gets an error and sends nothing. Like a typed message, it interrupts a running turn. In Claude Code `/<skill>` works too, and in Codex `$<skill>`.
- **Names the models of each pstack role, with fallbacks.** The setting `roleModels` holds an ordered list of entries for each pstack role, such as `bug-fix` or `arena runners`. An entry is a provider, a model and a thinking level, a profile, or the coordinator's own model. A default list that you set comes last in every role's list. A role you leave out keeps pstack's default. Each save writes the lists to the role models file, with a mark for each entry from what the host shows. A coordinator opens each child with `create_agent` on the first available entry of its seat, on any provider. When an entry is marked not available or a child fails, it opens the seat's next entry and reports each fallback.
- **Writes two Agent profiles.** pstack opens delegates as `poteto-agent` and comment reviews as `comment-sicko`. The settings page writes Paseo Agent profiles with those ids, once the skills they read are installed.
- **Lets a Codex agent open children.** Codex asks before each call to a Paseo tool. The plugin approves Paseo's tools for each Codex agent when Paseo creates it, so a Codex lead opens children with no prompt.

It uses only pstack's own concepts. A coordinator starts workers, and a panel runs several agents on one question at once.

## How it works

![Overview in three parts. Upstream pstack at a pinned commit. This repository with the rules file, the Paseo adapter, the sync tool, the port folder, CI and the weekly sync. The Paseo daemon with the plugin's settings page, the installer, ~/.agents/skills, the agent profiles, the Codex grant hook and /paseo-pstack](docs/assets/overview.png)

The [architecture](docs/architecture.md) explains each part and flow.

A role's list is tried in order, and the coordinator does the falling back:

![Role models: the settings, what apply-settings writes after each save, and how the coordinator walks a seat's entries until one opens](docs/assets/role-fallback.png)

## Other ways to get pstack

pstack comes in four forms, Lauren Tan's original and three ports. Each targets a different tool.

| Project | What you install | What you get |
|---|---|---|
| [pstack](https://github.com/cursor/plugins/tree/main/pstack), for Cursor and Claude Code | In Cursor, `/add-plugin pstack`. In Claude Code, `/plugin marketplace add cursor/plugins`, then `/plugin install pstack@cursor-plugins`. | The original skills and subagents. Claude Code gets a generated copy with an adapter that maps the Cursor names and skips the steps that need a Cursor-only feature. |
| [t3-pstack](https://github.com/chhoumann/t3-pstack), for T3 Code | `npx -y github:chhoumann/t3-pstack install`, which installs a plugin into each agent home that T3 Code runs. | The skills with their Cursor calls rewritten for T3 Code's `t3-code` MCP tools, more skills from other `cursor/plugins` folders, a session-start hook that sends T3 chats into `poteto-mode`, and a per-role model sheet. It works only inside T3 Code. |
| [pstack-codex](https://github.com/hoangnb24/pstack-codex), for Codex | The local Codex plugin `pstack-codex@pstack-local`, or a copy of the skills in one workspace with `python3 tools/stage.py`. | Skills adapted by hand for Codex, each named `pstack-<skill>`. It uses the model settings of Codex, and its author updates it by hand against a pinned upstream version. |
| paseo-pstack, this repository, for Paseo | One plugin on the Paseo daemon, then **Install** on its settings page, as [Install](#install) shows. | The upstream skills in `~/.agents/skills`, built from upstream with a Paseo adapter, shared by the Claude Code, Codex and Antigravity agents in Paseo. It adds `/paseo-pstack`, `roleModels`, `childMode` and two Agent profiles. |


## Install

```bash
paseo plugin add git:gkietle/paseo-pstack
```

The plugin needs Paseo 0.21.3 or newer, on the daemon and in the app. Plugins must be on for the daemon. Turn them on in the app under Settings, Plugins, or set `"pluginsEnabled": true` in the daemon's `config.json`.

Adding the plugin writes no skill. To install pstack:

1. Open Settings, Plugins, then the paseo-pstack row.
2. In the pstack skills section, check the newest upstream commit and the reviewed commit, the one in `pstack.pin`.
3. Press **Install** for the newest upstream commit, or **Install reviewed** for the reviewed commit. The page shows **Install reviewed** only when the two commits differ or the newest one could not be read. The plugin fetches upstream `pstack/` at that commit, builds it, and installs one folder per skill in `~/.agents/skills`. The section lists what it did, the backup path and any warnings.

The build needs Python 3.11 or newer, `git` and network access to GitHub on the daemon's host. A failed build changes nothing.

Claude Code sees the skills only through the Skillsly Paseo plugin, which links each new folder in `~/.agents/skills` into each provider's skill folder and turns a single skill on or off. Codex reads `~/.agents/skills` itself.

The plugin is trusted code. Its server code runs with your user's access, like every Paseo plugin. It writes under `~/.agents` and into Paseo's `config.json`. Read it before you install it.

## Update

Open the same section. When upstream has a newer commit that touches `pstack/`, press **Update**. Update builds that commit and installs it the way Install does. It does not follow `pstack.pin`, which moves only when this repository has reviewed a new commit. To stay on the reviewed port, press **Update reviewed**, which installs the commit in `pstack.pin`. **Reinstall** runs the installed commit again.

An update follows these rules:

- Before it writes under `~/.agents`, it backs up each folder it will replace or remove to `<paseo home>/plugin-data/paseo-pstack/backups/`, with a `manifest.json` that lists where each copy came from and the steps that undo the run.
- It overwrites your edits in a folder it installed. The backup keeps them.
- It never puts back a skill folder you deleted.
- It leaves alone a folder it did not install, and a name that `~/.agents/.skill-lock.json` lists. The section shows each as a clash. A folder that another program puts at a skill's path during the run is a clash too.
- It removes a folder it installed when the new build no longer has that skill.

The Paseo home is `$PASEO_HOME`, or `~/.paseo` by default.

## Settings

| Setting | Type | Default | Effect |
|---|---|---|---|
| `roleModels` | map from pstack role, and `default`, to a list of entries | `{}` | The models of the roles you change, in the order to try them. `default` is a list that every role tries after its own. A panel such as `arena runners` holds a list of seats, and a seat can hold its own list. A role with no key keeps pstack's default. A role that breaks the rules in a hand-edited file is not used, with a warning. The [architecture](docs/architecture.md#role-models) gives the rules and the defaults. |
| `childMode` | `"no-wider"` or `"full-access"` | `"no-wider"` | The permission mode that the role models file asks for each child agent, and the mode of the `poteto-agent` profile. `"no-wider"` asks for the coordinator's own mode for a child on the coordinator's provider, else for the highest mode whose `permissionTier` is no higher than the coordinator's own mode's, and gives `poteto-agent` Claude Code's `acceptEdits`. `"full-access"` asks for the mode that Paseo marks `isUnattended`, such as Claude Code's `bypassPermissions` or Codex's `full-access`, and gives `poteto-agent` that mode too. The [architecture](docs/architecture.md#configuration) gives the fallbacks. |

**In the Paseo app.** Open Settings, Plugins, then the paseo-pstack row. The page has four sections:

- **pstack skills.** Install and Update, as above.
- **Role models.** A Default list card, then one card for each role. **Add** opens a picker, laid out as Paseo's own model picker, with your profiles, your providers and the coordinator's own model. Each row has up, down and remove buttons. Under a role's entries, a grey block shows the default list as that role tries it, with a struck row and its reason for each entry the role leaves out. A row that the host cannot open carries a warning, and a warning never stops a save. One **Save** covers the section.
- **Child agents.** The **Child agent mode** menu. A change saves at once.
- **Written by this page.** The role models file and the two Agent profiles, with what the last save did to each.

Each save or reset on the page, and each install that succeeds, writes `<paseo home>/plugin-data/paseo-pstack/role-models.md` and the profiles `poteto-agent` and `comment-sicko`. The Role models section passed in the web app at `e37dc57`. The desktop app is still to be proven, as the [roadmap](docs/roadmap.md#to-be-proven-in-p3) says.

**On a host without the app.** Write the settings file at `<paseo home>/plugin-settings/paseo-pstack/settings.json`. The file holds `version` and `values`:

```json
{"version": 1, "values": {"childMode": "no-wider", "roleModels": {
  "default": [{"provider": "claude", "model": "claude-opus-5-5", "thinking": "xhigh"}],
  "swarm workers": [
    {"provider": "codex", "model": "gpt-6.2-sol", "thinking": "high"},
    {"provider": "claude-alt", "model": "claude-opus-5-5", "thinking": "high"}
  ]
}}}
```

The file changes the role models file and the profiles only at the next save, reset or install on the settings page, because only the page writes them. Without the app, you cannot install the skills either. If you installed the plugin with `--id <id>`, the folder is `plugin-settings/<id>/`. Removing the plugin deletes this file, and a new install starts from the defaults.

## Agent profiles

| Profile | Model | Mode | Reads |
|---|---|---|---|
| `poteto-agent` | `claude/claude-opus-5-5`, thinking `xhigh` | `acceptEdits` with `no-wider`, the unattended mode with `full-access` | `~/.agents/skills/pstack/agents/poteto-agent.md`, then `poteto-mode/SKILL.md` |
| `comment-sicko` | `claude/claude-opus-5-5`, thinking `high` | `plan`, always | `~/.agents/skills/pstack/agents/comment-sicko.md` |

The page writes a profile only when the plugin installed the skills it reads. When it no longer owns one of those skill folders, or Claude Code lacks the profile's mode, it removes the profile it wrote earlier. Under `full-access`, a missing mode leaves `poteto-agent` as it was. The first line of each profile's `notes` is `Written by the paseo-pstack plugin from its settings page.` If you already have a profile with one of these ids and no such line, the plugin keeps yours and says so. Delete the line to keep the plugin from changing a profile. A lead uses one of these profiles only when that line is there, the agent file exists, and each skill folder that the agent reads holds the plugin's install marker. Otherwise it opens the child with `create_agent` and a brief that names the agent file. When a folder lacks the marker, the brief names no agent file.

## Limits

- **Skillsly.** The plugin never writes a provider's own skill folder, `.skill-lock.json` or Skillsly's state. Without Skillsly, Claude Code does not see pstack. Codex reads `~/.agents/skills` itself.
- **Update installs unreviewed text.** The newest upstream commit has not passed this repository's review or CI. The commit in `pstack.pin` has.
- **The Codex grants.** Every Codex agent may call each of Paseo's 68 tools with no prompt, `create_agent`, `kill_agent`, `archive_workspace` and the browser tools among them. A create request that sets `toolPolicy.unmatched: "deny"` keeps its own allowlist. A child of such an agent still gets the grants, because Paseo runs the hook before the child inherits the deny.
- **Role models are instructions.** A coordinator follows the role models file and falls back because the file and the adapter tell it to. Nothing in Paseo makes it. The marks are a hint from the host at the last save. The plugin reads no quota, so a usage limit shows only as a child that errors, and the coordinator then opens the seat's next entry. The fallback rules have not run on a daemon yet, as the [roadmap](docs/roadmap.md#to-be-proven-in-p3) says.
- **Names in the role models file.** The file and the plugin log hold provider IDs and profile IDs, never a provider label, a profile name or the text of Paseo's error. The file has mode 0600, so only its owner can read it. A provider ID that holds an account name appears in the file when you pick it. Pick the entry through a profile with a neutral ID to keep it out.
- **Removing the plugin** deletes its settings. It leaves the installed skills, the Agent profiles, the role models file, the backups and the install state in `~/.local/state/paseo-pstack/`.
- **Cursor-only features.** Cursor Automations, Bugbot and Cursor cloud agents do not exist in Paseo. The adapter tells agents to skip the steps that need them, and the port leaves out upstream's `automations/`.

## Review rule

The [architecture](docs/architecture.md#review-rule) states the review rule and the code owner paths.

## Documentation

| Document | What it covers |
|---|---|
| [Architecture](docs/architecture.md) | Why Paseo, the components, the port layout, Install and Update, the Codex tool grants, the Agent profiles, the skill index and `/paseo-pstack`, the leftover Cursor terms, the role models and their fallbacks, the sync flow, the review rule, the trust model and the settings |
| [Glossary](docs/glossary.md) | The Paseo, pstack and project terms used in these documents |
| [Roadmap](docs/roadmap.md) | The steps P0 to P4, what is not planned, and the platform checks |
| [AGENTS.md](AGENTS.md) | Rules for agents and people who work on this repository |
| [Diagram assets](docs/assets/NOTICE.md) | The icons and logos in the diagrams, with their sources and licenses |

## License

P1 adds the license. The whole repository is under MIT and keeps Lauren Tan's copyright on the upstream skills. A `NOTICE` file says what came from upstream and at which commit.
