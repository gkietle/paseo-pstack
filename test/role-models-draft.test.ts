import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  ROLE_MODELS_CONFLICT,
  addEntry,
  clearList,
  edited,
  entriesAt,
  followSavedRoleModels,
  moveEntry,
  openRoleModelsDraft,
  planRoleModelsSave,
  removeEntry,
  roleViews,
  startOwnList,
  type ListPlace,
  type RoleModelsDraft,
  type RoleView,
} from "../client/role-models-draft.ts";
import {
  DEFAULT_ROLE_MODELS,
  INHERIT_PARENT_TARGET,
  formatEntry,
  loadRoleModels,
  modelTarget,
  resolveRolePlans,
  type HostProfile,
  type ProfileId,
  type Role,
  type Target,
  type ThinkingId,
} from "../shared/role-models.ts";
import type { PstackSettings } from "../shared/settings.ts";
import { INHERIT, fable, gemini, gpt, opus, opusXhigh, planOf, seatsOf, sonnet } from "./role-models-helpers.ts";

/** A stored `roleModels` document, as a settings file holds it. */
type Stored = Record<string, unknown>;
const open = (stored: unknown) => openRoleModelsDraft(loadRoleModels(stored).roles);
const settingsWith = (roleModels: unknown): PstackSettings => ({
  principles: "on",
  excludeLabels: ["role"],
  coordinatorLabels: [],
  roleModels: z.json().parse(roleModels),
  childMode: "full-access",
});
const savedRoleModels = (draft: RoleModelsDraft, saved: PstackSettings, options?: { dropBrokenDefault?: boolean }) => {
  const plan = planRoleModelsSave(draft, saved, options);
  assert.equal(plan.kind, "save", "message" in plan ? plan.message : "");
  return plan.kind === "save" ? plan.values.roleModels : undefined;
};

/** Targets as the picker gives them. */
const target = {
  opus: modelTarget("claude", "claude-opus-5-5", "high"),
  sonnet: modelTarget("claude", "claude-sonnet-5-5", "high"),
  gpt: modelTarget("codex", "gpt-6.2-sol", "high"),
  gemini: modelTarget("antigravity", "gemini-4-neon", "xhigh"),
  profile: (id: string, thinking: string | null = null): Target => ({ kind: "profile", profile: id as ProfileId, thinking: thinking as ThinkingId | null }),
};
const texts = (entries: readonly Target[]) => entries.map(formatEntry);
const view = (views: readonly RoleView[], role: Role): RoleView => {
  const found = views.find((candidate) => candidate.role === role);
  assert.ok(found, `no view for ${role}`);
  return found;
};
const tailText = (role: RoleView) =>
  role.tail.map((row) => `${formatEntry(row.target)}${row.leftOut ? ` [${row.leftOut}]` : ""}${row.heldBy.length > 0 ? ` (seat ${row.heldBy.join(", ")})` : ""}`);

const DEFAULT: ListPlace = { kind: "default" };
const BUG_FIX: ListPlace = { kind: "chain", role: "bug-fix" };
const seat = (n: number): ListPlace => ({ kind: "seat", role: "interrogate reviewers", seat: n });

