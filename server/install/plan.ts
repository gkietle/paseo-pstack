import type { SkillAction } from "../../shared/install.ts";

/** One path segment naming a skill folder, so a name cannot leave `skills/`. */
export type SkillName = string & { readonly __brand: "SkillName" };
/** sha256 hex over a folder tree, from `hashTree`. */
export type ContentHash = string & { readonly __brand: "ContentHash" };
/**
 * A random ID that the plugin writes into the marker of each folder it installs and into the state.
 * An update keeps the folder's token, so every copy of that folder, its backups included, carries it.
 */
export type InstallToken = string & { readonly __brand: "InstallToken" };

export const SKILL_NAME = /^[a-z0-9][a-z0-9-]*$/;

/** The support skill. Every other pstack skill links into it. */
export const SUPPORT_SKILL = "pstack" as SkillName;

export function parseSkillName(raw: string): SkillName | null {
  return SKILL_NAME.test(raw) ? (raw as SkillName) : null;
}

/** A build of upstream pstack at `commit`: one folder per skill in `skillsDir`. */
export interface Build {
  commit: string;
  skillsDir: string;
  skills: ReadonlyMap<SkillName, ContentHash>;
}

/** A folder the plugin installed: the token in its marker and the hash of its content. */
export interface Installed {
  token: InstallToken;
  hash: ContentHash;
}

/**
 * What the plugin knows of one name once no write is in progress. `deleted` keeps the token, so a
 * copy of the plugin's own folder put back at the name is known again. Nothing else ever is.
 */
export type Settled = ({ status: "installed" } & Installed) | { status: "deleted"; token: InstallToken };

/**
 * A move recorded in the state before its rename, so the next run can tell from the disk how far it
 * got. `from` null is an add, `to` null is a remove, and both are set for an update.
 */
export type Moving =
  | { status: "moving"; from: Installed | null; to: Installed }
  | { status: "moving"; from: Installed; to: null };

export type Ownership = Settled | Moving;

/** state.json. A missing file reads as `NEVER_INSTALLED`. */
export interface InstallState<Entry extends Ownership = Ownership> {
  commit: string | null;
  installedAt: string | null;
  skills: ReadonlyMap<SkillName, Entry>;
}

export const NEVER_INSTALLED: InstallState<Settled> = { commit: null, installedAt: null, skills: new Map() };

/**
 * What is at a path: nothing, a folder whose marker holds the name's token, or any other entry. The
 * run reads the marker before anything else, so it never reads further into an entry it does not own.
 */
export type Holder = "absent" | "owned" | "other";

/** What is at `<target>/<name>` now. Only a folder the plugin owns is hashed. */
export type DiskEntry = { kind: "absent" } | { kind: "other" } | { kind: "owned"; hash: ContentHash };

export interface Step {
  name: SkillName;
  action: SkillAction;
}

/**
 * One step per name in the build or the state, sorted by name, the move of each step that adds,
 * updates or removes, in name order, and the ownership the run leaves.
 */
export interface Plan {
  steps: Step[];
  moves: [SkillName, Moving][];
  next: ReadonlyMap<SkillName, Settled>;
}

/** What a run reports for a name and leaves in the state for it. A null `next` drops the name. */
export interface Outcome {
  action: SkillAction;
  next: Settled | null;
}

type Decision = Outcome & { move?: Moving };

const deleted = (token: InstallToken): Settled => ({ status: "deleted", token });
const installed = (folder: Installed): Settled => ({ status: "installed", ...folder });

/**
 * `hash` is the build's hash, undefined when the build does not have the name. A name the skills CLI
 * lists, or a folder that does not carry the plugin's token, is never touched.
 */
