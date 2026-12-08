import { z } from "zod";
import {
  DEFAULT_KEY,
  INHERIT_PARENT,
  POOL_ROLE,
  ROLES,
  checkRoleModels,
  formatEntry,
  isPanelRole,
  isSingleSeatRole,
  loadRoleModels,
  type Chain,
  type Role,
  type RoleModels,
  type Target,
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
export function formatRoleLine(entries: readonly Target[] | undefined): string {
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

/**
 * What a role's field shows for a saved value. A field holds one entry per comma, and each entry
 * is a model or `inherit-parent`: that is a single-seat role's one entry, a panel's seats of one,
 * or the judge pool's try order. Any other value, a chain, a profile entry or a nested seat, is
 * `read-only`: its text is only to read, and a save keeps the saved value as it is.
 */
type RoleLine = { kind: "editable" | "read-only"; text: string };

const isShown = (chain: Chain): boolean => chain.every((target) => target.kind !== "profile");

function savedLine(saved: RoleModels, role: Role): RoleLine {
  if (role === POOL_ROLE) {
    const chain = saved.chains[role];
    return { kind: !chain || isShown(chain) ? "editable" : "read-only", text: formatRoleLine(chain) };
  }
  if (isSingleSeatRole(role)) {
    const chain = saved.chains[role];
    if (!chain) return { kind: "editable", text: "" };
    return { kind: chain.length === 1 && isShown(chain) ? "editable" : "read-only", text: chain.map(formatEntry).join(" > ") };
  }
  const seats = saved.seats[role];
  if (!seats) return { kind: "editable", text: "" };
  const shown = seats.every((chain) => chain.length === 1 && isShown(chain));
  return { kind: shown ? "editable" : "read-only", text: seats.map((chain) => chain.map(formatEntry).join(" > ")).join(", ") };
}

function textsOf(saved: RoleModels): Partial<Record<Role, string>> {
  const texts: Partial<Record<Role, string>> = {};
  for (const role of ROLES) texts[role] = savedLine(saved, role).text;
  return texts;
}

export function openRoleModelsDraft(saved: RoleModels): RoleModelsDraft {
  return { texts: textsOf(saved), base: saved };
}

/** The roles whose saved value no field can show. The screen has no field for the `default` list at all. */
export function readOnlyRoles(draft: RoleModelsDraft): Role[] {
  return ROLES.filter((role) => savedLine(draft.base, role).kind === "read-only");
}

function sameRoleModels(a: RoleModels, b: RoleModels): boolean {
  return (
    formatRoleLine(a.default ?? undefined) === formatRoleLine(b.default ?? undefined) &&
    ROLES.every((role) => savedLine(a, role).text === savedLine(b, role).text)
  );
}

function edited(draft: RoleModelsDraft): boolean {
  return ROLES.some((role) => draftText(draft, role) !== savedLine(draft.base, role).text);
}

/** An unedited draft follows the saved roles; an edited one keeps the user's text. */
export function followSavedRoleModels(draft: RoleModelsDraft, saved: RoleModels): RoleModelsDraft {
  if (sameRoleModels(draft.base, saved) || edited(draft)) return draft;
  return openRoleModelsDraft(saved);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Builds the document to save from every field, if the roles the draft was opened from are still
 * the saved ones. A field left as it was keeps its saved value as written, and so does the
 * `default` list. A field that was changed goes through the strict check, so the screen refuses a
 * value that a hand-edited file would fall back on, with the message that names it. A field that
 * a text cannot edit refuses a change.
 */
export function planRoleModelsSave(draft: RoleModelsDraft, saved: PstackSettings): RoleModelsSave {
  if (!sameRoleModels(draft.base, loadRoleModels(saved.roleModels).roles)) return { kind: "conflict", message: ROLE_MODELS_CONFLICT };
  const stored = isRecord(saved.roleModels) ? saved.roleModels : {};
  const roleModels: Record<string, unknown> = {};
  if (draft.base.default !== null && Object.hasOwn(stored, DEFAULT_KEY)) roleModels[DEFAULT_KEY] = stored[DEFAULT_KEY];
  for (const role of ROLES) {
    const line = savedLine(draft.base, role);
    const text = draftText(draft, role);
    if (text === line.text) {
      if (text !== "" && Object.hasOwn(stored, role)) roleModels[role] = stored[role];
      continue;
    }
    if (line.kind === "read-only") {
      return {
        kind: "invalid",
        message: `Role models "${role}" holds a list that this field cannot show or change. Put its text back as it was, or edit the settings file.`,
      };
    }
    const parsed = parseRoleLine(role, text);
    if (parsed.kind === "error") return { kind: "invalid", message: parsed.message };
    if (parsed.kind === "none") continue;
    if (isSingleSeatRole(role) && parsed.entries.length !== 1) {
      return { kind: "invalid", message: `roleModels "${role}": ${parsed.entries.length} entries; this role takes exactly one` };
    }
    roleModels[role] = parsed.entries;
  }
  const checked = checkRoleModels(roleModels);
  if (checked.kind === "error") return { kind: "invalid", message: checked.messages.join("\n") };
  return { kind: "save", values: { ...saved, roleModels: z.json().parse(roleModels) } };
}
