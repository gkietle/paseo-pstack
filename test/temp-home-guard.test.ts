import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { userInfo } from "node:os";
import path from "node:path";

const GUARD = path.join(import.meta.dirname, "temp-home-guard.ts");
const REAL_HOME = userInfo().homedir;
// Never created. The guard must refuse a path into the real home even before it exists.
const MISSING_IN_REAL_HOME = path.join(REAL_HOME, ".pstack-guard-test-missing");

let scratch: string;
let home: string;
let paseoHome: string;

beforeEach(() => {
  scratch = mkdtempSync("/tmp/pstack-guard-test-");
  home = path.join(scratch, "home");
  paseoHome = path.join(scratch, "paseo");
  mkdirSync(home);
  mkdirSync(paseoHome);
});

afterEach(() => rmSync(scratch, { recursive: true, force: true }));

type Run = { code: number | null; lines: string[] };

/** Runs the guard with exactly `env` and the arguments, as a caller would. */
function guard(env: Record<string, string | undefined>, args: string[] = []): Promise<Run> {
  const clean = Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [GUARD, ...args], { env: clean, stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, lines: out.split("\n").filter(Boolean) }));
  });
}

function safe(): Record<string, string | undefined> {
  return { HOME: home, PASEO_HOME: paseoHome };
}

function assertRefused(run: Run, reason: RegExp): void {
  assert.equal(run.code, 1, run.lines.join("\n"));
  assert.ok(run.lines.every((line) => line.startsWith("REFUSE: ")), run.lines.join("\n"));
  assert.ok(run.lines.some((line) => reason.test(line)), `no line matches ${reason}:\n${run.lines.join("\n")}`);
}

function listen(): Promise<Server> {
  return new Promise((resolve) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function portOf(server: Server): number {
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return address.port;
}

describe("temp home guard", () => {
  it("passes a HOME and PASEO_HOME under /tmp with a free port", async () => {
    const server = await listen();
    const port = portOf(server);
    await new Promise((resolve) => server.close(resolve));
    const run = await guard(safe(), ["--port", String(port)]);
    assert.equal(run.code, 0, run.lines.join("\n"));
    assert.equal(run.lines.length, 1);
    assert.match(run.lines[0]!, /^OK: /);
  });

  it("passes the write variables when they point under the temp folder", async () => {
    const env = safe();
    for (const name of ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", "npm_config_cache"]) {
      env[name] = path.join(home, name);
    }
    assert.equal((await guard(env)).code, 0);
  });

  it("refuses the real home as HOME", async () => {
    assertRefused(await guard({ ...safe(), HOME: REAL_HOME }), /^REFUSE: HOME is in the real home/);
  });

  it("refuses an unset HOME", async () => {
    assertRefused(await guard({ ...safe(), HOME: undefined }), /^REFUSE: HOME is unset or empty$/);
  });

  it("refuses an empty HOME", async () => {
    assertRefused(await guard({ ...safe(), HOME: "" }), /^REFUSE: HOME is unset or empty$/);
  });

  it("refuses an unset PASEO_HOME", async () => {
    assertRefused(await guard({ ...safe(), PASEO_HOME: undefined }), /^REFUSE: PASEO_HOME is unset or empty$/);
  });

  it("refuses PASEO_HOME in the real home's .paseo", async () => {
    assertRefused(await guard({ ...safe(), PASEO_HOME: path.join(REAL_HOME, ".paseo") }), /^REFUSE: PASEO_HOME is in the real home/);
  });

  it("refuses a link under /tmp to the real home as HOME", async () => {
    const link = path.join(scratch, "link-home");
    symlinkSync(REAL_HOME, link);
    assertRefused(await guard({ ...safe(), HOME: link }), /^REFUSE: HOME is in the real home/);
  });

  it("refuses a link under /tmp to the real home's .paseo as PASEO_HOME", async () => {
    const link = path.join(scratch, "link-paseo");
    symlinkSync(path.join(REAL_HOME, ".paseo"), link);
    assertRefused(await guard({ ...safe(), PASEO_HOME: link }), /^REFUSE: PASEO_HOME is in the real home/);
  });

  it("refuses a HOME under a link to the real home, even when that path does not exist yet", async () => {
    const link = path.join(scratch, "link-dir");
    symlinkSync(REAL_HOME, link);
    assertRefused(await guard({ ...safe(), HOME: path.join(link, "not-there") }), /^REFUSE: HOME is in the real home/);
  });

  it("refuses a HOME outside /tmp", async () => {
    assertRefused(await guard({ ...safe(), HOME: "/usr" }), /^REFUSE: HOME is not inside /);
  });

  it("refuses /tmp itself as PASEO_HOME", async () => {
    assertRefused(await guard({ ...safe(), PASEO_HOME: "/tmp" }), /^REFUSE: PASEO_HOME is not inside /);
  });

  it("refuses a HOME that does not exist", async () => {
    assertRefused(await guard({ ...safe(), HOME: path.join(scratch, "missing") }), /^REFUSE: HOME does not exist/);
  });

  it("refuses CLAUDE_CONFIG_DIR inside the real home with a temp HOME", async () => {
    assertRefused(await guard({ ...safe(), CLAUDE_CONFIG_DIR: path.join(REAL_HOME, ".claude") }), /^REFUSE: CLAUDE_CONFIG_DIR is in the real home/);
  });

  for (const name of ["CODEX_HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", "TMPDIR", "npm_config_cache", "NPM_CONFIG_CACHE", "npm_config_logs_dir"]) {
    it(`refuses ${name} inside the real home, even when that path does not exist yet`, async () => {
      assertRefused(await guard({ ...safe(), [name]: MISSING_IN_REAL_HOME }), new RegExp(`^REFUSE: ${name} is in the real home`));
    });
  }

  it("refuses a write variable that is a link under /tmp into the real home", async () => {
    const link = path.join(scratch, "dangling");
    symlinkSync(MISSING_IN_REAL_HOME, link);
    assertRefused(await guard({ ...safe(), XDG_STATE_HOME: path.join(link, "x") }), /^REFUSE: XDG_STATE_HOME is in the real home/);
  });

  it("refuses port 6767", async () => {
    assertRefused(await guard(safe(), ["--port", "6767"]), /^REFUSE: port 6767 is the live daemon's port$/);
  });

  it("refuses a port that already has a listener", async () => {
    const server = await listen();
    try {
      const port = portOf(server);
      assertRefused(await guard(safe(), ["--port", String(port)]), new RegExp(`^REFUSE: port ${port} already has a listener`));
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("refuses a port that is not a number", async () => {
    assertRefused(await guard(safe(), ["--port", "67x"]), /^REFUSE: --port needs a whole number/);
  });

  it("reports every rule that fails, one line each", async () => {
    const run = await guard({ HOME: REAL_HOME, CLAUDE_CONFIG_DIR: MISSING_IN_REAL_HOME }, ["--port", "6767"]);
    assertRefused(run, /^REFUSE: HOME is in the real home/);
    assertRefused(run, /^REFUSE: PASEO_HOME is unset or empty$/);
    assertRefused(run, /^REFUSE: CLAUDE_CONFIG_DIR is in the real home/);
    assertRefused(run, /^REFUSE: port 6767 /);
  });
});
