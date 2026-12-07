import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  closeSync,
  constants,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { PluginSessionOpenRequest, PluginSettingsState } from "@getpaseo/plugin/server";
import contribute, { type PstackServer, type SkillSender } from "../index.server.ts";
import { pstackSettings } from "../shared/settings.ts";
import type { RunSkillInput, RunSkillResult } from "../shared/run-skill.ts";

const repoRoot = path.resolve(import.meta.dirname, "..");

// The installed tree is this repository's `pstack/`, the port the plugin ships.
const portSource = path.join(repoRoot, "pstack");

const indexSentence = (root: string) => `The pstack skills are listed in ${root}/skill-index.md.`;
const coordinatorLine = (root: string) =>
  `Read ${root}/skills/poteto-mode/SKILL.md before anything else and follow its principles and reply rules. ${indexSentence(root)}`;
const workerLine = (root: string) =>
  `Read ${root}/skills/poteto-mode/worker.md before anything else. ${indexSentence(root)}`;

type OpenHandler = Parameters<PstackServer["addHook"]>[1];
type RunSkillHandler = Parameters<PstackServer["handle"]>[1];

/** A stand-in for Paseo's API that records each message an agent receives. */
function recordingPaseo() {
  const sent: { agentId: string; text: string }[] = [];
  const paseo: SkillSender = {
    agents: {
      ref: (agentId) => ({
        send: async (text) => {
          sent.push({ agentId, text });
        },
      }),
    },
  };
  return { sent, paseo };
}

/** A server context with the registrations the plugin uses, backed by a settings value. */
function startPlugin(storedValues: unknown) {
  let openHook: OpenHandler | undefined;
  let runSkillHandler: RunSkillHandler | undefined;
  const server: PstackServer = {
    registerSettings() {
      return {
        // Paseo parses the stored document with the schema; an unparseable one reads as invalid.
        async read(): Promise<PluginSettingsState<typeof pstackSettings.schema>> {
          if (storedValues instanceof Error) throw storedValues;
          const parsed = pstackSettings.schema.safeParse(storedValues);
          return parsed.success
            ? { status: "ready", revision: "1", values: parsed.data }
            : { status: "invalid", revision: "1", error: "stored settings do not match the schema" };
        },
        subscribe: () => () => {},
      };
    },
    addHook(name, handler) {
      if (name === "agent.open.before") openHook = handler;
      return () => {};
    },
    handle(contract, handler) {
      if (contract.name === "run-skill") runSkillHandler = handler;
    },
  };
  contribute(server);
  /** Calls the plugin's run-skill RPC the way the slash command's client code does. */
  const runSkill = async (input: RunSkillInput, paseo: SkillSender): Promise<RunSkillResult> => {
    assert.ok(runSkillHandler, "the plugin registered no run-skill handler");
    return runSkillHandler(input, { paseo });
  };
  /** Opens an agent and returns the request the next plugin, or the provider, sees. */
  const open = async (labels: Record<string, string>, overrides: Partial<PluginSessionOpenRequest> = {}) => {
    assert.ok(openHook, "the plugin registered no agent.open.before hook");
    const request: PluginSessionOpenRequest = {
      agentId: "agent-1",
      workspaceId: null,
      provider: "claude",
      cwd: "/tmp",
      reason: "create",
      purpose: "interactive",
      title: null,
      background: false,
      labels,
      metadata: {},
      appendSystemPrompt: ["line from a plugin that sorts first"],
      tools: [],
      env: {},
      mcpServers: {},
      ...overrides,
    };
    // Paseo's rule: a hook that returns undefined leaves the request unchanged.
    return (await openHook({ request })) ?? request;
  };
  return Object.assign(open, { runSkill });
}

let scratch: string;
let paseoHome: string;
const savedEnv = { PASEO_HOME: process.env.PASEO_HOME, HOME: process.env.HOME };

/** Installs a copy of the plugin the way Paseo places a git install, and returns its folder. */
function install(name: string, manifestId = "paseo-pstack"): string {
  const directory = path.join(paseoHome, "plugins", "paseo-pstack", name, "checkout");
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, "paseo-plugin.json"), JSON.stringify({ id: manifestId }));
  cpSync(portSource, path.join(directory, "pstack"), { recursive: true });
  return directory;
}

function writeConfig(plugins: Record<string, { path: string; enabled?: boolean }>, extra: object = {}) {
  const entries = Object.fromEntries(
    Object.entries(plugins).map(([id, entry]) => [id, { source: "directory", ...entry }]),
  );
  writeFileSync(path.join(paseoHome, "config.json"), JSON.stringify({ ...extra, plugins: entries }));
}

