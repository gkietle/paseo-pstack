# Architecture

This page describes the design of paseo-pstack: the parts, the sync flow, the install, the skill index and `/paseo-pstack`, the role models and their fallback lists, the agent profiles, the Codex tool grants, the trust model and the settings. All of them are built. The [glossary](glossary.md) defines the terms.

Facts about Paseo link to the tag `v0.19.3` of [getpaseo/paseo](https://github.com/getpaseo/paseo/tree/v0.19.3). Facts about pstack link to the pinned commit [`aa9d1df`](https://github.com/cursor/plugins/tree/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack) of `cursor/plugins`. A design point that a real run must still confirm is marked **to be proven in P1**, or in the step that builds it. The roadmap lists each one under [platform checks](roadmap.md#platform-checks).

## Overview

![Overview: upstream pstack at a pinned commit; this repository with the rules file, the Paseo adapter, the sync tool, the port folder, CI and the weekly sync; and the Paseo daemon with the plugin's settings page, the installer, ~/.agents/skills, the agent profiles, the Codex grant hook and /paseo-pstack](assets/overview.png)

The sync tool builds the port folder `pstack/` from upstream pstack at a pinned commit, the rules file and the Paseo adapter. CI rebuilds that folder on every PR and fails if one byte differs. You install the repository as a Paseo plugin from git. The plugin then changes nothing until you press **Install** on its settings page. Install builds upstream pstack with the same sync tool and puts one folder per skill in `~/.agents/skills`. Codex reads that folder itself, and Skillsly links each new folder into the other providers. No prompt line names pstack. An agent runs a skill when you name it, with `/paseo-pstack`, or with its provider's own skill command.

The source of this diagram is [assets/overview.html](assets/overview.html), written by [assets/gen_overview.py](assets/gen_overview.py).

## In detail

![In detail: band 1 is the port, with upstream pstack, the rules file, the Paseo adapter, the sync tool, the port folder, CI, the weekly sync and the code owner paths; band 2 is the plugin at run time, with install from git, the settings page, the installer, ~/.agents/skills with Skillsly, the agent profiles, the role models file, the Codex grant hook and the providers; band 3 holds the skill index and /paseo-pstack, built in P2, and roleModels with its file, built in P3](assets/detailed.png)

Band 1 is the repository. Band 2 is the plugin on your machine, as V2 changed it. Band 3 holds what P2 and P3 built. The [HTML version](assets/detailed.html) stays sharp at any zoom.

## Why Paseo

pstack is written for Cursor, and a generated copy of it installs in Claude Code ([pstack README line 32](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/README.md?plain=1#L32)). Paseo runs agents of many providers from one daemon, and its agent tools let an agent of one provider open a child on another. One copy of the skills in `~/.agents/skills` can then serve Claude Code, Codex and Antigravity agents, and a pstack panel can mix their models.

| Paseo provides | paseo-pstack uses it for |
|---|---|
| One daemon that runs Claude Code, Codex, Antigravity and other providers ([supported providers](https://github.com/getpaseo/paseo/tree/v0.19.3/public-docs/supported-providers)) | Children on any provider, from one copy of the skills |
| The `agent.create.before` hook, which can change an agent's create request before Paseo creates the agent | The Codex tool grants |
| Settings documents that server code registers and reads, and settings screens in the apps ([settings](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L1900-L1985)) | `roleModels` and `childMode`, and the page that installs the skills |
| Paseo's config API in a plugin's RPC handler, `config.get` and `config.patch` | The Agent profiles `poteto-agent` and `comment-sicko` |
| Install from a git repository ([publishing](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/publishing.md?plain=1#L239-L268)) | Installing this repository with no registry listing |
| Slash commands in the Paseo apps ([slash commands](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L2637)) | `/paseo-pstack`, built in P2 |
| The agent tools `create_agent`, `send_agent_prompt` and `get_agent_activity`, which Paseo gives its agents ([MCP tools](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/mcp.md?plain=1#L98-L106)) | The children that `arena`, `interrogate` and `swarm` open, as the adapter maps `Task` |

Paseo plugins are trusted code. Their server code runs unsandboxed with the access of the user who runs the daemon ([CLI reference](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L3771)). The [trust model](#trust-model-and-limits) says what that means here.

## Components

| Component | Step | Job |
|---|---|---|
| Pin file | P1, built | `pstack.pin` holds one upstream commit, and nothing else. The port in this repository is built at that commit, and CI checked it there. The commit must be reachable from upstream `main`. The weekly sync moves it, and Update does not follow it. |
| Rules file | P1, built | `sync/rules.toml` lists the substitutions the port needs, and since P2 the Cursor names it accepts in files that are not Markdown. Each rule must match; one that matches nothing fails the run. |
| Paseo adapter | P1, built | `pstack/skills/pstack/docs/harness/paseo.md`, written by hand. It maps the Cursor names in the skills to their Paseo forms. It also holds the rules for opening a child, which the role models file repeats. |
| Sync tool | P1, built | `sync/pstack_sync.py` builds `pstack/` from upstream at the pin and the rules file. It fails unless the pin is reachable from upstream `main`. `check` rebuilds the folder in a temporary folder and compares byte for byte. Install runs the same tool to build the commit it installs. |
| Port folder | P1, built | `pstack/skills/`, one folder per upstream skill plus the support skill `pstack`, in the layout that Install copies into `~/.agents/skills`. |
| Port link check | P1, built | `sync/pstack_sync.py lint` checks that every relative link in `pstack/`, and every principle path in the ported `worker.md`, names a file that exists. It also checks the adapter lines and rows. Since P2 it also fails on each leftover Cursor name that has no cover, and names the file, the line and the name. |
| CI | P1, built | `ci-port` checks that the pin is reachable from upstream `main`, then runs the sync tool's tests, `check` and the port link check on every PR. `ci-plugin` runs the plugin's typecheck, its tests and the typecheck against the lowest Paseo SDK version the manifest allows. `ci-commits` fails a PR when one of its own commits has an author or committer email that is not a GitHub noreply address. |
| Weekly sync workflow | P1, built | `weekly-sync` runs `sync/weekly_sync.sh`. It opens a sync PR when upstream `pstack/` moved, then starts CI on its branch. |
| Installer | V2, built | `server/install/`. The `install-skills` call builds upstream at one commit, backs up what it will replace, and installs the build in `~/.agents/skills`. Only the settings page calls it. |
| Codex tool grants | V2, built | An `agent.create.before` hook in `index.server.ts`, with `server/codex-tool-policy.ts`. It approves Paseo's tools for each Codex agent. |
| Settings | P1, built | One settings document, registered with `server.registerSettings`. It holds `roleModels`, from P3, and `childMode`. |
| Settings page | P1, built | `index.client.tsx` registers one screen, `client/settings-screen.tsx`, with `client.addSettingsScreen`. P3 added its Role models section, and V2 its pstack skills section. |
| `apply-settings` | V2, built | `server/apply-settings.ts` writes the Agent profiles with `server/profiles.ts`, then the role models file. The settings page calls it after each save, each reset and each install that succeeds. |
| Skill index | P2, built | `pstack/skills/pstack/skill-index.md`, which the sync tool writes on every build from the ported skill folders. |
| `/paseo-pstack` | P2, built | A slash command in the Paseo apps. The plugin's server tells the current agent to read and follow one skill that the plugin installed. |
| Role models | P3, built | `shared/role-models.ts` holds the roles, pstack's defaults, the parser of `roleModels` and the resolution of each role to its seats and their fallbacks. `shared/model-families.ts` holds the model family table. `shared/marks.ts` marks an entry from what the host shows. |
| Role models file | P3, built | `<paseo home>/plugin-data/paseo-pstack/role-models.md`. `apply-settings` writes it from `roleModels`, `childMode` and the host's providers and profiles, with `server/role-models-file.ts` and `server/availability.ts`. It holds each seat's entries with their marks, and the rules a coordinator follows to open children and to fall back. The adapter's Models row names it. |

### Port folder, adapter and rules

The port follows upstream's own adapter pattern. Upstream ships [`docs/harness/claude-code.md`](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/docs/harness/claude-code.md), which maps each Cursor name to its Claude Code form. Upstream's generator, [`scripts/generate-pstack-harness-trees.mjs`](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/scripts/generate-pstack-harness-trees.mjs), finds the skills that use a Cursor name with a table of terms, and adds a line that points each one to that adapter. paseo-pstack adds [`docs/harness/paseo.md`](../pstack/skills/pstack/docs/harness/paseo.md) beside it. The adapter maps `Task`, `generalPurpose`, `.cursor/rules`, `/pstack:<skill>` and every other term in the sync tool's table to its Paseo form, mostly Paseo's agent tools such as `create_agent`.

- **Layout.** `pstack/` holds only `skills/`, in the layout that Install copies one to one into `~/.agents/skills`. Each upstream skill keeps its folder, `skills/<name>/`. Every other upstream file moves into the support skill `skills/pstack/`, at its upstream path, so upstream's `docs/harness/claude-code.md` is `skills/pstack/docs/harness/claude-code.md`. The build rewrites each relative link to the new place of its target. For example, upstream `poteto-help/SKILL.md` links `../../docs/guide/01-setup.md` ([poteto-help lines 42 to 46](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-help/SKILL.md?plain=1#L42-L46)), and the port links `../pstack/docs/guide/01-setup.md`. A link to a path that the port leaves out points at upstream's copy at the pin. The build writes a `SKILL.md` for the support skill, marked user only, that links the adapter and the skill index. This project's design docs stay in `docs/`, apart from the port.
- **What the port keeps.** Every upstream file except the two plugin manifests and `automations/`. The manifests are the `.cursor-plugin/` folder, which is Cursor's manifest, and [`plugin.json`](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/plugin.json), which follows the `agent-plugins.org` schema. Paseo reads this repository's own `paseo-plugin.json`, and the two manifests carry upstream's name and version. `automations/` holds the Cursor Automations packs, which Paseo does not run. A pack holds `SKILL.md` files of its own, and Codex would list each one as a skill. The guide links `agents/`, and `poteto-help` links the pstack README, so the support skill keeps those, with the guide, `assets/` and upstream's `.gitignore`. At the pin, the port has 692 files: upstream's 643, minus the two manifests and the 12 files of `automations/`, plus the adapter, the [skill index](#skill-index-and-paseo-pstack), the support skill's `SKILL.md` and 60 `agents/openai.yaml` files. `git ls-files pstack | wc -l` counts them. The port link check fails on a link that no longer resolves.
- **Checks on the layout.** The build fails when upstream adds a `SKILL.md` below the top folder of a skill, because Codex would list it as a skill of its own. It fails when a skill's `name` differs from its folder name, because Skillsly turns a skill on or off by its name. It also fails when upstream adds a folder `skills/pstack/`, or a file at a path that the build writes.
- **Codex's switch.** Codex does not read `disable-model-invocation`. For each skill that sets it to `true`, the build writes `agents/openai.yaml` with `allow_implicit_invocation: false`, so Codex too starts the skill only when the user asks.
- **Rules.** [`sync/rules.toml`](../sync/rules.toml), 84 lines, holds three kinds of rule and nothing else. `[adapter_line]` is the line `In Paseo, read [the Paseo adapter]({adapter}) once per session before you follow this file. It maps the Cursor names in pstack to Paseo.`, where the sync tool puts the adapter's path relative to each file in place of `{adapter}`. The sync tool adds it to each ported Markdown file that uses a term from its table: after the first H1, else after the front matter, else at the top. It finds those files on each run, as upstream's generator does, so a new upstream use of a term needs no rule change. At the pin, 55 files get the line, the skill index among them. `[[replace]]` adds the principle index to `worker.md`. It is a literal substitution whose text must occur exactly once. Upstream `poteto-mode/worker.md` is 11 lines and names no principle ([worker.md](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/poteto-mode/worker.md)). The ported [`worker.md`](../pstack/skills/poteto-mode/worker.md) points to the Principles section of `SKILL.md` and names each of the 24 principle leaves by a path relative to its own folder, so an agent told the absolute path of `worker.md` can open each leaf. No other upstream text changes. `[[allow]]` accepts one Cursor term in one ported file that is not Markdown, with a reason, as the lint bullet below says. At the pin there are 6, for four watch-pr TypeScript files and two terms in `worktree-audit.sh`.
- **Pin on upstream `main`.** The sync tool and CI fail unless the pin is reachable from upstream `main`. The sync tool calls GitHub's public compare endpoint `https://api.github.com/repos/cursor/plugins/compare/main...<pin>` itself, with no login, and only the status `behind` or `identical` passes ([GitHub: compare two commits](https://docs.github.com/en/rest/commits/commits#compare-two-commits)). It sends `GITHUB_TOKEN` when the variable is set, for the higher rate limit. On 2026-12-07 the current pin gave `behind`, and a commit from a fork of `cursor/plugins` gave `ahead` and failed. The [trust model](#trust-model-and-limits) says why.
- **Sync tool.** [`sync/pstack_sync.py`](../sync/pstack_sync.py) is the only writer of `pstack/`, except for the adapter, which a person writes. Nobody edits a ported file by hand. It reads upstream with a partial `git clone` of `cursor/plugins` at the pin, never from a local plugin cache. A rule that no longer matches upstream fails the run with exit code 2, so an upstream change cannot drop a rule without notice. A pin that fails the compare exits with 3.
- **Check.** `python3 sync/pstack_sync.py check` builds `pstack/` again in a temporary folder and compares it with the committed folder, adapter included. One byte of difference, a missing or extra file, or a changed executable bit fails it.
- **Lint.** `python3 sync/pstack_sync.py lint` reads the committed folder. It fails when a relative link names no file in the port, and when `worker.md` misses a principle leaf or names one that does not exist. It also fails on each use of a term from the sync tool's table that has no cover, with one line per use: `FAIL <file>:<line>: <term>: <reason>`. It reads every ported file except the two adapters: the Paseo adapter and upstream's `skills/pstack/docs/harness/claude-code.md`, named one by one in the sync tool. Any other file under `skills/pstack/docs/harness/`, an adapter upstream adds later among them, gets the adapter line and the lint. In a Markdown file, a use is covered when the file has the adapter line and an adapter row maps the term's key. A row maps a key by the text of its Cursor cell. A `.cursor` path there gets its key from `path_keys()`, by the rules below. Any other term gets its key when its own pattern matches the cell. The exception is `Run another pstack skill`, the key for another skill by name. A row maps it only when its Cursor cell starts with those words. A skill named in the cell does not map it. Headings, intro text and the Paseo column do not count, and a row for `.cursor/rules` does not map `.cursor/rule`. A file that is not Markdown cannot carry the adapter line, so each use there needs an `[[allow]]` for that term in that file. An `[[allow]]` that matches nothing fails the lint, and one that names a Markdown file is a rule error. A `[[replace]]` rule that rewrites the term away also covers a use, because the lint reads the port after the rules ran. The [term list](#leftover-cursor-terms) gives each term and its row.
  The lint reads each line alone and finds `.cursor` paths by these rules. The tests hold a fixture on each side of each rule.
  - A path starts at `.cursor` or `~/.cursor` with no letter, digit or `-` before it. Right after `.cursor`, a letter, a digit, `_`, `-`, or a `.` followed by one of those makes another name and no path, such as `.cursor-plugin` or `.cursor.sh`. Any other character ends the name, so `~/.cursor.` at the end of a sentence is the path `~/.cursor`.
  - A code span runs from a run of backticks to the next run of the same length on the same line. A backtick with no partner on its line is plain text. As CommonMark does, the lint drops one space from each side of a span whose text starts and ends with a space and is not all spaces. `` ` .cursor/rules ` `` is keyed `.cursor/rules`, and `` `.cursor/rules ` ``, with a space on one side only, is keyed `.cursor/rules `. Inside a code span, a segment runs to the next `/` or to the end of the span, spaces included, and the lint reads no Markdown there. `` `.cursor/rules archive/file.md` `` is keyed `.cursor/rules archive`.
  - Outside code spans, a segment runs to the next `/`, space, tab or `](`. A path in link text ends with the link text, so `[.cursor/rules](../../README.md)` is keyed `.cursor/rules`. A path in a link target ends with the target. Fenced code blocks, tables, emphasis and HTML follow this rule.
  - A segment followed by `/` keeps every character, so `.cursor/rules(local)/x` is keyed `.cursor/rules(local)`. Outside a code span, the last segment of a path drops its trailing run of `` . , ; : ! ? ) ] } > " ' * _ ` | ``, so a path can end a sentence or sit inside brackets, quotes or emphasis. Inside a code span it drops nothing, so `` `.cursor/rules_` `` is keyed `.cursor/rules_` and `` `.cursor/rules.` `` is keyed `.cursor/rules.`. Any other last character stays, so `.cursor/rules+` is keyed `.cursor/rules+`. An empty segment gives the bare key: `.cursor/` is keyed `.cursor`, and `~/.cursor/` is keyed `~/.cursor`. With a segment, the key drops `~/`: `~/.cursor/skills/x` is keyed `.cursor/skills`.
  - Text these rules do not foresee gets the key the rules give. No adapter row names such a key, so the lint fails on it. Three reads pass when they should fail, and the tests pin each. Outside a code span a space ends the path, so `.cursor/rules archive/x` is keyed `.cursor/rules`. `.cursor+x` is keyed `.cursor`. Outside a code span, the last segment drops a trailing `_`, because it closes emphasis in `_.cursor/rules_`. A plain `.cursor/rules_` is then keyed `.cursor/rules` too. A sync PR that brings such text needs a `[[replace]]` rule for it.

The sync tool needs Python 3.11 or newer, for `tomllib`, and `git`. It uses the Python standard library only. `ubuntu-latest` runners have both.

At the pin, `pstack/skills/` holds the 60 upstream skills, 24 of them principles, and the support skill. A coordinator in poteto-mode reads `pstack/skills/poteto-mode/SKILL.md` first, and each of its workers reads `pstack/skills/poteto-mode/worker.md` first, so both are code owner paths.

### Install and Update

The plugin writes nothing when it loads or when an agent opens. Only the **Install** or **Update** button on the settings page writes skills, through the plugin's `install-skills` call ([server/install/run.ts](../server/install/run.ts)).

The pstack skills section of the page shows three commits. The newest upstream commit is the newest commit on `cursor/plugins` `main` that touches `pstack/`. The reviewed commit is the one in `pstack.pin` in the installed plugin folder, which this repository reviewed and CI checked. The installed commit is the one that the last run installed. **Refresh** reads the three commits again. The main button installs the newest upstream commit. It reads **Install** before the first run, **Reinstall** when that commit is the installed one, and **Update** otherwise. When the reviewed commit differs from the newest one, or the newest one could not be read, a second button installs the reviewed commit. Its label is the same word and `reviewed`, such as **Update reviewed** ([client/status-text.ts](../client/status-text.ts)). A run takes these steps:

1. The plugin finds its installed folder. That is the enabled entry in Paseo's `config.json` whose manifest has the id `paseo-pstack` and that holds `pstack.pin`, the sync tool, the rules file and the adapter ([server/port-root.ts](../server/port-root.ts)). With no such folder, or more than one, the run stops here. The plugin fetches upstream `pstack/` at the chosen commit and builds the port with the sync tool, the rules file and the adapter from that folder ([server/upstream.ts](../server/upstream.ts)). The build needs Python 3.11 or newer, `git` and network access to GitHub. A failed build ends the run before it takes the lock, so `~/.agents` stays as it was.
2. It takes the lock, so only one run writes at a time, across every daemon of the user.
3. It reads its state and the disk, and works out how to finish the moves that a stopped run left.
4. It decides each skill by the table below.
5. It copies each folder that it will replace or remove, and the state it started from, into a new backup folder with a `manifest.json`. A run that changes nothing under `~/.agents` writes no backup.
6. It stages each new folder in `~/.agents/.paseo-pstack-staging/`. The state records every move before the first rename, so the next run can tell from the disk how far a stopped run got. Then it swaps one skill at a time: `pstack` first, because every other skill links into it, then the rest in name order. A swap is two renames on one file system. The old folder moves into staging, then the new folder moves into place.
7. It writes the state and releases the lock. The settings page then runs `apply-settings`.

A run at the installed commit is allowed. It puts the build back over local edits, after the backup.

Another program can change a skill's path while a run works ([server/install/run.ts](../server/install/run.ts)). So right before a skill's swap, the run checks the path and `.skill-lock.json` again. Right after it moves the old folder aside, it checks that the folder carries the plugin's marker. A folder that is not the plugin's goes back at once and is never deleted, and the skill counts as a clash. The run checks `pstack` before the first swap even when `pstack` has no move. When another program took `pstack`, no other skill moves. The run records what it found, keeps the backup, removes what it staged and fails.

Each rename is atomic. A swap is not, and the set of skills is not one atomic step. When the rename into place fails, the same run moves the old folder back and fails. That skill and the skills after it stay as they were, and the skills before it are as the build has them. A crash between a skill's two renames leaves its move in the state and its old folder in staging, and the next run moves the old folder back before it plans.

One window is left. Node has no `RENAME_NOREPLACE`, so the run checks with `lstat` that the destination is free, then renames. On Linux a rename replaces an empty folder, so an empty folder that another program makes between the two calls is replaced. A folder with files in it, or a file, makes the rename fail, and the run reports that skill as a clash.

| Action | When |
|---|---|
| `added` | No folder has the name, the plugin never installed one, and `~/.agents/.skill-lock.json` does not list the name. |
| `updated` | The plugin installed the folder, its marker still holds the plugin's token, and its files differ from the build. Local edits are overwritten, and the backup keeps them. |
| `unchanged` | As for `updated`, but the files match the build. |
| `kept-deleted` | The plugin installed the folder, and someone deleted it. It stays deleted. |
| `clash` | A folder with the name exists that the plugin did not install, its marker holds another token, or `.skill-lock.json` lists the name. The plugin leaves it alone. |
| `removed` | The plugin installed the folder, and the build no longer has the skill. |

| Path | What it holds |
|---|---|
| `~/.agents/skills/<name>/` | One skill. Its marker file `.paseo-pstack-install` holds the plugin ID and the folder's install token. An update keeps the token. |
| `~/.agents/.paseo-pstack-staging/` | The folders of a run before and after their rename, and the marker `.paseo-pstack-folder`. The next run removes what a stopped run left. |
| `~/.local/state/paseo-pstack/` | `state.json`, with the installed commit and each skill's token and hash, the `lock` file, and the marker `.paseo-pstack-folder`. It sits under the home folder and outside `~/.agents`, so every daemon of the user shares it, whatever its `PASEO_HOME`. |
| `<paseo home>/plugin-data/paseo-pstack/backups/` | One folder per run, with the copies, the install state that the run started from and a `manifest.json`. The run writes the manifest with its plan before its first write under `~/.agents`, and again at the end with what it did. The manifest lists the original path of each copy, each folder that the run put in place with the token in its marker, and in `restore` the steps that undo the run by hand. Those steps delete a folder only when its marker holds the listed token, and copy a folder back only onto a free path. |

The plugin never writes `~/.agents/.skill-lock.json`, a provider's own skill folder, or Skillsly's state. Skillsly links each new folder in `~/.agents/skills` into each provider's skill folder, and it owns the switch that turns a skill on or off. Codex reads `~/.agents/skills` itself. Without Skillsly, Claude Code does not see the pstack skills. That is a known limit.

The lock is a file that a run creates whole through a hard link. A lock whose process on this host is gone is stale, and the next run breaks it. A lock that another host wrote, or that does not parse, is never broken, and the page names the file to remove by hand ([server/install/lock.ts](../server/install/lock.ts)).

### Codex tool grants

Codex asks a person before each call to an MCP tool unless its config approves that tool, and a child gets no approval from its parent. A Codex agent would then stop at a prompt on each `create_agent` call. The plugin registers one `agent.create.before` hook, which Paseo calls before it creates an agent ([index.server.ts lines 82 to 96](../index.server.ts#L82-L96)). For an agent on the provider `codex`, or on a custom provider whose `extends` leads to `codex`, the hook adds to the request's `toolPolicy.preapproved` one grant for each of Paseo's 68 tools on the `paseo` MCP server. It keeps the grants that the request already has ([server/codex-tool-policy.ts](../server/codex-tool-policy.ts)).

- The list holds the tools of Paseo 0.21.3. A grant for a tool that the session lacks changes nothing. A tool that another plugin adds to the `paseo` server gets no grant.
- A request that sets `toolPolicy.unmatched: "deny"` chose its whole allowlist, so the hook leaves it as it is. A child of such an agent still gets the grants, because Paseo runs the hook before the child inherits the deny.
- An agent on any other provider stays as its request says.
- When the hook fails, it returns no change and logs one line with fixed words, so Paseo creates the agent without the grants.

### Agent profiles

pstack's skills open a delegate as `poteto-agent` and a comment review as `comment-sicko`. `apply-settings` writes two Agent profiles with those ids into Paseo's `config.json`, through `paseo.config.patch` ([server/profiles.ts](../server/profiles.ts)). The plugin writes each `~` below as the absolute home folder.

| Profile | Model | Mode | System prompt |
|---|---|---|---|
| `poteto-agent` | `claude/claude-opus-5-5`, thinking `xhigh` | With `childMode` `no-wider`, Claude Code's moderate mode, `acceptEdits`. With `full-access`, the mode that Paseo marks `isUnattended`. | `Read ~/.agents/skills/pstack/agents/poteto-agent.md and follow it as your instructions. The poteto-mode skill is ~/.agents/skills/poteto-mode/SKILL.md.` |
| `comment-sicko` | `claude/claude-opus-5-5`, thinking `high` | Claude Code's planning mode, `plan`, with either value | `Read ~/.agents/skills/pstack/agents/comment-sicko.md and follow it as your instructions.` |

- The plugin writes a profile only when it owns every skill folder that the profile's system prompt reads: `pstack` and `poteto-mode` for `poteto-agent`, and `pstack` for `comment-sicko`. When it does not, the reason is `skills-missing` if the folder is not in `~/.agents/skills`, and `skills-clash` if the folder is there and the plugin does not own it. A profile that the plugin wrote earlier is then removed, so no profile names a missing folder or someone else's.
- When Claude Code has no mode of the kind that a profile runs in, the plugin does not write the profile, with the reason `no-mode`. It removes a profile that it wrote earlier when that kind is narrower than unattended, which is `poteto-agent` under `no-wider` and `comment-sicko` always, because the stored mode could be wider than `childMode` now allows. Under `full-access`, any stored mode of `poteto-agent` is allowed, so it stays.
- The first line of each profile's `notes` is `Written by the paseo-pstack plugin from its settings page.` The plugin replaces only a profile with that line. A profile with the same id and no such line is the user's own, so the plugin keeps it, and the page says why it wrote nothing. Delete the line to keep a profile from later saves.
- `config.patch` replaces the whole profile list, so the plugin runs one `apply-settings` call at a time ([index.server.ts lines 71 to 80](../index.server.ts#L71-L80)). It patches nothing when both profiles are current.
- A lead uses one of these profiles only when the first line of its `notes` is that line, the agent file that its `systemPrompt` names exists, and each skill folder that the agent reads holds the plugin's install marker file, `.paseo-pstack-install`. Otherwise the lead opens the child with `create_agent`. When each of those folders holds the marker file, the brief starts with `Read ~/.agents/skills/pstack/agents/<name>.md and follow it as your instructions.` When one lacks it, the brief is the skill's brief alone, with no agent file, and the lead says so ([`AGENT_PROFILES_RULE`](../server/role-models-file.ts)). The adapter's Subagent fields table gives the rule.

### Settings and the settings page

The server registers one settings document with `server.registerSettings`: ID `settings`, scope `host`, version 1, defined in `shared/settings.ts`. It holds `roleModels` and `childMode`, each with a default. A document from before V2 can still hold `principles`, `excludeLabels` or `coordinatorLabels`. The parse drops them, so the document still loads. `index.client.tsx` registers one settings screen, with the id `pstack`, through `client.addSettingsScreen`. Paseo shows it when you open the plugin's row under Settings, Plugins ([settings screens](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L1900-L1908)). It has four sections:

- **pstack skills.** The newest upstream commit, the reviewed commit, the installed commit, **Refresh**, the **Install**, **Update** or **Reinstall** button, and the button for the reviewed commit when it differs, as [Install and Update](#install-and-update) says. After a run, it lists the skills by action, the backup path and any warnings.
- **Role models.** The editor that [The settings screen](#the-settings-screen) describes.
- **Child agents.** The **Child agent mode** menu, which sets `childMode`. A change saves at once.
- **Written by this page.** The path of the role models file, and the state of each Agent profile, with the reason when the plugin did not write it or removed it.

Each save or reset of the settings, and each install that succeeds, runs `apply-settings` ([client/apply-after-write.ts](../client/apply-after-write.ts)). It writes the profiles first, so the role models file marks a `profile:` entry for a written profile as available, and for a removed one as `profile missing`. Then it writes the role models file. When the saved settings cannot be read, it writes the profiles with `childMode` `no-wider` and no role models file ([server/apply-settings.ts](../server/apply-settings.ts)). Only the page runs it. A settings file that you edit by hand reaches the role models file and the profiles at the next save, reset or install on the page. The [configuration](#configuration) section lists every setting.

### Skill index and `/paseo-pstack`

**Skill index.** `build()` writes `pstack/skills/pstack/skill-index.md` from the folders under `pstack/skills/` that hold a `SKILL.md`, except the support skill. It has one entry per skill, sorted by name: a link to the skill's `SKILL.md`, relative to the index, and the `description` from its front matter, folded to one line. A skill that sets `disable-model-invocation: true` is marked "user only". The index's opening text keeps upstream's rule for those skills. The agent starts one only when the user asks for it, by name or with `/paseo-pstack`. At the pin, 59 of the 60 skills are user only, all but `setup-pstack`, and the index is 17,051 bytes.

- A new upstream skill folder gets an entry on the next build, and a removed one drops out, with no code or rule change.
- The front matter reader accepts only the forms that the 60 skills at the pin use, and reads each one as PyYAML does. The front matter must open the file with a `---` line and close with one. It must have LF line endings, no tab or other unprintable character, and one `key: value` line per key, with one space after the colon. Each key starts with a letter. PyYAML fails on an impossible date as a key, such as `2026-02-29`, and reads a real date as a date, so the reader accepts neither. `description` is one of three forms: one line in double quotes whose only escape is `\"`; one plain line that starts with a letter, holds a space, and has no `: `, no ` #` and no `:` at its end; or a `>-` block whose lines all share one indentation, with no blank line. `disable-model-invocation` is `true` or absent. Any other key holds one plain word or a flow list of double-quoted strings, and the index does not read it. Anything else fails `build` and `check` with the message `<file>:<line>: front matter: <cause>`. The cause names the form, such as a byte order mark, a CRLF line ending, a comment line, a blank line, an unprintable character by its code point, single quotes, a block header other than `>-`, a YAML indicator, `True`, a key that starts with a digit, or a missing description. So a new form upstream shows up as a failed check on the sync PR, with the file and the line that use it, never as a wrong entry or a lost "user only" mark. The tests hold PyYAML's values for each accepted form as literals, and the exact message for each rejected form, so PyYAML is not a dependency.
- The index is a file of the port, so `check` compares it byte for byte. `build()` fails if upstream ships a file at that path, as it does for the adapter. Its descriptions use Cursor names, so it gets the adapter line like any ported file.
- No prompt names the index. The support skill's `SKILL.md` and the adapter name it, at `~/.agents/skills/pstack/skill-index.md` once installed.

**`/paseo-pstack <skill> [args]`.** A slash command in the Paseo apps, registered with `client.addSlashCommand` for the agent context. Paseo does not send a slash command's text to the agent ([slash commands](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L2637-L2669)). The name is `/paseo-pstack`, so it does not clash with a provider's own `/pstack`. The command's client code calls the plugin's `run-skill` RPC with the agent's ID and the text after the command. The server then:

1. Takes the first word as the skill, and the rest, as typed, as the arguments.
2. Reads the skills that the plugin owns: each one it installed that is still in `~/.agents/skills` with its token, and that `.skill-lock.json` does not list.
3. Checks that the skill is one of them and that its `SKILL.md` exists.
4. Sends the agent one message through Paseo's API: `Read ~/.agents/skills/<skill>/SKILL.md and follow it with these arguments: <args>`, or, with no arguments, `Read ~/.agents/skills/<skill>/SKILL.md and follow it.` The message holds the absolute home folder in place of `~` ([server/run-skill.ts](../server/run-skill.ts)).

An empty command, a skill that fails step 3, or a host where the plugin owns no skill sends nothing. The RPC returns an error, which says to use Install when the plugin owns no skill. The client throws it, and Paseo shows it as an error toast ([slash commands line 2665](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L2665)). In Claude Code you can also type `/<skill>`, and in Codex `$<skill>`. The provider then starts the skill itself, with no part for the plugin.

A plugin's RPC handler gets a Paseo API on the plugin's own daemon connection ([plugin-process.ts line 595](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/plugin-process.ts#L595) and [line 968](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/plugin-process.ts#L968)). The server sends with `send` on the agent's handle ([index.ts line 521](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/client/src/index.ts#L521)). The send names no source agent, so Paseo interrupts a running turn, as it does for a message the user types ([daemon-client-core.ts lines 542 to 546](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/client/src/daemon-client-core.ts#L542-L546)). On 2026-12-07 this send reached Claude Code, Codex and Antigravity agents in the web app, so the fallback, a send from the client's `onSubmit`, was not needed. The [roadmap](roadmap.md#proven-in-p2-on-providers) has the evidence. The desktop app is **to be proven in P2**.

### Leftover Cursor terms

The sync tool's term table lists the Cursor-only names that a ported file may use. `build()` adds the adapter line to each Markdown file that uses one, and the lint fails a use with no cover. The key names the term in lint failures and in `[[allow]]` rules. An adapter row maps a key from the text of its Cursor cell. A `.cursor` path there gets its key from `path_keys()`. For the key `Run another pstack skill`, the cell must start with those words. For any other key, the term's pattern must match in the cell.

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
| Model slugs | `claude-<n>`, `claude-<family>-<n>`, `claude-<family>-*` or `claude-<family>-<effort>` with an effort of `low`, `medium`, `high`, `xhigh` or `max`; `gpt-<n>` or `gpt-*`; `grok-<n>` or `grok-*`; `gemini-<n>`; `composer-<n>`; `inherit-parent` | Models. At the pin, `composer-` has no use and no row. |
| `.mdc` files | `.mdc` | Paths: `.cursor/rules/*.mdc`; Models: `pstack-models.mdc` |
| `~/.cursor` and `.cursor/` paths | each path, keyed by its whole first segment, such as `.cursor/rules`, `.cursor/.env` or `.cursor/rules+local`; a bare `~/.cursor` or `.cursor` is its own key | Paths and Cursor-only features, one row per segment |
| `.cursor-plugin`, always-applied rules, transcripts | `.cursor-plugin`, `always-applied rule`, `agent-transcripts` | Paths |
| Cursor Automations | `SendToUser`, `update_state`, `cursor automation` in any case, `cursor.sh/automations`, `cursor.com/automations`, keyed `SendToUser`, `update_state` and `Cursor Automations` | Cursor-only features: skip with the line |
| Bugbot, cloud agents, the built-in PR tool | the names, keyed `Bugbot`, `cloud agents` and `built-in PR tool` | Cursor-only features, one row each |

A path's key comes from the text it matched, so a new `.cursor/` path needs a new adapter row. At the pin, the paths in use are `.cursor/rules`, `.cursor/skills`, `.cursor/plugins`, `.cursor/projects`, `.cursor/automations`, `.cursor/benny`, `.cursor/settings.json` and `.cursor/worktrees`. P2 added rows for the last four, and for the bare `.cursor` directory that a Benny setup step creates. The lint then gave the adapter line to `skills/poteto-mode/playbooks/worktree-cleanup.md`, and to 7 files of the Benny automation pack, which V2 left out of the port.

### Role models

Upstream `setup-pstack` writes `~/.cursor/rules/pstack-models.mdc`, one line per role, and the skills read the models there ([setup-pstack lines 46 to 68](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/setup-pstack/SKILL.md?plain=1#L46-L68)). In Paseo, the `roleModels` setting holds the same choices, and the plugin writes them to the role models file. The adapter's Models row points agents at that file.

Each role holds an ordered list of entries, not one entry. The coordinator opens the first entry that works and moves down the list when one does not. A default list sits after the own entries of every role.

![Role models: the settings, what apply-settings writes after each save, and how the coordinator walks a seat's entries until one opens](assets/role-fallback.png)

The diagram's source is [assets/role-fallback.html](assets/role-fallback.html), written by [assets/gen_role_fallback.py](assets/gen_role_fallback.py).

**Roles.** The nine roles carry the labels that `poteto-mode` and `setup-pstack` use. They come in three kinds ([shared/role-models.ts lines 4 to 35](../shared/role-models.ts#L4-L35)).

| Kind | Roles | Children |
|---|---|---|
| Single seat | `feature, refactoring`, `bug-fix`, `perf-issue`, `hillclimb`, `judgment and prose`, `swarm workers` | One child. The role's list is the order to try its entries. |
| Judge pool | `arena cross-judge pool` | One child, the judge. The list is the order to try the judges. |
| Panel | `arena runners`, `interrogate reviewers` | One child per seat, and each seat has its own list. |

A seat is one child agent. A fallback is any entry of a seat after its first.

**Entries.** An entry is one of three forms ([shared/role-models.ts lines 60 to 103](../shared/role-models.ts#L60-L103)).

| Form | Stored as | Holds |
|---|---|---|
| Model | `{"provider", "model", "thinking"}` | The provider ID, such as `claude`, `codex` or `antigravity`. The model ID as Paseo lists it, such as `claude-opus-5-5`. The thinking option ID, such as `high`. |
| Profile | `{"profile"}`, with an optional `thinking` | The ID of an agent profile on the host. Without `thinking`, the profile's own level applies. |
| Parent | the string `"inherit-parent"` | The coordinator's own provider and model. |

An object takes exactly its keys. Another key is refused. The four ID rules are these.

| Key | Rule |
|---|---|
| `provider` | Lowercase letters, digits and hyphens |
| `model` | Starts with a letter or digit, and holds only printable ASCII, with no space or comma |
| `thinking` | Lowercase letters, digits and hyphens, starting with a letter |
| `profile` | Letters, digits, hyphens and underscores, starting with a letter or digit |

For a model entry, a coordinator passes `<provider>/<model>` as `create_agent`'s `provider` and the thinking level as `settings.thinkingOptionId`. For a profile entry, it reads the profile with `list_profiles` and copies what that tool tells a caller to copy. A thinking level in the entry takes the place of the profile's ([`PROFILE_LINE`](../server/role-models-file.ts#L98)).

**Lists.** The stored form depends on the role's kind.

- A single-seat role and the judge pool hold a list of entries.
- A panel holds a list of seats. A seat is a bare entry, or a list of entries when it has fallbacks. A bare entry is the form that 0.1 wrote, so a panel with no fallback reads as it did in 0.1. A panel needs at least two seats.
- The key `default` holds the default list, a list of one or more entries of any kind. No role has that name.

**Which list a role uses.** Each seat tries its own entries, then the default list. The default list is the seat's tail ([shared/role-models.ts lines 486 to 510](../shared/role-models.ts#L486-L510)).

| Role | It has its own list | No own list, a default list | Neither |
|---|---|---|---|
| A single-seat role | Its list, then the default list | The default list | pstack's default |
| `arena cross-judge pool` | Its list, then the default list | pstack's pool, then the default list | pstack's pool |
| A panel | Each seat's list, then the default list | pstack's seats, each then the default list | pstack's seats |

**What the plugin leaves out of a tail.** Three rules apply when `apply-settings` writes the role models file and when the settings screen draws a role. They need no state from the host, except where a profile's model decides a family ([shared/role-models.ts lines 440 to 478](../shared/role-models.ts#L440-L478)).

- **W1, a repeat.** A tail entry that equals an earlier entry of the same seat is left out. Two model entries are equal when provider, model and thinking match. Two profile entries are equal when profile and thinking match. The same model at another thinking level is another entry. The seat's own entries stay as written, repeats included.
- **W2, an unknown family in a panel.** A tail entry whose family is unknown is left out of every panel seat's tail. The family of `inherit-parent` is unknown. So is the family of a profile that has no model, and of a profile that is missing. Such an entry could open the model that another seat holds, and no check could see it. When the host read fails, the plugin knows no profile, so it treats every profile as missing and leaves profile entries of the default list out of the panels.
- **W3, `inherit-parent` in the judge pool.** `inherit-parent` is left out of the default list's part of the judge pool, because the pool never uses the coordinator's own model for the judge. An `inherit-parent` that the user wrote in the pool's own list stays, as 0.1 resolved it.

**Defaults.** `roleModels` holds only what the user changed. A role with no key keeps pstack's default, which is `setup-pstack`'s step 5 list mapped to Paseo providers, unless a default list is set and the role is a single-seat role. Paseo has no `-fast` form, so the Opus entries drop it ([shared/role-models.ts lines 131 to 151](../shared/role-models.ts#L131-L151)).

| Role | Default |
|---|---|
| `feature, refactoring`, `bug-fix`, `perf-issue`, `hillclimb`, `judgment and prose` | `claude/claude-opus-5-5 xhigh` |
| `arena runners`, `interrogate reviewers` | Three seats of one entry each: `claude/claude-fable-5-2 high`, `claude/claude-opus-5-5 high`, `antigravity/gemini-4-neon xhigh` |
| `arena cross-judge pool` | `claude/claude-opus-5-5 high`, then `antigravity/gemini-4-neon xhigh` |
| `swarm workers` | `claude/claude-opus-5-5 high` |

**Model family table.** A panel must span two model families. The family comes from the model ID, not the provider, because one provider can serve models of several families. Antigravity also serves `claude-opus-5-5`. `shared/model-families.ts` lists the known IDs in four families, `claude-fable`, `claude`, `gemini` and `gpt`, and gives each family a vendor. The families follow `arena`'s prefix rule, where Fable is its own family ([arena line 17](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/arena/SKILL.md?plain=1#L17)). `claude-fable` and `claude` share the vendor `claude`, because `arena` skips the judge entries of the coordinator's own vendor and counts Fable as Claude ([arena line 30](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/arena/SKILL.md?plain=1#L30)). An ID missing from the table gets its text before the first `-` as its family, and a warning. It never fails on that alone.

**Input contracts.** One parser, `parseRoleModels` in `shared/role-models.ts`, judges the value part by part ([line 281](../shared/role-models.ts#L281)). Each message names the role, the entry and the value. "Refused" means one thing on a save and another on a load.

- **A save from the settings screen.** `checkRoleModels` refuses the whole value, and nothing is saved ([line 394](../shared/role-models.ts#L394)).
- **A load.** `loadRoleModels` leaves out only the broken part and adds a warning ([line 386](../shared/role-models.ts#L386)). A broken role resolves as a role with no key. A broken default list is not used. An unknown role is ignored. A value that is not an object gives every role its default. `apply-settings` and the settings screen load this way, and `apply-settings` writes the role models file from the result.

Paseo's settings store runs the plugin's settings schema on each read and each write ([settings store lines 119 to 157](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/settings/index.ts#L119-L157)), and the app runs it before a save and on the loaded values ([use-settings.ts lines 57 to 96](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/app/src/plugins/settings/use-settings.ts#L57-L96)). That schema keeps `roleModels` as any JSON value, so a broken role cannot make the settings document invalid, and the role models file is still written. The cost is that Paseo's server-side write no longer refuses a bad `roleModels` from a client other than the settings screen. The next load falls back, with a warning. Two limits come from the store, which checks the whole document as JSON before it runs the plugin's schema ([settings store line 8](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/settings/index.ts#L8) and [line 110](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/settings/index.ts#L110)). A number such as `1e999` is valid JSON but parses as `Infinity`, so the whole document becomes invalid before the plugin sees it, and `apply-settings` writes no role models file. The same check drops an own `__proto__` key, so the plugin cannot warn about an unknown role of that name.

| Value | Result |
|---|---|
| Not an object | Refused |
| A key that is not a role, `default` or a retired role name | Refused. The message lists the roles. |
| A role whose value is not a list, or is an empty list | Refused |
| An entry that is not `"inherit-parent"`, a model object or a profile object with its keys | Refused. The message names the entry's number and the key. |
| A panel seat that is an empty list | Refused |
| A panel with fewer than two seats | Refused |
| A panel whose first entries are all `"inherit-parent"` | Refused |
| A panel whose first entries are all known model IDs of one family | Refused. The message names the family and the entries. |
| The judge pool with one entry, with entries that are all `"inherit-parent"`, or with entries that are all known IDs of one family | Refused, as for a panel |
| `default` that is not a list, or is an empty list | Refused. For an empty list, the message says to remove the key. |
| A model ID missing from the family table | Accepted, with a warning that names the model and the family it got |
| A panel or the judge pool where the table cannot show two families, such as unknown IDs with one prefix, or `"inherit-parent"` beside one family | Accepted, with a warning |
| A retired role name, such as `hardest tasks` | Accepted. It changes no role, and a warning names it, so the user can move its entries to a current role |

The retired names are the ten role names that upstream `setup-pstack` used before the pin: `bug-fix, perf-issue`, `hardest tasks`, `how explorer`, `how explainer`, `how critics`, `why investigators`, `why synthesizer`, `reflect tooling`, `reflect judgment, divergent, synthesizer` and `architect runners`. The plugin maps none of them to a current role.

**0.1 documents.** A settings file from before fallback lists keeps its meaning with no migration. The settings version stays 1. A single-seat role with one entry is a list of one. A panel entry is a seat of one. The judge pool's list was already an order to try. One case changed. A file with a key named `default` used to get an unknown-role warning, and now the key is the default list. `test/fixtures/role-models-0.1.json` holds 43 documents with what the code at commit `5f3d777` made of them, and [`test/role-models-0.1.test.ts`](../test/role-models-0.1.test.ts) checks that the current code resolves each to the same targets.

**The role models file.** Each `apply-settings` call reads the host, then writes `<paseo home>/plugin-data/paseo-pstack/role-models.md` ([server/apply-settings.ts](../server/apply-settings.ts)). The file has a header with the rules for opening a child, the `childMode` rules, and the rules below. Then it has one section per role, in the order of the role list. A section has one block per seat, `Seat <n> of <N>`, and each block numbers its entries from 1. A role with one seat has `Seat 1 of 1`.

Each entry line gives the entry, its family and vendor, where it comes from, and its mark ([server/role-models-file.ts lines 240 to 247](../server/role-models-file.ts#L240-L247)). `from setting` is the user's list for the role. `from pstack` is pstack's default. `from default list` is the user's default list. This block shows `interrogate reviewers` for the example settings under [Setting values](#setting-values), on a host where Antigravity is disabled and `claude-alt` is not installed.

```text
### interrogate reviewers

Seat 1 of 2:
1. claude/claude-fable-5-2 high; family claude-fable, vendor claude; from setting; available
2. claude-alt/claude-fable-5-2 high; family claude-fable, vendor claude; from setting; not available: provider missing
3. claude/claude-opus-5-5 xhigh; family claude, vendor claude; from default list; available
4. codex/gpt-6.2-sol high; family gpt, vendor gpt; from default list; available
Seat 2 of 2:
1. antigravity/gemini-4-neon xhigh; family gemini, vendor gemini; from setting; not available: provider disabled
2. claude/claude-opus-5-5 xhigh; family claude, vendor claude; from default list; available
3. codex/gpt-6.2-sol high; family gpt, vendor gpt; from default list; available
```

The warnings follow under `## Warnings`, and `apply-settings` also writes them to the plugin log. When the host read fails or takes longer than 2000 ms, the file has no marks and says so, and the plugin log has one line with a fixed reason, never the text of Paseo's error ([server/availability.ts line 21](../server/availability.ts#L21), [lines 23 to 29](../server/availability.ts#L23-L29) and [line 74](../server/availability.ts#L74), [server/role-models-file.ts lines 249 to 278](../server/role-models-file.ts#L249-L278)). Paseo gives a plugin no data folder, so the file sits under `plugin-data/` in the Paseo home, apart from the installed plugin folder, which `paseo plugin update` replaces, and from Paseo's settings store. The plugin writes through a temporary file and a rename, so a reader never sees half a file. It creates the temporary file with mode 0600, so only the owner can read the role models file, also after it replaces an older file with a wider mode. It skips the write when the bytes are equal and the file already has mode 0600. It runs one `apply-settings` call at a time, so a call that read the settings before a save cannot write its file after a call that read them after it ([server/role-models-file.ts lines 280 to 319](../server/role-models-file.ts#L280-L319), [index.server.ts lines 71 to 80](../index.server.ts#L71-L80)). A failed write leaves the old file, and the page shows the error.

#### Marks

The plugin marks each entry from what the host shows when it writes the file ([shared/marks.ts lines 33 to 70](../shared/marks.ts#L33-L70)). It checks in the order of Paseo's own create path.

| Mark | When |
|---|---|
| `not available: provider missing` | The host lists no provider with that ID |
| `not available: provider disabled` | The provider is disabled |
| `mark unknown: provider loading` | The provider's status is `loading`. The coordinator tries the entry. |
| `not available: provider not ready` | The provider has any other status than `ready` |
| `mark unknown: no host data` | The host gave no model list for a ready provider. The coordinator tries the entry. |
| `not available: model not listed` | The host's list has no model with that ID or alias |
| `not available: thinking not offered` | The model does not offer that thinking option |
| `not available: profile missing` | The host has no profile with that ID |
| `available` | None of these. `inherit-parent` is always available. A profile with no model opens on its provider's default model. |

A profile is checked on the provider, model and thinking level it opens with. A thinking level in the entry takes the place of the profile's. The marks come from the provider snapshot, `listModels` for a ready provider whose models the snapshot leaves out, and `config.get()` for the profiles. The plugin keeps only each profile's ID, provider, model and thinking level from the reply, because the same reply holds keys and environment values ([server/availability.ts lines 47 to 68](../server/availability.ts#L47-L68)).

The marks are a hint taken when the file was written. A provider can fail after the check. The plugin reads no quota. A usage limit shows only as a child that errors. The coordinator's rules below cover that case.

#### Who falls back

The coordinator falls back, by instruction, because only the coordinator opens children. The plugin cannot open a child or switch an entry. The file's header tells the coordinator what to do, and the adapter holds the same rules ([`pstack/skills/pstack/docs/harness/paseo.md`](../pstack/skills/pstack/docs/harness/paseo.md#fallbacks)). Nothing in Paseo enforces them. The coordinator opens a seat's next entry in these cases ([server/role-models-file.ts lines 174 to 186](../server/role-models-file.ts#L174-L186)).

- The file marks the entry `not available`. The reason word is `marked <reason>`.
- `create_agent` fails because the provider is missing, disabled or not ready, the session did not start, or the provider has no MCP support. The first turn can also be refused or fail to start, with the reason word `run did not start`.
- The child errors. A child with no assistant text and no tool call before its error never started, so the coordinator archives it and opens the next entry with the same brief. The reason word is `first-turn error`. A child with either began work, so the next entry gets the same brief plus the child's activity, in the same workspace. The reason word is `failed mid-run`.
- The child's reply still does not end with the marker after one follow-up.

A mode error or an input error is not a reason to move on. The coordinator fixes the call and tries the same entry once more. The coordinator decides from what the call returned, from the child's status and from the marker check, never from Paseo's error text, because the text differs by provider and can list every provider ID on the host.

Six rules say which entry comes next and what the coordinator reports ([server/role-models-file.ts lines 78 to 86](../server/role-models-file.ts#L78-L86)).

1. The coordinator opens the first entry of each seat in seat order. It then handles fallbacks one seat at a time, in seat order among the seats that have failed when it looks.
2. In a panel, a family is used when another seat of the same panel holds an entry of that family now. A seat holds its entry from the `create_agent` call until that entry fails. A seat whose entry failed and has no new entry yet holds no family. A dropped seat holds no family.
3. A panel seat skips a fallback whose family is used, with the reason word `family used`, or whose family is unknown, with `family unknown`. This covers the seat's own fallbacks and its default list entries. A seat's first entry is never skipped for its family.
4. A seat with no entry left is dropped, and the panel goes on with its other seats. When the seats of a panel that opened hold fewer than two known families, the coordinator writes one `Family check` line.
5. In `arena cross-judge pool`, the coordinator skips each entry of its own vendor, with the reason word `coordinator's vendor`, and each profile whose model does not resolve, with `vendor unknown`. When no judge opens, it writes the `Family check` line that says so. When the coordinator does not know its own model, it takes the first model entry and writes the line that says the vendor check did not run.
6. A single-seat role other than the judge pool has no family rule and writes no `Family check` line. `inherit-parent` and a profile of unknown family open as usual.

**How the panels and the judge pool use it.** A panel runs one child per seat, and the parser still requires the seats' first entries to span two families. Rules 2 and 3 keep a fallback from undoing that. Seat 2 holds `[gpt, opus]`, seat 1 holds Opus, and the default list holds Gemini. When GPT fails, seat 2 skips Opus, because seat 1 holds that family, and opens Gemini. W2 keeps an entry of unknown family out of the tail, so the family skip has a family to compare. The judge pool is one seat. The coordinator walks its list in order and skips its own vendor, which `arena`'s Phase C requires of a judge. So a Claude coordinator never opens a Fable judge, even when no other judge opens. It runs `arena` with no judge and writes the `Family check` line. Rule 5 checks only the coordinator's vendor. For a Claude coordinator, a Fable judge shares that vendor. With pstack's default `arena runners`, which hold `claude-fable-5-2`, it would also score a Fable runner's candidate.

**The report lines.** The coordinator ends the reply that reports the children's work with one `Fallback` line for each seat that fell back from its first entry, and with the `Family check` lines that rules 4 and 5 call for. It writes no other line of either kind. The lines also go into the `arena` synthesis note and the `interrogate` report, and into the verdict of a review that a caller asked for.

```text
Fallback: <role>, seat <n> of <N>: planned entry <i>, <model> [<family>]; opened entry <j>, <model> [<family>]. Skipped: entry <i>, <model>, <reason>; entry <k>, <model>, <reason>. Family changed.
Fallback: <role>, seat <n> of <N>: planned entry <i>, <model> [<family>]; dropped. Skipped: entry <i>, <model>, <reason>; ...
Family check: <role> opened <k> of <N> seats, all in family <family>, so the panel is short a family.
Family check: <role> opened <k> of <N> seats; seat <n> has an unknown family, so two families are not shown.
Family check: <role> opened 0 of <N> seats, so no seat ran.
Family check: arena cross-judge pool: no entry from a vendor other than <vendor> opened, so no judge ran.
Family check: arena cross-judge pool: the coordinator does not know its own model, so the vendor check did not run; the judge is <model>.
```

`<i>`, `<j>` and `<k>` are entry numbers in the seat's list in the file. That tells two accounts apart without naming them. `<model>` is the model ID and thinking level. A line never holds a provider ID, a provider label, a profile ID or name, or Paseo's error text ([server/role-models-file.ts lines 67 to 76](../server/role-models-file.ts#L67-L76)). A `Fallback` line ends with ` Family changed.` only when the planned and the opened families differ. The reason words are `marked <reason>`, `provider missing`, `provider disabled`, `provider not ready`, `session did not start`, `no MCP support`, `run did not start`, `first-turn error`, `failed mid-run`, `brief not read`, `family used`, `family unknown`, `coordinator's vendor` and `vendor unknown`.

**The marker line.** A child can finish a turn with no error and still not have read its brief, and the plugin cannot see it. So the last line of every brief to a child opened from a role is ``End every reply with the line `pstack: brief read`.`` The coordinator compares the last non-empty line of each finished reply with `pstack: brief read`, after trimming spaces and one pair of backticks. Only the last line counts. A reply that lacks it gets one message to the same child, ``Your last reply did not end with the line `pstack: brief read`. Send your reply again and end it with that line.`` A second miss counts as a child that errored, decided on tool calls alone. A child with no tool call falls back with the reason word `brief not read`. A child with a tool call falls back with `failed mid-run`. A child opened from anything other than a role in the file, such as a profile that the user names for a task, gets no marker line and no check ([server/role-models-file.ts lines 13 to 17](../server/role-models-file.ts#L13-L17), [server/role-models-file.ts lines 55 to 65](../server/role-models-file.ts#L55-L65)).

#### The settings screen

The Role models section of the settings screen edits these lists without a text field. On 2026-12-09, at `e37dc57`, it passed a render in the web app, as the [roadmap](roadmap.md#proven-in-p3-in-the-web-app) says. Its rendering in the desktop app is still to be proven. It has one card for the default list, one card for each of the nine roles, and one Save ([client/role-model-cards.tsx lines 352 to 447](../client/role-model-cards.tsx#L352-L447)).

- **A row.** A row shows the provider's label, or the profile's name, then the model's label, with the thinking level below. It takes these from Paseo's provider snapshot and the host's profiles, as Paseo's own model picker does. When the host lacks the provider, the model or the profile, the IDs from the setting stand in ([client/host-catalog.ts lines 134 to 166](../client/host-catalog.ts#L134-L166)).
- **Editing.** A list the user owns has an up button, a down button and a remove button on each row, and an **Add** button. The screen has up and down buttons in place of drag, because the plugin UI has no drag list. Removing the last entry of a list removes the list, or the seat. A panel has an **Add a seat** button. **Remove list** returns a role to the default list or to pstack's default ([client/role-model-cards.tsx lines 109 to 158](../client/role-model-cards.tsx#L109-L158), [client/role-models-draft.ts lines 77 to 141](../client/role-models-draft.ts#L77-L141)). A panel left with one seat cannot be saved.
- **A role with no list of its own.** The card says what it uses, `Uses the default list.`, `Uses pstack's default.` or `Uses pstack's default, then the default list.`, and has a **Start own list** button, or **Start own seats** for a panel. The judge pool and a panel start as a copy of pstack's default, which already spans two families. A single-seat role opens the picker for its first entry ([client/role-model-cards.tsx lines 263 to 299](../client/role-model-cards.tsx#L263-L299), [client/role-models-draft.ts lines 123 to 135](../client/role-models-draft.ts#L123-L135)).
- **The default list card.** The card sits on top. It says that every role tries its entries after its own. Each role card shows the same entries in a grey block under its own, as that role's tail ([client/role-model-cards.tsx lines 210 to 258](../client/role-model-cards.tsx#L210-L258)).
- **Struck rows.** A tail entry that the role leaves out is struck through, with its reason. `already in this list` is W1. `unknown family, panels skip it` is W2. `never judges` is W3. The screen takes its rows from the same resolution as the role models file, so it strikes what the file leaves out. A panel row is struck only when every seat leaves it out. When some seats already hold an entry, a note names them, such as `Seat 1 already has it, so it skips it here.` A panel's tail also says that each seat skips a family that another seat uses ([client/role-models-draft.ts lines 257 to 337](../client/role-models-draft.ts#L257-L337), [client/role-model-cards.tsx lines 210 to 238](../client/role-model-cards.tsx#L210-L238) and [316 to 325](../client/role-model-cards.tsx#L316-L325)). The pool card's hint says that entries of the coordinator's vendor are skipped and that Fable counts as Claude, so it shows when the pool has no tail ([client/role-model-cards.tsx lines 258 to 260](../client/role-model-cards.tsx#L258-L260) and [329](../client/role-model-cards.tsx#L329)).
- **Marks.** A mark shows under an entry of a list the user owns and under a tail row that is not struck. A row of pstack's default has none. `⚠ Not available on this host:` and the reason is a warning. `Availability unknown:` and the reason is grey. Marks never refuse a save. The screen reads the host as `apply-settings` does, and reads it again on each provider update. When it cannot read the host, a card says that there are no availability marks and why ([client/role-model-cards.tsx lines 31 to 84](../client/role-model-cards.tsx#L31-L84) and [396 to 401](../client/role-model-cards.tsx#L396-L401)).
- **The picker.** **Add** opens a modal that follows Paseo's own picker. On a wide window, a rail on the left lists Profiles, then the enabled providers that are installed, then the coordinator's own model. The entries of the chosen rail item fill the right side, current models first and previous releases after. On a compact window, one list with a back step replaces the two panes. After the user picks a model, a thinking level select appears with the model's default selected. A profile offers its own level first. A model that offers no thinking level cannot be added as a model entry, and the picker says to add it through a profile. The new entry goes to the end of the list. The picker builds the entry with the parser that a save uses, so it cannot add what a save refuses ([client/model-picker.tsx lines 73 to 257](../client/model-picker.tsx#L73-L257), [client/host-catalog.ts lines 103 to 104](../client/host-catalog.ts#L103-L104) and [168 to 217](../client/host-catalog.ts#L168-L217)).
- **Save.** One **Save** covers the section. It runs the strict check that a save gets, so the screen shows the message that names a refused role. A stale draft gets a conflict instead of saving over another client's change, and **Reload** shows the saved values. `planRoleModelsSave` compares roles as the parser resolves them, with `sameRoleModels`, not the stored values. Say another client adds a broken role while the draft has unsaved edits. Once the screen has received the new settings revision, the roles that the draft opened from and the saved roles resolve the same. The save goes through and drops the broken value. Before the screen has that revision, Paseo's store refuses the save with a conflict ([settings store lines 145 to 150](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/settings/index.ts#L145-L150)). A list the user did not edit keeps its saved value as written, and so does a retired role name. An edited list is saved in its shortest form, so a seat of one entry is saved as the bare entry. A broken role or an unknown key in a hand-edited file is dropped on a save. A broken default list is dropped only after the screen warns and the user presses **Save anyway**. The warnings show below **Save** ([client/role-models-draft.ts lines 180 to 272](../client/role-models-draft.ts#L180-L272)).

A save of `childMode` writes `roleModels` back as it was ([client/settings-screen.tsx lines 168 to 178](../client/settings-screen.tsx#L168-L178)).

#### Names

An account name can sit in a provider ID, such as `claude-alt`, or in a profile name. Each place treats it as follows.

- **The settings screen.** It shows the provider label and the profile name, as Paseo's picker does. The screen is the user's own, and the label is the text the user wrote. The screen keeps only each profile's ID, name, provider, model and thinking level from the host's reply, and shows no usage text.
- **The role models file.** It holds IDs, never a label or a profile name. A provider ID with an account name appears in the file when the user picks it, because `create_agent` needs that ID. A profile entry keeps it out. The file then holds only the profile's ID, and the coordinator finds the provider through `list_profiles`. The app makes profile IDs that carry no name, such as `agent_profile_<time>_<random>` ([profile-id.ts](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/app/src/agent-profiles/internal/profile-id.ts#L1-L3)).
- **The log.** A warning that the plugin builds names the role, the entry and the model ID, and can hold a provider ID or a profile ID. It holds no label or profile name. When the host read fails, the log gives a fixed reason and none of the text of Paseo's error.
- **The report lines.** A line holds model IDs and entry numbers, and no provider ID, profile ID or name.

The examples in these docs use only `claude`, `codex`, `antigravity`, `claude-alt` and `fast-worker`.

### Panels and `swarm`

Upstream has two panel skills, `arena` and `interrogate`. Each runs one subagent per seat of its role: `arena runners` and `interrogate reviewers` ([setup-pstack line 40](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/setup-pstack/SKILL.md?plain=1#L40)). `arena` also takes one judge from `arena cross-judge pool`. `swarm` is not a panel. It fans work out to workers on the one entry of the `swarm workers` line, as slices, as a race of identical briefs, or both ([swarm lines 21 to 22](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/swarm/SKILL.md?plain=1#L21-L22)). Upstream starts these agents with Cursor's `Task` tool and reads the models from `~/.cursor/rules/pstack-models.mdc`.

The plugin has no tool for these skills. `arena`, `interrogate` and `swarm` run as their skill text says, through `create_agent`, `send_agent_prompt` and `get_agent_activity`, as the adapter maps them. The coordinator reads each seat's entries from the role models file. The file's header and the adapter tell it to open each child with `create_agent` on the first available entry, never with the provider's own subagent tool. They also name the permission mode to open each child in, which `childMode` sets. A child learns that it is a worker from its brief, whose first line names `worker.md`, as `poteto-mode/SKILL.md` requires. On 2026-12-07, Claude Code and Antigravity coordinators ran `interrogate` and `swarm` children on the models the file names ([roadmap](roadmap.md#proven-in-p3-on-providers)). The fallback rules, the marker line and `arena` with its cross-judge pool are **to be proven in P3** on every provider, and so are the Codex runs ([roadmap](roadmap.md#to-be-proven-in-p3)). The plugin adds a generic agent tool only where a run on a scratch daemon shows that Paseo's tools fall short. A tool for one skill needs the same evidence.

## Flows

### Upstream sync

![Upstream sync flow: a weekly schedule compares upstream with the pin, runs the sync tool on a branch, opens the sync PR with GITHUB_TOKEN, dispatches CI on its branch, CI checks the pin and the head commit, and the review rule decides who reviews and merges](assets/sync-flow.png)

1. **Schedule.** `weekly-sync` runs once a week, on Monday at 06:17 UTC, or by hand. Its one job declares `contents: write`, `pull-requests: write` and `actions: write`. Its steps are in [`sync/weekly_sync.sh`](../sync/weekly_sync.sh).
2. **Compare.** It compares the newest commit that touches upstream `pstack/` with the pin. If they match, it stops.
3. **Sync on a branch.** It writes the new pin to the pin file, runs the sync tool with the rules, and commits the result on a new branch.
4. **Open the sync PR.** It opens the PR with the repository's `GITHUB_TOKEN`. The body holds a summary of the upstream diff. The repository setting "Allow GitHub Actions to create and approve pull requests" must be on ([Actions settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)). On 2026-12-07 the workflow permissions endpoint answered `"can_approve_pull_request_reviews": true`, which is that setting.
5. **Dispatch CI.** It starts every `.github/workflows/ci-*.yml` workflow on the PR's branch with `workflow_dispatch`. The plugin's tests read the installed `pstack/`, so a sync PR runs them too. A PR that `GITHUB_TOKEN` opens creates `pull_request` runs that wait until someone with write access approves them. A `workflow_dispatch` event always creates a run ([GitHub: trigger a workflow](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)). The repository's default workflow token is read-only. On 2026-12-07, the [default workflow permissions endpoint](https://docs.github.com/en/rest/actions/permissions#get-default-workflow-permissions-for-a-repository) answered `"default_workflow_permissions": "read"`. The workflow therefore asks for `actions: write` to send the dispatch. That this permission is enough is **to be proven in P1**.
6. **CI on the head commit.** `ci-port` checks that the pin is reachable from upstream `main`, then runs the sync tool's tests, `check` and the port link check. `ci-plugin` runs the plugin's typecheck and tests. `ci-commits` checks that each commit on the branch and not on `main` has a GitHub noreply address as its author and committer email. `ci-docs` runs the sync tool's tests on Python 3.11. It also checks that the generated HTML matches its generators and that every icon and logo has a row in `docs/assets/NOTICE.md`. `ci-workflows` fails a workflow that triggers on `pull_request_target`, a `pull_request` workflow whose name does not match `ci-*.yml`, a `ci-*.yml` with no `workflow_dispatch` trigger, and a workflow file whose events it cannot read from a top-level `on:` block map. The dispatched runs are the checks that count as green. The `pull_request` run that waits for approval does not count. That it shows as a check on the PR's head commit is **to be proven in P1**.
7. **Review and merge**, by the review rule below.

The diagram's source is [assets/sync-flow.html](assets/sync-flow.html), written by [assets/gen_sync_flow.py](assets/gen_sync_flow.py).

### Review rule

AGENTS.md and the README point here. This section is the one statement of the rule.

- **A PR that touches a code owner path.** The code owner reviews it and merges it.
- **A pin PR.** It is a sync PR that touches no code owner path, so it changes only the pin file and ported files outside the code owner paths. With green checks, `check` and `lint` among them, it gets one review from an agent whose model family differs from that of every agent that pushed a commit to the PR. The reviewer reads the upstream diff and runs the checks. Then a maintainer merges it. When only the weekly workflow committed to the PR, a reviewer of any family qualifies, because `GITHUB_TOKEN` has no model family.

**Code owner paths.** Every path in the repository is a code owner path except two: the ported files under `pstack/`, and the pin file. The skill index and the agent files count as ported files, because the sync tool writes them and `check` rebuilds them. Three paths inside `pstack/` stay code owner paths, because each agent in poteto-mode reads one of them first or because a person writes it: `pstack/skills/poteto-mode/SKILL.md`, `pstack/skills/poteto-mode/worker.md`, and the adapter `pstack/skills/pstack/docs/harness/paseo.md`. In a CODEOWNERS file the last matching pattern wins, and a pattern with no owner leaves its paths unowned ([example CODEOWNERS file](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners#example-of-a-codeowners-file)). [`.github/CODEOWNERS`](../.github/CODEOWNERS) holds these patterns:

```text
*                                            @gkietle
/pstack/
/pstack.pin
/pstack/skills/poteto-mode/SKILL.md          @gkietle
/pstack/skills/poteto-mode/worker.md         @gkietle
/pstack/skills/pstack/docs/harness/paseo.md  @gkietle
```

**What the wide code owner paths change.** They tighten the rule without changing the pin PR path. The plugin code runs with the user's access, so every change to it, to the sync tool, the rules, the adapter, CI or the docs goes to the code owner. A sync PR that touches no code owner path is a pin PR, so it still gets one agent review, and then a maintainer merges it. A sync PR goes to the code owner only when upstream changed poteto-mode's `SKILL.md` or `worker.md`, or when the sync needs a change to the adapter or the rules.

**Model family.** `arena` tells families apart by slug prefix, and the longest match wins: `claude-fable-*`, `claude-*` and `gemini-*`. Any other slug's family is its text before the first hyphen ([arena line 17](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/arena/SKILL.md?plain=1#L17)). Fable is its own family ([setup-pstack line 38](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/setup-pstack/SKILL.md?plain=1#L38)).

**Enforcement.** The repository ships two rulesets for `main` in `.github/rulesets/`. Once someone applies them with `gh api`, GitHub requires a PR, green checks and the code owner's review, and blocks force-push and deletion. The code owner rule has one gap. `.github/rulesets/main-review.json` lists the repository admin role (`RepositoryRole` 5) in `bypass_actors` with `bypass_mode: pull_request`, so an admin can merge a PR without the code owner's review. Until the rulesets apply, contributors follow the rule by hand.

### Later steps

Band 3 of the [detailed diagram](#in-detail) shows P2 and P3. P2 built the skill index and `/paseo-pstack`, so an agent can find and run any skill. P3 built `roleModels` with ordered fallback lists and the role models file, so a coordinator knows the models of each pstack role and what to open when one fails. V2 replaced the principle hook with Install and Update, the Agent profiles and the Codex tool grants. P4 is the public release. An MCP skills server is not planned, and the [roadmap](roadmap.md#not-planned) says why.

## Trust model and limits

- **Pin from upstream only.** GitHub serves a commit that exists only in a fork under the parent repository's name, so a pin that names `cursor/plugins` could still point to text that anyone wrote. The compare check rejects such a pin, because its status is `ahead` or `diverged`, never `behind` or `identical`.
- **No secrets.** The repository holds no app token and no personal access token. The weekly workflow uses only the `GITHUB_TOKEN` that GitHub issues for each run. The repository's default workflow token stays read-only. `ci-port`, `ci-plugin` and `ci-commits` ask for `contents: read` only, and only the job of `weekly-sync` gets write permissions.
- **Fork PRs.** A PR from a fork runs `pull_request`. In a public repository, that run gets a read-only `GITHUB_TOKEN` and no secrets ([GitHub: `pull_request`](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request)).
- **Skills reach agents only through `~/.agents/skills`.** No prompt line names pstack, so an agent sees one copy of the skills, never two. Codex reads the folder itself. Claude Code sees a skill only once Skillsly links it, so without Skillsly, Claude Code does not see pstack.
- **Skill text is instructions.** An agent follows what a skill file says. A change to a ported skill changes what agents do on every machine that installs it. That is why a tool builds the port from a pinned commit, why CI checks it byte for byte, why the review rule needs a reviewer from another model family, and why the files that each agent in poteto-mode reads first are code owner paths. Update installs the newest upstream commit, which no one in this repository reviewed. The page offers the reviewed commit in `pstack.pin` too, so the user chooses.
- **The plugin is trusted code.** Like every Paseo plugin, its server code runs with your user's access ([CLI reference](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L3771)). Its installer writes under `~/.agents`, and `apply-settings` writes Paseo's `config.json` through `config.patch`. The plugin code is a code owner path for that reason. Read it before you install it.
- **The installer writes only its own folders.** It writes a skill folder only when it adds the folder, or when the folder's marker holds the token from its state. Any other entry at the path, or a name in `.skill-lock.json`, is a clash, and it leaves that entry alone. It checks each path again right before it swaps the skill, and puts back at once a folder that it moved aside and that is not its own. An empty folder that another program makes between that check and the rename is replaced, as [Install and Update](#install-and-update) says. It writes a backup before any write under `~/.agents`. An update overwrites local edits in its own folders, and the backup keeps them.
- **The Codex grants widen what a Codex agent does without asking.** A Codex agent may call every Paseo tool with no prompt, `create_agent`, `kill_agent`, `archive_workspace` and the browser tools among them. A create request with `toolPolicy.unmatched: "deny"` keeps its own allowlist.
- **Role models are instructions too.** The role models file and the adapter ask a coordinator to open its children on the file's entries and to fall back, and nothing in Paseo enforces either. The marks are a hint from the host when the file was written. They do not check quota, and a provider can fail after the check. A child on a provider that is out of quota errors, and the coordinator must move to the seat's next entry or report that no entry is left. An agent finds the file through the adapter's Models row, and only after the page wrote it. The file can hold provider IDs, so an account name in a provider ID reaches it, as [Names](#names) says. Removing the plugin deletes its settings but leaves the role models file, the backups and the install state, the installed skills and the Agent profiles.
- **The child mode is an instruction too.** The role models file names the mode, and the coordinator passes it to `create_agent` in `settings.modeId`. The plugin opens no child, and nothing in Paseo checks a child's mode against `childMode`. With `full-access`, a harness can refuse the unattended mode, as Claude Code's auto mode did in P3. The file then tells the coordinator to open the child no wider than its own mode and to say so. A child on the coordinator's provider gets the coordinator's own mode. For a child on another provider, `no-wider` cannot always hold. When no mode of that provider is as low as the coordinator's own, or the tiers cannot rank the modes, the child opens in that provider's mode with the id `default`, else in its first mode, and the coordinator says so. A coordinator in Claude Code's `default`, a safe mode, opens a Codex child in `auto`, a moderate mode, and a Grok child in Grok's `default`. A `profile:` entry keeps the mode that a person set for that profile. Under `no-wider`, it gets a mode like any other child only when `inspect_provider` gives the profile's mode a higher `permissionTier` than the coordinator's own. That mode is lower than the profile's unless no mode fits. Claude Code's `plan` is at the lowest tier, so a Claude Code mode always fits. Codex's first mode, `auto`, and Antigravity's `default` are at their provider's lowest tier. Grok's modes have no tier, so a Grok profile keeps its mode. So on these providers neither value widens what a person narrowed. A new provider could break that when no mode fits or a mode has no tier, and its `default`, or its first mode when it has no `default`, is above its lowest mode. The file would then need another rule. `childMode` also sets the mode of the `poteto-agent` profile, as [Agent profiles](#agent-profiles) says.
- **Enforcement starts when the rulesets are applied.** See the [review rule](#review-rule).

## Configuration

### Settings reference

| Setting | Type | Default | Step | Effect |
|---|---|---|---|---|
| `childMode` | `"no-wider"` or `"full-access"` | `"no-wider"` | after P3 | The permission mode that the role models file names for each child agent. `"no-wider"` asks for the coordinator's own mode for a child on the coordinator's provider, else for the highest mode whose `permissionTier` is no higher than the coordinator's own mode's. `"full-access"` asks for the mode that `inspect_provider` marks `isUnattended`, else the provider's mode with the id `default`, else its first mode. For a child on another provider, when no mode fits or the tiers cannot rank the modes, the child gets that provider's mode with the id `default`, else its first mode. A `profile:` entry keeps its own mode, except under `"no-wider"` when `inspect_provider` gives that mode a higher `permissionTier` than the coordinator's own mode's. It also sets the mode of the `poteto-agent` profile. |
| `roleModels` | map from pstack role, and `default`, to a list of entries; each entry is `"inherit-parent"`, `{provider, model, thinking}` or `{profile}`; a panel holds a list of seats | `{}`, so every role keeps pstack's default | P3 | The models of the roles the user changed, in the order to try them, with `default` as a list that every role tries after its own. A panel needs at least two seats from two model families. A retired role name is accepted, changes no role and gets a warning. A role that breaks the rules in a hand-edited file is not used, with a warning. The [role models](#role-models) section gives the rules. It takes the place of the Cursor rule file that `setup-pstack` writes. |

### Setting values

- **The settings page.** In the Paseo app, open Settings, Plugins, then the paseo-pstack row. The Child agents section has the **Child agent mode** menu, and a change saves at once. The Role models section has a default list card, one card per role, a picker and its own Save, as [The settings screen](#the-settings-screen) says.
- **The settings file, for a host without the app.** Paseo has no `paseo plugin` command that sets a plugin's settings ([CLI reference](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L3719-L3740)). Paseo keeps each settings document as JSON at `<paseo home>/plugin-settings/<plugin id>/<settings id>.json`. The folder comes from [bootstrap.ts line 727](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/bootstrap.ts#L727), the `<plugin id>` part from [runtime.ts line 1306](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/runtime.ts#L1306), and the file name from the [settings store, line 95](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/settings/index.ts#L95). The file holds an object with `version` and `values` ([line 8](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/server/src/server/plugins/settings/index.ts#L8)). The default Paseo home is `~/.paseo` ([configuration](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/configuration.md?plain=1#L15)).

The settings ID is `settings`. A host that opens every child with full access writes this file at `~/.paseo/plugin-settings/paseo-pstack/settings.json`:

```json
{"version": 1, "values": {"childMode": "full-access"}}
```

A host that changes a role adds `roleModels`, with only the roles it changes. This one sets a default list that every role tries last, a panel whose seat 1 has a fallback on a second Claude account, and a profile for `swarm workers`:

```json
{"version": 1, "values": {"roleModels": {
  "default": [
    {"provider": "claude", "model": "claude-opus-5-5", "thinking": "xhigh"},
    {"provider": "codex", "model": "gpt-6.2-sol", "thinking": "high"}
  ],
  "interrogate reviewers": [
    [
      {"provider": "claude", "model": "claude-fable-5-2", "thinking": "high"},
      {"provider": "claude-alt", "model": "claude-fable-5-2", "thinking": "high"}
    ],
    {"provider": "antigravity", "model": "gemini-4-neon", "thinking": "xhigh"}
  ],
  "swarm workers": [{"profile": "fast-worker"}]
}}}
```

The `interrogate reviewers` role has two seats. Seat 1 tries Fable on `claude`, then on `claude-alt`, then the default list. Seat 2 tries Gemini, then the default list. The role models file block shown under [The role models file](#role-models) comes from this document, on a host where `claude-alt` is not installed and Antigravity is disabled.

The store reads the file on each read. On a scratch daemon, a file written by hand showed on the settings screen at once, with no plugin reload. `apply-settings` reads through the same store, so the next save, reset or install on the settings page writes the role models file and the profiles from it. Until then, a file written by hand changes neither. Removing the plugin deletes its settings, and reinstalling starts from the defaults ([settings](https://github.com/getpaseo/paseo/blob/v0.19.3/public-docs/plugins/reference.md?plain=1#L2033-L2034)).

### Install

```bash
paseo plugin add git:<owner>/paseo-pstack
```

`requirements.paseo` in the manifest is `>=0.21.3`. CI typechecks the plugin against `@getpaseo/plugin` at that version with `test/sdk-floor.sh`, so every API the plugin uses exists there. Installing the plugin writes no skill. Open its settings page and press **Install**, as [Install and Update](#install-and-update) says. The build that Install runs needs Python 3.11 or newer, `git` and network access to GitHub on the daemon's host.
