# pstack in Paseo

pstack skills use Cursor names. In a Paseo agent, read this file once per session, then map each Cursor name in a skill with the tables below. `<pstack>` means the folder that holds `skills/` and `docs/`: the `pstack/` folder of the installed paseo-pstack plugin. When you cannot read `<pstack>`, report it and stop, and never fall back to another installed copy of pstack, such as the Claude Code plugin's copy or a folder from before a plugin update. If a Cursor field has no row, drop it and say so. Never pass a field or value that a tool's schema rejects.

The Paseo tools below, such as `create_agent`, are the tools that Paseo gives its agents. When your session has no Paseo tools, use your provider's own tool for the job, and say so.

## Tools

| Cursor | Paseo |
| --- | --- |
| `Task` | `create_agent`, with the brief in `initialPrompt`. It opens a child agent in your workspace and returns without waiting. Paseo tells you when the child finishes. Read its result with `get_agent_activity`. |
| `AskQuestion` | Your provider's question tool if it has one. Otherwise ask in plain text in your reply. |
| Open a todolist, or copy steps into the todolist tool | Your provider's plan or todo tool if it has one. Otherwise keep the list in your reply and update it at each phase. |
| Run another pstack skill (`/name` or "the **name** skill") | Read `<pstack>/skills/<name>/SKILL.md` and follow it. When you tell the user to run a skill, tell them to ask an agent to read and follow that file. |
| `/pstack:<skill>` | The Claude Code form of a pstack command. In Paseo, read `<pstack>/skills/<skill>/SKILL.md` and follow it. |

## Subagent fields

| Cursor | Paseo |
| --- | --- |
| `subagent_type: generalPurpose` | `create_agent` with no other instructions than the brief. |
| `poteto-agent`, `comment-sicko` | `create_agent` whose `initialPrompt` starts with `Read <pstack>/agents/<name>.md and follow it as your instructions.`, then the brief. Map the `model:` line in that file with the Models table. |
| `readonly: true` | Add "Do not edit files." to the brief, and check `git status` afterward. |
| `readonly: false` | Omit. |
| `environment: "cloud"` | `create_workspace` with worktree isolation, then `create_agent` with that workspace's `workspaceId`. Name the branch or commit the agent checks out. |
| `environment: "local"` | Omit. The child works in your workspace. |
| `cloud_base_branch: <b>` | `create_workspace` with a worktree that branches off `<b>`. |
| `run_in_background: true` | Omit. `create_agent` returns without waiting. Its `background: true` hides the agent from the user's tabs, so leave it out unless the user asks. |
| `resume` | `send_agent_prompt` to the same `agentId`. |
| `file_attachments` | List the paths in the brief. |

## Models

`create_agent` takes `provider` as a `provider/model` pair. Call `list_providers` and `list_models` to see what the host offers. Put a thinking level in `settings.thinkingOptionId`, from the options that `list_models` gives for that model.

| Cursor | Paseo |
| --- | --- |
| `claude-<family>-<version>-<effort>[-fast]`, such as `claude-opus-5-5-xhigh` | Provider `claude` with the model of that family and version from `list_models`, and the effort as the thinking option. Drop `-fast`. |
| A `gpt-*` slug | Provider `codex` with the matching model from `list_models`. |
| A `grok-*`, `gemini-*` or other slug, such as `gemini-4-neon-xhigh` | The provider that `list_providers` names for that vendor, if the host has one. Otherwise use your own provider and model, and say so. |
| `auto` or `inherit-parent` | Your own provider and model. |
| The `pstack-models.mdc` rule, `~/.cursor/rules/pstack-models.mdc` | The role models file that your coordinator line names, `<paseo home>/plugin-data/paseo-pstack/role-models.md`. Its line for a role takes the place of that role's line in the rule. Each entry is `<provider>/<model> <thinking>`. Pass `<provider>/<model>` as `create_agent`'s `provider` and the thinking level as `settings.thinkingOptionId`. With no coordinator line, use the skill's default slug for each role, mapped with the rows above, unless the user names a model. The user changes the role models with the `roleModels` setting of the paseo-pstack plugin. |
| A role value `<model> <effort>`, such as `opus high` | That model from `list_models` with that thinking option. |

## setup-pstack

Paseo has no file that it loads into every session for model choices, so the rule that `setup-pstack` writes has no reader. Run its detect, budget and confirm steps to show the user the choices. Skip the write step with the line from Cursor-only features.

## Paths

| Cursor | Paseo |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | `<pstack>/skills/` for pstack's own skills. For another skill, your provider's skill folder. |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | The installed paseo-pstack plugin. Its manifest is `paseo-plugin.json`, beside `pstack/`. |
| `.cursor/rules/*.mdc`, always-applied rules | The repository's `AGENTS.md`, or `CLAUDE.md` for a Claude Code agent when the repository has one. The model rule is the exception. See Models. |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | `<pstack>/<path>` when that file exists. Read the local copy and never fetch it. Give the user the URL when they need a link. |
| Transcripts in `~/.cursor/projects/<slug>/agent-transcripts/` | `get_agent_activity` for an agent that Paseo runs. For your own earlier sessions, your provider's transcript folder. |
| `.cursor/worktrees/`, Cursor's folder of worktrees | Paseo puts new worktrees under `$PASEO_HOME/worktrees/`, or under `worktrees.root` in Paseo's `config.json`. `git worktree list` lists every worktree of a repository wherever it lives. |

## Cursor-only features

Paseo has no Cursor Automations, Bugbot, Cursor cloud agents, or built-in PR tool. When a step needs one, put one line in your reply, `Skipped in Paseo: <step>. <reason>.`, then go on to the next step. Do not stop, ask, or retry. When a later step needs what the skipped step made, such as a URL or a key, leave a placeholder and name it in the line.

| Cursor | Paseo |
| --- | --- |
| Cursor Automations: routines, `update_state` routine calls, `api2.cursor.sh/automations` webhooks, routine wakes, and `SendToUser` secret requests | Skip with the line. |
| `.cursor/automations/` and `.cursor/benny/`, the folders of an automation pack and its configuration | Paseo has no Cursor Automations. Skip with the line. |
| `.cursor/settings.json`, which turns a Cursor plugin on for one repository, and the `.cursor` directory that holds it | Paseo has no plugin file for one repository. pstack is on for every agent of a host where the paseo-pstack plugin is installed. Skip with the line. |
| Bugbot | Bugbot comments on a GitHub PR are ordinary review threads, so triage them with the forge command that the step gives. Skip a step that starts, waits for, or configures Bugbot when the PR has no Bugbot check or comment. |
| Cursor cloud agents | `environment: "cloud"` maps to a worktree workspace, as in Subagent fields. Skip a step that needs the cloud agent itself, such as its dashboard status or its own machine. |
| A built-in PR tool | Use the forge command that the step gives, such as `gh pr create`. That is not a skip, so write no line. |
