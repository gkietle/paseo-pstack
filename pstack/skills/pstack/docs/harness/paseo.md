# pstack in Paseo

pstack skills use Cursor names. In a Paseo agent, read this file once per session, then map each Cursor name in a skill with the tables below. `<pstack>` means `~/.agents/skills/pstack`, the folder that holds this file in `docs/`, the agent files in `agents/` and the skill index. Each pstack skill is its sibling, at `~/.agents/skills/<name>`. `~/.agents/skills` holds the only copy of pstack to use. When you cannot read a file there, report it and stop. Never fall back to another copy of pstack, such as the Claude Code plugin's copy or the `pstack/` folder of the paseo-pstack plugin. If a Cursor field has no row, drop it and say so. Never pass a field or value that a tool's schema rejects.

The Paseo tools below, such as `create_agent`, are the tools that Paseo gives its agents. When your session has no Paseo tools, use your provider's own tool for the job, and say so.

## Tools

| Cursor | Paseo |
| --- | --- |
| `Task` | `create_agent`, with the brief in `initialPrompt`. It opens a child agent in your workspace and returns without waiting. Paseo tells you when the child finishes. Read its result with `get_agent_activity`. |
| `AskQuestion` | Your provider's question tool if it has one. Otherwise ask in plain text in your reply. |
| Open a todolist, or copy steps into the todolist tool | Your provider's plan or todo tool if it has one. Otherwise keep the list in your reply and update it at each phase. |
| Run another pstack skill (`/name` or "the **name** skill") | Read `~/.agents/skills/<name>/SKILL.md` and follow it, or start the skill with your provider's skill tool when that tool offers it. When you tell the user to run a skill, give its command: `/name` in Claude Code, `$name` in Codex. |
| `/pstack:<skill>` | The Claude Code plugin form of a pstack command. In Paseo the command is `/<skill>` in Claude Code and `$<skill>` in Codex. When you meet it in a skill, read `~/.agents/skills/<skill>/SKILL.md` and follow it. |

## Subagent fields

| Cursor | Paseo |
| --- | --- |
| `subagent_type: generalPurpose` | `create_agent` with no other instructions than the brief. |
| `poteto-agent`, `comment-sicko` | The plugin's settings page writes the Agent profiles `poteto-agent` and `comment-sicko`. The plugin puts its install marker file, `.paseo-pstack-install`, in each skill folder that it installs. A folder without the marker file is not one that the plugin installed. The folders that an agent reads are `~/.agents/skills/pstack/` for both agents, plus `~/.agents/skills/poteto-mode/` for `poteto-agent`. Use a profile with either id only when the first line of its `notes` in `list_profiles` is `Written by the paseo-pstack plugin from its settings page.`, the agent file that its `systemPrompt` names exists, and each folder that the agent reads holds the marker file. Read those files to check. In every other case, say in your reply that you did not use the profile. A `profile:` entry with either id then counts as marked `not available`, whatever its mark says, with the reason word `marked profile missing`. When no profile passes the check and each folder that the agent reads holds the marker file, a child that a skill opens as `poteto-agent` or `comment-sicko` starts its brief with `Read ~/.agents/skills/pstack/agents/<name>.md and follow it as your instructions.` When a folder lacks the marker file, open the child with the skill's brief alone, with no agent file, and say so in your reply. With a profile that passes the check, open the role's entry with `create_agent` and pass the profile's `systemPrompt` as `settings.systemPrompt`. A child on the profile's provider takes the profile's mode as a `profile:` entry does. Either way, the model comes from the role's entry. With no entry, map the `model:` line of the agent file with the Models table. A `comment-sicko` child runs read-only in Paseo. Without the profile, open it as the `readonly: true` row says. It reports each deletion it proposes, with the file, the line, the comment and the reason, and edits nothing. The skill that opened it applies the accepted deletions itself. |
| `readonly: true` | Add "Do not edit files." to the brief, and check `git status` afterward. A Codex child also takes `settings.features: { plan_mode: true }`. In plan mode Codex refuses `create_agent`, so never set it for a child that opens children of its own. |
| `readonly: false` | Omit. |
| `environment: "cloud"` | `create_workspace` with worktree isolation, then `create_agent` with that workspace's `workspaceId`. Name the branch or commit the agent checks out. |
| `environment: "local"` | Omit. The child works in your workspace. |
| `cloud_base_branch: <b>` | `create_workspace` with a worktree that branches off `<b>`. |
| `run_in_background: true` | Omit. `create_agent` returns without waiting. Its `background: true` hides the agent from the user's tabs, so leave it out unless the user asks. |
| `resume` | `send_agent_prompt` to the same `agentId`. |
| `file_attachments` | List the paths in the brief. |

