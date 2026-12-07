import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { familyOf } from "../shared/model-families.ts";
import { resolveRoleModels, roleModelWarnings, type RoleModels } from "../shared/role-models.ts";
import { pstackSettings } from "../shared/settings.ts";

type Load = { status: "ready"; values: z.output<typeof pstackSettings.schema> } | { status: "invalid"; error: string };

/**
 * Reads a stored document as Paseo 0.19's settings store does: it parses the values with the
 * schema and reports the issue messages, joined by newlines, without their paths
 * (packages/server/src/server/plugins/settings/index.ts).
 */
async function load(values: unknown): Promise<Load> {
  const parsed = await pstackSettings.schema.safeParseAsync(values);
  return parsed.success
    ? { status: "ready", values: parsed.data }
    : { status: "invalid", error: parsed.error.issues.map((issue) => issue.message).join("\n") };
}

/**
 * Saves values as the settings screen does: Paseo's client parses them with the schema before it
 * sends them, and the server parses what it receives again before it writes.
 */
async function save(values: unknown): Promise<Load> {
  const client = await load(values);
  return client.status === "ready" ? load(JSON.parse(JSON.stringify(client.values))) : client;
}

const doc = (roleModels: unknown) => ({ principles: "on", excludeLabels: [], roleModels });
const claude = (model: string, thinking = "high") => ({ provider: "claude", model, thinking });
const opus = claude("claude-opus-5-5");
const sonnet = claude("claude-sonnet-5-5");
const fable = claude("claude-fable-5-2");
const gemini = { provider: "antigravity", model: "gemini-4-neon", thinking: "xhigh" };
const gpt = { provider: "codex-second", model: "gpt-6.2-sol", thinking: "high" };

async function roleModelsOf(roleModels: unknown): Promise<RoleModels> {
  const result = await load(doc(roleModels));
  assert.equal(result.status, "ready", result.status === "invalid" ? result.error : "");
  return result.status === "ready" ? result.values.roleModels : {};
}

/** Each case fails both ways a document reaches the plugin, with this exact message. */
async function assertRefused(roleModels: unknown, message: string) {
  for (const path of [load, save]) {
    assert.deepEqual(await path(doc(roleModels)), { status: "invalid", error: message });
  }
}

