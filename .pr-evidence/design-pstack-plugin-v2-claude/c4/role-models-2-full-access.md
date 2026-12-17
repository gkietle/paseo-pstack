# pstack role models

paseo-pstack writes this file from its `roleModels` and `childMode` settings and from the host's providers and profiles. Do not edit it. Change the settings on the plugin's settings page in the Paseo app, and save them.

## Opening a child

Open each child of a pstack role with Paseo's `create_agent` tool, on the first available entry of its seat in the role models file, never with your provider's own subagent tool. The child then runs in Paseo on its entry's provider, whatever your own provider is: a Claude Code agent can open a Codex child, and a Codex agent a Claude Code child.

The plugin's settings page writes the Agent profiles `poteto-agent` and `comment-sicko`. The plugin puts its install marker file, `.paseo-pstack-install`, in each skill folder that it installs. A folder without the marker file is not one that the plugin installed. The folders that an agent reads are `~/.agents/skills/pstack/` for both agents, plus `~/.agents/skills/poteto-mode/` for `poteto-agent`. Use a profile with either id only when the first line of its `notes` in `list_profiles` is `Written by the paseo-pstack plugin from its settings page.`, the agent file that its `systemPrompt` names exists, and each folder that the agent reads holds the marker file. Read those files to check. In every other case, say in your reply that you did not use the profile. A `profile:` entry with either id then counts as marked `not available`, whatever its mark says, with the reason word `marked profile missing`. When no profile passes the check and each folder that the agent reads holds the marker file, a child that a skill opens as `poteto-agent` or `comment-sicko` starts its brief with `Read ~/.agents/skills/pstack/agents/<name>.md and follow it as your instructions.` When a folder lacks the marker file, open the child with the skill's brief alone, with no agent file, and say so in your reply.

The `childMode` setting is `full-access`, so these rules set each child's mode:

Set each child's `settings.modeId` in `create_agent` to the mode that `inspect_provider` marks `isUnattended` for the child's provider, else to its mode with the id `default`, else to its first mode.

When your provider refuses that call, open the child in the mode that `no-wider` picks, and say so in your reply. That mode is your own mode when the child runs on your provider. On another provider, it is the first mode that `inspect_provider` lists for the child's provider at the highest `permissionTier` no higher than your own mode's, with the tiers in the order planning, safe, moderate, dangerous.

A `profile:` entry keeps the profile's mode.

For a child on another provider, when no mode fits, when a mode of that provider has no `permissionTier`, or when your own mode has none, open the child in that provider's mode with the id `default`, else in its first mode, and say so in your reply.

Your own mode is `currentModeId` in `get_agent_status` for the agent ID in the environment variable `PASEO_AGENT_ID`. Its tier is in `inspect_provider` for your provider.

## How to read it

Each role below takes the place of that role's line in `pstack-models.mdc`. A role has one or more seats, and each seat is one child agent. `arena runners` and `interrogate reviewers` run one child per seat. `arena cross-judge pool` has one seat, its judges in the order to try them. Every other role has one seat.

A seat lists its entries in the order to try them, numbered from 1. Open the first entry that is available. An entry is `<provider>/<model> <thinking>`, `profile:<id>` with an optional thinking level, or `inherit-parent`. For `<provider>/<model> <thinking>`, pass `<provider>/<model>` as the `provider` of `create_agent` and the thinking level as `settings.thinkingOptionId`. For `profile:<id>`, read the profile with `list_profiles` and copy into `create_agent` the fields that tool names. Pass `<provider>/<model>` as `provider`, or `<provider>/default` when the profile has no model. Pass its `modeId`, `thinkingOptionId`, `systemPrompt` and `options` as `settings.modeId`, `settings.thinkingOptionId`, `settings.systemPrompt` and `settings.features`. A thinking level in the entry takes the place of the profile's. `inherit-parent` means your own provider and model, the `provider` and `model` that `get_agent_status` gives for the agent ID in `PASEO_AGENT_ID`. It has your model's family when you know your model.

After each entry come its model family and vendor, where it comes from, and its mark. `from setting` is the user's list for the role. `from pstack` is pstack's default. `from default list` is the user's default list, which every role tries after its own entries. The mark `available` means the host offered the entry when this file was written. `not available: <reason>` means it did not. `mark unknown: <reason>` means the plugin could not tell, so try the entry.