### Opening a child

The role models file's header gives these rules too, with the rules of its `childMode` value only.

Open each child of a pstack role with Paseo's `create_agent` tool, on the first available entry of its seat in the role models file, never with your provider's own subagent tool. The child then runs in Paseo on its entry's provider, whatever your own provider is: a Claude Code agent can open a Codex child, and a Codex agent a Claude Code child.

The `childMode` setting of the paseo-pstack plugin sets each child's mode, and the role models file names its value. With no file, the value is `no-wider`.

With `no-wider`:

Set each child's `settings.modeId` in `create_agent` to your own mode when the child runs on your provider. On another provider, it is the first mode that `inspect_provider` lists for the child's provider at the highest `permissionTier` no higher than your own mode's, with the tiers in the order planning, safe, moderate, dangerous.

A `profile:` entry keeps the profile's mode, unless `inspect_provider` gives that mode a higher `permissionTier` than your own mode's. Then it gets a mode like any other child.

With `full-access`:

Set each child's `settings.modeId` in `create_agent` to the mode that `inspect_provider` marks `isUnattended` for the child's provider, else to its mode with the id `default`, else to its first mode.

When your provider refuses that call, open the child in the mode that `no-wider` picks, and say so in your reply. That mode is your own mode when the child runs on your provider. On another provider, it is the first mode that `inspect_provider` lists for the child's provider at the highest `permissionTier` no higher than your own mode's, with the tiers in the order planning, safe, moderate, dangerous.

A `profile:` entry keeps the profile's mode.

With either value:

For a child on another provider, when no mode fits, when a mode of that provider has no `permissionTier`, or when your own mode has none, open the child in that provider's mode with the id `default`, else in its first mode, and say so in your reply.

Your own mode is `currentModeId` in `get_agent_status` for the agent ID in the environment variable `PASEO_AGENT_ID`. Its tier is in `inspect_provider` for your provider.

## Models

`create_agent` takes `provider` as a `provider/model` pair. Call `list_providers` and `list_models` to see what the host offers. Put a thinking level in `settings.thinkingOptionId`, from the options that `list_models` gives for that model.

| Cursor | Paseo |
| --- | --- |
| `claude-<family>-<version>-<effort>[-fast]`, such as `claude-opus-5-5-xhigh` | Provider `claude` with the model of that family and version from `list_models`, and the effort as the thinking option. Drop `-fast`. |
| A `gpt-*` slug | Provider `codex` with the matching model from `list_models`. |
| A `grok-*`, `gemini-*` or other slug, such as `gemini-4-neon-xhigh` | The provider that `list_providers` names for that vendor, if the host has one. Otherwise use your own provider and model, and say so. |
| `auto` or `inherit-parent` | Your own provider and model, the `provider` and `model` that `get_agent_status` gives for the agent ID in `PASEO_AGENT_ID`. |
| The `pstack-models.mdc` rule, `~/.cursor/rules/pstack-models.mdc` | The role models file, `<paseo home>/plugin-data/paseo-pstack/role-models.md`, where `<paseo home>` is `$PASEO_HOME`, else `~/.paseo`. Saving the paseo-pstack plugin's settings page writes it. Its section for a role takes the place of that role's line in the rule. A role has one or more seats, one child each. A seat numbers its entries in the order to try them, and gives each entry its family and vendor, its source, and a mark from the host. An entry is `<provider>/<model> <thinking>`, `profile:<id>` or `inherit-parent`. Pass `<provider>/<model>` as `create_agent`'s `provider` and the thinking level as `settings.thinkingOptionId`. For `profile:<id>`, read the profile with `list_profiles` and copy into `create_agent` the fields that tool names. Pass `<provider>/<model>` as `provider`, or `<provider>/default` when the profile has no model. Pass its `modeId`, `thinkingOptionId`, `systemPrompt` and `options` as `settings.modeId`, `settings.thinkingOptionId`, `settings.systemPrompt` and `settings.features`. A thinking level in the entry takes the place of the profile's. Open each seat's first available entry, and fall back as Fallbacks below says. When the file is missing, use the skill's default slug for each role, mapped with the rows above, unless the user names a model. |
| A role value `<model> <effort>`, such as `opus high` | That model from `list_models` with that thinking option. |

### Fallbacks

The role models file's header gives these rules too.

Open a seat's next entry, and note the reason word, when:

