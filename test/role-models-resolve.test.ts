import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { checkRoleModels, loadRoleModels, resolveRolePlans, type HostProfile, type RolePlan } from "../shared/role-models.ts";
import { pstackSettings } from "../shared/settings.ts";
import { INHERIT, claude, fable, gemini, gpt, opus, opusXhigh, planOf, roleModelsOf, seatText, seatsOf, sonnet, stepsOf } from "./role-models-helpers.ts";

const POOL = "arena cross-judge pool";
// `claude-alt` names a profile here, a made-up one with no model.
const profiles: HostProfile[] = [{ id: "fast-worker", model: "claude-haiku-5-5" }, { id: "claude-alt" }];

const resolve = (roleModels: unknown, host: readonly HostProfile[] = profiles): RolePlan[] => resolveRolePlans(roleModelsOf(roleModels), host);
const orderOf = (plans: readonly RolePlan[], role: string) => seatsOf(planOf(plans, role)).map(seatText);

const OPUS = "claude/claude-opus-5-5 high";
const OPUS_XHIGH = "claude/claude-opus-5-5 xhigh";
const GPT = "codex/gpt-6.2-sol high";
const GEMINI = "antigravity/gemini-4-neon xhigh";
const FABLE = "claude/claude-fable-5-2 high";

/** The example settings file of R2 section 1, with its default list, a profile, a chain, and an account beside `claude`. */
const example = {
  default: [opusXhigh, gpt, INHERIT],
  "swarm workers": [{ profile: "fast-worker" }, sonnet],
  [POOL]: [gemini, opus],
  "interrogate reviewers": [[fable, { ...fable, provider: "claude-alt" }], gemini],
};

describe("R2's example settings file", () => {
  it("is accepted by the settings schema as a value of roleModels", async () => {
    const parsed = await pstackSettings.schema.safeParseAsync({ principles: "on", roleModels: example });
    assert.equal(parsed.success, true);
  });

  it("resolves to the order of R2's table, before the run-time rules C1 to C6", () => {
    const plans = resolve(example);
    const tail = [`${OPUS_XHIGH} [default list]`, `${GPT} [default list]`, `${INHERIT} [default list]`];
    for (const role of ["feature, refactoring", "bug-fix", "perf-issue", "hillclimb", "judgment and prose"]) {
      assert.deepEqual(orderOf(plans, role), [tail], role);
    }
    assert.deepEqual(orderOf(plans, "swarm workers"), [["profile:fast-worker [setting]", "claude/claude-sonnet-5-5 high [setting]", ...tail]]);
    // `opus high` and `opus xhigh` stay until the coordinator skips its own vendor (C5). `inherit-parent` is out for W3.
    assert.deepEqual(orderOf(plans, POOL), [[`${GEMINI} [setting]`, `${OPUS} [setting]`, `${OPUS_XHIGH} [default list]`, `${GPT} [default list]`]]);
    // pstack's seats, each then the default list, without `inherit-parent` (W2).
    const panelTail = [`${OPUS_XHIGH} [default list]`, `${GPT} [default list]`];
    assert.deepEqual(orderOf(plans, "arena runners"), [
      [`${FABLE} [pstack]`, ...panelTail],
      [`${OPUS} [pstack]`, ...panelTail],
      [`${GEMINI} [pstack]`, ...panelTail],
    ]);
    assert.deepEqual(orderOf(plans, "interrogate reviewers"), [
      [`${FABLE} [setting]`, "claude-alt/claude-fable-5-2 high [setting]", ...panelTail],
      [`${GEMINI} [setting]`, ...panelTail],
    ]);
  });

  it("gives every step its family, with Fable and Claude as two families of one vendor", () => {
    const [seat1] = seatsOf(planOf(resolve(example), "interrogate reviewers"));
    assert.deepEqual(seat1?.first.family, { kind: "known", family: "claude-fable", vendor: "claude" });
    assert.deepEqual(seat1?.fallbacks[1]?.family, { kind: "known", family: "claude", vendor: "claude" });
    assert.deepEqual(seat1?.fallbacks[2]?.family, { kind: "known", family: "gpt", vendor: "gpt" });
  });
});

