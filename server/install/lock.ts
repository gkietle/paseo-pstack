import { randomUUID } from "node:crypto";
import { link, mkdir, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import path from "node:path";
import { z } from "zod";

const HolderSchema = z.object({ pid: z.number().int().positive(), hostname: z.string(), token: z.string().min(1) });
type Holder = z.infer<typeof HolderSchema>;

type Read = { kind: "holder"; holder: Holder } | { kind: "gone" } | { kind: "unreadable" };

export type Lock = { kind: "acquired"; release: () => Promise<void> } | { kind: "held"; message: string };

const errorCode = (error: unknown): unknown => (error instanceof Error && "code" in error ? error.code : undefined);

async function readHolder(file: string): Promise<Read> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT") return { kind: "gone" };
    throw error;
  }
  try {
    const parsed = HolderSchema.safeParse(JSON.parse(text));
    return parsed.success ? { kind: "holder", holder: parsed.data } : { kind: "unreadable" };
  } catch {
    return { kind: "unreadable" };
  }
}

/** Creates the lock file whole, through a hard link, so no reader ever sees half of it. */
async function tryLink(file: string, own: Holder): Promise<boolean> {
  const temporary = `${file}.${own.token}.tmp`;
  await writeFile(temporary, JSON.stringify(own), { flag: "wx" });
  try {
    await link(temporary, file);
    return true;
  } catch (error) {
    if (errorCode(error) === "EEXIST") return false;
    throw error;
  } finally {
    await unlink(temporary);
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists and belongs to someone else.
    return errorCode(error) !== "ESRCH";
  }
}

/**
 * Deletes the stale lock while holding the recovery guard, and only if the lock still has the stale
 * token. Only a guard holder deletes another run's lock, and a live owner never looks stale, so the
 * lock cannot change between the read and the delete. A guard that exists is never broken.
 */
async function breakStale(file: string, staleToken: string): Promise<"broken" | "guarded"> {
  const guard = `${file}.recover`;
  try {
    await mkdir(guard);
  } catch (error) {
    if (errorCode(error) === "EEXIST") return "guarded";
    throw error;
  }
  try {
    const read = await readHolder(file);
    if (read.kind === "holder" && read.holder.token === staleToken) await unlink(file);
  } finally {
    await rmdir(guard);
  }
  return "broken";
}

/**
 * One install run at a time, across processes. A lock whose process on this host is gone is stale and
 * is broken. A lock that does not parse, or that another host wrote, is never broken.
 */
export async function acquireLock(file: string): Promise<Lock> {
  await mkdir(path.dirname(file), { recursive: true });
  const own: Holder = { pid: process.pid, hostname: hostname(), token: randomUUID() };
  const held = (why: string): Lock => ({ kind: "held", message: `Another install run may be in progress: ${why}.` });
  for (let attempt = 0; attempt < 2; attempt++) {
    if (await tryLink(file, own)) return { kind: "acquired", release: () => releaseLock(file, own.token) };
    const read = await readHolder(file);
    if (read.kind === "gone") continue;
    if (read.kind === "unreadable") return held(`${file} is not a lock this plugin can read; remove it if no install is running`);
    const { holder } = read;
    if (holder.hostname !== own.hostname) {
      return held(`pid ${holder.pid} on host ${holder.hostname} holds ${file}; remove it if that run has ended`);
    }
    if (isAlive(holder.pid)) return held(`pid ${holder.pid} holds ${file}`);
    if ((await breakStale(file, holder.token)) === "guarded") {
      return held(`${file}.recover exists; remove it if no install is running`);
    }
  }
  return held(`${file} changed hands while this run tried to take it`);
}

async function releaseLock(file: string, token: string): Promise<void> {
  const read = await readHolder(file);
  if (read.kind === "holder" && read.holder.token === token) await unlink(file);
}
