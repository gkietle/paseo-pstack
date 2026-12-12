import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { KNOWN_MODELS, familyOf, vendorOf } from "../shared/model-families.ts";
import {
  DEFAULT_ROLE_MODELS,
  NO_ROLE_MODELS,
  PANEL_ROLES,
  POOL_ROLE,
  ROLES,
  SINGLE_SEAT_ROLES,
  checkRoleModels,
  loadRoleModels,
  modelTarget,
  parseRoleModels,
  resolveRoleModels,
  resolveRolePlans,
  roleModelWarnings,
} from "../shared/role-models.ts";
import { pstackSettings } from "../shared/settings.ts";
import { INHERIT, assertRefused, claude, fable, gemini, gpt, mistral, opus, plain, roleModelsOf, sonnet } from "./role-models-helpers.ts";

/** Reads a stored settings document as Paseo's settings store does: it parses the values with the schema. */
async function loadSettings(values: unknown) {
  return pstackSettings.schema.safeParseAsync(values);
}

/** Every target a role resolves to, as stored forms: a panel's first targets, or a seat's whole order. */
function entriesOf(roleModels: unknown, role: (typeof ROLES)[number]): unknown[] {
  const resolved = resolveRoleModels(roleModelsOf(roleModels)).find((candidate) => candidate.role === role);
  assert.ok(resolved);
  return resolved.entries.map(plain);
}

describe("the roles", () => {
  it("are the single-seat roles, the judge pool and the panels, in pstack's order", () => {
    assert.deepEqual([...ROLES].sort(), [...SINGLE_SEAT_ROLES, POOL_ROLE, ...PANEL_ROLES].sort());
    assert.equal(ROLES.length, 9);
  });
});

describe("roleModels defaults", () => {
  it("equal pstack's step 5 defaults in setup-pstack, mapped to Paseo providers", () => {
    const opusAt = (thinking: string) => ({ provider: "claude", model: "claude-opus-5-5", thinking });
    const fableHigh = { provider: "claude", model: "claude-fable-5-2", thinking: "high" };
    const geminiXhigh = { provider: "antigravity", model: "gemini-4-neon", thinking: "xhigh" };
    assert.deepEqual(
      resolveRoleModels(NO_ROLE_MODELS).map(({ role, source, entries }) => [role, source, entries.map(plain)]),
      [
        ["feature, refactoring", "default", [opusAt("xhigh")]],
        ["bug-fix", "default", [opusAt("xhigh")]],
        ["perf-issue", "default", [opusAt("xhigh")]],
        ["hillclimb", "default", [opusAt("xhigh")]],
        ["judgment and prose", "default", [opusAt("xhigh")]],
        ["arena runners", "default", [fableHigh, opusAt("high"), geminiXhigh]],
        ["arena cross-judge pool", "default", [opusAt("high"), geminiXhigh]],
        ["swarm workers", "default", [opusAt("high")]],
        ["interrogate reviewers", "default", [fableHigh, opusAt("high"), geminiXhigh]],
      ],
    );
  });

  it("use only model IDs from the family table, so they give no warning", () => {
    for (const targets of Object.values(DEFAULT_ROLE_MODELS)) {
      for (const target of targets) {
        assert.equal(target.kind, "model");
        if (target.kind === "model") assert.equal(familyOf(target.model).kind, "known", target.model);
      }
    }
  });
});

