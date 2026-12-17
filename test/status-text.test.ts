import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  installPlan,
  installedLine,
  offersReviewed,
  reviewedLine,
  profileOutcome,
  profileText,
  skillGroups,
  upstreamLine,
  type Installed,
  type Upstream,
} from "../client/status-text.ts";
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
    assert.equal(profileText(undefined), "Paseo has no profile with this id.");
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

  it("says that the last save removed a profile, and why, as a hint", () => {
    const message = "It reads the `poteto-mode` skill, but this plugin does not own the folder of that name in /home/u/.agents/skills.";
    assert.deepEqual(profileOutcome({ kind: "removed", id: "poteto-agent", reason: "skills-clash", message }), {
      hint: `Removed at the last save. ${message}`,
      error: null,
    });
    assert.deepEqual(profileOutcome({ kind: "not-written", id: "poteto-agent", reason: "skills-clash", message }), {
      hint: `Not written at the last save. ${message}`,
      error: null,
    });
  });
});

describe("the pstack skills section", () => {
  const newest = "4f2a9c1e0b7d3a5f6e8c9b0a1d2e3f4a5b6c7d8e";
  const older = "0123456789abcdef0123456789abcdef01234567";
  const pinned = "aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb";
  const checked = (latest: string | { error: string }, reviewed = pinned): Upstream => ({
    kind: "checked",
    result: {
      latest:
        typeof latest === "string"
          ? { kind: "found", commit: latest, date: "2026-12-15T09:41:07+07:00", subject: "pstack: tighten the arena brief" }
          : { kind: "error", message: latest.error },
      reviewed: { commit: reviewed },
    },
  });
  const upstream = checked(newest);
  const installedAt = (commit: string | null): Installed => ({
    kind: "read",
    status: { installed: commit === null ? null : { commit, installedAt: "2026-12-10T08:00:00Z" }, target: "/home/u/.agents/skills" },
  });

  it("shows the newest commit as a short sha with its date and subject, the reviewed commit, and the installed commit with its time", () => {
    assert.deepEqual(upstreamLine(upstream), { hint: '4f2a9c1, 2026-12-15 09:41, "pstack: tighten the arena brief"', error: null });
    assert.deepEqual(reviewedLine(upstream), { hint: "aa9d1df, the commit this version of paseo-pstack was tested at.", error: null });
    assert.deepEqual(installedLine(installedAt(older)), { hint: "0123456, installed 2026-12-10 08:00, in /home/u/.agents/skills", error: null });
    assert.deepEqual(installedLine(installedAt(null)), { hint: "Not installed. The skills go to /home/u/.agents/skills.", error: null });
  });

  it("shows a failed check or read as an error, in the words the server sent", () => {
    const message = "git is not installed on the daemon host.";
    assert.deepEqual(upstreamLine(checked({ error: message })), { hint: "Could not check upstream.", error: message });
    assert.deepEqual(upstreamLine({ kind: "error", message }), { hint: "Could not check upstream.", error: message });
    assert.deepEqual(installedLine({ kind: "error", message: "timed out" }), { hint: "Could not read the installed commit.", error: "timed out" });
  });

  it("sends the newest commit it shows, labelled Install when nothing is installed and Update otherwise", () => {
    assert.deepEqual([installPlan(upstream, installedAt(null), false).label, installPlan(upstream, installedAt(null), false).commit], ["Install", newest]);
    assert.deepEqual([installPlan(upstream, installedAt(older), false).label, installPlan(upstream, installedAt(older), false).commit], ["Update", newest]);
  });

  it("offers Reinstall at the installed commit, so the same commit can be installed again", () => {
    assert.deepEqual([installPlan(upstream, installedAt(newest), false).label, installPlan(upstream, installedAt(newest), false).commit], ["Reinstall", newest]);
    const atPin = checked(pinned);
    assert.deepEqual([installPlan(atPin, installedAt(pinned), false).label, installPlan(atPin, installedAt(pinned), false).commit], ["Reinstall", pinned]);
  });

  it("offers the reviewed commit when it differs from the newest one, or when the newest is unknown", () => {
    assert.equal(offersReviewed(upstream), true);
    assert.equal(offersReviewed(checked(pinned)), false);
    const failed = checked({ error: "network down" });
    assert.equal(offersReviewed(failed), true);
    assert.equal(installPlan(failed, installedAt(older), false).commit, null);
    assert.deepEqual([installPlan(failed, installedAt(older), false, "reviewed").label, installPlan(failed, installedAt(older), false, "reviewed").commit], ["Update", pinned]);
    assert.equal(installPlan(failed, installedAt(null), false, "reviewed").label, "Install");
  });

  it("is disabled while a call runs and until both commits are known", () => {
    assert.equal(installPlan(upstream, installedAt(older), true).commit, null);
    assert.equal(installPlan(upstream, installedAt(newest), true).commit, null);
    assert.equal(installPlan(upstream, installedAt(null), true).label, "Install");
    const unknown: [Upstream, Installed][] = [
      [{ kind: "checking" }, installedAt(older)],
      [{ kind: "error", message: "paseo-pstack cannot find its installed folder" }, installedAt(older)],
      [upstream, { kind: "reading" }],
      [upstream, { kind: "error", message: "timed out" }],
    ];
    for (const [up, inst] of unknown) {
      assert.equal(installPlan(up, inst, false).commit, null, JSON.stringify([up, inst]));
      assert.equal(installPlan(up, inst, false, "reviewed").commit, null, JSON.stringify([up, inst]));
    }
  });
});
