# AGENTS.md

Rules for agents and people who work on this repository.

## What this repository is

An unofficial Paseo plugin that ports Lauren Tan's pstack skills from `cursor/plugins` folder `pstack/`. It is not affiliated with Lauren Tan or with Cursor. It uses only pstack's concepts: coordinator, worker, panel. The [README](README.md) and [architecture](docs/architecture.md) describe it.

Status: V2. The plugin no longer adds a line to any prompt. It installs pstack as ordinary skills in `~/.agents/skills` from its settings page, writes the role models file and two Agent profiles from that page, and approves Paseo's tools for each Codex agent with an `agent.create.before` hook. The port, the sync tool, the weekly sync, the installer, the settings page, the skill index, the `/paseo-pstack` command, the leftover-term check, `roleModels`, `childMode`, the profiles, the Codex grants and CI for both exist. The P2 provider checks and P3's runs with Claude Code and Antigravity coordinators passed before V2, on the old principle line. V2 on a real daemon, the desktop app and the Codex runs are still to be proven.

## Layout

| Path | What it holds | Step |
|---|---|---|
| `README.md`, `AGENTS.md` | What the repository is; these rules | P0, exists |
| `docs/` | Architecture, glossary, roadmap | P0, exists |
| `docs/assets/` | Diagram generators, their style module, the generated HTML and PNG files, icons and logos | P0, exists |
| `paseo-plugin.json`, `index.server.ts` | The plugin manifest, and its server entry with the settings, the `agent.create.before` hook for the Codex grants, and the `install-skills`, `install-status`, `check-upstream`, `apply-settings` and `run-skill` RPCs | P1, exists; the RPC P2; the rest V2 |
| `server/`, `shared/` | The settings definition in `shared/settings.ts`; the installer in `server/install/`; the upstream check and the build for Update in `server/upstream.ts`, which runs the sync tool from the installed plugin folder that `server/port-root.ts` finds; the Codex grants in `server/codex-tool-policy.ts`; `apply-settings` in `server/apply-settings.ts`, which writes the profiles with `server/profiles.ts` and the role models file with `server/role-models-file.ts`; `/paseo-pstack`'s server side in `server/run-skill.ts`; the RPC contracts in `shared/`; the roles, their defaults and the parser of `roleModels` in `shared/role-models.ts`, and the model family table in `shared/model-families.ts` | P1, exists; `run-skill.ts` P2; the role models P3; the rest V2 |
| `index.client.tsx`, `client/` | The settings page, with its pstack skills, Role models, Child agents and Written by this page sections, and the `/paseo-pstack` slash command; the Role models section's save plan in `client/role-models-draft.ts` | P1, exists; the command P2; the Role models section P3; the rest V2 |
| `package.json`, `tsconfig.json`, `test/` | The plugin's build setup, its node tests and the SDK floor typecheck. `npm test` and `test/sdk-floor.sh` first run `test/temp-home-guard.ts`, which refuses unless HOME and PASEO_HOME are folders under /tmp outside the real home. Make `$T/home` and `$T/paseo` in a new `mktemp -d /tmp/pstack.XXXXXX` folder `$T`, then run `env -i PATH="$PATH" HOME=$T/home PASEO_HOME=$T/paseo npm test`. | P1, exists |
| `pstack/` | The port: `pstack/skills/`, one folder per upstream skill, plus the support skill `pstack/skills/pstack/` with upstream's other files except its two plugin manifests and `automations/`. Written only by the sync tool, except the adapter. The sync tool also writes the skill index, the support skill's `SKILL.md` and each `agents/openai.yaml`. | P1, exists; the layout V2 |
| `pstack/skills/pstack/docs/harness/paseo.md` | The Paseo adapter, written by hand | P1, exists |
| `pstack/skills/pstack/skill-index.md` | The skill index, written by the sync tool from the ported skill folders | P2, exists |
| `pstack.pin` | The pin file: the upstream commit that the port in this repository is built at and that CI checked, which must be reachable from upstream `main`. Update on the settings page does not follow it. | P1, exists |
| `sync/rules.toml` | The rules file: the substitution rules | P1, exists |
| `sync/pstack_sync.py`, `sync/test_pstack_sync.py` | The sync tool and its tests | P1, exists |
| `sync/weekly_sync.sh` | The steps of the weekly sync workflow | P1, exists |
| `.github/workflows/ci-port.yml`, `.github/workflows/weekly-sync.yml` | CI for the port, and the weekly sync workflow | P1, exists |
| `.github/workflows/ci-plugin.yml` | CI for the plugin: typecheck, tests, the SDK floor typecheck | P1, exists |
| `.github/workflows/ci-commits.yml`, `.github/scripts/` | CI for commit identity: fails a PR when one of its commits has an author or committer email that is not a GitHub noreply address. The scripts hold the check and its test. | N1b, exists |
| `.github/CODEOWNERS` | The code owner paths | P1, exists |
| `LICENSE`, `NOTICE` | MIT, with Lauren Tan's copyright; what came from upstream | P1, exists |

## Sync procedure

To change the port, change `pstack.pin`, `sync/rules.toml` or the adapter, and run the sync tool.

The sync tool needs Python 3.11 or newer, `git`, and network access to GitHub. It reads upstream with a partial `git clone` of `https://github.com/cursor/plugins`, never from a local plugin cache. It checks the pin with GitHub's public compare endpoint, which needs no login. When `GITHUB_TOKEN` is set, it sends it for the higher rate limit.