describe("the draft's list operations", () => {
  it("add puts an entry at the end of the default list, and starts a role's list with its first entry", () => {
    let draft = addEntry(open({}), DEFAULT, target.opus);
    draft = addEntry(draft, DEFAULT, INHERIT_PARENT_TARGET);
    assert.deepEqual(texts(draft.default), ["claude/claude-opus-5-5 high", "inherit-parent"]);
    draft = addEntry(draft, BUG_FIX, target.profile("fast-worker"));
    assert.deepEqual(texts(entriesAt(draft, BUG_FIX)), ["profile:fast-worker"]);
    assert.equal(edited(draft), true);
  });

  it("add to a panel seat adds a fallback to that seat, and add one past the last seat adds a seat", () => {
    let draft = open({ "interrogate reviewers": [opus, gemini] });
    draft = addEntry(draft, seat(0), target.sonnet);
    draft = addEntry(draft, seat(2), target.gpt);
    assert.deepEqual(draft.seats["interrogate reviewers"]?.map(texts), [
      ["claude/claude-opus-5-5 high", "claude/claude-sonnet-5-5 high"],
      ["antigravity/gemini-4-neon xhigh"],
      ["codex/gpt-6.2-sol high"],
    ]);
  });

  it("remove takes one entry out, and the last entry takes its list or seat with it", () => {
    let draft = open({ "bug-fix": [opus, gpt], "interrogate reviewers": [[opus, sonnet], gemini, gpt] });
    draft = removeEntry(draft, BUG_FIX, 0);
    assert.deepEqual(texts(entriesAt(draft, BUG_FIX)), ["codex/gpt-6.2-sol high"]);
    draft = removeEntry(draft, BUG_FIX, 0);
    assert.equal(Object.hasOwn(draft.chains, "bug-fix"), false);
    draft = removeEntry(draft, seat(1), 0);
    assert.deepEqual(draft.seats["interrogate reviewers"]?.map(texts), [
      ["claude/claude-opus-5-5 high", "claude/claude-sonnet-5-5 high"],
      ["codex/gpt-6.2-sol high"],
    ]);
    assert.equal(removeEntry(draft, seat(0), 5), draft, "an index past the end changes nothing");
  });

  it("move up and move down swap an entry with its neighbour, and a move past either end changes nothing", () => {
    const draft = open({ default: [opus, gpt, gemini] });
    assert.deepEqual(texts(moveEntry(draft, DEFAULT, 2, -1).default), ["claude/claude-opus-5-5 high", "antigravity/gemini-4-neon xhigh", "codex/gpt-6.2-sol high"]);
    assert.deepEqual(texts(moveEntry(draft, DEFAULT, 0, 1).default), ["codex/gpt-6.2-sol high", "claude/claude-opus-5-5 high", "antigravity/gemini-4-neon xhigh"]);
    assert.equal(moveEntry(draft, DEFAULT, 0, -1), draft);
    assert.equal(moveEntry(draft, DEFAULT, 2, 1), draft);
  });

  it("moves within one panel seat and leaves the other seats as they are", () => {
    const draft = moveEntry(open({ "interrogate reviewers": [[opus, sonnet], gemini] }), seat(0), 1, -1);
    assert.deepEqual(draft.seats["interrogate reviewers"]?.map(texts), [
      ["claude/claude-sonnet-5-5 high", "claude/claude-opus-5-5 high"],
      ["antigravity/gemini-4-neon xhigh"],
    ]);
  });

  it("starting the judge pool's or a panel's own list copies pstack's default, and clearing it goes back", () => {
    let draft = startOwnList(open({}), "arena runners");
    draft = startOwnList(draft, "arena cross-judge pool");
    assert.deepEqual(draft.seats["arena runners"]?.map(texts), DEFAULT_ROLE_MODELS["arena runners"].map((entry) => [formatEntry(entry)]));
    assert.deepEqual(texts(draft.chains["arena cross-judge pool"] ?? []), texts(DEFAULT_ROLE_MODELS["arena cross-judge pool"]));
    draft = clearList(clearList(draft, "arena runners"), "arena cross-judge pool");
    assert.equal(edited(draft), false);
  });
});

