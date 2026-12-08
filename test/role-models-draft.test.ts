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
  readOnlyRoles,
  type RoleModelsDraft,
} from "../client/role-models-draft.ts";
import { loadRoleModels, type Role } from "../shared/role-models.ts";
import type { PstackSettings } from "../shared/settings.ts";
import { gemini, gpt, opus, sonnet } from "./role-models-helpers.ts";

/** A stored `roleModels` document, as a settings file holds it. */
type Stored = Record<string, unknown>;
const open = (stored: Stored) => openRoleModelsDraft(loadRoleModels(stored).roles);
const settingsWith = (roleModels: Stored): PstackSettings => ({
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
    assert.deepEqual(parseRoleLine("bug-fix", "codex/anthropic/claude-opus-5-5 high"), {
      kind: "entries",
      entries: [{ provider: "codex", model: "anthropic/claude-opus-5-5", thinking: "high" }],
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
    const draft = open({ "arena runners": [opus, gemini] });
    assert.equal(draftText(draft, "arena runners"), "claude/claude-opus-5-5 high, antigravity/gemini-4-neon xhigh");
    assert.equal(draftText(draft, "bug-fix"), "");
  });

  it("saves the typed entries over the other settings, through the strict check", () => {
    const saved = settingsWith({});
    const draft = typed(open({}), "interrogate reviewers", "claude/claude-opus-5-5 high, antigravity/gemini-4-neon xhigh");
    assert.deepEqual(planRoleModelsSave(draft, saved), {
      kind: "save",
      values: { principles: "on", excludeLabels: ["role"], coordinatorLabels: [], roleModels: { "interrogate reviewers": [opus, gemini] } },
    });
  });

  it("an emptied field gives the role back its default", () => {
    const saved = settingsWith({ "swarm workers": [opus] });
    const draft = typed(open(saved.roleModels as Stored), "swarm workers", "");
    assert.deepEqual(planRoleModelsSave(draft, saved), { kind: "save", values: settingsWith({}) });
  });

  it("refuses a one-family panel with the message a hand-edited document gets", () => {
    const draft = typed(open({}), "arena runners", "claude/claude-opus-5-5 high, claude/claude-sonnet-5-5 high");
    assert.deepEqual(planRoleModelsSave(draft, settingsWith({})), {
      kind: "invalid",
      message:
        'roleModels "arena runners": every entry is in model family "claude" (claude/claude-opus-5-5 high, claude/claude-sonnet-5-5 high); a panel role needs two model families',
    });
  });

  it("saves a panel with a model ID missing from the family table", () => {
    const draft = typed(open({}), "arena runners", "claude/claude-opus-5-5 high, codex/mistral-large-3 high");
    assert.equal(planRoleModelsSave(draft, settingsWith({})).kind, "save");
  });

  it("refuses a malformed field before the strict check runs", () => {
    const draft = typed(open({}), "hillclimb", "opus");
    assert.equal(planRoleModelsSave(draft, settingsWith({})).kind, "invalid");
  });

  it("rejects a stale draft with a conflict instead of saving over newer role models", () => {
    const draft = typed(open({}), "bug-fix", "inherit-parent");
    assert.deepEqual(planRoleModelsSave(draft, settingsWith({ "swarm workers": [opus] })), {
      kind: "conflict",
      message: ROLE_MODELS_CONFLICT,
    });
  });

  it("follows another client's save while unedited, and keeps the user's text once edited", () => {
    const draft = open({});
    const next = loadRoleModels({ "swarm workers": [opus] }).roles;
    assert.equal(draftText(followSavedRoleModels(draft, next), "swarm workers"), "claude/claude-opus-5-5 high");
    const mine = typed(draft, "bug-fix", "inherit-parent");
    assert.equal(followSavedRoleModels(mine, next), mine);
    assert.equal(followSavedRoleModels(draft, loadRoleModels({}).roles), draft);
  });
});

describe("a retired role name in the saved document", () => {
  it("is dropped by a save from the screen, which has no field for it", () => {
    const saved = { ...settingsWith({}), roleModels: { "hardest tasks": [opus] } } satisfies PstackSettings;
    assert.deepEqual(planRoleModelsSave(open(saved.roleModels as Stored), saved), { kind: "save", values: settingsWith({}) });
  });
});

