import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { COMMIT, type CheckUpstreamResult, type LatestUpstream } from "../shared/upstream.ts";

/** How long the sync tool may run. Paseo stops waiting for a plugin RPC after 30 s. */
export const SYNC_DEADLINE_MS = 20_000;
/** How long `python3` and `git` may take to answer the checks that run before the sync tool. */
const TOOL_CHECK_MS = 5_000;

export type RunOutcome =
  | { kind: "exited"; code: number; stdout: string; stderr: string }
  | { kind: "signaled"; signal: string }
  | { kind: "timed-out" }
  | { kind: "not-started" };

/** Runs a program with an argument array, never through a shell. */
export type Runner = (
  command: string,
  args: readonly string[],
  options: { timeoutMs: number; env: NodeJS.ProcessEnv },
) => Promise<RunOutcome>;

/** Runs the program in a process group of its own, and kills the whole group at the deadline. */
export const runProgram: Runner = (command, args, { timeoutMs, env }) =>
  new Promise((resolve) => {
    const child = spawn(command, args, { env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        // The sync tool's git processes are in its group, so they stop with it. A spawn that failed
        // has no pid and clears this timer first; process.kill(-0) would hit the daemon's own group.
        if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }, timeoutMs);
    child.once("error", () => {
      if (child.pid !== undefined) return;
      clearTimeout(timer);
      resolve({ kind: "not-started" });
    });
    // After the kill, the outcome is known at the exit, without waiting for the pipes to close.
    child.once("exit", () => {
      clearTimeout(timer);
      if (timedOut) resolve({ kind: "timed-out" });
    });
    child.once("close", (code, signal) => {
      if (timedOut) resolve({ kind: "timed-out" });
      else if (code !== null) resolve({ kind: "exited", code, stdout, stderr });
      else resolve({ kind: "signaled", signal: signal ?? "an unknown signal" });
    });
  });

const succeeded = (outcome: RunOutcome): outcome is Extract<RunOutcome, { kind: "exited" }> =>
  outcome.kind === "exited" && outcome.code === 0;

/** One message per tool that the sync tool needs and that does not run, or none. */
async function missingTools(run: Runner): Promise<string[]> {
  const options = { timeoutMs: TOOL_CHECK_MS, env: process.env };
  const [python, git] = await Promise.all([
    run("python3", ["-I", "-c", "import sys; print(*sys.version_info[:2])"], options),
    run("git", ["--version"], options),
  ]);
  const messages: string[] = [];
  const version = succeeded(python) ? /^(\d+) (\d+)$/.exec(python.stdout.trim()) : null;
  if (!version) {
    messages.push("paseo-pstack needs Python 3.11 or newer to build pstack, and no python3 runs on the Paseo daemon's PATH.");
  } else {
    const [major, minor] = [Number(version[1]), Number(version[2])];
    if (major < 3 || (major === 3 && minor < 11)) {
      messages.push(`paseo-pstack needs Python 3.11 or newer to build pstack, and the python3 on the Paseo daemon's PATH is ${major}.${minor}.`);
    }
  }
  if (!succeeded(git)) {
    messages.push("paseo-pstack needs git to fetch upstream pstack, and no git runs on the Paseo daemon's PATH.");
  }
  return messages;
}

/** Runs `pstack_sync.py` with its temporary files in `scratch`, and with git never asking for a password. */
function runSync({ pluginRoot, args, scratch, run }: { pluginRoot: string; args: string[]; scratch: string; run: Runner }) {
  return run("python3", ["-I", path.join(pluginRoot, "sync", "pstack_sync.py"), ...args], {
    timeoutMs: SYNC_DEADLINE_MS,
    env: { ...process.env, TMPDIR: scratch, GIT_TERMINAL_PROMPT: "0" },
  });
}

/**
 * The sync tool's last line on stderr, without its `error: ` prefix. For exit codes 2, 3 and 5 the tool
 * writes that line itself, with no text from git and no local path.
 */
const toolSentence = (stderr: string) => (stderr.trimEnd().split("\n").at(-1) ?? "").replace(/^error: /, "");

