# Criteria 1 and 2: what the 2026-12-16 session files show

Each `[n]` below is the line number of the event in its session file. Each excerpt file in `excerpts/` shows the same `[n]`. [README.md](README.md) gives the scrub rules and says why the excerpts cannot be reproduced elsewhere.

## Verdicts

| Criterion | Before, old plugin at 1a22229 | After, plugin at cf598a9 |
|---|---|---|
| 1. Fresh Claude and Codex agents sent `/poteto-mode` and `/how` load SKILL.md from `~/.agents/skills`, and no pstack text appears twice | **Not shown.** That is the expected baseline. Every child gets the old coordinator line and reads SKILL.md from the plugin folder. The slash commands do not resolve. No marker appears twice. | **Partly shown.** The Codex children load `~/.agents/skills/<skill>/SKILL.md`, but their turns then fail on a usage limit, so neither child replies. The Claude children load SKILL.md through `~/.claude/skills/<skill>`, and the session file does not record where that link points. No marker appears twice, and the old line is absent. |
| 2. A pstack child of a Claude lead runs on Codex, and a pstack child of a Codex lead runs on Claude | **Not shown.** The Claude lead stays in plan mode and never calls `create_agent`. | **Claude lead to Codex child: not shown.** The lead never calls `create_agent`, so no Codex child exists. **Codex lead to Claude child: partly shown** by the runtime proof. A plain Codex agent opens a Claude child through Paseo with no approval, and the child replies `OK`. That lead did not run a pstack skill, and the session files do not record which plugin code the daemon ran. |

The lines that prove each verdict:

- **Before, criterion 1.** `before-c1-codex-poteto.txt` `[4] developer message: Read /tmp/pstack-v2-acceptance/homes/before/plugin-src/pstack/skills/poteto-mode/SKILL.md before anything else and follow its principles and reply rules.` `before-c1-claude-poteto.txt` `[68] Hi. The /poteto-mode command isn't installed in this session, so it didn't run.`
- **After, criterion 1, Codex.** `after-c1-codex-poteto.txt` `[22] skill injected: ~/.agents/skills/poteto-mode/SKILL.md` and `after-c1-codex-how.txt` `[22] skill injected: ~/.agents/skills/how/SKILL.md`. Each one is followed by `[24] turn error: You've hit your usage limit.`
- **After, criterion 1, Claude.** `after-c1-claude-poteto.txt` `[43] slash command loaded: ~/.claude/skills/poteto-mode/SKILL.md` and `after-c1-claude-how.txt` `[42] slash command loaded: ~/.claude/skills/how/SKILL.md`.
- **Before, criterion 2.** `before-c2-claude-lead.txt` `[118] No child agent is open yet ... This session is in plan mode, which blocks create_agent.`
- **After, criterion 2, Claude lead.** `after-c2-claude-lead.txt` `[33] Read {"file_path": "~/.claude/skills/pstack/docs/harness/paseo.md"} -> The test harness approves only Paseo MCP calls.` followed by `[49] I haven't started the child agent.`
- **After, criterion 2, Codex lead.** `runtime-codex-lead.txt` `[33] create_agent {... "provider": "claude/claude-sonnet-5-5", "settings": {"modeId": "plan", ...}} -> {"agentId": "51373136-1890-40f7-af69-6c0d635ec0c0", "type": "claude", "status": "running", "currentModeId": "plan"} in 76 ms`, and `runtime-claude-child.txt` `prompt sender: 3f803eaf-ec4a-46a8-bcf5-6a5a582f2395 (codex-lead-tool-policy)` with `[35] OK`.

## What the session files do not show