describe("the roleModels document: accepted", () => {
  it("absent: every role keeps its default", async () => {
    const before = await loadSettings({ principles: "on", excludeLabels: ["role"] });
    assert.deepEqual(before.data, { principles: "on", excludeLabels: ["role"], coordinatorLabels: [], roleModels: {}, childMode: "no-wider" });
  });

  it("a role with an entry uses it, and every other role keeps its default", () => {
    const resolved = resolveRoleModels(roleModelsOf({ "swarm workers": [gpt] }));
    const swarm = resolved.find(({ role }) => role === "swarm workers");
    assert.deepEqual([swarm?.source, swarm?.entries.map(plain)], ["setting", [gpt]]);
    assert.equal(resolved.find(({ role }) => role === "bug-fix")?.source, "default");
  });

  it("inherit-parent in a single-seat role and beside a model in a panel", () => {
    assert.deepEqual(entriesOf({ "bug-fix": [INHERIT] }, "bug-fix"), [INHERIT]);
    assert.deepEqual(entriesOf({ "arena runners": [gemini, INHERIT] }, "arena runners"), [gemini, INHERIT]);
  });

  it("duplicate entries in a panel, each one a seat", () => {
    const values = { "arena runners": [opus, opus, gemini] };
    assert.deepEqual(entriesOf(values, "arena runners"), [opus, opus, gemini]);
    assert.deepEqual(roleModelWarnings(roleModelsOf(values)), []);
  });

  it("two table families, Fable and Opus among them, and a custom provider ID", () => {
    const values = {
      "interrogate reviewers": [fable, opus],
      "arena cross-judge pool": [{ ...gpt, provider: "claude-alt" }, sonnet],
    };
    assert.deepEqual(entriesOf(values, "arena cross-judge pool"), [{ ...gpt, provider: "claude-alt" }, sonnet]);
    assert.deepEqual(roleModelWarnings(roleModelsOf(values)), []);
  });

  it("model IDs with a dot, brackets or a slash", () => {
    const values = {
      "bug-fix": [claude("claude-opus-4-8[1m]")],
      "perf-issue": [{ provider: "codex", model: "anthropic/claude-opus-5-5", thinking: "high" }],
      hillclimb: [gpt],
    };
    assert.deepEqual(entriesOf(values, "bug-fix"), values["bug-fix"]);
    assert.deepEqual(entriesOf(values, "perf-issue"), values["perf-issue"]);
  });

  it("model IDs of printable ASCII that start with a letter or digit, such as every ID in the family table", () => {
    for (const model of [...Object.keys(KNOWN_MODELS), "mistral-large-3", "claude-fable-6", "o9", "vendor/model:v1.2"]) {
      assert.equal(modelTarget("claude", model, "high").model, model);
    }
  });

  it("parsing a stored document twice gives the same roles, as a save and a load both parse", () => {
    const values = { "arena runners": [opus, gemini], "bug-fix": [INHERIT, opus], default: [gpt] };
    assert.deepEqual(roleModelsOf(JSON.parse(JSON.stringify(values))), roleModelsOf(values));
  });
});

describe("the roleModels document: the new shapes", () => {
  it("a single-seat role takes a chain of two or more entries", () => {
    const roles = roleModelsOf({ "bug-fix": [opus, gpt, INHERIT] });
    assert.deepEqual(roles.chains["bug-fix"]?.map(plain), [opus, gpt, INHERIT]);
  });

  it("a profile entry has a profile ID and an optional thinking level", () => {
    const roles = roleModelsOf({ "swarm workers": [{ profile: "fast-worker" }, { profile: "fast-worker", thinking: "low" }] });
    assert.deepEqual(roles.chains["swarm workers"], [
      { kind: "profile", profile: "fast-worker", thinking: null },
      { kind: "profile", profile: "fast-worker", thinking: "low" },
    ]);
  });

  it("a panel seat is a bare entry, which is a chain of one, or a list, which is its chain", () => {
    const roles = roleModelsOf({ "interrogate reviewers": [[fable, opus, { profile: "fast-worker" }], gemini] });
    const seats = roles.seats["interrogate reviewers"] ?? [];
    assert.deepEqual(seats.map((chain) => chain.length), [3, 1]);
    assert.deepEqual(roleModelsOf({ "interrogate reviewers": [[fable], [gemini]] }), roleModelsOf({ "interrogate reviewers": [fable, gemini] }));
  });

  it("the judge pool's list is its try order", () => {
    const roles = roleModelsOf({ [POOL_ROLE]: [gemini, opus, gpt] });
    assert.deepEqual(roles.chains[POOL_ROLE]?.map(plain), [gemini, opus, gpt]);
  });

  it("a panel of profiles passes, because a profile has no family to check", () => {
    const values = { "arena runners": [{ profile: "fast-worker" }, { profile: "claude-alt" }] };
    assert.equal(checkRoleModels(values).kind, "ok");
    assert.deepEqual(roleModelWarnings(roleModelsOf(values)), [
      'roleModels "arena runners": the family table cannot show two model families here, so this panel may run on one family',
    ]);
  });

  it("the default list takes any target, with no family rule", () => {
    const roles = roleModelsOf({ default: [opus, sonnet, INHERIT, { profile: "fast-worker" }] });
    assert.equal(roles.default?.length, 4);
  });

  it("model IDs missing from the family table warn in every list, including the default list", () => {
    const values = { default: [mistral], "bug-fix": [opus, claude("claude-opus-6")] };
    assert.deepEqual(roleModelWarnings(roleModelsOf(values)), [
      'roleModels "default": model "mistral-large-3" is not in the family table, so its family is "mistral"',
      'roleModels "bug-fix": model "claude-opus-6" is not in the family table, so its family is "claude"',
    ]);
  });
});