/** Lets any read waiting on the FIFO finish, so the test process can exit. */
function releaseReaders(fifo: string) {
  try {
    closeSync(openSync(fifo, constants.O_WRONLY | constants.O_NONBLOCK));
  } catch (error) {
    // ENXIO: no reader is waiting.
    if (!(error instanceof Error && "code" in error && error.code === "ENXIO")) throw error;
  }
}

function warnings(t: TestContext) {
  return t.mock.method(console, "warn", () => {});
}

beforeEach(() => {
  scratch = mkdtempSync(path.join(tmpdir(), "paseo-pstack-test-"));
  paseoHome = path.join(scratch, "paseo-home");
  mkdirSync(paseoHome);
  process.env.PASEO_HOME = paseoHome;
});

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(scratch, { recursive: true, force: true });
});

describe("principles setting", () => {
  it("adds no line when principles is off, the default", async () => {
    writeConfig({ "paseo-pstack": { path: install("a") } });
    const open = startPlugin({});
    assert.deepEqual((await open({})).appendSystemPrompt, ["line from a plugin that sorts first"]);
    assert.deepEqual((await open({ "paseo.parent-agent-id": "p" })).appendSystemPrompt, [
      "line from a plugin that sorts first",
    ]);
  });

  it("does not read config.json when principles is off", async () => {
    // Opening a FIFO with no writer waits, so an open that reads config.json does not finish.
    const configFile = path.join(paseoHome, "config.json");
    execFileSync("mkfifo", [configFile]);
    const open = startPlugin({});
    const outcome = await Promise.race([
      open({}).then(() => "opened"),
      delay(1000, undefined, { ref: false }).then(() => "waiting"),
    ]);
    releaseReaders(configFile);
    assert.equal(outcome, "opened");
  });

  it("gives a top-level agent the SKILL.md line after earlier lines", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const open = startPlugin({ principles: "on" });
    assert.deepEqual((await open({ project: "x" })).appendSystemPrompt, [
      "line from a plugin that sorts first",
      coordinatorLine(path.join(directory, "pstack")),
    ]);
  });

  it("adds the line on every open reason, not only create", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const open = startPlugin({ principles: "on" });
    for (const reason of ["create", "resume", "refresh", "import"] as const) {
      assert.deepEqual(
        (await open({}, { reason })).appendSystemPrompt?.at(-1),
        coordinatorLine(path.join(directory, "pstack")),
        reason,
      );
    }
  });

  it("adds the line when no earlier plugin added one", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const open = startPlugin({ principles: "on" });
    assert.deepEqual((await open({}, { appendSystemPrompt: undefined })).appendSystemPrompt, [
      coordinatorLine(path.join(directory, "pstack")),
    ]);
  });

  it("changes nothing in the request but the appended line", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const open = startPlugin({ principles: "on" });
    const fields: Partial<PluginSessionOpenRequest> = {
      env: { FROM_EARLIER_PLUGIN: "1" },
      metadata: { note: "kept" },
      mcpServers: { earlier: { type: "stdio", command: "earlier-server" } },
    };
    const { appendSystemPrompt, ...rest } = await open({ project: "x" }, fields);
    assert.deepEqual(appendSystemPrompt?.at(-1), coordinatorLine(path.join(directory, "pstack")));
    assert.deepEqual(rest, {
      agentId: "agent-1",
      workspaceId: null,
      provider: "claude",
      cwd: "/tmp",
      reason: "create",
      purpose: "interactive",
      title: null,
      background: false,
      labels: { project: "x" },
      tools: [],
      ...fields,
    });
  });

  it("gives a child agent the worker.md line", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const open = startPlugin({ principles: "on" });
    assert.deepEqual((await open({ "paseo.parent-agent-id": "parent-1" })).appendSystemPrompt, [
      "line from a plugin that sorts first",
      workerLine(path.join(directory, "pstack")),
    ]);
  });

  it("adds no line and logs when the stored settings are invalid", async (t) => {
    writeConfig({ "paseo-pstack": { path: install("a") } });
    const warn = warnings(t);
    const open = startPlugin({ principles: "maybe" });
    assert.deepEqual((await open({})).appendSystemPrompt, ["line from a plugin that sorts first"]);
    assert.equal(warn.mock.callCount(), 1);
  });
});

describe("excludeLabels", () => {
  it("adds no line to an agent carrying a listed label key, whatever its value", async () => {
    writeConfig({ "paseo-pstack": { path: install("a") } });
    const open = startPlugin({ principles: "on", excludeLabels: ["role"] });
    const excluded: Record<string, string>[] = [{ role: "reviewer" }, { role: "" }, { role: "x", "paseo.parent-agent-id": "p" }];
    for (const labels of excluded) {
      assert.deepEqual((await open(labels)).appendSystemPrompt, ["line from a plugin that sorts first"]);
    }
  });

  it("matches label keys, not values", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const open = startPlugin({ principles: "on", excludeLabels: ["role"] });
    assert.deepEqual((await open({ kind: "role" })).appendSystemPrompt, [
      "line from a plugin that sorts first",
      coordinatorLine(path.join(directory, "pstack")),
    ]);
  });
});

