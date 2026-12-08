import { z } from "zod";
import {
  INHERIT_PARENT,
  ROLES,
  checkRoleModels,
  formatEntry,
  loadRoleModels,
  type Entry,
  type Role,
  type RoleModels,
} from "../shared/role-models.ts";
import type { PstackSettings } from "../shared/settings.ts";

/** The text in each role's field, and the saved roles it was opened from. */
export interface RoleModelsDraft {
  /** A role with no text here has an empty field. */
  texts: Readonly<Partial<Record<Role, string>>>;
  base: RoleModels;
}

export type RoleModelsSave =
  | { kind: "conflict"; message: string }
  | { kind: "invalid"; message: string }
  | { kind: "save"; values: PstackSettings };

export const ROLE_MODELS_CONFLICT = "The role models changed on another client. Reload before saving again.";

/** One field's text: `inherit-parent` or `<provider>/<model> <thinking>`, separated by commas. */
export function formatRoleLine(entries: readonly Entry[] | undefined): string {
  return entries ? entries.map(formatEntry).join(", ") : "";
}

type LineParse = { kind: "none" } | { kind: "entries"; entries: unknown[] } | { kind: "error"; message: string };

/**
 * Splits a field into entries. An empty field means the role keeps its default. A save checks
 * the values with `checkRoleModels`, which applies the same rules as for a hand-edited document.
 */
export function parseRoleLine(role: Role, text: string): LineParse {
  const items = text.split(",").map((item) => item.trim()).filter((item) => item.length > 0);
  if (items.length === 0) return { kind: "none" };
  const entries: unknown[] = [];
  for (const item of items) {
    if (item === INHERIT_PARENT) {
      entries.push(INHERIT_PARENT);
      continue;
    }
    // The provider ends at the first slash, so a model ID may hold one, as OpenCode's do.
    const match = /^([^/\s]+)\/(\S+)\s+(\S+)$/.exec(item);
    if (!match) {
      return {
        kind: "error",
        message: `Role models "${role}": "${item}" is not an entry. Write <provider>/<model> <thinking>, such as claude/claude-opus-5-5 high, or inherit-parent.`,
      };
    }
    const [, provider, model, thinking] = match;
    entries.push({ provider, model, thinking });
  }
  return { kind: "entries", entries };
}

export function draftText(draft: RoleModelsDraft, role: Role): string {
  return draft.texts[role] ?? "";
}

function textsOf(saved: RoleModels): Partial<Record<Role, string>> {
  const texts: Partial<Record<Role, string>> = {};
  for (const role of ROLES) texts[role] = formatRoleLine(saved[role]);
  return texts;
}

export function openRoleModelsDraft(saved: RoleModels): RoleModelsDraft {
  return { texts: textsOf(saved), base: saved };
}

function sameRoleModels(a: RoleModels, b: RoleModels): boolean {
  return ROLES.every((role) => formatRoleLine(a[role]) === formatRoleLine(b[role]));
}

function edited(draft: RoleModelsDraft): boolean {
  return ROLES.some((role) => draftText(draft, role) !== formatRoleLine(draft.base[role]));
}

/** An unedited draft follows the saved roles; an edited one keeps the user's text. */
export function followSavedRoleModels(draft: RoleModelsDraft, saved: RoleModels): RoleModelsDraft {
  if (sameRoleModels(draft.base, saved) || edited(draft)) return draft;
  return openRoleModelsDraft(saved);
}

/**
 * Builds the document to save from every field, if the roles the draft was opened from are still
 * the saved ones. The fields go through the strict check, so the screen refuses a value that a
 * hand-edited file would fall back on, with the message that names it.
 */
export function planRoleModelsSave(draft: RoleModelsDraft, saved: PstackSettings): RoleModelsSave {
  if (!sameRoleModels(draft.base, loadRoleModels(saved.roleModels).roles)) return { kind: "conflict", message: ROLE_MODELS_CONFLICT };
  const roleModels: Record<string, unknown[]> = {};
  for (const role of ROLES) {
    const parsed = parseRoleLine(role, draftText(draft, role));
    if (parsed.kind === "error") return { kind: "invalid", message: parsed.message };
    if (parsed.kind === "entries") roleModels[role] = parsed.entries;
  }
  const checked = checkRoleModels(roleModels);
  if (checked.kind === "error") return { kind: "invalid", message: checked.messages.join("\n") };
  return { kind: "save", values: { ...saved, roleModels: z.json().parse(checked.value) } };
}
