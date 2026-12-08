import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import {
  ROLE_MODELS_CONFLICT,
  draftText,
  followSavedRoleModels,
  openRoleModelsDraft,
  parseRoleLine,
  planRoleModelsSave,
  type RoleModelsDraft,
} from "../client/role-models-draft.ts";
import { loadRoleModels, type Role, type RoleModels } from "../shared/role-models.ts";
import type { PstackSettings } from "../shared/settings.ts";

const opus = { provider: "claude", model: "claude-opus-5-5", thinking: "high" };
const gemini = { provider: "antigravity", model: "gemini-4-neon", thinking: "xhigh" };
const settingsWith = (roleModels: RoleModels): PstackSettings => ({
  principles: "on",
  excludeLabels: ["role"],
  coordinatorLabels: [],
  roleModels: z.json().parse(roleModels),
});
const typed = (draft: RoleModelsDraft, role: Role, text: string): RoleModelsDraft => ({
  ...draft,
  texts: { ...draft.texts, [role]: text },
});

describe("a role's field", () => {
  it("empty, or only commas and spaces, means the role keeps its default", () => {
    assert.deepEqual(parseRoleLine("bug-fix", ""), { kind: "none" });
    assert.deepEqual(parseRoleLine("bug-fix", " , "), { kind: "none" });
  });

  it("reads entries separated by commas, with spaces trimmed", () => {
    assert.deepEqual(parseRoleLine("arena runners", " claude/claude-opus-5-5 high ,inherit-parent"), {
      kind: "entries",
      entries: [opus, "inherit-parent"],
    });
  });

  it("splits the provider at the first slash, so a model ID may hold one", () => {
    assert.deepEqual(parseRoleLine("bug-fix", "opencode/anthropic/claude-opus-5-5 high"), {
      kind: "entries",
      entries: [{ provider: "opencode", model: "anthropic/claude-opus-5-5", thinking: "high" }],
    });
  });

  it("refuses an entry without a provider or a thinking level, and names the role and the text", () => {
    for (const item of ["claude-opus-5-5 high", "claude/claude-opus-5-5", "claude/claude-opus-5-5 very high"]) {
      assert.deepEqual(parseRoleLine("bug-fix", item), {
        kind: "error",
        message: `Role models "bug-fix": "${item}" is not an entry. Write <provider>/<model> <thinking>, such as claude/claude-opus-5-5 high, or inherit-parent.`,
      });
    }
  });
});

describe("saving the role models", () => {
  it("opens each field with the saved entries, and leaves a default role empty", () => {
    const draft = openRoleModelsDraft({ "arena runners": [opus, gemini] });
    assert.equal(draftText(draft, "arena runners"), "claude/claude-opus-5-5 high, antigravity/gemini-4-neon xhigh");
    assert.equal(draftText(draft, "bug-fix"), "");
  });

  it("saves the typed entries over the other settings, through the strict check", () => {
    const saved = settingsWith({});
    const draft = typed(openRoleModelsDraft({}), "interrogate reviewers", "claude/claude-opus-5-5 high, antigravity/gemini-4-neon xhigh");
    assert.deepEqual(planRoleModelsSave(draft, saved), {
      kind: "save",
      values: { principles: "on", excludeLabels: ["role"], coordinatorLabels: [], roleModels: { "interrogate reviewers": [opus, gemini] } },
    });
  });

  it("an emptied field gives the role back its default", () => {
    const saved = settingsWith({ "swarm workers": [opus] });
    const draft = typed(openRoleModelsDraft(loadRoleModels(saved.roleModels).roles), "swarm workers", "");
    assert.deepEqual(planRoleModelsSave(draft, saved), { kind: "save", values: settingsWith({}) });
  });

  it("refuses a one-family panel with the message a hand-edited document gets", () => {
    const draft = typed(openRoleModelsDraft({}), "arena runners", "claude/claude-opus-5-5 high, claude/claude-sonnet-5-5 high");
    assert.deepEqual(planRoleModelsSave(draft, settingsWith({})), {
      kind: "invalid",
      message:
        'roleModels "arena runners": every entry is in model family "claude" (claude/claude-opus-5-5 high, claude/claude-sonnet-5-5 high); a panel role needs two model families',
    });
  });

  it("saves a panel with a model ID missing from the family table", () => {
    const draft = typed(openRoleModelsDraft({}), "arena runners", "claude/claude-opus-5-5 high, acme/mistral-large-3 high");
    assert.equal(planRoleModelsSave(draft, settingsWith({})).kind, "save");
  });

  it("refuses a malformed field before the strict check runs", () => {
    const draft = typed(openRoleModelsDraft({}), "hillclimb", "opus");
    assert.equal(planRoleModelsSave(draft, settingsWith({})).kind, "invalid");
  });

  it("rejects a stale draft with a conflict instead of saving over newer role models", () => {
    const draft = typed(openRoleModelsDraft({}), "bug-fix", "inherit-parent");
    assert.deepEqual(planRoleModelsSave(draft, settingsWith({ "swarm workers": [opus] })), {
      kind: "conflict",
      message: ROLE_MODELS_CONFLICT,
    });
  });

  it("follows another client's save while unedited, and keeps the user's text once edited", () => {
    const draft = openRoleModelsDraft({});
    const next = { "swarm workers": [opus] } satisfies RoleModels;
    assert.equal(draftText(followSavedRoleModels(draft, next), "swarm workers"), "claude/claude-opus-5-5 high");
    const mine = typed(draft, "bug-fix", "inherit-parent");
    assert.equal(followSavedRoleModels(mine, next), mine);
    assert.equal(followSavedRoleModels(draft, {}), draft);
  });
});

describe("a retired role name in the saved document", () => {
  it("is dropped by a save from the screen, which has no field for it", () => {
    const saved = { ...settingsWith({}), roleModels: { "hardest tasks": [opus] } } satisfies PstackSettings;
    assert.deepEqual(planRoleModelsSave(openRoleModelsDraft(loadRoleModels(saved.roleModels).roles), saved), { kind: "save", values: settingsWith({}) });
  });
});

describe("a broken role in a hand-edited document", () => {
  const sonnet = { provider: "claude", model: "claude-sonnet-5-5", thinking: "high" };
  const saved: PstackSettings = {
    ...settingsWith({}),
    roleModels: { "arena runners": [opus, sonnet], "swarm workers": [gemini] },
  };
  const draft = openRoleModelsDraft(loadRoleModels(saved.roleModels).roles);

  it("shows an empty field, and the other roles show their entries", () => {
    assert.equal(draftText(draft, "arena runners"), "");
    assert.equal(draftText(draft, "swarm workers"), "antigravity/gemini-4-neon xhigh");
  });

  it("refuses the same value typed into the field", () => {
    const retyped = typed(draft, "arena runners", "claude/claude-opus-5-5 high, claude/claude-sonnet-5-5 high");
    assert.equal(planRoleModelsSave(retyped, saved).kind, "invalid");
  });

  it("is dropped by a Role models save, which writes only what the fields hold", () => {
    assert.deepEqual(planRoleModelsSave(draft, saved), { kind: "save", values: settingsWith({ "swarm workers": [gemini] }) });
  });
});
