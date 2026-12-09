import { z } from "zod";
import {
  DEFAULT_KEY,
  DEFAULT_ROLE_MODELS,
  INHERIT_PARENT,
  PANEL_ROLES,
  POOL_ROLE,
  ROLES,
  RETIRED_ROLES,
  SINGLE_SEAT_ROLES,
  checkRoleModels,
  formatEntry,
  isPanelRole,
  isSingleSeatRole,
  parseRoleModels,
  resolveRolePlans,
  type Chain,
  type HostProfile,
  type PanelRole,
  type PoolRole,
  type Role,
  type RoleModels,
  type SeatPlan,
  type Seats,
  type SingleSeatRole,
  type Target,
} from "../shared/role-models.ts";
import type { PstackSettings } from "../shared/settings.ts";

export type ChainRole = SingleSeatRole | PoolRole;
export type EntryList = readonly Target[];

/** One list the screen edits: the default list, a role's chain, or one seat of a panel (from 0). */
export type ListPlace =
  | { kind: "default" }
  | { kind: "chain"; role: ChainRole }
  | { kind: "seat"; role: PanelRole; seat: number };

/**
 * The lists on the screen, and the saved roles they were opened from. A list is never empty: a
 * role with no entries has no key, and a panel seat with no entries is gone.
 */
export interface RoleModelsDraft {
  readonly base: RoleModels;
  /** Empty when there is no default list. */
  readonly default: EntryList;
  readonly chains: Readonly<Partial<Record<ChainRole, EntryList>>>;
  readonly seats: Readonly<Partial<Record<PanelRole, readonly EntryList[]>>>;
}

export function openRoleModelsDraft(saved: RoleModels): RoleModelsDraft {
  return { base: saved, default: saved.default ?? [], chains: { ...saved.chains }, seats: { ...saved.seats } };
}

export function entriesAt(draft: RoleModelsDraft, place: ListPlace): EntryList {
  switch (place.kind) {
    case "default":
      return draft.default;
    case "chain":
      return draft.chains[place.role] ?? [];
    case "seat":
      return draft.seats[place.role]?.[place.seat] ?? [];
    default: {
      const exhaustive: never = place;
      return exhaustive;
    }
  }
}

function withoutKey<K extends string, V>(record: Readonly<Partial<Record<K, V>>>, key: K): Partial<Record<K, V>> {
  const next = { ...record };
  delete next[key];
  return next;
}

/** Puts `entries` at `place`. An empty list removes the role's key, or the panel seat. */
function withEntries(draft: RoleModelsDraft, place: ListPlace, entries: EntryList): RoleModelsDraft {
  switch (place.kind) {
    case "default":
      return { ...draft, default: entries };
    case "chain":
      return {
        ...draft,
        chains: entries.length > 0 ? { ...draft.chains, [place.role]: entries } : withoutKey(draft.chains, place.role),
      };
    case "seat": {
      const seats = [...(draft.seats[place.role] ?? [])];
      if (entries.length > 0) seats[place.seat] = entries;
      else seats.splice(place.seat, 1);
      return { ...draft, seats: seats.length > 0 ? { ...draft.seats, [place.role]: seats } : withoutKey(draft.seats, place.role) };
    }
    default: {
      const exhaustive: never = place;
      return exhaustive;
    }
  }
}

/** Adds an entry at the end of the list. A seat number one past the last seat adds a seat. */
export function addEntry(draft: RoleModelsDraft, place: ListPlace, target: Target): RoleModelsDraft {
  return withEntries(draft, place, [...entriesAt(draft, place), target]);
}

/** Removes the entry at `index`. The last entry of a list takes the list with it. */
export function removeEntry(draft: RoleModelsDraft, place: ListPlace, index: number): RoleModelsDraft {
  const entries = entriesAt(draft, place);
  if (index < 0 || index >= entries.length) return draft;
  return withEntries(draft, place, entries.filter((_, at) => at !== index));
}

/** Moves the entry at `index` one place up (-1) or down (1). A move past either end changes nothing. */
export function moveEntry(draft: RoleModelsDraft, place: ListPlace, index: number, by: -1 | 1): RoleModelsDraft {
  const entries = entriesAt(draft, place);
  const to = index + by;
  const moving = entries[index];
  if (moving === undefined || to < 0 || to >= entries.length) return draft;
  const next = entries.filter((_, at) => at !== index);
  next.splice(to, 0, moving);
  return withEntries(draft, place, next);
}

/** pstack's default for a role: a panel's seats of one, or a chain. */
function pstackLists(role: Role): EntryList[] {
  return isPanelRole(role) ? DEFAULT_ROLE_MODELS[role].map((target) => [target]) : [DEFAULT_ROLE_MODELS[role]];
}

/**
 * Gives the judge pool or a panel a list of its own, as a copy of pstack's default, which already
 * has the two families those roles need. A single-seat role starts its list with its first entry.
 */
export function startOwnList(draft: RoleModelsDraft, role: PoolRole | PanelRole): RoleModelsDraft {
  if (isPanelRole(role)) return draft.seats[role] ? draft : { ...draft, seats: { ...draft.seats, [role]: pstackLists(role) } };
  return draft.chains[role] ? draft : { ...draft, chains: { ...draft.chains, [role]: DEFAULT_ROLE_MODELS[role] } };
}

