import { randomUUID } from "node:crypto";
import type { CopyOptions } from "node:fs";
import * as fsPromises from "node:fs/promises";
import { readdir } from "node:fs/promises";
import path from "node:path";
import type { InstallSkillsResult, InstallStatusResult } from "../../shared/install.ts";
import { hashTree } from "./hash.ts";
import { acquireLock } from "./lock.ts";
import {
  parseSkillName,
  plan,
  recheck,
  settle,
  SKILL_NAME,
  SUPPORT_SKILL,
  type Build,
  type ContentHash,
  type DiskEntry,
  type Holder,
  type InstallState,
  type InstallToken,
  type Moving,
  type Outcome,
  type Ownership,
  type Settled,
  type SkillName,
  type Step,
} from "./plan.ts";
import {
  checkOwnFolder,
  ensureOwnFolder,
  errorCode,
  installPaths,
  lstatOrNull,
  readMarker,
  readSkillLock,
  readState,
  RESTORE_STEPS,
  targetPaths,
  writeManifest,
  writeMarker,
  writeState,
  type BackupManifest,
  type InstallIo,
  type InstallPaths,
  type OwnFolder,
} from "./store.ts";

const COPY: CopyOptions = { recursive: true, verbatimSymlinks: true, errorOnExist: true, force: false };
/** An entry that a run stages: `<name>.new` before it moves into place, `<name>.old` after it moves out. */
const STAGED = /^([a-z0-9][a-z0-9-]*)\.(new|old)$/;

const mint = () => randomUUID() as InstallToken;
const isPresent = async (file: string): Promise<boolean> => (await lstatOrNull(file)) !== null;

/**
 * A failed file operation, worded so that nobody takes it for a git or network error. The build is
 * finished before the run reads or writes any skill folder.
 */
function diskError(what: string, error: unknown): Error {
  return new Error(`${what} This is a disk error, not a git or network error: ${error instanceof Error ? error.message : String(error)}`);
}

/** Who holds `folder`: nothing, the plugin with `token` in the marker, or anyone else. Reads no further than the marker. */
async function holder(folder: string, token: InstallToken | undefined): Promise<Holder> {
  if (!(await isPresent(folder))) return "absent";
  return token !== undefined && (await readMarker(folder)) === token ? "owned" : "other";
}

/**
 * What is at `folder` for a name whose folder carries `token`. Ownership comes first, so a folder that
 * the plugin does not own is a clash however unreadable it is. A read failure inside a folder the
 * plugin owns fails the run, which has written nothing yet.
 */
async function diskEntry(folder: string, token: InstallToken | undefined): Promise<DiskEntry> {
  const kind = await holder(folder, token);
  if (kind !== "owned") return { kind };
  try {
    return { kind, hash: await hashTree(folder) };
  } catch (error) {
    throw diskError(`Install could not read ${folder}, a skill folder it installed, so it changed nothing.`, error);
  }
}

/**
 * Reads and hashes every skill folder of a build: one folder per skill, each with a SKILL.md, and the
 * support skill among them. A build that breaks this fails the run before any write.
 */
async function readBuild(buildDir: string, commit: string): Promise<Build> {
  const skills = new Map<SkillName, ContentHash>();
  for (const entry of await readdir(buildDir, { withFileTypes: true })) {
    const folder = path.join(buildDir, entry.name);
    const name = parseSkillName(entry.name);
    if (name === null) throw new Error(`${folder} is not a skill folder name; names match ${SKILL_NAME}`);
    if (!entry.isDirectory() || !(await lstatOrNull(path.join(folder, "SKILL.md")))?.isFile()) {
      throw new Error(`${folder} is not a folder with a SKILL.md`);
    }
    skills.set(name, await hashTree(folder));
  }
  if (!skills.has(SUPPORT_SKILL)) throw new Error(`the build in ${buildDir} has no ${SUPPORT_SKILL} skill, which every other skill links into`);
  return { commit, skillsDir: buildDir, skills };
}

const staged = (paths: InstallPaths, name: SkillName) => ({
  target: path.join(paths.target, name),
  fresh: path.join(paths.staging, `${name}.new`),
  old: path.join(paths.staging, `${name}.old`),
});

