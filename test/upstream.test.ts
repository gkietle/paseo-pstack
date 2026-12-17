import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { checkUpstream } from "../shared/upstream.ts";
import { buildAt, latestUpstream, runProgram, upstreamCommits, type RunOutcome, type Runner } from "../server/upstream.ts";

const REPO = path.resolve(import.meta.dirname, "..");
const LATEST = "a".repeat(40);
const REVIEWED = "b".repeat(40);

/** A new folder under the system's temporary folder, removed after the test. */
function scratch(t: { after(fn: () => void): void }, prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), `paseo-pstack-upstream-test-${prefix}-`));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A plugin folder whose `pstack.pin` holds `pin`. */
function pluginRoot(t: { after(fn: () => void): void }, pin = `${REVIEWED}\n`): string {
  const root = scratch(t, "plugin");
  writeFileSync(path.join(root, "pstack.pin"), pin);
  return root;
}

type SyncCall = { args: string[]; tmp: string };

/**
 * The machine the plugin runs on: which python3 and git answer, and what the sync tool does. The sync
 * tool gets the arguments after its path, and `TMPDIR`.
 */
function machine({
  python = "3.12",
  git = true,
  sync = () => ({ kind: "exited", code: 0, stdout: "", stderr: "" }),
}: {
  python?: string | null;
  git?: boolean;
  sync?: (call: SyncCall) => RunOutcome;
}) {
  const syncCalls: SyncCall[] = [];
  const run: Runner = async (command, args, { env }) => {
    if (command === "git") {
      return git ? { kind: "exited", code: 0, stdout: "git version 2.43.0\n", stderr: "" } : { kind: "not-started" };
    }
    assert.equal(command, "python3");
    assert.equal(args[0], "-I");
    if (args[1] === "-c") {
      if (python === null) return { kind: "not-started" };
      return { kind: "exited", code: 0, stdout: `${python.replace(".", " ")}\n`, stderr: "" };
    }
    assert.ok(args[1]?.endsWith(path.join("sync", "pstack_sync.py")), `not the sync tool: ${args[1]}`);
    const call = { args: args.slice(2), tmp: env.TMPDIR ?? "" };
    syncCalls.push(call);
    return sync(call);
  };
  return { run, syncCalls };
}

const exited = (code: number, stderr: string, stdout = ""): RunOutcome => ({ kind: "exited", code, stdout, stderr });

/** What `export` writes on success: the port with one folder per skill under `skills/`. */
function exportPort({ args }: SyncCall): RunOutcome {
  const out = args[2] ?? "";
  for (const skill of ["plain", "pstack"]) {
    mkdirSync(path.join(out, "skills", skill), { recursive: true });
    writeFileSync(path.join(out, "skills", skill, "SKILL.md"), `# ${skill}\n`);
  }
  return exited(0, "", `exported 2 files at ${args[1]}\n`);
}

/** An export that stops partway: its stage folder is left next to the out folder. */
function stopPartway(outcome: RunOutcome) {
  return ({ args }: SyncCall): RunOutcome => {
    mkdirSync(path.join(path.dirname(args[2] ?? ""), ".pstack-sync-left", "upstream"), { recursive: true });
    return outcome;
  };
}

const latestJson = JSON.stringify({ commit: LATEST, date: "2026-12-03T20:00:21-06:00", subject: "feat(pstack): add /no-prose" });