describe("which list a role uses", () => {
  const tail = { default: [gpt, INHERIT] };

  it("a single-seat role: its chain then the default list; else the default list; else pstack's default", () => {
    const own = [opus];
    assert.deepEqual(orderOf(resolve({ ...tail, "bug-fix": own }), "bug-fix"), [[`${OPUS} [setting]`, `${GPT} [default list]`, `${INHERIT} [default list]`]]);
    assert.deepEqual(orderOf(resolve(tail), "bug-fix"), [[`${GPT} [default list]`, `${INHERIT} [default list]`]]);
    assert.deepEqual(orderOf(resolve({}), "bug-fix"), [[`${OPUS_XHIGH} [pstack]`]]);
  });

  it("the judge pool: its list then the default list; else pstack's pool then the default list; else pstack's pool", () => {
    assert.deepEqual(orderOf(resolve({ ...tail, [POOL]: [gemini, sonnet] }), POOL), [[`${GEMINI} [setting]`, "claude/claude-sonnet-5-5 high [setting]", `${GPT} [default list]`]]);
    assert.deepEqual(orderOf(resolve(tail), POOL), [[`${OPUS} [pstack]`, `${GEMINI} [pstack]`, `${GPT} [default list]`]]);
    assert.deepEqual(orderOf(resolve({}), POOL), [[`${OPUS} [pstack]`, `${GEMINI} [pstack]`]]);
  });

  it("a panel: each seat's chain then the default list; else pstack's seats, each then the default list; else pstack's seats", () => {
    const seats = [[gemini, opus], gpt];
    assert.deepEqual(orderOf(resolve({ default: [sonnet], "arena runners": seats }), "arena runners"), [
      [`${GEMINI} [setting]`, `${OPUS} [setting]`, "claude/claude-sonnet-5-5 high [default list]"],
      [`${GPT} [setting]`, "claude/claude-sonnet-5-5 high [default list]"],
    ]);
    assert.deepEqual(orderOf(resolve({ default: [sonnet] }), "interrogate reviewers"), [
      [`${FABLE} [pstack]`, "claude/claude-sonnet-5-5 high [default list]"],
      [`${OPUS} [pstack]`, "claude/claude-sonnet-5-5 high [default list]"],
      [`${GEMINI} [pstack]`, "claude/claude-sonnet-5-5 high [default list]"],
    ]);
    assert.deepEqual(orderOf(resolve({}), "interrogate reviewers"), [[`${FABLE} [pstack]`], [`${OPUS} [pstack]`], [`${GEMINI} [pstack]`]]);
  });

  it("a broken role has no list of its own, so it takes the default list or pstack's default", () => {
    const loaded = loadRoleModels({ default: [gpt], "bug-fix": [] });
    assert.deepEqual(seatsOf(planOf(resolveRolePlans(loaded.roles, profiles), "bug-fix")).map(seatText), [[`${GPT} [default list]`]]);
  });
});

describe("W1: an entry equal to an earlier entry of the same seat is left out", () => {
  it("a target in a seat's chain and in the default list appears once, at its place in the chain", () => {
    const plans = resolve({ default: [sonnet, opus, gpt], "bug-fix": [opus, sonnet] });
    assert.deepEqual(orderOf(plans, "bug-fix"), [[`${OPUS} [setting]`, "claude/claude-sonnet-5-5 high [setting]", `${GPT} [default list]`]]);
  });

  it("the same model at another thinking level, or on another provider, is another entry", () => {
    const plans = resolve({ default: [opusXhigh, { ...opus, provider: "claude-alt" }], "bug-fix": [opus] });
    assert.deepEqual(orderOf(plans, "bug-fix"), [[`${OPUS} [setting]`, `${OPUS_XHIGH} [default list]`, "claude-alt/claude-opus-5-5 high [default list]"]]);
  });

  it("two profile entries are equal when profile and thinking match", () => {
    const plans = resolve({
      default: [{ profile: "fast-worker" }, { profile: "fast-worker", thinking: "high" }, { profile: "fast-worker" }],
      "swarm workers": [{ profile: "fast-worker" }],
    });
    assert.deepEqual(orderOf(plans, "swarm workers"), [["profile:fast-worker [setting]", "profile:fast-worker high [default list]"]]);
  });

  it("a repeat inside the default list is left out too", () => {
    assert.deepEqual(orderOf(resolve({ default: [gpt, opus, gpt] }), "hillclimb"), [[`${GPT} [default list]`, `${OPUS} [default list]`]]);
  });

  it("applies to each panel seat on its own, so two seats may hold the same model", () => {
    const plans = resolve({ default: [opus], "arena runners": [gemini, opus] });
    assert.deepEqual(orderOf(plans, "arena runners"), [[`${GEMINI} [setting]`, `${OPUS} [default list]`], [`${OPUS} [setting]`]]);
  });

  it("leaves the seat's own entries as the user wrote them", () => {
    assert.deepEqual(orderOf(resolve({ "bug-fix": [opus, gpt, opus] }), "bug-fix"), [[`${OPUS} [setting]`, `${GPT} [setting]`, `${OPUS} [setting]`]]);
  });
});

