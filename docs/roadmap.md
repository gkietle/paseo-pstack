# Roadmap

paseo-pstack is in design. Nothing is built yet. This page lists the steps, what each one must show before the next starts, and the platform behaviour still to prove.

## Steps

Each step is one pull request or a short series of them. The maintainer reviews each step's approach before it is built and merges it.

| Step | Scope | Done when |
|---|---|---|
| P0 | Architecture and docs: this README, `AGENTS.md`, `docs/` and the diagram generators | The maintainer accepts the approach |
| P1 | Plugin, port and principles: the plugin manifest and server entry, the rules file, the sync tool and its tests, the ported `skills/` tree, CI, the weekly sync workflow, the principle hook with `principles` and `excludeLabels`, `CODEOWNERS`, an MIT `LICENSE` that keeps Lauren Tan's copyright, and `NOTICE` | `--check` passes on the tree and fails after a one-byte edit; the hook's tests pass; the plugin installs on a scratch Paseo daemon; the P1 platform checks below pass |
| P2 | Skill index and `/pstack` | An agent on each of the three providers lists the skills and runs one through `/pstack` |
| P3 | Panel tools for `arena`, `interrogate` and `swarm`, the seat picker, `panelLabels`, `roleModels` and the settings screen for them | A panel runs with one model family per seat, and each seat gets the worker line |
| P4 | Public release: make the repository public, turn on a ruleset, secret scanning and push protection, publish, and submit to the Paseo plugin registry | The maintainer approves the public name and the release |

## Not planned

**An MCP skills server.** A server that hands skills to agents over MCP would work only if the agent's tool reads skills over MCP. Today the Claude Agent SDK, Codex and Antigravity do not, so the plugin gives agents file paths instead. This choice is revisited when one of them supports Skills over MCP.

## Platform checks

Each check below is a design point that a real run must confirm. Until it passes, the docs mark it "to be proven".

### To be proven in P1

| Check | Why it matters | How P1 checks it |
|---|---|---|
| The principle line reaches Claude Code, Codex and Antigravity agents | Paseo's ACP adapter does not send system instructions, and Antigravity runs over ACP ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L436)) | For each provider: a top-level agent reads `poteto-mode/SKILL.md` or quotes the line; a child reads `worker.md` and one principle leaf; an excluded label gets no line; `principles: off` gives no line |
| `paseo.parent-agent-id` is on the hook's request for a child agent | The hook tells a worker from a coordinator by this label ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L400), [agent lifecycle](https://github.com/getpaseo/paseo/blob/v0.19.3/docs/agent-lifecycle.md?plain=1#L124)) | A child agent opened by another agent gets the worker line |
| Two plugins' lines follow plugin-ID order | The documented fallback when another plugin adds a line and the user sets no `excludeLabels` entry ([ordering](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L782-L790)) | A test plugin whose ID sorts before `paseo-pstack` adds its own line; both appear in that order |
| The hook finds `<abs>`, its installed folder | Every principle line names a file under it | The hook's tests check that each path it injects exists in the installed tree |
| A hand-written settings file reaches the hook at the next open | Hosts set `principles` without the Paseo app | Write the file, open an agent, read the line |
| The weekly workflow can open a PR and dispatch CI with `GITHUB_TOKEN` alone | The repository holds no secret | Run the workflow's steps on a scratch clone, then once on the real repository after merge |
| The dispatched CI run shows as a check on the pin PR's head commit | The review rule needs green checks on that commit | Look at the first real pin PR |
| The workflow needs `actions: write` to dispatch CI | The repository's default workflow token is read-only | The first real run |
| A scratch Paseo daemon can run beside the one in daily use | Testing must not touch the daemon in daily use | `paseo daemon run --home <temporary folder>` |

### To be proven in P2

| Check | Why it matters |
|---|---|
| A slash command's client code can make the plugin's server send the current agent a message | Paseo does not send a slash command's text to the agent ([slash commands](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L2637-L2640)) |

### To be proven in P3

| Check | Why it matters |
|---|---|
| A child agent created through the SDK with `parent` carries `paseo.parent-agent-id` | Seats must get the worker line and must not get the panel tools ([SDK agents](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/sdk/agents.md?plain=1#L88-L106)) |
| A plugin can read each provider's remaining quota | The seat picker puts families with quota first; the CLI shows it with `paseo usage --json` |
