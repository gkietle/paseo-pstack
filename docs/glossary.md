# Glossary

Paseo terms come first, then pstack's terms, then the terms of this project.

## Paseo terms

**Agent.** One conversation with a coding tool such as Claude Code, Codex or Antigravity, run and managed by the Paseo daemon. An agent can be opened, prompted, archived and resumed.

**Agent tool.** A function that a plugin attaches to an agent when the agent opens. The agent calls it like any other tool. See [Attach tools to agents](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L489).

**`appendSystemPrompt`.** The list of instruction lines that an `agent.open.before` hook may extend. Paseo adds the lines after the agent's saved prompt and the daemon's own instructions, [in plugin order](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L436).

**Child agent.** An agent that another agent or a plugin opened as its child. Paseo stamps the label `paseo.parent-agent-id` on it, with the parent's ID as the value ([agent lifecycle](https://github.com/getpaseo/paseo/blob/v0.19.3/docs/agent-lifecycle.md?plain=1#L124)). Archiving the parent archives its children, with two exceptions listed in the [same document](https://github.com/getpaseo/paseo/blob/v0.19.3/docs/agent-lifecycle.md?plain=1#L129-L134).

**Daemon.** The local Paseo server that runs your agents. The desktop, mobile and web apps and the `paseo` command line connect to it.

**Detach.** A user action that turns a child agent into a top-level agent. It removes the `paseo.parent-agent-id` label and leaves the agent running ([agent lifecycle](https://github.com/getpaseo/paseo/blob/v0.19.3/docs/agent-lifecycle.md?plain=1#L151)).

**Hook.** A plugin function that Paseo calls at a fixed point in the life of an agent, a workspace or a worktree. This plugin uses one hook, `agent.open.before`.

**`agent.open.before`.** The hook that Paseo calls each time an agent opens. The request gives one of four reasons: `create`, `resume`, `refresh` or `import` ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L404)). The hook may change only the launch's environment, `appendSystemPrompt`, tools, MCP servers and launch wrap ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L360-L366)).

**Label.** A string key and string value attached to an agent, used for filtering and tagging. Hooks can read an agent's labels.

**Plugin.** Trusted code that extends Paseo. Its server part runs unsandboxed with the access of the user who runs the daemon ([CLI reference](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L3771)).

**Plugin ID.** The `id` in a plugin's `paseo-plugin.json`. Paseo runs the hooks of different plugins in plugin-ID order ([ordering](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L782-L790)).

**Provider.** A coding tool that Paseo runs, such as Claude Code, Codex or Antigravity. Paseo runs Antigravity through its `agy` command over ACP ([Antigravity](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/supported-providers/antigravity.md)).

**Plugin provider.** A provider that a plugin adds. Paseo hands it the composed prompt, and the provider must apply it itself ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L436)). Paseo's Antigravity provider is the bundled plugin provider `antigravity-provider`. It passes the prompt to `agy` only when `agy` reports the capability `antigravity.systemPrompt.append` ([provider.ts lines 53 to 60](https://github.com/getpaseo/paseo/blob/v0.19.3/plugins/antigravity-provider/server/provider.ts#L53-L60)).

**ACP.** The Agent Client Protocol, which Paseo uses to talk to some providers. Paseo's ACP adapter does not pass system instructions to its providers ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L436)).

**Settings document.** A JSON document that a plugin defines with `defineSettings`, registers with `server.registerSettings` and reads in its server code. Paseo stores it on the daemon's host and keeps it through restarts, reloads and updates. Removing the plugin deletes it ([settings](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L1955-L2034)).

**Settings screen.** A screen that a plugin's client code registers with `client.addSettingsScreen`. Paseo opens it from the plugin's row under Settings, Plugins ([settings screens](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L1900-L1908)).

**Slash command.** A command that a plugin registers in the Paseo apps. The user types `/name args` in the message box, and the text is not sent to the agent ([slash commands](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L2637-L2640)).

**Top-level agent.** An agent with no `paseo.parent-agent-id` label: one that you opened yourself, or a child that was detached.

## pstack terms

**pstack.** Lauren Tan's set of agent skills, published in the [`pstack/` folder of `cursor/plugins`](https://github.com/cursor/plugins/tree/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack) under the MIT license.