describe("roleModels defaults", () => {
  it("equal pstack's step 5 defaults in setup-pstack, mapped to Paseo providers", async () => {
    const opusAt = (thinking: string) => ({ provider: "claude", model: "claude-opus-5-5", thinking });
    const fableHigh = { provider: "claude", model: "claude-fable-5-2", thinking: "high" };
    const geminiXhigh = { provider: "antigravity", model: "gemini-4-neon", thinking: "xhigh" };
    const resolved = resolveRoleModels(await roleModelsOf(undefined));
    assert.deepEqual(
      resolved.map(({ role, source, entries }) => [role, source, entries]),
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
    for (const { entries } of resolveRoleModels({})) {
      for (const entry of entries) {
        if (entry !== "inherit-parent") assert.equal(familyOf(entry.model).kind, "known", entry.model);
      }
    }
  });
});

describe("the roleModels document: accepted", () => {
  it("absent: every role keeps its default", async () => {
    const before = await load({ principles: "on", excludeLabels: ["role"] });
    assert.deepEqual(before, { status: "ready", values: { principles: "on", excludeLabels: ["role"], roleModels: {} } });
  });

  it("a role with an entry uses it, and every other role keeps its default", async () => {
    const resolved = resolveRoleModels(await roleModelsOf({ "swarm workers": [gpt] }));
    const swarm = resolved.find(({ role }) => role === "swarm workers");
    const bugFix = resolved.find(({ role }) => role === "bug-fix");
    assert.deepEqual(swarm, { role: "swarm workers", source: "setting", entries: [gpt] });
    assert.equal(bugFix?.source, "default");
  });

  it("inherit-parent in a non-panel role and beside a model in a panel", async () => {
    const values = { "bug-fix": ["inherit-parent"], "arena runners": [gemini, "inherit-parent"] };
    assert.deepEqual(await roleModelsOf(values), values);
  });

  it("duplicate entries in a panel, each one a seat", async () => {
    const values = { "arena runners": [opus, opus, gemini] };
    assert.deepEqual(await roleModelsOf(values), values);
    assert.deepEqual(roleModelWarnings(await roleModelsOf(values)), []);
  });

  it("two table families, Fable and Opus among them, and a provider ID with an account suffix", async () => {
    const values = { "interrogate reviewers": [fable, opus], "arena cross-judge pool": [gpt, sonnet] };
    assert.deepEqual(await roleModelsOf(values), values);
    assert.deepEqual(roleModelWarnings(await roleModelsOf(values)), []);
  });

  it("model IDs with a dot, brackets or a slash", async () => {
    const values = {
      "bug-fix": [claude("claude-opus-4-8[1m]")],
      "perf-issue": [{ provider: "opencode", model: "anthropic/claude-opus-5-5", thinking: "high" }],
      hillclimb: [gpt],
    };
    assert.deepEqual(await roleModelsOf(values), values);
  });

  it("parsing its own output gives the same output, as Paseo's client and server both parse", async () => {
    const values = { "arena runners": [opus, gemini], "bug-fix": ["inherit-parent"] };
    assert.deepEqual(await save(doc(values)), await load(doc(values)));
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

  it("pass in a panel with a warning that names the model and its family", async () => {
    const values = { "arena runners": [opus, { provider: "acme", model: "mistral-large-3", thinking: "high" }] };
    for (const path of [load, save]) assert.equal((await path(doc(values))).status, "ready");
    assert.deepEqual(roleModelWarnings(await roleModelsOf(values)), [
      'roleModels "arena runners": model "mistral-large-3" is not in the family table, so its family is "mistral"',
    ]);
  });

  it("pass even when their prefix family matches the other entries, with a second warning", async () => {
    const values = { "arena runners": [opus, claude("claude-fable-6")] };
    assert.equal((await save(doc(values))).status, "ready");
    assert.deepEqual(roleModelWarnings(await roleModelsOf(values)), [
      'roleModels "arena runners": model "claude-fable-6" is not in the family table, so its family is "claude"',
      'roleModels "arena runners": the family table cannot show two model families here, so this panel may run on one family',
    ]);
  });

  it("warn in a non-panel role too", async () => {
    const values = { "bug-fix": [claude("claude-opus-6")] };
    assert.equal((await save(doc(values))).status, "ready");
    assert.deepEqual(roleModelWarnings(await roleModelsOf(values)), [
      'roleModels "bug-fix": model "claude-opus-6" is not in the family table, so its family is "claude"',
    ]);
  });

  it("a panel of one table family and inherit-parent passes with a warning", async () => {
    const values = { "interrogate reviewers": [opus, "inherit-parent"] };
    assert.equal((await save(doc(values))).status, "ready");
    assert.deepEqual(roleModelWarnings(await roleModelsOf(values)), [
      'roleModels "interrogate reviewers": the family table cannot show two model families here, so this panel may run on one family',
    ]);
  });
});

describe("the roleModels document: refused on save and on load", () => {
  it("a panel whose entries are all in one table family", async () => {
    await assertRefused(
      { "arena runners": [opus, sonnet] },
      'roleModels "arena runners": every entry is in model family "claude" (claude/claude-opus-5-5 high, claude/claude-sonnet-5-5 high); a panel role needs two model families',
    );
  });

  it("a one-family panel served by two providers, because the family comes from the model ID", async () => {
    await assertRefused(
      { "arena cross-judge pool": [opus, { provider: "antigravity", model: "claude-opus-5-5", thinking: "high" }] },
      'roleModels "arena cross-judge pool": every entry is in model family "claude" (claude/claude-opus-5-5 high, antigravity/claude-opus-5-5 high); a panel role needs two model families',
    );
  });

  it("a panel with one entry, even a model missing from the table", async () => {
    await assertRefused(
      { "interrogate reviewers": [{ provider: "acme", model: "mistral-large-3", thinking: "high" }] },
      'roleModels "interrogate reviewers": 1 entry; a panel role needs at least two entries from two model families',
    );
  });

  it("a panel of only inherit-parent entries", async () => {
    await assertRefused(
      { "arena runners": ["inherit-parent", "inherit-parent"] },
      'roleModels "arena runners": every entry is "inherit-parent", which is one model; a panel role needs two model families',
    );
  });

  it("a non-panel role with more than one entry", async () => {
    await assertRefused(
      { "swarm workers": [opus, gemini] },
      'roleModels "swarm workers": 2 entries; this role takes exactly one',
    );
  });

  it("an empty list", async () => {
    await assertRefused(
      { "bug-fix": [] },
      'roleModels "bug-fix": the list is empty; remove the role to use its default',
    );
  });

  it("an unknown role", async () => {
    await assertRefused(
      { "code review": [opus] },
      'roleModels: unknown role "code review". The roles are "feature, refactoring", "bug-fix", "perf-issue", "hillclimb", "judgment and prose", "arena runners", "arena cross-judge pool", "swarm workers", "interrogate reviewers"',
    );
  });

  it("a role name in another case", async () => {
    const result = await load(doc({ "Bug-fix": [opus] }));
    assert.equal(result.status, "invalid");
    assert.match(result.status === "invalid" ? result.error : "", /^roleModels: unknown role "Bug-fix"\./);
  });

  it("roleModels that is not an object", async () => {
    await assertRefused([opus], "roleModels must be an object that maps role names to lists, got a list");
    await assertRefused("arena", 'roleModels must be an object that maps role names to lists, got "arena"');
  });

  it("a role whose value is not a list", async () => {
    await assertRefused({ "bug-fix": opus }, 'roleModels "bug-fix" must be a list of entries, got an object');
  });

  it("a string entry other than inherit-parent", async () => {
    await assertRefused(
      { "bug-fix": ["auto"] },
      'roleModels "bug-fix" entry 1: "auto" is not an entry; use "inherit-parent" or an object with provider, model and thinking',
    );
  });

  it("an entry that is not a string or an object", async () => {
    await assertRefused({ "bug-fix": [7] }, 'roleModels "bug-fix" entry 1: must be an object, got number 7');
    await assertRefused({ "bug-fix": [null] }, 'roleModels "bug-fix" entry 1: must be an object, got null');
  });

  it("an entry with a missing key, an extra key, or a key that is not a string", async () => {
    await assertRefused(
      { "arena runners": [opus, { provider: "antigravity", model: "gemini-4-neon" }] },
      'roleModels "arena runners" entry 2: missing "thinking"',
    );
    await assertRefused(
      { "bug-fix": [{ ...opus, thinkng: "high" }] },
      'roleModels "bug-fix" entry 1: unknown key "thinkng"',
    );
    await assertRefused(
      { "bug-fix": [{ ...opus, thinking: 3 }] },
      'roleModels "bug-fix" entry 1: "thinking" must be a string, got number 3',
    );
  });

  it("a provider, model or thinking ID outside its format", async () => {
    await assertRefused(
      { "bug-fix": [{ ...opus, provider: "Claude" }] },
      'roleModels "bug-fix" entry 1: provider "Claude" must be lowercase letters, digits and hyphens',
    );
    await assertRefused(
      { "bug-fix": [claude("claude opus")] },
      'roleModels "bug-fix" entry 1: model "claude opus" must start with a letter or digit and hold no space or comma',
    );
    await assertRefused(
      { "bug-fix": [claude("")] },
      'roleModels "bug-fix" entry 1: model "" must start with a letter or digit and hold no space or comma',
    );
    await assertRefused(
      { "bug-fix": [claude("claude-opus-5-5", "Extra High")] },
      'roleModels "bug-fix" entry 1: thinking "Extra High" must be a lowercase thinking option ID, such as high',
    );
  });

  it("reports every broken role, one message each", async () => {
    await assertRefused(
      { "bug-fix": [], "arena runners": [opus, sonnet] },
      [
        'roleModels "bug-fix": the list is empty; remove the role to use its default',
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
    it(`"${name}" is accepted on save and on load, changes no role, and gets a warning that names it`, async () => {
      const values = { [name]: [gpt] };
      for (const path of [load, save]) assert.equal((await path(doc(values))).status, "ready");
      const roleModels = await roleModelsOf(values);
      assert.deepEqual(resolveRoleModels(roleModels), resolveRoleModels({}));
      assert.deepEqual(roleModelWarnings(roleModels), [
        `roleModels "${name}" is a retired pstack role and changes no role. Move its entries to a current role.`,
      ]);
    });
  }

  it("sits beside the current role it resembles without changing it, whatever its value", async () => {
    const values = { "architect runners": "anything", "arena runners": [gpt, gemini] };
    const resolved = resolveRoleModels(await roleModelsOf(values));
    assert.deepEqual(resolved.find(({ role }) => role === "arena runners")?.entries, [gpt, gemini]);
  });
});
