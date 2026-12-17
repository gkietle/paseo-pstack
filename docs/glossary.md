# Glossary

Paseo terms come first, then pstack's terms, then the terms of this project.

## Paseo terms

**Agent.** One conversation with a coding tool such as Claude Code, Codex or Antigravity, run and managed by the Paseo daemon. An agent can be opened, prompted, archived and resumed.

**Agent tool.** A tool that Paseo gives its agents on its `paseo` MCP server, such as `create_agent`. Paseo 0.21.3 has 68 of them.

**Agent profile.** A saved set of agent settings in Paseo's `config.json`: an id, a name, a provider, and optionally a model, a mode, a thinking level, a system prompt and `notes`. A plugin reads and writes the list with `config.get` and `config.patch`, and `config.patch` replaces the whole list.

**Child agent.** An agent that another agent or a plugin opened as its child. Paseo stamps the label `paseo.parent-agent-id` on it, with the parent's ID as the value ([agent lifecycle](https://github.com/getpaseo/paseo/blob/v0.19.3/docs/agent-lifecycle.md?plain=1#L124)). Archiving the parent archives its children, with two exceptions listed in the [same document](https://github.com/getpaseo/paseo/blob/v0.19.3/docs/agent-lifecycle.md?plain=1#L129-L134).

**Daemon.** The local Paseo server that runs your agents. The desktop, mobile and web apps and the `paseo` command line connect to it.

**Hook.** A plugin function that Paseo calls at a fixed point in the life of an agent, a workspace or a worktree. This plugin uses one hook, `agent.create.before`.

**`agent.create.before`.** The hook that Paseo calls before it creates an agent. It gets the create request, with the provider and the `toolPolicy`, and may return a changed request. Paseo runs it for a child before the child inherits its parent's tool policy.

**Label.** A string key and string value attached to an agent, used for filtering and tagging.

**Plugin.** Trusted code that extends Paseo. Its server part runs unsandboxed with the access of the user who runs the daemon ([CLI reference](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L3771)).

**Plugin ID.** The `id` in a plugin's `paseo-plugin.json`. Paseo runs the hooks of different plugins in plugin-ID order ([ordering](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L782-L790)).

**Provider.** A coding tool that Paseo runs, such as Claude Code, Codex or Antigravity. Paseo runs Antigravity through its `agy` command over ACP ([Antigravity](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/supported-providers/antigravity.md)). A custom provider in `config.json` can extend another provider with `extends`.

**Tool policy.** The `toolPolicy` of an agent's create request. `preapproved` lists the tools the agent may call without asking, and `unmatched: "deny"` refuses every tool the policy does not list.

**Settings document.** A JSON document that a plugin defines with `defineSettings`, registers with `server.registerSettings` and reads in its server code. Paseo stores it on the daemon's host and keeps it through restarts, reloads and updates. Removing the plugin deletes it ([settings](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L1955-L2034)).

**Settings screen.** A screen that a plugin's client code registers with `client.addSettingsScreen`. Paseo opens it from the plugin's row under Settings, Plugins ([settings screens](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L1900-L1908)).

**Slash command.** A command that a plugin registers in the Paseo apps. The user types `/name args` in the message box, and the text is not sent to the agent ([slash commands](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L2637-L2640)).

## pstack terms

**pstack.** Lauren Tan's set of agent skills, published in the [`pstack/` folder of `cursor/plugins`](https://github.com/cursor/plugins/tree/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack) under the MIT license.

**Skill.** A folder with a `SKILL.md` file that an agent reads and follows. Its front matter names it and describes when to use it. The plugin installs each pstack skill as one folder in `~/.agents/skills`.