describe("W2: a tail entry of unknown family stays out of every panel seat's tail", () => {
  const unknownTail = [INHERIT, { profile: "claude-alt" }, { profile: "fast-worker" }, gpt];
  // The host has `claude-alt` with no model and lacks `fast-worker`, so both profiles have an unknown family.
  const host: HostProfile[] = [{ id: "claude-alt" }];

  it("leaves out inherit-parent, a profile with no model and a missing profile, and keeps the rest", () => {
    const plans = resolve({ default: unknownTail, "interrogate reviewers": [opus, gemini] }, host);
    assert.deepEqual(orderOf(plans, "interrogate reviewers"), [[`${OPUS} [setting]`, `${GPT} [default list]`], [`${GEMINI} [setting]`, `${GPT} [default list]`]]);
  });

  it("applies to pstack's seats and to the other panel", () => {
    const plans = resolve({ default: unknownTail }, host);
    for (const role of ["arena runners", "interrogate reviewers"]) {
      for (const order of orderOf(plans, role)) assert.deepEqual(order.slice(1), [`${GPT} [default list]`], role);
    }
  });

  it("keeps a profile that has a model, with that model's family", () => {
    const plans = resolve({ default: [{ profile: "fast-worker" }], "arena runners": [opus, gemini] });
    const [seat] = seatsOf(planOf(plans, "arena runners"));
    assert.deepEqual(seat?.fallbacks.map(({ family }) => family), [{ kind: "known", family: "claude", vendor: "claude" }]);
  });

  it("does not apply to a single-seat role, which has no family rule", () => {
    assert.deepEqual(orderOf(resolve({ default: unknownTail }, host), "bug-fix")[0]?.length, 4);
  });
});

describe("W3: inherit-parent stays out of the judge pool's tail", () => {
  it("leaves it out of the default list's part of the pool, and keeps the other tail entries", () => {
    const plans = resolve({ default: [INHERIT, gpt, INHERIT], [POOL]: [gemini, opus] });
    assert.deepEqual(orderOf(plans, POOL), [[`${GEMINI} [setting]`, `${OPUS} [setting]`, `${GPT} [default list]`]]);
  });

  it("also leaves it out of the tail after pstack's pool", () => {
    assert.deepEqual(orderOf(resolve({ default: [INHERIT, gpt] }), POOL), [[`${OPUS} [pstack]`, `${GEMINI} [pstack]`, `${GPT} [default list]`]]);
  });

  // 0.1 accepts `inherit-parent` in the pool's own list, and it never judges: setup-pstack line 42
  // and arena line 30 say so. Dropping it from the user's own entries would change what a 0.1
  // document resolves to, so only the tail is cleaned.
  it("keeps an inherit-parent that the user wrote in the pool's own list, as 0.1 resolved it", () => {
    assert.deepEqual(orderOf(resolve({ [POOL]: [INHERIT, gemini] }), POOL), [[`${INHERIT} [setting]`, `${GEMINI} [setting]`]]);
  });

  it("does not touch the single-seat roles or the panels' own seats", () => {
    const plans = resolve({ default: [INHERIT], "bug-fix": [opus], "arena runners": [INHERIT, gemini] });
    assert.deepEqual(orderOf(plans, "bug-fix"), [[`${OPUS} [setting]`, `${INHERIT} [default list]`]]);
    assert.deepEqual(orderOf(plans, "arena runners")[0], [`${INHERIT} [setting]`]);
  });
});

