import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { applyAfterWrite } from "../client/apply-after-write.ts";

/** A settings state whose writes answer `succeeds`, and the writes it received. */
function fakeSettings(succeeds: boolean) {
  const writes: string[] = [];
  return {
    writes,
    state: {
      status: "invalid" as const,
      error: "bad document",
      save: async (values: { childMode: string }, revision: string) => {
        writes.push(`save ${values.childMode} at ${revision}`);
        return succeeds;
      },
      reset: async () => {
        writes.push("reset");
        return succeeds;
      },
    },
  };
}

describe("the settings screen's writes", () => {
  it("apply the settings after a reset or a save that succeeds", async () => {
    const { state, writes } = fakeSettings(true);
    let applied = 0;
    const settings = applyAfterWrite(state, () => (applied += 1));
    assert.equal(await settings.reset(), true);
    assert.equal(applied, 1);
    assert.equal(await settings.save({ childMode: "full-access" }, "7"), true);
    assert.equal(applied, 2);
    assert.deepEqual(writes, ["reset", "save full-access at 7"]);
    assert.equal(settings.status, "invalid");
    assert.equal(settings.error, "bad document");
  });

  it("do not apply after a write that fails", async () => {
    const { state } = fakeSettings(false);
    let applied = 0;
    const settings = applyAfterWrite(state, () => (applied += 1));
    assert.equal(await settings.reset(), false);
    assert.equal(await settings.save({ childMode: "no-wider" }, "8"), false);
    assert.equal(applied, 0);
  });
});