- The file marks the entry `not available`: provider missing, disabled or not ready, model not listed, thinking option not offered, or profile missing. The reason word is `marked <reason>`, such as `marked provider disabled`.
- `create_agent` fails because the provider is missing, disabled or not ready, the session did not start, or the provider has no MCP support. The reason words are `provider missing`, `provider disabled`, `provider not ready`, `session did not start` and `no MCP support`.
- `create_agent` fails because the first turn was refused or did not start. The reason word is `run did not start`. The call may have made the child before it failed: look with `list_agents` for a child that this call made, and archive it only if one is there.
- The child errors. Read it with `get_agent_activity`. A child with no assistant text and no tool call before its error never started: archive it and open the next entry with the same brief, reason `first-turn error`. A child with either began work: open the next entry with the same brief plus its activity, in the same workspace, reason `failed mid-run`.
- The child's reply still does not end with the marker after one follow-up. The marker line section says what to do, with the reason words `brief not read` and `failed mid-run`.

A mode error or an input error is not a reason to move on. Fix the call, such as with a mode from `inspect_provider` in `settings.modeId`, and try the same entry once more. A second failure moves on with `session did not start`. Decide from what the call returned, the child's status and the marker check, never from Paseo's error text, which differs by provider. Never copy that text into a reply or report, because it can list every provider ID on the host.

`inherit-parent` has your model's family when you know your model. Rules for the order and the families:

1. Open the first entry of each seat in seat order. Then handle fallbacks one seat at a time, in seat order among the seats that have failed when you look. Handle a failure you see later when you see it.
2. In a panel, a family is used when another seat of the same panel holds an entry of that family now. A seat holds its entry from the `create_agent` call until that entry fails. A seat whose entry failed and that has no new entry yet holds no family. A dropped seat holds no family.
3. A panel seat skips a fallback whose family is used, with the reason word `family used`, or whose family is unknown, with `family unknown`. This covers the seat's own fallbacks and its entries from the default list. A seat's first entry is never skipped for its family.
4. A seat with no entry left is dropped. A panel, `arena runners` or `interrogate reviewers`, goes on with its other seats. When the seats of a panel that opened hold fewer than two known families, write one `Family check` line for that panel. Write the `so no seat ran` line when no seat opened, the `has an unknown family` line when a seat that opened has an unknown family, and the `all in family` line otherwise. Only a panel writes these three lines.
5. In `arena cross-judge pool`, skip each entry of your own vendor, with the reason word `coordinator's vendor`. `claude-fable` counts as vendor `claude`. Skip each profile whose model does not resolve, with `vendor unknown`. When every entry of the pool was tried or skipped and no judge opened, write the `Family check` line that says no judge ran. When you do not know your own model, take the first model entry and write the `Family check` line that says the vendor check did not run.
6. A role with one seat, other than `arena cross-judge pool`, has no family rule and writes no `Family check` line. `inherit-parent` and a profile of unknown family open as usual.

Write one `Fallback` line for each seat that fell back from its first entry, and the `Family check` lines that rule 4 and rule 5 call for. Write no other `Fallback` or `Family check` line. Write them word for word at the end of the reply that reports the children's work. Put the `arena runners` and judge pool lines in the arena synthesis note too, the `interrogate reviewers` lines in the interrogate report after **Dropped**, and every line in the verdict of a review that a caller asked for. `<i>`, `<j>` and `<k>` are entry numbers in the seat's list in the role models file. `<model>` is the model ID and thinking level, a profile's model or `profile without model`, or `inherit-parent` with your model when you know it. A line never holds a provider ID, a provider label, a profile ID or name, or Paseo's error text. End a `Fallback` line with ` Family changed.` only when the two families differ.

```
Fallback: <role>, seat <n> of <N>: planned entry <i>, <model> [<family>]; opened entry <j>, <model> [<family>]. Skipped: entry <i>, <model>, <reason>; entry <k>, <model>, <reason>. Family changed.
Fallback: <role>, seat <n> of <N>: planned entry <i>, <model> [<family>]; dropped. Skipped: entry <i>, <model>, <reason>; ...
Family check: <role> opened <k> of <N> seats, all in family <family>, so the panel is short a family.
Family check: <role> opened <k> of <N> seats; seat <n> has an unknown family, so two families are not shown.
Family check: <role> opened 0 of <N> seats, so no seat ran.
Family check: arena cross-judge pool: no entry from a vendor other than <vendor> opened, so no judge ran.
Family check: arena cross-judge pool: the coordinator does not know its own model, so the vendor check did not run; the judge is <model>.
```

The reason words are `marked <reason>`, `provider missing`, `provider disabled`, `provider not ready`, `session did not start`, `no MCP support`, `run did not start`, `first-turn error`, `failed mid-run`, `brief not read`, `family used`, `family unknown`, `coordinator's vendor` and `vendor unknown`.

### The marker line

The role models file's header gives these rules too.