describe("finding the installed folder in config.json", () => {
  it("adds no line and logs when no entry is this plugin", async (t) => {
    writeConfig({ other: { path: install("a", "other-plugin") } });
    const warn = warnings(t);
    const open = startPlugin({ principles: "on" });
    assert.deepEqual((await open({})).appendSystemPrompt, ["line from a plugin that sorts first"]);
    assert.equal(warn.mock.callCount(), 1);
  });

  it("adds no line and logs when config.json has no plugins or does not exist", async (t) => {
    const warn = warnings(t);
    const open = startPlugin({ principles: "on" });
    assert.deepEqual((await open({})).appendSystemPrompt, ["line from a plugin that sorts first"]);
    writeConfig({});
    assert.deepEqual((await open({})).appendSystemPrompt, ["line from a plugin that sorts first"]);
    assert.equal(warn.mock.callCount(), 2);
  });

  it("adds no line and logs both folders when two entries are this plugin", async (t) => {
    const first = install("a");
    const second = install("b");
    writeConfig({ "paseo-pstack": { path: first }, "pstack-dev": { path: second } });
    const warn = warnings(t);
    const open = startPlugin({ principles: "on" });
    assert.deepEqual((await open({})).appendSystemPrompt, ["line from a plugin that sorts first"]);
    assert.equal(warn.mock.callCount(), 1);
    const message = String(warn.mock.calls[0]?.arguments[0]);
    assert.ok(message.includes(first) && message.includes(second), message);
  });

  it("skips a disabled entry", async () => {
    const enabled = install("a");
    writeConfig({ "paseo-pstack": { path: enabled }, "pstack-old": { path: install("b"), enabled: false } });
    const open = startPlugin({ principles: "on" });
    assert.deepEqual((await open({})).appendSystemPrompt, [
      "line from a plugin that sorts first",
      coordinatorLine(path.join(enabled, "pstack")),
    ]);
  });

  for (const file of ["skills/poteto-mode/SKILL.md", "skills/poteto-mode/worker.md", "skill-index.md"]) {
    it(`adds no line to any agent when the installed folder lacks ${file}`, async (t) => {
      const directory = install("a");
      rmSync(path.join(directory, "pstack", file));
      writeConfig({ "paseo-pstack": { path: directory } });
      const warn = warnings(t);
      const open = startPlugin({ principles: "on" });
      assert.deepEqual((await open({})).appendSystemPrompt, ["line from a plugin that sorts first"]);
      assert.deepEqual((await open({ "paseo.parent-agent-id": "p" })).appendSystemPrompt, [
        "line from a plugin that sorts first",
      ]);
      assert.equal(warn.mock.callCount(), 2);
    });
  }

  it("reads config.json at each open, so an update that moves the folder is followed", async () => {
    const before = install("a");
    writeConfig({ "paseo-pstack": { path: before } });
    const open = startPlugin({ principles: "on" });
    assert.deepEqual((await open({})).appendSystemPrompt?.at(-1), coordinatorLine(path.join(before, "pstack")));
    const after = install("b");
    writeConfig({ "paseo-pstack": { path: after } });
    assert.deepEqual((await open({})).appendSystemPrompt?.at(-1), coordinatorLine(path.join(after, "pstack")));
  });

  it("uses ~/.paseo when PASEO_HOME is unset", async () => {
    const home = path.join(scratch, "user-home");
    paseoHome = path.join(home, ".paseo");
    mkdirSync(paseoHome, { recursive: true });
    delete process.env.PASEO_HOME;
    process.env.HOME = home;
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const open = startPlugin({ principles: "on" });
    assert.deepEqual((await open({})).appendSystemPrompt?.at(-1), coordinatorLine(path.join(directory, "pstack")));
  });

  it("never logs a value from another key of config.json", async (t) => {
    const warn = warnings(t);
    const open = startPlugin({ principles: "on" });
    writeConfig({ other: { path: install("a", "other-plugin") } }, { daemon: { auth: { password: "s3cret-value" } } });
    await open({});
    // V8 quotes the text around an unexpected token in its JSON.parse error message.
    writeFileSync(path.join(paseoHome, "config.json"), '{"daemon": {"password": s3cret-value}}');
    assert.deepEqual((await open({})).appendSystemPrompt, ["line from a plugin that sorts first"]);
    assert.equal(warn.mock.callCount(), 2);
    for (const call of warn.mock.calls) assert.ok(!String(call.arguments[0]).includes("s3cret"), String(call.arguments[0]));
  });
});