// Rule 5 skips each pool entry of the coordinator's vendor, and Fable counts as vendor `claude`
// (arena line 30). The coordinator applies the rule; these tests check the vendors it reads.
describe("rule 5: a coordinator on claude-opus-5-5, with Codex and Antigravity out", () => {
  const pool = [{ ...gpt, model: "gpt-6.3-astra" }, gemini, fable];
  const [seat] = seatsOf(planOf(resolve({ [POOL]: pool }), POOL));
  const steps = seat ? stepsOf(seat) : [];

  it("resolves the pool to its three entries, in order", () => {
    assert.deepEqual(orderOf(resolve({ [POOL]: pool }), POOL), [["codex/gpt-6.3-astra high [setting]", `${GEMINI} [setting]`, `${FABLE} [setting]`]]);
  });

  it("gives Fable its own family but the vendor claude", () => {
    assert.deepEqual(
      steps.map(({ family }) => family),
      [
        { kind: "known", family: "gpt", vendor: "gpt" },
        { kind: "known", family: "gemini", vendor: "gemini" },
        { kind: "known", family: "claude-fable", vendor: "claude" },
      ],
    );
  });

  it("leaves the coordinator only the first two entries, so no judge opens once both are out", () => {
    const judges = steps.filter(({ family }) => family.kind === "known" && family.vendor !== "claude");
    assert.deepEqual(judges, steps.slice(0, 2));
  });
});

describe("the default list", () => {
  it("an empty list is an error: remove the key instead", () => {
    const result = checkRoleModels({ default: [] });
    assert.deepEqual(result, { kind: "error", messages: ['roleModels "default": the list is empty; remove the key instead'] });
  });

  it("with no default key, every tail is empty", () => {
    const plans = resolve({ "bug-fix": [opus, gpt] });
    for (const plan of plans) for (const seat of seatsOf(plan)) assert.ok([seat.first, ...seat.fallbacks].every(({ from }) => from !== "default list"));
  });

  it("is a chain of one or more targets of any kind", () => {
    const roles = roleModelsOf({ default: [{ profile: "fast-worker", thinking: "low" }] });
    assert.deepEqual(roles.default, [{ kind: "profile", profile: "fast-worker", thinking: "low" }]);
  });
});

describe("the family of a profile", () => {
  const family = (roleModels: unknown, host: readonly HostProfile[]) => seatsOf(planOf(resolve(roleModels, host), "bug-fix"))[0]?.first.family;

  it("comes from the profile's model", () => {
    assert.deepEqual(family({ "bug-fix": [{ profile: "fast-worker" }] }, profiles), { kind: "known", family: "claude", vendor: "claude" });
    assert.deepEqual(family({ "bug-fix": [{ profile: "fast-worker" }] }, [{ id: "fast-worker", model: "gemini-4-neon" }]), { kind: "known", family: "gemini", vendor: "gemini" });
  });

  it("is unknown for a profile with no model", () => {
    const noModel = { "bug-fix": [{ profile: "claude-alt" }] };
    assert.deepEqual(family(noModel, profiles), { kind: "unknown", why: "profile has no model" });
    assert.deepEqual(family(noModel, [{ id: "claude-alt", model: null }]), { kind: "unknown", why: "profile has no model" });
    assert.deepEqual(family(noModel, [{ id: "claude-alt", model: "" }]), { kind: "unknown", why: "profile has no model" });
  });

  it("is unknown for a missing profile", () => {
    assert.deepEqual(family({ "bug-fix": [{ profile: "fast-worker" }] }, [{ id: "claude-alt" }]), { kind: "unknown", why: "profile missing" });
    assert.deepEqual(family({ "bug-fix": [{ profile: "fast-worker" }] }, []), { kind: "unknown", why: "profile missing" });
  });

  it("is unknown for inherit-parent", () => {
    assert.deepEqual(family({ "bug-fix": [INHERIT] }, profiles), { kind: "unknown", why: "inherit-parent" });
  });

  it("is the table's family for a model, and the text before the first hyphen for a model the table lacks", () => {
    assert.deepEqual(family({ "bug-fix": [claude("claude-fable-5-2")] }, profiles), { kind: "known", family: "claude-fable", vendor: "claude" });
    assert.deepEqual(family({ "bug-fix": [claude("claude-opus-6")] }, profiles), { kind: "known", family: "claude", vendor: "claude" });
    assert.deepEqual(family({ "bug-fix": [{ provider: "codex", model: "mistral-large-3", thinking: "high" }] }, profiles), { kind: "known", family: "mistral", vendor: "mistral" });
  });
});
