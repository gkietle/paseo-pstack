# AGENTS.md

Rules for agents and people who work on this repository.

## What this repository is

An unofficial Paseo plugin that ports Lauren Tan's pstack skills from `cursor/plugins` folder `pstack/`. It is not affiliated with Lauren Tan or with Cursor. It uses only pstack's concepts: coordinator, worker, panel. The [README](README.md) and [architecture](docs/architecture.md) describe it.

Status: P1 in progress. The port, the sync tool, the weekly sync, the plugin with its principle hook and settings screen, and CI for both exist. The P1 checks that open Claude Code, Codex and Antigravity agents are still to run.

## Layout

| Path | What it holds | Step |
|---|---|---|
| `README.md`, `AGENTS.md` | What the repository is; these rules | P0, exists |
| `docs/` | Architecture, glossary, roadmap | P0, exists |
| `docs/assets/` | Diagram generators, their style module, the generated HTML and PNG files, icons and logos | P0, exists |
| `paseo-plugin.json`, `index.server.ts` | The plugin manifest, and its server entry with the principle hook and the settings | P1, exists |
| `server/`, `shared/settings.ts` | The hook's line rules, how it finds its installed folder, and the settings definition | P1, exists |
| `index.client.tsx`, `client/` | The settings screen | P1, exists |
| `package.json`, `tsconfig.json`, `test/` | The plugin's build setup, its node tests, the SDK floor typecheck and the ordering test plugin | P1, exists |
| `pstack/` | The port, a mirror of upstream `pstack/` without its two plugin manifests. Written only by the sync tool, except the adapter. | P1, exists |
| `pstack/docs/harness/paseo.md` | The Paseo adapter, written by hand | P1, exists |
| `pstack.pin` | The pin file: the pinned upstream commit, which must be reachable from upstream `main` | P1, exists |
| `sync/rules.toml` | The rules file: the substitution rules | P1, exists |
| `sync/pstack_sync.py`, `sync/test_pstack_sync.py` | The sync tool and its tests, in Python 3.11 or newer with the standard library only | P1, exists |
| `sync/weekly_sync.sh` | The steps of the weekly sync workflow | P1, exists |
| `.github/workflows/ci-port.yml`, `.github/workflows/weekly-sync.yml` | CI for the port, and the weekly sync workflow | P1, exists |
| `.github/workflows/ci-plugin.yml` | CI for the plugin: typecheck, tests, the SDK floor typecheck | P1, exists |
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

A rule that stops matching upstream fails the run. Fix the rule; never skip it. When the lint reports a file that uses a Cursor name with no adapter row, add the row to the adapter.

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

- The rest of P1: the checks that open Claude Code, Codex and Antigravity agents.
- P2: the skill index and `/pstack`.
- P3: the panel tools, the `swarm` tool, `panelLabels` and `roleModels`.
- P4: the public release.
