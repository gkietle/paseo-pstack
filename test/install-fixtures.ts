import * as fs from "node:fs/promises";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import type { InstallSkillsResult, SkillAction } from "../shared/install.ts";
import { installFrom } from "../server/install/run.ts";
import type { InstallIo } from "../server/install/store.ts";

export type Files = Record<string, string | { link: string }>;
export type Skills = Record<string, Files>;

export const COMMIT = { a: "a".repeat(40), b: "b".repeat(40), c: "c".repeat(40), d: "d".repeat(40) } as const;

/** A fake HOME and PASEO_HOME in a new /tmp folder, the paths the tests read, and the build to install. */
export interface Sandbox {
  root: string;
  home: string;
  paseoHome: string;
  agents: string;
  target: string;
  staging: string;
  own: string;
  state: string;
  backups: string;
  skillLock: string;
  build?: { dir: string; commit: string };
}

export function sandbox(): Sandbox {
  const root = mkdtempSync(path.join(tmpdir(), "paseo-pstack-install-"));
  const home = path.join(root, "home");
  const paseoHome = path.join(root, "paseo-home");
  mkdirSync(home);
  mkdirSync(paseoHome);
  const own = path.join(home, ".local", "state", "paseo-pstack");
  return {
    root,
    home,
    paseoHome,
    agents: path.join(home, ".agents"),
    target: path.join(home, ".agents", "skills"),
    staging: path.join(home, ".agents", ".paseo-pstack-staging"),
    own,
    state: path.join(own, "state.json"),
    backups: path.join(paseoHome, "plugin-data", "paseo-pstack", "backups"),
    skillLock: path.join(home, ".agents", ".skill-lock.json"),
  };
}

export function writeFiles(directory: string, files: Files): void {
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(directory, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    if (typeof content === "string") writeFileSync(file, content);
    else symlinkSync(content.link, file);
  }
}

/** A skill as the build ships it, with a link into the support skill like the real ones. */
export const skill = (name: string, version: string): Files => ({
  "SKILL.md": `---\nname: ${name}\ndescription: ${name} for tests\n---\n${name} ${version}\n`,
  "references/notes.md": `${name} notes ${version}\n`,
  "adapter.md": { link: "../pstack/docs/harness/paseo.md" },
});

const support = (version: string): Files => ({
  "SKILL.md": `---\nname: pstack\ndescription: support\n---\npstack ${version}\n`,
  "docs/harness/paseo.md": `adapter ${version}\n`,
});

/** A build from each skill's version. `pstack` gets the support skill's layout. */
export function build(versions: Record<string, string>): Skills {
  return Object.fromEntries(
    Object.entries(versions).map(([name, version]) => [name, name === "pstack" ? support(version) : skill(name, version)]),
  );
}

let builds = 0;

/** Writes a build folder, one folder per skill, and makes it the build the sandbox installs next. */
export function ship(box: Sandbox, commit: string, skills: Skills): string {
  const dir = path.join(box.root, `build-${++builds}`);
  mkdirSync(dir);
  for (const [name, files] of Object.entries(skills)) writeFiles(path.join(dir, name), files);
  box.build = { dir, commit };
  return dir;
}

/**
 * Every entry under `directory` with its kind and content, so two trees compare. With `stamps`, each
 * entry also has its mtime, and each file and link its inode, so a rewrite with the same bytes differs.
 */
export function tree(directory: string, { stamps = false }: { stamps?: boolean } = {}): Record<string, string> {
  const entries: Record<string, string> = {};
  const visit = (relative: string) => {
    const file = relative === "." ? directory : path.join(directory, relative);
    let stat;
    try {
      stat = lstatSync(file);
    } catch (error) {
      if (relative === "." && error instanceof Error && "code" in error && error.code === "ENOENT") return;
      throw error;
    }
    const stamp = stamps ? ` ${stat.mtimeMs} ${stat.ino}` : "";
    if (stat.isDirectory()) {
      entries[relative] = `dir${stamps ? ` ${stat.mtimeMs}` : ""}`;
      for (const name of readdirSync(file).sort()) visit(relative === "." ? name : `${relative}/${name}`);
    } else if (stat.isSymbolicLink()) {
      entries[relative] = `link ${readlinkSync(file)}${stamp}`;
    } else {
      entries[relative] = `file ${(stat.mode & 0o777).toString(8)} ${readFileSync(file, "utf8")}${stamp}`;
    }
  };
  visit(".");
  return entries;
}

