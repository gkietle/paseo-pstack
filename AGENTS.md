# AGENTS.md

Rules for agents and people who work on this repository.

## What this repository is

An unofficial Paseo plugin that ports Lauren Tan's pstack skills from `cursor/plugins` folder `pstack/`. It is not affiliated with Lauren Tan or with Cursor. It uses only pstack's concepts: coordinator, worker, panel. The [README](README.md) and [architecture](docs/architecture.md) describe it.

Status: design. Only the docs exist.

## Planned layout

Built in P1 unless marked otherwise.

| Path | What it holds |
|---|---|
| `paseo-plugin.json`, `index.server.ts` | The plugin manifest and its server entry with the principle hook |
| `skills/` | The ported skills, one folder per skill. Written only by the sync tool. |
| The rules file | The substitution rules. P1 names the file. |
| The sync tool and its tests | P1 names the folder and the language. |
| `.github/workflows/` | CI and the weekly sync workflow |
| `.github/CODEOWNERS` | The code owner paths |
| `LICENSE`, `NOTICE` | MIT, with Lauren Tan's copyright; what came from upstream |
| `docs/` | Architecture, glossary, roadmap |
| `docs/assets/` | Diagram generators, their style module, the generated HTML and PNG files, icons and logos |

## Sync procedure

Never edit a file under `skills/` by hand. To change the port, change the pin or the rules file and run the sync tool.

1. Move the pin to the new upstream commit, or edit the rules file.
2. Run the sync tool. It rebuilds `skills/` from upstream at the pin and the rules.
3. Run the sync tool with `--check`. It must exit 0.
4. Open a pull request with the upstream diff summary in its body.

The weekly workflow does steps 1 to 4 on its own when upstream `pstack/` moves. A rule that stops matching upstream fails the run; fix the rule, never skip it.

## Review rule

- A pin-only pull request with green checks that touches no code owner path gets one review from an agent of a different model family from its author. The reviewer reads the upstream diff and runs the checks. Then a maintainer merges.
- A pull request that touches a code owner path needs the code owner's review and merge.

The code owner paths are listed in `.github/CODEOWNERS`: the rules file, the sync tool and its tests, `.github/`, `CODEOWNERS` itself, `skills/poteto-mode/SKILL.md` and `skills/poteto-mode/worker.md`.

## Prose

Every agent that writes prose runs the `unslop` skill on it before it pushes or posts. Prose means docs, the README, this file, pull request bodies, commit messages and review comments. The skill is `skills/unslop/SKILL.md`, which the port adds in P1. Until then, use upstream pstack's [`unslop` skill](https://github.com/cursor/plugins/blob/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack/skills/unslop/SKILL.md).

## No fork

Nothing in this repository comes from `chhoumann/t3-pstack`: no fork, no file, no tool code. You may read it for ideas. Write your own text and code.

## Diagrams

Edit a generator in `docs/assets/`, never the HTML it writes. Then:

```bash
for g in docs/assets/gen_*.py; do python3 "$g"; done
python3 docs/assets/render_png.py /path/to/chrome-headless-shell
```

The generators use the Python standard library only. Running them twice leaves the HTML unchanged. List any new icon or logo in [docs/assets/NOTICE.md](docs/assets/NOTICE.md) with its source, version and license.

## Not built yet

- Everything in P1: the plugin, the sync tool, the rules file, the ported skills, CI, the weekly workflow, `CODEOWNERS`, `LICENSE` and `NOTICE`.
- P2: the skill index and `/pstack`.
- P3: the panel tools, `panelLabels` and `roleModels`.
- P4: the public release.