/** Removes a role's own list, so it goes back to the default list or pstack's default, or removes the default list. */
export function clearList(draft: RoleModelsDraft, list: Role | typeof DEFAULT_KEY): RoleModelsDraft {
  if (list === DEFAULT_KEY) return { ...draft, default: [] };
  if (isPanelRole(list)) return { ...draft, seats: withoutKey(draft.seats, list) };
  return { ...draft, chains: withoutKey(draft.chains, list) };
}

/** Text that is equal for two parts exactly when they hold the same entries in the same seats. */
const partKey = (lists: readonly EntryList[] | undefined): string => JSON.stringify((lists ?? []).map((list) => list.map(formatEntry)));

type Part = Role | typeof DEFAULT_KEY;
const PARTS: readonly Part[] = [DEFAULT_KEY, ...ROLES];

function partOf(roles: RoleModels, part: Part): readonly EntryList[] | undefined {
  if (part === DEFAULT_KEY) return roles.default ? [roles.default] : undefined;
  if (isPanelRole(part)) return roles.seats[part];
  const chain = roles.chains[part];
  return chain ? [chain] : undefined;
}

function draftPartOf(draft: RoleModelsDraft, part: Part): readonly EntryList[] | undefined {
  if (part === DEFAULT_KEY) return draft.default.length > 0 ? [draft.default] : undefined;
  if (isPanelRole(part)) return draft.seats[part];
  const chain = draft.chains[part];
  return chain ? [chain] : undefined;
}

function sameRoleModels(a: RoleModels, b: RoleModels): boolean {
  return PARTS.every((part) => partKey(partOf(a, part)) === partKey(partOf(b, part)));
}

const partEdited = (draft: RoleModelsDraft, part: Part) => partKey(draftPartOf(draft, part)) !== partKey(partOf(draft.base, part));

export function edited(draft: RoleModelsDraft): boolean {
  return PARTS.some((part) => partEdited(draft, part));
}

/** An unedited draft follows the saved roles; an edited one keeps the user's lists. */
export function followSavedRoleModels(draft: RoleModelsDraft, saved: RoleModels): RoleModelsDraft {
  if (sameRoleModels(draft.base, saved) || edited(draft)) return draft;
  return openRoleModelsDraft(saved);
}

/** A target in the stored form that the parser reads. A profile with its own thinking level leaves `thinking` out. */
function storedTarget(target: Target): z.core.util.JSONType {
  switch (target.kind) {
    case "inherit-parent":
      return INHERIT_PARENT;
    case "model":
      return { provider: target.provider, model: target.model, thinking: target.thinking };
    case "profile":
      return target.thinking === null ? { profile: target.profile } : { profile: target.profile, thinking: target.thinking };
    default: {
      const exhaustive: never = target;
      return exhaustive;
    }
  }
}

/** A part in its shortest stored form: a panel seat of one entry is that entry, so a list with no fallback stays a 0.1 list. */
function storedPart(part: Part, lists: readonly EntryList[]): z.core.util.JSONType {
  if (part !== DEFAULT_KEY && isPanelRole(part)) {
    return lists.map((seat) => (seat.length === 1 && seat[0] ? storedTarget(seat[0]) : seat.map(storedTarget)));
  }
  return (lists[0] ?? []).map(storedTarget);
}

export type RoleModelsSave =
  | { kind: "conflict"; message: string }
  | { kind: "invalid"; message: string }
  /** The save would drop a saved default list that has an error. Save again with `dropBrokenDefault` to go on. */
  | { kind: "confirm"; message: string }
  | { kind: "save"; values: PstackSettings };

export const ROLE_MODELS_CONFLICT = "The role models changed on another client. Reload before saving again.";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isRetired = (key: string) => (RETIRED_ROLES as readonly string[]).includes(key);

/**
 * Builds the document to save, if the roles the draft was opened from are still the saved ones.
 * A list left as it was keeps its saved value as written, and so does a retired role name, so an
 * unedited document stays the same document. A changed list is written in its shortest form. The
 * whole document goes through the strict check, so the screen refuses what a hand-edited file
 * would fall back on, with the message that names it. A broken role or an unknown key is dropped.
 * A broken default list is dropped too, but only once the user saw a warning and saved again.
 */
