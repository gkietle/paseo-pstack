import { z } from "zod";
import { familyOf } from "./model-families.ts";

/** pstack's roles, with the labels that poteto-mode and setup-pstack use. */
export const ROLES = [
  "feature, refactoring",
  "bug-fix",
  "perf-issue",
  "hillclimb",
  "judgment and prose",
  "arena runners",
  "arena cross-judge pool",
  "swarm workers",
  "interrogate reviewers",
] as const;
export type Role = (typeof ROLES)[number];

/** The roles whose list runs one agent per entry, or, for the judge pool, gives the order of choice. */
export const PANEL_ROLES = [
  "arena runners",
  "arena cross-judge pool",
  "interrogate reviewers",
] as const satisfies readonly Role[];

/**
 * Role names that upstream setup-pstack used before the pin. A document may still hold one: it is
 * accepted, changes no role, and gets a warning, so the user can move its entries to a current role.
 */
export const RETIRED_ROLES = [
  "bug-fix, perf-issue",
  "hardest tasks",
  "how explorer",
  "how explainer",
  "how critics",
  "why investigators",
  "why synthesizer",
  "reflect tooling",
  "reflect judgment, divergent, synthesizer",
  "architect runners",
] as const;
type RetiredRole = (typeof RETIRED_ROLES)[number];

export const INHERIT_PARENT = "inherit-parent";

const field = (name: string, pattern: RegExp, rule: string) =>
  z
    .string({
      error: (issue) =>
        issue.input === undefined ? `missing "${name}"` : `"${name}" must be a string, got ${describe(issue.input)}`,
    })
    .regex(pattern, { error: (issue) => `${name} ${JSON.stringify(issue.input)} ${rule}` });

const modelEntrySchema = z.strictObject(
  {
    provider: field("provider", /^[a-z0-9][a-z0-9-]*$/, "must be lowercase letters, digits and hyphens"),
    model: field("model", /^[A-Za-z0-9][^\s,]*$/, "must start with a letter or digit and hold no space or comma"),
    thinking: field("thinking", /^[a-z][a-z0-9-]*$/, "must be a lowercase thinking option ID, such as high"),
  },
  {
    error: (issue) =>
      issue.code === "unrecognized_keys"
        ? `unknown key ${issue.keys.map((key) => JSON.stringify(key)).join(", ")}`
        : `must be an object, got ${describe(issue.input)}`,
  },
);

export type ModelEntry = z.output<typeof modelEntrySchema>;
export type Entry = typeof INHERIT_PARENT | ModelEntry;
type Entries = readonly [Entry, ...Entry[]];

/**
 * The setting: only the roles the user changed. A role with no key keeps its default. A retired
 * role name keeps its value as written, which nothing reads.
 */
export type RoleModels = Partial<Record<Role, Entries>> & Partial<Record<RetiredRole, unknown>>;

const opus = (thinking: string): ModelEntry => ({ provider: "claude", model: "claude-opus-5-5", thinking });
const fable: ModelEntry = { provider: "claude", model: "claude-fable-5-2", thinking: "high" };
const gemini: ModelEntry = { provider: "antigravity", model: "gemini-4-neon", thinking: "xhigh" };

/** pstack's step 5 defaults in setup-pstack, mapped to Paseo providers. `-fast` has no Paseo form. */
export const DEFAULT_ROLE_MODELS: Readonly<Record<Role, Entries>> = {
  "feature, refactoring": [opus("xhigh")],
  "bug-fix": [opus("xhigh")],
  "perf-issue": [opus("xhigh")],
  hillclimb: [opus("xhigh")],
  "judgment and prose": [opus("xhigh")],
  "arena runners": [fable, opus("high"), gemini],
  "arena cross-judge pool": [opus("high"), gemini],
  "swarm workers": [opus("high")],
  "interrogate reviewers": [fable, opus("high"), gemini],
};

function describe(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "a list";
  if (typeof value === "string") return JSON.stringify(value);
  return typeof value === "object" ? "an object" : `${typeof value} ${String(value)}`;
}

export function formatEntry(entry: Entry): string {
  return entry === INHERIT_PARENT ? INHERIT_PARENT : `${entry.provider}/${entry.model} ${entry.thinking}`;
}