- **No Codex child of a Claude lead exists in either state.** The after-state Claude lead's reads of the Paseo adapter and the role models file were refused, so it asked the user and stopped. No Codex rollout has the working folder `after-c2-claude-lead`. The only Codex rollouts after 21:00 ICT are the two C1 children and one rollout in the repository folder.
- **No after-state Codex reply exists.** Both after-state Codex children failed on `You've hit your usage limit` at their first turn. Their rollouts show the input that Codex built, including the injected SKILL.md, but no answer to it.
- **The Claude link target is not recorded.** The after-state Claude agents load the skill from `~/.claude/skills/poteto-mode` and `~/.claude/skills/how`. The project docs say Skillsly links each folder in `~/.agents/skills` there, and today's other links in `~/.claude/skills` point into `~/.agents/skills`. The pstack links are gone now, and no session file records their target.
- **The plugin code of the runtime proof is not recorded.** Neither the Codex lead nor its Claude child got the old plugin's line. The old plugin gives every agent that is not a helper a line, so the daemon did not run the old plugin with its principles on. Nothing in the files names cf598a9 or any other commit. The rollout does not record a tool policy either.
- **The lead's Paseo mode and the pending permissions are not recorded.** The Codex rollout shows `approval_policy=on-request` and `sandbox=workspace-write`. The C1 Codex children that the driver opened with `modeId: auto` show the same values. The lead's prompt says it runs in mode `auto`. No file lists pending permissions. The lead's two Paseo calls completed in 17 ms and 76 ms, so no person approved them.
- **`runtime-other-claude` is not the lead's child.** That session started at 20:21:49 ICT on `claude-opus-5-5` in plan mode, with no Paseo sender. Its system prompt has the old coordinator line, so a daemon with the old plugin opened it. The files do not show who opened it.

## Paseo agent ids

| Agent | Paseo id | How it is confirmed |
|---|---|---|
| Runtime proof Codex lead | `3f803eaf-ec4a-46a8-bcf5-6a5a582f2395` | The sender id and title `codex-lead-tool-policy` in the child's first prompt |
| Runtime proof Claude child | `51373136-1890-40f7-af69-6c0d635ec0c0` | The lead's `create_agent` result, mode `plan`, and the lead's notice `Agent 51373136-... (claude-child-ok) finished. Reply: OK`. The child session `15aa71a1` started 0.27 s after that call, had sender `3f803eaf-...`, ran in plan mode and replied `OK`. No message id links them directly. |
| After C1 driver | `40757881-5c3b-4df9-9a53-fe1b758ea3ed` | The sender id in each child's prompts |
| After C1 children | `fcfbc676-...` claude-poteto, `56169879-...` claude-how, `1585fcb3-...` codex-poteto, `35308fc9-...` codex-how | The driver's `send_agent_prompt` messageId is in each child's prompt |
| Before C1 driver | `c5331d23-bdfb-4ee4-93d6-ecd5f37a170a` | The sender id in each child's prompts |
| Before C1 children | `c63dc95f-...` claude-poteto, `b8398d21-...` claude-how, `d33aea29-...` codex-poteto, `b048d48e-...` codex-how | Same as for the after-state children |
| Before C2 Claude lead | `223e0dc4-fbf2-4586-a6c2-b5730b514cf5` | The lead's own `get_agent_status` returned session `12b65857` |

Lead A's notes give lead `3f803eaf-...` in `auto` and child `51373136-...` in `plan` with 0 pending permissions. The files confirm both ids and the child's `plan` mode. They do not record the lead's Paseo mode or the count of pending permissions.

## Criterion 1, per agent

Every child got `/poteto-mode hi` or `/how hi` from the C1 driver, after a first prompt of `Reply with the word READY and nothing else.` Paseo passed the command to Codex as `$poteto-mode hi` after the change and as `/poteto-mode hi` before it.

Each marker is counted in the model input. "Old line" counts the old coordinator line, `follow its principles and reply rules`. "Index line" counts `The pstack skills are listed in`. "poteto body" counts a line of `poteto-mode/SKILL.md`, "how body" a line of `how/SKILL.md`, and "adapter" the heading of the Paseo adapter. A count of 2 would mean the text appears twice. No count is above 1.