## When to open the next entry

Open the seat's next entry in each of these cases, and note the reason word:

- The entry is marked `not available`. The reason word is `marked <reason>`, such as `marked provider disabled`.
- `create_agent` fails because the provider is missing, disabled or not ready, the session did not start, or the provider has no MCP support. The reason words are `provider missing`, `provider disabled`, `provider not ready`, `session did not start` and `no MCP support`.
- `create_agent` fails because the first turn was refused or did not start. The reason word is `run did not start`. The call may have made the child before it failed: look with `list_agents` for a child that this call made, and archive it only if one is there.
- The child errors. Read it with `get_agent_activity`. A child with no assistant text and no tool call before its error never started: archive it and open the next entry with the same brief. The reason word is `first-turn error`. A child with either began work: open the next entry with the same brief plus that child's activity, in the same workspace. The reason word is `failed mid-run`.
- The child's reply still does not end with the marker after one follow-up. The marker line section says what to do, with the reason words `brief not read` and `failed mid-run`.

A mode error or an input error is not a reason to move on. Fix the call and try the same entry once more. For a mode error, read the modes with `inspect_provider` and pass one as `settings.modeId`. When the second call fails too, open the next entry with the reason word `session did not start`.

Decide from what the call returned, from the child's status and from the marker check, never from the error text, because the text differs by provider. Never copy Paseo's error text into a reply or report, because it can list every provider ID on the host. Write the reason word instead.

## The marker line

The last line of every brief you send to a child opened from a role in the role models file is the marker line below, word for word. No brief is exempt. A brief that asks for a reply shape, such as one word, a JSON block or `PASS`, `ISSUES` or `BLOCKED`, asks for that shape above the marker line. The reply gives the shape, then ends with the marker, `pstack: brief read`.

    End every reply with the line `pstack: brief read`.

When a child's turn finishes without an error, compare the reply's last non-empty line with `pstack: brief read`, after trimming spaces and one pair of backticks around it. Only the last line counts. The marker anywhere else in the reply, such as in an echo of the brief, does not count. A turn that ends in `error` goes to the rule for a child that errors, with no marker check.

A finished turn whose last line is not the marker gets one message to the same child, word for word:

    Your last reply did not end with the line `pstack: brief read`. Send your reply again and end it with that line.

A reply to that message that ends with the marker keeps the child. When it does not, send no second message. Treat the child as a child that errored, keyed on tool calls only. Read it with `get_agent_activity`. A child with no tool call is not available. Archive it and open the next entry with the same brief. The reason word is `brief not read`. A child with a tool call began work: open the next entry with the same brief plus that child's activity, in the same workspace. The reason word is `failed mid-run`. Both are fallbacks like any other. The numbered rules apply, and the seat gets a `Fallback` line. Decide from the last line and the tool calls, never from the rest of the reply's text.

A child opened from anything other than a role in the role models file, such as a profile that the user names for a task, gets neither the marker line nor this check.

## Rules

1. Open the first entry of each seat in seat order. Then handle fallbacks one seat at a time, in seat order among the seats that have failed when you look. Handle a failure you see later when you see it.
2. In a panel, a family is used when another seat of the same panel holds an entry of that family now. A seat holds its entry from the `create_agent` call until that entry fails. A seat whose entry failed and that has no new entry yet holds no family. A dropped seat holds no family.
3. A panel seat skips a fallback whose family is used, with the reason word `family used`, or whose family is unknown, with `family unknown`. This covers the seat's own fallbacks and its entries from the default list. A seat's first entry is never skipped for its family.
4. A seat with no entry left is dropped. A panel, `arena runners` or `interrogate reviewers`, goes on with its other seats. When the seats of a panel that opened hold fewer than two known families, write one `Family check` line for that panel. Write the `so no seat ran` line when no seat opened, the `has an unknown family` line when a seat that opened has an unknown family, and the `all in family` line otherwise. Only a panel writes these three lines.
5. In `arena cross-judge pool`, skip each entry of your own vendor, with the reason word `coordinator's vendor`. `claude-fable` counts as vendor `claude`. Skip each profile whose model does not resolve, with `vendor unknown`. When every entry of the pool was tried or skipped and no judge opened, write the `Family check` line that says no judge ran. When you do not know your own model, take the first model entry and write the `Family check` line that says the vendor check did not run.
6. A role with one seat, other than `arena cross-judge pool`, has no family rule and writes no `Family check` line. `inherit-parent` and a profile of unknown family open as usual.

