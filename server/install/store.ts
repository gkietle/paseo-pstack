import type { CopyOptions, RmOptions, Stats } from "node:fs";
import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { SkillAction } from "../../shared/install.ts";
import { COMMIT } from "../../shared/upstream.ts";
import { PLUGIN_ID } from "../port-root.ts";
import { INSTALL_MARKER } from "./hash.ts";
import {
  NEVER_INSTALLED,
  parseSkillName,
  type ContentHash,
  type InstallState,
  type InstallToken,
  type Ownership,
  type SkillName,
} from "./plan.ts";

/** The file operations a run writes with. `node:fs/promises` is one; a test passes one that fails on purpose. */
export interface InstallIo {
  cp(source: string, destination: string, options: CopyOptions): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  rm(target: string, options: RmOptions): Promise<void>;
  mkdir(directory: string, options: { recursive: true }): Promise<unknown>;
  writeFile(file: string, text: string): Promise<void>;
}

/** The marker in a folder that the plugin made for itself: its state folder and the staging folder. */
export const FOLDER_MARKER = ".paseo-pstack-folder";

/**
 * Where a run reads and writes. The state and the lock sit in a fixed folder under the home folder,
 * outside `~/.agents`, so every daemon that shares the target finds them, whatever its environment.
 * Under `~/.agents` a run writes only the skill folders and the staging folder beside them, which
 * shares their file system, so a folder moves by rename.
 */
export function targetPaths(home: string) {
  const own = path.join(home, ".local", "state", PLUGIN_ID);
  return {
    agents: path.join(home, ".agents"),
    target: path.join(home, ".agents", "skills"),
    skillLock: path.join(home, ".agents", ".skill-lock.json"),
    staging: path.join(home, ".agents", ".paseo-pstack-staging"),
    own,
    state: path.join(own, "state.json"),
    lock: path.join(own, "lock"),
  };
}

export type InstallPaths = ReturnType<typeof targetPaths> & { backups: string };

export function installPaths({ home, paseoHome }: { home: string; paseoHome: string }): InstallPaths {
  return { ...targetPaths(home), backups: path.join(paseoHome, "plugin-data", PLUGIN_ID, "backups") };
}

export const errorCode = (error: unknown): unknown => (error instanceof Error && "code" in error ? error.code : undefined);

export async function lstatOrNull(file: string): Promise<Stats | null> {
  try {
    return await lstat(file);
  } catch (error) {
    if (errorCode(error) === "ENOENT") return null;
    throw error;
  }
}

const HashSchema = z.custom<ContentHash>((raw) => typeof raw === "string" && /^[0-9a-f]{64}$/.test(raw), "not a sha256 hash");
const TokenSchema = z.custom<InstallToken>((raw) => typeof raw === "string" && /^[0-9a-f-]{36}$/.test(raw), "not a token");
const NameSchema = z.custom<SkillName>((raw) => typeof raw === "string" && parseSkillName(raw) !== null, "not a skill name");
const InstalledSchema = z.object({ token: TokenSchema, hash: HashSchema });
const OwnershipSchema = z.union([
  z.object({ status: z.literal("installed"), token: TokenSchema, hash: HashSchema }),
  z.object({ status: z.literal("deleted"), token: TokenSchema }),
  z.object({ status: z.literal("moving"), from: InstalledSchema.nullable(), to: InstalledSchema }),
  z.object({ status: z.literal("moving"), from: InstalledSchema, to: z.null() }),
]);
const StateSchema = z.object({
  version: z.literal(1),
  commit: z.string().regex(COMMIT).nullable(),
  installedAt: z.string().nullable(),
  skills: z.record(NameSchema, OwnershipSchema),
});
const SkillLockSchema = z.object({ skills: z.record(z.string(), z.unknown()).optional() });
const MarkerSchema = z.object({ plugin: z.literal(PLUGIN_ID), token: TokenSchema });

/** The parsed file, or null when it does not exist. Any other failure names the file. */
async function readJson<T>(file: string, schema: z.ZodType<T>): Promise<T | null> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT") return null;
    throw error;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    // JSON.parse errors can quote the text, so the message says only that parsing failed.
    throw new Error(`${file} is not valid JSON, so Install changed nothing.`);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
    throw new Error(`${file} is not valid (${issues.join("; ")}), so Install changed nothing.`);
  }
  return parsed.data;
}