const isRole = (key: string): key is Role => (ROLES as readonly string[]).includes(key);
const isRetiredRole = (key: string): key is RetiredRole => (RETIRED_ROLES as readonly string[]).includes(key);
const isPanelRole = (role: Role): boolean => (PANEL_ROLES as readonly string[]).includes(role);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function parseEntry(raw: unknown): { kind: "ok"; entry: Entry } | { kind: "error"; messages: string[] } {
  if (raw === INHERIT_PARENT) return { kind: "ok", entry: INHERIT_PARENT };
  if (typeof raw === "string") {
    return {
      kind: "error",
      messages: [`${JSON.stringify(raw)} is not an entry; use "inherit-parent" or an object with provider, model and thinking`],
    };
  }
  const parsed = modelEntrySchema.safeParse(raw);
  return parsed.success
    ? { kind: "ok", entry: parsed.data }
    : { kind: "error", messages: parsed.error.issues.map((issue) => issue.message) };
}

/** The reason a role's entries break its rule, or null. Model entries are already valid here. */
function roleRuleError(role: Role, entries: Entries): string | null {
  const count = `${entries.length} ${entries.length === 1 ? "entry" : "entries"}`;
  if (!isPanelRole(role)) {
    return entries.length === 1 ? null : `roleModels "${role}": ${count}; this role takes exactly one`;
  }
  if (entries.length < 2) {
    return `roleModels "${role}": ${count}; a panel role needs at least two entries from two model families`;
  }
  const models = entries.filter((entry): entry is ModelEntry => entry !== INHERIT_PARENT);
  if (models.length === 0) {
    return `roleModels "${role}": every entry is "inherit-parent", which is one model; a panel role needs two model families`;
  }
  if (models.length < entries.length) return null;
  const lookups = models.map((entry) => familyOf(entry.model));
  if (lookups.some((lookup) => lookup.kind === "unknown")) return null;
  const families = new Set(lookups.map((lookup) => lookup.family));
  if (families.size > 1) return null;
  const [family] = families;
  return `roleModels "${role}": every entry is in model family "${family}" (${entries.map(formatEntry).join(", ")}); a panel role needs two model families`;
}

/** What is wrong with the document, by the part it breaks. The messages name the role, the entry and the value. */
export type RoleProblem =
  | { kind: "document"; message: string }
  | { kind: "unknown-role"; message: string }
  | { kind: "role"; role: Role; messages: [string, ...string[]] };

export type ParsedRoleModels = { roles: RoleModels; problems: RoleProblem[] };

/**
 * Reads a `roleModels` document role by role and throws nothing. `roles` holds the valid roles;
 * `problems` holds each broken part. A broken role is left out, so it keeps its default, and a
 * document that is not an object leaves every role out.
 */
export function parseRoleModels(raw: unknown): ParsedRoleModels {
  if (!isRecord(raw)) {
    return {
      roles: {},
      problems: [{ kind: "document", message: `roleModels must be an object that maps role names to lists, got ${describe(raw)}` }],
    };
  }
  const problems: RoleProblem[] = [];
  const roles: RoleModels = {};
  for (const [key, list] of Object.entries(raw)) {
    if (isRetiredRole(key)) {
      roles[key] = list;
      continue;
    }
    if (!isRole(key)) {
      problems.push({
        kind: "unknown-role",
        message: `roleModels: unknown role ${JSON.stringify(key)}. The roles are ${ROLES.map((role) => `"${role}"`).join(", ")}`,
      });
      continue;
    }
    if (!Array.isArray(list)) {
      problems.push({ kind: "role", role: key, messages: [`roleModels "${key}" must be a list of entries, got ${describe(list)}`] });
      continue;
    }
    const entries: Entry[] = [];
    const messages: string[] = [];
    list.forEach((item: unknown, index) => {
      const parsed = parseEntry(item);
      if (parsed.kind === "ok") entries.push(parsed.entry);
      else for (const message of parsed.messages) messages.push(`roleModels "${key}" entry ${index + 1}: ${message}`);
    });
    const [firstMessage, ...otherMessages] = messages;
    if (firstMessage !== undefined) {
      problems.push({ kind: "role", role: key, messages: [firstMessage, ...otherMessages] });
      continue;
    }
    const [first, ...rest] = entries;
    if (first === undefined) {
      problems.push({
        kind: "role",
        role: key,
        messages: [`roleModels "${key}": the list is empty; remove the role to use its default`],
      });
      continue;
    }
    const nonEmpty: Entries = [first, ...rest];
    const ruleError = roleRuleError(key, nonEmpty);
    if (ruleError !== null) problems.push({ kind: "role", role: key, messages: [ruleError] });
    else roles[key] = nonEmpty;
  }
  return { roles, problems };
}