/** The codes `rename` gives when its destination is taken by a folder with entries or by a file. */
const TAKEN = new Set(["EEXIST", "ENOTEMPTY", "ENOTDIR"]);

/**
 * Renames `from` to `to` when nothing is at `to`, and returns false when something is. Node has no
 * RENAME_NOREPLACE, so one window remains between the lstat and the rename: an empty folder made at
 * `to` in that window is replaced, because rename replaces an empty folder on Linux. A folder with
 * entries or a file made there makes the rename fail, and the run reports that as taken too.
 */
async function renameIntoEmpty(from: string, to: string, io: InstallIo): Promise<boolean> {
  if (await isPresent(to)) return false;
  try {
    await io.rename(from, to);
    return true;
  } catch (error) {
    if (TAKEN.has(errorCode(error) as string)) return false;
    throw error;
  }
}

/** A folder the run moved aside that it cannot move back, because something now holds its path. */
const movedAsideError = (old: string, target: string): Error =>
  new Error(`${old} holds the folder that a run moved aside from ${target}, and ${target} exists again. Move one of them away, then run Install again.`);

/** `base` with the outcome of each name in `outcomes` applied. */
function withOutcomes(base: ReadonlyMap<SkillName, Settled>, outcomes: ReadonlyMap<SkillName, Outcome>): Map<SkillName, Settled> {
  const result = new Map(base);
  for (const [name, { next }] of outcomes) {
    if (next === null) result.delete(name);
    else result.set(name, next);
  }
  return result;
}

const sameSettled = (a: Settled, b: Settled | undefined): boolean =>
  b !== undefined && a.status === b.status && a.token === b.token && (a.status === "deleted" || (b.status === "installed" && a.hash === b.hash));

const sameSkills = (a: ReadonlyMap<SkillName, Settled>, b: ReadonlyMap<SkillName, Settled>): boolean =>
  a.size === b.size && [...a].every(([name, ownership]) => sameSettled(ownership, b.get(name)));

/** How a stopped run is repaired. Worked out from the disk before the backup, carried out after it. */
interface Recovery {
  /** The state with every recorded move settled. */
  settled: ReadonlyMap<SkillName, Settled>;
  /** Names whose `<name>.old` moves back into place, with the token of the folder the stopped run moved aside. */
  restores: Map<SkillName, InstallToken | null>;
  /** Whether the state holds a recorded move. */
  moved: boolean;
}

async function planRecovery(state: InstallState, paths: InstallPaths): Promise<Recovery> {
  const settled = new Map<SkillName, Settled>();
  const restores = new Map<SkillName, InstallToken | null>();
  let moved = false;
  for (const [name, ownership] of state.skills) {
    if (ownership.status !== "moving") {
      settled.set(name, ownership);
      continue;
    }
    moved = true;
    const { target, fresh, old } = staged(paths, name);
    const present = await isPresent(target);
    const settlement = settle(ownership, { present, fresh: await isPresent(fresh), old: await holder(old, ownership.from?.token) });
    if (settlement.restoreOld && present) throw movedAsideError(old, target);
    if (settlement.restoreOld) restores.set(name, ownership.from?.token ?? null);
    if (settlement.next !== null) settled.set(name, settlement.next);
  }
  return { settled, restores, moved };
}

/** The entries that runs staged, `<skill>.new` and `<skill>.old`, in a staging folder that has the marker. */
const stagedEntries = (staging: OwnFolder): string[] => (staging.kind === "marked" ? staging.entries.filter((entry) => STAGED.test(entry)) : []);

/** Removes what runs staged, and the staging folder once nothing else is in it. */
async function clearStaging(paths: InstallPaths, io: InstallIo): Promise<void> {
  const staging = await checkOwnFolder(paths.staging);
  if (staging.kind === "absent") return;
  for (const entry of stagedEntries(staging)) await io.rm(path.join(paths.staging, entry), { recursive: true, force: true });
  if (staging.kind === "empty" || staging.entries.every((entry) => STAGED.test(entry))) {
    await io.rm(paths.staging, { recursive: true, force: true });
  }
}

