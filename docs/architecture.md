# Architecture

This page describes the design of paseo-pstack. It covers the parts, the two flows that P1 builds, the skill index and `/paseo-pstack` that P2 builds, the steps planned for P3, the trust model and the settings. The port, the sync tool, the weekly sync, the plugin, the skill index, `/paseo-pstack` and CI for both are built. The [glossary](glossary.md) defines the terms.

Facts about Paseo link to the tag `v0.19.3` of [getpaseo/paseo](https://github.com/getpaseo/paseo/tree/v0.19.3). Facts about pstack link to the pinned commit [`aa9d1df`](https://github.com/cursor/plugins/tree/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack) of `cursor/plugins`. A design point that a real run must still confirm is marked **to be proven in P1**, or in the step that builds it. The roadmap lists each one under [platform checks](roadmap.md#platform-checks).

## Overview

![Overview: upstream pstack at a pinned commit; this repository with the rules file, the Paseo adapter, the sync tool, the port folder, CI and the weekly sync; and the plugin in the Paseo daemon with the principle hook, the settings, the coordinator and worker agents, the skill index and /paseo-pstack, and the planned panel and swarm tools](assets/overview.png)

The sync tool builds the port folder `pstack/` from upstream pstack at a pinned commit, the rules file and the Paseo adapter. CI rebuilds that folder on every PR and fails if one byte differs. You install the repository as a Paseo plugin from git. When `principles` is `on`, the plugin's hook adds one line to each agent that opens. The coordinator line tells a top-level agent to read `poteto-mode/SKILL.md`. The worker line tells a child agent to read `poteto-mode/worker.md`.

The source of this diagram is [assets/overview.html](assets/overview.html), written by [assets/gen_overview.py](assets/gen_overview.py).

## In detail

![In detail: band 1 is the port, with upstream pstack, the rules file, the Paseo adapter, the sync tool, the port folder, CI, the weekly sync and the code owner paths; band 2 is the plugin at run time, with install, the settings screen and file, the hook, the coordinator, the worker and the providers; band 3 holds the skill index and /paseo-pstack, built in P2, and the steps planned for P3: the panel tools, the swarm tool, roleModels, the seat picker and the seats](assets/detailed.png)

Band 1 is the repository, built in P1. Band 2 is the plugin on your machine, built in P1. Band 3 holds P2, built, and the steps planned for P3. The [HTML version](assets/detailed.html) stays sharp at any zoom.

## Why Paseo

pstack is written for Cursor, and a generated copy of it installs in Claude Code ([pstack README line 32](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/README.md?plain=1#L32)). Paseo runs agents of many providers from one daemon, and its plugins can change what each agent sees when it opens. One copy of the skills can then reach Claude Code, Codex and Antigravity agents.

| Paseo provides | paseo-pstack uses it for |
|---|---|
| One daemon that runs Claude Code, Codex, Antigravity and other providers ([supported providers](https://github.com/getpaseo/paseo/tree/v0.19.3/public-docs/supported-providers)) | One copy of the skills for every provider |
| The `agent.open.before` hook, which can add lines to `appendSystemPrompt` ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L427-L436)) | The principle line |
| Labels in the hook's request, including `paseo.parent-agent-id` on child agents ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L400), [agent lifecycle](https://github.com/getpaseo/paseo/blob/v0.19.3/docs/agent-lifecycle.md?plain=1#L552)) | Telling a coordinator from a worker, and `excludeLabels` |
| Settings documents that server code registers and reads, and settings screens in the apps ([settings](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L1900-L1985)) | `principles` and `excludeLabels` in P1, then `panelLabels` and `roleModels` in P3 |
| Install from a git repository, private ones included when the daemon has access ([publishing](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/publishing.md?plain=1#L239-L268)) | Installing this repository with no registry listing while it is private |
| Slash commands in the Paseo apps ([slash commands](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L2637)) | `/paseo-pstack`, built in P2 |
| Agent tools that a plugin attaches when an agent opens ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L489)) | The panel tools and the `swarm` tool, in P3 |
| Child agents created through the SDK with a `parent` ([SDK agents](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/sdk/agents.md?plain=1#L88-L106)) | Seats and swarm workers, in P3 |

Paseo plugins are trusted code. Their server code runs unsandboxed with the access of the user who runs the daemon ([CLI reference](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L3771)). The [trust model](#trust-model-and-limits) says what that means here.

## Components

| Component | Step | Job |
|---|---|---|
| Pin file | P1, built | `pstack.pin` holds the pinned upstream commit, and nothing else. The commit must be reachable from upstream `main`. |
| Rules file | P1, built | `sync/rules.toml` lists the substitutions the port needs, and since P2 the Cursor names it accepts in files that are not Markdown. Each rule must match; one that matches nothing fails the run. |
| Paseo adapter | P1, built | `pstack/docs/harness/paseo.md`, written by hand. It maps the Cursor names in the skills to their Paseo forms. |
| Sync tool | P1, built | `sync/pstack_sync.py` builds `pstack/` from upstream at the pin and the rules file. It fails unless the pin is reachable from upstream `main`. `check` rebuilds the folder in a temporary folder and compares byte for byte. |
| Port folder | P1, built | `pstack/`, a mirror of upstream `pstack/` without its two plugin manifests, plus the adapter and the skill index. |
| Port link check | P1, built | `sync/pstack_sync.py lint` checks that every relative link in `pstack/`, and every principle path in the ported `worker.md`, names a file that exists. It also checks the adapter lines and rows. Since P2 it also fails on each leftover Cursor name that has no cover, and names the file, the line and the name. |
| CI | P1, built | `ci-port` checks that the pin is reachable from upstream `main`, then runs the sync tool's tests, `check` and the port link check on every PR. `ci-plugin` runs the plugin's typecheck, its tests and the typecheck against the lowest Paseo SDK version the manifest allows. |
| Weekly sync workflow | P1, built | `weekly-sync` runs `sync/weekly_sync.sh`. It opens a sync PR when upstream `pstack/` moved, then starts CI on its branch. |
| Principle hook | P1, built | An `agent.open.before` hook that adds one principle line, or none, by the rules below. |
| Settings | P1, built | One settings document with `principles` and `excludeLabels`, registered with `server.registerSettings`. P3 adds `panelLabels` and `roleModels`. |
| Settings screen | P1, built | `index.client.tsx` registers one screen, `client/settings-screen.tsx`, with `client.addSettingsScreen`. P3 adds the panel settings to it. |
| Skill index | P2, built | `pstack/skill-index.md`, which the sync tool writes on every build from the ported skill folders. The principle line gives its path. |
| `/paseo-pstack` | P2, built | A slash command in the Paseo apps. The plugin's server tells the current agent to read and follow one skill. |
| Panel tools | P3 | `arena` and `interrogate` as agent tools whose seats are child Paseo agents. |
| `swarm` tool | P3 | An agent tool that fans work out to child Paseo agents on the `swarm workers` model. |

### Port folder, adapter and rules

The port follows upstream's own adapter pattern. Upstream ships [`docs/harness/claude-code.md`](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/docs/harness/claude-code.md), which maps each Cursor name to its Claude Code form. Upstream's generator, [`scripts/generate-pstack-harness-trees.mjs`](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/scripts/generate-pstack-harness-trees.mjs), finds the skills that use a Cursor name with a table of terms, and adds a line that points each one to that adapter. paseo-pstack adds [`docs/harness/paseo.md`](../pstack/docs/harness/paseo.md) beside it. The adapter maps `Task`, `generalPurpose`, `.cursor/rules`, `/pstack:<skill>` and every other term in the sync tool's table to its Paseo form, mostly Paseo's agent tools such as `create_agent`.

- **Layout.** `pstack/` mirrors upstream `pstack/`. Upstream's relative links then resolve unchanged. For example, `poteto-help/SKILL.md` links `../../docs/guide/01-setup.md` and `../../docs/harness/claude-code.md` ([poteto-help lines 42 and 46](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-help/SKILL.md?plain=1#L42-L46)). This project's design docs stay in `docs/`, apart from the port.
- **What the port keeps.** Every upstream file except the two plugin manifests: the `.cursor-plugin/` folder, which is Cursor's manifest, and [`plugin.json`](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/plugin.json), which follows the `agent-plugins.org` schema. Paseo reads this repository's own `paseo-plugin.json`, and the two manifests carry upstream's name and version. The guide links `agents/` and `automations/`, and `poteto-help` links the pstack README, so the port keeps those, with `assets/`, upstream's `.gitignore` and all 60 skills. At the pin, the port has 643 files: upstream's 643, minus the two manifests, plus the adapter and the [skill index](#skill-index-and-paseo-pstack). The port link check fails on a link that no longer resolves.
- **Rules.** [`sync/rules.toml`](../sync/rules.toml), 86 lines, holds three kinds of rule and nothing else. `[adapter_line]` is the line `In Paseo, read [the Paseo adapter]({adapter}) once per session before you follow this file. It maps the Cursor names in pstack to Paseo.`, where the sync tool puts the adapter's path relative to each file in place of `{adapter}`. The sync tool adds it to each ported Markdown file that uses a term from its table: after the first H1, else after the front matter, else at the top. It finds those files on each run, as upstream's generator does, so a new upstream use of a term needs no rule change. At the pin, 63 files get the line, the skill index among them. `[[replace]]` adds the principle index to `worker.md`. It is a literal substitution whose text must occur exactly once. Upstream `poteto-mode/worker.md` is 11 lines and names no principle ([worker.md](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/worker.md)). The ported [`worker.md`](../pstack/skills/poteto-mode/worker.md) points to the Principles section of `SKILL.md` and names each of the 24 principle leaves by a path relative to its own folder, so an agent told the absolute path of `worker.md` can open each leaf. No other upstream text changes. `[[allow]]` accepts one Cursor term in one ported file that is not Markdown, with a reason, as the lint bullet below says. At the pin there are 7, for the Benny configuration template, four watch-pr TypeScript files and `worktree-audit.sh`.
- **Pin on upstream `main`.** The sync tool and CI fail unless the pin is reachable from upstream `main`. The sync tool calls GitHub's public compare endpoint `https://api.github.com/repos/cursor/plugins/compare/main...<pin>` itself, with no login, and only the status `behind` or `identical` passes ([GitHub: compare two commits](https://docs.github.com/en/rest/commits/commits#compare-two-commits)). It sends `GITHUB_TOKEN` when the variable is set, for the higher rate limit. On 2026-12-07 the current pin gave `behind`, and a commit from a fork of `cursor/plugins` gave `ahead` and failed. The [trust model](#trust-model-and-limits) says why.
- **Sync tool.** [`sync/pstack_sync.py`](../sync/pstack_sync.py) is the only writer of `pstack/`, except for the adapter, which a person writes. Nobody edits a ported file by hand. It reads upstream with a partial `git clone` of `cursor/plugins` at the pin, never from a local plugin cache. A rule that no longer matches upstream fails the run with exit code 2, so an upstream change cannot drop a rule without notice. A pin that fails the compare exits with 3.
- **Check.** `python3 sync/pstack_sync.py check` builds `pstack/` again in a temporary folder and compares it with the committed folder, adapter included. One byte of difference, a missing or extra file, or a changed executable bit fails it.
- **Lint.** `python3 sync/pstack_sync.py lint` reads the committed folder. It fails when a relative link names no file in the port, and when `worker.md` misses a principle leaf or names one that does not exist. It also fails on each use of a term from the sync tool's table that has no cover, with one line per use: `FAIL <file>:<line>: <term>: <reason>`. It reads every ported file except the two adapters: the Paseo adapter and upstream's `docs/harness/claude-code.md`, named one by one in the sync tool. Any other file under `docs/harness/`, an adapter upstream adds later among them, gets the adapter line and the lint. In a Markdown file, a use is covered when the file has the adapter line and an adapter row maps the term's key. A row maps a key when the term's own pattern, run on the row's Cursor cell, gives that key. Headings, intro text and the Paseo column do not count, and a row for `.cursor/rules` does not map `.cursor/rule`. A file that is not Markdown cannot carry the adapter line, so each use there needs an `[[allow]]` for that term in that file. An `[[allow]]` that matches nothing fails the lint, and one that names a Markdown file is a rule error. A `[[replace]]` rule that rewrites the term away also covers a use, because the lint reads the port after the rules ran. The [term list](#leftover-cursor-terms) gives each term and its row.
  The lint reads each line alone and finds `.cursor` paths by these rules. The tests hold a fixture on each side of each rule.
  - A path starts at `.cursor` or `~/.cursor` with no letter, digit or `-` before it. Right after `.cursor`, a letter, a digit, `_`, `-`, or a `.` followed by one of those makes another name and no path, such as `.cursor-plugin` or `.cursor.sh`. Any other character ends the name, so `~/.cursor.` at the end of a sentence is the path `~/.cursor`.
  - A code span runs from a run of backticks to the next run of the same length on the same line. A backtick with no partner on its line is plain text. Inside a code span, a segment runs to the next `/` or to the end of the span, spaces included, and the lint reads no Markdown there. `` `.cursor/rules archive/file.md` `` is keyed `.cursor/rules archive`.
  - Outside code spans, a segment runs to the next `/`, space, tab or `](`. A path in link text ends with the link text, so `[.cursor/rules](../../README.md)` is keyed `.cursor/rules`. A path in a link target ends with the target. Fenced code blocks, tables, emphasis and HTML follow this rule.
  - A segment followed by `/` keeps every character, so `.cursor/rules(local)/x` is keyed `.cursor/rules(local)`. The last segment of a path drops its trailing run of `` . , ; : ! ? ) ] } > " ' * _ ` | ``, so a path can end a sentence or sit inside brackets, quotes or emphasis. Any other last character stays, so `.cursor/rules+` is keyed `.cursor/rules+`. An empty segment gives the bare key: `.cursor/` is keyed `.cursor`, and `~/.cursor/` is keyed `~/.cursor`. With a segment, the key drops `~/`: `~/.cursor/skills/x` is keyed `.cursor/skills`.
  - Text these rules do not foresee gets the key the rules give. No adapter row names such a key, so the lint fails on it. Two reads pass when they should fail, and the tests pin both. Outside a code span a space ends the path, so `.cursor/rules archive/x` is keyed `.cursor/rules`. `.cursor+x` is keyed `.cursor`. A sync PR that brings such text needs a `[[replace]]` rule for it.

The sync tool needs Python 3.11 or newer, for `tomllib`, and `git`. It uses the Python standard library only. `ubuntu-latest` runners have both.

At the pin, `pstack/skills/` holds 60 skills, 24 of them principles. Every agent with `principles` on reads `pstack/skills/poteto-mode/SKILL.md` or `pstack/skills/poteto-mode/worker.md` first, so both are code owner paths.

### Principle hook

The plugin registers one `agent.open.before` hook. Paseo calls it each time an agent opens, for one of four reasons: `create`, `resume`, `refresh` or `import` ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L404)). The hook reads the settings, looks at the agent's labels, and adds at most one line to `appendSystemPrompt`. The [principle hook flow](#principle-hook-flow) gives the rules and the exact text.

**How the hook finds `<abs>`.** Paseo gives a plugin's code no path to its own folder. The server bundle runs through an indirect `eval`, so it has no `__dirname` ([bundle-evaluator.ts line 29](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/bundle-evaluator.ts#L29)), and the plugin process runs in the daemon's working folder. The hook therefore reads Paseo's own configuration at each open:

1. The Paseo home is `$PASEO_HOME`, or `~/.paseo` when the variable is unset. This is the rule of Paseo's [`resolvePaseoHome`](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/paseo-home.ts#L14-L17). The daemon is started with `PASEO_HOME` set ([config-environment.ts line 94](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/config-environment.ts#L94), [daemon-instance.ts line 235](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/daemon-instance.ts#L235)), and the plugin process inherits the daemon's environment ([runtime.ts line 326](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/runtime.ts#L326)).
2. The hook reads `config.json` in that folder and keeps only its `plugins` key. Each installed plugin is an entry with a `path`, for git installs too ([plugins/index.ts lines 465 to 467](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/index.ts#L465-L467), [plugin-config.ts line 11](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/protocol/src/plugin-config.ts#L11)). The hook never logs or keeps another key of the file.
3. It keeps the enabled entries whose folder holds a `paseo-plugin.json` with the id `paseo-pstack`, and `pstack/skills/poteto-mode/SKILL.md`, `pstack/skills/poteto-mode/worker.md` and `pstack/skill-index.md`.
4. With exactly one such entry, `<abs>` is that folder. With none or several, the hook adds no line and writes the reason to the plugin log.

The hook reads the file at each open, because `paseo plugin update` places the new version in a new folder. A hook that throws fails the agent's open, so any error in these steps adds no line and goes to the plugin log.

**Limits.** `config.json` is not a public Paseo contract. A Paseo release that changes its `plugins` layout stops the line, and the plugin log says why. Two installations of this plugin on one daemon, such as a git install and a local copy, give no line at all.

### Settings and settings screen

The server registers one settings document with `server.registerSettings`: ID `settings`, scope `host`, version 1, defined in `shared/settings.ts`. The hook reads it at each open. `index.client.tsx` registers one settings screen, Principles, with `client.addSettingsScreen`. Paseo shows it when you open the plugin's row under Settings, Plugins ([settings screens](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L1900-L1908)). The [configuration](#configuration) section lists every setting, and the settings file for a host without the app.

### Skill index and `/paseo-pstack`

**Skill index.** `build()` writes `pstack/skill-index.md` from the folders under `pstack/skills/` that hold a `SKILL.md`. It has one entry per skill, sorted by name: a link to the skill's `SKILL.md`, relative to the index, and the `description` from its front matter, folded to one line. A skill that sets `disable-model-invocation: true` is marked "user only". The index's opening text keeps upstream's rule for those skills. The agent starts one only when the user asks for it, by name or with `/paseo-pstack`. At the pin, 59 of the 60 skills are user only, all but `setup-pstack`, and the index is 17,291 bytes.

- A new upstream skill folder gets an entry on the next build, and a removed one drops out, with no code or rule change.
- The front matter reader accepts only the forms that the 60 skills at the pin use, and reads each one as PyYAML does. The front matter must open the file with a `---` line and close with one. It must have LF line endings, no tab or other unprintable character, and one `key: value` line per key, with one space after the colon. Each key starts with a letter. PyYAML fails on an impossible date as a key, such as `2026-02-29`, and reads a real date as a date, so the reader accepts neither. `description` is one of three forms: one line in double quotes whose only escape is `\"`; one plain line that starts with a letter, holds a space, and has no `: `, no ` #` and no `:` at its end; or a `>-` block whose lines all share one indentation, with no blank line. `disable-model-invocation` is `true` or absent. Any other key holds one plain word or a flow list of double-quoted strings, and the index does not read it. Anything else fails `build` and `check` with the message `<file>:<line>: front matter: <cause>`. The cause names the form, such as a byte order mark, a CRLF line ending, a comment line, a blank line, an unprintable character by its code point, single quotes, a block header other than `>-`, a YAML indicator, `True`, a key that starts with a digit, or a missing description. So a new form upstream shows up as a failed check on the sync PR, with the file and the line that use it, never as a wrong entry or a lost "user only" mark. The tests hold PyYAML's values for each accepted form as literals, and the exact message for each rejected form, so PyYAML is not a dependency.
- The index is a file of the port, so `check` compares it byte for byte. `build()` fails if upstream ships a file at that path, as it does for the adapter. Its descriptions use Cursor names, so it gets the adapter line like any ported file.
- The hook never puts the list in the prompt. The principle line ends with a second sentence that names the file: `The pstack skills are listed in <abs>/pstack/skill-index.md.` The path reaches exactly the agents that get a principle line, by `principles` and `excludeLabels`, with no setting of its own. Paseo's own helper agents get the line too, as the [trust model](#trust-model-and-limits) says, so the 17 KB of descriptions stay in the file. With `principles` off, no agent gets the path, and the user starts a skill with `/paseo-pstack`.

**`/paseo-pstack <skill> [args]`.** A slash command in the Paseo apps, registered with `client.addSlashCommand` for the agent context. Paseo does not send a slash command's text to the agent ([slash commands](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L2637-L2669)). The name is `/paseo-pstack`, so it does not clash with a provider's own `/pstack`. The command's client code calls the plugin's `run-skill` RPC with the agent's ID and the text after the command. The server then:

1. Takes the first word as the skill, and the rest, as typed, as the arguments.
2. Finds the installed folder, as the hook does.
3. Checks that the skill is one folder name, made of lowercase letters, digits and hyphens, and that `skills/<skill>/SKILL.md` exists.
4. Sends the agent one message through Paseo's API: `Read <abs>/pstack/skills/<skill>/SKILL.md and follow it with these arguments: <args>`, or, with no arguments, `Read <abs>/pstack/skills/<skill>/SKILL.md and follow it.`

An empty command, a skill that fails step 3, or no single installed folder sends nothing. The RPC returns an error, which names the index when the skill is unknown. The client throws it, and Paseo shows it as an error toast ([slash commands line 2665](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L2665)). The command works whatever `principles` is.

A plugin's RPC handler gets a Paseo API on the plugin's own daemon connection ([plugin-process.ts lines 595 and 968](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/plugin-process.ts#L595)). The server sends with `send` on the agent's handle ([index.ts line 521](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/client/src/index.ts#L521)). The send names no source agent, so Paseo interrupts a running turn, as it does for a message the user types ([daemon-client-core.ts lines 542 to 546](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/client/src/daemon-client-core.ts#L542-L546)). On 2026-12-07 this send reached Claude Code, Codex and Antigravity agents in the web app, so the fallback, a send from the client's `onSubmit`, was not needed. The [roadmap](roadmap.md#proven-in-p2-on-providers) has the evidence. The desktop app is **to be proven in P2**.

### Leftover Cursor terms

The sync tool's term table lists the Cursor-only names that a ported file may use. `build()` adds the adapter line to each Markdown file that uses one, and the lint fails a use with no cover. The key names the term in lint failures and in `[[allow]]` rules. An adapter row maps a key when the term's pattern finds it in the row's Cursor cell.

| Term | What the tool looks for | Adapter row |
|---|---|---|
| `Task` as a tool | `` `Task` ``, `Task tool`, `Task subagent`, `Task call` | Tools: `create_agent` |
| `AskQuestion` | `AskQuestion` | Tools: the provider's question tool, or plain text |
| The todolist tool | `todolist`, `todo list` | Tools: the provider's plan tool, or a list in the reply |
| Another skill by name | `the **<skill>** skill` or `` `/<skill>` `` with no link to it | Tools: run another pstack skill |
| `/pstack:<skill>` | `/pstack:` | Tools: read and follow that skill's `SKILL.md` |
| `subagent_type`, `generalPurpose` | `subagent_type`, `generalPurpose` | Subagent fields: `create_agent` with the brief only |
| `poteto-agent`, `comment-sicko` | the names | Subagent fields: `create_agent` that reads the agent file first |
| `readonly`, `environment`, `cloud_base_branch`, `run_in_background`, `resume`, `file_attachments` | the field names | Subagent fields, one row each |
| Model slugs | `claude-<family>-<n>`, `gpt-<n>` or `gpt-*`, `grok-<n>` or `grok-*`, `gemini-<n>`, `composer-<n>`, `inherit-parent` | Models. At the pin, `composer-` has no use and no row. |
| `.mdc` files | `.mdc` | Paths: `.cursor/rules/*.mdc`; Models: `pstack-models.mdc` |
| `~/.cursor` and `.cursor/` paths | each path, keyed by its whole first segment, such as `.cursor/rules`, `.cursor/.env` or `.cursor/rules+local`; a bare `~/.cursor` or `.cursor` is its own key | Paths and Cursor-only features, one row per segment |
| `.cursor-plugin`, always-applied rules, transcripts | `.cursor-plugin`, `always-applied rule`, `agent-transcripts` | Paths |
| Cursor Automations | `SendToUser`, `update_state`, `Cursor Automation`, `cursor.sh/automations`, keyed `SendToUser`, `update_state` and `Cursor Automations` | Cursor-only features: skip with the line |
| Bugbot, cloud agents, the built-in PR tool | the names, keyed `Bugbot`, `cloud agents` and `built-in PR tool` | Cursor-only features, one row each |

A path's key comes from the text it matched, so a new `.cursor/` path needs a new adapter row. At the pin, the paths in use are `.cursor/rules`, `.cursor/skills`, `.cursor/plugins`, `.cursor/projects`, `.cursor/automations`, `.cursor/benny`, `.cursor/settings.json` and `.cursor/worktrees`. P2 added rows for the last four, and for the bare `.cursor` directory that a Benny setup step creates. The lint then gave the adapter line to 8 files that had none: 7 files of the Benny automation pack under `automations/benny/`, and `skills/poteto-mode/playbooks/worktree-cleanup.md`.

### Panel tools and the `swarm` tool, planned for P3

Upstream has two panel skills, `arena` and `interrogate`. Each runs one subagent per entry of its role's model list: `arena runners` and `interrogate reviewers` ([setup-pstack line 40](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/setup-pstack/SKILL.md?plain=1#L40)). `swarm` is not a panel. It fans work out to workers on the one model of the `swarm workers` line, as slices, as a race of identical briefs, or both ([swarm lines 21 and 22](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/swarm/SKILL.md?plain=1#L21-L22)). Upstream starts these agents with Cursor's `Task` tool and reads the models from `~/.cursor/rules/pstack-models.mdc`. In Paseo, the plugin does that work:

- **Panel tools.** Agent tools for `arena` and `interrogate`. The hook attaches them to top-level agents whose labels match `panelLabels`. Child agents never get them, so a seat cannot open more seats.
- **`swarm` tool.** An agent tool on the same agents. It opens the workers on the `swarm workers` model from `roleModels`.
- **Seat picker.** Fills the seats from the role's list in `roleModels`, one seat per entry, as upstream does. It skips a model whose account has no quota left, and says so. `paseo usage --json` prints each account's quota ([CLI](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/cli.md?plain=1#L52)). How a plugin reads quota is **to be proven in P3**.
- **Seats.** Child Paseo agents that the plugin opens with the caller as `parent` ([SDK agents](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/sdk/agents.md?plain=1#L88-L106)). Each one carries `paseo.parent-agent-id`, so with `principles: on` it gets the worker line. That the SDK's `parent` stamps this label is **to be proven in P3**.
- **Report.** The tool returns one report to the caller when the seats or workers finish.

## Flows

### Upstream sync

![Upstream sync flow: a weekly schedule compares upstream with the pin, runs the sync tool on a branch, opens the sync PR with GITHUB_TOKEN, dispatches CI on its branch, CI checks the pin and the head commit, and the review rule decides who reviews and merges](assets/sync-flow.png)

1. **Schedule.** `weekly-sync` runs once a week, on Monday at 06:17 UTC, or by hand. Its one job declares `contents: write`, `pull-requests: write` and `actions: write`. Its steps are in [`sync/weekly_sync.sh`](../sync/weekly_sync.sh).
2. **Compare.** It compares the newest commit that touches upstream `pstack/` with the pin. If they match, it stops.
3. **Sync on a branch.** It writes the new pin to the pin file, runs the sync tool with the rules, and commits the result on a new branch.
4. **Open the sync PR.** It opens the PR with the repository's `GITHUB_TOKEN`. The body holds a summary of the upstream diff. The repository setting "Allow GitHub Actions to create and approve pull requests" must be on ([Actions settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)). On 2026-12-07 the workflow permissions endpoint answered `"can_approve_pull_request_reviews": true`, which is that setting.
5. **Dispatch CI.** It starts `ci-port`, then `ci-plugin`, on the PR's branch with `workflow_dispatch`. The plugin's tests read the installed `pstack/`, so a sync PR runs them too. A PR that `GITHUB_TOKEN` opens creates `pull_request` runs that wait until someone with write access approves them. A `workflow_dispatch` event always creates a run ([GitHub: trigger a workflow](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)). The repository's default workflow token is read-only. On 2026-12-07, the [default workflow permissions endpoint](https://docs.github.com/en/rest/actions/permissions#get-default-workflow-permissions-for-a-repository) answered `"default_workflow_permissions": "read"`. The workflow therefore asks for `actions: write` to send the dispatch. That this permission is enough is **to be proven in P1**.
6. **CI on the head commit.** `ci-port` checks that the pin is reachable from upstream `main`, then runs the sync tool's tests, `check` and the port link check. `ci-plugin` runs the plugin's typecheck and tests. The dispatched runs are the checks that count as green. The `pull_request` run that waits for approval does not count. That it shows as a check on the PR's head commit is **to be proven in P1**.
7. **Review and merge**, by the review rule below.

The diagram's source is [assets/sync-flow.html](assets/sync-flow.html), written by [assets/gen_sync_flow.py](assets/gen_sync_flow.py).

### Review rule

AGENTS.md and the README point here. This section is the one statement of the rule.

- **A PR that touches a code owner path.** The code owner reviews it and merges it.
- **A pin PR.** It is a sync PR that touches no code owner path, so it changes only the pin file and ported files outside the code owner paths. With green checks, `check` and `lint` among them, it gets one review from an agent whose model family differs from that of every agent that pushed a commit to the PR. The reviewer reads the upstream diff and runs the checks. Then a maintainer merges it. When only the weekly workflow committed to the PR, a reviewer of any family qualifies, because `GITHUB_TOKEN` has no model family.

**Code owner paths.** Every path in the repository is a code owner path except two: the ported files under `pstack/`, and the pin file. The skill index counts as a ported file, because the sync tool writes it and `check` rebuilds it. Three paths inside `pstack/` stay code owner paths, because every agent reads one of them or because a person writes it: `pstack/skills/poteto-mode/SKILL.md`, `pstack/skills/poteto-mode/worker.md`, and the adapter `pstack/docs/harness/paseo.md`. In a CODEOWNERS file the last matching pattern wins, and a pattern with no owner leaves its paths unowned ([example CODEOWNERS file](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners#example-of-a-codeowners-file)). [`.github/CODEOWNERS`](../.github/CODEOWNERS) holds these patterns:

```text
*                                     @gkietle
/pstack/
/pstack.pin
/pstack/skills/poteto-mode/SKILL.md   @gkietle
/pstack/skills/poteto-mode/worker.md  @gkietle
/pstack/docs/harness/paseo.md         @gkietle
```

**What the wide code owner paths change.** They tighten the rule without changing the pin PR path. The plugin code runs with the user's access, so every change to it, to the sync tool, the rules, the adapter, CI or the docs goes to the code owner. A sync PR that touches no code owner path is a pin PR, so it still gets one agent review, and then a maintainer merges it. A sync PR goes to the code owner only when upstream changed poteto-mode's `SKILL.md` or `worker.md`, or when the sync needs a change to the adapter or the rules.

**Model family.** `arena` tells families apart by slug prefix, and the longest match wins: `claude-fable-*`, `claude-*` and `gemini-*`. Any other slug's family is its text before the first hyphen ([arena line 17](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/arena/SKILL.md?plain=1#L17)). Fable is its own family ([setup-pstack line 38](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/setup-pstack/SKILL.md?plain=1#L38)).

**Enforcement.** While the repository is private on its current plan, GitHub does not enforce the rule. On 2026-12-07 the rulesets and branch protection endpoints for this repository answered `403` with "Upgrade to GitHub Pro or make this repository public to enable this feature." ([rulesets API](https://docs.github.com/en/rest/repos/rules#get-all-repository-rulesets)). Until P4, contributors follow the rule by hand. In P4, when the repository is public, a ruleset requires a PR, green checks and the code owner's review.

### Principle hook flow

![Principle hook flow: an agent opens, Paseo calls agent.open.before in plugin-ID order, the hook checks principles, then excludeLabels, then the paseo.parent-agent-id label, and adds the coordinator line or the worker line](assets/hook-flow.png)

The hook decides in this order:

1. `principles` is `off`. No line. This is the default.
2. The agent carries a label whose key is in `excludeLabels`. No line.
3. The hook finds no single installed folder in `config.json`, as described in [principle hook](#principle-hook). No line, and a log entry.
4. The agent has no `paseo.parent-agent-id` label. The coordinator line.
5. The agent has that label. The worker line.

Paseo sets `paseo.parent-agent-id` on a child when it creates it ([intent.ts line 59](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/agent/create-agent/intent.ts#L59)), and detaching the child removes it ([agent-manager.ts line 1082](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/agent/agent-manager.ts#L1082)).

The exact text, with `<abs>` replaced by the absolute path of the installed plugin:

| Setting value and agent | Line added |
|---|---|
| `principles: "off"`, any agent | none |
| `principles: "on"`, agent with a label in `excludeLabels` | none |
| `principles: "on"`, top-level agent | `Read <abs>/pstack/skills/poteto-mode/SKILL.md before anything else and follow its principles and reply rules. The pstack skills are listed in <abs>/pstack/skill-index.md.` |
| `principles: "on"`, child agent | `Read <abs>/pstack/skills/poteto-mode/worker.md before anything else. The pstack skills are listed in <abs>/pstack/skill-index.md.` |

**Why `off` by default.** Upstream poteto-mode sets `disable-model-invocation: true`, so it runs only when the user asks ([SKILL.md line 4](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/SKILL.md?plain=1#L4)). Installing this plugin alone does not change how your agents work. Turning `principles` on is the user's choice.

**Another plugin that adds its own line.** `excludeLabels` is the supported way. The user lists that plugin's label in `excludeLabels`. Agents with the label then get no line from paseo-pstack, and the other plugin adds its own. Without an entry, both lines appear. Paseo runs `agent.open.before` hooks in plugin-ID order ([ordering](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L782-L790)), so the line of the plugin whose ID sorts first comes first. This order is the documented fallback, not an interface to build on.

**When the line changes.** The hook runs at each open. A settings change reaches an agent at its next open. When a plugin with an `agent.open.before` hook starts, stops or reloads, each open agent reopens before its next prompt ([paseo-plugin skill](https://github.com/getpaseo/paseo/blob/v0.19.3/skills/paseo-plugin/SKILL.md?plain=1#L459)). Removing a line does not remove it from the conversation history ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L436)).

**A child that loses its parent label.** Detaching a child removes `paseo.parent-agent-id` ([agent lifecycle](https://github.com/getpaseo/paseo/blob/v0.19.3/docs/agent-lifecycle.md?plain=1#L151)). Archiving a parent detaches a child that sits in another workspace or is open in a tab ([agent lifecycle](https://github.com/getpaseo/paseo/blob/v0.19.3/docs/agent-lifecycle.md?plain=1#L129-L134)). From its next open, such an agent counts as top-level and gets the coordinator line.

**A child of an excluded agent.** A child does not inherit its parent's labels. It carries only `paseo.parent-agent-id` and `paseo.parent-server-id`, as the P1 provider checks showed on 2026-12-07. A label key in `excludeLabels` therefore keeps the line from the agent that carries it, not from that agent's children. A child of an excluded agent gets the worker line, unless the child itself carries a listed label key.

The diagram's source is [assets/hook-flow.html](assets/hook-flow.html), written by [assets/gen_hook_flow.py](assets/gen_hook_flow.py).

### Later steps

Band 3 of the [detailed diagram](#in-detail) shows them. P2 built the skill index and `/paseo-pstack`, so an agent can find and run any skill. In P3, a top-level agent calls a panel tool or the `swarm` tool. The seat picker fills the seats from `roleModels` and quota, the plugin opens them as child agents, and the caller gets one report. An MCP skills server is not planned; the [roadmap](roadmap.md#not-planned) says why.

## Trust model and limits

- **Pin from upstream only.** GitHub serves a commit that exists only in a fork under the parent repository's name, so a pin that names `cursor/plugins` could still point to text that anyone wrote. The compare check rejects such a pin, because its status is `ahead` or `diverged`, never `behind` or `identical`.
- **No secrets.** The repository holds no app token and no personal access token. The weekly workflow uses only the `GITHUB_TOKEN` that GitHub issues for each run. The repository's default workflow token stays read-only. `ci-port` and `ci-plugin` ask for `contents: read` only, and only the job of `weekly-sync` gets write permissions.
- **Fork PRs.** No workflow uses `pull_request_target`, which runs in the base repository's context with write access ([GitHub: `pull_request_target`](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request_target)). A PR from a fork runs `pull_request`. In a private repository, that run gets a read-only `GITHUB_TOKEN` and no secrets only while two Actions settings stay off: "Send write tokens to workflows from pull requests" and "Send secrets to workflows from pull requests" ([GitHub: forks of private repositories](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository#enabling-workflows-for-forks-of-private-repositories)). On 2026-12-07 the repository's fork PR settings endpoint answered `send_write_tokens_to_workflows: false` and `send_secrets_and_variables: false`, and also `run_workflows_from_fork_pull_requests: false`. Keep both settings off.
- **Providers that may not get the line.** Paseo states: "The ACP adapter does not send system instructions to its providers. Plugin providers receive the composed prompt, but must apply it themselves." ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L436)). Paseo runs Antigravity over ACP with `agy acp` ([Antigravity](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/supported-providers/antigravity.md)), through its `antigravity-provider` plugin provider. That provider passes the composed prompt to `agy` only when `agy` reports the capability `antigravity.systemPrompt.append` ([provider.ts lines 53 to 60](https://github.com/getpaseo/paseo/blob/v0.19.3/plugins/antigravity-provider/server/provider.ts#L53-L60)). Codex needs version 0.121.0 or newer for instruction updates ([hooks](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/hooks.md?plain=1#L438)). On 2026-12-07, P1 opened real agents on all three providers with Paseo 0.19.1. A top-level agent got the coordinator line, a child got the worker line, and an agent with an excluded label key got no line ([roadmap](roadmap.md#proven-in-p1)). Claude Code and Antigravity children read `worker.md` and then one principle leaf, and `principles: off` gave their next agent no line. On Codex, two checks are **to be proven in P1**: a child that reads a principle leaf, and the `off` check. Both runs stopped on the Codex usage limit. A provider that does not get the line is a documented limit, not a P1 failure.
- **Paseo's own helper agents get the coordinator line.** Paseo opens short-lived agents of its own, marked `internal`: the branch name generator, and the commit message and PR text generators ([worktree-branch-name-generator.ts line 131](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/worktree-branch-name-generator.ts#L131), [git-metadata-generator.ts line 228](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/session/checkout/git-metadata-generator.ts#L228)). It runs `agent.open.before` for them with the purpose `interactive` ([agent-manager.ts lines 8226 to 8250](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/agent/agent-manager.ts#L8226-L8250)). The hook's request has no `internal` field ([plugins/lifecycle/index.ts lines 111 to 131](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/lifecycle/index.ts#L111-L131)), and these agents carry no labels. `excludeLabels` cannot reach them, so with `principles` on they get the coordinator line. The plugin does not skip them on a guess, such as their title. This is read from the source. No run has checked it yet.
- **Skill text is instructions.** An agent follows what a skill file says. A change to a ported skill changes what agents do on every machine that installs the plugin. That is why a tool builds the port from a pinned commit, why CI checks it byte for byte, why the review rule needs a reviewer from another model family, and why the two files every agent reads first are code owner paths.
- **The plugin is trusted code.** Like every Paseo plugin, its server code runs with your user's access ([CLI reference](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L3771)). The plugin code is a code owner path for that reason. Read it before you install it.
- **No enforcement while private.** See the [review rule](#review-rule).

## Configuration

### Settings reference

| Setting | Type | Default | Step | Effect |
|---|---|---|---|---|
| `principles` | `"off"` or `"on"` | `"off"` | P1 | `"on"` adds the coordinator line or the worker line, each with the skill index path, to each agent that opens. `"off"` adds nothing. |
| `excludeLabels` | list of label keys | `[]` | P1 | An agent that carries a label with one of these keys, whatever its value, gets no line from this plugin. |
| `panelLabels` | list of label keys | `[]` | P3, planned | Which top-level agents get the panel tools and the `swarm` tool. Empty means every top-level agent. Child agents never get them. |
| `roleModels` | map from each pstack role to a list of provider and model entries | pstack's defaults | P3, planned | The models of each pstack role, such as `arena runners` or `swarm workers`. Replaces the Cursor rule file that `setup-pstack` writes. |

### Setting values

- **The settings screen.** In the Paseo app, open Settings, Plugins, then the paseo-pstack row. The Principles section has a menu for `principles` and a field for `excludeLabels`. Type the label keys separated by commas, then press Save. A change to `principles` saves at once.
- **The settings file, for a host without the app.** Paseo has no `paseo plugin` command that sets a plugin's settings ([CLI reference](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L3719-L3740)). Paseo keeps each settings document as JSON at `<paseo home>/plugin-settings/<plugin id>/<settings id>.json`. The folder comes from [bootstrap.ts line 727](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/bootstrap.ts#L727), the `<plugin id>` part from [runtime.ts line 1306](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/runtime.ts#L1306), and the file name from the [settings store, line 95](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/settings/index.ts#L95). The file holds an object with `version` and `values` ([line 8](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/settings/index.ts#L8)). The default Paseo home is `~/.paseo` ([configuration](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/configuration.md?plain=1#L15)).

The settings ID is `settings`. A host turns the principles on with this file at `~/.paseo/plugin-settings/paseo-pstack/settings.json`:

```json
{"version": 1, "values": {"principles": "on", "excludeLabels": []}}
```

The store reads the file on each read. On a scratch daemon, a file written by hand showed on the settings screen at once, with no plugin reload. The hook reads through the same store, so it sees the file at the next agent open. Removing the plugin deletes its settings, and reinstalling starts from the defaults ([settings](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L2033-L2034)).

### Install

```bash
paseo plugin add git:<owner>/paseo-pstack
```

While the repository is private, the daemon's host needs git access to it ([publishing](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/publishing.md?plain=1#L266-L268)). `requirements.paseo` in the manifest is `>=0.17.0`, the lowest Paseo version that has every API the plugin uses. The constraint is `appendSystemPrompt` in the `agent.open.before` request. The change that added it, [#9781](https://github.com/getpaseo/paseo/pull/9781), is first in the tag `v0.17.0`. The [changelog](https://github.com/getpaseo/paseo/blob/v0.19.3/CHANGELOG.md?plain=1#L490) lists it under 0.17.1, because 0.17.0 went to npm with no GitHub release. The settings document and the settings components are older. CI typechecks the plugin against `@getpaseo/plugin` at the version in `requirements.paseo` with `test/sdk-floor.sh`. The check fails at 0.16.2.
