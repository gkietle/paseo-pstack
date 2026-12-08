# AGENTS.md

Rules for agents and people who work on this repository.

## What this repository is

An unofficial Paseo plugin that ports Lauren Tan's pstack skills from `cursor/plugins` folder `pstack/`. It is not affiliated with Lauren Tan or with Cursor. It uses only pstack's concepts: coordinator, worker, panel. The [README](README.md) and [architecture](docs/architecture.md) describe it.

Status: P3 in progress. The port, the sync tool, the weekly sync, the plugin with its principle hook and settings screen, the skill index, the `/paseo-pstack` command, the leftover-term check, `roleModels` with its role models file, `coordinatorLabels`, and CI for both exist. The P2 provider checks ran in the web app; the desktop app is still to be proven. P3's runs with Claude Code and Antigravity coordinators passed on a scratch daemon; the Codex runs are still to come. The `coordinatorLabels` check on a scratch daemon passed with Claude Code: a listed child got the coordinator line, also after a reload and after a detach plus reload, and a child with another value of the same key got the worker line. Antigravity and Codex were not run. The `coordinatorLabels` field on the settings screen was typechecked, not rendered, and is still to be proven.

## Layout

| Path | What it holds | Step |
|---|---|---|
| `README.md`, `AGENTS.md` | What the repository is; these rules | P0, exists |
| `docs/` | Architecture, glossary, roadmap | P0, exists |
| `docs/assets/` | Diagram generators, their style module, the generated HTML and PNG files, icons and logos | P0, exists |
| `paseo-plugin.json`, `index.server.ts` | The plugin manifest, and its server entry with the principle hook, the settings and the `run-skill` RPC | P1, exists; the RPC P2 |
| `server/`, `shared/` | The hook's line rules, how it finds its installed folder, the settings definition, and `/paseo-pstack`'s RPC contract and server side; the roles, their defaults and the parser of `roleModels` in `shared/role-models.ts`, the model family table in `shared/model-families.ts`, and the role models file in `server/role-models-file.ts` | P1, exists; `run-skill.ts` P2; the role models P3 |
| `index.client.tsx`, `client/` | The settings screen, and the `/paseo-pstack` slash command; the Role models section's save plan in `client/role-models-draft.ts` | P1, exists; the command P2; the Role models section P3 |
| `package.json`, `tsconfig.json`, `test/` | The plugin's build setup, its node tests, the SDK floor typecheck and the ordering test plugin | P1, exists |
| `pstack/` | The port, a mirror of upstream `pstack/` without its two plugin manifests. Written only by the sync tool, except the adapter. The sync tool also writes the skill index. | P1, exists |
| `pstack/docs/harness/paseo.md` | The Paseo adapter, written by hand | P1, exists |
| `pstack/skill-index.md` | The skill index, written by the sync tool from the ported skill folders | P2, exists |
| `pstack.pin` | The pin file: the pinned upstream commit, which must be reachable from upstream `main` | P1, exists |
| `sync/rules.toml` | The rules file: the substitution rules | P1, exists |
| `sync/pstack_sync.py`, `sync/test_pstack_sync.py` | The sync tool and its tests, in Python 3.11 or newer with the standard library only | P1, exists |
| `sync/weekly_sync.sh` | The steps of the weekly sync workflow | P1, exists |
| `.github/workflows/ci-port.yml`, `.github/workflows/weekly-sync.yml` | CI for the port, and the weekly sync workflow | P1, exists |
| `.github/workflows/ci-plugin.yml` | CI for the plugin: typecheck, tests, the SDK floor typecheck | P1, exists |
| `.github/workflows/ci-commits.yml`, `.github/scripts/` | CI for commit identity: fails a PR when one of its commits has an author or committer email that is not a GitHub noreply address. The scripts hold the check and its test. | N1b, exists |
| `.github/CODEOWNERS` | The code owner paths | P1, exists |
| `LICENSE`, `NOTICE` | MIT, with Lauren Tan's copyright; what came from upstream | P1, exists |

## Sync procedure

Never edit a ported file under `pstack/` by hand. The adapter is the one file there that a person writes. To change the port, change `pstack.pin`, `sync/rules.toml` or the adapter, and run the sync tool.

The sync tool needs Python 3.11 or newer, `git`, and network access to GitHub. It reads upstream with a partial `git clone` of `https://github.com/cursor/plugins`, never from a local plugin cache. It checks the pin with GitHub's public compare endpoint, which needs no login. When `GITHUB_TOKEN` is set, it sends it for the higher rate limit.