/** Removes any backup that a stopped run left unfinished. */
async function removePartialBackups(paths: InstallPaths, io: InstallIo): Promise<void> {
  if (!(await isPresent(paths.backups))) return;
  for (const entry of await readdir(paths.backups)) {
    if (entry.endsWith(".partial")) await io.rm(path.join(paths.backups, entry), { recursive: true, force: true });
  }
}

/**
 * Copies everything the run will replace or remove under `~/.agents`, and the state it started from,
 * then writes the manifest, into a `.partial` folder that it renames when whole.
 */
async function backUp(manifest: BackupManifest, paths: InstallPaths, io: InstallIo): Promise<string> {
  const backup = path.join(paths.backups, new Date().toISOString().replaceAll(":", "-"));
  const partial = `${backup}.partial`;
  await io.mkdir(partial, { recursive: true });
  for (const { backup: relative, original } of [...manifest.copies, ...(manifest.state === null ? [] : [manifest.state])]) {
    await io.cp(original, path.join(partial, relative), COPY);
  }
  await writeManifest(partial, manifest, io);
  await io.rename(partial, backup);
  return backup;
}

/** The newest backup folder that holds a copy of skill `name` with `token`, or null. */
async function newestCopy(paths: InstallPaths, name: SkillName, token: InstallToken): Promise<string | null> {
  if (!(await isPresent(paths.backups))) return null;
  const backups = (await readdir(paths.backups)).filter((entry) => !entry.endsWith(".partial")).sort().reverse();
  for (const backup of backups) {
    const copy = path.join(paths.backups, backup, "skills", name);
    if ((await readMarker(copy)) === token) return copy;
  }
  return null;
}

async function supportWarning(paths: InstallPaths, token: InstallToken): Promise<string> {
  const folder = path.join(paths.target, SUPPORT_SKILL);
  const copy = await newestCopy(paths, SUPPORT_SKILL, token);
  const restore =
    copy === null
      ? "No backup holds a copy of it. Put back the folder you deleted, for example from the trash, and run Install again."
      : `To restore it, copy ${copy} to ${folder} and run Install again.`;
  return `You deleted ${folder}, so Install leaves it deleted. The other pstack skills link into it, for example to pstack/docs/harness/paseo.md, so those links are broken. ${restore}`;
}

/** `recheck` on what is at skill `name`'s path now and on `.skill-lock.json`. */
async function recheckPath(name: SkillName, token: InstallToken | null, paths: InstallPaths): Promise<Outcome | null> {
  // A .skill-lock.json that does not read here, for example halfway through a write by the skills CLI,
  // counts as listing the name. That clash heals: the next run finds the plugin's token and owns the
  // folder again, or adds the skill that it did not add.
  const locked = await readSkillLock(paths.skillLock).then((names) => names.has(name), () => true);
  return recheck(token, { target: await holder(path.join(paths.target, name), token ?? undefined), locked });
}

/** Copies every skill that the run adds or updates into staging, before any skill moves. */
async function stage(moves: [SkillName, Moving][], build: Build, paths: InstallPaths, io: InstallIo): Promise<void> {
  for (const [name, move] of moves) {
    if (move.to === null) continue;
    const { target, fresh } = staged(paths, name);
    try {
      await io.cp(path.join(build.skillsDir, name), fresh, COPY);
      await writeMarker(fresh, move.to.token, io);
    } catch (error) {
      throw diskError(`Install could not copy the build's ${name} into staging for ${target}, so it changed no skill.`, error);
    }
  }
}

/**
 * What is atomic. Each skill's swap is two renames on one file system: the old folder moves into
 * staging, then the staged build folder moves into place. Each rename is atomic. The pair is not, and
 * the set of skills is not one atomic step, because a run swaps one skill at a time, the support skill
 * first and then the rest in name order.
 * - A failure before the first swap, in the backup or while staging, changes no skill. The next run
 *   removes what the run staged.
 * - When the rename into place fails, the same run moves the old folder back and fails. That skill and
 *   the skills after it are as they were, and the skills before it are as the build has them.
 * - A crash between a skill's two renames leaves its move in the state and its old folder in staging.
 *   The next run moves the old folder back before it plans, then updates the skill.
 * - A crash after a skill's swap leaves that skill as the build has it. The next run does the rest.
 *
 * Another writer can change a skill's path at any time. So `swap` checks the path and
 * `.skill-lock.json` right before its first rename, and checks the folder it moved aside right after.
 * A folder that is not the plugin's goes back at once and is never deleted. Returns the outcome when
 * the path no longer allows the move, or null when the move went as planned.
 */
