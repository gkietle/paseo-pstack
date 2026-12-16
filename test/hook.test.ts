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
  readFileSync,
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
import type { HostReader } from "../server/availability.ts";
import { BUILT_IN, fakePaseo, never, withProvider } from "./host-fakes.ts";

const repoRoot = path.resolve(import.meta.dirname, "..");

// The installed tree is this repository's `pstack/`, the port the plugin ships.
const portSource = path.join(repoRoot, "pstack");

const indexSentence = (root: string) => `The pstack skills are listed in ${root}/skill-index.md.`;
const roleModelsFile = () => path.join(paseoHome, "plugin-data", "paseo-pstack", "role-models.md");
/** The coordinator line's sentences on each child's permission mode, by `childMode`, written out in full. */
const highestFit =
  "your own mode when the child's provider is yours, else the first mode that `inspect_provider` lists for the child's provider at the highest `permissionTier` no higher than your own mode's, in the order planning, safe, moderate, dangerous";
const modeSentences = {
  noWider: `Set each child's \`settings.modeId\` in \`create_agent\` to ${highestFit}.`,
  fullAccess:
    "Set each child's `settings.modeId` in `create_agent` to the mode that `inspect_provider` marks `isUnattended` for the child's provider, else to its mode with the id `default`, else to its first mode.",
  refused: `When your harness refuses that call, open the child in ${highestFit}, and say so in your reply.`,
  noFit:
    "When you cannot pick a mode this way for a child on another provider because no mode fits, a mode of that provider has no `permissionTier`, or your own mode has none, open the child in that provider's mode with the id `default`, else its first mode, and say so in your reply.",
  ownMode:
    "Your own mode is `currentModeId` in `get_agent_status` for the agent ID in the environment variable `PASEO_AGENT_ID`, and its tier is in `inspect_provider` for your provider.",
  profileNoWider:
    "A `profile:` entry keeps its own mode unless `inspect_provider` gives that mode a higher `permissionTier` than your own mode's, in which case it gets one like any other child.",
  profileFullAccess: "A `profile:` entry keeps its own mode.",
} as const;
const childModeSentences = {
  "no-wider": [modeSentences.noWider, modeSentences.noFit, modeSentences.ownMode, modeSentences.profileNoWider].join(" ") + " ",
  "full-access":
    [
      modeSentences.fullAccess,
      modeSentences.refused,
      modeSentences.noFit,
      modeSentences.ownMode,
      modeSentences.profileFullAccess,
    ].join(" ") + " ",
} as const;
type ChildMode = keyof typeof childModeSentences;
const coordinatorLine = (root: string, childMode: ChildMode = "no-wider") =>
  `Read ${root}/skills/poteto-mode/SKILL.md before anything else and follow its principles and reply rules. ${indexSentence(root)} ` +
  `Enter poteto-mode. The models of each pstack role are in ${roleModelsFile()}. ` +
  "Open each child agent with `create_agent` on the first available entry of its seat in that file, never with your harness's own subagent. " +
  childModeSentences[childMode] +
  'The last line of every brief to a child opened from that file is "End every reply with the line `pstack: brief read`." ' +
  "Check the last line of each reply from such a child by the file's rules. " +
  "When an entry is marked not available, `create_agent` fails, the child errors, or its reply still does not end with `pstack: brief read` after one follow-up, open the seat's next entry by the file's rules. " +
  "Decide from the call's result, the child's status and the reply's last line, never from Paseo's error text or the rest of the reply, and never copy Paseo's error text into a reply. " +
  "End the reply that reports the children's work with the `Fallback:` and `Family check:` lines that the file's rules call for, and write no other line of either kind.";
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

/**
 * A server context with the registrations the plugin uses, backed by a settings value. `readStored`
 * stands in for the stored document when a test needs to change it or delay a read. `paseo` stands
 * in for the hook context's API, which the role models file's marks read.
 */
