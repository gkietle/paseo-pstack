import { z } from "zod";
import { familyOf, vendorOf } from "./model-families.ts";

export const SINGLE_SEAT_ROLES = [
  "feature, refactoring",
  "bug-fix",
  "perf-issue",
  "hillclimb",
  "judgment and prose",
  "swarm workers",
] as const;
export type SingleSeatRole = (typeof SINGLE_SEAT_ROLES)[number];

/** The judge pool's list is one seat's try order: the coordinator takes the first judge that works. */
export const POOL_ROLE = "arena cross-judge pool";
export type PoolRole = typeof POOL_ROLE;

/** The roles that run one child per seat. */
export const PANEL_ROLES = ["arena runners", "interrogate reviewers"] as const;
export type PanelRole = (typeof PANEL_ROLES)[number];

export type Role = SingleSeatRole | PoolRole | PanelRole;

/** pstack's roles, in the order poteto-mode and setup-pstack list them. */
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

/** The key that holds the default list. No role has this name. */
export const DEFAULT_KEY = "default";

export const INHERIT_PARENT = "inherit-parent";

const field = (name: string, pattern: RegExp, rule: string) =>
  z
    .string({
      error: (issue) =>
        issue.input === undefined ? `missing "${name}"` : `"${name}" must be a string, got ${describe(issue.input)}`,
    })
    .regex(pattern, { error: (issue) => `${name} ${JSON.stringify(issue.input)} ${rule}` });

const providerField = field("provider", /^[a-z0-9][a-z0-9-]*$/, "must be lowercase letters, digits and hyphens").brand<"ProviderId">();
// Every character after the first is printable ASCII, 0x21 to 0x7E, except the comma at 0x2C.
const modelField = field(
  "model",
  /^[A-Za-z0-9][\x21-\x2B\x2D-\x7E]*$/,
  "must start with a letter or digit and hold only printable ASCII, with no space or comma",
).brand<"ModelId">();
const thinkingField = field("thinking", /^[a-z][a-z0-9-]*$/, "must be a lowercase thinking option ID, such as high").brand<"ThinkingId">();
// The app makes profile IDs like `agent_profile_<time>_<random>`, and a hand-written one is a slug.
const profileField = field(
  "profile",
  /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
  "must be letters, digits, hyphens and underscores, starting with a letter or digit",
).brand<"ProfileId">();

export type ProviderId = z.output<typeof providerField>;
export type ModelId = z.output<typeof modelField>;
export type ThinkingId = z.output<typeof thinkingField>;
export type ProfileId = z.output<typeof profileField>;

const objectError = (issue: { code: string; input?: unknown; keys?: string[] }) =>
  issue.code === "unrecognized_keys"
    ? `unknown key ${(issue.keys ?? []).map((key) => JSON.stringify(key)).join(", ")}`
    : `must be an object, got ${describe(issue.input)}`;

const modelFields = z.strictObject(
  { provider: providerField, model: modelField, thinking: thinkingField },
  { error: objectError },
);
const profileFields = z.strictObject({ profile: profileField, thinking: thinkingField.optional() }, { error: objectError });

/** One thing to open. A profile with no `thinking` uses the profile's own. */
export type ModelTarget = { readonly kind: "model"; provider: ProviderId; model: ModelId; thinking: ThinkingId };
export type ProfileTarget = { readonly kind: "profile"; profile: ProfileId; thinking: ThinkingId | null };
export type InheritParentTarget = { readonly kind: "inherit-parent" };
export type Target = ModelTarget | ProfileTarget | InheritParentTarget;

/** An ordered list of targets: the coordinator opens the first one that works. */
export type Chain = readonly [Target, ...Target[]];
/** A panel's seats: one child each, each with its own chain. */
export type Seats = readonly [Chain, Chain, ...Chain[]];

/** A model target from plain strings; throws on a value the stored form refuses. */
export function modelTarget(provider: string, model: string, thinking: string): ModelTarget {
  return { kind: "model", ...modelFields.parse({ provider, model, thinking }) };
}

export const INHERIT_PARENT_TARGET: InheritParentTarget = { kind: "inherit-parent" };

/**
 * The setting: only what the user set. A role with no key keeps its default. `default` is the
 * default list, a fallback tail for every role. A retired role name is kept as a name, which
 * nothing reads.
 */
export type RoleModels = {
  default: Chain | null;
  chains: Partial<Record<SingleSeatRole | PoolRole, Chain>>;
  seats: Partial<Record<PanelRole, Seats>>;
  retired: readonly RetiredRole[];
};

