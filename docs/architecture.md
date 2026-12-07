# Architecture

This page describes the design of paseo-pstack: the parts, the two flows built in P1, the steps planned after it, the trust model and the settings. Nothing here is built yet. The [glossary](glossary.md) defines the terms.

Facts about Paseo link to the tag `v0.19.3` of [getpaseo/paseo](https://github.com/getpaseo/paseo/tree/v0.19.3). Facts about pstack link to the pinned commit [`aa9d1df`](https://github.com/cursor/plugins/tree/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack) of `cursor/plugins`. A design point that a real run must still confirm is marked **to be proven in P1**, or in the step that builds it, and is listed in the roadmap's [platform checks](roadmap.md#platform-checks).

## Overview

![Overview: upstream pstack at a pinned commit, this repository with the rules file, the sync tool, the ported skills tree, CI and the weekly sync, and the plugin in the Paseo daemon with the principle hook, settings, coordinator and worker agents, and the planned skill index and panel tools](assets/overview.png)

The sync tool builds the ported skills tree from upstream pstack at a pinned commit and a rules file. CI rebuilds that tree on every pull request and fails if one byte differs. You install the repository as a Paseo plugin from git. When `principles` is `on`, the plugin's hook adds one line to each agent that opens: a top-level agent is told to read `poteto-mode/SKILL.md`, and a child agent is told to read `poteto-mode/worker.md`.

The source of this diagram is [assets/overview.html](assets/overview.html), written by [assets/gen_overview.py](assets/gen_overview.py).

## In detail

![In detail: band 1 is the port, with the upstream folders, the rules file, the files left out, the sync tool, the ported tree, CI and the weekly sync; band 2 is the plugin at run time, with install, code owner paths, settings, the hook, coordinator, worker and providers; band 3 is the planned skill index, /pstack, panel tools, roleModels, the seat picker and seats](assets/detailed.png)

Band 1 is the repository, built in P1. Band 2 is the plugin on your machine, also built in P1. Band 3 holds the planned steps P2 and P3. The [HTML version](assets/detailed.html) stays sharp at any zoom.

## Why Paseo

pstack is written for Cursor, and a build of it installs in Claude Code ([poteto-help/SKILL.md line 46](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-help/SKILL.md?plain=1#L46)). Paseo runs agents of many providers from one daemon, and its plugins can change what each agent sees when it opens. That lets one copy of the skills reach Claude Code, Codex and Antigravity agents alike.

| Paseo provides | paseo-pstack uses it for |
|---|---|
| One daemon that runs Claude Code, Codex, Antigravity and other providers ([supported providers](https://github.com/getpaseo/paseo/tree/v0.19.3/public-docs/supported-providers)) | One copy of the skills for every provider |
| The `agent.open.before` hook, which can add lines to `appendSystemPrompt` ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L427-L436)) | The principle line |
| Labels in the hook's request, including `paseo.parent-agent-id` on child agents ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L400), [agent lifecycle](https://github.com/getpaseo/paseo/blob/v0.19.3/docs/agent-lifecycle.md?plain=1#L552)) | Telling a coordinator from a worker, and `excludeLabels` |
| Plugin settings documents that server code reads ([settings](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L1955)) | `principles`, `excludeLabels`, and later `panelLabels` and `roleModels` |
| Install from a git repository, private ones included when the daemon has access ([publishing](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/publishing.md?plain=1#L239-L268)) | Installing this repository with no registry listing while it is private |
| Slash commands in the Paseo apps ([slash commands](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L2637)) | `/pstack`, in P2 |
| Agent tools that a plugin attaches when an agent opens ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L489)) | The panel tools, in P3 |
| Child agents created through the SDK with a `parent` ([SDK agents](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/sdk/agents.md?plain=1#L88-L106)) | Panel seats, in P3 |

Paseo plugins are trusted code. Their server code runs unsandboxed with the access of the user who runs the daemon ([CLI reference](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L3771)). The [trust model](#trust-model-and-limits) says what that means here.

## Components

| Component | Step | Job |
|---|---|---|
| Rules file | P1 | Lists the substitutions that turn upstream files into the port. Each rule must match; one that matches nothing fails the run. |
| Sync tool | P1 | Builds `skills/` from upstream at the pin and the rules file. `--check` rebuilds in a temporary folder and compares byte for byte. |
| Ported skills tree | P1 | `skills/<name>/SKILL.md` for each upstream skill, plus the files each skill folder holds. |
| CI | P1 | Runs `--check`, the leaf path check and the hook tests on every pull request. |
| Weekly sync workflow | P1 | Opens a pin PR when upstream `pstack/` moved, then starts CI on its branch. |
| Principle hook | P1 | An `agent.open.before` hook that adds one principle line, or none, by the rules below. |
| Settings | P1 | `principles` and `excludeLabels`. `panelLabels` and `roleModels` come in P3. |
| Skill index | P2 | Lists each skill and its one-line summary in `appendSystemPrompt`. |
| `/pstack` | P2 | A slash command that tells the current agent to read and follow one skill. |
| Panel tools | P3 | `arena`, `interrogate` and `swarm` as agent tools whose seats are child Paseo agents. |

### Rules file and sync tool

Upstream at the pin plus the rules gives the port. The sync tool is the only writer of `skills/`; nobody edits a ported file by hand.

- **Input.** The `pstack/` folder of `cursor/plugins` at the pinned commit, and the rules file.
- **Output.** The `skills/` tree. Upstream files that the port leaves out are listed in P1, each with its reason. Candidates are `.cursor-plugin/`, `agents/`, `automations/`, `assets/` and the `setup-pstack` skill, which writes a Cursor rule file.
- **Rules.** Each rule is a literal substitution in named files. A rule that no longer matches upstream fails the run, so an upstream change can never drop a rule silently.
- **Check.** `--check` builds the tree again in a temporary folder and compares every file with the committed tree. One byte of difference fails it.
- **First rules.** They give a worker the principles. Upstream `poteto-mode/worker.md` is 11 lines and names no principle file ([worker.md](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/worker.md)). The ported `worker.md` names each of the 24 principle leaves by a path relative to its own folder, so an agent told the absolute path of `worker.md` can open each leaf. Later rules rewrite references that work only inside Cursor or Claude Code. P1 lists which ones.

The sync tool is written in a language that runs on a stock GitHub runner and on a developer's machine with no new install. P1 chooses it.

### Ported skills tree

One folder per skill, each with its `SKILL.md`, as upstream has them: 60 skills at the pin, 24 of them principles. Two files are code owner paths: `skills/poteto-mode/SKILL.md` and `skills/poteto-mode/worker.md`. With `principles` on, every agent reads one of them first.

### Principle hook

The plugin registers one `agent.open.before` hook. Paseo calls it each time an agent opens, for a new agent and for a resumed one. The hook reads the settings, looks at the agent's labels, and adds at most one line to `appendSystemPrompt`. The [principle hook flow](#principle-hook-flow) gives the rules and the exact text.

The hook finds `<abs>` from the location of its own server entry file in the installed plugin folder: **to be proven in P1**.

### Settings

The plugin defines one settings document. The [configuration](#configuration) section lists every setting and how to set them without the Paseo app.

### Skill index and `/pstack`, planned for P2

- **Skill index.** The hook adds a short list to `appendSystemPrompt`: each skill's name, its one-line summary, and the folder that holds the skills. 59 of the 60 skills set `disable-model-invocation: true`, so upstream agents start them only when the user asks. The index keeps that rule: it tells the agent that these skills run when the user asks for one.
- **`/pstack <skill> [args]`.** A slash command in the Paseo apps. Paseo does not send a slash command's text to the agent, so the command's client code calls the plugin's server, which sends the agent one message: read `<abs>/skills/<skill>/SKILL.md` and follow it, with the arguments. That a plugin's server can send that message to the current agent is **to be proven in P2**.

### Panel tools, planned for P3

`arena`, `interrogate` and `swarm` each run several agents on one question. Upstream starts those agents with Cursor's `Task` tool and picks their models from `~/.cursor/rules/pstack-models.mdc` ([arena/SKILL.md line 17](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/arena/SKILL.md?plain=1#L17), [swarm/SKILL.md line 22](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/swarm/SKILL.md?plain=1#L22)). In Paseo, the plugin does that work:

- **Panel tools.** Agent tools that the hook attaches to top-level agents whose labels match `panelLabels`. Child agents never get them, so a seat cannot open more seats.
- **Seat picker.** Chooses one model family per seat from `roleModels`, and puts families that still have quota first. The command `paseo usage --json` shows each account's quota. How a plugin reads it is **to be proven in P3**.
- **Seats.** Child Paseo agents that the plugin opens with the caller as `parent` ([SDK agents](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/sdk/agents.md?plain=1#L88-L106)). Each one carries `paseo.parent-agent-id`, so with `principles: on` it gets the worker line. That the SDK's `parent` stamps this label is **to be proven in P3**.
- **Report.** The tool returns one report to the caller when the seats finish.

## Flows

### Upstream sync

![Upstream sync flow: a weekly schedule compares upstream with the pin, runs the sync tool on a branch, opens the pin PR with GITHUB_TOKEN, dispatches CI on its branch, CI checks the head commit, and the review rule decides who reviews and merges](assets/sync-flow.png)

1. **Schedule.** A workflow runs once a week, or by hand.
2. **Compare.** It compares the newest commit that touches upstream `pstack/` with the pin. If they match, it stops.
3. **Sync on a branch.** It runs the sync tool with the new pin and the rules, and commits the result on a new branch.
4. **Open the pin PR.** It opens the pull request with the repository's `GITHUB_TOKEN`. The body holds a summary of the upstream diff. The repository setting "Allow GitHub Actions to create and approve pull requests" must be on ([Actions settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)).
5. **Dispatch CI.** It starts the CI workflow on the PR's branch with `workflow_dispatch`. A pull request that `GITHUB_TOKEN` opens creates `pull_request` runs that wait until someone with write access approves them, while a `workflow_dispatch` event always creates a run ([GitHub: trigger a workflow](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)). The workflow's token needs the `actions: write` permission to send the dispatch: **to be proven in P1**.
6. **CI on the head commit.** CI runs `--check`, the leaf path check and the hook tests. That the dispatched run shows as a check on the PR's head commit is **to be proven in P1**.
7. **Review and merge**, by the review rule below.

The diagram's source is [assets/sync-flow.html](assets/sync-flow.html), written by [assets/gen_sync_flow.py](assets/gen_sync_flow.py).

### Review rule

- A pin-only PR with green checks that touches no code owner path gets one review from an agent of a different model family from the PR's author. The reviewer reads the upstream diff and runs the checks. Then a maintainer merges.
- A PR that touches a code owner path needs the code owner's review, and the code owner merges it.

`.github/CODEOWNERS` lists the code owner paths: the rules file, the sync tool and its tests, `.github/`, `CODEOWNERS` itself, `skills/poteto-mode/SKILL.md` and `skills/poteto-mode/worker.md`. GitHub asks code owners to review a pull request that changes their files ([about code owners](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners)).

While the repository is private on its current plan, GitHub does not enforce the rule. On 2026-12-07 the rulesets and branch protection endpoints for this repository answered `403` with "Upgrade to GitHub Pro or make this repository public to enable this feature." ([rulesets API](https://docs.github.com/en/rest/repos/rules#get-all-repository-rulesets)). Until P4, contributors follow the rule by hand. In P4, when the repository is public, a ruleset requires a pull request, green checks and the code owner's review.

### Principle hook flow

![Principle hook flow: an agent opens, Paseo calls agent.open.before in plugin-ID order, the hook checks principles, then excludeLabels, then the paseo.parent-agent-id label, and adds the coordinator line or the worker line](assets/hook-flow.png)

The hook decides in this order:

1. `principles` is `off`: no line. This is the default.
2. The agent carries a label whose key is in `excludeLabels`: no line.
3. The agent has no `paseo.parent-agent-id` label: the coordinator line.
4. The agent has that label: the worker line.

The exact text, with `<abs>` replaced by the absolute path of the installed plugin:

| Setting value and agent | Line added |
|---|---|
| `principles: "off"`, any agent | none |
| `principles: "on"`, agent with a label in `excludeLabels` | none |
| `principles: "on"`, top-level agent | `Read <abs>/skills/poteto-mode/SKILL.md before anything else and follow its principles and reply rules.` |
| `principles: "on"`, child agent | `Read <abs>/skills/poteto-mode/worker.md before anything else.` |

**Why `off` by default.** Upstream poteto-mode sets `disable-model-invocation: true` ([SKILL.md line 4](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/SKILL.md?plain=1#L4)): it runs only when the user asks. Installing this plugin alone does not change how your agents work. Turning `principles` on is the user's choice.

**Another plugin that adds its own line.** `excludeLabels` is the supported way. The user lists that plugin's label in `excludeLabels`; agents with the label get no line from paseo-pstack, and the other plugin adds its own. Without an entry, both lines appear. Paseo runs `agent.open.before` hooks in plugin-ID order ([ordering](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L782-L790)), so the line of the plugin whose ID sorts first comes first. This order is the documented fallback, not an interface to build on.

**When the line changes.** The hook runs at each open. A settings change reaches an agent at its next open. When a plugin with an `agent.open.before` hook starts, stops or reloads, each open agent reopens before its next prompt ([paseo-plugin skill](https://github.com/getpaseo/paseo/blob/v0.19.3/skills/paseo-plugin/SKILL.md?plain=1#L459)). Removing a line does not remove it from the conversation history ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L436)).

**A child that loses its parent label.** Detaching a child removes `paseo.parent-agent-id` ([agent lifecycle](https://github.com/getpaseo/paseo/blob/v0.19.3/docs/agent-lifecycle.md?plain=1#L151)). Archiving a parent detaches a child that sits in another workspace or is open in a tab ([agent lifecycle](https://github.com/getpaseo/paseo/blob/v0.19.3/docs/agent-lifecycle.md?plain=1#L129-L134)). From its next open, such an agent counts as top-level and gets the coordinator line.

The diagram's source is [assets/hook-flow.html](assets/hook-flow.html), written by [assets/gen_hook_flow.py](assets/gen_hook_flow.py).

### Later steps

Band 3 of the [detailed diagram](#in-detail) shows them. In P2 the skill index and `/pstack` let an agent find and run any skill. In P3 a top-level agent calls a panel tool; the seat picker chooses one model family per seat from `roleModels` and quota; the plugin opens the seats as child agents; and the caller gets one report. An MCP skills server is not planned; the [roadmap](roadmap.md#not-planned) says why.

## Trust model and limits

- **No secrets.** The repository holds no app token and no personal access token. The weekly workflow uses only the `GITHUB_TOKEN` that GitHub issues for each run.
- **Fork pull requests.** No workflow uses `pull_request_target`, which runs in the base repository's context with write access ([GitHub: `pull_request_target`](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request_target)). A pull request from a fork runs `pull_request`, where `GITHUB_TOKEN` is read-only and no other secret reaches the runner ([GitHub: forked repositories](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflows-in-forked-repositories)).
- **Providers that may not get the line.** Paseo states: "The ACP adapter does not send system instructions to its providers." ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L436)). Antigravity runs over ACP. Codex needs version 0.121.0 or newer for instruction updates ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L438)). P1 opens real Claude Code, Codex and Antigravity agents and checks, for each: a top-level agent reads `poteto-mode/SKILL.md`; a child reads `worker.md` and then one principle leaf; an agent with an excluded label gets no line; with `principles: off`, no agent gets a line. **To be proven in P1.** P1 reports any provider that fails, and the docs name it.
- **Skill text is instructions.** An agent follows what a skill file says. A change to a ported skill changes what agents do on every machine that installs the plugin. That is why the port is built by a tool from a pinned commit, why CI checks it byte for byte, why the review rule needs a reviewer from another model family, and why the two files every agent reads first are code owner paths.
- **The plugin is trusted code.** Like every Paseo plugin, its server code runs with your user's access ([CLI reference](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L3771)). Read it before you install it.
- **No enforcement while private.** See the [review rule](#review-rule).

## Configuration

### Settings reference

| Setting | Type | Default | Step | Effect |
|---|---|---|---|---|
| `principles` | `"off"` or `"on"` | `"off"` | P1 | `"on"` adds the coordinator line or the worker line to each agent that opens. `"off"` adds nothing. |
| `excludeLabels` | list of label keys | `[]` | P1 | An agent that carries a label with one of these keys, whatever its value, gets no line from this plugin. |
| `panelLabels` | list of label keys | `[]` | P3, planned | Which top-level agents get the panel tools. Empty means every top-level agent. Child agents never get them. |
| `roleModels` | map from pstack role to a list of provider and model | pstack's defaults | P3, planned | The model of each pstack role, such as `arena runners` or `swarm workers`. Replaces the Cursor rule file that `setup-pstack` writes. |

### Setting values without the Paseo app

Paseo has no `paseo plugin` command that sets a plugin's settings ([CLI reference](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L3719-L3740)). The plugin offers two ways:

- **The settings screen** in the Paseo app, under Settings, Plugins.
- **The settings file.** Paseo keeps each settings document as JSON at `<paseo home>/plugin-settings/<plugin id>/<settings id>.json` ([bootstrap.ts line 727](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/bootstrap.ts#L727), [settings store line 95](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/settings/index.ts#L95)), as an object with `version` and `values` ([line 8](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/settings/index.ts#L8)). The default Paseo home is `~/.paseo`. With the planned settings ID `settings`, a host turns the principles on with this file at `~/.paseo/plugin-settings/paseo-pstack/settings.json`:

```json
{"version": 1, "values": {"principles": "on", "excludeLabels": []}}
```

The store reads the file on each read, so the hook sees a new file at the next agent open: **to be proven in P1**. Removing the plugin deletes its settings; reinstalling starts from the defaults ([settings](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L2033-L2034)).

### Install

```bash
paseo plugin add git:<owner>/paseo-pstack
```

While the repository is private, the daemon's host needs git access to it ([publishing](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/publishing.md?plain=1#L266-L268)). `requirements.paseo` in the manifest is the lowest Paseo version that has every API the plugin uses; P1 sets it.