**`disable-model-invocation`.** A front matter field. When it is `true`, the agent does not start the skill on its own; the user starts it. At the pinned commit, 59 of the 60 skills set it, `poteto-mode` among them ([poteto-mode/SKILL.md line 4](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/SKILL.md?plain=1#L4)). `setup-pstack` is the one that does not.

**poteto-mode.** The skill that sets pstack's way of working: its principles, how to use subagents, and how to write the reply. Its `SKILL.md` holds the Principles index.

**Principle.** One of the 24 `principle-*` skills, each a short leaf file. poteto-mode's Principles index names each one but does not link it. Line 33 gives the naming rule, `principle-<title>`, and line 11 says that bundled skills live at `../<name>/SKILL.md` from poteto-mode's `SKILL.md` ([poteto-mode/SKILL.md](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/SKILL.md?plain=1#L11-L33)).

**Coordinator.** The agent that runs a task and starts other agents for parts of it. In poteto-mode it reads `poteto-mode/SKILL.md`. The docs also call it the lead.

**Worker.** An agent that a coordinator started for one part of a task. It reads `poteto-mode/worker.md`, the short rule set for workers, because the first line of its brief names that file.

**Panel.** Several agents that work on the same question at once, one per seat of a role. pstack's panel skills are `arena` and `interrogate`. Their roles are `arena runners` and `interrogate reviewers` ([setup-pstack line 40](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/setup-pstack/SKILL.md?plain=1#L40)). `arena cross-judge pool` is not a panel. It is one seat whose list is the order to try the judges.

**swarm.** A pstack skill that fans work out to workers on the one model of the `swarm workers` line, as slices, as a race of identical briefs, or both ([swarm lines 21 and 22](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/swarm/SKILL.md?plain=1#L21-L22)). It is not a panel.

**Seat.** One child agent that a role opens. A panel runs one seat per item of its role's list, and `arena` may repeat one model when the work depends on output volume more than on judgment ([arena line 17](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/arena/SKILL.md?plain=1#L17)). In this plugin, each seat has its own list of entries, and every other role has one seat.

**Model family.** The group a model slug belongs to. `arena` tells families apart by slug prefix, and the longest match wins: `claude-fable-*`, `claude-*` and `gemini-*`, after dropping a leading `cursor-`. Any other slug's family is its text before the first hyphen ([arena line 17](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/arena/SKILL.md?plain=1#L17)). Fable is its own family ([setup-pstack line 38](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/setup-pstack/SKILL.md?plain=1#L38)). The review rule uses this definition.

**Role.** A kind of work that pstack assigns a model to, such as `bug-fix`, `judgment and prose` or `arena runners`. The `setup-pstack` skill writes one line per role into a Cursor rule file ([setup-pstack/SKILL.md lines 59 to 67](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/setup-pstack/SKILL.md?plain=1#L59-L67)). In Paseo, the `roleModels` setting holds the same choices.

**Retired role name.** A role name that upstream `setup-pstack` used before the pinned commit, such as `hardest tasks` or `how critics`. `roleModels` accepts one with a warning, and it changes no role.

## Project terms

**PR.** A GitHub pull request.

**Pin.** The upstream commit of `cursor/plugins` that the port in this repository is built from, and that CI checked. Today it is `aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb`, pstack 0.15.51. The settings page offers it as the reviewed commit. Update does not follow it.

**Pin file.** `pstack.pin`, the file that holds the pin, and nothing else. It is not a code owner path. The sync tool and CI fail unless the pin is reachable from upstream `main`.

**Port folder.** The `pstack/` folder of this repository. It holds `pstack/skills/`, one folder per upstream skill and the support skill, in the layout that Install copies into `~/.agents/skills`.

**Support skill.** `pstack/skills/pstack/`, installed as `~/.agents/skills/pstack/`. It holds upstream's files that belong to no skill, without its plugin manifests and `automations/`: the guide, `agents/` with `poteto-agent.md` and `comment-sicko.md`, the README, the license and `assets/`. It also holds the Paseo adapter, the skill index and a `SKILL.md` that the sync tool writes. It is not a skill to run.

**Paseo adapter.** `pstack/skills/pstack/docs/harness/paseo.md`, the one hand-written file in the port folder. It maps the Cursor names in the skills to their Paseo forms, on the pattern of upstream's [`docs/harness/claude-code.md`](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/docs/harness/claude-code.md).

**Rules file.** The few substitutions that the sync tool applies to upstream files. They point a ported file to the adapter and add the principle index to `worker.md`. A rule that matches nothing fails the run.

**Sync tool.** The program that builds the port folder from upstream at the pin and the rules file. Its `check` command rebuilds the folder in a temporary folder and compares every file, the adapter included, with the committed folder, byte for byte.

**Port link check.** The sync tool's `lint`, which CI runs. It checks that every relative link in the port folder, and every principle path in the ported `worker.md`, names a file that exists. It also fails on each leftover Cursor name with no cover, and names the file, the line and the name.

**Skill index.** `pstack/skills/pstack/skill-index.md`, which the sync tool writes from the ported skill folders: each skill's name, its one-line description, its path, and whether it is user only.

**`/paseo-pstack`.** The plugin's slash command in the Paseo apps. `/paseo-pstack <skill> [args]` tells the current agent to read and follow that skill's `SKILL.md` in `~/.agents/skills`, for a skill that the plugin installed.

**Install, Update.** The buttons on the settings page that build upstream pstack at one commit with the sync tool and install the build in `~/.agents/skills`. The main button installs the newest upstream commit. It reads **Install** before the first run, **Reinstall** when that commit is the installed one, and **Update** otherwise. When the reviewed commit differs, or the newest one could not be read, a second button with the same word and `reviewed` installs it.

**Installed commit.** The upstream commit of the last run that installed skills, kept in the install state.

**Install state.** `~/.local/state/paseo-pstack/state.json`, with the installed commit and, for each skill, its install token and the hash of its files. The lock file sits beside it. Every daemon of the user shares the folder.

**Install token.** A random ID that the plugin gives each folder it installs. The folder's marker file `.paseo-pstack-install` and the install state both hold it. The plugin writes a folder only while the two match.

**Owned skill.** A skill that the plugin installed, that is still in `~/.agents/skills` with its install token, and that `.skill-lock.json` does not list. `/paseo-pstack` and the profiles count only owned skills.

**Clash.** A skill name that the plugin leaves alone: a folder that it did not install, a folder whose marker holds another token, or a name that `~/.agents/.skill-lock.json`, the lock file of the `skills` command line tool, lists.

**Backup.** The folder that a run writes under `<paseo home>/plugin-data/paseo-pstack/backups/` before it writes under `~/.agents`. It holds a copy of each folder that the run replaces or removes, the install state it started from, and `manifest.json`. The manifest's `restore` field lists the steps that undo the run by hand.

**Skillsly.** A Paseo plugin that links each folder in `~/.agents/skills` into each provider's skill folder and turns a single skill on or off. Without it, Claude Code does not see pstack.

**`apply-settings`.** The plugin's call that writes the Agent profiles and the role models file from the saved settings. The settings page runs it after each save, each reset and each install that succeeds.

**`poteto-agent`, `comment-sicko`.** The two Agent profiles that `apply-settings` writes. Each one's system prompt tells the agent to read its agent file in `~/.agents/skills/pstack/agents/`. The first line of their `notes` marks them as the plugin's.

**Codex tool grants.** The grants that the plugin's `agent.create.before` hook adds to each Codex agent's tool policy, one for each of Paseo's agent tools, so the agent calls them without asking.

**Sync PR.** The PR that the weekly sync workflow opens. It changes the pin file and the ported files.

**Pin PR.** A sync PR that touches no code owner path.

**`childMode`.** The plugin setting that picks the permission mode that the role models file asks for each child agent, and the mode of the `poteto-agent` profile. `no-wider`, the default, asks for the coordinator's own mode for a child on the coordinator's provider. For a child on another provider, it asks for the highest mode whose `permissionTier` is no higher than the coordinator's own, or the provider's mode with the id `default`, else its first mode, when none fits. `full-access` asks for the mode that Paseo marks `isUnattended`.

**`roleModels`.** The plugin setting that holds the models of the pstack roles the user changed. Each role maps to an ordered list of entries, and a panel maps to a list of seats. An entry is `inherit-parent`, a provider with a model and a thinking level, or a profile. The key `default` holds the default list. A role with no key keeps pstack's default. A role that breaks the rules in a hand-edited settings file is not used, with a warning. The settings screen refuses to save such a role.

**Role models file.** `<paseo home>/plugin-data/paseo-pstack/role-models.md`. `apply-settings` writes it from `roleModels`, `childMode` and the host's providers and profiles, and the adapter's Models row names it. It lists each role's seats, each seat's entries in the order to try them with a mark, the rules for falling back, the marker line and the report lines. It takes the place of the Cursor rule file `pstack-models.mdc`.

**Entry.** One thing a seat can open: a provider, a model and a thinking level, a profile on the host, or `inherit-parent`, the coordinator's own provider and model.

**Chain.** The list of entries that one seat tries in order. The code calls it a chain, and these docs call it the seat's list.

**Default list.** The list under the key `default`. Every role tries it after its own entries, so it is the tail of each seat's list. A role with no list of its own uses it in place of pstack's default, except a panel and the judge pool, which keep pstack's seats or judges and then try it.

**Tail.** The part of a seat's list that comes from the default list. The plugin leaves out of a tail an entry that repeats an earlier entry of the seat, an entry of unknown family in a panel, and `inherit-parent` in the judge pool. Those three are the rules W1, W2 and W3.

**Fallback.** An entry of a seat after its first, which the coordinator opens when the earlier one fails. The coordinator falls back, by instruction. The plugin only marks.

**Mark.** What the plugin shows about an entry when it writes the role models file: `available`, `not available` with a reason such as `provider missing`, or `mark unknown` with a reason. A mark is a hint taken from the host, and it never stops a save.

**Marker line.** `pstack: brief read`, the last line of every reply from a child that a coordinator opened from a role. A reply that lacks it gets one follow-up. A second miss counts as a child that errored.

**Model family table.** The list of known model IDs and their families in `shared/model-families.ts`, which the panel rule of `roleModels` uses. An ID missing from it gets its text before the first `-` as its family, and a warning.

**Code owner path.** A path that `.github/CODEOWNERS` gives an owner. Every path is one except the ported files under `pstack/`, the skill index among them, and the pin file. Inside `pstack/`, poteto-mode's `SKILL.md` and `worker.md` and the adapter stay code owner paths. A PR that touches one needs the code owner's review and merge.