function decide({
  hash,
  owned,
  disk,
  locked,
  mint,
}: {
  hash: ContentHash | undefined;
  owned: Settled | undefined;
  disk: DiskEntry;
  locked: boolean;
  mint: () => InstallToken;
}): Decision {
  if (owned === undefined) {
    if (hash === undefined) throw new Error("a name in neither the build nor the state");
    if (locked || disk.kind !== "absent") return { action: "clash", next: null };
    const to = { token: mint(), hash };
    return { action: "added", next: installed(to), move: { status: "moving", from: null, to } };
  }
  if (locked) return { action: "clash", next: deleted(owned.token) };
  if (disk.kind === "absent") return { action: "kept-deleted", next: deleted(owned.token) };
  // The plugin owns a folder only while its marker holds the name's token. A deleted name whose folder
  // the user put back with the token is owned again.
  if (disk.kind === "other") return { action: "clash", next: deleted(owned.token) };
  const from = { token: owned.token, hash: disk.hash };
  if (hash === undefined) return { action: "removed", next: null, move: { status: "moving", from, to: null } };
  if (disk.hash === hash) return { action: "unchanged", next: installed(from) };
  const to = { token: owned.token, hash };
  return { action: "updated", next: installed(to), move: { status: "moving", from, to } };
}

const byName = <T>([a]: [SkillName, T], [b]: [SkillName, T]) => (a < b ? -1 : a > b ? 1 : 0);

/** Decides each name from the build, the state, the disk and the names the skills CLI lists. */
export function plan({
  build,
  state,
  disk,
  locked,
  mint,
}: {
  build: ReadonlyMap<SkillName, ContentHash>;
  state: ReadonlyMap<SkillName, Settled>;
  /** Must hold every name of the build and the state. */
  disk: ReadonlyMap<SkillName, DiskEntry>;
  locked: ReadonlySet<string>;
  mint: () => InstallToken;
}): Plan {
  const decisions = new Map<SkillName, Decision>();
  for (const name of new Set([...build.keys(), ...state.keys()])) {
    const entry = disk.get(name);
    if (entry === undefined) throw new Error(`no disk entry for ${name}`);
    decisions.set(name, decide({ hash: build.get(name), owned: state.get(name), disk: entry, locked: locked.has(name), mint }));
  }
  const steps: Step[] = [];
  const moves: [SkillName, Moving][] = [];
  const next = new Map<SkillName, Settled>();
  for (const [name, { action, next: ownership, move }] of [...decisions].sort(byName)) {
    steps.push({ name, action });
    if (move !== undefined) moves.push([name, move]);
    if (ownership !== null) next.set(name, ownership);
  }
  return { steps, moves, next };
}

/**
 * The outcome for a skill path that another writer changed since the plan, or null when the path is
 * as the plan found it. `token` is the token of the folder the plan expects there, or null when it
 * expects no folder. The run checks a path again right before it moves the skill, and checks the
 * support skill before the first move of any run. The outcome is the one `plan` would give the name
 * from the same facts.
 */
export function recheck(token: InstallToken | null, { target, locked }: { target: Holder; locked: boolean }): Outcome | null {
  if (token === null) return locked || target !== "absent" ? { action: "clash", next: null } : null;
  if (locked || target === "other") return { action: "clash", next: deleted(token) };
  if (target === "absent") return { action: "kept-deleted", next: deleted(token) };
  return null;
}

/**
 * What recovery reads for a moving name: whether the target exists, whether `<name>.new` is staged,
 * and what `<name>.old` holds, where `owned` means it carries the token of the move's `from`.
 */
export interface MoveFacts {
  present: boolean;
  fresh: boolean;
  old: Holder;
}

/** What recovery leaves for a moving name, and whether it moves `<name>.old` back first. */
export interface Settlement {
  next: Settled | null;
  restoreOld: boolean;
}

/**
 * Settles a move that a stopped run recorded, to the side of its rename that the disk shows. A run
 * stages `<name>.new` before it records the move and renames it into place after, so a staged `.new`
 * means the rename into place never ran. `plan` then judges the folder like any other, so a folder the
 * user deleted is kept deleted and a folder without the token is a clash.
 */
export function settle(move: Moving, { present, fresh, old }: MoveFacts): Settlement {
  const side = (folder: Installed | null, restoreOld = false): Settlement => ({ next: folder && installed(folder), restoreOld });
  // The run stopped after it moved aside a folder that had replaced its own. That folder always goes back.
  if (old === "other") return side(move.from, true);
  // A staged `.old` with no folder is the remove's own rename.
  if (move.to === null) return side(!present && old === "owned" ? null : move.from);
  if (!fresh) return side(move.to);
  // Stopped between an update's two renames: the old folder goes back.
  return side(move.from, move.from !== null && !present && old === "owned");
}