export async function readState(file: string): Promise<InstallState> {
  const stored = await readJson(file, StateSchema);
  if (stored === null) return NEVER_INSTALLED;
  // The schema checked every key.
  const skills = new Map(Object.entries(stored.skills) as [SkillName, Ownership][]);
  return { commit: stored.commit, installedAt: stored.installedAt, skills };
}

/** The names in `~/.agents/.skill-lock.json`, which the skills CLI owns. The file is only read. */
export async function readSkillLock(file: string): Promise<ReadonlySet<string>> {
  const lock = await readJson(file, SkillLockSchema);
  return new Set(Object.keys(lock?.skills ?? {}));
}

/** The token in a folder's marker, or null when it is not a folder or has no marker of this plugin. */
export async function readMarker(folder: string): Promise<InstallToken | null> {
  if (!(await lstatOrNull(folder))?.isDirectory()) return null;
  try {
    const parsed = MarkerSchema.safeParse(JSON.parse(await readFile(path.join(folder, INSTALL_MARKER), "utf8")));
    return parsed.success ? parsed.data.token : null;
  } catch {
    return null;
  }
}

export async function writeMarker(folder: string, token: InstallToken, io: InstallIo): Promise<void> {
  await io.writeFile(path.join(folder, INSTALL_MARKER), `${JSON.stringify({ plugin: PLUGIN_ID, token })}\n`);
}

/** Writes a temporary file and renames it over `file`, so a reader sees the old file or the new one. */
async function writeJson(file: string, value: unknown, io: InstallIo): Promise<void> {
  const temporary = `${file}.${process.pid}.tmp`;
  await io.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`);
  await io.rename(temporary, file);
}

export async function writeState(file: string, state: InstallState, io: InstallIo): Promise<void> {
  const skills = Object.fromEntries([...state.skills].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  await writeJson(file, { version: 1, commit: state.commit, installedAt: state.installedAt, skills }, io);
}

/**
 * The steps that undo a run from its backup, in order. Another program can take a skill's path while a
 * run works, so a restore deletes only the plugin's own folders and copies only onto a free path.
 */
export const RESTORE_STEPS = [
  `Delete each folder in creates only when its ${INSTALL_MARKER} file holds the token listed with it. Leave any other entry at that path as it is.`,
  "Copy each entry of copies from this backup back to its original path only when nothing is at that path.",
  "When state is not null, copy its backup file from this backup over its original file.",
];

/**
 * manifest.json in each backup: enough to undo the run by hand. The run writes it before its first
 * write under `~/.agents`, with the plan, and writes it again at the end, with what the run did.
 */
export interface BackupManifest {
  version: 1;
  target: string;
  fromCommit: string | null;
  toCommit: string;
  skills: { name: SkillName; action: SkillAction }[];
  /** `RESTORE_STEPS`. */
  restore: string[];
  /** Every folder the run puts in place, with the token in its marker. */
  creates: { folder: string; token: InstallToken }[];
  /** Each folder in this backup, relative to it, and where it was. */
  copies: { backup: string; original: string }[];
  /** The state file in this backup, relative to it, and where it was, or null when there was none. */
  state: { backup: string; original: string } | null;
}

export async function writeManifest(folder: string, manifest: BackupManifest, io: InstallIo): Promise<void> {
  await writeJson(path.join(folder, "manifest.json"), manifest, io);
}

export type OwnFolder = { kind: "absent" } | { kind: "empty" } | { kind: "marked"; entries: string[] };

/**
 * Whether `folder` is one the plugin made for itself, and what else it holds. An empty folder without
 * the marker is one that a stopped run made before it wrote the marker. Any other folder without the
 * marker stops the run.
 */
export async function checkOwnFolder(folder: string): Promise<OwnFolder> {
  const stat = await lstatOrNull(folder);
  if (stat === null) return { kind: "absent" };
  if (stat.isDirectory()) {
    const entries = await readdir(folder);
    if (entries.includes(FOLDER_MARKER)) return { kind: "marked", entries: entries.filter((entry) => entry !== FOLDER_MARKER) };
    if (entries.length === 0) return { kind: "empty" };
  }
  throw new Error(`${folder} exists and paseo-pstack did not make it, so Install changed nothing. Move it away, then run Install again.`);
}

export async function ensureOwnFolder(folder: string, io: InstallIo): Promise<void> {
  if ((await checkOwnFolder(folder)).kind === "marked") return;
  await io.mkdir(folder, { recursive: true });
  await io.writeFile(path.join(folder, FOLDER_MARKER), `${JSON.stringify({ plugin: PLUGIN_ID })}\n`);
}