describe("gpt-6.3-astra, Codex's default model on 2026-12-12", () => {
  const astra = { provider: "codex", model: "gpt-6.3-astra", thinking: "high" };

  it("is in the family table as gpt", () => {
    assert.deepEqual(familyOf("gpt-6.3-astra"), { kind: "known", family: "gpt" });
  });

  it("loads in the judge pool and the reviewers with no warning", () => {
    const values = { "arena cross-judge pool": [astra, opus], "interrogate reviewers": [astra, opus, gemini] };
    assert.deepEqual(loadRoleModels(values).warnings, []);
  });
});

describe("model IDs missing from the family table", () => {
  it("get the family before the first hyphen, or the whole ID", () => {
    assert.deepEqual(familyOf("claude-opus-5-5"), { kind: "known", family: "claude" });
    assert.deepEqual(familyOf("claude-fable-5-2"), { kind: "known", family: "claude-fable" });
    assert.deepEqual(familyOf("mistral-large-3"), { kind: "unknown", family: "mistral" });
    assert.deepEqual(familyOf("claude-fable-6"), { kind: "unknown", family: "claude" });
    assert.deepEqual(familyOf("o9"), { kind: "unknown", family: "o9" });
  });

  it("pass in a panel with a warning that names the model and its family", () => {
    const values = { "arena runners": [opus, mistral] };
    assert.deepEqual(roleModelWarnings(roleModelsOf(values)), [
      'roleModels "arena runners": model "mistral-large-3" is not in the family table, so its family is "mistral"',
    ]);
  });

  it("pass even when their prefix family matches the other entries, with a second warning", () => {
    const values = { "arena runners": [opus, claude("claude-fable-6")] };
    assert.deepEqual(roleModelWarnings(roleModelsOf(values)), [
      'roleModels "arena runners": model "claude-fable-6" is not in the family table, so its family is "claude"',
      'roleModels "arena runners": the family table cannot show two model families here, so this panel may run on one family',
    ]);
  });

  it("warn once per role and model, even when two seats hold the same model", () => {
    const values = { "arena runners": [opus, mistral, mistral] };
    assert.deepEqual(roleModelWarnings(roleModelsOf(values)), [
      'roleModels "arena runners": model "mistral-large-3" is not in the family table, so its family is "mistral"',
    ]);
  });

  it("warn in a single-seat role too", () => {
    assert.deepEqual(roleModelWarnings(roleModelsOf({ "bug-fix": [claude("claude-opus-6")] })), [
      'roleModels "bug-fix": model "claude-opus-6" is not in the family table, so its family is "claude"',
    ]);
  });

  it("a panel of one table family and inherit-parent passes with a warning", () => {
    assert.deepEqual(roleModelWarnings(roleModelsOf({ "interrogate reviewers": [opus, INHERIT] })), [
      'roleModels "interrogate reviewers": the family table cannot show two model families here, so this panel may run on one family',
    ]);
  });
});

