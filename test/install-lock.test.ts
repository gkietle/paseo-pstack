import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { setImmediate } from "node:timers/promises";
import { acquireLock } from "../server/install/lock.ts";
import { COMMIT, build, done, install, sandbox, ship, tree } from "./install-fixtures.ts";

const LOCK_MODULE = pathToFileURL(path.resolve(import.meta.dirname, "..", "server", "install", "lock.ts")).href;

let scratch: string;
let lock: string;

beforeEach(() => {
  scratch = mkdtempSync(path.join(tmpdir(), "paseo-pstack-lock-"));
  lock = path.join(scratch, "lock");
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** The pid of a process that has exited. */
const deadPid = () => {
  const exited = spawnSync(process.execPath, ["-e", ""]);
  assert.equal(exited.status, 0);
  return exited.pid;
};
const writeLock = (file: string, holder: { pid: number; hostname?: string; token: string }) =>
  writeFileSync(file, JSON.stringify({ hostname: hostname(), ...holder }));
const holderPid = (file: string) => (JSON.parse(readFileSync(file, "utf8")) as { pid: number }).pid;

describe("lock", () => {
  it("breaks a lock whose process has exited, and frees it on release", async () => {
    writeLock(lock, { pid: deadPid(), token: "stale" });

    const taken = await acquireLock(lock);

    assert.equal(taken.kind, "acquired");
    assert.equal(holderPid(lock), process.pid);
    if (taken.kind === "acquired") await taken.release();
    assert.equal(existsSync(lock), false);
  });

  it("is held while its process lives, and stays as it was", async () => {
    writeLock(lock, { pid: process.pid, token: "other run" });
    const before = readFileSync(lock, "utf8");

    const taken = await acquireLock(lock);

    assert.ok(taken.kind === "held" && taken.message.includes(lock) && taken.message.includes(String(process.pid)), JSON.stringify(taken));
    assert.equal(readFileSync(lock, "utf8"), before);
  });

  it("is held when another host wrote it", async () => {
    writeLock(lock, { pid: deadPid(), hostname: "another-host", token: "theirs" });
    assert.equal((await acquireLock(lock)).kind, "held");
    assert.equal(existsSync(lock), true);
  });

  it("never breaks a recovery guard that a stopped run left, and names it", async () => {
    writeLock(lock, { pid: deadPid(), token: "stale" });
    mkdirSync(`${lock}.recover`);

    const taken = await acquireLock(lock);

    assert.ok(taken.kind === "held" && taken.message.includes(`${lock}.recover`), JSON.stringify(taken));
    assert.equal(existsSync(`${lock}.recover`), true);
    assert.equal(holderPid(lock) === process.pid, false);
  });

  it("lets one of many staggered calls in one process take a stale lock", async () => {
    const stale = deadPid();
    for (let round = 0; round < 60; round++) {
      const file = path.join(scratch, `stagger-${round}`);
      writeLock(file, { pid: stale, token: "stale" });
      const calls = [];
      for (let call = 0; call < 12; call++) {
        calls.push(acquireLock(file));
        for (let tick = 0; tick <= round % 24; tick++) await setImmediate();
      }
      const locks = await Promise.all(calls);
      const winners = locks.filter((taken) => taken.kind === "acquired");
      assert.equal(winners.length, 1, `round ${round}: ${locks.map(({ kind }) => kind).join(" ")}`);
      for (const winner of winners) if (winner.kind === "acquired") await winner.release();
    }
  });
});

/**
 * A child process that takes the lock on `{ go: file }`, reports the result, and releases it on
 * `"release"`. With `pause`, it stops just before or just after it takes the recovery guard, until
 * it gets `"resume"`.
 */
const CHILD = `
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
const nextMessage = () => new Promise((resolve) => process.once("message", resolve));
const pause = process.env.PAUSE;
if (pause) {
  const mkdir = fs.mkdir;
  fs.mkdir = async (target, options) => {
    const guard = String(target).endsWith(".recover");
    if (guard && pause === "before") { process.send("paused"); await nextMessage(); }
    const made = await mkdir(target, options);
    if (guard && pause === "after") { process.send("paused"); await nextMessage(); }
    return made;
  };
  syncBuiltinESMExports();
}
const { acquireLock } = await import(process.env.LOCK_MODULE);
let taken;
process.on("message", async (message) => {
  if (message?.go) {
    taken = await acquireLock(message.go);
    process.send(taken.kind);
  } else if (message === "release") {
    if (taken?.kind === "acquired") await taken.release();
    taken = undefined;
    process.send("released");
  } else if (message === "exit") {
    process.disconnect();
  }
});
process.send("ready");
`;

interface Child {
  pid: number;
  next(): Promise<unknown>;
  send(message: unknown): void;
  exit(): Promise<void>;
}

function startChild(pause?: "before" | "after"): Child {
  const child: ChildProcess = spawn(process.execPath, ["--input-type=module", "-e", CHILD], {
    env: { ...process.env, LOCK_MODULE, ...(pause ? { PAUSE: pause } : {}) },
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  const queue: unknown[] = [];
  const waiting: ((message: unknown) => void)[] = [];
  child.on("message", (message) => {
    const waiter = waiting.shift();
    if (waiter) waiter(message);
    else queue.push(message);
  });
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  assert.ok(child.pid);
  return {
    pid: child.pid,
    next: () => (queue.length > 0 ? Promise.resolve(queue.shift()) : new Promise((resolve) => waiting.push(resolve))),
    send: (message) => child.send(message as never),
    exit: async () => {
      if (child.connected) child.send("exit");
      await exited;
    },
  };
}

describe("lock across processes", () => {
  it("never frees a new owner's lock for a process that read the stale one before it", async () => {
    writeLock(lock, { pid: deadPid(), token: "stale" });
    const late = startChild("before");
    const early = startChild();
    try {
      assert.equal(await late.next(), "ready");
      assert.equal(await early.next(), "ready");
      late.send({ go: lock });
      assert.equal(await late.next(), "paused", "the late process read the stale lock");
      early.send({ go: lock });
      assert.equal(await early.next(), "acquired");
      late.send("resume");

      assert.equal(await late.next(), "held");
      assert.equal(holderPid(lock), early.pid);
    } finally {
      await Promise.all([late.exit(), early.exit()]);
    }
  });

  it("keeps out every other process while one holds the recovery guard", async () => {
    writeLock(lock, { pid: deadPid(), token: "stale" });
    const guarding = startChild("after");
    const other = startChild();
    try {
      assert.equal(await guarding.next(), "ready");
      assert.equal(await other.next(), "ready");
      guarding.send({ go: lock });
      assert.equal(await guarding.next(), "paused", "the process holds the recovery guard");
      other.send({ go: lock });
      assert.equal(await other.next(), "held");
      guarding.send("resume");

      assert.equal(await guarding.next(), "acquired");
      assert.equal(holderPid(lock), guarding.pid);
    } finally {
      await Promise.all([guarding.exit(), other.exit()]);
    }
  });

  it("lets exactly one of eight processes that start together take a stale lock, in every round", async () => {
    const children = Array.from({ length: 8 }, () => startChild());
    const stale = deadPid();
    try {
      for (const child of children) assert.equal(await child.next(), "ready");
      for (let round = 0; round < 25; round++) {
        const file = path.join(scratch, `round-${round}`);
        writeLock(file, { pid: stale, token: "stale" });
        for (const child of children) child.send({ go: file });
        const kinds = await Promise.all(children.map((child) => child.next()));
        assert.equal(kinds.filter((kind) => kind === "acquired").length, 1, `round ${round}: ${kinds.join(" ")}`);
        for (const child of children) child.send("release");
        for (const child of children) assert.equal(await child.next(), "released");
        assert.equal(existsSync(file), false);
      }
    } finally {
      await Promise.all(children.map((child) => child.exit()));
    }
  });
});

describe("install under the lock", () => {
  it("returns an error and changes nothing while another run holds the lock, and runs once its process is gone", async () => {
    const box = sandbox();
    try {
      ship(box, COMMIT.a, build({ pstack: "1", "poteto-mode": "1" }));
      done(await install(box));
      const lockFile = path.join(box.own, "lock");
      writeLock(lockFile, { pid: process.pid, token: "other run" });
      ship(box, COMMIT.b, build({ pstack: "1", "poteto-mode": "2" }));
      const before = tree(box.agents, { stamps: true });

      const held = await install(box);

      assert.ok(held.kind === "error" && held.message.includes(lockFile), JSON.stringify(held));
      assert.deepEqual(tree(box.agents, { stamps: true }), before);
      writeLock(lockFile, { pid: deadPid(), token: "stale" });
      assert.equal(done(await install(box)).commit, COMMIT.b);
      assert.equal(existsSync(lockFile), false);
    } finally {
      rmSync(box.root, { recursive: true, force: true });
    }
  });
});
