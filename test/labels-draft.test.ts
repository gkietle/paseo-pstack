import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  LABELS_CONFLICT,
  changeText,
  followSaved,
  openDraft,
  parseLabelKeys,
  planLabelsSave,
  reloadDraft,
} from "../client/labels-draft.ts";
import type { PstackSettings } from "../shared/settings.ts";

const typed = changeText;
const saved: PstackSettings = {
  principles: "on",
  excludeLabels: [],
  coordinatorLabels: [],
  roleModels: {},
  // Not the default, so a save that dropped it would fail the tests.
  childMode: "full-access",
};

describe("parseLabelKeys", () => {
  it("trims, drops empty keys and duplicates, and keeps the first order", () => {
    assert.deepEqual(parseLabelKeys("role,  reviewer , role"), ["role", "reviewer"]);
    assert.deepEqual(parseLabelKeys(" , ,"), []);
    assert.deepEqual(parseLabelKeys(""), []);
    assert.deepEqual(parseLabelKeys("my-plugin.agent"), ["my-plugin.agent"]);
  });
});

describe("the excluded label keys field", () => {
  it("opens with the saved keys as text", () => {
    assert.equal(openDraft(["role", "reviewer"]).text, "role, reviewer");
  });

  it("follows another client's save while the user has not edited it", () => {
    const draft = openDraft(["initial"]);
    assert.equal(followSaved(draft, ["from-tab-2"]).text, "from-tab-2");
    assert.equal(followSaved(draft, ["initial"]), draft);
  });

  it("keeps the user's text when another client saves during an edit", () => {
    const draft = typed(openDraft(["initial"]), "mine");
    assert.equal(followSaved(draft, ["from-tab-2"]), draft);
  });

  it("keeps the user's text after they typed it back to the text it opened with", () => {
    const draft = typed(typed(openDraft(["initial"]), "initial, mine"), "initial");
    assert.equal(followSaved(draft, ["from-tab-2"]).text, "initial");
  });

  it("follows another client's save again after a save", () => {
    const plan = planLabelsSave("excludeLabels", typed(openDraft(["initial"]), "mine"), { ...saved, excludeLabels: ["initial"] });
    assert.equal(plan.kind, "save");
    if (plan.kind !== "save") return;
    assert.equal(plan.draft.text, "mine");
    assert.equal(followSaved(plan.draft, ["from-tab-2"]).text, "from-tab-2");
  });

  it("follows another client's save again after a Reload", () => {
    // The user typed, another client saved, and the user pressed Reload.
    const draft = reloadDraft("excludeLabels", { ...saved, excludeLabels: ["from-tab-2"] });
    assert.equal(draft.text, "from-tab-2");
    assert.equal(followSaved(draft, ["from-tab-3"]).text, "from-tab-3");
  });

  it("rejects a stale draft with a conflict instead of saving over newer keys", () => {
    // Tab 1 opened at ["initial"] and typed; tab 2 then saved ["from-tab-2"].
    const draft = typed(openDraft(["initial"]), "mine");
    assert.deepEqual(planLabelsSave("excludeLabels", draft, { ...saved, excludeLabels: ["from-tab-2"] }), {
      kind: "conflict",
      message: LABELS_CONFLICT.excludeLabels,
    });
  });

  it("saves normalized keys over the current settings when the draft is current", () => {
    const draft = typed(openDraft(["initial"]), "role,  reviewer , role");
    assert.deepEqual(planLabelsSave("excludeLabels", draft, { ...saved, excludeLabels: ["initial"] }), {
      kind: "save",
      values: { ...saved, excludeLabels: ["role", "reviewer"] },
      draft: openDraft(["role", "reviewer"]),
    });
  });
});

describe("the coordinator labels field", () => {
  const stored = { ...saved, excludeLabels: ["kind"], coordinatorLabels: ["role=main"] };

  it("saves key=value entries and leaves the other settings as they were", () => {
    const draft = typed(openDraft(stored.coordinatorLabels), " role=main ,team=red, role=main");
    assert.deepEqual(planLabelsSave("coordinatorLabels", draft, stored), {
      kind: "save",
      values: { ...stored, coordinatorLabels: ["role=main", "team=red"] },
      draft: openDraft(["role=main", "team=red"]),
    });
  });

  it("refuses to save an entry that is not key=value, and names it", () => {
    for (const entry of ["role", "role=", "=main", "role = main"]) {
      const draft = typed(openDraft(stored.coordinatorLabels), `team=red, ${entry}`);
      assert.deepEqual(planLabelsSave("coordinatorLabels", draft, stored), {
        kind: "invalid",
        message: `coordinatorLabels entry "${entry}" is not key=value, so it matches no agent.`,
      });
    }
  });

  it("saves an emptied field as an empty list", () => {
    const draft = typed(openDraft(stored.coordinatorLabels), "");
    assert.deepEqual(planLabelsSave("coordinatorLabels", draft, stored), {
      kind: "save",
      values: { ...stored, coordinatorLabels: [] },
      draft: openDraft([]),
    });
  });

  it("rejects a stale draft with its own conflict message", () => {
    const draft = typed(openDraft(["role=old"]), "team=red");
    assert.deepEqual(planLabelsSave("coordinatorLabels", draft, stored), {
      kind: "conflict",
      message: LABELS_CONFLICT.coordinatorLabels,
    });
  });
});
