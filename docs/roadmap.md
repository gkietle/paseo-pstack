# Roadmap

paseo-pstack is in P1. The port, the sync tool, the plugin and CI exist; the P1 checks that open agents are still to run. This page lists the steps, what each one must show before the next starts, and the platform behaviour still to prove.

## Steps

Each step is one PR or a short series of them. The maintainer reviews each step's approach before it is built, and merges it.

| Step | Scope | Done when |
|---|---|---|
| P0 | Architecture and docs: the README, `AGENTS.md`, `docs/` and the diagram generators | The maintainer accepts the approach |
| P1 | Plugin, port and principles: the plugin manifest, the server entry, the settings screen in `index.client.tsx`, the pin file, the rules file, the Paseo adapter, the sync tool and its tests, the port folder `pstack/`, CI, the weekly sync workflow, the principle hook with `principles` and `excludeLabels`, `CODEOWNERS`, an MIT `LICENSE` that keeps Lauren Tan's copyright, and `NOTICE` | `python3 sync/pstack_sync.py check` passes on the port and fails after a one-byte edit. The port link check and the hook's tests pass. The plugin installs on a scratch Paseo daemon. Every P1 platform check below has run. The provider check counts as done once it has run on each of the three providers, whatever it finds. Every other P1 check passes. |
| P2 | Skill index and `/pstack` | The check has run on each of the three providers: an agent lists the skills and runs one through `/pstack`. A provider that misses the skill index is a documented limit and a question for the maintainer, as in P1. |
| P3 | Panel tools for `arena` and `interrogate`, a fan-out tool for `swarm`, the seat picker, and `panelLabels` and `roleModels` on the settings screen | A panel runs one seat per entry of its role's list, a swarm runs its workers on the `swarm workers` model, and each seat and worker gets the worker line |
| P4 | Public release: make the repository public, turn on a ruleset, secret scanning and push protection, publish, and submit to the Paseo plugin registry | The maintainer approves the public name and the release |

## Not planned

**An MCP skills server.** A server that hands skills to agents over MCP works only if the agent reads skills over MCP. Claude Code's docs list the Agent SDK among the setups where MCP skills are not supported ([Claude Code MCP docs](https://code.claude.com/docs/en/mcp#where-mcp-skills-are-supported)). On 2026-12-07 the MCP skills extension's [implementations list](https://github.com/modelcontextprotocol/ext-skills/blob/main/docs/implementations.md) marked Codex `planned` and did not list Antigravity. The plugin gives agents file paths instead. The maintainer reopens this choice when one of the three supports skills over MCP.

## Platform checks

Each check below is a design point that a real run must confirm. Until it passes, the docs mark it "to be proven".

### To be proven in P1

| Check | Why it matters | How P1 checks it |
|---|---|---|
| The principle line reaches Claude Code, Codex and Antigravity agents | Paseo's ACP adapter does not send system instructions, and plugin providers must apply the composed prompt themselves. Paseo's Antigravity provider passes it only when `agy` reports `antigravity.systemPrompt.append` ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L436), [provider.ts](https://github.com/getpaseo/paseo/blob/v0.19.3/plugins/antigravity-provider/server/provider.ts#L53-L60)) | For each provider: a top-level agent reads `poteto-mode/SKILL.md` or quotes the line; a child reads `worker.md` and one principle leaf; an excluded label gets no line; `principles: off` gives no line. A provider that does not get the line is written in the architecture as a limit and goes to the maintainer as a question. |
| `paseo.parent-agent-id` is on the hook's request for a child agent | The hook tells a worker from a coordinator by this label ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L400), [agent lifecycle](https://github.com/getpaseo/paseo/blob/v0.19.3/docs/agent-lifecycle.md?plain=1#L124)) | A child agent opened by another agent gets the worker line |
| Two plugins' lines follow plugin-ID order | The documented fallback when another plugin adds a line and the user sets no `excludeLabels` entry ([ordering](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L782-L790)) | A test plugin whose ID sorts before `paseo-pstack` adds its own line, and both appear in that order |
| A settings file, hand-written or saved by the screen, reaches the hook at the next open | A host without the Paseo app sets `principles` by hand; the app is the main way to set it | Write the file by hand, then save it from the screen; open an agent after each and read the line |
| The weekly workflow can open a PR and dispatch CI with `GITHUB_TOKEN` alone | The repository holds no secret | Run the workflow's steps on a scratch clone, then once on the real repository after merge. The steps ran with `sync/weekly_sync.sh --dry-run` on a scratch clone on 2026-12-07; the real run is still to come. |
| The dispatched CI run shows as a check on the sync PR's head commit | The review rule needs green checks on that commit | Look at the first real sync PR |
| `actions: write` is enough to dispatch CI | The repository's default workflow token is read-only ([default workflow permissions](https://docs.github.com/en/rest/actions/permissions#get-default-workflow-permissions-for-a-repository), `read` on 2026-12-07) | The first real run |

### Proven in P1

| Check | Evidence |
|---|---|
| The sync tool and CI reject a pin that is not reachable from upstream `main` | On 2026-12-07, GitHub's compare of `cursor/plugins` `main...aa9d1df` gave `behind`, and the pin passed. The commit `3a5931f`, which exists only in a fork, gave `ahead`, and the pin check failed. The test `GitHubPinTest` in `sync/test_pstack_sync.py` runs both, and `ci-port` runs it on every PR. The test `test_pin_off_upstream_main_fails` checks that `build`, `check` and `bump` all exit 3 on such a pin. |
| The hook finds `<abs>`, its installed folder | The hook's tests install a copy of `pstack/` the way Paseo places a git install, write `config.json` with its `plugins` entry, and check that each path the hook injects exists. They also cover no entry, two entries, a disabled entry and a folder that lacks `SKILL.md` or `worker.md`. On 2026-12-07 a scratch daemon started with `--home` ran the plugin, and its plugin process had `PASEO_HOME` set to that home, so the hook reads that daemon's `config.json`. |
| A scratch Paseo daemon can run beside the one in daily use | On 2026-12-07, `paseo daemon run --home <temporary folder>` listened on its own port and ran the plugin while the daemon in daily use kept running. Afterwards the daily daemon's `config.json` had no `paseo-pstack` entry and its home had no `plugin-settings/paseo-pstack` folder. |
| The settings screen saves `principles` and `excludeLabels` to the settings file | On 2026-12-07, on the scratch daemon: Off to On wrote `"principles": "on"`, and `role,  reviewer , role` with Save wrote `["role", "reviewer"]`. With two tabs open, a stale draft got a conflict and the file kept the other tab's keys; Reload showed them. After an edit on disk, a save got Paseo's conflict and Reload showed the file's values. |
| "Send write tokens to workflows from pull requests" and "Send secrets to workflows from pull requests" are off | On 2026-12-07 the fork PR settings endpoint answered `send_write_tokens_to_workflows: false`, `send_secrets_and_variables: false` and `run_workflows_from_fork_pull_requests: false` |

### To be proven in P2

| Check | Why it matters |
|---|---|
| A slash command's client code can make the plugin's server send the current agent a message | Paseo does not send a slash command's text to the agent ([slash commands](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L2637-L2640)) |

### To be proven in P3

| Check | Why it matters |
|---|---|
| A child agent created through the SDK with `parent` carries `paseo.parent-agent-id` | Seats and swarm workers must get the worker line and must not get the panel tools ([SDK agents](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/sdk/agents.md?plain=1#L88-L106)) |
| A plugin can read each provider's remaining quota | The seat picker skips a model with no quota left. The CLI prints quota with `paseo usage --json` ([CLI](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/cli.md?plain=1#L52)) |