export function planRoleModelsSave(
  draft: RoleModelsDraft,
  saved: PstackSettings,
  { dropBrokenDefault = false }: { dropBrokenDefault?: boolean } = {},
): RoleModelsSave {
  const { roles: current, problems } = parseRoleModels(saved.roleModels);
  if (!sameRoleModels(draft.base, current)) return { kind: "conflict", message: ROLE_MODELS_CONFLICT };
  const stored = isRecord(saved.roleModels) ? saved.roleModels : {};
  const parts = new Map<string, unknown>();
  for (const part of PARTS) {
    const lists = draftPartOf(draft, part);
    if (lists === undefined) continue;
    parts.set(part, partEdited(draft, part) ? storedPart(part, lists) : stored[part]);
  }
  const roleModels: Record<string, unknown> = {};
  for (const key of Object.keys(stored)) {
    if (isRetired(key)) roleModels[key] = stored[key];
    else if (parts.has(key)) roleModels[key] = parts.get(key);
  }
  for (const [key, value] of parts) if (!Object.hasOwn(roleModels, key)) roleModels[key] = value;
  const checked = checkRoleModels(roleModels);
  if (checked.kind === "error") return { kind: "invalid", message: checked.messages.join("\n") };
  const brokenDefault = problems.find((problem) => problem.kind === "default-list");
  if (brokenDefault && !dropBrokenDefault) {
    return {
      kind: "confirm",
      message: `The saved default list has an error, and this save removes it: ${brokenDefault.messages.join("; ")}. Press Save anyway to go on, or fix the list in the settings file.`,
    };
  }
  return { kind: "save", values: { ...saved, roleModels: z.json().parse(roleModels) } };
}

/** Why the screen strikes a default list entry through: the rules W1, W2 and W3 of the role models file. */
export type LeftOut = "already in this list" | "unknown family, panels skip it" | "never judges";

/** A default list entry as a role tries it. `heldBy` lists the panel seats, from 1, whose own lists already hold it. */
export type TailRow = { target: Target; leftOut: LeftOut | null; heldBy: readonly number[] };

/**
 * What a role's card shows. `lists` holds the role's own entries per seat, or pstack's when the
 * role has no list of its own. A single-seat role that takes the default list in place of its
 * own has no lists. `tail` is the default list as this role tries it after `lists`.
 */
export type RoleView = {
  role: Role;
  source: "own" | "default list" | "pstack";
  lists: readonly EntryList[];
  tail: readonly TailRow[];
};

const asChain = (list: EntryList): Chain | null => {
  const [first, ...rest] = list;
  return first === undefined ? null : [first, ...rest];
};

/**
 * The draft as roles that `resolveRolePlans` reads. A panel left with one seat while the user
 * edits gets that seat twice: each seat resolves on its own, and the screen shows only the first.
 * A save refuses the one seat.
 */
function draftRoles(draft: RoleModelsDraft): RoleModels {
  const chains: RoleModels["chains"] = {};
  for (const role of [...SINGLE_SEAT_ROLES, POOL_ROLE] as const) {
    const chain = asChain(draft.chains[role] ?? []);
    if (chain) chains[role] = chain;
  }
  const seats: RoleModels["seats"] = {};
  for (const role of PANEL_ROLES) {
    const [first, ...rest] = (draft.seats[role] ?? []).map(asChain).filter((chain) => chain !== null);
    if (first) seats[role] = [first, rest[0] ?? first, ...rest.slice(1)] satisfies Seats;
  }
  return { default: asChain(draft.default), chains, seats, retired: draft.base.retired };
}

/** The family of a target is unknown for `inherit-parent` and for a profile that is missing or has no model. */
const unknownFamily = (target: Target, profiles: readonly HostProfile[]): boolean =>
  target.kind === "inherit-parent" ||
  (target.kind === "profile" && !profiles.find(({ id }) => id === target.profile)?.model);

/**
 * Every role's card. Which default list entries a seat keeps comes from `resolveRolePlans`, so the
 * screen strikes exactly what the role models file leaves out. A panel strikes an entry only when
 * every seat leaves it out; `heldBy` names the seats that leave it out because they already hold it.
 */
export function roleViews(draft: RoleModelsDraft, profiles: readonly HostProfile[]): RoleView[] {
  const roles = draftRoles(draft);
  const tail = roles.default ?? [];
  return resolveRolePlans(roles, profiles).map((plan): RoleView => {
    const role = plan.role;
    const own: readonly EntryList[] | undefined = isPanelRole(role) ? draft.seats[role] : draft.chains[role] && [draft.chains[role]];
    const seats: readonly SeatPlan[] = "seats" in plan ? plan.seats.slice(0, own?.length ?? plan.seats.length) : [plan.seat];
    const kept = seats.map(
      ({ first, fallbacks }) => new Set([first, ...fallbacks].filter((step) => step.from === "default list").map((step) => step.target)),
    );
    const source: RoleView["source"] = own ? "own" : isSingleSeatRole(role) && tail.length > 0 ? "default list" : "pstack";
    const lists = own ?? (source === "pstack" ? pstackLists(role) : []);
    const rows = tail.map((target): TailRow => {
      const keptBy = kept.filter((set) => set.has(target)).length;
      const heldBy = isPanelRole(role)
        ? lists.flatMap((list, seat) => (list.some((entry) => formatEntry(entry) === formatEntry(target)) ? [seat + 1] : []))
        : [];
      if (keptBy > 0) return { target, leftOut: null, heldBy };
      const leftOut: LeftOut =
        isPanelRole(role) && unknownFamily(target, profiles)
          ? "unknown family, panels skip it"
          : role === POOL_ROLE && target.kind === "inherit-parent"
            ? "never judges"
            : "already in this list";
      return { target, leftOut, heldBy };
    });
    return { role, source, lists, tail: rows };
  });
}