async function swap(name: SkillName, move: Moving, paths: InstallPaths, io: InstallIo): Promise<Outcome | null> {
  const { target, fresh, old } = staged(paths, name);
  const token = move.from?.token ?? null;
  const changed = await recheckPath(name, token, paths);
  if (changed !== null) return changed;
  if (move.from !== null) {
    try {
      await io.rename(target, old);
    } catch (error) {
      if (errorCode(error) === "ENOENT") return recheck(token, { target: "absent", locked: false });
      throw diskError(`Install could not move ${target} aside, so that skill is as it was.`, error);
    }
    if ((await holder(old, move.from.token)) !== "owned") {
      if (!(await renameIntoEmpty(old, target, io))) throw movedAsideError(old, target);
      return recheck(token, { target: "other", locked: false });
    }
  }
  if (move.to === null) return null;
  try {
    return (await renameIntoEmpty(fresh, target, io)) ? null : recheck(token, { target: "other", locked: false });
  } catch (error) {
    if (move.from === null) throw diskError(`Install could not move the build's ${name} into ${target}, so that skill is still not installed.`, error);
    const back = await renameIntoEmpty(old, target, io).catch(() => false);
    throw diskError(
      back
        ? `Install could not move the build's ${name} into ${target}, so it moved the old folder back and stopped. That skill and the skills after it are as they were. Run Install again.`
        : `Install could not move the build's ${name} into ${target}, nor move the old folder back from ${old}. Run Install again to repair that skill.`,
      error,
    );
  }
}

/**
 * One run, under the lock: read the state, settle what a stopped run left and plan on the result, then
 * back up, then write under `~/.agents`. A run that changes only the state writes nothing there and
 * needs no backup, because the state is outside `~/.agents`.
 */
