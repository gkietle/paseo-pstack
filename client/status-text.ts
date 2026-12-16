import { hasProfileMark, type ProfileResult } from "../shared/apply-settings.ts";
import { SKILL_ACTIONS, type SkillAction } from "../shared/install.ts";
import type { CheckUpstreamResult, InstallSkillsResult, InstallStatusResult } from "./pending-contracts.ts";

/** What an install did to a skill, in the words the settings page shows. */
export const ACTION_WORDS: Record<SkillAction, string> = {
  added: "Installed",
  updated: "Updated",
  unchanged: "Already up to date",
  "kept-deleted": "Not installed again, because you deleted them",
  clash: "Skipped, because a folder this plugin did not install has the same name",
  removed: "Removed, because pstack no longer has them",
};

/** The skills of an install, one group per action that has any, in the order of `SKILL_ACTIONS`. */
export function skillGroups(skills: Extract<InstallSkillsResult, { kind: "done" }>["skills"]): { label: string; names: string[] }[] {
  return SKILL_ACTIONS.map((action) => ({
    label: ACTION_WORDS[action],
    names: skills.filter((skill) => skill.action === action).map(({ name }) => name),
  })).filter(({ names }) => names.length > 0);
}

/** A commit as the page shows it: its first 7 characters. */
export const shortSha = (commit: string) => commit.slice(0, 7);

/** An ISO time as `YYYY-MM-DD HH:MM`, in the time zone it was written in. Any other text shows as it is. */
export function shortTime(time: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(time);
  return match ? `${match[1]} ${match[2]}` : time;
}

/** The newest upstream commit, while the page checks it and after. */
export type Upstream = { kind: "checking" } | CheckUpstreamResult;
/** The installed commit, while the page reads it and after. */
export type Installed = { kind: "reading" } | { kind: "read"; status: InstallStatusResult } | { kind: "error"; message: string };

type Line = { hint: string; error: string | null };

export function upstreamLine(upstream: Upstream): Line {
  switch (upstream.kind) {
    case "checking":
      return { hint: "Checking upstream.", error: null };
    case "found":
      return { hint: `${shortSha(upstream.commit)}, ${shortTime(upstream.date)}, "${upstream.subject}"`, error: null };
    case "error":
      return { hint: "Could not check upstream.", error: upstream.message };
    default: {
      const exhaustive: never = upstream;
      return exhaustive;
    }
  }
}

export function installedLine(installed: Installed): Line {
  switch (installed.kind) {
    case "reading":
      return { hint: "Reading the installed commit.", error: null };
    case "read": {
      const { installed: current, target } = installed.status;
      if (current === null) return { hint: `Not installed. The skills go to ${target}.`, error: null };
      return { hint: `${shortSha(current.commit)}, installed ${shortTime(current.installedAt)}, in ${target}`, error: null };
    }
    case "error":
      return { hint: "Could not read the installed commit.", error: installed.message };
    default: {
      const exhaustive: never = installed;
      return exhaustive;
    }
  }
}

/** The Install or Update button. `commit` is the commit it sends, and null when the button is disabled. */
export type InstallPlan = { label: "Install" | "Update"; hint: string; commit: string | null };

/**
 * The button sends the upstream commit the page shows. It is disabled while any call runs, until
 * both commits are known, and when they match.
 */
export function installPlan(upstream: Upstream, installed: Installed, busy: boolean): InstallPlan {
  const label = installed.kind === "read" && installed.status.installed === null ? "Install" : "Update";
  const plan = (hint: string, commit: string | null): InstallPlan => ({ label, hint, commit: busy ? null : commit });
  if (upstream.kind === "checking") return plan("Waiting for the upstream check.", null);
  if (upstream.kind === "error") return plan("There is no upstream commit to install. Press Refresh to check again.", null);
  if (installed.kind === "reading") return plan("Waiting for the installed commit.", null);
  if (installed.kind === "error") return plan("The installed commit is unknown. Press Refresh to read it again.", null);
  const sha = shortSha(upstream.commit);
  const current = installed.status.installed;
  if (current === null) return plan(`Fetches pstack at ${sha}, builds it, and installs the skills.`, upstream.commit);
  if (current.commit === upstream.commit) return plan(`The installed skills are at ${sha}, the newest upstream commit.`, null);
  return plan(`Fetches pstack at ${sha}, builds it, and replaces the installed skills.`, upstream.commit);
}

/** A profile as `config.get()` gives it in `agentProfiles`, with only the fields the page reads. */
export type ProfileEntry = {
  id: string;
  provider: string;
  model?: string | undefined;
  modeId?: string | undefined;
  thinkingOptionId?: string | undefined;
  notes?: string | undefined;
};

/** One line on a profile as `config.json` holds it now. */
export function profileText(entry: ProfileEntry | undefined): string {
  if (entry === undefined) return "Paseo has no profile with this id.";
  if (!hasProfileMark(entry.notes)) return "A profile of yours has this id, so this plugin does not write it.";
  const model = entry.model === undefined ? entry.provider : `${entry.provider}/${entry.model}`;
  const parts = [model, entry.thinkingOptionId && `thinking ${entry.thinkingOptionId}`, entry.modeId && `mode ${entry.modeId}`];
  return `${parts.filter(Boolean).join(", ")}.`;
}

/** One line on what the last apply did to a profile. A refusal the user can fix here is not an error. */
export function profileOutcome(result: ProfileResult): { hint: string; error: string | null } {
  if (result.kind === "written") {
    return { hint: result.changed ? "Written at the last save." : "Already up to date at the last save.", error: null };
  }
  if (result.kind === "removed") return { hint: `Removed at the last save. ${result.message}`, error: null };
  const { reason } = result;
  switch (reason) {
    case "clash":
    case "skills-missing":
    case "skills-clash":
      return { hint: `Not written at the last save. ${result.message}`, error: null };
    case "no-mode":
    case "failed":
      return { hint: "Not written at the last save.", error: result.message };
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}
