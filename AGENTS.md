# AGENTS.md

Rules for agents and people who work on this repository.

## What this repository is

An unofficial Paseo plugin that ports Lauren Tan's pstack skills from `cursor/plugins` folder `pstack/`. It is not affiliated with Lauren Tan or with Cursor. It uses only pstack's concepts: coordinator, worker, panel. The [README](README.md) and [architecture](docs/architecture.md) describe it.

Status: design. Only the docs and the diagram tooling exist.

## Layout

| Path | What it holds | Step |
|---|---|---|
| `README.md`, `AGENTS.md` | What the repository is; these rules | P0, exists |
| `docs/` | Architecture, glossary, roadmap | P0, exists |
| `docs/assets/` | Diagram generators, their style module, the generated HTML and PNG files, icons and logos | P0, exists |
| `paseo-plugin.json`, `index.server.ts` | The plugin manifest, and its server entry with the principle hook and the settings | P1 |
| `index.client.tsx` | The settings screen | P1 |
| `pstack/` | The port, a mirror of upstream `pstack/` without its two plugin manifests. Written only by the sync tool, except the adapter. | P1 |
| `pstack/docs/harness/paseo.md` | The Paseo adapter, written by hand | P1 |
| The pin file | The pinned upstream commit, which must be reachable from upstream `main`. P1 names the file. | P1 |
| The rules file | The substitution rules. P1 names the file. | P1 |
| The sync tool and its tests | P1 names the folder and the language. | P1 |
| `.github/workflows/` | CI and the weekly sync workflow | P1 |
| `.github/CODEOWNERS` | The code owner paths | P1 |
| `LICENSE`, `NOTICE` | MIT, with Lauren Tan's copyright; what came from upstream | P1 |

## Sync procedure

Never edit a ported file under `pstack/` by hand. The adapter is the one file there that a person writes. To change the port, change the pin file, the rules file or the adapter, and run the sync tool.

1. Write the new upstream commit to the pin file, or edit the rules file or the adapter.
2. Run the sync tool. It rebuilds `pstack/` from upstream at the pin and the rules.
3. Run the sync tool with `--check`. It must exit 0.
4. Open a PR with the upstream diff summary in its body.

The weekly workflow does steps 1 to 4 on its own when upstream `pstack/` moves. A rule that stops matching upstream fails the run. Fix the rule; never skip it.

## Review rule

The [architecture's review rule](docs/architecture.md#review-rule) is the one statement of the rule and of the code owner paths. Read it before you review or merge.

## Prose

Every agent that writes prose runs the `unslop` skill on it before it pushes or posts. Prose means docs, the README, this file, PR bodies, commit messages and review comments. The skill is `pstack/skills/unslop/SKILL.md`, which the port adds in P1. Until then, use upstream pstack's [`unslop` skill](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/unslop/SKILL.md).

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

- Everything in P1: the plugin and its settings screen, the sync tool, the pin file, the rules file, the adapter, the port, CI, the weekly workflow, `CODEOWNERS`, `LICENSE` and `NOTICE`.
- P2: the skill index and `/pstack`.
- P3: the panel tools, the `swarm` tool, `panelLabels` and `roleModels`.
- P4: the public release.