describe("a broken role in a hand-edited document", () => {
  const sonnet = { provider: "claude", model: "claude-sonnet-5-5", thinking: "high" };
  const saved: PstackSettings = {
    ...settingsWith({}),
    roleModels: { "arena runners": [opus, sonnet], "swarm workers": [gemini] },
  };
  const draft = open(saved.roleModels as Stored);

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

describe("a single-seat role's field keeps its 0.1 rule of one entry", () => {
  it("refuses two entries typed into it, though a hand-edited chain is valid", () => {
    const draft = typed(open({}), "bug-fix", "claude/claude-opus-5-5 high, codex/gpt-6.2-sol high");
    assert.deepEqual(planRoleModelsSave(draft, settingsWith({})), {
      kind: "invalid",
      message: 'roleModels "bug-fix": 2 entries; this role takes exactly one',
    });
  });

  it("still saves the judge pool's try order of two or more entries", () => {
    const draft = typed(open({}), "arena cross-judge pool", "antigravity/gemini-4-neon xhigh, codex/gpt-6.2-sol high, claude/claude-opus-5-5 high");
    assert.deepEqual(planRoleModelsSave(draft, settingsWith({})), {
      kind: "save",
      values: settingsWith({ "arena cross-judge pool": [gemini, gpt, opus] }),
    });
  });
});

describe("a saved value that a text field cannot show is read-only", () => {
  const chain = [opus, gpt];
  const cases: { name: string; role: Role; stored: unknown; text: string }[] = [
    { name: "a chain in a single-seat role", role: "swarm workers", stored: chain, text: "claude/claude-opus-5-5 high > codex/gpt-6.2-sol high" },
    { name: "a profile entry in a single-seat role", role: "bug-fix", stored: [{ profile: "fast-worker" }], text: "profile:fast-worker" },
    {
      name: "a nested seat in a panel",
      role: "interrogate reviewers",
      stored: [[opus, gpt], gemini],
      text: "claude/claude-opus-5-5 high > codex/gpt-6.2-sol high, antigravity/gemini-4-neon xhigh",
    },
    {
      name: "a profile entry as a panel seat",
      role: "arena runners",
      stored: [{ profile: "fast-worker", thinking: "low" }, gemini],
      text: "profile:fast-worker low, antigravity/gemini-4-neon xhigh",
    },
    {
      name: "a profile entry in the judge pool",
      role: "arena cross-judge pool",
      stored: [gemini, { profile: "fast-worker" }],
      text: "antigravity/gemini-4-neon xhigh, profile:fast-worker",
    },
  ];

  for (const { name, role, stored, text } of cases) {
    describe(name, () => {
      const saved = settingsWith({ [role]: stored, hillclimb: [sonnet] });
      const draft = open(saved.roleModels as Stored);

      it("is listed as read-only, and its field shows the value to read", () => {
        assert.deepEqual(readOnlyRoles(draft), [role]);
        assert.equal(draftText(draft, role), text);
      });

      it("is kept as saved by a save that changes another field", () => {
        const plan = planRoleModelsSave(typed(draft, "bug-fix" === role ? "perf-issue" : "bug-fix", "inherit-parent"), saved);
        assert.deepEqual(plan, {
          kind: "save",
          values: settingsWith({ [role]: stored, hillclimb: [sonnet], [role === "bug-fix" ? "perf-issue" : "bug-fix"]: ["inherit-parent"] }),
        });
      });

      it("is kept as saved by a save that changes nothing", () => {
        assert.deepEqual(planRoleModelsSave(draft, saved), { kind: "save", values: saved });
      });

      it("refuses a text typed over it, and names the role", () => {
        const plan = planRoleModelsSave(typed(draft, role, "inherit-parent"), saved);
        assert.deepEqual(plan, {
          kind: "invalid",
          message: `Role models "${role}" holds a list that this field cannot show or change. Put its text back as it was, or edit the settings file.`,
        });
        const emptied = planRoleModelsSave(typed(draft, role, ""), saved);
        assert.equal(emptied.kind, "invalid");
      });
    });
  }

  it("the default key has no field: a save keeps it as saved, in any form", () => {
    const stored = { default: [opus, { profile: "fast-worker" }, "inherit-parent"], hillclimb: [gpt] };
    const saved = settingsWith(stored);
    const draft = open(stored);
    assert.deepEqual(readOnlyRoles(draft), []);
    assert.deepEqual(planRoleModelsSave(draft, saved), { kind: "save", values: saved });
    assert.deepEqual(planRoleModelsSave(typed(draft, "bug-fix", "inherit-parent"), saved), {
      kind: "save",
      values: settingsWith({ ...stored, "bug-fix": ["inherit-parent"] }),
    });
    assert.deepEqual(planRoleModelsSave(typed(draft, "hillclimb", ""), saved), {
      kind: "save",
      values: settingsWith({ default: stored.default }),
    });
  });

  it("a conflict is seen when another client changes the default key", () => {
    const draft = open({ default: [opus] });
    assert.deepEqual(planRoleModelsSave(draft, settingsWith({ default: [gpt] })), { kind: "conflict", message: ROLE_MODELS_CONFLICT });
  });

  it("a read-only role that another client changes is a conflict, and an unedited draft follows it", () => {
    const draft = open({ "swarm workers": [opus, gpt] });
    const other = settingsWith({ "swarm workers": [opus, sonnet] });
    assert.deepEqual(planRoleModelsSave(draft, other), { kind: "conflict", message: ROLE_MODELS_CONFLICT });
    const followed = followSavedRoleModels(draft, loadRoleModels(other.roleModels).roles);
    assert.equal(draftText(followed, "swarm workers"), "claude/claude-opus-5-5 high > claude/claude-sonnet-5-5 high");
  });

  it("a panel saved as seats of one is shown and edited as text, and kept as written when unchanged", () => {
    const stored = { "arena runners": [[opus], [gemini]] };
    const saved = settingsWith(stored);
    const draft = open(stored);
    assert.deepEqual(readOnlyRoles(draft), []);
    assert.equal(draftText(draft, "arena runners"), "claude/claude-opus-5-5 high, antigravity/gemini-4-neon xhigh");
    assert.deepEqual(planRoleModelsSave(draft, saved), { kind: "save", values: saved });
    const retyped = typed(draft, "arena runners", "claude/claude-opus-5-5 high, codex/gpt-6.2-sol high");
    assert.deepEqual(planRoleModelsSave(retyped, saved), { kind: "save", values: settingsWith({ "arena runners": [opus, gpt] }) });
  });
});