1. Move the pin with `python3 sync/pstack_sync.py bump <commit>`, where `<commit>` is a full 40-character upstream commit, or `bump latest` for the newest upstream commit that touches `pstack/`. Or edit `sync/rules.toml` or the adapter and run `python3 sync/pstack_sync.py build`.
   `bump` runs all its checks before it writes, so a `bump` that fails a check changes neither `pstack/` nor `pstack.pin`.
2. Run `python3 sync/pstack_sync.py check` and `python3 sync/pstack_sync.py lint`. Both must exit 0.
3. Run the tests: `python3 -m unittest discover -s sync`. Set `PSTACK_SYNC_NETWORK=1` to include the pin checks against GitHub.
4. Open a PR. For a pin change, put the output of `python3 sync/pstack_sync.py summary <old pin> <new pin>` in its body.

The weekly workflow does steps 1 and 4 on its own when upstream `pstack/` moves, with `sync/weekly_sync.sh`. It does not run step 2 itself: it starts `ci-port` and `ci-plugin` on the PR's branch. The `ci-port` run does step 2 and the sync tests; the `ci-plugin` run runs the plugin's tests against the new `pstack/`. Run `sync/weekly_sync.sh --dry-run` in a clean checkout of `main` to see what it would do. It commits on a local branch, prints the branch, the commit and the PR body, and pushes nothing.

A rule that stops matching upstream fails the run. Fix the rule; never skip it.

The build rewrites `pstack/skill-index.md` from the skill folders it ports, so a new or removed upstream skill needs no change here. The reader accepts only the front matter forms the skills at the pin use. Any other form fails the build and names the file, the line and the cause. The [architecture](docs/architecture.md#skill-index-and-paseo-pstack) lists the forms.

The lint prints one line per use of a Cursor name with no cover: `FAIL <file>:<line>: <term>: <reason>`. When the reason is that the adapter has no row for the term, add a row for the `<term>` of that line, then run `build`. `<term>` is the term's key, and the row maps it through its first cell, the Cursor column. For a `.cursor` path key, write a path with that key in the cell. For `Run another pstack skill`, start the cell with those words. For any other key, use the term in a form that its pattern matches. A heading or the Paseo column does not count. A file that is not Markdown cannot carry the adapter line, so add an `[[allow]]` to `sync/rules.toml` for that term in that file, with a reason. An `[[allow]]` covers one term in one file. A `.cursor/` path is keyed by its whole first segment, so a new segment such as `.cursor/hooks.json` or `.cursor/rules+local` needs its own row. When the Cursor text must go from the port instead, a `[[replace]]` rule that rewrites it also covers it. The [term list](docs/architecture.md#leftover-cursor-terms) gives each term and its row.

**The check that counts on a sync PR.** The weekly workflow opens its PR with `GITHUB_TOKEN`, so the PR's `pull_request` run of `ci-port` waits for someone with write access to approve it. That waiting run does not count. The workflow then starts `ci-port` and `ci-plugin` on the PR's branch with `workflow_dispatch`. Those runs, on the PR's head commit, are the checks that count.

## Review rule

The [architecture's review rule](docs/architecture.md#review-rule) is the one statement of the rule and of the code owner paths. Read it before you review or merge.

## Prose

Every agent that writes prose runs the `unslop` skill on it before it pushes or posts. Prose means docs, the README, this file, PR bodies, commit messages and review comments. The skill is [`pstack/skills/unslop/SKILL.md`](pstack/skills/unslop/SKILL.md).

## Names

Name people only where the repository needs them. Lauren Tan is named as pstack's author and copyright holder, and `chhoumann/t3-pstack` in the no-fork rule below. Third-party license notices are the one other exception. A license notice must keep its copyright holder's name, so [docs/assets/NOTICE.md](docs/assets/NOTICE.md) keeps the names in each license it reproduces.

## No fork

Nothing in this repository comes from `chhoumann/t3-pstack`: no fork, no file, no tool code. You may read it for ideas. Write your own text and code.

## Diagrams

Edit a generator in `docs/assets/`, never the HTML it writes. Then run:

```bash
for g in docs/assets/gen_*.py; do python3 "$g"; done
python3 docs/assets/render_png.py /path/to/chrome-headless-shell
```

The generators use the Python standard library only. Running them twice leaves the HTML unchanged. List any new icon or logo in [docs/assets/NOTICE.md](docs/assets/NOTICE.md) with its source, version and license.

## Not built yet

- The rest of P1: two Codex checks that stopped on the usage limit.
- The rest of P2: `/paseo-pstack` in the desktop app.
- The rest of P3: the runs on providers that the [roadmap](docs/roadmap.md#to-be-proven-in-p3) lists. The plugin adds a generic agent tool only where a run on a scratch daemon shows that Paseo's tools fall short.
- P4: the public release.
