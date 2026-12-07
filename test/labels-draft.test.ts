import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  LABELS_CONFLICT,
  followSaved,
  openDraft,
  parseLabelKeys,
  planLabelsSave,
  type LabelsDraft,
} from "../client/labels-draft.ts";

const typed = (draft: LabelsDraft, text: string): LabelsDraft => ({ ...draft, text });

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

  it("rejects a stale draft with a conflict instead of saving over newer keys", () => {
    // Tab 1 opened at ["initial"] and typed; tab 2 then saved ["from-tab-2"].
    const draft = typed(openDraft(["initial"]), "mine");
    assert.deepEqual(planLabelsSave(draft, { principles: "on", excludeLabels: ["from-tab-2"], roleModels: {} }), {
      kind: "conflict",
      message: LABELS_CONFLICT,
    });
  });

  it("saves normalized keys over the current settings when the draft is current", () => {
    const draft = typed(openDraft(["initial"]), "role,  reviewer , role");
    assert.deepEqual(planLabelsSave(draft, { principles: "on", excludeLabels: ["initial"], roleModels: {} }), {
      kind: "save",
      values: { principles: "on", excludeLabels: ["role", "reviewer"], roleModels: {} },
    });
  });
});