describe("buildAt", () => {
  it("returns a new folder in workDir with one folder per skill, and leaves nothing else", async (t) => {
    const workDir = scratch(t, "work");
    const { run, syncCalls } = machine({ sync: exportPort });
    const built = await buildAt({ pluginRoot: pluginRoot(t), commit: LATEST, workDir, run });
    assert.equal(built.kind, "built");
    assert.equal(path.dirname(built.dir), workDir);
    assert.deepEqual(readdirSync(built.dir).sort(), ["plain", "pstack"]);
    assert.equal(readFileSync(path.join(built.dir, "plain", "SKILL.md"), "utf8"), "# plain\n");
    assert.deepEqual(readdirSync(workDir), [path.basename(built.dir)]);
    assert.deepEqual(syncCalls.map(({ args }) => args.slice(0, 2)), [["export", LATEST]]);
  });

  it("builds the latest and the reviewed commit that check-upstream reports", async (t) => {
    const root = pluginRoot(t);
    const { run, syncCalls } = machine({
      sync: (call) => (call.args[0] === "latest" ? exited(0, "", latestJson) : exportPort(call)),
    });
    const { latest, reviewed } = await upstreamCommits({ pluginRoot: root, run });
    assert.equal(latest.kind, "found");
    for (const commit of [latest.commit, reviewed.commit]) {
      const built = await buildAt({ pluginRoot: root, commit, workDir: scratch(t, "work"), run });
      assert.equal(built.kind, "built", commit);
    }
    assert.deepEqual(
      syncCalls.filter(({ args }) => args[0] === "export").map(({ args }) => args[1]),
      [LATEST, REVIEWED],
    );
  });

  it("refuses a commit that is not 40 hex characters before it runs anything", async (t) => {
    const workDir = scratch(t, "work");
    for (const commit of [LATEST.slice(0, 12), "--upstream=file:///tmp/x", `${LATEST}\n`]) {
      const { run, syncCalls } = machine({ sync: exportPort });
      const result = await buildAt({ pluginRoot: pluginRoot(t), commit, workDir, run });
      assert.equal(result.kind, "error", commit);
      assert.deepEqual(syncCalls, []);
    }
    assert.deepEqual(readdirSync(workDir), []);
  });

  it("says a newer paseo-pstack is needed when upstream changed past its rules, and leaves workDir empty", async (t) => {
    const workDir = scratch(t, "work");
    const sentence = "[[replace]] in skills/poteto-mode/worker.md: find occurs 0 times, not once";
    const { run } = machine({ sync: stopPartway(exited(2, `error: ${sentence}\n`)) });
    const result = await buildAt({ pluginRoot: pluginRoot(t), commit: LATEST, workDir, run });
    assert.equal(result.kind, "error");
    assert.match(result.message, /A newer paseo-pstack is needed\./);
    assert.match(result.message, /The installed skills were not changed\.$/);
    assert.ok(result.message.includes(sentence), result.message);
    assert.deepEqual(readdirSync(workDir), []);
  });

  it("names a network failure with the tool's last line only, never git's text above it", async (t) => {
    const workDir = scratch(t, "work");
    const gitText = "fatal: unable to access 'https://x-access-token:ghp_secret@github.com/cursor/plugins/': Could not resolve host";
    const { run } = machine({ sync: stopPartway(exited(3, `${gitText}\nerror: git clone failed with exit code 128\n`)) });
    const result = await buildAt({ pluginRoot: pluginRoot(t), commit: LATEST, workDir, run });
    assert.equal(result.kind, "error");
    assert.match(result.message, /could not read upstream pstack from GitHub: git clone failed with exit code 128\./);
    assert.ok(!result.message.includes("ghp_secret"), result.message);
    assert.deepEqual(readdirSync(workDir), []);
  });

  it("stops at the deadline and leaves workDir empty", async (t) => {
    const workDir = scratch(t, "work");
    const { run } = machine({ sync: stopPartway({ kind: "timed-out" }) });
    const result = await buildAt({ pluginRoot: pluginRoot(t), commit: LATEST, workDir, run });
    assert.equal(result.kind, "error");
    assert.match(result.message, /longer than 20 seconds/);
    assert.deepEqual(readdirSync(workDir), []);
  });

  it("gives only the exit code for any other exit, whose text can hold local paths", async (t) => {
    const workDir = scratch(t, "work");
    const { run } = machine({
      sync: () => exited(4, "error: [Errno 13] Permission denied: '/home/someone/.paseo/plugins/x'\n"),
    });
    const result = await buildAt({ pluginRoot: pluginRoot(t), commit: LATEST, workDir, run });
    assert.equal(result.kind, "error");
    assert.match(result.message, /exit code 4/);
    assert.ok(!result.message.includes("/home/someone"), result.message);
  });

  it("names a commit that upstream main does not hold", async (t) => {
    const { run } = machine({
      sync: () => exited(5, `error: pin ${LATEST} is not reachable from upstream main: compare gave 'ahead'\n`),
    });
    const result = await buildAt({ pluginRoot: pluginRoot(t), commit: LATEST, workDir: scratch(t, "work"), run });
    assert.equal(result.kind, "error");
    assert.match(result.message, /is not reachable from upstream main/);
  });
});