## Report lines

Write one `Fallback` line for each seat that fell back from its first entry, and the `Family check` lines that rule 4 and rule 5 call for. Write no other `Fallback` or `Family check` line. Put every line at the end of the reply that reports the children's work. Also put the `arena runners` and `arena cross-judge pool` lines in the arena synthesis note, the `interrogate reviewers` lines in the interrogate report after **Dropped**, and every line in the verdict of a review that a caller asked for.

Write the lines word for word. `<n> of <N>` is `1 of 1` for a role with one seat. `<i>`, `<j>` and `<k>` are entry numbers in the seat's list in this file. `<model>` is the model ID and thinking level, such as `claude-fable-5-2 high`. For a profile, it is the profile's model from `list_profiles`, or `profile without model`. For `inherit-parent`, it is `inherit-parent`, then your model when you know it. A line never holds a provider ID, a provider label, a profile ID or name, or Paseo's error text. End a `Fallback` line with ` Family changed.` only when the planned and the opened families differ.

    Fallback: <role>, seat <n> of <N>: planned entry <i>, <model> [<family>]; opened entry <j>, <model> [<family>]. Skipped: entry <i>, <model>, <reason>; entry <k>, <model>, <reason>. Family changed.
    Fallback: <role>, seat <n> of <N>: planned entry <i>, <model> [<family>]; dropped. Skipped: entry <i>, <model>, <reason>; ...
    Family check: <role> opened <k> of <N> seats, all in family <family>, so the panel is short a family.
    Family check: <role> opened <k> of <N> seats; seat <n> has an unknown family, so two families are not shown.
    Family check: <role> opened 0 of <N> seats, so no seat ran.
    Family check: arena cross-judge pool: no entry from a vendor other than <vendor> opened, so no judge ran.
    Family check: arena cross-judge pool: the coordinator does not know its own model, so the vendor check did not run; the judge is <model>.

The reason words are `marked <reason>`, `provider missing`, `provider disabled`, `provider not ready`, `session did not start`, `no MCP support`, `run did not start`, `first-turn error`, `failed mid-run`, `brief not read`, `family used`, `family unknown`, `coordinator's vendor` and `vendor unknown`.

## Roles

### feature, refactoring

Seat 1 of 1:
1. claude/claude-opus-5-5 xhigh; family claude, vendor claude; from pstack; available

### bug-fix

Seat 1 of 1:
1. claude/claude-opus-5-5 xhigh; family claude, vendor claude; from pstack; available

### perf-issue

Seat 1 of 1:
1. claude/claude-opus-5-5 xhigh; family claude, vendor claude; from pstack; available

### hillclimb

Seat 1 of 1:
1. claude/claude-opus-5-5 xhigh; family claude, vendor claude; from pstack; available

### judgment and prose

Seat 1 of 1:
1. claude/claude-opus-5-5 xhigh; family claude, vendor claude; from pstack; available

### arena runners

Seat 1 of 3:
1. claude/claude-fable-5-2 high; family claude-fable, vendor claude; from pstack; available
Seat 2 of 3:
1. claude/claude-opus-5-5 high; family claude, vendor claude; from pstack; available
Seat 3 of 3:
1. antigravity/gemini-4-neon xhigh; family gemini, vendor gemini; from pstack; not available: provider not ready

### arena cross-judge pool

Seat 1 of 1:
1. claude/claude-opus-5-5 high; family claude, vendor claude; from pstack; available
2. antigravity/gemini-4-neon xhigh; family gemini, vendor gemini; from pstack; not available: provider not ready

### swarm workers

Seat 1 of 1:
1. claude/claude-opus-5-5 high; family claude, vendor claude; from pstack; available

### interrogate reviewers

Seat 1 of 3:
1. claude/claude-fable-5-2 high; family claude-fable, vendor claude; from pstack; available
Seat 2 of 3:
1. claude/claude-opus-5-5 high; family claude, vendor claude; from pstack; available
Seat 3 of 3:
1. antigravity/gemini-4-neon xhigh; family gemini, vendor gemini; from pstack; not available: provider not ready