function problemMessages(problem: RoleProblem): string[] {
  return problem.kind === "role" ? problem.messages : [problem.message];
}

/** The warning for a problem: what is wrong, then what the plugin does about it. */
function problemWarning(problem: RoleProblem): string {
  switch (problem.kind) {
    case "document":
      return `${problem.message}. Every role uses its default.`;
    case "unknown-role":
      return `${problem.message}. It is ignored.`;
    case "role":
      return `${problem.messages.join("; ")}. The default is used for "${problem.role}".`;
    default: {
      const exhaustive: never = problem;
      return exhaustive;
    }
  }
}

export type LoadedRoleModels = { roles: RoleModels; warnings: string[] };

/**
 * The lenient view, for reading a stored document: the hook, the role models file and the
 * settings screen's display. A broken role keeps its default and gets a warning; the warnings of
 * the valid roles follow.
 */
export function loadRoleModels(raw: unknown): LoadedRoleModels {
  const { roles, problems } = parseRoleModels(raw);
  return { roles, warnings: [...problems.map(problemWarning), ...roleModelWarnings(roles)] };
}

export type RoleModelsCheck = { kind: "ok"; value: RoleModels } | { kind: "error"; messages: [string, ...string[]] };

/** The strict view, for a save: any problem refuses the whole document, with each message. */
export function checkRoleModels(raw: unknown): RoleModelsCheck {
  const { roles, problems } = parseRoleModels(raw);
  const [firstMessage, ...otherMessages] = problems.flatMap(problemMessages);
  return firstMessage === undefined ? { kind: "ok", value: roles } : { kind: "error", messages: [firstMessage, ...otherMessages] };
}

/**
 * The strict check as a schema. Paseo's settings store reports only the issue messages, without
 * their paths, so each message names the role, the entry and the value itself.
 */
export const roleModelsSchema = z.unknown().transform((raw, context): RoleModels => {
  const checked = checkRoleModels(raw);
  if (checked.kind === "ok") return checked.value;
  for (const message of checked.messages) context.addIssue({ code: "custom", message });
  return z.NEVER;
});

export type ResolvedRole = { role: Role; source: "default" | "setting"; entries: Entries };

/** Every role in pstack's order, with the entries that apply to it. */
export function resolveRoleModels(overrides: RoleModels): ResolvedRole[] {
  return ROLES.map((role) => {
    const entries = overrides[role];
    return entries ? { role, source: "setting", entries } : { role, source: "default", entries: DEFAULT_ROLE_MODELS[role] };
  });
}

/** Warnings for a valid setting: model IDs missing from the family table, and panels the table cannot check. */
export function roleModelWarnings(overrides: RoleModels): string[] {
  const warnings: string[] = [];
  for (const role of ROLES) {
    const entries = overrides[role];
    if (!entries) continue;
    const families = new Set<string>();
    for (const entry of entries) {
      if (entry === INHERIT_PARENT) continue;
      const lookup = familyOf(entry.model);
      families.add(lookup.family);
      if (lookup.kind === "unknown") {
        warnings.push(`roleModels "${role}": model "${entry.model}" is not in the family table, so its family is "${lookup.family}"`);
      }
    }
    if (isPanelRole(role) && families.size < 2) {
      warnings.push(
        `roleModels "${role}": the family table cannot show two model families here, so this panel may run on one family`,
      );
    }
  }
  for (const retired of RETIRED_ROLES) {
    if (Object.hasOwn(overrides, retired)) {
      warnings.push(`roleModels "${retired}" is a retired pstack role and changes no role. Move its entries to a current role.`);
    }
  }
  return warnings;
}
