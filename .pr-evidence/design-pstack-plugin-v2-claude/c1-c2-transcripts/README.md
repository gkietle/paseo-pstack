# Criteria 1 and 2 from the 2026-12-16 session files

On 2026-12-16 some agents ran for acceptance criteria 1 and 2, and their session files are still on the machine. This folder holds scrubbed excerpts of those files. Nothing in it comes from a new run. [summary.md](summary.md) gives the verdicts and the per-agent tables. `excerpts/` holds one file per agent. `extract.py` wrote those files.

## Read this first

- **Only this machine has the sources.** The session files live under `~/.claude/projects/` and `~/.codex/sessions/`, outside the repository. A reviewer on another machine can read only the excerpts.
- **The after-state runs used the real home.** They ran from 21:32 to 21:36 ICT, before the temp-HOME guard existed. The daemon was isolated, but the agents had the real HOME, and the plugin at cf598a9 had installed pstack into the real `~/.agents/skills`. The before-state runs used the old plugin at main 1a22229. The old plugin added its prompt line from `/tmp/pstack-v2-acceptance/homes/before/plugin-src`.
- **The excerpts are scrubbed.** `extract.py` writes the real home as `~`, the Claude account folder as `<account>`, the user name as `<user>` and the host name as `<host>`. It also removes emails, bearer values, API keys, cookie values, JWTs and base64 runs of 40 or more characters. It exits 1 if one of those patterns, the real home, the user name, the host name or an account folder is still in an excerpt.

## Rerun

Run this from the repository root on the machine that ran the agents. It opens each session file read-only and writes only `excerpts/`.

```bash
T=$(mktemp -d /tmp/pstack-v2-tx.XXXXXX); mkdir -p "$T/home" "$T/paseo"
D="$PWD/.pr-evidence/design-pstack-plugin-v2-claude/c1-c2-transcripts"
P="$HOME/.claude/projects"; C="$HOME/.codex/sessions/2026/12/16"
env -i PATH="$PATH" LANG=C.UTF-8 HOME="$T/home" PASEO_HOME="$T/paseo" python3 -I "$D/extract.py" --out "$D/excerpts" \
  "$P"/-tmp-pstack-v2-acceptance-work-after-c1-driver/*.jsonl \
  "$P"/-tmp-pstack-v2-acceptance-work-after-c2-claude-lead/*.jsonl \
  "$P"/-tmp-pstack-v2-acceptance-work-before-c1-driver/*.jsonl \
  "$P"/-tmp-pstack-v2-acceptance-work-before-c2-claude-lead/*.jsonl \
  "$P"/-tmp-v2-runtime-proof-work/*.jsonl \
  "$C"/rollout-2026-12-16T21-34-54-*.jsonl "$C"/rollout-2026-12-16T21-35-04-*.jsonl \
  "$C"/rollout-2026-12-16T20-16-41-*.jsonl "$C"/rollout-2026-12-16T20-16-59-*.jsonl \
  "$C"/rollout-2026-12-16T20-19-23-*.jsonl "$C"/rollout-2026-12-16T19-36-15-*.jsonl
git diff --stat -- "$D/excerpts"
```

The script runs with a temp HOME. It finds the real home from the password database, so it can write `~` in its place. `git diff` shows no change when the sources have not moved.

## How the script reads a session

- **Claude Code.** The model input is the system prompt and tool list of the last `api-request-shape`, plus every distinct `api-request-blob`, plus every tool result. The request blobs hold no tool results, so the script adds them. The skill listing is the `skill_listing` attachment. A slash command that loads a skill adds a `Base directory for this skill:` message.
- **Codex.** The model input is the developer and user messages, the tool outputs and the tool definitions. The skill listing is the `<skills_instructions>` block. A `$skill` prompt adds a `<skill>` message with the SKILL.md path. A Paseo MCP call is an `McpToolCall` item, and the script reports its time from start to completion.
- **Paseo agent ids.** A driver's `send_agent_prompt` returns a `messageId`. The child's prompt carries the same id in its `<paseo-message>` trailer, so the script links each child session to its Paseo agent id.