describe("a role's card", () => {
  const profiles: HostProfile[] = [{ id: "fast-worker", model: "claude-sonnet-5-5" }, { id: "no-model" }];

  it("a panel shows each seat's own entries as its own group", () => {
    const views = roleViews(open({ "interrogate reviewers": [[fable, opus], gemini] }), []);
    const reviewers = view(views, "interrogate reviewers");
    assert.equal(reviewers.source, "own");
    assert.deepEqual(reviewers.lists.map(texts), [
      ["claude/claude-fable-5-2 high", "claude/claude-opus-5-5 high"],
      ["antigravity/gemini-4-neon xhigh"],
    ]);
  });

  it("a single-seat role shows its own entries, then the default list with W1's entries struck: already in this list", () => {
    const views = roleViews(open({ default: [opus, gpt], "bug-fix": [gpt, sonnet] }), []);
    const bugFix = view(views, "bug-fix");
    assert.equal(bugFix.source, "own");
    assert.deepEqual(tailText(bugFix), ["claude/claude-opus-5-5 high", "codex/gpt-6.2-sol high [already in this list]"]);
  });

  it("a single-seat role with no own list uses the default list, or pstack's default when there is none", () => {
    const withDefault = view(roleViews(open({ default: [opus, gpt, opus] }), []), "hillclimb");
    assert.equal(withDefault.source, "default list");
    assert.deepEqual(withDefault.lists, []);
    assert.deepEqual(tailText(withDefault), ["claude/claude-opus-5-5 high", "codex/gpt-6.2-sol high", "claude/claude-opus-5-5 high [already in this list]"]);
    const without = view(roleViews(open({}), []), "hillclimb");
    assert.equal(without.source, "pstack");
    assert.deepEqual(without.lists.map(texts), [texts(DEFAULT_ROLE_MODELS.hillclimb)]);
    assert.deepEqual(without.tail, []);
  });

  it("a panel shows the shared tail once, with W2's entries of unknown family struck: unknown family, panels skip it", () => {
    const stored = {
      default: [INHERIT, { profile: "fast-worker" }, { profile: "no-model" }, { profile: "gone" }, gpt],
      "arena runners": [opus, gemini],
    };
    const runners = view(roleViews(open(stored), profiles), "arena runners");
    assert.deepEqual(tailText(runners), [
      "inherit-parent [unknown family, panels skip it]",
      "profile:fast-worker",
      "profile:no-model [unknown family, panels skip it]",
      "profile:gone [unknown family, panels skip it]",
      "codex/gpt-6.2-sol high",
    ]);
  });

  it("a panel strikes an entry that every seat already holds, and names the seats that skip it when only some do", () => {
    const runners = view(roleViews(open({ default: [opus, gpt], "arena runners": [[opus, gpt], [gemini, gpt]] }), []), "arena runners");
    assert.deepEqual(tailText(runners), ["claude/claude-opus-5-5 high (seat 1)", "codex/gpt-6.2-sol high [already in this list] (seat 1, 2)"]);
  });

  it("the judge pool strikes inherit-parent: never judges, and W1's repeats: already in this list", () => {
    const pool = view(roleViews(open({ default: [INHERIT, gemini, gpt], "arena cross-judge pool": [gemini, opus] }), []), "arena cross-judge pool");
    assert.deepEqual(tailText(pool), ["inherit-parent [never judges]", "antigravity/gemini-4-neon xhigh [already in this list]", "codex/gpt-6.2-sol high"]);
  });

  it("keeps exactly the default list entries that the role models file keeps, for every role", () => {
    const stored = {
      default: [opusXhigh, gpt, INHERIT, { profile: "fast-worker" }],
      "swarm workers": [{ profile: "fast-worker" }, sonnet],
      "arena cross-judge pool": [gemini, opus],
      "interrogate reviewers": [[fable, claudeAlt], gemini],
    };
    const roles = loadRoleModels(stored).roles;
    const plans = resolveRolePlans(roles, profiles);
    for (const role of roleViews(openRoleModelsDraft(roles), profiles)) {
      const kept = new Set(role.tail.filter((row) => row.leftOut === null).map((row) => formatEntry(row.target)));
      // A panel's card keeps an entry that any of its seats keeps.
      const inFile = new Set(
        seatsOf(planOf(plans, role.role)).flatMap(({ first, fallbacks }) =>
          [first, ...fallbacks].filter((step) => step.from === "default list").map((step) => formatEntry(step.target)),
        ),
      );
      assert.deepEqual(kept, inFile, role.role);
    }
  });
});

/** Arena runners of Opus and Sonnet: Gemini's seat is swapped for a Sonnet seat. */
const oneFamily = (stored: unknown) => {
  const runners = (n: number): ListPlace => ({ kind: "seat", role: "arena runners", seat: n });
  return removeEntry(addEntry(open(stored), runners(2), target.sonnet), runners(1), 0);
};

const claudeAlt = { provider: "claude-alt", model: "claude-fable-5-2", thinking: "high" };

