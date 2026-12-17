# Roadmap

paseo-pstack is in V2. The plugin no longer adds a principle line to any prompt. It installs pstack as ordinary skills in `~/.agents/skills` from its settings page, writes the role models file and two Agent profiles from that page, and approves Paseo's tools for each Codex agent. The port, the sync tool, the installer, the skill index, `/paseo-pstack`, `roleModels` with ordered fallback lists, the profiles, the Codex grants and CI exist. The P1 to P3 checks below ran on the plugin before V2. V2 on a real daemon, the desktop app, P3's Codex runs and a run of the fallback rules are still to come. This page lists the steps, what each one must show before the next starts, and the platform behaviour still to prove.

## Steps

Each step is one PR or a short series of them. The maintainer reviews each step's approach before it is built, and merges it.

| Step | Scope | Done when |
|---|---|---|
| P0 | Architecture and docs: the README, `AGENTS.md`, `docs/` and the diagram generators | The maintainer accepts the approach |
| P1 | Plugin, port and principles: the plugin manifest, the server entry, the settings screen in `index.client.tsx`, the pin file, the rules file, the Paseo adapter, the sync tool and its tests, the port folder `pstack/`, CI, the weekly sync workflow, the principle hook with `principles` and `excludeLabels`, `CODEOWNERS`, an MIT `LICENSE` that keeps Lauren Tan's copyright, and `NOTICE` | `python3 sync/pstack_sync.py check` passes on the port and fails after a one-byte edit. The port link check and the hook's tests pass. The plugin installs on a scratch Paseo daemon. Every P1 platform check below has run. The provider check counts as done once it has run on each of the three providers, whatever it finds. Every other P1 check passes. |
| P2 | Skill index, `/paseo-pstack` and the leftover-term check. The index that the sync tool writes into `pstack/skill-index.md`, its path in the principle line, the slash command across the client and the server, the wider term table in the lint, and adapter rows for the new terms | `check` passes and fails after a one-byte edit to the index. On a test upstream, an added skill folder gets an entry and a removed one drops out with no code or rule change. The lint fails on a test file for each new term without cover and passes on the real port. CI runs `check` and `lint` on every PR, the weekly sync PR included. The hook tests show the index path on the agents that get a principle line, and not with `principles` off or an excluded label. The check has run on each of the three providers: `/paseo-pstack how <question>` makes the agent read and follow `how/SKILL.md`, and an agent with `principles` on lists skills from the index. A provider that misses either is a documented limit and a question for the maintainer, as in P1. |
| P3 | `roleModels` with an ordered list of entries per role and a default list, on the settings screen and in the role models file that agents read with each entry's mark, the model family table, the rules a coordinator follows to fall back, the marker line, the coordinator line's new sentences, and the adapter's Models row. `arena`, `interrogate` and `swarm` run as their skill text says, through `create_agent`, `send_agent_prompt` and `get_agent_activity`, as the adapter maps them. | The tests, `check` and `lint` pass. The settings screen saves a change, refuses a one-family panel, and shows the warning for an unknown model ID. The role models file marks each entry from the host and holds the rules for falling back. On a scratch daemon with three providers, a panel runs one child per entry of its role's list, a swarm runs its workers on the `swarm workers` entry, and each child gets the worker line |
| V2 | Skills install: the port in the layout of `~/.agents/skills` with its support skill, Install and Update on the settings page, the backups and the install state, `apply-settings` with the Agent profiles `poteto-agent` and `comment-sicko`, the Codex tool grants in an `agent.create.before` hook, and the removal of the principle hook with `principles`, `excludeLabels` and `coordinatorLabels` | The tests, `check` and `lint` pass. Every check under [To be proven in V2](#to-be-proven-in-v2) has run on a scratch daemon. |
| P4 | Public release: make the repository public, turn on a ruleset, secret scanning and push protection, publish, and submit to the Paseo plugin registry | The maintainer approves the public name and the release |

## Not planned

**An MCP skills server.** A server that hands skills to agents over MCP works only if the agent reads skills over MCP. Claude Code's docs list the Agent SDK among the setups where MCP skills are not supported ([Claude Code MCP docs](https://code.claude.com/docs/en/mcp#where-mcp-skills-are-supported)). On 2026-12-07 the MCP skills extension's [implementations list](https://github.com/modelcontextprotocol/ext-skills/blob/main/docs/implementations.md) marked Codex `planned` and did not list Antigravity. The plugin gives agents file paths instead. The maintainer reopens this choice when one of the three supports skills over MCP.

## Platform checks

Each check below is a design point that a real run must confirm. Until it passes, the docs mark it "to be proven".

The checks of P1, P2 and P3 ran on the plugin before V2, which added the principle line, and they stay as the record. V2 removed the line and the hook that added it, `principles`, `excludeLabels`, `coordinatorLabels` and `test/hook.test.ts`, so a row about one of those describes the old plugin.

### To be proven in P1

| Check | Why it matters | How P1 checks it |
|---|---|---|
| The weekly workflow can open a PR and dispatch CI with `GITHUB_TOKEN` alone | The repository holds no secret | Run the workflow's steps on a scratch clone, then once on the real repository after merge. The steps ran with `sync/weekly_sync.sh --dry-run` on a scratch clone on 2026-12-07; the real run is still to come. |
| The dispatched CI run shows as a check on the sync PR's head commit | The review rule needs green checks on that commit | Look at the first real sync PR |
| `actions: write` is enough to dispatch CI | The repository's default workflow token is read-only ([default workflow permissions](https://docs.github.com/en/rest/actions/permissions#get-default-workflow-permissions-for-a-repository), `read` on 2026-12-07) | The first real run |

### Proven in P1

The provider checks ran on 2026-12-07 on a scratch daemon started with `paseo daemon run --home <temporary folder>`. Paseo CLI and daemon were 0.19.1, with `pluginsEnabled: true`. The plugin ran from a clean clone at `cc0a9f3`, beside `test/fixtures/ordering-plugin/`. The models were `claude-opus-5-5` on Claude Code, `gpt-6.2-sol` on Codex and `gemini-4-neon` on Antigravity. Codex refuses to quote its startup instructions, so each Codex check asked yes-or-no questions instead.

| Check | Evidence |
|---|---|
| The sync tool and CI reject a pin that is not reachable from upstream `main` | On 2026-12-07, GitHub's compare of `cursor/plugins` `main...aa9d1df` gave `behind`, and the pin passed. The commit `3a5931f`, which exists only in a fork, gave `ahead`, and the pin check failed. The test `GitHubPinTest` in `sync/test_pstack_sync.py` runs both, and `ci-port` runs it on every PR. The test `test_pin_off_upstream_main_fails` checks that `build`, `check` and `bump` all exit 3 on such a pin. |
| The hook finds `<abs>`, its installed folder | The hook's tests install a copy of `pstack/` the way Paseo places a git install, write `config.json` with its `plugins` entry, and check that each path the hook injects exists. They also cover no entry, two entries, a disabled entry and a folder that lacks `SKILL.md` or `worker.md`. On 2026-12-07 a scratch daemon started with `--home` ran the plugin, and its plugin process had `PASEO_HOME` set to that home, so the hook reads that daemon's `config.json`. |
| A scratch Paseo daemon can run beside the one in daily use | On 2026-12-07, `paseo daemon run --home <temporary folder>` listened on its own port and ran the plugin while the daemon in daily use kept running. Afterwards the daily daemon's `config.json` had no `paseo-pstack` entry and its home had no `plugin-settings/paseo-pstack` folder. |
| The settings screen saves `principles` and `excludeLabels` to the settings file | On 2026-12-07, on the scratch daemon: Off to On wrote `"principles": "on"`, and `role,  reviewer , role` with Save wrote `["role", "reviewer"]`. With two tabs open, a stale draft got a conflict and the file kept the other tab's keys; Reload showed them. After an edit on disk, a save got Paseo's conflict and Reload showed the file's values. |
| A top-level agent gets the coordinator line on Claude Code, Codex and Antigravity | With `principles: "on"` written by hand, the Claude Code and Antigravity agents quoted `Read <abs>/pstack/skills/poteto-mode/SKILL.md before anything else and follow its principles and reply rules.`, with the installed path. The Codex agent answered yes, named the same path and read `SKILL.md` first. |
| An agent with a label key in `excludeLabels` gets no line | On all three providers, an agent with a listed label key got no paseo-pstack line, and the `ordering-check` line stayed. |
| `paseo.parent-agent-id` is on the hook's request for a child agent | On each provider, an agent opened a child with `create_agent`. The child carried `paseo.parent-agent-id` and got the worker line. The Claude Code child read `worker.md` and `principle-prove-it-works`. The Antigravity child read `worker.md` and `principle-attack-the-premise`. The Codex child read `worker.md` at the path that only the hook gives, then stopped on the Codex usage limit. A child carries only `paseo.parent-agent-id` and `paseo.parent-server-id`, not its parent's labels. |
| Two plugins' lines follow plugin-ID order | The Claude Code and Antigravity agents quoted the `ordering-check` line before the paseo-pstack line. The Codex agent confirmed that both lines were present. It does not quote them, so their order was not shown. |
| A settings file reaches the hook at the next open | The checks above ran with the file written by hand. Rewritten by hand to `principles: "off"`, it gave the next Claude Code and Antigravity agent no line, with no plugin reload. The settings screen writes the same `settings.json`, as the row above shows. No agent was opened right after a screen save. |
| A skill's subagent runs as a `create_agent` child, through the adapter's `Task` row | With `principles: "off"`, an agent was told to read and follow `pstack/skills/how/SKILL.md`. On all three providers, it read `how/SKILL.md`, then the adapter `pstack/docs/harness/paseo.md`. It called `create_agent` on its own provider and model with "Do not edit files." in the brief, got Paseo's finish notice, read the result with `get_agent_activity` and ran `git status`. No child edited a file. The Codex run used a second Codex account and needed no plugin. |
| "Send write tokens to workflows from pull requests" and "Send secrets to workflows from pull requests" are off | On 2026-12-07 the fork PR settings endpoint answered `send_write_tokens_to_workflows: false`, `send_secrets_and_variables: false` and `run_workflows_from_fork_pull_requests: false` |

### Proven in P2 by tests

These ran on 2026-12-07 without a Paseo daemon.

| Check | Evidence |
|---|---|
| The index follows the skill folders | `IndexTest` in `sync/test_pstack_sync.py`: on a test upstream, an added skill folder gets an entry and a removed one drops out, and `sync/rules.toml` stays byte for byte the same. `FrontMatterTest`: each accepted front matter form reads as PyYAML reads it, and each form in `REJECTED_FRONT` fails and names the file, the line and the cause, among them a byte-order mark, CRLF, a comment, single quotes, `>2`, a less-indented line in a `>-` block, `True` and `false`. `test_front_matter_outside_the_accepted_forms_fails_build_and_check` fails `build` and `check` on one of them. |
| `check` covers the index | `test_one_byte_edit_to_the_index_fails`. On the real port, `check` passes with 643 files. |
| The lint fails on each new term without cover | `LeftoverTermTest`: for each term P2 added, a new upstream file fails the lint with the file, the line and the term, and passes once the adapter has a row. A `[[replace]]` rule that rewrites the term away also passes. A row for a longer path, such as `.cursor/rules/`, does not cover `.cursor/rule`, a bare `~/.cursor` or `.cursor/.env`, and a row for `.cursor/rules/` does not cover `.cursor/rules+local`. A heading or the Paseo column does not stand in for a deleted row. `HarnessFolderTest`: a new file under `docs/harness/`, a guide or another adapter, gets the adapter line and the lint. `RealAdapterTest`: each row of the committed adapter gives a key, the adapter maps every fixed term but `composer-`, and `gpt-5` and `grok-4` pass the lint. `NonMarkdownTest`: a term in a script fails with the file, the line and the term, until an `[[allow]]` names that term in that file. |
| The index path reaches the agents that get a principle line, and only those | `test/hook.test.ts`: the coordinator and worker lines end with the index path, the file exists at that path, and an agent with `principles` off or an excluded label gets no line. A folder without the index gives no line. |
| `/paseo-pstack` sends the right message, or nothing | `test/hook.test.ts`, through the plugin's real `contribute()` with a stand-in for Paseo's API: a known skill sends the agent the exact message, with and without arguments, also with `principles` off. An unknown skill, a name that is not one folder name, an empty command and a missing installation send nothing and return an error. |
| The APIs the command uses exist at the manifest's floor | `test/sdk-floor.sh` typechecks the plugin against `@getpaseo/plugin` 0.17.0. |

### Proven in P2 on providers

The maintainer ran these checks on 2026-12-07 on scratch daemons started with `paseo daemon run --home <temporary folder>`. Paseo was 0.19.1, with `principles: on`. The plugin ran from a clean clone at `e963705`. The commands were typed into the web app that each scratch daemon serves, and screenshots were taken there. The models were `claude-opus-5-5` on Claude Code, `gpt-6.2-sol` on Codex and `gemini-4-neon` on Antigravity. After every run, `git status` in the clone was clean.

| Check | Evidence |
|---|---|
| An agent with `principles` on lists skills from the index | On all three providers, an agent asked for five pstack skills read `skill-index.md` and named skills with their paths. |
| The plugin's server sends the current agent a message from the slash command's RPC | On all three providers, `/paseo-pstack how <question>` put `Read <abs>/pstack/skills/how/SKILL.md and follow it with these arguments: <question>` in the agent's timeline, and the `/paseo-pstack` text did not appear there. The server send ran, so the client-side fallback was not needed. |
| `/paseo-pstack how <question>` makes the agent read and follow `how/SKILL.md` | On all three providers, the agent read `how/SKILL.md` and answered. The Claude Code and Antigravity agents also read the adapter and opened a `create_agent` child that read `worker.md`. The Codex agent used its own subagent, as the first limit below says. |
| An unknown skill shows Paseo's error toast and sends nothing | On all three providers, `/paseo-pstack no-such-skill` showed the toast `No pstack skill is named "no-such-skill". The skills are listed in <abs>/pstack/skill-index.md.`, and the agent got no message. |
| `/paseo-pstack` sent while the agent runs interrupts the turn | On all three providers, the running turn stopped and a new turn started on the `how` message. The server's send names neither a source agent nor a turn behaviour, so Paseo 0.19.1 uses `interrupt`. On Antigravity, the new turn also finished the interrupted task. |
| `/paseo-pstack` works with `principles` off | On Antigravity, with `principles: "off"`, the command sent the message to a new agent, and the agent read `how/SKILL.md`. |

### Limits found in P2

- **Codex does not use the adapter's `Task` row for `how`.** The Codex agent read `how/SKILL.md` and answered with Codex's own subagent. It made no `create_agent` call, so no Paseo child ran. The maintainer decides whether the adapter should name `create_agent` more strongly for Codex.
- **Claude Code agents in the "Always ask" mode stop at permission prompts.** A Claude Code agent opened with `paseo run` ran in the mode the app shows as "Always ask". Each `create_agent` call and each Paseo status call, `get_agent_status` and `get_agent_activity` among them, waited for a person to allow it. Codex and Antigravity agents asked nothing.

### To be proven in P2

| Check | Why it matters |
|---|---|
| `/paseo-pstack` in the desktop app | The checks above ran only in the web app. |

### Proven in P3 by tests

These ran on 2026-12-07 without a Paseo daemon, in `test/role-models.test.ts`, `test/role-models-draft.test.ts` and `test/hook.test.ts`.

Later changes replaced parts of what some rows below describe. A broken role is now left out and takes the default list or pstack's default, and it no longer fails the settings document. The screen no longer has one field per role. It has cards, a picker and up and down buttons, and it keeps a retired role name on a save. The role models file lists seats, entries and marks, not one line per role.

| Check | Evidence |
|---|---|
| One schema refuses and accepts the same values on a save and on a load | The tests run `roleModelsSchema` through stand-ins for the store's write and read. Each refusal in the [input contracts](architecture.md#role-models) gives its exact message on both paths, and a saved value parses again to itself. |
| A model ID missing from the family table saves, with a warning | An unknown ID gets its prefix as its family and a warning that names it. A panel of a known family and an unknown ID saves. |
| A retired role name is accepted, changes no role and gets a warning | `hardest tasks` and the nine other retired names load, leave every role at its default, and get a warning that names them. A save from the screen keeps them. |
| The hook writes the role models file and names it in the coordinator line | With no setting, the file holds the defaults. After a save, the next coordinator's file holds the new entries. Two opens around a save leave the newer file. Warnings appear in the file and in the log. An invalid value, `principles` off, or a failed write gives no file or no line, and a worker gets no file and an unchanged line. |
| The screen builds the value it saves through the same schema | A one-family panel typed in a field gets the message a hand-edited file gets, an emptied field gives the role back its default, and a stale draft gets a conflict. |
| A role's list resolves to its seats, with the default list as the tail | `test/role-models-resolve.test.ts`: the three cases of [which list a role uses](architecture.md#role-models), and the rules W1, W2 and W3, each with its exceptions. |
| A settings file from before fallback lists resolves as it did | `test/role-models-0.1.test.ts`: 43 documents, resolved by the code at commit `5f3d777`, give the same targets now. |
| An entry's mark comes from what the host shows | `test/availability.test.ts`: each mark and its reason for a model and for a profile, the unknown marks, and a host read that fails or runs past 2000 ms and gives a file with no marks. |
| The file holds the rules, the marker line and the report lines word for word | `test/role-models-file.test.ts`: each of them appears word for word in the file and in the adapter, with the numbers of the six rules. |
| The screen's rows, picker and save plan | `test/host-catalog.test.ts` and `test/role-models-draft.test.ts`: provider labels and profile names in rows, the picker's entries through the parser that a save uses, struck rows from the same resolution as the file, and a save that keeps what the user did not edit. These test the logic. The [web app run](#proven-in-p3-in-the-web-app) rendered the screen. |

### Proven in P3 on providers

These ran on 2026-12-07 on a scratch daemon started with `paseo daemon run --home <temporary folder>`, beside the daemon in daily use, which they did not touch. The plugin ran from a clean clone at `1b7e895`, with `principles: on`. The settings set `interrogate reviewers` to `claude/claude-opus-5-5 high` and `antigravity/gemini-4-neon xhigh`, and `swarm workers` to `antigravity/gemini-4-neon high`. Both differ from the defaults, so a child on them shows that its coordinator read the role models file. One coordinator ran on Claude Code and one on Antigravity, each running `interrogate` and `swarm`. After the run, `git status` in the clone was clean.

These runs used the earlier screen, with one field per role, and the earlier file, with one line per role. The fallback rules did not exist yet.

Codex was out of quota, so no Codex coordinator or child ran. Because of that, the run changed two settings by hand:

- `swarm workers` had been saved as `codex/gpt-6.2-sol high` during the settings screen check. It moved to `antigravity/gemini-4-neon high` at the last save.
- `interrogate reviewers` was planned with a Codex entry and was saved without it, as the two entries above.

One stop cut runs short. The scratch daemon stopped when its temporary folder ran out of disk quota, which ended both coordinators' first `interrogate` runs. Both reruns used no clone, worktree or package install, and finished. The same stop cut off a Claude Code `interrogate` child under the Antigravity coordinator while it was opening a child of its own. That kickoff started with `Reply with the single word OK.`, not with the `worker.md` line, and the transcript ends at the call, so whether that child opened is unknown.

| Check | Evidence |
|---|---|
| The settings screen saves a change, refuses a one-family panel and shows an unknown-ID warning, on a running daemon | In a browser on the scratch daemon: a change to `swarm workers` saved to `settings.json`. A panel of one family got the panel message, and `settings.json` stayed the same. An unknown model ID saved with its warning. |
| A save reaches the role models file | After the save, a Claude Code coordinator quoted the line that names `role-models.md` and read the file. The file showed the saved roles marked `(setting)`. |
| A coordinator opens children with `create_agent`, not its harness's own subagent | Both coordinators opened every child with `create_agent`. |
| An `interrogate` panel runs one child per entry, on two families | Each coordinator ran `interrogate` twice, and each run opened two children. Each Claude Code run called `create_agent` three times: once with `claude/claude-opus-5-5` and thinking level `high`, and twice with `antigravity/gemini-4-neon` and `xhigh`. The first Gemini call asked for full access and was refused. The coordinator then opened that child again in a mode that asks before commands. Each Antigravity run called `create_agent` twice. Its transcript shows only the start of each call's kickoff, so the provider and the thinking level do not appear. |
| A swarm runs its workers on the `swarm workers` entry | Each coordinator's swarm called `create_agent` twice. The Claude Code swarm's calls show `antigravity/gemini-4-neon` and thinking level `high`. The Antigravity swarm's transcript shows only the start of each call's kickoff, so the provider and the thinking level do not appear. |
| Every child carries `paseo.parent-agent-id`, and its kickoff starts with the `worker.md` line | The scratch daemon's agent list showed `paseo.parent-agent-id` on all 12 children and on the grandchild below. Each of the 12 kickoffs started with `Read <abs>/pstack/skills/poteto-mode/worker.md before anything else.` Two children, asked for their startup instructions, quoted the hook's worker line with its skill index sentence: an Antigravity swarm worker and a Claude Code `interrogate` child. |
| A child's own child gets a kickoff that starts with the `worker.md` line | A Claude Code `interrogate` child opened a child whose kickoff started with `Read <abs>/pstack/skills/poteto-mode/worker.md before anything else.`, and that child's report reached its parent. This is the only grandchild that shows it, and only the Claude Code run checked this. |
| A child's report reaches its coordinator in a run that finished | Both swarms reported both workers' results. Both `interrogate` reruns merged both adversaries' findings. In a first `interrogate` run, a child closed before it reported, and the run stopped there. |

### Proven in P3 in the web app

This ran on 2026-12-09 in the web app, on a scratch daemon of Paseo 0.19.1 with built-in providers only. The plugin was at `e37dc57`, the head of [#17](https://github.com/gkietle/paseo-pstack/pull/17). A reviewer's run on its own daemon passed too. No one checked the desktop app.

| Check | Evidence |
|---|---|
| The Role models section renders and saves in the web app, on a wide and a compact window | At 1280x900 and at 400x850, these passed: the cards, the struck rows, the **Add** picker, moving an entry, removing an entry, a save, a reload, the warnings, and the confirm before a save drops a broken default list. |

### Limits found in P3

- **Quota is not read.** The plugin does not know whether a provider has quota left, so a child on a provider out of quota fails. The coordinator then opens the seat's next entry, if the rules in the role models file are followed. Reading quota is a later change.
- **Removing the plugin leaves the role models file.** Paseo deletes the plugin's settings, but not `<paseo home>/plugin-data/paseo-pstack/role-models.md`.
- **The marks are a hint.** The plugin checks providers, models, thinking levels and profiles against the host at each coordinator open, and a provider can fail after that. A mark never stops a save or an open.
- **A broken role in a hand-edited file is not used.** A role that the rules refuse is left out and takes the default list or pstack's default, with a warning, and a `roleModels` that is not an object gives every role its default. A Role models save on the screen drops a broken role and an unknown key.
- **Account names can reach the role models file.** A provider ID that holds an account name appears in the file when the user picks it, and in the plugin log. A profile with a neutral ID keeps it out. The screen shows provider labels and profile names, as Paseo's picker does.
- **The role models file now names a permission mode for each child.** In the run above, nothing named one, so each coordinator picked one. A Claude Code coordinator in auto mode asked to open its Antigravity child with full access, the auto mode's classifier refused it, and the coordinator opened the child in another mode. The Antigravity coordinator opened its Claude Code child in `bypassPermissions`. Now the `childMode` setting decides, and the file's header and the adapter give the rules for each value. No run on a daemon has shown a coordinator follow them.

### To be proven in P3

The default `roleModels` name no Codex model, so a run on the defaults opens no Codex child. Each Codex row below sets a Codex entry first.

| Check | Why it matters | Passes when |
|---|---|---|
| A Codex coordinator reads the role models file and opens a Codex child with `create_agent` | Codex was out of quota on 2026-12-07, and P2 found that Codex used its own subagent for `how` | With a Codex entry in `interrogate reviewers` and in `swarm workers`, a Codex coordinator says it read the file and runs both skills. The agent list shows each child under it on its entry's provider and model, a Codex child among them, and that Codex child confirms it read `worker.md`. |
| `/paseo-pstack how <question>` on Codex opens a Paseo child | The role models file and the adapter now name `create_agent`, which P2's Codex run did not have | A Codex agent given `/paseo-pstack how <question>` calls `create_agent`, and the agent list shows the child with `paseo.parent-agent-id`. Codex's own subagent does not run. |
| `arena runners` run one child per entry | The run above used only `interrogate` and `swarm` | An `arena` run opens one candidate per `arena runners` entry, each on that entry's provider, model and thinking level. |
| The cross-judge pool is tried in its order | No run has used `arena cross-judge pool` | `arena`'s Phase C takes the judge from another vendor than the coordinator's, with Fable counted as Claude. The judge opens on the first pool entry from another vendor: with the defaults and a Claude Code coordinator, `antigravity/gemini-4-neon xhigh`, not the Opus entry before it. With that entry's provider missing or out of quota, the judge opens on the next eligible entry in pool order, or the coordinator skips the judge and says so. |
| `inherit-parent` opens a child on its coordinator's model | No run has used `inherit-parent` | With `swarm workers` set to `inherit-parent`, a Claude Code and an Antigravity coordinator each open their workers on their own provider and model. |
| A panel opens exactly one child per entry, at each entry's thinking level | In the run above, the Claude Code coordinator's calls show each entry's thinking level. The Antigravity transcripts show only the start of each call's kickoff. No check compared the number of children with the entries or read a child's thinking level back | For each panel, the number of children under the coordinator in the agent list equals the number of entries, and each child's `settings.thinkingOptionId` equals its entry's thinking level. |
| `arena` and `interrogate` children work in separate worktrees | The skills give each child its own worktree. The run above dropped worktrees after the scratch daemon ran out of disk quota | During a run, `git worktree list` shows one worktree per child. Each child's changes stay in its worktree, and the coordinator's checkout is clean afterwards. |
| A coordinator resumes a child and reads several children | The adapter maps `resume` to `send_agent_prompt` and transcripts to `get_agent_activity`. No run has resumed a child | A coordinator sends a finished child a follow-up with `send_agent_prompt` to the same agent ID, and the answer appears in that child's timeline. It reads each child's result with `get_agent_activity`, and its report cites each child. |
| A coordinator falls back when an entry is marked not available or a child errors | The rules are instructions in the role models file and nothing in Paseo enforces them. No run has shown a coordinator follow them | On a scratch daemon with a provider disabled, a coordinator opens a seat's second entry and its reply ends with a `Fallback:` line that names the planned and the opened entry. With a child that errors on its first turn, the coordinator archives it and opens the next entry with the same brief. This runs on each of the three providers as coordinator. |
| A panel's fallback skips a family that another seat holds | Rules 2 and 3 keep a fallback from undoing the two families | In a panel with a failing seat, the seat opens its first entry whose family no other seat holds, and the reply names the skipped entries with `family used`. |
| The marker line catches a child that finishes without reading its brief | The check is an instruction, and no run has shown a child that ends a turn without error and without the marker | A brief to a child opened from a role ends with the marker line. A reply with no marker gets the follow-up once, and a second miss falls back. A reply with the marker keeps the child. |
| The cross-judge pool skips the coordinator's vendor on a fallback | Rule 5 | `arena`'s judge opens on the first pool entry of another vendor. With every such entry unavailable, the reply ends with the `Family check` line that says no judge ran. |
| The web app picker adds a model, a profile and `inherit-parent` | The [web app run](#proven-in-p3-in-the-web-app) used the **Add** picker, but its record does not name the three kinds of entry | In the web app, the **Add** picker adds a model, a profile and `inherit-parent` to a role, and a save keeps all three. |
| The Role models section's picker and cards render in the desktop app | The [web app run](#proven-in-p3-in-the-web-app) did not use the desktop app | In the desktop app, the picker opens on a wide and a compact window, adds a model, a profile and `inherit-parent`, up and down move an entry, a struck row shows its reason, and a mark shows a warning that does not stop a save. |
| The Role models section in the desktop app | P2's checks and the run above used only the web app | In the desktop app, the section saves a change, refuses a one-family panel and shows an unknown-ID warning. |

### Proven in V2 by tests

The plugin's tests cover V2 without a Paseo daemon: the installer in `test/install.test.ts`, with a first install, an update, deleted skills, clashes, the support skill, a run that stops partway, other tools' files, and another program that changes a skill's path during a run; the lock across processes in `test/install-lock.test.ts`; the upstream check and the build for Update in `test/upstream.test.ts`; the lookup of the installed plugin folder in `test/port-root.test.ts`; the Codex grants in `test/codex-tool-policy.test.ts`; the profiles and the role models file in `test/apply-settings.test.ts`; and `/paseo-pstack` in `test/run-skill.test.ts`. The sync tool's tests cover the layout, the link rewrite, the `openai.yaml` files and the nested `SKILL.md` and `name` checks.

### To be proven in V2

| Check | Why it matters | Passes when |
|---|---|---|
| Install and Update on a scratch daemon | The tests use stand-ins for the build and the home folder | **Install** on the settings page writes one folder per skill in `~/.agents/skills`, the install state and no backup. A second run at the same commit changes nothing. **Update** to another commit writes a backup with its manifest, overwrites an edited file, keeps a deleted skill deleted, and leaves a folder it did not install and a name in `.skill-lock.json` alone. |
| A failed build changes nothing | The build needs Python, `git` and the network | With `git` missing from the daemon's `PATH`, **Install** shows an error, and `~/.agents` and the install state stay as they were. |
| Skillsly links the installed skills, and each provider sees them | The plugin writes no provider folder | After Install, Skillsly links the new folders. A Claude Code agent and an Antigravity agent each list a pstack skill. A Codex agent lists one from `~/.agents/skills`, and does not start a skill on its own that `agents/openai.yaml` marks. |
| A Codex lead opens a child with no prompt | The grants are the reason for the hook | A Codex agent calls `create_agent`, `get_agent_status` and `get_agent_activity` with no permission prompt, and its Codex child does too. An agent created with `toolPolicy.unmatched: "deny"` keeps its own policy. |
| The settings page writes the profiles | `config.patch` replaces the whole profile list | After Install, both profiles appear in `list_profiles` with the mark line, and every other profile is unchanged. A profile of the user's own with the id `poteto-agent` stays. Switching `childMode` changes the mode of `poteto-agent`. |
| A lead opens a child on a plugin profile | The adapter's rule for the two profiles is an instruction | A lead in poteto-mode opens a `poteto-agent` child on the profile, and a `comment-sicko` child in plan mode. With the mark line removed, the lead opens the child with `create_agent` and a brief that names the agent file, and says so. |
| `/paseo-pstack` sends the installed path | The path moved to `~/.agents/skills` | `/paseo-pstack how <question>` puts `Read <home>/.agents/skills/how/SKILL.md and follow it with these arguments: <question>` in the agent's timeline, and an unknown skill shows the error toast. |
| The settings page in the desktop app | P2's and P3's checks used only the web app | In the desktop app, the four sections render, and Install, a Role models save and a Child agent mode change work. |