**Skill.** A folder with a `SKILL.md` file that an agent reads and follows. Its front matter names it and describes when to use it.

**`disable-model-invocation`.** A front matter field. When it is `true`, the agent does not start the skill on its own; the user starts it. At the pinned commit, 59 of the 60 skills set it, `poteto-mode` among them ([poteto-mode/SKILL.md line 4](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/SKILL.md?plain=1#L4)). `setup-pstack` is the one that does not.

**poteto-mode.** The skill that sets pstack's way of working: its principles, how to use subagents, and how to write the reply. Its `SKILL.md` holds the Principles index.

**Principle.** One of the 24 `principle-*` skills, each a short leaf file. poteto-mode's Principles index names each one but does not link it. Line 33 gives the naming rule, `principle-<title>`, and line 11 says that bundled skills live at `../<name>/SKILL.md` from poteto-mode's `SKILL.md` ([poteto-mode/SKILL.md](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/SKILL.md?plain=1#L11-L33)).

**Coordinator.** The agent that runs a task and starts other agents for parts of it. In this plugin, a top-level agent, or a child with a label that `coordinatorLabels` lists.

**Worker.** An agent that a coordinator started for one part of a task. It reads `poteto-mode/worker.md`, the short rule set for workers. In this plugin, any other child agent.

**Panel.** Several agents that work on the same question at once, one per seat of a role. pstack's panel skills are `arena` and `interrogate`. Their roles are `arena runners` and `interrogate reviewers` ([setup-pstack line 40](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/setup-pstack/SKILL.md?plain=1#L40)). `arena cross-judge pool` is not a panel. It is one seat whose list is the order to try the judges.

**swarm.** A pstack skill that fans work out to workers on the one model of the `swarm workers` line, as slices, as a race of identical briefs, or both ([swarm lines 21 and 22](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/swarm/SKILL.md?plain=1#L21-L22)). It is not a panel.

**Seat.** One child agent that a role opens. A panel runs one seat per item of its role's list, and `arena` may repeat one model when the work depends on output volume more than on judgment ([arena line 17](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/arena/SKILL.md?plain=1#L17)). In this plugin, each seat has its own list of entries, and every other role has one seat.

**Model family.** The group a model slug belongs to. `arena` tells families apart by slug prefix, and the longest match wins: `claude-fable-*`, `claude-*` and `gemini-*`, after dropping a leading `cursor-`. Any other slug's family is its text before the first hyphen ([arena line 17](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/arena/SKILL.md?plain=1#L17)). Fable is its own family ([setup-pstack line 38](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/setup-pstack/SKILL.md?plain=1#L38)). The review rule uses this definition.

**Role.** A kind of work that pstack assigns a model to, such as `bug-fix`, `judgment and prose` or `arena runners`. The `setup-pstack` skill writes one line per role into a Cursor rule file ([setup-pstack/SKILL.md lines 59 to 67](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/setup-pstack/SKILL.md?plain=1#L59-L67)). In Paseo, the `roleModels` setting holds the same choices.

**Retired role name.** A role name that upstream `setup-pstack` used before the pinned commit, such as `hardest tasks` or `how critics`. `roleModels` accepts one with a warning, and it changes no role.

## Project terms

**PR.** A GitHub pull request.

**Pin.** The upstream commit of `cursor/plugins` that the port is built from. Today it is `aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb`, pstack 0.15.51.

**Pin file.** `pstack.pin`, the file that holds the pin, and nothing else. It is not a code owner path. The sync tool and CI fail unless the pin is reachable from upstream `main`.

**Port folder.** The `pstack/` folder of this repository. It mirrors upstream `pstack/` without its two plugin manifests, so upstream's relative links resolve unchanged.

**Paseo adapter.** `pstack/docs/harness/paseo.md`, the one hand-written file in the port folder. It maps the Cursor names in the skills to their Paseo forms, on the pattern of upstream's [`docs/harness/claude-code.md`](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/docs/harness/claude-code.md).

**Rules file.** The few substitutions that the sync tool applies to upstream files. They point a ported file to the adapter and add the principle index to `worker.md`. A rule that matches nothing fails the run.

**Sync tool.** The program that builds the port folder from upstream at the pin and the rules file. Its `check` command rebuilds the folder in a temporary folder and compares every file, the adapter included, with the committed folder, byte for byte.

**Port link check.** The sync tool's `lint`, which CI runs. It checks that every relative link in the port folder, and every principle path in the ported `worker.md`, names a file that exists. It also fails on each leftover Cursor name with no cover, and names the file, the line and the name.

**Skill index.** `pstack/skill-index.md`, which the sync tool writes from the ported skill folders: each skill's name, its one-line description, its path, and whether it is user only. The principle line gives its path.

**`/paseo-pstack`.** The plugin's slash command in the Paseo apps. `/paseo-pstack <skill> [args]` tells the current agent to read and follow that skill's `SKILL.md`.

**Sync PR.** The PR that the weekly sync workflow opens. It changes the pin file and the ported files.

**Pin PR.** A sync PR that touches no code owner path.

**Principle line.** The one line that the plugin's hook adds to an agent's `appendSystemPrompt`. It tells the agent which file to read first, and where the skill index is. A top-level agent gets the coordinator line, and a child agent gets the worker line. A child with a label that `coordinatorLabels` lists gets the coordinator line.

**`<abs>`.** The absolute path of the folder where Paseo installed the plugin. The principle lines name files under `<abs>/pstack/`.

**`coordinatorLabels`.** The plugin setting that lists labels, each written `key=value`. An agent that carries one of them gets the coordinator line, even when it is a child.

**`childMode`.** The plugin setting that picks the permission mode that the coordinator line asks for each child agent. `no-wider`, the default, asks for the coordinator's own mode for a child on the coordinator's provider. For a child on another provider, it asks for the highest mode whose `permissionTier` is no higher than the coordinator's own, or the provider's mode with the id `default`, else its first mode, when none fits. `full-access` asks for the mode that Paseo marks `isUnattended`.

**`roleModels`.** The plugin setting that holds the models of the pstack roles the user changed. Each role maps to an ordered list of entries, and a panel maps to a list of seats. An entry is `inherit-parent`, a provider with a model and a thinking level, or a profile. The key `default` holds the default list. A role with no key keeps pstack's default. A role that breaks the rules in a hand-edited settings file is not used, with a warning. The settings screen refuses to save such a role.

**Role models file.** `<paseo home>/plugin-data/paseo-pstack/role-models.md`. The hook writes it from `roleModels` and the host's providers and profiles before each coordinator line, and the line names it. It lists each role's seats, each seat's entries in the order to try them with a mark, the rules for falling back, the marker line and the report lines. It takes the place of the Cursor rule file `pstack-models.mdc`.

**Entry.** One thing a seat can open: a provider, a model and a thinking level, a profile on the host, or `inherit-parent`, the coordinator's own provider and model.

**Chain.** The list of entries that one seat tries in order. The code calls it a chain, and these docs call it the seat's list.

**Default list.** The list under the key `default`. Every role tries it after its own entries, so it is the tail of each seat's list. A role with no list of its own uses it in place of pstack's default, except a panel and the judge pool, which keep pstack's seats or judges and then try it.

**Tail.** The part of a seat's list that comes from the default list. The plugin leaves out of a tail an entry that repeats an earlier entry of the seat, an entry of unknown family in a panel, and `inherit-parent` in the judge pool. Those three are the rules W1, W2 and W3.

**Fallback.** An entry of a seat after its first, which the coordinator opens when the earlier one fails. The coordinator falls back, by instruction. The plugin only marks.

**Mark.** What the plugin shows about an entry at a coordinator open: `available`, `not available` with a reason such as `provider missing`, or `mark unknown` with a reason. A mark is a hint taken from the host, and it never stops a save.

**Marker line.** `pstack: brief read`, the last line of every reply from a child that a coordinator opened from a role. A reply that lacks it gets one follow-up. A second miss counts as a child that errored.

**Model family table.** The list of known model IDs and their families in `shared/model-families.ts`, which the panel rule of `roleModels` uses. An ID missing from it gets its text before the first `-` as its family, and a warning.

**Code owner path.** A path that `.github/CODEOWNERS` gives an owner. Every path is one except the ported files under `pstack/`, the skill index among them, and the pin file. A PR that touches one needs the code owner's review and merge.