describe("the vendor of a family", () => {
  it("counts Fable as Claude, and keeps Gemini and GPT apart", () => {
    assert.equal(vendorOf("claude-fable"), "claude");
    assert.equal(vendorOf("claude"), "claude");
    assert.notEqual(vendorOf("gemini"), vendorOf("claude"));
    assert.notEqual(vendorOf("gpt"), vendorOf("gemini"));
  });

  it("makes a family missing from the table its own vendor", () => {
    assert.equal(vendorOf("mistral"), "mistral");
    assert.equal(vendorOf("constructor"), "constructor");
  });

  it("is on every known step of a resolved role", () => {
    const plans = resolveRolePlans(roleModelsOf({ "bug-fix": [fable, mistral] }), []);
    const bugFix = plans.find(({ role }) => role === "bug-fix");
    assert.ok(bugFix && "seat" in bugFix);
    assert.deepEqual(
      [bugFix.seat.first.family, ...bugFix.seat.fallbacks.map(({ family }) => family)],
      [
        { kind: "known", family: "claude-fable", vendor: "claude" },
        { kind: "known", family: "mistral", vendor: "mistral" },
      ],
    );
  });
});

describe("the roleModels document: refused by the strict check, which a save runs", () => {
  it("a panel whose entries are all in one table family", () => {
    assertRefused(
      { "arena runners": [opus, sonnet] },
      'roleModels "arena runners": every entry is in model family "claude" (claude/claude-opus-5-5 high, claude/claude-sonnet-5-5 high); a panel role needs two model families',
    );
  });

  it("a panel whose first targets are one family, even with fallbacks in another", () => {
    assertRefused(
      { "arena runners": [[opus, gemini], [sonnet, gpt]] },
      'roleModels "arena runners": every entry is in model family "claude" (claude/claude-opus-5-5 high, claude/claude-sonnet-5-5 high); a panel role needs two model families',
    );
  });

  it("a one-family judge pool served by two providers, because the family comes from the model ID", () => {
    assertRefused(
      { [POOL_ROLE]: [opus, { provider: "antigravity", model: "claude-opus-5-5", thinking: "high" }] },
      'roleModels "arena cross-judge pool": every entry is in model family "claude" (claude/claude-opus-5-5 high, antigravity/claude-opus-5-5 high); a panel role needs two model families',
    );
  });

  it("a panel with one seat, even a model missing from the table", () => {
    assertRefused(
      { "interrogate reviewers": [mistral] },
      'roleModels "interrogate reviewers": 1 entry; a panel role needs at least two entries from two model families',
    );
    assertRefused(
      { "interrogate reviewers": [[opus, gemini]] },
      'roleModels "interrogate reviewers": 1 entry; a panel role needs at least two entries from two model families',
    );
  });

  it("a panel or a judge pool of only inherit-parent entries", () => {
    assertRefused(
      { "arena runners": [INHERIT, INHERIT] },
      'roleModels "arena runners": every entry is "inherit-parent", which is one model; a panel role needs two model families',
    );
    assertRefused(
      { [POOL_ROLE]: [INHERIT, INHERIT] },
      'roleModels "arena cross-judge pool": every entry is "inherit-parent", which is one model; a panel role needs two model families',
    );
  });

  it("an empty list, or an empty seat", () => {
    assertRefused({ "bug-fix": [] }, 'roleModels "bug-fix": the list is empty; remove the role to use its default');
    assertRefused({ "arena runners": [] }, 'roleModels "arena runners": the list is empty; remove the role to use its default');
    assertRefused({ "arena runners": [[], gemini, opus] }, 'roleModels "arena runners" seat 1: the list is empty');
  });

  it("an unknown role", () => {
    assertRefused(
      { "code review": [opus] },
      'roleModels: unknown role "code review". The roles are "feature, refactoring", "bug-fix", "perf-issue", "hillclimb", "judgment and prose", "arena runners", "arena cross-judge pool", "swarm workers", "interrogate reviewers"',
    );
  });

  it("a role name in another case", () => {
    const result = checkRoleModels({ "Bug-fix": [opus] });
    assert.equal(result.kind, "error");
    assert.match(result.kind === "error" ? result.messages.join("\n") : "", /^roleModels: unknown role "Bug-fix"\./);
  });

  it("roleModels that is not an object", () => {
    assertRefused([opus], "roleModels must be an object that maps role names to lists, got a list");
    assertRefused("arena", 'roleModels must be an object that maps role names to lists, got "arena"');
  });

  it("a role whose value is not a list", () => {
    assertRefused({ "bug-fix": opus }, 'roleModels "bug-fix" must be a list of entries, got an object');
    assertRefused({ default: opus }, 'roleModels "default" must be a list of entries, got an object');
  });

  it("a string entry other than inherit-parent", () => {
    assertRefused(
      { "bug-fix": ["auto"] },
      'roleModels "bug-fix" entry 1: "auto" is not an entry; use "inherit-parent", an object with provider, model and thinking, or an object with profile',
    );
  });

  it("an entry that is not a string or an object", () => {
    assertRefused({ "bug-fix": [7] }, 'roleModels "bug-fix" entry 1: must be an object, got number 7');
    assertRefused({ "bug-fix": [null] }, 'roleModels "bug-fix" entry 1: must be an object, got null');
  });

  it("a nested list inside a seat's list, and a list inside a chain", () => {
    assertRefused({ "arena runners": [[opus, [gemini]], gemini] }, 'roleModels "arena runners" seat 1 entry 2: must be an object, got a list');
    assertRefused({ "bug-fix": [[opus]] }, 'roleModels "bug-fix" entry 1: must be an object, got a list');
    assertRefused({ default: [[opus]] }, 'roleModels "default" entry 1: must be an object, got a list');
  });

  it("an entry with a missing key, an extra key, or a key that is not a string", () => {
    assertRefused(
      { "arena runners": [opus, { provider: "antigravity", model: "gemini-4-neon" }] },
      'roleModels "arena runners" entry 2: missing "thinking"',
    );
    assertRefused({ "bug-fix": [{ ...opus, thinkng: "high" }] }, 'roleModels "bug-fix" entry 1: unknown key "thinkng"');
    assertRefused({ "bug-fix": [{ ...opus, thinking: 3 }] }, 'roleModels "bug-fix" entry 1: "thinking" must be a string, got number 3');
  });

  it("a profile entry with a missing ID, an extra key, or a bad thinking level", () => {
    assertRefused({ "bug-fix": [{ profile: "" }] }, 'roleModels "bug-fix" entry 1: profile "" must be letters, digits, hyphens and underscores, starting with a letter or digit');
    assertRefused({ "bug-fix": [{ profile: "fast-worker", model: "x" }] }, 'roleModels "bug-fix" entry 1: unknown key "model"');
    assertRefused({ "bug-fix": [{ profile: "fast-worker", provider: "claude" }] }, 'roleModels "bug-fix" entry 1: unknown key "provider"');
    assertRefused(
      { "bug-fix": [{ profile: "fast-worker", thinking: "Extra High" }] },
      'roleModels "bug-fix" entry 1: thinking "Extra High" must be a lowercase thinking option ID, such as high',
    );
  });

  it("a model ID with a control character or a character outside ASCII", () => {
    for (const character of ["\x1b", "\x7f", "é"]) {
      const model = `claude-opus-5-5${character}`;
      assertRefused(
        { "bug-fix": [claude(model)] },
        `roleModels "bug-fix" entry 1: model ${JSON.stringify(model)} must start with a letter or digit and hold only printable ASCII, with no space or comma`,
      );
    }
  });

  it("a provider, model or thinking ID outside its format", () => {
    assertRefused(
      { "bug-fix": [{ ...opus, provider: "Claude" }] },
      'roleModels "bug-fix" entry 1: provider "Claude" must be lowercase letters, digits and hyphens',
    );
    assertRefused(
      { "bug-fix": [claude("claude opus")] },
      'roleModels "bug-fix" entry 1: model "claude opus" must start with a letter or digit and hold only printable ASCII, with no space or comma',
    );
    assertRefused(
      { "bug-fix": [claude("")] },
      'roleModels "bug-fix" entry 1: model "" must start with a letter or digit and hold only printable ASCII, with no space or comma',
    );
    assertRefused(
      { "bug-fix": [claude("claude-opus-5-5", "Extra High")] },
      'roleModels "bug-fix" entry 1: thinking "Extra High" must be a lowercase thinking option ID, such as high',
    );
  });

  it("reports every broken part, one message each", () => {
    assertRefused(
      { "bug-fix": [], default: [], "arena runners": [opus, sonnet] },
      [
        'roleModels "bug-fix": the list is empty; remove the role to use its default',
        'roleModels "default": the list is empty; remove the key instead',
        'roleModels "arena runners": every entry is in model family "claude" (claude/claude-opus-5-5 high, claude/claude-sonnet-5-5 high); a panel role needs two model families',
      ].join("\n"),
    );
  });
});

