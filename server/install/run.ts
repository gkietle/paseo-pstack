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
  settle,
  SKILL_NAME,
  SUPPORT_SKILL,
  type Build,
  type ContentHash,
  type DiskEntry,
  type InstallState,
  type InstallToken,
  type Moving,
  type Settled,
  type SkillName,
} from "./plan.ts";
import {
  checkOwnFolder,
  ensureOwnFolder,
  installPaths,
  lstatOrNull,
  readMarker,
  readSkillLock,
  readState,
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

async function diskEntry(folder: string): Promise<DiskEntry> {
  if (!(await isPresent(folder))) return { kind: "absent" };
  return { kind: "present", hash: await hashTree(folder), token: await readMarker(folder) };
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

const sameSettled = (a: Settled, b: Settled | undefined): boolean =>
  b !== undefined && a.status === b.status && a.token === b.token && (a.status === "deleted" || (b.status === "installed" && a.hash === b.hash));

const sameSkills = (a: ReadonlyMap<SkillName, Settled>, b: ReadonlyMap<SkillName, Settled>): boolean =>
  a.size === b.size && [...a].every(([name, ownership]) => sameSettled(ownership, b.get(name)));

/** How a stopped run is repaired. Worked out from the disk before the backup, carried out after it. */
interface Recovery {
  /** The state with every recorded move settled. */
  settled: ReadonlyMap<SkillName, Settled>;
  /** Names whose `<name>.old` moves back into place. */
  restores: SkillName[];
  /** Whether the state holds a recorded move. */
  moved: boolean;
}

async function planRecovery(state: InstallState, paths: InstallPaths): Promise<Recovery> {
  const settled = new Map<SkillName, Settled>();
  const restores: SkillName[] = [];
  let moved = false;
  for (const [name, ownership] of state.skills) {
    if (ownership.status !== "moving") {
      settled.set(name, ownership);
      continue;
    }
    moved = true;
    const { target, fresh, old } = staged(paths, name);
    const settlement = settle(ownership, { present: await isPresent(target), fresh: await isPresent(fresh), old: await isPresent(old) });
    if (settlement.restoreOld) restores.push(name);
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
async function backUp({
  copies,
  creates,
  manifest,
  paths,
  io,
}: {
  copies: BackupManifest["copies"];
  creates: string[];
  manifest: Pick<BackupManifest, "fromCommit" | "toCommit" | "skills">;
  paths: InstallPaths;
  io: InstallIo;
}): Promise<string> {
  const backup = path.join(paths.backups, new Date().toISOString().replaceAll(":", "-"));
  const partial = `${backup}.partial`;
  await io.mkdir(partial, { recursive: true });
  for (const { backup: relative, original } of copies) await io.cp(original, path.join(partial, relative), COPY);
  await writeManifest(partial, { version: 1, target: paths.target, ...manifest, creates, copies }, io);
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

/**
 * Applies one move. The move is in the state before the rename, and `<name>.new` is staged before the
 * move, so `settle` can tell from the disk how far a stopped run got.
 */
async function apply({
  name,
  move,
  build,
  skills,
  commit,
  paths,
  io,
}: {
  name: SkillName;
  move: Moving;
  build: Build;
  skills: Map<SkillName, Settled | Moving>;
  commit: Pick<InstallState, "commit" | "installedAt">;
  paths: InstallPaths;
  io: InstallIo;
}): Promise<void> {
  const { target, fresh, old } = staged(paths, name);
  if (move.to !== null) {
    await io.cp(path.join(build.skillsDir, name), fresh, COPY);
    await writeMarker(fresh, move.to.token, io);
  }
  skills.set(name, move);
  await writeState(paths.state, { ...commit, skills }, io);
  if (move.from !== null) await io.rename(target, old);
  if (move.to !== null) await io.rename(fresh, target);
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
        return [name, await diskEntry(recovery.restores.includes(name) ? old : target)] as const;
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
  const supportNext = next.get(SUPPORT_SKILL);
  const warnings = supportNext?.status === "deleted" ? [await supportWarning(paths, supportNext.token)] : [];
  const finished: InstallState<Settled> = { commit: build.commit, installedAt: new Date().toISOString(), skills: next };
  const done = { kind: "done", commit: build.commit, target: paths.target, skills: steps, ...(warnings.length > 0 ? { warnings } : {}) } as const;

  const leftovers = stagedEntries(staging);
  const writesAgents =
    moves.length > 0 ||
    recovery.restores.length > 0 ||
    staging.kind === "empty" ||
    (staging.kind === "marked" && (leftovers.length > 0 || staging.entries.length === 0));
  if (!writesAgents) {
    if (state.commit !== build.commit || recovery.moved || !sameSkills(recovery.settled, next)) await writeState(paths.state, finished, io);
    return { ...done, backup: null };
  }

  const restored = new Set<SkillName>(recovery.restores);
  const replaced = moves.filter(([name, move]) => move.from !== null && !restored.has(name)).map(([name]) => name);
  const backup = await backUp({
    copies: [
      ...replaced.map((name) => ({ backup: path.join("skills", name), original: path.join(paths.target, name) })),
      // A staged `.old` holds what the user had before a stopped run, so recovery backs it up too.
      ...leftovers.filter((entry) => entry.endsWith(".old")).map((entry) => ({ backup: path.join("staging", entry), original: path.join(paths.staging, entry) })),
      ...((await isPresent(paths.state)) ? [{ backup: "state.json", original: paths.state }] : []),
    ],
    creates: [...new Set([...recovery.restores, ...moves.filter(([, move]) => move.to !== null).map(([name]) => name)])]
      .sort()
      .map((name) => path.join(paths.target, name)),
    manifest: { fromCommit: state.commit, toCommit: build.commit, skills: steps },
    paths,
    io,
  });

  for (const name of recovery.restores) await io.rename(staged(paths, name).old, path.join(paths.target, name));
  if (recovery.moved) await writeState(paths.state, { ...state, skills: recovery.settled }, io);
  await clearStaging(paths, io);

  if (moves.length > 0) {
    await ensureOwnFolder(paths.staging, io);
    if (moves.some(([, move]) => move.to !== null)) await io.mkdir(paths.target, { recursive: true });
    const skills = new Map<SkillName, Settled | Moving>(recovery.settled);
    for (const [name, move] of moves) await apply({ name, move, build, skills, commit: state, paths, io });
  }
  await writeState(paths.state, finished, io);
  await clearStaging(paths, io);
  return { ...done, backup };
}

/**
 * Installs or updates the pstack skills in `<home>/.agents/skills` from `buildDir`, which holds one
 * folder per skill, built at `commit`. It writes only folders that carry its marker or that it adds.
 * A failure leaves what the next run repairs, never a rollback.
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