describe("missing tools", () => {
  const cases: { name: string; python?: string | null; git?: boolean; says: RegExp[] }[] = [
    { name: "no python3", python: null, says: [/Python 3\.11 or newer.*no python3 runs/] },
    { name: "python3 3.10", python: "3.10", says: [/Python 3\.11 or newer.*is 3\.10\./] },
    { name: "no git", git: false, says: [/needs git/] },
    { name: "neither", python: null, git: false, says: [/no python3 runs/, /needs git/] },
  ];
  for (const { name, python, git, says } of cases) {
    it(`${name}: both calls say so and run no sync tool`, async (t) => {
      const workDir = scratch(t, "work");
      const { run, syncCalls } = machine({ python, git, sync: exportPort });
      const latest = await latestUpstream({ pluginRoot: pluginRoot(t), run });
      const built = await buildAt({ pluginRoot: pluginRoot(t), commit: LATEST, workDir, run });
      assert.equal(latest.kind, "error");
      assert.equal(built.kind, "error");
      for (const pattern of says) {
        assert.match(latest.message, pattern);
        assert.match(built.message, pattern);
      }
      assert.match(built.message, /The installed skills were not changed\.$/);
      assert.deepEqual(syncCalls, []);
      assert.deepEqual(readdirSync(workDir), []);
    });
  }

  it("takes Python 3.11 and a newer major version", async (t) => {
    for (const python of ["3.11", "4.0"]) {
      const { run } = machine({ python, sync: () => exited(0, "", latestJson) });
      assert.equal((await latestUpstream({ pluginRoot: pluginRoot(t), run })).kind, "found", python);
    }
  });
});