describe("retired role names", () => {
  const retired = [
    "bug-fix, perf-issue",
    "hardest tasks",
    "how explorer",
    "how explainer",
    "how critics",
    "why investigators",
    "why synthesizer",
    "reflect tooling",
    "reflect judgment, divergent, synthesizer",
    "architect runners",
  ];

  for (const name of retired) {
    it(`"${name}" is accepted by the strict check, changes no role, and gets a warning that names it`, () => {
      const roles = roleModelsOf({ [name]: [gpt] });
      assert.deepEqual(resolveRoleModels(roles), resolveRoleModels(NO_ROLE_MODELS));
      assert.deepEqual(roleModelWarnings(roles), [
        `roleModels "${name}" is a retired pstack role and changes no role. Move its entries to a current role.`,
      ]);
    });
  }

  it("sits beside the current role it resembles without changing it, whatever its value", () => {
    const values = { "architect runners": "anything", "arena runners": [gpt, gemini] };
    assert.deepEqual(entriesOf(values, "arena runners"), [gpt, gemini]);
  });
});

describe("the lenient view: a stored document that breaks its contract", () => {
  const defaultsFor = (roles: Parameters<typeof resolveRoleModels>[0]) =>
    resolveRoleModels(roles).filter(({ source }) => source === "default").length;

  it("keeps a valid role and gives a role with a malformed entry its default, with a warning", () => {
    const loaded = loadRoleModels({ "swarm workers": [gpt], "bug-fix": [{ provider: "claude", model: "claude-opus-5-5" }] });
    assert.deepEqual(loaded.roles.chains["swarm workers"]?.map(plain), [gpt]);
    assert.equal(loaded.roles.chains["bug-fix"], undefined);
    assert.deepEqual(loaded.warnings, ['roleModels "bug-fix" entry 1: missing "thinking". The default is used for "bug-fix".']);
  });

  it("gives a one-family panel its default, the value a save refuses", () => {
    const raw = { "arena runners": [opus, sonnet] };
    const loaded = loadRoleModels(raw);
    assert.deepEqual(loaded.roles.seats, {});
    assert.equal(loaded.warnings.length, 1);
    assert.match(loaded.warnings[0] ?? "", /^roleModels "arena runners": every entry is in model family "claude".*\. The default is used for "arena runners"\.$/);
    assert.equal(checkRoleModels(raw).kind, "error");
  });

  it("names each broken role once, with all its messages, and each valid role keeps its value", () => {
    const loaded = loadRoleModels({ "bug-fix": [{ ...opus, thinkng: "x", thinking: 3 }], hillclimb: [gpt], "perf-issue": [] });
    assert.deepEqual(Object.keys(loaded.roles.chains), ["hillclimb"]);
    assert.deepEqual(loaded.warnings, [
      'roleModels "bug-fix" entry 1: "thinking" must be a string, got number 3; roleModels "bug-fix" entry 1: unknown key "thinkng". The default is used for "bug-fix".',
      'roleModels "perf-issue": the list is empty; remove the role to use its default. The default is used for "perf-issue".',
    ]);
  });

  it("gives every role its default, with one warning, when roleModels is not an object", () => {
    for (const raw of [[opus], "arena", 7, null]) {
      const loaded = loadRoleModels(raw);
      assert.deepEqual(loaded.roles, NO_ROLE_MODELS);
      assert.equal(defaultsFor(loaded.roles), 9);
      assert.equal(loaded.warnings.length, 1);
      assert.match(loaded.warnings[0] ?? "", /^roleModels must be an object that maps role names to lists, got .*\. Every role uses its default\.$/);
    }
  });

  it("ignores an unknown role with a warning, and keeps the rest", () => {
    const loaded = loadRoleModels({ "code review": [opus], hillclimb: [gpt] });
    assert.deepEqual(Object.keys(loaded.roles.chains), ["hillclimb"]);
    assert.match(loaded.warnings[0] ?? "", /^roleModels: unknown role "code review"\. The roles are .*\. It is ignored\.$/);
  });

  it("drops a broken default list, with a warning, and keeps the roles", () => {
    const loaded = loadRoleModels({ default: [], hillclimb: [gpt] });
    assert.equal(loaded.roles.default, null);
    assert.deepEqual(Object.keys(loaded.roles.chains), ["hillclimb"]);
    assert.deepEqual(loaded.warnings, ['roleModels "default": the list is empty; remove the key instead. There is no default list.']);
  });

  it("puts the fallback warnings before the valid roles' model-table warnings", () => {
    const loaded = loadRoleModels({ "bug-fix": [], hillclimb: [claude("claude-opus-6")] });
    assert.equal(loaded.warnings.length, 2);
    assert.match(loaded.warnings[0] ?? "", /^roleModels "bug-fix": the list is empty/);
    assert.match(loaded.warnings[1] ?? "", /^roleModels "hillclimb": model "claude-opus-6" is not in the family table/);
  });

  it("names a retired role with its own warning, whatever its value", () => {
    const loaded = loadRoleModels({ "hardest tasks": "anything" });
    assert.deepEqual(loaded.roles.retired, ["hardest tasks"]);
    assert.deepEqual(loaded.warnings, ['roleModels "hardest tasks" is a retired pstack role and changes no role. Move its entries to a current role.']);
  });

  it("returns the same roles and no warning for a valid document, and parseRoleModels reports no problem", () => {
    const raw = { "arena runners": [opus, gemini], "bug-fix": [INHERIT] };
    const loaded = loadRoleModels(raw);
    assert.deepEqual(loaded.roles, roleModelsOf(raw));
    assert.deepEqual(loaded.warnings, []);
    assert.deepEqual(parseRoleModels(raw).problems, []);
  });
});

describe("the targets of a role in the role models file as it is until S2", () => {
  it("lists a panel's first targets and a single-seat role's whole order, marked setting when the user chose them", () => {
    const resolved = resolveRoleModels(roleModelsOf({ default: [gpt], "bug-fix": [opus], "arena runners": [[fable, opus], gemini] }));
    const line = (role: string) => {
      const found = resolved.find((candidate) => candidate.role === role);
      return [found?.source, found?.entries.map(plain)];
    };
    assert.deepEqual(line("bug-fix"), ["setting", [opus, gpt]]);
    assert.deepEqual(line("hillclimb"), ["setting", [gpt]]);
    assert.deepEqual(line("arena runners"), ["setting", [fable, gemini]]);
    assert.deepEqual(line("interrogate reviewers"), ["default", [fable, opus, gemini]]);
  });
});
