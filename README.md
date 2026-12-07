# paseo-pstack

An unofficial [Paseo](https://github.com/getpaseo/paseo) plugin that ports Lauren Tan's [pstack](https://github.com/cursor/plugins/tree/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack) skills, so that Claude Code, Codex and Antigravity agents in Paseo can use them. It is not affiliated with Lauren Tan or with Cursor.

> Status: design. Nothing is built yet. The [roadmap](docs/roadmap.md) lists the steps and the platform checks still to prove.

## What it does

- **Ports the skills.** A sync tool builds the `skills/` tree from upstream `cursor/plugins` folder `pstack/` at a pinned commit and a file of substitution rules. CI rebuilds the tree on every pull request and fails if one byte differs.
- **Adds one principle line, if you ask.** With the setting `principles` on, each agent that opens gets one line: a top-level agent is told to read `poteto-mode/SKILL.md`, and a child agent is told to read `poteto-mode/worker.md`. The setting is off by default.
- **Later steps.** A skill index with a `/pstack` command, then panel tools for `arena`, `interrogate` and `swarm`.

It uses only pstack's own concepts: a coordinator starts workers, and a panel runs several agents on different models at once.

## How it works

![Overview: upstream pstack at a pinned commit, this repository with the rules file, the sync tool, the ported skills tree, CI and the weekly sync, and the plugin in the Paseo daemon with the principle hook, settings, coordinator and worker agents, and the planned skill index and panel tools](docs/assets/overview.png)

The [architecture](docs/architecture.md) explains each part and flow.

## The principle line

`<abs>` stands for the absolute path of the installed plugin.

| Setting value and agent | Line added |
|---|---|
| `principles: "off"`, the default | none |
| `principles: "on"`, agent with a label listed in `excludeLabels` | none |
| `principles: "on"`, top-level agent | `Read <abs>/skills/poteto-mode/SKILL.md before anything else and follow its principles and reply rules.` |
| `principles: "on"`, child agent | `Read <abs>/skills/poteto-mode/worker.md before anything else.` |

Another plugin that adds its own line asks you to list its label in `excludeLabels`. Without that entry, both lines appear in plugin-ID order. The [hook flow](docs/architecture.md#principle-hook-flow) gives the details.

## Review rule

- A pin-only pull request with green checks that touches no code owner path gets one review from an agent of a different model family from its author. Then a maintainer merges.
- A pull request that touches a code owner path needs the code owner's review and merge.

## Documentation

| Document | What it covers |
|---|---|
| [Architecture](docs/architecture.md) | Why Paseo, the components, the sync flow, the review rule, the principle hook, the later steps, the trust model and the settings |
| [Glossary](docs/glossary.md) | The Paseo, pstack and project terms used in these documents |
| [Roadmap](docs/roadmap.md) | The steps P0 to P4, what is not planned, and the platform checks |
| [AGENTS.md](AGENTS.md) | Rules for agents and people who work on this repository |
| [Diagram assets](docs/assets/NOTICE.md) | The icons and logos in the diagrams, with their sources and licenses |

## License

P1 adds the license: MIT for the whole repository, keeping Lauren Tan's copyright on the upstream skills, with a `NOTICE` that says what came from upstream and at which commit.