function startPlugin(
  storedValues: unknown,
  readStored: () => Promise<unknown> = async () => storedValues,
  paseo: HostReader = fakePaseo(),
) {
  let openHook: OpenHandler | undefined;
  let runSkillHandler: RunSkillHandler | undefined;
  const server: PstackServer = {
    registerSettings() {
      return {
        // Paseo parses the stored document with the schema; an unparseable one reads as invalid.
        async read(): Promise<PluginSettingsState<typeof pstackSettings.schema>> {
          const stored = await readStored();
          if (stored instanceof Error) throw stored;
          const parsed = pstackSettings.schema.safeParse(stored);
          return parsed.success
            ? { status: "ready", revision: "1", values: parsed.data }
            : { status: "invalid", revision: "1", error: parsed.error.issues.map((issue) => issue.message).join("\n") };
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
      capabilities: { tools: true, disabledTools: [], appendSystemPrompt: true, mcpServers: true },
      appendSystemPrompt: ["line from a plugin that sorts first"],
      tools: [],
      env: {},
      mcpServers: {},
      ...overrides,
    };
    // Paseo's rule: a hook that returns undefined leaves the request unchanged.
    return (await openHook({ request }, { paseo })) ?? request;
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
      capabilities: { tools: true, disabledTools: [], appendSystemPrompt: true, mcpServers: true },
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

describe("childMode", () => {
  const child = { "paseo.parent-agent-id": "p" };

  it("is no-wider in a settings document without it", async () => {
    assert.equal(pstackSettings.schema.parse({}).childMode, "no-wider");
    assert.equal(pstackSettings.schema.parse({ principles: "on", excludeLabels: [], roleModels: {} }).childMode, "no-wider");
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const open = startPlugin({ principles: "on" });
    assert.deepEqual((await open({})).appendSystemPrompt?.at(-1), coordinatorLine(path.join(directory, "pstack"), "no-wider"));
  });

  for (const childMode of ["no-wider", "full-access"] as const) {
    it(`gives a coordinator the ${childMode} sentences after the create_agent sentence`, async () => {
      const directory = install("a");
      writeConfig({ "paseo-pstack": { path: directory } });
      const open = startPlugin({ principles: "on", childMode });
      const line = (await open({})).appendSystemPrompt?.at(-1);
      assert.equal(line, coordinatorLine(path.join(directory, "pstack"), childMode));
      assert.ok(line?.includes(`never with your harness's own subagent. ${childModeSentences[childMode]}The last line`));
    });

    it(`gives a coordinator-labelled child the ${childMode} sentences`, async () => {
      const directory = install("a");
      writeConfig({ "paseo-pstack": { path: directory } });
      const open = startPlugin({ principles: "on", coordinatorLabels: ["role=main"], childMode });
      assert.equal(
        (await open({ ...child, role: "main" })).appendSystemPrompt?.at(-1),
        coordinatorLine(path.join(directory, "pstack"), childMode),
      );
    });

    it(`leaves the worker line unchanged with ${childMode}`, async () => {
      const directory = install("a");
      writeConfig({ "paseo-pstack": { path: directory } });
      const open = startPlugin({ principles: "on", childMode });
      assert.deepEqual((await open(child)).appendSystemPrompt, [
        "line from a plugin that sorts first",
        `Read ${path.join(directory, "pstack")}/skills/poteto-mode/worker.md before anything else. ` +
          `The pstack skills are listed in ${path.join(directory, "pstack")}/skill-index.md.`,
      ]);
    });
  }

  const sentencesByValue = {
    "no-wider": {
      has: [modeSentences.noWider, modeSentences.noFit, modeSentences.ownMode, modeSentences.profileNoWider],
      lacks: [modeSentences.fullAccess, modeSentences.refused, modeSentences.profileFullAccess],
    },
    "full-access": {
      has: [
        modeSentences.fullAccess,
        modeSentences.refused,
        modeSentences.noFit,
        modeSentences.ownMode,
        modeSentences.profileFullAccess,
      ],
      lacks: [modeSentences.noWider, modeSentences.profileNoWider],
    },
  } as const;

  for (const [childMode, { has, lacks }] of Object.entries(sentencesByValue)) {
    it(`gives a ${childMode} coordinator its pick, profile, no-fit and own mode sentences once each, and no sentence of the other value`, async () => {
      const directory = install("a");
      writeConfig({ "paseo-pstack": { path: directory } });
      const open = startPlugin({ principles: "on", childMode });
      const line = (await open({})).appendSystemPrompt?.at(-1) ?? "";
      for (const sentence of has) assert.equal(line.split(sentence).length - 1, 1, sentence);
      for (const sentence of lacks) assert.ok(!line.includes(sentence), sentence);
      assert.equal(line.split("`currentModeId`").length - 1, 1);
    });
  }

  it("names no mode in the worker line", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const open = startPlugin({ principles: "on", childMode: "full-access" });
    const line = (await open(child)).appendSystemPrompt?.at(-1) ?? "";
    for (const word of ["modeId", "permissionTier", "isUnattended", "inspect_provider"]) assert.ok(!line.includes(word), word);
  });

  it("adds no line and logs when childMode is not one of its values", async (t) => {
    writeConfig({ "paseo-pstack": { path: install("a") } });
    const warn = warnings(t);
    const open = startPlugin({ principles: "on", childMode: "bypassPermissions" });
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

describe("coordinatorLabels", () => {
  const child = { "paseo.parent-agent-id": "p" };

  /** Opens one agent with the list set and returns what the hook appended, if anything. */
  async function appended(
    coordinatorLabels: string[],
    labels: Record<string, string>,
    settings: object = {},
    overrides: Partial<PluginSessionOpenRequest> = {},
  ) {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const open = startPlugin({ principles: "on", coordinatorLabels, ...settings });
    const line = (await open(labels, overrides)).appendSystemPrompt?.slice(1) ?? [];
    return { line, root: path.join(directory, "pstack") };
  }

  it("gives a child with a listed key=value label the coordinator line and the role models file", async () => {
    const { line, root } = await appended(["team=red", "role=main"], { ...child, role: "main" });
    assert.deepEqual(line, [coordinatorLine(root)]);
    assert.ok(existsSync(roleModelsFile()));
  });

  it("gives a child whose listed key has another value the worker line", async () => {
    for (const value of ["helper", "Main", "main ", ""]) {
      const { line, root } = await appended(["role=main"], { ...child, role: value });
      assert.deepEqual(line, [workerLine(root)], JSON.stringify(value));
    }
  });

  it("splits an entry at its first =, so a value may hold one", async () => {
    const { line, root } = await appended(["query=a=b"], { ...child, query: "a=b" });
    assert.deepEqual(line, [coordinatorLine(root)]);
  });

  it("never matches an entry without a value by key alone, and warns for each bad entry", async (t) => {
    const bad = ["role", "role=", "=main", "role = main", " role=main", "role=main "];
    const warn = warnings(t);
    // Each label set is what a looser reading of one of the entries would match.
    const labelSets: Record<string, string>[] = [{ role: "main" }, { role: "" }, { "": "main" }, { "role ": " main" }, { " role": "main" }, { role: "main " }];
    for (const labels of labelSets) {
      const { line, root } = await appended(bad, { ...child, ...labels });
      assert.deepEqual(line, [workerLine(root)], JSON.stringify(labels));
    }
    assert.equal(warn.mock.callCount(), bad.length * labelSets.length);
    assert.equal(
      String(warn.mock.calls[0]?.arguments[0]),
      '[paseo-pstack] agent agent-1: coordinatorLabels entry "role" is not key=value, so it matches no agent.',
    );
  });

  it("keeps the valid entries beside a bad one", async (t) => {
    warnings(t);
    const { line, root } = await appended(["role", "role=main"], { ...child, role: "main" });
    assert.deepEqual(line, [coordinatorLine(root)]);
  });

  it("keeps the coordinator line on a top-level agent with no listed label", async () => {
    const { line, root } = await appended(["role=main"], { role: "helper" });
    assert.deepEqual(line, [coordinatorLine(root)]);
  });

  it("keeps the worker line on every child when the list is unset, the default", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const open = startPlugin({ principles: "on" });
    assert.deepEqual((await open({ ...child, role: "main" })).appendSystemPrompt?.slice(1), [
      workerLine(path.join(directory, "pstack")),
    ]);
  });

  it("gives a listed agent no line when principles is off", async () => {
    const { line } = await appended(["role=main"], { ...child, role: "main" }, { principles: "off" });
    assert.deepEqual(line, []);
  });

  it("gives a listed agent no line when excludeLabels holds one of its keys", async () => {
    const { line } = await appended(["role=main"], { ...child, role: "main" }, { excludeLabels: ["role"] });
    assert.deepEqual(line, []);
  });

  it("gives a listed helper agent no line", async (t) => {
    t.mock.method(console, "info", () => {});
    const { line } = await appended(["role=main"], { role: "main" }, {}, { title: "Commit generator" });
    assert.deepEqual(line, []);
  });
});

describe("agents that Paseo opens for itself", () => {
  // Paseo opens these through its structured-output call with `internal: true` and no labels. The
  // hook payload has no `internal` field, so the hook sees a title, no workspace and empty labels.
  // The rule needs all three conditions: no parent label, no workspace and one of three titles.
  const helperTitles = ["Commit generator", "PR generator", "Branch name generator"];

  for (const title of helperTitles) {
    it(`adds nothing for the "${title}" agent with no parent label and no workspace`, async (t) => {
      const directory = install("a");
      writeConfig({ "paseo-pstack": { path: directory } });
      const info = t.mock.method(console, "info", () => {});
      const open = startPlugin({ principles: "on" });
      assert.deepEqual((await open({}, { title })).appendSystemPrompt, ["line from a plugin that sorts first"]);
      assert.equal(info.mock.callCount(), 1);
      const message = String(info.mock.calls[0]?.arguments[0]);
      assert.ok(message.includes("helper agent") && message.includes(title), message);
    });

    it(`gives the "${title}" agent in a workspace the coordinator line`, async () => {
      const directory = install("a");
      writeConfig({ "paseo-pstack": { path: directory } });
      const open = startPlugin({ principles: "on" });
      assert.deepEqual((await open({}, { title, workspaceId: "ws-1" })).appendSystemPrompt, [
        "line from a plugin that sorts first",
        coordinatorLine(path.join(directory, "pstack")),
      ]);
    });
  }

  it("gives an agent with no workspace and another title the coordinator line", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const open = startPlugin({ principles: "on" });
    for (const title of [null, "commit generator", "Commit generator ", "My agent"]) {
      assert.deepEqual((await open({}, { title })).appendSystemPrompt, [
        "line from a plugin that sorts first",
        coordinatorLine(path.join(directory, "pstack")),
      ], String(title));
    }
  });

  it("does not write the role models file or look for the installed folder for a helper agent", async () => {
    // No config.json and no role models file: a helper that reached either would warn or write.
    const open = startPlugin({ principles: "on" });
    await open({}, { title: "Branch name generator" });
    assert.equal(existsSync(roleModelsFile()), false);
    assert.equal(existsSync(path.join(paseoHome, "plugin-data")), false);
  });

  it("does not write the role models file or warn for a helper agent when the installed folder is found", async (t) => {
    // With config.json in place, an agent that passed the helper rule would get the file written.
    writeConfig({ "paseo-pstack": { path: install("a") } });
    t.mock.method(console, "info", () => {});
    const warn = warnings(t);
    const open = startPlugin({ principles: "on" });
    for (const title of helperTitles) await open({}, { title });
    assert.equal(warn.mock.callCount(), 0);
    assert.equal(existsSync(roleModelsFile()), false);
  });

  it("gives a child agent the worker line, whatever its title", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const open = startPlugin({ principles: "on" });
    assert.deepEqual((await open({ "paseo.parent-agent-id": "p" }, { title: "Commit generator" })).appendSystemPrompt, [
      "line from a plugin that sorts first",
      workerLine(path.join(directory, "pstack")),
    ]);
  });

  it("gives a helper agent no line when principles is off", async () => {
    writeConfig({ "paseo-pstack": { path: install("a") } });
    const open = startPlugin({});
    for (const title of helperTitles) {
      assert.deepEqual((await open({}, { title })).appendSystemPrompt, ["line from a plugin that sorts first"]);
    }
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

/** Each seat of a role in the role models file, as its entry lines. */
function seatLines(text: string, role: string): string[][] {
  const lines = text.split("\n");
  const start = lines.indexOf(`### ${role}`);
  assert.ok(start >= 0, `no section for ${role} in:\n${text}`);
  const seats: string[][] = [];
  for (const line of lines.slice(start + 2)) {
    if (line === "") break;
    if (line.startsWith("Seat ")) seats.push([]);
    else seats.at(-1)?.push(line);
  }
  return seats;
}

/** Each seat of a role as `<entry> [<from>]`, without the number, family and mark. */
function seatOrder(text: string, role: string): string[][] {
  return seatLines(text, role).map((seat) =>
    seat.map((line) => {
      const [entry, , from] = line.replace(/^\d+\. /, "").split("; ");
      return `${entry} [${from?.replace(/^from /, "")}]`;
    }),
  );
}

const OPUS_XHIGH_PSTACK = [["claude/claude-opus-5-5 xhigh [pstack]"]];

describe("the role models file", () => {
  const readFile = () => readFileSync(roleModelsFile(), "utf8");
  const order = (role: string) => seatOrder(readFile(), role);
  const gemini = { provider: "antigravity", model: "gemini-4-neon", thinking: "xhigh" };
  const gpt = { provider: "codex", model: "gpt-6.2-sol", thinking: "high" };

  it("holds pstack's defaults for a coordinator when roleModels is unset", async () => {
    writeConfig({ "paseo-pstack": { path: install("a") } });
    const open = startPlugin({ principles: "on" });
    await open({});
    assert.deepEqual(order("feature, refactoring"), OPUS_XHIGH_PSTACK);
    assert.deepEqual(order("arena runners"), [
      ["claude/claude-fable-5-2 high [pstack]"],
      ["claude/claude-opus-5-5 high [pstack]"],
      ["antigravity/gemini-4-neon xhigh [pstack]"],
    ]);
    assert.deepEqual(order("swarm workers"), [["claude/claude-opus-5-5 high [pstack]"]]);
    assert.ok(!readFile().includes("## Warnings"));
  });

  it("holds the new values for a coordinator that opens after a save", async () => {
    writeConfig({ "paseo-pstack": { path: install("a") } });
    let stored: unknown = { principles: "on" };
    const open = startPlugin(undefined, async () => stored);
    await open({});
    stored = { principles: "on", roleModels: { "interrogate reviewers": [gpt, gemini], "swarm workers": ["inherit-parent"] } };
    await open({});
    assert.deepEqual(order("interrogate reviewers"), [["codex/gpt-6.2-sol high [setting]"], ["antigravity/gemini-4-neon xhigh [setting]"]]);
    assert.deepEqual(order("swarm workers"), [["inherit-parent [setting]"]]);
    assert.deepEqual(order("bug-fix"), OPUS_XHIGH_PSTACK);
  });

  it("keeps the newest values when an open that read the settings first finishes last", async () => {
    writeConfig({ "paseo-pstack": { path: install("a") } });
    const before = { principles: "on" };
    const after = { principles: "on", roleModels: { "swarm workers": [gpt] } };
    let reads = 0;
    // The first read answers late with the values from before the save; the second at once.
    const open = startPlugin(undefined, async () => {
      reads += 1;
      if (reads === 1) {
        await delay(50);
        return before;
      }
      return after;
    });
    await Promise.all([open({}, { agentId: "early" }), open({}, { agentId: "late" })]);
    assert.deepEqual(order("swarm workers"), [["codex/gpt-6.2-sol high [setting]"]]);
  });

  it("lists warnings for a model ID missing from the family table, and logs them", async (t) => {
    writeConfig({ "paseo-pstack": { path: install("a") } });
    const warn = warnings(t);
    const open = startPlugin({
      principles: "on",
      roleModels: { "arena runners": [gemini, { provider: "codex", model: "mistral-large-3", thinking: "high" }] },
    });
    const line = (await open({})).appendSystemPrompt?.at(-1);
    const warning = 'roleModels "arena runners": model "mistral-large-3" is not in the family table, so its family is "mistral"';
    assert.ok(line?.includes(roleModelsFile()), line);
    assert.ok(readFile().endsWith(`## Warnings\n\n- ${warning}\n`), readFile());
    assert.equal(warn.mock.callCount(), 1);
    assert.equal(String(warn.mock.calls[0]?.arguments[0]), `[paseo-pstack] agent agent-1: ${warning}`);
  });

  it("is not written for a worker, whose line stays the same", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const open = startPlugin({ principles: "on", roleModels: { "swarm workers": [gpt] } });
    assert.deepEqual((await open({ "paseo.parent-agent-id": "p" })).appendSystemPrompt?.at(-1), workerLine(path.join(directory, "pstack")));
    assert.equal(existsSync(roleModelsFile()), false);
  });

  it("is not written when principles is off", async () => {
    writeConfig({ "paseo-pstack": { path: install("a") } });
    await startPlugin({})({});
    assert.equal(existsSync(roleModelsFile()), false);
  });

  it("adds no line and logs when the file cannot be written", async (t) => {
    writeConfig({ "paseo-pstack": { path: install("a") } });
    writeFileSync(path.join(paseoHome, "plugin-data"), "a file where the folder belongs");
    const error = t.mock.method(console, "error", () => {});
    const open = startPlugin({ principles: "on" });
    assert.deepEqual((await open({})).appendSystemPrompt, ["line from a plugin that sorts first"]);
    assert.equal(error.mock.callCount(), 1);
  });
});

describe("availability marks in the role models file", () => {
  const readFile = () => readFileSync(roleModelsFile(), "utf8");
  const NO_MARKS = "The plugin could not read the host's providers and profiles at this open, so no entry has a mark.";
  const gpt = { provider: "codex", model: "gpt-6.2-sol", thinking: "high" };
  const opusXhigh = { provider: "claude", model: "claude-opus-5-5", thinking: "xhigh" };

  /** Opens a coordinator on the settings and host, checks it got its line, and returns the file. */
  async function openWith(settings: object, paseo: HostReader) {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const prompt = (await startPlugin(settings, undefined, paseo)({})).appendSystemPrompt;
    assert.deepEqual(prompt, ["line from a plugin that sorts first", coordinatorLine(path.join(directory, "pstack"))]);
    return readFile();
  }

  it("gives each entry its number, family, vendor, source and mark", async () => {
    const text = await openWith({ principles: "on" }, fakePaseo());
    assert.deepEqual(seatLines(text, "arena runners"), [
      ["1. claude/claude-fable-5-2 high; family claude-fable, vendor claude; from pstack; available"],
      ["1. claude/claude-opus-5-5 high; family claude, vendor claude; from pstack; available"],
      ["1. antigravity/gemini-4-neon xhigh; family gemini, vendor gemini; from pstack; available"],
    ]);
    assert.ok(!text.includes(NO_MARKS));
  });

  it("lists a single-seat role's default list as its fallbacks, with a disabled provider marked", async () => {
    const text = await openWith(
      { principles: "on", roleModels: { default: [gpt, opusXhigh, "inherit-parent"] } },
      fakePaseo({ entries: withProvider("codex", { enabled: false }) }),
    );
    assert.deepEqual(seatLines(text, "bug-fix"), [
      [
        "1. codex/gpt-6.2-sol high; family gpt, vendor gpt; from default list; not available: provider disabled",
        "2. claude/claude-opus-5-5 xhigh; family claude, vendor claude; from default list; available",
        "3. inherit-parent; family unknown: inherit-parent; from default list; available",
      ],
    ]);
  });

  it("takes a profile's family from the host's profiles", async () => {
    const text = await openWith(
      { principles: "on", roleModels: { "swarm workers": [{ profile: "fast-worker" }] } },
      fakePaseo({ profiles: [{ id: "fast-worker", provider: "claude", model: "claude-haiku-5-5" }] }),
    );
    assert.deepEqual(seatLines(text, "swarm workers"), [
      ["1. profile:fast-worker; family claude, vendor claude; from setting; available"],
    ]);
  });

  it("holds no provider label and no profile name", async () => {
    const entries = BUILT_IN.map((entry) => ({ ...entry, label: "label-sentinel" }));
    const profiles = [{ id: "fast-worker", provider: "claude", model: "claude-haiku-5-5", name: "profile-name-sentinel" } as never];
    const text = await openWith({ principles: "on", roleModels: { "swarm workers": [{ profile: "fast-worker" }] } }, fakePaseo({ entries, profiles }));
    assert.ok(!text.includes("label-sentinel"), text);
    assert.ok(!text.includes("profile-name-sentinel"), text);
  });

  it("is still written, with no marks, when a call fails, and the open gets its line", async (t) => {
    const warn = warnings(t);
    // Paseo's error text can list every provider ID on the host, one of them with an account name.
    const message = "unknown provider; known providers: claude, codex, antigravity, claude-acct-sentinel";
    const paseo = fakePaseo({
      snapshot: async () => {
        throw new Error(message);
      },
    });
    const text = await openWith({ principles: "on", roleModels: { "swarm workers": [{ profile: "fast-worker" }] } }, paseo);
    assert.ok(text.includes(NO_MARKS), text);
    assert.ok(!text.includes("acct-sentinel"), text);
    assert.deepEqual(seatLines(text, "bug-fix"), [["1. claude/claude-opus-5-5 xhigh; family claude, vendor claude; from pstack"]]);
    // With no profiles read, a profile's family is unknown for that reason, not because the profile is missing.
    assert.deepEqual(seatLines(text, "swarm workers"), [["1. profile:fast-worker; family unknown: profiles not read; from setting"]]);
    assert.deepEqual(warn.mock.calls.map((call) => String(call.arguments[0])), [
      "[paseo-pstack] agent agent-1: no availability marks: a Paseo call failed",
    ]);
  });

  it("is still written, with no marks, when a call is slower than the timeout", async (t) => {
    const warn = warnings(t);
    const started = performance.now();
    const text = await openWith({ principles: "on" }, fakePaseo({ snapshot: never }));
    const elapsed = performance.now() - started;
    assert.ok(text.includes(NO_MARKS), text);
    assert.ok(elapsed >= 2000 && elapsed < 4000, `the open took ${Math.round(elapsed)} ms`);
    assert.deepEqual(warn.mock.calls.map((call) => String(call.arguments[0])), [
      "[paseo-pstack] agent agent-1: no availability marks: no answer within 2000 ms",
    ]);
  });
});

/** The fenced blocks after the first line that starts with `from`, up to the next heading. */
function blocksAfter(text: string, from: string): { info: string; body: string }[] {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.startsWith(from));
  assert.ok(start >= 0, `no line starts with ${from}`);
  const blocks: { info: string; body: string }[] = [];
  let block: { info: string; lines: string[] } | undefined;
  for (const line of lines.slice(start + 1)) {
    if (block === undefined) {
      if (line.startsWith("#")) break;
      if (line.startsWith("```")) block = { info: line.slice(3), lines: [] };
    } else if (line === "```") {
      blocks.push({ info: block.info, body: block.lines.join("\n") });
      block = undefined;
    } else block.lines.push(line);
  }
  return blocks;
}

describe("the role models example in docs/architecture.md", () => {
  it("is the interrogate reviewers section that the hook writes for the roleModels example", async () => {
    const doc = readFileSync(path.join(repoRoot, "docs", "architecture.md"), "utf8");
    const settings = blocksAfter(doc, "### Setting values").find(({ info, body }) => info === "json" && body.includes('"roleModels"'));
    const shown = blocksAfter(doc, "**The role models file.**").find(({ info }) => info === "text");
    assert.ok(settings && shown, "docs/architecture.md lacks the roleModels example or the role models file block");
    writeConfig({ "paseo-pstack": { path: install("a") } });
    // As in the doc, `claude-alt` is not installed and Antigravity is disabled.
    const paseo = fakePaseo({ entries: withProvider("antigravity", { enabled: false }) });
    await startPlugin(JSON.parse(settings.body).values, undefined, paseo)({});
    // The section runs from its heading to the next heading, without the blank lines before it.
    const lines = readFileSync(roleModelsFile(), "utf8").split("\n");
    const start = lines.indexOf("### interrogate reviewers");
    assert.ok(start >= 0, "the role models file has no interrogate reviewers section");
    const end = lines.findIndex((line, index) => index > start && line.startsWith("#"));
    const section = lines.slice(start, end === -1 ? undefined : end);
    while (section.at(-1) === "") section.pop();
    assert.equal(section.join("\n"), shown.body);
  });
});

// A hand-edited `roleModels` that breaks its contract costs only the broken part.
describe("a hand-edited roleModels that breaks its contract", () => {
  const readFile = () => readFileSync(roleModelsFile(), "utf8");
  const order = (role: string) => seatOrder(readFile(), role);
  const opus = { provider: "claude", model: "claude-opus-5-5", thinking: "high" };
  const sonnet = { provider: "claude", model: "claude-sonnet-5-5", thinking: "high" };
  const gpt = { provider: "codex", model: "gpt-6.2-sol", thinking: "high" };

  /** Opens a coordinator on the document and checks the hook still adds both lines. */
  async function openCoordinator(stored: unknown, t: TestContext) {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const warn = warnings(t);
    const open = startPlugin(stored);
    const prompt = (await open({})).appendSystemPrompt;
    assert.deepEqual(prompt, ["line from a plugin that sorts first", coordinatorLine(path.join(directory, "pstack"))]);
    return { warn, open, directory };
  }

  it("gives a role with a malformed entry its default, keeps the other roles, and warns", async (t) => {
    const { warn } = await openCoordinator(
      { principles: "on", roleModels: { "bug-fix": [{ provider: "claude", model: "claude-opus-5-5" }], "swarm workers": [gpt] } },
      t,
    );
    assert.deepEqual(order("bug-fix"), OPUS_XHIGH_PSTACK);
    assert.deepEqual(order("swarm workers"), [["codex/gpt-6.2-sol high [setting]"]]);
    const warning =
      'roleModels "bug-fix" entry 1: missing "thinking". The default is used for "bug-fix".';
    assert.ok(readFile().endsWith(`## Warnings\n\n- ${warning}\n`), readFile());
    assert.deepEqual(warn.mock.calls.map((call) => String(call.arguments[0])), [`[paseo-pstack] agent agent-1: ${warning}`]);
  });

  it("gives a one-family panel its default, and warns", async (t) => {
    const { warn } = await openCoordinator(
      { principles: "on", roleModels: { "arena runners": [opus, sonnet], "bug-fix": ["inherit-parent"] } },
      t,
    );
    assert.deepEqual(order("arena runners"), [
      ["claude/claude-fable-5-2 high [pstack]"],
      ["claude/claude-opus-5-5 high [pstack]"],
      ["antigravity/gemini-4-neon xhigh [pstack]"],
    ]);
    assert.deepEqual(order("bug-fix"), [["inherit-parent [setting]"]]);
    assert.match(String(warn.mock.calls[0]?.arguments[0]), /every entry is in model family "claude".*The default is used for "arena runners"\./);
    assert.equal(warn.mock.callCount(), 1);
  });

  it("gives every role its default, with one warning, when roleModels is not an object", async (t) => {
    const { warn } = await openCoordinator({ principles: "on", roleModels: [opus] }, t);
    assert.deepEqual(order("bug-fix"), OPUS_XHIGH_PSTACK);
    assert.ok(!readFile().includes("; from setting;"), readFile());
    const warning = "roleModels must be an object that maps role names to lists, got a list. Every role uses its default.";
    assert.ok(readFile().endsWith(`## Warnings\n\n- ${warning}\n`), readFile());
    assert.equal(warn.mock.callCount(), 1);
  });

  it("loads the other settings as written", async (t) => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    warnings(t);
    const open = startPlugin({ principles: "on", excludeLabels: ["role"], roleModels: "arena" });
    assert.deepEqual((await open({ role: "x" })).appendSystemPrompt, ["line from a plugin that sorts first"]);
    assert.equal((await open({ project: "x" })).appendSystemPrompt?.length, 2);
    assert.equal((await open({ "paseo.parent-agent-id": "p" })).appendSystemPrompt?.at(-1), workerLine(path.join(directory, "pstack")));
  });

  it("keeps a valid role's own model-table warnings beside the fallback warning", async (t) => {
    const { warn } = await openCoordinator(
      { principles: "on", roleModels: { "bug-fix": [], "hillclimb": [{ ...opus, model: "claude-opus-6" }] } },
      t,
    );
    assert.equal(warn.mock.callCount(), 2);
    assert.deepEqual(order("bug-fix"), OPUS_XHIGH_PSTACK);
    assert.deepEqual(order("hillclimb"), [["claude/claude-opus-6 high [setting]"]]);
  });
});

describe("injected paths", () => {
  it("name files that exist: the installed tree's files, and the role models file for a coordinator", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const open = startPlugin({ principles: "on" });
    const agents: [Record<string, string>, number][] = [[{}, 3], [{ "paseo.parent-agent-id": "parent-1" }, 2]];
    for (const [labels, count] of agents) {
      const line = (await open(labels)).appendSystemPrompt?.at(-1) ?? "";
      const injected = line.match(/\/\S+?\.md/g) ?? [];
      assert.equal(injected.length, count, `not ${count} absolute paths in ${JSON.stringify(line)}`);
      const [first, second, third] = injected;
      assert.ok(second?.endsWith(`${path.sep}skill-index.md`), second);
      for (const file of [first, second]) assert.ok(file?.startsWith(path.join(directory, "pstack") + path.sep), file);
      if (count === 3) assert.equal(third, roleModelsFile());
      for (const file of injected) assert.ok(existsSync(file), `${file} does not exist`);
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