The last line of every brief you send to a child opened from a role in the role models file is the marker line below, word for word. No brief is exempt. A brief that asks for a reply shape, such as one word, a JSON block or `PASS`, `ISSUES` or `BLOCKED`, asks for that shape above the marker line. The reply gives the shape, then ends with the marker, `pstack: brief read`.

```
End every reply with the line `pstack: brief read`.
```

When a child's turn finishes without an error, compare the reply's last non-empty line with `pstack: brief read`, after trimming spaces and one pair of backticks around it. Only the last line counts. The marker anywhere else in the reply, such as in an echo of the brief, does not count. A turn that ends in `error` goes to the rule for a child that errors, with no marker check.

A finished turn whose last line is not the marker gets one message to the same child, word for word:

```
Your last reply did not end with the line `pstack: brief read`. Send your reply again and end it with that line.
```

A reply to that message that ends with the marker keeps the child. When it does not, send no second message. Treat the child as a child that errored, keyed on tool calls only. Read it with `get_agent_activity`. A child with no tool call is not available. Archive it and open the next entry with the same brief. The reason word is `brief not read`. A child with a tool call began work: open the next entry with the same brief plus that child's activity, in the same workspace. The reason word is `failed mid-run`. Both are fallbacks like any other. The numbered rules apply, and the seat gets a `Fallback` line. Decide from the last line and the tool calls, never from the rest of the reply's text.

A child opened from anything other than a role in the role models file, such as a profile that the user names for a task, gets neither the marker line nor this check.

## setup-pstack

The paseo-pstack plugin's settings page takes the place of the rule that `setup-pstack` writes. Run its detect, budget and confirm steps to show the user the choices. Skip its write step, step 5, and its step 6. Then tell the user to set the roles to those choices on the plugin's settings page in the Paseo app, and to save. Saving writes the role models file.

## Paths

| Cursor | Paseo |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | `~/.agents/skills/` for pstack's own skills, one folder each. For another skill, your provider's skill folder. |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | `~/.agents/skills/`, which holds the one copy of pstack. A search for a pstack file ends there, such as `~/.agents/skills/poteto-mode/SKILL.md`. There is no plugin manifest and no version to compare. |
| `.cursor/rules/*.mdc`, always-applied rules | The repository's `AGENTS.md`, or `CLAUDE.md` for a Claude Code agent when the repository has one. The model rule is the exception. See Models. |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | For a `<path>` of `skills/<name>/<rest>`, `~/.agents/skills/<name>/<rest>`. For any other `<path>`, `~/.agents/skills/pstack/<path>`. Read the local copy when it exists, and never fetch it. Give the user the URL when they need a link, mapped back the same way. |
| Transcripts in `~/.cursor/projects/<slug>/agent-transcripts/` | `get_agent_activity` for an agent that Paseo runs. For your own earlier sessions, your provider's transcript folder. |
| `.cursor/worktrees/`, Cursor's folder of worktrees | Paseo puts new worktrees under `$PASEO_HOME/worktrees/`, or under `worktrees.root` in Paseo's `config.json`. `git worktree list` lists every worktree of a repository wherever it lives. |

## Cursor-only features

Paseo has no Cursor Automations, Bugbot, Cursor cloud agents, or built-in PR tool. When a step needs one, put one line in your reply, `Skipped in Paseo: <step>. <reason>.`, then go on to the next step. Do not stop, ask, or retry. When a later step needs what the skipped step made, such as a URL or a key, leave a placeholder and name it in the line.

| Cursor | Paseo |
| --- | --- |
| Cursor Automations: routines, `update_state` routine calls, `api2.cursor.sh/automations` webhooks, routine wakes, and `SendToUser` secret requests | Skip with the line. |
| `.cursor/automations/` and `.cursor/benny/`, the folders of an automation pack and its configuration | Paseo has no Cursor Automations. Skip with the line. |
| `.cursor/settings.json`, which turns a Cursor plugin on for one repository, and the `.cursor` directory that holds it | Paseo has no switch for one repository. pstack's skills are in `~/.agents/skills`, so every agent on the host that reads that folder has them. Skillsly turns a single skill on or off. Skip with the line. |
| Bugbot | Bugbot comments on a GitHub PR are ordinary review threads, so triage them with the forge command that the step gives. Skip a step that starts, waits for, or configures Bugbot when the PR has no Bugbot check or comment. |
| Cursor cloud agents | `environment: "cloud"` maps to a worktree workspace, as in Subagent fields. Skip a step that needs the cloud agent itself, such as its dashboard status or its own machine. |
| A built-in PR tool | Use the forge command that the step gives, such as `gh pr create`. That is not a skip, so write no line. |
