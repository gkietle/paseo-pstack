import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { checkRoleModels, loadRoleModels, resolveRoleModels, resolveRolePlans } from "../shared/role-models.ts";
import { plain, seatsOf, stepsOf } from "./role-models-helpers.ts";

/**
 * `fixtures/role-models-0.1.json` holds documents that 5f3d777 handled, each with what that
 * commit's `checkRoleModels`, `loadRoleModels` and `resolveRoleModels` returned for it. The values
 * were written by running that commit's code over the documents.
 */
type Fixture = {
  name: string;
  document: unknown;
  strict: "ok" | "error";
  resolved: { role: string; source: string; entries: unknown[] }[];
  warnings: string[];
};
const { pin, fixtures } = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "fixtures", "role-models-0.1.json"), "utf8")) as {
  pin: string;
  fixtures: Fixture[];
};

/** What a 0.1 reader meant by each role: a panel's seats, one target each, or a list in try order. */
function entriesOfPlan(plan: ReturnType<typeof resolveRolePlans>[number]): unknown[] {
  const seats = seatsOf(plan);
  for (const seat of seats) {
    if (seats.length > 1) assert.equal(seat.fallbacks.length, 0, `${plan.role}: a 0.1 panel seat has no fallback`);
  }
  const steps = seats.length > 1 ? seats.map((seat) => seat.first) : stepsOf(seats[0]!);
  assert.ok(steps.every((step) => step.from !== "default list"), `${plan.role}: a 0.1 document has no default list`);
  return steps.map(({ target }) => plain(target));
}

describe(`every 0.1 document resolves to the same targets as at ${pin}`, () => {
  it("has fixtures for accepted, broken and malformed documents", () => {
    assert.equal(pin, "5f3d777");
    assert.ok(fixtures.length >= 40);
    assert.ok(fixtures.some(({ strict }) => strict === "ok"));
    assert.ok(fixtures.some(({ strict }) => strict === "error"));
  });

  for (const fixture of fixtures) {
    it(fixture.name, () => {
      assert.equal(checkRoleModels(fixture.document).kind, fixture.strict);
      const loaded = loadRoleModels(fixture.document);
      const plans = resolveRolePlans(loaded.roles, []);
      assert.deepEqual(
        plans.map((plan) => ({ role: plan.role, entries: entriesOfPlan(plan) })),
        fixture.resolved.map(({ role, entries }) => ({ role, entries })),
      );
      assert.deepEqual(
        plans.map((plan) => [plan.role, seatsOf(plan)[0]?.first.from === "pstack" ? "default" : "setting"]),
        fixture.resolved.map(({ role, source }) => [role, source]),
      );
      assert.deepEqual(
        resolveRoleModels(loaded.roles).map(({ role, source, entries }) => ({ role, source, entries: entries.map(plain) })),
        fixture.resolved,
      );
      // A broken part's message may be reworded, as the string-entry one is. A valid document's warnings may not.
      if (fixture.strict === "ok") assert.deepEqual(loaded.warnings, fixture.warnings);
    });
  }
});

describe("a 0.1 document that now means something else", () => {
  it("with a key named default: 5f3d777 ignored it with a warning, and now it is the default list", () => {
    const document = { default: [{ provider: "claude", model: "claude-opus-5-5", thinking: "high" }], hillclimb: [{ provider: "codex", model: "gpt-6.2-sol", thinking: "high" }] };
    const before = 'roleModels: unknown role "default". The roles are "feature, refactoring", "bug-fix", "perf-issue", "hillclimb", "judgment and prose", "arena runners", "arena cross-judge pool", "swarm workers", "interrogate reviewers". It is ignored.';
    assert.ok(before.endsWith("It is ignored."));
    const loaded = loadRoleModels(document);
    assert.deepEqual(loaded.warnings, []);
    assert.equal(loaded.roles.default?.length, 1);
    const hillclimb = resolveRoleModels(loaded.roles).find(({ role }) => role === "hillclimb");
    assert.deepEqual(hillclimb?.entries.map(plain), [document.hillclimb[0], document.default[0]]);
  });
});
