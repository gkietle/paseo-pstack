# paseo-pstack

An unofficial [Paseo](https://github.com/getpaseo/paseo) plugin that ports Lauren Tan's [pstack](https://github.com/cursor/plugins/tree/aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb/pstack) skills, so that Claude Code, Codex and Antigravity agents in Paseo can use them. It is not affiliated with Lauren Tan or with Cursor.

> Status: design. Nothing is built yet. The [roadmap](docs/roadmap.md) lists the steps and the platform checks still to prove.

## What it does

- **Ports the skills.** A sync tool builds the `pstack/` folder from upstream `cursor/plugins` folder `pstack/` at a pinned commit. A Paseo adapter file maps the Cursor names in the skills, and a short rules file adds the few lines the port needs. CI rebuilds the folder on every PR and fails if one byte differs.
- **Adds one principle line, if you ask.** With the setting `principles` on, each agent that opens gets one line. The coordinator line tells a top-level agent to read `poteto-mode/SKILL.md`. The worker line tells a child agent to read `poteto-mode/worker.md`. The setting is off by default.
- **Later steps.** A skill index with a `/pstack` command, then panel tools for `arena` and `interrogate` and a fan-out tool for `swarm`.

It uses only pstack's own concepts. A coordinator starts workers, and a panel runs several agents on one question at once.

## How it works

![Overview: upstream pstack at a pinned commit; this repository with the rules file, the Paseo adapter, the sync tool, the port folder, CI and the weekly sync; and the plugin in the Paseo daemon with the principle hook, the settings, the coordinator and worker agents, and the planned skill index and the panel and swarm tools](docs/assets/overview.png)

The [architecture](docs/architecture.md) explains each part and flow.

## The principle line

`<abs>` stands for the absolute path of the installed plugin.

| Setting value and agent | Line added |
|---|---|
| `principles: "off"`, the default | none |
| `principles: "on"`, agent with a label listed in `excludeLabels` | none |
| `principles: "on"`, top-level agent | `Read <abs>/pstack/skills/poteto-mode/SKILL.md before anything else and follow its principles and reply rules.` |
| `principles: "on"`, child agent | `Read <abs>/pstack/skills/poteto-mode/worker.md before anything else.` |

Another plugin that adds its own line asks you to list its label in `excludeLabels`. Without that entry, both lines appear in plugin-ID order. The [hook flow](docs/architecture.md#principle-hook-flow) gives the details.

## Review rule

The [architecture](docs/architecture.md#review-rule) states the review rule and the code owner paths.

## Documentation

| Document | What it covers |
|---|---|
| [Architecture](docs/architecture.md) | Why Paseo, the components, the sync flow, the review rule, the principle hook, the later steps, the trust model and the settings |
| [Glossary](docs/glossary.md) | The Paseo, pstack and project terms used in these documents |
| [Roadmap](docs/roadmap.md) | The steps P0 to P4, what is not planned, and the platform checks |
| [AGENTS.md](AGENTS.md) | Rules for agents and people who work on this repository |
| [Diagram assets](docs/assets/NOTICE.md) | The icons and logos in the diagrams, with their sources and licenses |

## License

P1 adds the license. The whole repository is under MIT and keeps Lauren Tan's copyright on the upstream skills. A `NOTICE` file says what came from upstream and at which commit.
