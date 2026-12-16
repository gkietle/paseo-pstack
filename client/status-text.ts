import { hasProfileMark, type ProfileResult } from "../shared/apply-settings.ts";
import { SKILL_ACTIONS, type InstallSkillsResult, type SkillAction } from "../shared/install.ts";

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

/** A pin as the page shows it: the first 12 characters of the commit. */
export const shortPin = (pin: string) => pin.slice(0, 12);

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
  if (entry === undefined) return "Not written yet.";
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
  switch (result.reason) {
    case "clash":
    case "skills-missing":
      return { hint: `Not written at the last save. ${result.message}`, error: null };
    case "no-mode":
    case "failed":
      return { hint: "Not written at the last save.", error: result.message };
    default: {
      const exhaustive: never = result.reason;
      return exhaustive;
    }
  }
}