/** A skill folder's files without the marker the plugin adds, to compare with the build folder. */
export function content(directory: string): Record<string, string> {
  const { ".paseo-pstack-install": _marker, ...rest } = tree(directory);
  return rest;
}

export function buildFolder(dir: string, name: string): string {
  return path.join(dir, name);
}

export function install(box: Sandbox, io?: InstallIo): Promise<InstallSkillsResult> {
  assert.ok(box.build, "no build shipped");
  return installFrom({ buildDir: box.build.dir, commit: box.build.commit, home: box.home, paseoHome: box.paseoHome, io });
}

/** The run's result, which must be `done`. */
export function done(result: InstallSkillsResult) {
  assert.equal(result.kind, "done", result.kind === "error" ? result.message : "");
  return result as Extract<InstallSkillsResult, { kind: "done" }>;
}

/** Each skill's action in a run that must be `done`. */
export function actions(result: InstallSkillsResult): Record<string, SkillAction> {
  return Object.fromEntries(done(result).skills.map(({ name, action }) => [name, action]));
}

/** The real file operations. A test spreads it and replaces a call to change the disk at that call. */
export const realIo: InstallIo = fs;

/** A file system failure as Node reports one, with its code. */
export const diskFailure = (call: string) => Object.assign(new Error(`EIO: i/o error, ${call}`), { code: "EIO" });

/**
 * The real file operations, stopped at the `at`th call: before it runs, or after it succeeds. `reached`
 * says whether the run got that far.
 */
export function stoppingIo(at: number, when: "before" | "after"): { io: InstallIo; reached: () => boolean } {
  let calls = 0;
  const step = async <T>(operation: () => Promise<T>): Promise<T> => {
    const call = calls++;
    if (call === at && when === "before") throw new Error(`stopped before call ${call}`);
    const result = await operation();
    if (call === at && when === "after") throw new Error(`stopped after call ${call}`);
    return result;
  };
  const io: InstallIo = {
    cp: (source, destination, options) => step(() => fs.cp(source, destination, options)),
    rename: (from, to) => step(() => fs.rename(from, to)),
    rm: (target, options) => step(() => fs.rm(target, options)),
    mkdir: (directory, options) => step(() => fs.mkdir(directory, options)),
    writeFile: (file, text) => step(() => fs.writeFile(file, text)),
  };
  return { io, reached: () => calls > at };
}

/**
 * The real file operations, with a record of each write under `~/.agents` that came before this run's
 * backup was finished. A run must back up before it writes there.
 */
export function guardedIo(box: Sandbox): { io: InstallIo; early: string[]; agentsWrites: () => number } {
  const finished = () => (existsSync(box.backups) ? readdirSync(box.backups).filter((entry) => !entry.endsWith(".partial")).length : 0);
  const before = finished();
  const agentsExisted = existsSync(box.agents);
  const early: string[] = [];
  let writes = 0;
  const step = async <T>(call: string, paths: string[], operation: () => Promise<T>): Promise<T> => {
    const backedUp = finished() > before;
    // A write that went around these operations shows as a `~/.agents` that appeared before the backup.
    if (!agentsExisted && !backedUp && existsSync(box.agents)) early.push(`~/.agents appeared before ${call}`);
    if (paths.some((file) => file.startsWith(box.agents + path.sep))) {
      writes++;
      if (!backedUp) early.push(`${call} ${paths.join(" ")}`);
    }
    return operation();
  };
  const io: InstallIo = {
    cp: (source, destination, options) => step("cp", [destination], () => fs.cp(source, destination, options)),
    rename: (from, to) => step("rename", [from, to], () => fs.rename(from, to)),
    rm: (target, options) => step("rm", [target], () => fs.rm(target, options)),
    mkdir: (directory, options) => step("mkdir", [directory], () => fs.mkdir(directory, options)),
    writeFile: (file, text) => step("writeFile", [file], () => fs.writeFile(file, text)),
  };
  return { io, early, agentsWrites: () => writes };
}