async function run(build: Build, paths: InstallPaths, io: InstallIo): Promise<InstallSkillsResult> {
  const state = await readState(paths.state);
  const locked = await readSkillLock(paths.skillLock);
  const staging = await checkOwnFolder(paths.staging);
  const recovery = await planRecovery(state, paths);

  // The disk as it will be once recovery moves each `.old` back.
  const names = [...new Set([...build.skills.keys(), ...recovery.settled.keys()])];
  const disk = new Map(
    await Promise.all(
      names.map(async (name) => {
        const { target, old } = staged(paths, name);
        const token = locked.has(name) ? undefined : recovery.settled.get(name)?.token;
        return [name, await diskEntry(recovery.restores.has(name) ? old : target, token)] as const;
      }),
    ),
  );
  const { steps, moves, next } = plan({ build: build.skills, state: recovery.settled, disk, locked, mint });

  const support = path.join(paths.target, SUPPORT_SKILL);
  if (steps.some(({ name, action }) => name === SUPPORT_SKILL && action === "clash")) {
    const why = locked.has(SUPPORT_SKILL)
      ? `${paths.skillLock} lists ${SUPPORT_SKILL}, so the skills CLI owns ${support}`
      : `${support} is a folder that paseo-pstack did not install`;
    throw new Error(`${why}. Every pstack skill links into that folder, so Install changed nothing. Move it away, then run Install again.`);
  }
  await removePartialBackups(paths, io);
  const finished = (skills: ReadonlyMap<SkillName, Settled>): InstallState<Settled> => ({
    commit: build.commit,
    installedAt: new Date().toISOString(),
    skills,
  });
  const report = async (skills: Step[], owned: ReadonlyMap<SkillName, Settled>, backup: string | null): Promise<InstallSkillsResult> => {
    const support = owned.get(SUPPORT_SKILL);
    const warnings = support?.status === "deleted" ? [await supportWarning(paths, support.token)] : [];
    return { kind: "done", commit: build.commit, target: paths.target, skills, backup, ...(warnings.length > 0 ? { warnings } : {}) };
  };

  const leftovers = stagedEntries(staging);
  const writesAgents =
    moves.length > 0 ||
    recovery.restores.size > 0 ||
    staging.kind === "empty" ||
    (staging.kind === "marked" && (leftovers.length > 0 || staging.entries.length === 0));
  if (!writesAgents) {
    if (state.commit !== build.commit || recovery.moved || !sameSkills(recovery.settled, next)) await writeState(paths.state, finished(next), io);
    return report(steps, next, null);
  }

  const restored = new Set<SkillName>(recovery.restores.keys());
  const replaced = moves.filter(([name, move]) => move.from !== null && !restored.has(name)).map(([name]) => name);
  // The folders the run puts in place, with the token in each one's marker.
  const puts = new Map<SkillName, InstallToken>();
  for (const [name, token] of recovery.restores) if (token !== null) puts.set(name, token);
  for (const [name, move] of moves) if (move.to !== null) puts.set(name, move.to.token);
  const creates = (keep: (name: SkillName) => boolean): BackupManifest["creates"] =>
    [...puts]
      .filter(([name]) => keep(name))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([name, token]) => ({ folder: path.join(paths.target, name), token }));
  const manifest: BackupManifest = {
    version: 1,
    target: paths.target,
    fromCommit: state.commit,
    toCommit: build.commit,
    skills: steps,
    restore: RESTORE_STEPS,
    creates: creates(() => true),
    copies: [
      ...replaced.map((name) => ({ backup: path.join("skills", name), original: path.join(paths.target, name) })),
      // A staged `.old` holds what the user had before a stopped run, so recovery backs it up too.
      ...leftovers.filter((entry) => entry.endsWith(".old")).map((entry) => ({ backup: path.join("staging", entry), original: path.join(paths.staging, entry) })),
    ],
    state: (await isPresent(paths.state)) ? { backup: "state.json", original: paths.state } : null,
  };
  const backup = await backUp(manifest, paths, io);

  for (const name of recovery.restores.keys()) {
    const { target, old } = staged(paths, name);
    if (!(await renameIntoEmpty(old, target, io))) throw movedAsideError(old, target);
  }
  if (recovery.moved) await writeState(paths.state, { ...state, skills: recovery.settled }, io);
  await clearStaging(paths, io);

  const moving = new Set(moves.map(([name]) => name));
  const ran = new Set<SkillName>();
  const outcomes = new Map<SkillName, Outcome>();
  const final = (step: Step): Step => ({ ...step, action: outcomes.get(step.name)?.action ?? step.action });
  // The manifest again, with what the run did: each skill's final action, no move that never ran, and
  // in `creates` only the folders that the run put in place.
  const record = () =>
    writeManifest(
      backup,
      {
        ...manifest,
        skills: steps.filter(({ name }) => ran.has(name) || !moving.has(name)).map(final),
        creates: creates((name) => restored.has(name) || (ran.has(name) && !outcomes.has(name))),
      },
      io,
    );
  if (moves.length > 0) {
    await ensureOwnFolder(paths.staging, io);
    if (moves.some(([, move]) => move.to !== null)) await io.mkdir(paths.target, { recursive: true });
    await stage(moves, build, paths, io);
    // Every move is in the state before its first rename, so `settle` can tell from the disk how far a stopped run got.
    await writeState(paths.state, { ...state, skills: new Map<SkillName, Ownership>([...recovery.settled, ...moves]) }, io);
    // Every other skill links into the support skill, so it must be the plugin's before any other
    // skill moves. With a move, it moves first and `swap` checks it. Without one, the run checks it
    // here. When another program took its path, no other skill moves: the run settles the state,
    // writes the manifest, discards what it staged, keeps the backup and stops.
    const stop = async (): Promise<never> => {
      await writeState(paths.state, { ...state, skills: withOutcomes(recovery.settled, outcomes) }, io);
      await record();
      await clearStaging(paths, io);
      throw new Error(
        `Another program changed ${support} while Install ran, so it is not the folder that paseo-pstack installed. Every pstack skill links into that folder, so Install moved no other skill. Check that folder, then run Install again.`,
      );
    };
    const kept = next.get(SUPPORT_SKILL);
    if (!moving.has(SUPPORT_SKILL) && kept?.status === "installed") {
      const outcome = await recheckPath(SUPPORT_SKILL, kept.token, paths);
      if (outcome !== null) outcomes.set(SUPPORT_SKILL, outcome);
      if (outcome?.action === "clash") await stop();
    }
    for (const [name, move] of [...moves.filter(([name]) => name === SUPPORT_SKILL), ...moves.filter(([name]) => name !== SUPPORT_SKILL)]) {
      const outcome = await swap(name, move, paths, io);
      ran.add(name);
      if (outcome !== null) outcomes.set(name, outcome);
      if (name === SUPPORT_SKILL && outcome?.action === "clash") await stop();
    }
  }
  const owned = withOutcomes(next, outcomes);
  await writeState(paths.state, finished(owned), io);
  await record();
  await clearStaging(paths, io);
  return report(steps.map(final), owned, backup);
}

