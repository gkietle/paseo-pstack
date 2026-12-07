# Glossary

Each term has one meaning across these documents. Paseo terms come first, then pstack's terms, then the terms of this project.

## Paseo terms

**Agent.** One conversation with a coding tool such as Claude Code, Codex or Antigravity, run and managed by the Paseo daemon. An agent can be opened, prompted, archived and resumed.

**Agent tool.** A function that a plugin attaches to an agent when the agent opens. The agent calls it like any other tool. See [Attach tools to agents](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L489).

**`appendSystemPrompt`.** The list of instruction lines that an `agent.open.before` hook may extend. Paseo adds the lines after the agent's saved prompt and the daemon's own instructions, [in plugin order](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L436).

**Child agent.** An agent that another agent or a plugin opened as its child. Paseo stamps the label `paseo.parent-agent-id` on it, with the parent's ID as the value ([agent lifecycle](https://github.com/getpaseo/paseo/blob/v0.19.3/docs/agent-lifecycle.md?plain=1#L124)). Archiving the parent archives its children, with two exceptions listed in the [same document](https://github.com/getpaseo/paseo/blob/v0.19.3/docs/agent-lifecycle.md?plain=1#L129-L134).

**Daemon.** The local Paseo server that runs your agents. The desktop, mobile and web apps and the `paseo` command line connect to it.

**Detach.** A user action that turns a child agent into a top-level agent. It removes the `paseo.parent-agent-id` label and leaves the agent running ([agent lifecycle](https://github.com/getpaseo/paseo/blob/v0.19.3/docs/agent-lifecycle.md?plain=1#L151)).

**Hook.** A plugin function that Paseo calls at a fixed point in the life of an agent, a workspace or a worktree. This plugin uses one hook, `agent.open.before`.

**`agent.open.before`.** The hook that Paseo calls each time an agent opens: when it is created, resumed, refreshed or imported. It may change only the launch's environment, `appendSystemPrompt`, tools, MCP servers and launch wrap ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L360-L366)).

**Label.** A string key and string value attached to an agent, used for filtering and tagging. Hooks can read an agent's labels.

**Plugin.** Trusted code that extends Paseo. Its server part runs unsandboxed with the access of the user who runs the daemon ([CLI reference](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L3771)).

**Plugin ID.** The `id` in a plugin's `paseo-plugin.json`. Paseo runs the hooks of different plugins in plugin-ID order ([ordering](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L782-L790)).

**Provider.** A coding tool that Paseo runs, such as Claude Code, Codex or Antigravity. Paseo runs Antigravity through its `agy` command over ACP ([Antigravity](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/supported-providers/antigravity.md)).

**ACP.** The Agent Client Protocol, which Paseo uses to talk to some providers. Paseo's ACP adapter does not pass system instructions to its providers ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L436)).

**Settings document.** A JSON document that a plugin defines with `defineSettings` and reads in its server code. Paseo stores it on the daemon's host and keeps it through restarts, reloads and updates. Removing the plugin deletes it ([settings](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L1955-L2034)).

**Slash command.** A command that a plugin registers in the Paseo apps. The user types `/name args` in the message box, and the text is not sent to the agent ([slash commands](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L2637-L2640)).

**Top-level agent.** An agent with no `paseo.parent-agent-id` label: one that you opened yourself, or a child that was detached.

## pstack terms

**pstack.** Lauren Tan's set of agent skills, published in the [`pstack/` folder of `cursor/plugins`](https://github.com/cursor/plugins/tree/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack) under the MIT license.

**Skill.** A folder with a `SKILL.md` file that an agent reads and follows. Its front matter names it and describes when to use it.

**`disable-model-invocation`.** A front matter field. When it is `true`, the agent does not start the skill on its own; the user starts it. At the pinned commit, 59 of the 60 skills set it, `poteto-mode` among them ([poteto-mode/SKILL.md line 4](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/SKILL.md?plain=1#L4)). `setup-pstack` is the one that does not.

**poteto-mode.** The skill that sets pstack's way of working: its principles, how to use subagents, and how to write the reply. Its `SKILL.md` holds the Principles index.

**Principle.** One of the 24 `principle-*` skills. Each is a short leaf file that poteto-mode's Principles index links to.

**Coordinator.** The agent that runs a task and starts other agents for parts of it. In this plugin, a top-level agent.

**Worker.** An agent that a coordinator started for one part of a task. It reads `poteto-mode/worker.md`, the short rule set for workers. In this plugin, a child agent.

**Panel.** Several agents on different models that work on the same question at once. pstack's panel skills are `arena`, `interrogate` and `swarm`.

**Seat.** One agent in a panel. The `arena` skill picks one model family per seat ([arena/SKILL.md line 17](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/arena/SKILL.md?plain=1#L17)).

**Model family.** The group a model belongs to by its maker and line, such as Claude, GPT or Gemini. `arena` names how to tell families apart in the same line 17.

**Role.** A kind of work that pstack assigns a model to, such as `bug-fix`, `judgment and prose` or `arena runners`. The `setup-pstack` skill writes one line per role into a Cursor rule file ([setup-pstack/SKILL.md lines 59 to 67](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/setup-pstack/SKILL.md?plain=1#L59-L67)).

## Project terms

**Pin.** The upstream commit of `cursor/plugins` that the port is built from. Today it is `aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb`, pstack 0.15.51.

**Rules file.** The list of substitutions that the sync tool applies to upstream files. A rule that matches nothing fails the run.

**Sync tool.** The program that builds the ported skills tree from upstream at the pin and the rules file. With `--check`, it rebuilds the tree in a temporary folder and compares it with the committed tree byte for byte.

**Ported skills tree.** The `skills/` folder of this repository, one folder per skill, as the sync tool writes it.

**Pin PR.** A pull request that moves the pin and commits the tree the sync tool builds from the new pin.

**Principle line.** The one line that the plugin's hook adds to an agent's `appendSystemPrompt`. It tells the agent which file to read first.

**`<abs>`.** The absolute path of the folder where Paseo installed the plugin. The principle lines name files under `<abs>/skills/`.

**Code owner path.** A path listed in `.github/CODEOWNERS`. A pull request that touches one needs the code owner's review and merge.