describe("failures never block an open", () => {
  it("adds no line, and does not throw, for config.json shapes it cannot use", async (t) => {
    const warn = warnings(t);
    const open = startPlugin({ principles: "on" });
    const configFile = path.join(paseoHome, "config.json");
    const notAFolder = path.join(scratch, "a-file");
    writeFileSync(notAFolder, "x");
    const shapes = [
      "[]",
      "null",
      '{"plugins": []}',
      '{"plugins": {"paseo-pstack": "not an object"}}',
      '{"plugins": {"paseo-pstack": {"path": 42}}}',
      JSON.stringify({ plugins: { "paseo-pstack": { source: "directory", path: notAFolder } } }),
    ];
    for (const shape of shapes) {
      writeFileSync(configFile, shape);
      assert.deepEqual((await open({})).appendSystemPrompt, ["line from a plugin that sorts first"], shape);
    }
    rmSync(configFile);
    mkdirSync(configFile);
    assert.deepEqual((await open({})).appendSystemPrompt, ["line from a plugin that sorts first"]);
    assert.equal(warn.mock.callCount(), shapes.length + 1);
  });
  it("adds no line, and does not throw, when reading the settings fails", async (t) => {
    writeConfig({ "paseo-pstack": { path: install("a") } });
    const error = t.mock.method(console, "error", () => {});
    const open = startPlugin(new Error("settings transport closed"));
    assert.deepEqual((await open({})).appendSystemPrompt, ["line from a plugin that sorts first"]);
    assert.equal(error.mock.callCount(), 1);
  });
});

describe("injected paths", () => {
  it("name files that exist in the installed tree", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const open = startPlugin({ principles: "on" });
    const agents: Record<string, string>[] = [{}, { "paseo.parent-agent-id": "parent-1" }];
    for (const labels of agents) {
      const line = (await open(labels)).appendSystemPrompt?.at(-1) ?? "";
      const injected = line.match(/\/\S+?\.md/g) ?? [];
      assert.equal(injected.length, 2, `not two absolute paths in ${JSON.stringify(line)}`);
      assert.ok(injected[1]?.endsWith(`${path.sep}skill-index.md`), injected[1]);
      for (const file of injected) {
        assert.ok(file.startsWith(path.join(directory, "pstack") + path.sep), file);
        assert.ok(existsSync(file), `${file} does not exist`);
      }
    }
  });
});

describe("/paseo-pstack", () => {
  it("tells the agent to read and follow the skill, with the arguments", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const { sent, paseo } = recordingPaseo();
    const plugin = startPlugin({});
    const result = await plugin.runSkill({ agentId: "agent-7", args: "how  where does the  hook live?" }, paseo);
    const root = path.join(directory, "pstack");
    assert.deepEqual(result, { kind: "sent", skill: "how" });
    assert.deepEqual(sent, [
      {
        agentId: "agent-7",
        text: `Read ${root}/skills/how/SKILL.md and follow it with these arguments: where does the  hook live?`,
      },
    ]);
    assert.ok(existsSync(path.join(root, "skills", "how", "SKILL.md")));
  });

  it("sends the skill alone when there are no arguments, with principles off", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const { sent, paseo } = recordingPaseo();
    const result = await startPlugin({ principles: "off" }).runSkill({ agentId: "agent-7", args: "arena" }, paseo);
    assert.deepEqual(result, { kind: "sent", skill: "arena" });
    assert.deepEqual(sent, [
      { agentId: "agent-7", text: `Read ${path.join(directory, "pstack")}/skills/arena/SKILL.md and follow it.` },
    ]);
  });

  it("sends nothing and names the index for a skill that does not exist", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const { sent, paseo } = recordingPaseo();
    const plugin = startPlugin({});
    for (const name of ["no-such-skill", "../poteto-mode", "how/../arena", "How", "-x"]) {
      const result = await plugin.runSkill({ agentId: "agent-7", args: `${name} question` }, paseo);
      assert.equal(result.kind, "error", name);
      assert.ok(
        result.kind === "error" && result.message.includes(`${path.join(directory, "pstack")}/skill-index.md`),
        JSON.stringify(result),
      );
    }
    assert.deepEqual(sent, []);
  });

  it("sends nothing for an empty command", async () => {
    writeConfig({ "paseo-pstack": { path: install("a") } });
    const { sent, paseo } = recordingPaseo();
    const result = await startPlugin({}).runSkill({ agentId: "agent-7", args: "  " }, paseo);
    assert.deepEqual(result, { kind: "error", message: "Usage: /paseo-pstack <skill> [args]" });
    assert.deepEqual(sent, []);
  });

  it("sends nothing when it finds no single installed folder", async () => {
    writeConfig({ other: { path: install("a", "other-plugin") } });
    const { sent, paseo } = recordingPaseo();
    const result = await startPlugin({}).runSkill({ agentId: "agent-7", args: "how x" }, paseo);
    assert.equal(result.kind, "error");
    assert.deepEqual(sent, []);
  });
});