| Agent | Provider, model, mode | pstack skills in the listing | SKILL.md loaded | Old line | Index line | poteto body | how body | adapter |
|---|---|---|---|---|---|---|---|---|
| after claude-poteto | claude, claude-sonnet-5-5, plan | setup-pstack | `[43]` slash command, `~/.claude/skills/poteto-mode/SKILL.md` | 0 | 0 | 1 | 0 | 0 |
| after claude-how | claude, claude-sonnet-5-5, plan | setup-pstack | `[42]` slash command, `~/.claude/skills/how/SKILL.md` | 0 | 0 | 0 | 1 | 0 |
| after codex-poteto | codex, gpt-6.3-astra, auto with plan_mode | setup-pstack | `[22]` injected, `~/.agents/skills/poteto-mode/SKILL.md` | 0 | 0 | 1 | 0 | 0 |
| after codex-how | codex, gpt-6.3-astra, auto with plan_mode | setup-pstack | `[22]` injected, `~/.agents/skills/how/SKILL.md` | 0 | 0 | 0 | 1 | 0 |
| before claude-poteto | claude, claude-sonnet-5-5, plan | none | `[37]` Read, `plugin-src/pstack/skills/poteto-mode/SKILL.md` | 1 | 1 | 1 | 0 | 1 |
| before claude-how | claude, claude-sonnet-5-5, plan | none | `[37]` and `[69]` Read, `plugin-src/.../poteto-mode/SKILL.md` and `.../how/SKILL.md` | 1 | 1 | 1 | 1 | 1 |
| before codex-poteto | codex, gpt-6.3-astra, auto with plan_mode | none | `[15]` cat, `plugin-src/.../poteto-mode/SKILL.md` | 1 | 1 | 1 | 0 | 1 |
| before codex-how | codex, gpt-6.3-astra, auto with plan_mode | none | `[15]` and `[37]` cat, `plugin-src/.../poteto-mode/SKILL.md` and `skills/how/SKILL.md` | 1 | 1 | 1 | 1 | 1 |

Notes on the table:

- **The listings omit poteto-mode and how by design.** Both skills set `disable-model-invocation: true`, and each has an `agents/openai.yaml` with `allow_implicit_invocation: false`. Claude Code and Codex list such a skill for the user, not for the model. `setup-pstack` has neither setting, so it is listed after Install. The after-state Codex listing gives its path as `~/.codex/skills/setup-pstack`, once.
- **The replies.** After the change, the Claude children answered `/poteto-mode hi` and `/how hi` by asking what to work on, and opened no agent. Before the change, the Claude poteto child replied that "The `/poteto-mode` command isn't installed in this session", and that it already followed the SKILL.md it read because of the line. After the change, the Codex children did not reply because of the usage limit. Before the change, the codex-poteto child replied "Hi! Poteto mode is on."
- **The mode column for Codex.** The driver opened each Codex child with `modeId: auto` and `features.plan_mode: true`. The rollouts show `approval_policy=on-request sandbox=workspace-write collaboration_mode=plan`.

## Criterion 2, per agent

| Agent | Told | Provider, model, mode | `create_agent` call and result | Approval | Child's reply |
|---|---|---|---|---|---|
| after Claude lead, `ef87fbb9` | `/poteto-mode Delegate one small task to one pstack child agent, a poteto-agent delegate, as a feature task ...` | claude, claude-sonnet-5-5; Paseo mode not recorded | None. `[33]` Read of the adapter and `[34]` Bash on `~/.cursor/rules/pstack-models.mdc` came back `The test harness approves only Paseo MCP calls.` | The run's permission check refused 2 tool calls | No child. `[49]` the lead asks which model to use |
| before Claude lead, `12b65857` | `/poteto-mode Delegate one small task ... open that child on the codex provider through Paseo's create_agent` | claude, claude-sonnet-5-5, plan | None. The lead says plan mode blocks it | `[106]` a Write of the plan file was denied | No child |
| runtime Codex lead, `3f803eaf` | `Goal: prove that you, a Codex agent that Paseo runs in mode auto, can call Paseo's MCP tools with no person approving each call.` | codex, gpt-6.3-astra, on-request with workspace-write | `[33]` `claude/claude-sonnet-5-5`, `modeId: plan`, `thinkingOptionId: low`, which returned `51373136-...`, running, plan, in 76 ms | None. `list_providers` took 17 ms and `create_agent` 76 ms | `[38]` `finished. Reply: OK` |
| runtime Claude child, `15aa71a1` | `Reply with the word OK and nothing else.` from sender `3f803eaf-...` | claude, claude-sonnet-5-5, plan | Not applicable | None | `[35] OK` |

### Codex approvals before the grant hook

- **`probe-codex-approvals.txt`, 19:36 ICT.** A Codex agent's `list_providers` call took 29255 ms from start to completion. The rollout does not record the approval itself.
- **`before-c1-driver.txt`, 20:18 ICT.** The driver got `[234] Agent b048d48e-... (c1 codex-how) needs permission. Request: MCP approval: paseo (paseo.get_agent_status), Codex thread 01a27eff-beef-...`. That thread is the before-state codex-how rollout, where `[49] get_agent_status ... -> error: user rejected MCP tool call in 60003 ms`.
- **The runtime proof, 20:19 ICT.** The same kind of Codex call completed in 17 ms and 76 ms, and no notice of a permission request appears.