/** What went wrong in a run of the sync tool that did not succeed. */
function syncFailure(outcome: RunOutcome, task: "check" | { build: string }): string {
  const seconds = SYNC_DEADLINE_MS / 1000;
  switch (outcome.kind) {
    case "timed-out":
      return task === "check"
        ? `Checking upstream pstack took longer than ${seconds} seconds, so paseo-pstack stopped it.`
        : `Fetching and building upstream pstack took longer than ${seconds} seconds, so paseo-pstack stopped it.`;
    case "not-started":
      return "python3 did not start, so paseo-pstack could not run its sync tool.";
    case "signaled":
      return `The pstack sync tool was stopped by ${outcome.signal}.`;
    case "exited":
      break;
    default: {
      const exhaustive: never = outcome;
      return exhaustive;
    }
  }
  const sentence = toolSentence(outcome.stderr);
  if (outcome.code === 3) return `paseo-pstack could not read upstream pstack from GitHub: ${sentence}. Check the network and try again.`;
  if (task !== "check" && outcome.code === 2) {
    return `Upstream pstack at ${task.build.slice(0, 12)} has a change that this paseo-pstack's rules and adapter do not cover: ${sentence}. A newer paseo-pstack is needed.`;
  }
  if (task !== "check" && outcome.code === 5) return `paseo-pstack cannot build upstream commit ${task.build.slice(0, 12)}: ${sentence}.`;
  // Other exits can carry Python's or the system's text with local paths, so only the log gets it.
  console.warn(`[paseo-pstack] the sync tool exited with code ${outcome.code}: ${sentence}`);
  return `The pstack sync tool stopped with exit code ${outcome.code}. The Paseo daemon's log has its last line.`;
}

const LatestLine = z.object({ commit: z.string().regex(COMMIT), date: z.string(), subject: z.string() });

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const fsFailure = (error: unknown) =>
  `paseo-pstack could not use its build folder (${error instanceof Error && "code" in error ? String(error.code) : "unknown error"}).`;

/** The newest upstream commit on main that touches `pstack/`. */
export async function latestUpstream({ pluginRoot, run = runProgram }: { pluginRoot: string; run?: Runner }): Promise<LatestUpstream> {
  const missing = await missingTools(run);
  if (missing.length > 0) return { kind: "error", message: missing.join(" ") };
  let scratch: string;
  try {
    scratch = await mkdtemp(path.join(tmpdir(), "paseo-pstack-"));
  } catch (error) {
    return { kind: "error", message: fsFailure(error) };
  }
  try {
    const outcome = await runSync({ pluginRoot, args: ["latest", "--json"], scratch, run });
    if (!succeeded(outcome)) return { kind: "error", message: syncFailure(outcome, "check") };
    const parsed = LatestLine.safeParse(parseJson(outcome.stdout));
    if (!parsed.success) return { kind: "error", message: "The pstack sync tool gave an answer that paseo-pstack cannot read." };
    return { kind: "found", ...parsed.data };
  } finally {
    await rm(scratch, { recursive: true, force: true, maxRetries: 3 });
  }
}

/**
 * Builds the port of upstream `commit` with the plugin's rules and adapter. On success `dir` is a new
 * folder in `workDir` that holds one folder per skill, nothing else of the run is left, and the caller
 * owns `dir`. On an error nothing of the run is left in `workDir`.
 */
export async function buildAt({
  pluginRoot,
  commit,
  workDir,
  run = runProgram,
}: {
  pluginRoot: string;
  commit: string;
  workDir: string;
  run?: Runner;
}): Promise<{ kind: "built"; dir: string } | { kind: "error"; message: string }> {
  const fail = (message: string) => ({ kind: "error", message: `${message} The installed skills were not changed.` }) as const;
  if (!COMMIT.test(commit)) return fail("paseo-pstack builds only a full 40-character upstream commit.");
  const missing = await missingTools(run);
  if (missing.length > 0) return fail(missing.join(" "));
  let runDir: string;
  try {
    runDir = await mkdtemp(path.join(workDir, "build-"));
  } catch (error) {
    return fail(fsFailure(error));
  }
  try {
    // The sync tool writes `out` whole once every check passed, and its stage folder next to it.
    const out = path.join(runDir, "pstack");
    const outcome = await runSync({ pluginRoot, args: ["export", commit, out], scratch: runDir, run });
    if (!succeeded(outcome)) return fail(syncFailure(outcome, { build: commit }));
    const dir = path.join(workDir, `pstack-${commit.slice(0, 12)}-${randomUUID()}`);
    await rename(path.join(out, "skills"), dir);
    return { kind: "built", dir };
  } catch (error) {
    return fail(fsFailure(error));
  } finally {
    await rm(runDir, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** The commit in the plugin's `pstack.pin`. Throws when the file does not hold one commit and a newline. */
async function reviewedCommit(pluginRoot: string): Promise<string> {
  const text = await readFile(path.join(pluginRoot, "pstack.pin"), "utf8").catch(() => "");
  const commit = text.slice(0, -1);
  if (!COMMIT.test(commit) || text !== `${commit}\n`) throw new Error("paseo-pstack's pstack.pin is missing or does not hold one commit.");
  return commit;
}

/** The two commits Update can install. `reviewed` needs no network, so it is there when `latest` is an error. */
export async function upstreamCommits({ pluginRoot, run = runProgram }: { pluginRoot: string; run?: Runner }): Promise<CheckUpstreamResult> {
  const commit = await reviewedCommit(pluginRoot);
  return { latest: await latestUpstream({ pluginRoot, run }), reviewed: { commit } };
}