describe("latestUpstream", () => {
  it("returns the commit, date and subject the sync tool prints", async (t) => {
    const { run, syncCalls } = machine({ sync: () => exited(0, "", `${latestJson}\n`) });
    assert.deepEqual(await latestUpstream({ pluginRoot: pluginRoot(t), run }), {
      kind: "found",
      commit: LATEST,
      date: "2026-12-03T20:00:21-06:00",
      subject: "feat(pstack): add /no-prose",
    });
    assert.deepEqual(syncCalls.map(({ args }) => args), [["latest", "--json"]]);
  });

  it("refuses an answer that is not one commit with its date and subject", async (t) => {
    for (const stdout of ["not json", JSON.stringify({ commit: "main", date: "", subject: "" }), "{}"]) {
      const { run } = machine({ sync: () => exited(0, "", stdout) });
      const result = await latestUpstream({ pluginRoot: pluginRoot(t), run });
      assert.equal(result.kind, "error", stdout);
    }
  });

  it("removes its temporary folder after a success and after the deadline", async (t) => {
    for (const outcome of [exited(0, "", latestJson), { kind: "timed-out" } as const]) {
      const tmps: string[] = [];
      const { run } = machine({
        sync: ({ tmp }) => {
          tmps.push(tmp);
          mkdirSync(path.join(tmp, "tmpabc", "upstream"), { recursive: true });
          return outcome;
        },
      });
      await latestUpstream({ pluginRoot: pluginRoot(t), run });
      assert.equal(tmps.length, 1);
      assert.ok(!existsSync(tmps[0] ?? ""), `${tmps[0]} is still there`);
    }
  });

  it("names a network failure and a timeout as a check, not a build", async (t) => {
    const network = machine({ sync: () => exited(3, "error: GitHub's compare endpoint answered HTTP 403\n") });
    const failed = await latestUpstream({ pluginRoot: pluginRoot(t), run: network.run });
    assert.equal(failed.kind, "error");
    assert.match(failed.message, /could not read upstream pstack from GitHub: GitHub's compare endpoint answered HTTP 403\./);
    const slow = machine({ sync: () => ({ kind: "timed-out" }) });
    const timedOut = await latestUpstream({ pluginRoot: pluginRoot(t), run: slow.run });
    assert.equal(timedOut.kind, "error");
    assert.match(timedOut.message, /^Checking upstream pstack took longer than 20 seconds/);
  });
});

describe("check-upstream", () => {
  it("reports the reviewed commit from pstack.pin when latest is found", async (t) => {
    const { run } = machine({ sync: () => exited(0, "", latestJson) });
    const result = await upstreamCommits({ pluginRoot: pluginRoot(t), run });
    assert.deepEqual(result.reviewed, { commit: REVIEWED });
    assert.equal(result.latest.kind, "found");
    assert.ok(checkUpstream.output.safeParse(result).success);
  });

  it("reports the reviewed commit when latest is an error", async (t) => {
    for (const run of [machine({ python: null }).run, machine({ sync: () => exited(3, "error: git clone failed\n") }).run]) {
      const result = await upstreamCommits({ pluginRoot: pluginRoot(t), run });
      assert.deepEqual(result.reviewed, { commit: REVIEWED });
      assert.equal(result.latest.kind, "error");
      assert.ok(checkUpstream.output.safeParse(result).success);
    }
  });

  it("throws when pstack.pin does not hold one commit and a newline", async (t) => {
    for (const pin of ["", REVIEWED, `${REVIEWED}\n\n`, `${REVIEWED.slice(0, 39)}\n`]) {
      const { run } = machine({ sync: () => exited(0, "", latestJson) });
      await assert.rejects(upstreamCommits({ pluginRoot: pluginRoot(t, pin), run }), /pstack\.pin/, JSON.stringify(pin));
    }
  });
});

describe("runProgram", () => {
  const node = process.execPath;
  const options = { timeoutMs: 10_000, env: process.env };

  it("returns the exit code and both outputs", async () => {
    const script = "process.stdout.write('out'); process.stderr.write('err'); process.exit(3)";
    assert.deepEqual(await runProgram(node, ["-e", script], options), { kind: "exited", code: 3, stdout: "out", stderr: "err" });
  });

  it("passes each argument as is, with no shell", async () => {
    const odd = "$(echo no) `echo no` ; | & *";
    const result = await runProgram(node, ["-e", "process.stdout.write(process.argv[1])", odd], options);
    assert.deepEqual(result, { kind: "exited", code: 0, stdout: odd, stderr: "" });
  });

  it("says a program that does not exist did not start", async () => {
    assert.deepEqual(await runProgram("/no/such/program", [], options), { kind: "not-started" });
  });

  it("reports a program stopped by a signal", async () => {
    const result = await runProgram(node, ["-e", "process.kill(process.pid, 'SIGTERM')"], options);
    assert.deepEqual(result, { kind: "signaled", signal: "SIGTERM" });
  });

  it("kills the program and the programs it started at the deadline", async (t) => {
    const dir = scratch(t, "kill");
    const pidFile = path.join(dir, "grandchild.pid");
    // The grandchild sleeps in the program's process group, as git does under the sync tool.
    const script = `
      const { spawn } = require("node:child_process");
      const grandchild = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "inherit" });
      require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(grandchild.pid));
      setTimeout(() => {}, 60000);`;
    const started = Date.now();
    const result = await runProgram(node, ["-e", script], { timeoutMs: 1_000, env: process.env });
    assert.deepEqual(result, { kind: "timed-out" });
    assert.ok(Date.now() - started < 5_000);
    const pid = Number(readFileSync(pidFile, "utf8"));
    const alive = () => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    // A killed process stays a zombie until it is reaped, so give that a moment.
    for (let wait = 0; wait < 40 && alive(); wait++) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(!alive(), `the grandchild ${pid} still runs`);
  });
});

describe("the real sync tool against GitHub", { skip: process.env.PSTACK_SYNC_NETWORK !== "1" && "set PSTACK_SYNC_NETWORK=1" }, () => {
  it("checks upstream, then builds the latest and the reviewed commit", async (t) => {
    const result = await upstreamCommits({ pluginRoot: REPO });
    assert.equal(result.latest.kind, "found", JSON.stringify(result.latest));
    assert.equal(result.reviewed.commit, readFileSync(path.join(REPO, "pstack.pin"), "utf8").trim());
    for (const commit of [result.latest.commit, result.reviewed.commit]) {
      const workDir = scratch(t, "real");
      const built = await buildAt({ pluginRoot: REPO, commit, workDir });
      assert.equal(built.kind, "built", JSON.stringify(built));
      assert.ok(existsSync(path.join(built.dir, "poteto-mode", "SKILL.md")));
      assert.ok(existsSync(path.join(built.dir, "pstack", "docs", "harness", "paseo.md")));
      assert.deepEqual(readdirSync(workDir), [path.basename(built.dir)]);
    }
  });
});