/**
 * Installs or updates the pstack skills in `<home>/.agents/skills` from `buildDir`, which holds one
 * folder per skill, built at `commit`. It writes only folders that carry its marker or that it adds.
 * A failed rename into place is undone in the same run. Any other failure leaves what the next run
 * repairs.
 */
export async function installFrom({
  buildDir,
  commit,
  home,
  paseoHome,
  io = fsPromises,
}: {
  buildDir: string;
  commit: string;
  home: string;
  paseoHome: string;
  io?: InstallIo;
}): Promise<InstallSkillsResult> {
  const paths = installPaths({ home, paseoHome });
  try {
    const build = await readBuild(buildDir, commit);
    await ensureOwnFolder(paths.own, io);
    const lock = await acquireLock(paths.lock);
    if (lock.kind === "held") return { kind: "error", message: lock.message };
    try {
      return await run(build, paths, io);
    } finally {
      await lock.release();
    }
  } catch (error) {
    return { kind: "error", message: error instanceof Error ? error.message : String(error) };
  }
}

/** Builds upstream pstack at a commit into a new folder that holds one folder per skill. */
export type BuildUpstream = (commit: string) => Promise<{ kind: "built"; dir: string } | { kind: "error"; message: string }>;

/**
 * The `install-skills` call: builds `commit`, installs the build, then deletes the build folder. The
 * build runs before the lock and before any write, so a failed build leaves `~/.agents` as it was.
 */
export async function installCommit({
  commit,
  build,
  home,
  paseoHome,
  io,
}: {
  commit: string;
  build: BuildUpstream;
  home: string;
  paseoHome: string;
  io?: InstallIo;
}): Promise<InstallSkillsResult> {
  let built;
  try {
    built = await build(commit);
  } catch (error) {
    return { kind: "error", message: error instanceof Error ? error.message : String(error) };
  }
  if (built.kind === "error") return built;
  try {
    return await installFrom({ buildDir: built.dir, commit, home, paseoHome, io });
  } finally {
    await fsPromises.rm(built.dir, { recursive: true, force: true });
  }
}

/** The commit last installed and when. An unreadable state.json throws, naming the file. */
export async function installStatus({ home }: { home: string }): Promise<InstallStatusResult> {
  const paths = targetPaths(home);
  const { commit, installedAt } = await readState(paths.state);
  return { installed: commit !== null && installedAt !== null ? { commit, installedAt } : null, target: paths.target };
}

/**
 * The skills the plugin owns now: installed by it, in `<home>/.agents/skills` with its token, and not
 * listed by the skills CLI. A clash, a deleted skill and a skill never installed are not owned.
 */
export async function ownedSkills({ home }: { home: string }): Promise<ReadonlySet<string>> {
  const paths = targetPaths(home);
  const { skills } = await readState(paths.state);
  const locked = await readSkillLock(paths.skillLock);
  const owned = new Set<string>();
  for (const [name, ownership] of skills) {
    if (ownership.status !== "installed" || locked.has(name)) continue;
    if ((await readMarker(path.join(paths.target, name))) === ownership.token) owned.add(name);
  }
  return owned;
}