1. Move the pin with `python3 sync/pstack_sync.py bump <commit>`, where `<commit>` is a full 40-character upstream commit, or `bump latest` for the newest upstream commit that touches `pstack/`. Or edit `sync/rules.toml` or the adapter and run `python3 sync/pstack_sync.py build`.
   `bump` runs all its checks before it writes, so a `bump` that fails a check changes neither `pstack/` nor `pstack.pin`.
2. Open a PR. For a pin change, put the output of `python3 sync/pstack_sync.py summary <old pin> <new pin>` in its body.

The weekly workflow does steps 1 and 2 on its own when upstream `pstack/` moves, with `sync/weekly_sync.sh`. It does not run `check` or `lint` itself. It starts every `.github/workflows/ci-*.yml` workflow on the PR's branch. `ci-commits` checks that each commit on the branch and not on `main` has a GitHub noreply address as its author and committer email. `ci-docs` runs the sync tests on Python 3.11. It also checks that the generated HTML matches its generators and that every icon and logo has a row in `docs/assets/NOTICE.md`. `ci-plugin` runs the plugin's tests against the new `pstack/`. `ci-port` runs `check`, `lint` and the sync tests. `ci-workflows` fails a workflow that triggers on `pull_request_target`, a `pull_request` workflow whose name does not match `ci-*.yml`, a `ci-*.yml` with no `workflow_dispatch` trigger, and a workflow file whose events it cannot read from a top-level `on:` block map. Run `sync/weekly_sync.sh --dry-run` in a clean checkout of `main` to see what it would do. It commits on a local branch, prints the branch, the commit and the PR body, and pushes nothing.

The build puts each upstream skill in `pstack/skills/<name>/` and every other upstream file in the support skill `pstack/skills/pstack/`, and rewrites each relative link to the new place of its target. It rewrites `pstack/skills/pstack/skill-index.md` from the skill folders it ports, so a new or removed upstream skill needs no change here. The build fails when upstream adds a `SKILL.md` below the top folder of a skill, or a skill whose `name` differs from its folder. The reader accepts only the front matter forms the skills at the pin use. Any other form fails the build and names the file, the line and the cause. The [architecture](docs/architecture.md#skill-index-and-paseo-pstack) lists the forms.

The lint prints one line per use of a Cursor name with no cover: `FAIL <file>:<line>: <term>: <reason>`. `<file>` is relative to `pstack/`, such as `skills/pstack/docs/guide/01-setup.md`, and so is the `file` of an `[[allow]]` or a `[[replace]]` rule. When the reason is that the adapter has no row for the term, add a row for the `<term>` of that line, then run `build`. `<term>` is the term's key, and the row maps it through its first cell, the Cursor column. For a `.cursor` path key, write a path with that key in the cell. For `Run another pstack skill`, start the cell with those words. For any other key, use the term in a form that its pattern matches. A heading or the Paseo column does not count. A file that is not Markdown cannot carry the adapter line, so add an `[[allow]]` to `sync/rules.toml` for that term in that file, with a reason. An `[[allow]]` covers one term in one file. A `.cursor/` path is keyed by its whole first segment, so a new segment such as `.cursor/hooks.json` or `.cursor/rules+local` needs its own row. When the Cursor text must go from the port instead, a `[[replace]]` rule that rewrites it also covers it. The [term list](docs/architecture.md#leftover-cursor-terms) gives each term and its row.

**The check that counts on a sync PR.** The weekly workflow opens its PR with `GITHUB_TOKEN`, so the PR's `pull_request` run of `ci-port` waits for someone with write access to approve it. That waiting run does not count. The workflow then starts every `.github/workflows/ci-*.yml` workflow on the PR's branch with `workflow_dispatch`. Those runs, on the PR's head commit, are the checks that count.

## Review rule

The [architecture's review rule](docs/architecture.md#review-rule) is the one statement of the rule and of the code owner paths. Read it before you review or merge.

## Prose

Every agent that writes prose runs the `unslop` skill on it before it pushes or posts. Prose means docs, the README, this file, PR bodies, commit messages and review comments. The skill is [`pstack/skills/unslop/SKILL.md`](pstack/skills/unslop/SKILL.md).

## Names

Name people only where the repository needs them. Lauren Tan is named as pstack's author and copyright holder, and `chhoumann/t3-pstack` in the no-fork rule below. Third-party license notices are the one other exception. A license notice must keep its copyright holder's name, so [docs/assets/NOTICE.md](docs/assets/NOTICE.md) keeps the names in each license it reproduces.

## No fork

Nothing in this repository comes from `chhoumann/t3-pstack`: no fork, no file, no tool code. You may read it for ideas. Write your own text and code.

## Diagrams

Regenerate the diagrams and their PNG files with:

```bash
for g in docs/assets/gen_*.py; do python3 "$g"; done
python3 docs/assets/render_png.py /path/to/chrome-headless-shell
```

## Not built yet

- The rest of P2: `/paseo-pstack` in the desktop app.
- The rest of P3: the runs on providers that the [roadmap](docs/roadmap.md#to-be-proven-in-p3) lists. The plugin adds a generic agent tool only where a run on a scratch daemon shows that Paseo's tools fall short.
- The rest of V2: the checks on a real daemon that the [roadmap](docs/roadmap.md#to-be-proven-in-v2) lists.
- P4: the public release.
