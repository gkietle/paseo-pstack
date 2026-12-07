import type { PstackSettings } from "../shared/settings.ts";

/** The text in the excluded label keys field, and the saved keys it was opened from. */
export interface LabelsDraft {
  text: string;
  base: readonly string[];
}

export type LabelsSave =
  | { kind: "conflict"; message: string }
  | { kind: "save"; values: PstackSettings };

export const LABELS_CONFLICT =
  "The excluded label keys changed on another client. Reload before saving again.";

/** Turns "a, b,,a" into ["a", "b"]. */
export function parseLabelKeys(text: string): string[] {
  return [...new Set(text.split(",").map((key) => key.trim()).filter((key) => key.length > 0))];
}

export function formatLabelKeys(keys: readonly string[]): string {
  return keys.join(", ");
}

export function openDraft(saved: readonly string[]): LabelsDraft {
  return { text: formatLabelKeys(saved), base: [...saved] };
}

function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((key, index) => key === b[index]);
}

/** An unedited draft follows the saved keys; an edited one keeps the user's text. */
export function followSaved(draft: LabelsDraft, saved: readonly string[]): LabelsDraft {
  if (sameKeys(draft.base, saved)) return draft;
  if (draft.text !== formatLabelKeys(draft.base)) return draft;
  return openDraft(saved);
}

/**
 * Saves the draft over the saved settings only if the keys it was opened from are still the
 * saved ones. Paseo rejects the save if the revision is stale, for a change it has not shown yet.
 */
export function planLabelsSave(draft: LabelsDraft, saved: PstackSettings): LabelsSave {
  if (!sameKeys(draft.base, saved.excludeLabels)) return { kind: "conflict", message: LABELS_CONFLICT };
  return { kind: "save", values: { ...saved, excludeLabels: parseLabelKeys(draft.text) } };
}
