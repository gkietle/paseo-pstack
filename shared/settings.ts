import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const pstackSettings = defineSettings({
  id: "settings",
  scope: "host",
  version: 1,
  schema: z.object({
    principles: z.enum(["off", "on"]).default("off"),
    excludeLabels: z.array(z.string()).default([]),
    // `key=value` entries. Any string loads: `loadCoordinatorLabels` skips a bad one, so a typo cannot fail the document.
    coordinatorLabels: z.array(z.string()).default([]),
    // Kept as written. `loadRoleModels` judges it role by role, so one broken role cannot fail the document.
    roleModels: z.json().default({}),
    // The permission mode the coordinator line asks for each child agent.
    childMode: z.enum(["no-wider", "full-access"]).default("no-wider"),
  }),
});

export type PstackSettings = z.output<typeof pstackSettings.schema>;

export interface LabelPair {
  key: string;
  value: string;
}

/**
 * Splits each `coordinatorLabels` entry at its first `=`. Both sides must be non-empty with no
 * space at either end; any other entry is skipped with a warning, so it matches no agent.
 */
export function loadCoordinatorLabels(entries: readonly string[]): { pairs: LabelPair[]; warnings: string[] } {
  const pairs: LabelPair[] = [];
  const warnings: string[] = [];
  const isPart = (part: string) => part.length > 0 && part === part.trim();
  for (const entry of entries) {
    const at = entry.indexOf("=");
    const key = entry.slice(0, at);
    const value = entry.slice(at + 1);
    if (at !== -1 && isPart(key) && isPart(value)) pairs.push({ key, value });
    else warnings.push(`coordinatorLabels entry ${JSON.stringify(entry)} is not key=value, so it matches no agent.`);
  }
  return { pairs, warnings };
}