describe("saving the role models", () => {
  it("writes each changed list in its shortest form: a panel seat of one entry is that entry", () => {
    let draft = open({});
    draft = addEntry(draft, DEFAULT, target.opus);
    draft = addEntry(draft, DEFAULT, INHERIT_PARENT_TARGET);
    draft = addEntry(draft, { kind: "chain", role: "swarm workers" }, target.profile("fast-worker"));
    draft = addEntry(draft, { kind: "chain", role: "swarm workers" }, target.profile("fast-worker", "low"));
    draft = startOwnList(draft, "interrogate reviewers");
    draft = addEntry(draft, seat(0), target.sonnet);
    assert.deepEqual(savedRoleModels(draft, settingsWith({})), {
      default: [opus, INHERIT],
      "swarm workers": [{ profile: "fast-worker" }, { profile: "fast-worker", thinking: "low" }],
      "interrogate reviewers": [[fable, sonnet], opus, gemini],
    });
  });

  it("keeps the other settings and every list the user left alone as written", () => {
    const stored = { "arena runners": [[opus], [gemini]], hillclimb: [gpt] };
    const draft = addEntry(open(stored), BUG_FIX, target.gpt);
    const plan = planRoleModelsSave(draft, settingsWith(stored));
    assert.deepEqual(plan, { kind: "save", values: settingsWith({ ...stored, "bug-fix": [gpt] }) });
  });

  it("runs the strict check, and refuses a one-family panel with the message a hand-edited document gets", () => {
    const stored = { "arena runners": [opus, gemini] };
    assert.deepEqual(planRoleModelsSave(oneFamily(stored), settingsWith(stored)), {
      kind: "invalid",
      message:
        'roleModels "arena runners": every entry is in model family "claude" (claude/claude-opus-5-5 high, claude/claude-sonnet-5-5 high); a panel role needs two model families',
    });
  });

  it("refuses a panel left with one seat", () => {
    const draft = removeEntry(open({ "arena runners": [opus, gemini] }), { kind: "seat", role: "arena runners", seat: 1 }, 0);
    const plan = planRoleModelsSave(draft, settingsWith({ "arena runners": [opus, gemini] }));
    assert.equal(plan.kind, "invalid");
    assert.match("message" in plan ? plan.message : "", /a panel role needs at least two entries/);
    assert.equal(view(roleViews(draft, []), "arena runners").lists.length, 1, "the card shows the one seat left");
  });

  it("rejects a stale draft with a conflict instead of saving over newer role models, in a role or the default list", () => {
    const draft = addEntry(open({}), BUG_FIX, INHERIT_PARENT_TARGET);
    assert.deepEqual(planRoleModelsSave(draft, settingsWith({ "swarm workers": [opus] })), { kind: "conflict", message: ROLE_MODELS_CONFLICT });
    assert.deepEqual(planRoleModelsSave(open({ default: [opus] }), settingsWith({ default: [gpt] })), { kind: "conflict", message: ROLE_MODELS_CONFLICT });
  });

  it("follows another client's save while unedited, and keeps the user's lists once edited", () => {
    const draft = open({});
    const next = loadRoleModels({ "swarm workers": [opus] }).roles;
    assert.deepEqual(texts(entriesAt(followSavedRoleModels(draft, next), { kind: "chain", role: "swarm workers" })), ["claude/claude-opus-5-5 high"]);
    const mine = addEntry(draft, BUG_FIX, INHERIT_PARENT_TARGET);
    assert.equal(followSavedRoleModels(mine, next), mine);
    assert.equal(followSavedRoleModels(draft, loadRoleModels({}).roles), draft);
  });

  it("a hand-edited fallback list opens in its cards and is saved unedited as written", () => {
    const stored = {
      default: [opusXhigh, gpt, INHERIT],
      "swarm workers": [{ profile: "fast-worker" }, sonnet],
      "arena cross-judge pool": [gemini, opus],
      "interrogate reviewers": [[fable, claudeAlt], gemini],
    };
    const draft = open(stored);
    assert.deepEqual(texts(entriesAt(draft, { kind: "chain", role: "swarm workers" })), ["profile:fast-worker", "claude/claude-sonnet-5-5 high"]);
    assert.deepEqual(planRoleModelsSave(draft, settingsWith(stored)), { kind: "save", values: settingsWith(stored) });
  });
});

describe("every 0.1 document the screen saves without edits stays the same document", () => {
  const { fixtures } = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "fixtures", "role-models-0.1.json"), "utf8")) as {
    fixtures: { name: string; document: unknown; strict: "ok" | "error" }[];
  };
  const accepted = fixtures.filter(({ strict }) => strict === "ok");
  it("has the accepted fixtures, a retired role among them", () => {
    assert.ok(accepted.length >= 20);
    assert.ok(accepted.some(({ name }) => name.includes("retired")));
  });
  for (const { name, document } of accepted) {
    it(name, () => {
      const saved = settingsWith(document ?? {});
      const roleModels = savedRoleModels(open(saved.roleModels), saved);
      assert.deepEqual(roleModels, saved.roleModels);
      assert.deepEqual(Object.keys(roleModels as Stored), Object.keys(saved.roleModels as Stored), "keys keep their order");
    });
  }
});

describe("a broken part of a hand-edited document", () => {
  it("a broken role is dropped by a save, as it keeps its default today", () => {
    const sonnetEntry = { provider: "claude", model: "claude-sonnet-5-5", thinking: "high" };
    const saved = settingsWith({ "arena runners": [opus, sonnetEntry], "swarm workers": [gemini] });
    assert.deepEqual(savedRoleModels(open(saved.roleModels), saved), { "swarm workers": [gemini] });
  });

  it("a broken default list: the save warns first, then drops it when the user saves anyway", () => {
    const saved = settingsWith({ default: [opus, "auto"], hillclimb: [gpt] });
    const draft = addEntry(open(saved.roleModels), BUG_FIX, INHERIT_PARENT_TARGET);
    assert.deepEqual(planRoleModelsSave(draft, saved), {
      kind: "confirm",
      message:
        'The saved default list has an error, and this save removes it: roleModels "default" entry 2: "auto" is not an entry; use "inherit-parent", an object with provider, model and thinking, or an object with profile. Press Save anyway to go on, or fix the list in the settings file.',
    });
    assert.deepEqual(savedRoleModels(draft, saved, { dropBrokenDefault: true }), { hillclimb: [gpt], "bug-fix": [INHERIT] });
  });

  it("a broken default list: a save the strict check refuses says why, not the warning", () => {
    const saved = settingsWith({ default: "auto", "arena runners": [opus, gemini] });
    assert.equal(planRoleModelsSave(oneFamily(saved.roleModels), saved).kind, "invalid");
  });
});
