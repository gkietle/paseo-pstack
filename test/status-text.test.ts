import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { profileOutcome, profileText, skillGroups } from "../client/status-text.ts";
import { SKILL_ACTIONS } from "../shared/install.ts";

describe("the install result on the settings page", () => {
  it("groups the skills by action in a fixed order, in words, and drops actions with no skill", () => {
    const groups = skillGroups([
      { name: "arena", action: "unchanged" },
      { name: "how", action: "kept-deleted" },
      { name: "swarm", action: "added" },
      { name: "poteto-mode", action: "unchanged" },
    ]);
    assert.deepEqual(groups, [
      { label: "Installed", names: ["swarm"] },
      { label: "Already up to date", names: ["arena", "poteto-mode"] },
      { label: "Not installed again, because you deleted them", names: ["how"] },
    ]);
  });

  it("shows no action by its raw id", () => {
    const labels = skillGroups(SKILL_ACTIONS.map((action) => ({ name: action, action }))).map(({ label }) => label);
    assert.equal(labels.length, SKILL_ACTIONS.length);
    for (const action of SKILL_ACTIONS) assert.ok(!labels.includes(action), action);
  });
});

describe("a profile on the settings page", () => {
  const notes = "Written by the paseo-pstack plugin from its settings page.\nEach save there replaces this profile, unless you delete the line above.";

  it("says what config.json holds now", () => {
    assert.equal(profileText(undefined), "Not written yet.");
    assert.equal(
      profileText({ id: "poteto-agent", provider: "claude", model: "claude-opus-5-5", thinkingOptionId: "xhigh", modeId: "bypassPermissions", notes }),
      "claude/claude-opus-5-5, thinking xhigh, mode bypassPermissions.",
    );
    assert.equal(
      profileText({ id: "poteto-agent", provider: "codex", modeId: "auto" }),
      "A profile of yours has this id, so this plugin does not write it.",
    );
  });

  it("shows a refusal the user can fix on this page as a hint, and a failure as an error", () => {
    const message = "It reads the `pstack` skill, which this plugin has not installed. Install the pstack skills on this page.";
    assert.deepEqual(profileOutcome({ kind: "not-written", id: "comment-sicko", reason: "skills-missing", message }), {
      hint: `Not written at the last save. ${message}`,
      error: null,
    });
    assert.deepEqual(profileOutcome({ kind: "not-written", id: "comment-sicko", reason: "failed", message: "refused" }), {
      hint: "Not written at the last save.",
      error: "refused",
    });
    assert.deepEqual(profileOutcome({ kind: "written", id: "comment-sicko", changed: false }), {
      hint: "Already up to date at the last save.",
      error: null,
    });
  });
});