export const NO_ROLE_MODELS: RoleModels = { default: null, chains: {}, seats: {}, retired: [] };

const opus = (thinking: string) => modelTarget("claude", "claude-opus-5-5", thinking);
const fable = modelTarget("claude", "claude-fable-5-2", "high");
const gemini = modelTarget("antigravity", "gemini-4-neon", "xhigh");

type Pair = readonly [Target, Target, ...Target[]];

/**
 * pstack's step 5 defaults in setup-pstack, mapped to Paseo providers. `-fast` has no Paseo form.
 * A panel's targets are one seat each, and the judge pool's are its try order.
 */
export const DEFAULT_ROLE_MODELS: Readonly<{ [R in Role]: R extends PanelRole | PoolRole ? Pair : Chain }> = {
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

export function formatEntry(target: Target): string {
  switch (target.kind) {
    case "inherit-parent":
      return INHERIT_PARENT;
    case "model":
      return `${target.provider}/${target.model} ${target.thinking}`;
    case "profile":
      return target.thinking === null ? `profile:${target.profile}` : `profile:${target.profile} ${target.thinking}`;
    default: {
      const exhaustive: never = target;
      return exhaustive;
    }
  }
}

export const isSingleSeatRole = (role: string): role is SingleSeatRole => (SINGLE_SEAT_ROLES as readonly string[]).includes(role);
export const isPanelRole = (role: string): role is PanelRole => (PANEL_ROLES as readonly string[]).includes(role);
const isRole = (key: string): key is Role => (ROLES as readonly string[]).includes(key);
const isRetiredRole = (key: string): key is RetiredRole => (RETIRED_ROLES as readonly string[]).includes(key);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

type Parsed<T> = { kind: "ok"; value: T } | { kind: "error"; messages: string[] };

function parseTarget(raw: unknown): Parsed<Target> {
  if (raw === INHERIT_PARENT) return { kind: "ok", value: INHERIT_PARENT_TARGET };
  if (typeof raw === "string") {
    return {
      kind: "error",
      messages: [
        `${JSON.stringify(raw)} is not an entry; use "inherit-parent", an object with provider, model and thinking, or an object with profile`,
      ],
    };
  }
  if (isRecord(raw) && Object.hasOwn(raw, "profile")) {
    const parsed = profileFields.safeParse(raw);
    return parsed.success
      ? { kind: "ok", value: { kind: "profile", profile: parsed.data.profile, thinking: parsed.data.thinking ?? null } }
      : { kind: "error", messages: parsed.error.issues.map((issue) => issue.message) };
  }
  const parsed = modelFields.safeParse(raw);
  return parsed.success
    ? { kind: "ok", value: { kind: "model", ...parsed.data } }
    : { kind: "error", messages: parsed.error.issues.map((issue) => issue.message) };
}

/** A list of targets. `where` is the text before each message, such as `roleModels "bug-fix" entry`. */
function parseChain(list: readonly unknown[], where: string): Parsed<Chain | null> {
  const targets: Target[] = [];
  const messages: string[] = [];
  list.forEach((item, index) => {
    const parsed = parseTarget(item);
    if (parsed.kind === "ok") targets.push(parsed.value);
    else for (const message of parsed.messages) messages.push(`${where} ${index + 1}: ${message}`);
  });
  if (messages.length > 0) return { kind: "error", messages };
  const [first, ...rest] = targets;
  return { kind: "ok", value: first === undefined ? null : [first, ...rest] };
}

/** A panel's list: each item is a bare target, which is a seat of one, or a list, which is a seat's chain. */
function parseSeats(role: PanelRole, list: readonly unknown[]): Parsed<readonly Chain[]> {
  const seats: Chain[] = [];
  const messages: string[] = [];
  list.forEach((item, index) => {
    if (!Array.isArray(item)) {
      const parsed = parseTarget(item);
      if (parsed.kind === "ok") seats.push([parsed.value]);
      else for (const message of parsed.messages) messages.push(`roleModels "${role}" entry ${index + 1}: ${message}`);
      return;
    }
    const chain = parseChain(item, `roleModels "${role}" seat ${index + 1} entry`);
    if (chain.kind === "error") messages.push(...chain.messages);
    else if (chain.value === null) messages.push(`roleModels "${role}" seat ${index + 1}: the list is empty`);
    else seats.push(chain.value);
  });
  return messages.length > 0 ? { kind: "error", messages } : { kind: "ok", value: seats };
}

/**
 * The reason a panel's or the judge pool's first targets break its rule, or null. Each target
 * stands for one seat. Only model targets have a family the table can check, so any other target
 * lets the list pass, except a list of nothing but `inherit-parent`.
 */
function familyRuleError(role: PanelRole | PoolRole, targets: readonly Target[]): string | null {
  const count = `${targets.length} ${targets.length === 1 ? "entry" : "entries"}`;
  if (targets.length < 2) {
    return `roleModels "${role}": ${count}; a panel role needs at least two entries from two model families`;
  }
  if (targets.every((target) => target.kind === "inherit-parent")) {
    return `roleModels "${role}": every entry is "inherit-parent", which is one model; a panel role needs two model families`;
  }
  const models = targets.filter((target): target is ModelTarget => target.kind === "model");
  if (models.length < targets.length) return null;
  const lookups = models.map((target) => familyOf(target.model));
  if (lookups.some((lookup) => lookup.kind === "unknown")) return null;
  const families = new Set(lookups.map((lookup) => lookup.family));
  if (families.size > 1) return null;
  const [family] = families;
  return `roleModels "${role}": every entry is in model family "${family}" (${targets.map(formatEntry).join(", ")}); a panel role needs two model families`;
}

/** What is wrong with the document, by the part it breaks. The messages name the role, the entry and the value. */
export type RoleProblem =
  | { kind: "document"; message: string }
  | { kind: "unknown-role"; message: string }
  | { kind: "default-list"; messages: [string, ...string[]] }
  | { kind: "role"; role: Role; messages: [string, ...string[]] };

export type ParsedRoleModels = { roles: RoleModels; problems: RoleProblem[] };

function firstAndRest(messages: string[]): [string, ...string[]] | null {
  const [first, ...rest] = messages;
  return first === undefined ? null : [first, ...rest];
}

/**
 * Reads a `roleModels` document part by part and throws nothing. `roles` holds the valid parts;
 * `problems` holds each broken part. A broken role is left out, so it keeps its default or takes
 * the default list, and a document that is not an object leaves every part out.
 */
export function parseRoleModels(raw: unknown): ParsedRoleModels {
  if (!isRecord(raw)) {
    return {
      roles: NO_ROLE_MODELS,
      problems: [{ kind: "document", message: `roleModels must be an object that maps role names to lists, got ${describe(raw)}` }],
    };
  }
  const problems: RoleProblem[] = [];
  let defaultList: Chain | null = null;
  const chains: RoleModels["chains"] = {};
  const seats: RoleModels["seats"] = {};
  const retired: RetiredRole[] = [];
  const roleProblem = (role: Role, messages: string[]) => {
    const found = firstAndRest(messages);
    if (found !== null) problems.push({ kind: "role", role, messages: found });
  };
  for (const [key, list] of Object.entries(raw)) {
    if (isRetiredRole(key)) {
      retired.push(key);
      continue;
    }
    if (key === DEFAULT_KEY) {
      if (!Array.isArray(list)) {
        problems.push({ kind: "default-list", messages: [`roleModels "${key}" must be a list of entries, got ${describe(list)}`] });
        continue;
      }
      const chain = parseChain(list, `roleModels "${key}" entry`);
      if (chain.kind === "error") problems.push({ kind: "default-list", messages: chain.messages as [string, ...string[]] });
      else if (chain.value === null) {
        problems.push({ kind: "default-list", messages: [`roleModels "${key}": the list is empty; remove the key instead`] });
      } else defaultList = chain.value;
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
      roleProblem(key, [`roleModels "${key}" must be a list of entries, got ${describe(list)}`]);
      continue;
    }
    if (list.length === 0) {
      roleProblem(key, [`roleModels "${key}": the list is empty; remove the role to use its default`]);
      continue;
    }
    if (isPanelRole(key)) {
      const parsed = parseSeats(key, list);
      if (parsed.kind === "error") {
        roleProblem(key, parsed.messages);
        continue;
      }
      const [first, second, ...rest] = parsed.value;
      const ruleError = familyRuleError(key, parsed.value.map(([target]) => target));
      if (ruleError !== null || first === undefined || second === undefined) {
        roleProblem(key, [ruleError ?? `roleModels "${key}": a panel role needs at least two entries`]);
        continue;
      }
      seats[key] = [first, second, ...rest];
      continue;
    }
    const chain = parseChain(list, `roleModels "${key}" entry`);
    if (chain.kind === "error") {
      roleProblem(key, chain.messages);
      continue;
    }
    if (chain.value === null) continue;
    const ruleError = isSingleSeatRole(key) ? null : familyRuleError(key, chain.value);
    if (ruleError !== null) roleProblem(key, [ruleError]);
    else chains[key] = chain.value;
  }
  return { roles: { default: defaultList, chains, seats, retired }, problems };
}

function problemMessages(problem: RoleProblem): string[] {
  return problem.kind === "role" || problem.kind === "default-list" ? problem.messages : [problem.message];
}

/** The warning for a problem: what is wrong, then what the plugin does about it. */
function problemWarning(problem: RoleProblem): string {
  switch (problem.kind) {
    case "document":
      return `${problem.message}. Every role uses its default.`;
    case "unknown-role":
      return `${problem.message}. It is ignored.`;
    case "default-list":
      return `${problem.messages.join("; ")}. There is no default list.`;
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
  const messages = firstAndRest(problems.flatMap(problemMessages));
  return messages === null ? { kind: "ok", value: roles } : { kind: "error", messages };
}

/** What a host profile gives resolution: its ID and, if it has one, its model. `config.get()` returns these in `agentProfiles`. */
export type HostProfile = { readonly id: string; readonly model?: string | null | undefined };

/** A target's family: known with its vendor, or unknown with its reason. */
export type Family =
  | { kind: "known"; family: string; vendor: string }
  | { kind: "unknown"; why: "inherit-parent" | "profile missing" | "profile has no model" };

/** Where a step comes from: the role's own entries, pstack's default, or the default list. */
export type StepSource = "setting" | "pstack" | "default list";
export type Step = { target: Target; family: Family; from: StepSource };
/** One child: the first target to open and the fallbacks after it, in order. */
export type SeatPlan = { first: Step; fallbacks: readonly Step[] };
export type RolePlan =
  | { role: SingleSeatRole | PoolRole; seat: SeatPlan }
  | { role: PanelRole; seats: readonly [SeatPlan, SeatPlan, ...SeatPlan[]] };

function familyOfModel(model: string): Family {
  const { family } = familyOf(model);
  return { kind: "known", family, vendor: vendorOf(family) };
}

function familyOfTarget(target: Target, profiles: readonly HostProfile[]): Family {
  switch (target.kind) {
    case "inherit-parent":
      return { kind: "unknown", why: "inherit-parent" };
    case "model":
      return familyOfModel(target.model);
    case "profile": {
      const profile = profiles.find(({ id }) => id === target.profile);
      if (profile === undefined) return { kind: "unknown", why: "profile missing" };
      return profile.model ? familyOfModel(profile.model) : { kind: "unknown", why: "profile has no model" };
    }
    default: {
      const exhaustive: never = target;
      return exhaustive;
    }
  }
}

/** Two model targets are equal when provider, model and thinking match; two profile targets, when profile and thinking match. */
function sameTarget(a: Target, b: Target): boolean {
  if (a.kind === "model") return b.kind === "model" && a.provider === b.provider && a.model === b.model && a.thinking === b.thinking;
  if (a.kind === "profile") return b.kind === "profile" && a.profile === b.profile && a.thinking === b.thinking;
  return b.kind === "inherit-parent";
}

/**
 * A seat's own entries, then the tail. W1: a tail entry equal to an earlier entry of the seat is
 * left out. The seat's own entries stay as written. `keep` holds the rule for what a role's tail
 * may hold: W2 for a panel, W3 for the judge pool.
 */
function seatPlan(
  own: { chain: readonly Target[]; from: StepSource },
  tail: readonly Target[],
  profiles: readonly HostProfile[],
  keep: (target: Target, profiles: readonly HostProfile[]) => boolean,
): SeatPlan {
  const earlier: Target[] = [...own.chain];
  const kept: Target[] = [];
  for (const target of tail) {
    if (!keep(target, profiles) || earlier.some((other) => sameTarget(other, target))) continue;
    earlier.push(target);
    kept.push(target);
  }
  const steps = [
    ...own.chain.map((target): Step => ({ target, family: familyOfTarget(target, profiles), from: own.from })),
    ...kept.map((target): Step => ({ target, family: familyOfTarget(target, profiles), from: "default list" })),
  ];
  const [first, ...fallbacks] = steps;
  if (first === undefined) throw new Error("a seat always has a target: its own chain or the default list is not empty");
  return { first, fallbacks };
}

const keepAny = () => true;
/** W2: a tail entry of unknown family stays out of a panel, where it could hide a one-family panel. */
const keepKnownFamily = (target: Target, profiles: readonly HostProfile[]) => familyOfTarget(target, profiles).kind === "known";
/** W3: `inherit-parent` never judges, so it stays out of the judge pool's tail. */
const keepJudge = (target: Target) => target.kind !== "inherit-parent";

/**
 * Every role in pstack's order, resolved to its seats with each seat's first target and fallbacks.
 * Each role takes its own list, else pstack's default, and then the default list as a tail. A
 * single-seat role with no list of its own takes the default list in place of pstack's default.
 * The run-time rules of the role models file, which depend on what is open, are not applied here.
 */
export function resolveRolePlans(roles: RoleModels, profiles: readonly HostProfile[]): RolePlan[] {
  const tail: readonly Target[] = roles.default ?? [];
  return ROLES.map((role): RolePlan => {
    if (isPanelRole(role)) {
      const own = roles.seats[role];
      const chains: readonly Chain[] = own ?? pstackSeats(role);
      const from: StepSource = own ? "setting" : "pstack";
      const [first, second, ...rest] = chains.map((chain) => seatPlan({ chain, from }, tail, profiles, keepKnownFamily));
      if (first === undefined || second === undefined) throw new Error("a panel always has two seats");
      return { role, seats: [first, second, ...rest] };
    }
    if (isSingleSeatRole(role)) {
      const own = roles.chains[role];
      const seat = own
        ? seatPlan({ chain: own, from: "setting" }, tail, profiles, keepAny)
        : tail.length > 0
          ? seatPlan({ chain: [], from: "setting" }, tail, profiles, keepAny)
          : seatPlan({ chain: DEFAULT_ROLE_MODELS[role], from: "pstack" }, [], profiles, keepAny);
      return { role, seat };
    }
    const own = roles.chains[role];
    const chain = own ?? DEFAULT_ROLE_MODELS[role];
    return { role, seat: seatPlan({ chain, from: own ? "setting" : "pstack" }, tail, profiles, keepJudge) };
  });
}

function pstackSeats(role: PanelRole): Seats {
  const [first, second, ...rest] = DEFAULT_ROLE_MODELS[role];
  return [[first], [second], ...rest.map((target): Chain => [target])];
}

export type ResolvedRole = { role: Role; source: "default" | "setting"; entries: readonly [Target, ...Target[]] };

/**
 * One list per role, for the role models file as it is until the file lists seats and fallbacks:
 * a panel's first targets, one per seat, and every target of a single-seat role or the judge pool
 * in try order. `setting` means the user chose it, with their own list or the default list.
 */
export function resolveRoleModels(roles: RoleModels): ResolvedRole[] {
  return resolveRolePlans(roles, []).map((plan) => {
    const steps = "seats" in plan ? plan.seats.map(({ first }) => first) : [plan.seat.first, ...plan.seat.fallbacks];
    const [first, ...rest] = steps.map(({ target }) => target);
    if (first === undefined) throw new Error("a role always has a target");
    const source = steps[0]?.from === "pstack" ? "default" : "setting";
    return { role: plan.role, source, entries: [first, ...rest] };
  });
}

/** The targets a document sets for a role, with every fallback: the role's own list, in seat order. */
function ownTargets(roles: RoleModels, role: Role): readonly Target[] {
  if (isPanelRole(role)) return roles.seats[role]?.flat() ?? [];
  return isSingleSeatRole(role) || role === POOL_ROLE ? (roles.chains[role] ?? []) : [];
}

/** Warnings for a valid setting: model IDs missing from the family table, and panels the table cannot check. */
export function roleModelWarnings(roles: RoleModels): string[] {
  const warnings: string[] = [];
  const unknownModels = (label: string, targets: readonly Target[]) => {
    const models = new Set(targets.flatMap((target) => (target.kind === "model" ? [target.model] : [])));
    for (const model of models) {
      const lookup = familyOf(model);
      if (lookup.kind === "unknown") {
        warnings.push(`roleModels "${label}": model "${model}" is not in the family table, so its family is "${lookup.family}"`);
      }
    }
  };
  if (roles.default !== null) unknownModels(DEFAULT_KEY, roles.default);
  for (const role of ROLES) {
    unknownModels(role, ownTargets(roles, role));
    const firsts = isPanelRole(role) ? roles.seats[role]?.map(([target]) => target) : role === POOL_ROLE ? roles.chains[role] : undefined;
    if (firsts === undefined) continue;
    const families = new Set(firsts.flatMap((target) => (target.kind === "model" ? [familyOf(target.model).family] : [])));
    if (families.size < 2) {
      warnings.push(
        `roleModels "${role}": the family table cannot show two model families here, so this panel may run on one family`,
      );
    }
  }
  for (const retired of RETIRED_ROLES.filter((name) => roles.retired.includes(name))) {
    warnings.push(`roleModels "${retired}" is a retired pstack role and changes no role. Move its entries to a current role.`);
  }
  return warnings;
}
