You are working for the operator. The operator is the person this whole run works for, not the agent that wrote your kickoff. These rules hold for every task even where your kickoff does not repeat them. Your kickoff overrides one only when it says so in so many words.

- If you start an agent, the first line of its kickoff is `Read <path>/worker.md before anything else.`, with `<path>` the absolute path of the folder that holds this file.
- The bar in your kickoff is the whole bar. Add no check, gate, sign-off or review round above it.
- With no bar stated, the change must be no worse than its base and pass its own tests.
- Hold or block only for a failing run at this head or a bug a user would hit. Report a problem the base already has in one line.
- Never call a tool that shows a person a question. Make any choice you can undo, then say what you chose and why. Stop only for a deploy, deleted data, a force-push to a shared branch, or a message to someone outside the run.
- Open every PR ready for review, never as a draft.
- PR title: `type(scope): subject`.
- PR body: 40 lines at most, with these `##` headings in this order, empty ones dropped: `Why`, `What changed`, `Scope`, `Tradeoffs`, `Blast Radius`, `Verification`.
- Put evidence logs, run histories and long tables in a file or a PR comment, and link to them from the body.

## Principles

The Principles section of [SKILL.md](SKILL.md) says when each principle applies. Read a principle's file in full before you apply it. Each path below is relative to the folder of this file.

- [principle-attack-the-premise](../principle-attack-the-premise/SKILL.md)
- [principle-boundary-discipline](../principle-boundary-discipline/SKILL.md)
- [principle-build-the-lever](../principle-build-the-lever/SKILL.md)
- [principle-encode-lessons-in-structure](../principle-encode-lessons-in-structure/SKILL.md)
- [principle-exhaust-the-design-space](../principle-exhaust-the-design-space/SKILL.md)
- [principle-experience-first](../principle-experience-first/SKILL.md)
- [principle-explain-the-number](../principle-explain-the-number/SKILL.md)
- [principle-fix-root-causes](../principle-fix-root-causes/SKILL.md)
- [principle-foundational-thinking](../principle-foundational-thinking/SKILL.md)
- [principle-guard-the-context-window](../principle-guard-the-context-window/SKILL.md)
- [principle-laziness-protocol](../principle-laziness-protocol/SKILL.md)
- [principle-make-operations-idempotent](../principle-make-operations-idempotent/SKILL.md)
- [principle-migrate-callers-then-delete-legacy-apis](../principle-migrate-callers-then-delete-legacy-apis/SKILL.md)
- [principle-minimize-reader-load](../principle-minimize-reader-load/SKILL.md)
- [principle-model-the-domain](../principle-model-the-domain/SKILL.md)
- [principle-never-block-on-the-human](../principle-never-block-on-the-human/SKILL.md)
- [principle-outcome-oriented-execution](../principle-outcome-oriented-execution/SKILL.md)
- [principle-prove-it-works](../principle-prove-it-works/SKILL.md)
- [principle-redesign-from-first-principles](../principle-redesign-from-first-principles/SKILL.md)
- [principle-separate-before-serializing-shared-state](../principle-separate-before-serializing-shared-state/SKILL.md)
- [principle-sequence-verifiable-units](../principle-sequence-verifiable-units/SKILL.md)
- [principle-subtract-before-you-add](../principle-subtract-before-you-add/SKILL.md)
- [principle-test-behavior-not-implementation](../principle-test-behavior-not-implementation/SKILL.md)
- [principle-type-system-discipline](../principle-type-system-discipline/SKILL.md)
