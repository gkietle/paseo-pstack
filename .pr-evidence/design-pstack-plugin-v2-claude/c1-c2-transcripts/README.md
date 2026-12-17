# Criteria 1 and 2 from the 2026-12-16 session files

On 2026-12-16 some agents ran for acceptance criteria 1 and 2, and their session files are still on the machine. This folder holds scrubbed excerpts of those files. Nothing in it comes from a new run. [summary.md](summary.md) gives the verdicts and the per-agent tables. `excerpts/` holds one file per agent. A local extractor on this machine wrote those files. It is not in the repository.

## Read this first

- **Only this machine has the sources.** The session files live under `~/.claude/projects/` and `~/.codex/sessions/`, outside the repository. A reviewer on another machine can read only the excerpts.
- **The after-state runs used the real home.** They ran from 21:32 to 21:36 ICT, before the temp-HOME guard existed. The daemon was isolated, but the agents had the real HOME, and the plugin at cf598a9 had installed pstack into the real `~/.agents/skills`. The before-state runs used the old plugin at main 1a22229. The old plugin added its prompt line from `/tmp/pstack-v2-acceptance/homes/before/plugin-src`.
- **The excerpts are scrubbed.** The extractor wrote the real home as `~`, the Claude account folder as `<account>`, the user name as `<user>` and the host name as `<host>`. It also removed emails, bearer values, API keys, cookie values, JWTs and base64 runs of 40 or more characters. It failed if one of those patterns, the real home, the user name, the host name or an account folder was still in an excerpt.

## Not reproducible elsewhere

The excerpts came from the local session files of 2026-12-16 on this machine, under `~/.claude/projects/` and `~/.codex/sessions/2026/12/16/`. A local extractor read them read-only. That extractor is not committed, so CI and other machines cannot reproduce the excerpts. They can only read them. The sources were the Claude sessions in the folders `-tmp-pstack-v2-acceptance-work-{after,before}-c1-driver`, `-tmp-pstack-v2-acceptance-work-{after,before}-c2-claude-lead` and `-tmp-v2-runtime-proof-work`, and the Codex rollouts that started at 21-34-54, 21-35-04, 20-16-41, 20-16-59, 20-19-23 and 19-36-15.

## How the extractor read a session

- **Claude Code.** The model input is the system prompt and tool list of the last `api-request-shape`, plus every distinct `api-request-blob`, plus every tool result. The request blobs hold no tool results, so the extractor added them. The skill listing is the `skill_listing` attachment. A slash command that loads a skill adds a `Base directory for this skill:` message.
- **Codex.** The model input is the developer and user messages, the tool outputs and the tool definitions. The skill listing is the `<skills_instructions>` block. A `$skill` prompt adds a `<skill>` message with the SKILL.md path. A Paseo MCP call is an `McpToolCall` item, and the extractor reported its time from start to completion.
- **Paseo agent ids.** A driver's `send_agent_prompt` returns a `messageId`. The child's prompt carries the same id in its `<paseo-message>` trailer, so the extractor linked each child session to its Paseo agent id.
