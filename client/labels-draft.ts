import { loadCoordinatorLabels, type PstackSettings } from "../shared/settings.ts";

/** The two settings that hold a list of labels, each with its own field on the screen. */
export type LabelField = "excludeLabels" | "coordinatorLabels";

/**
 * The text in a label list field, the saved entries it was opened from, and whether the user typed
 * in it since then. Text the screen puts in the field is not an edit.
 */
export interface LabelsDraft {
  text: string;
  base: readonly string[];
  edited: boolean;
}

export type LabelsSave =
  | { kind: "conflict"; message: string }
  | { kind: "invalid"; message: string }
  /** `draft` is what the field shows once the save succeeds. */
  | { kind: "save"; values: PstackSettings; draft: LabelsDraft };

export const LABELS_CONFLICT: Readonly<Record<LabelField, string>> = {
  excludeLabels: "The excluded label keys changed on another client. Reload before saving again.",
  coordinatorLabels: "The coordinator labels changed on another client. Reload before saving again.",
};

/** Turns "a, b,,a" into ["a", "b"]. */
export function parseLabelKeys(text: string): string[] {
  return [...new Set(text.split(",").map((key) => key.trim()).filter((key) => key.length > 0))];
}

export function formatLabelKeys(keys: readonly string[]): string {
  return keys.join(", ");
}

export function openDraft(saved: readonly string[]): LabelsDraft {
  return { text: formatLabelKeys(saved), base: [...saved], edited: false };
}

/** The user typed `text` in the field. */
export function changeText(draft: LabelsDraft, text: string): LabelsDraft {
  return { ...draft, text, edited: true };
}

function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((key, index) => key === b[index]);
}

/**
 * An unedited draft follows the saved entries. A draft the user typed in keeps its text, also when
 * the user typed it back to the text it opened with.
 */
export function followSaved(draft: LabelsDraft, saved: readonly string[]): LabelsDraft {
  if (draft.edited || sameKeys(draft.base, saved)) return draft;
  return openDraft(saved);
}

/**
 * Saves the draft over the saved settings only if the entries it was opened from are still the
 * saved ones. Paseo rejects the save if the revision is stale, for a change it has not shown yet.
 * A coordinator label that the hook would skip is refused here.
 */
export function planLabelsSave(field: LabelField, draft: LabelsDraft, saved: PstackSettings): LabelsSave {
  if (!sameKeys(draft.base, saved[field])) return { kind: "conflict", message: LABELS_CONFLICT[field] };
  const entries = parseLabelKeys(draft.text);
  if (field === "coordinatorLabels") {
    const { warnings } = loadCoordinatorLabels(entries);
    if (warnings.length > 0) return { kind: "invalid", message: warnings.join("\n") };
  }
  return { kind: "save", values: { ...saved, [field]: entries }, draft: openDraft(entries) };
}

/** Reload drops the user's text and shows the saved entries. */
export function reloadDraft(field: LabelField, saved: PstackSettings): LabelsDraft {
  return openDraft(saved[field]);
}
