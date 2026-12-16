import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { PluginSettingsState } from "@getpaseo/plugin/server";
import { createPlugin, type ApplyPaseo, type OwnedSkills, type PstackServer } from "../index.server.ts";
import type { ApplySettingsResult } from "../shared/apply-settings.ts";
import { pstackSettings } from "../shared/settings.ts";
import type { StoredProfile } from "../server/profiles.ts";
import { installFrom, ownedSkills } from "../server/install/run.ts";
import { BUILT_IN, fakePaseo, never, withProvider, type SnapshotEntry } from "./host-fakes.ts";
import { actions, build, COMMIT, writeFiles } from "./install-fixtures.ts";

const repoRoot = path.resolve(import.meta.dirname, "..");

type ApplyHandler = (input: Record<string, never>, context: { paseo: ApplyPaseo }) => Promise<ApplySettingsResult>;
type Mode = { id: string; label: string; colorTier?: string; isUnattended?: boolean };

/** Claude Code's modes as Paseo 0.21.3 lists them. */
const CLAUDE_MODES: readonly Mode[] = [
  { id: "plan", label: "Plan Mode", colorTier: "planning" },
  { id: "default", label: "Always Ask", colorTier: "safe" },
  { id: "acceptEdits", label: "Accept File Edits", colorTier: "moderate" },
  { id: "auto", label: "Auto mode", colorTier: "moderate" },
  { id: "bypassPermissions", label: "Bypass", colorTier: "dangerous", isUnattended: true },
];

/**
 * A stand-in for the RPC context's `paseo`, with `config.json` held in memory. `patch` replaces the
 * whole profile list and keeps the other keys, as the daemon does. `patches` records each patch sent.
 */
function fakeDaemon({
  profiles = [],
  entries = BUILT_IN,
  snapshot,
  listModes = async () => ({ modes: CLAUDE_MODES }),
  get,
  patch,
}: {
  profiles?: readonly StoredProfile[];
  entries?: readonly SnapshotEntry[];
  snapshot?: ApplyPaseo["providers"]["snapshot"];
  listModes?: ApplyPaseo["providers"]["listModes"];
  get?: () => Promise<void>;
  patch?: () => Promise<void>;
} = {}) {
  const config = { agentProfiles: structuredClone([...profiles]), theme: { other: "key" } };
  const patches: unknown[] = [];
  const host = fakePaseo({ entries, ...(snapshot ? { snapshot } : {}) });
  const paseo: ApplyPaseo = {
    providers: { ...host.providers, listModes },
    config: {
      get: async () => {
        await get?.();
        return { config: structuredClone(config) };
      },
      patch: async (change) => {
        await patch?.();
        patches.push(structuredClone(change));
        config.agentProfiles = structuredClone(change.agentProfiles);
        return { config };
      },
    },
  };
  return { paseo, config, patches };
}

/** Both skills that the profiles read, as an install leaves them. */
const INSTALLED: OwnedSkills = async () => new Set(["pstack", "poteto-mode", "arena"]);

/**
 * A server context with the registrations the plugin uses, backed by a settings value. `readStored`
 * stands in for the stored document when a test needs to change it or delay a read. `ownedSkills`
 * stands in for the installer's record of the skill folders it installed.
 */
function startPlugin(
  storedValues: unknown,
  readStored: () => Promise<unknown> = async () => storedValues,
  paseo: ApplyPaseo = fakeDaemon().paseo,
  ownedSkills: OwnedSkills = INSTALLED,
) {
  let applyHandler: ApplyHandler | undefined;
  const server: PstackServer = {
    registerSettings() {
      return {
        // Paseo parses the stored document with the schema; an unparseable one reads as invalid.
        async read(): Promise<PluginSettingsState<typeof pstackSettings.schema>> {
          const stored = await readStored();
          const parsed = pstackSettings.schema.safeParse(stored);
          return parsed.success
            ? { status: "ready", revision: "1", values: parsed.data }
            : { status: "invalid", revision: "1", error: parsed.error.issues.map((issue) => issue.message).join("\n") };
        },
      };
    },
    addHook: () => () => {},
    handle(contract: { name: string }, handler: unknown) {
      if (contract.name === "apply-settings") applyHandler = handler as ApplyHandler;
    },
  };
  createPlugin({
    ownedSkills,
    build: async () => ({ kind: "error", message: "no build in these tests" }),
    upstream: async () => {
      throw new Error("no upstream in these tests");
    },
  })(server);
  /** Calls the plugin's apply-settings RPC the way the settings screen does after a save. */
  return async (): Promise<ApplySettingsResult> => {
    assert.ok(applyHandler, "the plugin registered no apply-settings handler");
    return applyHandler({}, { paseo });
  };
}

let scratch: string;
let paseoHome: string;
let home: string;
const savedEnv = { PASEO_HOME: process.env.PASEO_HOME, HOME: process.env.HOME };
const roleModelsFile = () => path.join(paseoHome, "plugin-data", "paseo-pstack", "role-models.md");
const readFile = () => readFileSync(roleModelsFile(), "utf8");

function warnings(t: TestContext) {
  return t.mock.method(console, "warn", () => {});
}

beforeEach(() => {
  scratch = mkdtempSync(path.join(tmpdir(), "paseo-pstack-test-"));
  paseoHome = path.join(scratch, "paseo-home");
  home = path.join(scratch, "home");
  mkdirSync(paseoHome);
  mkdirSync(home);
  process.env.PASEO_HOME = paseoHome;
  process.env.HOME = home;
});

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(scratch, { recursive: true, force: true });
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
const order = (role: string) => seatOrder(readFile(), role);
const gemini = { provider: "antigravity", model: "gemini-4-neon", thinking: "xhigh" };
const gpt = { provider: "codex", model: "gpt-6.2-sol", thinking: "high" };

describe("the role models file", () => {
  it("holds pstack's defaults when roleModels is unset", async () => {
    const result = await startPlugin({})();
    assert.deepEqual(result.roleModelsFile, { kind: "written", path: roleModelsFile(), noMarks: null });
    assert.deepEqual(order("feature, refactoring"), OPUS_XHIGH_PSTACK);
    assert.deepEqual(order("arena runners"), [
      ["claude/claude-fable-5-2 high [pstack]"],
      ["claude/claude-opus-5-5 high [pstack]"],
      ["antigravity/gemini-4-neon xhigh [pstack]"],
    ]);
    assert.deepEqual(order("swarm workers"), [["claude/claude-opus-5-5 high [pstack]"]]);
    assert.ok(!readFile().includes("## Warnings"));
  });

  it("is not written until the settings page calls apply-settings", () => {
    startPlugin({ roleModels: { "swarm workers": [gpt] } });
    assert.equal(existsSync(roleModelsFile()), false);
  });

  it("holds the new values after a save", async () => {
    let stored: unknown = {};
    const apply = startPlugin(undefined, async () => stored);
    await apply();
    stored = { roleModels: { "interrogate reviewers": [gpt, gemini], "swarm workers": ["inherit-parent"] } };
    await apply();
    assert.deepEqual(order("interrogate reviewers"), [["codex/gpt-6.2-sol high [setting]"], ["antigravity/gemini-4-neon xhigh [setting]"]]);
    assert.deepEqual(order("swarm workers"), [["inherit-parent [setting]"]]);
    assert.deepEqual(order("bug-fix"), OPUS_XHIGH_PSTACK);
  });

  it("runs two overlapping calls one at a time, so the file and the profiles end at the last settings", async () => {
    const mine: StoredProfile = { id: "mine", name: "Mine", provider: "codex", model: "gpt-6.2-sol" };
    // Every config read waits a turn, so two calls that ran at once would both read the list before either patch.
    const daemon = fakeDaemon({ profiles: [mine], get: () => delay(5) });
    const before = {};
    const after = { roleModels: { "swarm workers": [gpt] } };
    let reads = 0;
    // The first read answers late with the values from before the save; the second at once.
    const apply = startPlugin(
      undefined,
      async () => {
        reads += 1;
        if (reads === 1) {
          await delay(50);
          return before;
        }
        return after;
      },
      daemon.paseo,
    );
    const [first, second] = await Promise.all([apply(), apply()]);
    assert.deepEqual(order("swarm workers"), [["codex/gpt-6.2-sol high [setting]"]]);
    assert.deepEqual(daemon.config.agentProfiles, [mine, potetoAgent(), commentSicko()]);
    // The second call saw the first call's profiles, so it wrote none of its own.
    assert.equal(daemon.patches.length, 1);
    assert.deepEqual(first.profiles.map((profile) => profile.kind === "written" && profile.changed), [true, true]);
    assert.deepEqual(second.profiles.map((profile) => profile.kind === "written" && profile.changed), [false, false]);
  });

  it("lists warnings for a model ID missing from the family table, and logs them", async (t) => {
    const warn = warnings(t);
    const apply = startPlugin({
      roleModels: { "arena runners": [gemini, { provider: "codex", model: "mistral-large-3", thinking: "high" }] },
    });
    assert.equal((await apply()).roleModelsFile.kind, "written");
    const warning = 'roleModels "arena runners": model "mistral-large-3" is not in the family table, so its family is "mistral"';
    assert.ok(readFile().endsWith(`## Warnings\n\n- ${warning}\n`), readFile());
    assert.equal(warn.mock.callCount(), 1);
    assert.equal(String(warn.mock.calls[0]?.arguments[0]), `[paseo-pstack] ${warning}`);
  });

  it("reports and logs a file it cannot write, and still writes the profiles", async (t) => {
    writeFileSync(path.join(paseoHome, "plugin-data"), "a file where the folder belongs");
    const error = t.mock.method(console, "error", () => {});
    const daemon = fakeDaemon();
    const result = await startPlugin({}, undefined, daemon.paseo)();
    assert.equal(result.roleModelsFile.kind, "error");
    assert.equal(error.mock.callCount(), 1);
    assert.deepEqual(daemon.config.agentProfiles, [potetoAgent(), commentSicko()]);
  });

  it("reports invalid saved settings, and still writes the profiles with the narrower childMode", async (t) => {
    t.mock.method(console, "error", () => {});
    const daemon = fakeDaemon();
    const result = await startPlugin({ childMode: "bypassPermissions" }, undefined, daemon.paseo)();
    assert.equal(result.roleModelsFile.kind, "error");
    assert.ok(result.roleModelsFile.kind === "error" && result.roleModelsFile.message.startsWith("The saved settings are invalid: "));
    assert.equal(existsSync(roleModelsFile()), false);
    assert.deepEqual(daemon.config.agentProfiles, [potetoAgent(), commentSicko()]);
  });
});

describe("availability marks in the role models file", () => {
  const NO_MARKS = "The plugin could not read the host's providers and profiles when it wrote this file, so no entry has a mark.";
  const opusXhigh = { provider: "claude", model: "claude-opus-5-5", thinking: "xhigh" };

  /** Applies the settings on the host, checks the file was written, and returns it. */
  async function applyWith(settings: object, paseo: ApplyPaseo) {
    const result = await startPlugin(settings, undefined, paseo)();
    assert.equal(result.roleModelsFile.kind, "written");
    return readFile();
  }

  it("gives each entry its number, family, vendor, source and mark", async () => {
    const text = await applyWith({}, fakeDaemon().paseo);
    assert.deepEqual(seatLines(text, "arena runners"), [
      ["1. claude/claude-fable-5-2 high; family claude-fable, vendor claude; from pstack; available"],
      ["1. claude/claude-opus-5-5 high; family claude, vendor claude; from pstack; available"],
      ["1. antigravity/gemini-4-neon xhigh; family gemini, vendor gemini; from pstack; available"],
    ]);
    assert.ok(!text.includes(NO_MARKS));
  });

  it("lists a single-seat role's default list as its fallbacks, with a disabled provider marked", async () => {
    const text = await applyWith(
      { roleModels: { default: [gpt, opusXhigh, "inherit-parent"] } },
      fakeDaemon({ entries: withProvider("codex", { enabled: false }) }).paseo,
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
    const text = await applyWith(
      { roleModels: { "swarm workers": [{ profile: "fast-worker" }] } },
      fakeDaemon({ profiles: [{ id: "fast-worker", name: "Fast worker", provider: "claude", model: "claude-haiku-5-5" }] }).paseo,
    );
    assert.deepEqual(seatLines(text, "swarm workers"), [
      ["1. profile:fast-worker; family claude, vendor claude; from setting; available"],
    ]);
  });

  it("marks a profile that this call writes as available", async () => {
    const text = await applyWith({ roleModels: { "swarm workers": [{ profile: "poteto-agent" }] } }, fakeDaemon().paseo);
    assert.deepEqual(seatLines(text, "swarm workers"), [
      ["1. profile:poteto-agent; family claude, vendor claude; from setting; available"],
    ]);
  });

  it("holds no provider label and no profile name", async () => {
    const entries = BUILT_IN.map((entry) => ({ ...entry, label: "label-sentinel" }));
    const profiles = [{ id: "fast-worker", provider: "claude", model: "claude-haiku-5-5", name: "profile-name-sentinel" }];
    const text = await applyWith({ roleModels: { "swarm workers": [{ profile: "fast-worker" }] } }, fakeDaemon({ entries, profiles }).paseo);
    assert.ok(!text.includes("label-sentinel"), text);
    assert.ok(!text.includes("profile-name-sentinel"), text);
  });

  it("is still written, with no marks, when a call fails", async (t) => {
    const warn = warnings(t);
    // Paseo's error text can list every provider ID on the host, one of them with an account name.
    const message = "unknown provider; known providers: claude, codex, antigravity, claude-acct-sentinel";
    const daemon = fakeDaemon({
      snapshot: async () => {
        throw new Error(message);
      },
    });
    const result = await startPlugin({ roleModels: { "swarm workers": [{ profile: "fast-worker" }] } }, undefined, daemon.paseo)();
    assert.deepEqual(result.roleModelsFile, { kind: "written", path: roleModelsFile(), noMarks: "a Paseo call failed" });
    const text = readFile();
    assert.ok(text.includes(NO_MARKS), text);
    assert.ok(!text.includes("acct-sentinel"), text);
    assert.deepEqual(seatLines(text, "bug-fix"), [["1. claude/claude-opus-5-5 xhigh; family claude, vendor claude; from pstack"]]);
    // With no profiles read, a profile's family is unknown for that reason, not because the profile is missing.
    assert.deepEqual(seatLines(text, "swarm workers"), [["1. profile:fast-worker; family unknown: profiles not read; from setting"]]);
    assert.deepEqual(warn.mock.calls.map((call) => String(call.arguments[0])), [
      "[paseo-pstack] no availability marks: a Paseo call failed",
    ]);
  });

  it("is still written, with no marks, when a call is slower than the timeout", async (t) => {
    const warn = warnings(t);
    const started = performance.now();
    const text = await applyWith({}, fakeDaemon({ snapshot: never }).paseo);
    const elapsed = performance.now() - started;
    assert.ok(text.includes(NO_MARKS), text);
    assert.ok(elapsed >= 2000 && elapsed < 4000, `the call took ${Math.round(elapsed)} ms`);
    assert.deepEqual(warn.mock.calls.map((call) => String(call.arguments[0])), [
      "[paseo-pstack] no availability marks: no answer within 2000 ms",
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
  it("is the interrogate reviewers section that apply-settings writes for the roleModels example", async () => {
    const doc = readFileSync(path.join(repoRoot, "docs", "architecture.md"), "utf8");
    const settings = blocksAfter(doc, "### Setting values").find(({ info, body }) => info === "json" && body.includes('"roleModels"'));
    const shown = blocksAfter(doc, "**The role models file.**").find(({ info }) => info === "text");
    assert.ok(settings && shown, "docs/architecture.md lacks the roleModels example or the role models file block");
    // As in the doc, `claude-alt` is not installed and Antigravity is disabled.
    const daemon = fakeDaemon({ entries: withProvider("antigravity", { enabled: false }) });
    await startPlugin(JSON.parse(settings.body).values, undefined, daemon.paseo)();
    // The section runs from its heading to the next heading, without the blank lines before it.
    const lines = readFile().split("\n");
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
  const opus = { provider: "claude", model: "claude-opus-5-5", thinking: "high" };
  const sonnet = { provider: "claude", model: "claude-sonnet-5-5", thinking: "high" };

  /** Applies the document and checks the file is still written. */
  async function applyStored(stored: unknown, t: TestContext) {
    const warn = warnings(t);
    const result = await startPlugin(stored)();
    assert.equal(result.roleModelsFile.kind, "written");
    return { warn, result };
  }

  it("gives a role with a malformed entry its default, keeps the other roles, and warns", async (t) => {
    const { warn } = await applyStored(
      { roleModels: { "bug-fix": [{ provider: "claude", model: "claude-opus-5-5" }], "swarm workers": [gpt] } },
      t,
    );
    assert.deepEqual(order("bug-fix"), OPUS_XHIGH_PSTACK);
    assert.deepEqual(order("swarm workers"), [["codex/gpt-6.2-sol high [setting]"]]);
    const warning = 'roleModels "bug-fix" entry 1: missing "thinking". The default is used for "bug-fix".';
    assert.ok(readFile().endsWith(`## Warnings\n\n- ${warning}\n`), readFile());
    assert.deepEqual(warn.mock.calls.map((call) => String(call.arguments[0])), [`[paseo-pstack] ${warning}`]);
  });

  it("gives a one-family panel its default, and warns", async (t) => {
    const { warn } = await applyStored({ roleModels: { "arena runners": [opus, sonnet], "bug-fix": ["inherit-parent"] } }, t);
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
    const { warn } = await applyStored({ roleModels: [opus] }, t);
    assert.deepEqual(order("bug-fix"), OPUS_XHIGH_PSTACK);
    assert.ok(!readFile().includes("; from setting;"), readFile());
    const warning = "roleModels must be an object that maps role names to lists, got a list. Every role uses its default.";
    assert.ok(readFile().endsWith(`## Warnings\n\n- ${warning}\n`), readFile());
    assert.equal(warn.mock.callCount(), 1);
  });

  it("still writes the profiles", async (t) => {
    const { result } = await applyStored({ roleModels: "arena", childMode: "full-access" }, t);
    assert.deepEqual(result.profiles.map((profile) => profile.kind), ["written", "written"]);
  });

  it("keeps a valid role's own model-table warnings beside the fallback warning", async (t) => {
    const { warn } = await applyStored({ roleModels: { "bug-fix": [], "hillclimb": [{ ...opus, model: "claude-opus-6" }] } }, t);
    assert.equal(warn.mock.callCount(), 2);
    assert.deepEqual(order("bug-fix"), OPUS_XHIGH_PSTACK);
    assert.deepEqual(order("hillclimb"), [["claude/claude-opus-6 high [setting]"]]);
  });
});

/** The profiles as the brief gives them, with the skill paths under the test's home folder. */
const NOTES = "Written by the paseo-pstack plugin from its settings page.\nEach save there replaces this profile, unless you delete the line above.";
/** `acceptEdits` for `childMode` no-wider, the default, and `bypassPermissions` for full-access. */
const potetoAgent = (modeId = "acceptEdits") => ({
  id: "poteto-agent",
  name: "poteto-agent",
  provider: "claude",
  model: "claude-opus-5-5",
  modeId,
  thinkingOptionId: "xhigh",
  systemPrompt: `Read ${home}/.agents/skills/pstack/agents/poteto-agent.md and follow it as your instructions. The poteto-mode skill is ${home}/.agents/skills/poteto-mode/SKILL.md.`,
  notes: NOTES,
});
const commentSicko = () => ({
  id: "comment-sicko",
  name: "comment-sicko",
  provider: "claude",
  model: "claude-opus-5-5",
  modeId: "plan",
  thinkingOptionId: "high",
  systemPrompt: `Read ${home}/.agents/skills/pstack/agents/comment-sicko.md and follow it as your instructions.`,
  notes: NOTES,
});

describe("the Agent profiles", () => {
  it("are poteto-agent in the first moderate mode and comment-sicko in the planning mode by default, with exactly these fields", async () => {
    const daemon = fakeDaemon();
    const result = await startPlugin({}, undefined, daemon.paseo)();
    assert.deepEqual(daemon.config.agentProfiles, [potetoAgent("acceptEdits"), commentSicko()]);
    assert.deepEqual(result.profiles, [
      { kind: "written", id: "poteto-agent", changed: true },
      { kind: "written", id: "comment-sicko", changed: true },
    ]);
  });

  it("give poteto-agent the unattended mode only when childMode is full-access, and follow a switch both ways", async () => {
    const mine = { id: "mine", name: "Mine", provider: "codex" };
    const daemon = fakeDaemon({ profiles: [mine] });
    let stored: unknown = { childMode: "full-access" };
    const apply = startPlugin(undefined, async () => stored, daemon.paseo);
    await apply();
    assert.deepEqual(daemon.config.agentProfiles, [mine, potetoAgent("bypassPermissions"), commentSicko()]);

    stored = { childMode: "no-wider" };
    const narrowed = await apply();
    assert.deepEqual(daemon.config.agentProfiles, [mine, potetoAgent("acceptEdits"), commentSicko()]);
    assert.deepEqual(narrowed.profiles.map((profile) => profile.kind === "written" && profile.changed), [true, false]);

    stored = { childMode: "full-access" };
    await apply();
    assert.deepEqual(daemon.config.agentProfiles, [mine, potetoAgent("bypassPermissions"), commentSicko()]);
    assert.equal(daemon.patches.length, 3);
  });

  it("remove the profiles they wrote when a save finds no mode that childMode allows, so no wider mode stays", async () => {
    const mine = { id: "mine", name: "Mine", provider: "codex" };
    let listModes: ApplyPaseo["providers"]["listModes"] = async () => ({ modes: CLAUDE_MODES });
    const daemon = fakeDaemon({ profiles: [mine], listModes: (provider) => listModes(provider) });
    let stored: unknown = { childMode: "full-access" };
    const apply = startPlugin(undefined, async () => stored, daemon.paseo);
    await apply();
    assert.deepEqual(daemon.config.agentProfiles, [mine, potetoAgent("bypassPermissions"), commentSicko()]);

    stored = { childMode: "no-wider" };
    listModes = async () => ({ error: "provider claude is not ready" });
    const narrowed = await apply();
    assert.deepEqual(narrowed.profiles.map((profile) => [profile.kind, profile.kind === "written" ? null : profile.reason]), [
      ["removed", "no-mode"],
      ["removed", "no-mode"],
    ]);
    assert.deepEqual(daemon.config.agentProfiles, [mine]);

    listModes = async () => ({ modes: CLAUDE_MODES });
    await apply();
    assert.deepEqual(daemon.config.agentProfiles, [mine, potetoAgent("acceptEdits"), commentSicko()]);
  });

  it("give poteto-agent the mode with the id default when the provider has no moderate mode that asks for permission", async () => {
    // A moderate mode that runs without prompts does not count.
    const yolo = { id: "yolo", label: "Yolo", colorTier: "moderate", isUnattended: true };
    const modes = [...CLAUDE_MODES.filter((mode) => mode.colorTier !== "moderate"), yolo];
    const daemon = fakeDaemon({ listModes: async () => ({ modes }) });
    await startPlugin({}, undefined, daemon.paseo)();
    assert.deepEqual(daemon.config.agentProfiles, [potetoAgent("default"), commentSicko()]);
  });

  it("take the model of the poteto-agent file's model line, mapped as the Paseo adapter maps a Claude slug", async () => {
    const agentLine = (name: string) =>
      readFileSync(path.join(repoRoot, "pstack", "skills", "pstack", "agents", `${name}.md`), "utf8").match(/^model: (.+)$/m)?.[1];
    const slug = agentLine("poteto-agent");
    const [, model, thinking] = slug?.match(/^(claude-[a-z]+-\d+-\d+)-([a-z]+)(?:-fast)?$/) ?? [];
    assert.ok(model && thinking, `no Claude slug in the poteto-agent file: ${slug}`);
    // comment-sicko has no model line, so it takes the same model at thinking high.
    assert.equal(agentLine("comment-sicko"), undefined);
    const daemon = fakeDaemon();
    await startPlugin({}, undefined, daemon.paseo)();
    const [poteto, sicko] = daemon.config.agentProfiles;
    assert.deepEqual([poteto?.provider, poteto?.model, poteto?.thinkingOptionId], ["claude", model, thinking]);
    assert.deepEqual([sicko?.provider, sicko?.model, sicko?.thinkingOptionId], ["claude", model, "high"]);
  });

  it("keep every other profile and config key, and replace a stale profile of their own in place", async () => {
    const mine = { id: "mine", name: "Mine", provider: "codex", model: "gpt-6.2-sol", featureValues: { fast: true }, icon: "star" };
    const stale = { id: "poteto-agent", name: "Old", provider: "claude", model: "claude-sonnet-5-5", icon: "bolt", notes: "Written by the paseo-pstack plugin from its settings page." };
    const last = { id: "last", name: "Last", provider: "claude" };
    const daemon = fakeDaemon({ profiles: [mine, stale, last] });
    await startPlugin({}, undefined, daemon.paseo)();
    assert.deepEqual(daemon.config.agentProfiles, [mine, potetoAgent(), last, commentSicko()]);
    assert.deepEqual(daemon.patches.map((change) => Object.keys(change as object)), [["agentProfiles"]]);
    assert.deepEqual(daemon.config.theme, { other: "key" });
  });

  it("write nothing on a rerun with no change, and converge after a hand edit", async () => {
    const mine = { id: "mine", name: "Mine", provider: "codex" };
    const daemon = fakeDaemon({ profiles: [mine] });
    const apply = startPlugin({}, undefined, daemon.paseo);
    await apply();
    const written = structuredClone(daemon.config.agentProfiles);
    const rerun = await apply();
    assert.equal(daemon.patches.length, 1);
    assert.deepEqual(daemon.config.agentProfiles, written);
    assert.deepEqual(rerun.profiles.map((profile) => profile.kind === "written" && profile.changed), [false, false]);

    daemon.config.agentProfiles[1] = { ...potetoAgent(), model: "claude-haiku-5-5" };
    await apply();
    assert.deepEqual(daemon.config.agentProfiles, [mine, potetoAgent(), commentSicko()]);

    // With the first line of its notes deleted, the profile is the user's.
    const kept = { ...potetoAgent(), model: "claude-haiku-5-5", notes: "Mine now." };
    daemon.config.agentProfiles[1] = kept;
    const after = await apply();
    assert.deepEqual(daemon.config.agentProfiles, [mine, kept, commentSicko()]);
    assert.equal(after.profiles[0]?.kind === "not-written" && after.profiles[0].reason, "clash");
  });

  it("keep a profile with the same id that the plugin did not write, and report a clash", async () => {
    const own = { id: "poteto-agent", name: "Private helper", provider: "codex", modeId: "auto" };
    const daemon = fakeDaemon({ profiles: [own] });
    const result = await startPlugin({}, undefined, daemon.paseo)();
    assert.deepEqual(daemon.config.agentProfiles, [own, commentSicko()]);
    assert.deepEqual(result.profiles.map((profile) => (profile.kind === "not-written" ? profile.reason : profile.kind)), ["clash", "written"]);
  });

  it("keep a profile with the same id that the plugin did not write when no skill it would read is installed", async () => {
    const own = { id: "poteto-agent", name: "Private helper", provider: "codex", modeId: "auto" };
    const daemon = fakeDaemon({ profiles: [own] });
    const result = await startPlugin({}, undefined, daemon.paseo, async () => new Set())();
    assert.deepEqual(daemon.config.agentProfiles, [own]);
    assert.deepEqual(result.profiles.map((profile) => profile.kind === "not-written" && profile.reason), ["clash", "skills-missing"]);
    assert.equal(daemon.patches.length, 0);
  });

  it("are written only when the plugin installed every skill they read", async () => {
    const cases: [string[], string[]][] = [
      [[], ["skills-missing", "skills-missing"]],
      [["pstack"], ["skills-missing", "written"]],
      [["poteto-mode"], ["skills-missing", "skills-missing"]],
      [["pstack", "poteto-mode"], ["written", "written"]],
    ];
    for (const [owned, outcome] of cases) {
      const daemon = fakeDaemon();
      const result = await startPlugin({}, undefined, daemon.paseo, async () => new Set(owned))();
      assert.deepEqual(
        result.profiles.map((profile) => (profile.kind === "not-written" ? profile.reason : profile.kind)),
        outcome,
        owned.join(", "),
      );
      assert.deepEqual(
        daemon.config.agentProfiles.map(({ id }) => id),
        result.profiles.filter((profile) => profile.kind === "written").map(({ id }) => id),
      );
      assert.equal(result.roleModelsFile.kind, "written");
    }
  });

  it("remove a profile they wrote when a skill it reads is gone, and write it back once the plugin owns the skill again", async () => {
    const mine = { id: "mine", name: "Mine", provider: "codex" };
    const daemon = fakeDaemon({ profiles: [mine] });
    let owned = new Set(["pstack", "poteto-mode"]);
    const apply = startPlugin({}, undefined, daemon.paseo, async () => owned);
    await apply();

    owned = new Set(["pstack"]);
    const removed = await apply();
    assert.deepEqual(removed.profiles, [
      { kind: "removed", id: "poteto-agent", reason: "skills-missing", message: `It reads the \`poteto-mode\` skill, which is not in ${home}/.agents/skills.` },
      { kind: "written", id: "comment-sicko", changed: false },
    ]);
    assert.deepEqual(daemon.config.agentProfiles, [mine, commentSicko()]);
    assert.deepEqual(daemon.patches.map((change) => Object.keys(change as object)), [["agentProfiles"], ["agentProfiles"]]);
    assert.deepEqual(daemon.config.theme, { other: "key" });

    // Nothing is left to remove, so a rerun patches nothing.
    const rerun = await apply();
    assert.deepEqual(rerun.profiles.map((profile) => (profile.kind === "not-written" ? profile.reason : profile.kind)), ["skills-missing", "written"]);
    assert.equal(daemon.patches.length, 2);

    owned = new Set(["pstack", "poteto-mode"]);
    await apply();
    assert.deepEqual(daemon.config.agentProfiles, [mine, commentSicko(), potetoAgent()]);
  });

  it("tell a skill folder that the plugin does not own apart from a missing one", async () => {
    const skills = path.join(home, ".agents", "skills");
    mkdirSync(path.join(skills, "poteto-mode"), { recursive: true });
    const theirs = `It reads the \`poteto-mode\` skill, but this plugin does not own the folder of that name in ${skills}.`;
    const fresh = fakeDaemon();
    const notWritten = await startPlugin({}, undefined, fresh.paseo, async () => new Set(["pstack"]))();
    assert.deepEqual(notWritten.profiles[0], { kind: "not-written", id: "poteto-agent", reason: "skills-clash", message: theirs });
    assert.deepEqual(fresh.config.agentProfiles, [commentSicko()]);

    const stale = fakeDaemon({ profiles: [potetoAgent(), commentSicko()] });
    const removed = await startPlugin({}, undefined, stale.paseo, async () => new Set())();
    assert.deepEqual(removed.profiles, [
      {
        kind: "removed",
        id: "poteto-agent",
        reason: "skills-clash",
        message: `It reads the \`pstack\` skill, which is not in ${skills}. ${theirs}`,
      },
      { kind: "removed", id: "comment-sicko", reason: "skills-missing", message: `It reads the \`pstack\` skill, which is not in ${skills}.` },
    ]);
    assert.deepEqual(stale.config.agentProfiles, []);
  });

  it("write nothing when the installed skills cannot be read", async () => {
    const daemon = fakeDaemon();
    const unreadable: OwnedSkills = async () => {
      throw new Error("install record unreadable");
    };
    const result = await startPlugin({}, undefined, daemon.paseo, unreadable)();
    assert.deepEqual(result.profiles.map((profile) => profile.kind === "not-written" && profile.reason), ["failed", "failed"]);
    assert.equal(daemon.patches.length, 0);
  });

  it("refuse a mode the provider lacks, write the other profile, and leave the refused one as it was", async () => {
    const stale = { id: "poteto-agent", name: "Old", provider: "claude", modeId: "auto", notes: NOTES };
    const modes = CLAUDE_MODES.filter((mode) => !mode.isUnattended);
    const daemon = fakeDaemon({ profiles: [stale], listModes: async () => ({ modes }) });
    const result = await startPlugin({ childMode: "full-access" }, undefined, daemon.paseo)();
    assert.deepEqual(result.profiles[0], {
      kind: "not-written",
      id: "poteto-agent",
      reason: "no-mode",
      message: "The claude provider has no mode that runs without permission prompts.",
    });
    assert.deepEqual(daemon.config.agentProfiles, [stale, commentSicko()]);

    const planless = fakeDaemon({ listModes: async () => ({ modes: CLAUDE_MODES.filter((mode) => mode.id !== "plan") }) });
    const second = await startPlugin({}, undefined, planless.paseo)();
    assert.equal(second.profiles[1]?.kind === "not-written" && second.profiles[1].reason, "no-mode");
    assert.deepEqual(planless.config.agentProfiles, [potetoAgent()]);

    const writeless = fakeDaemon({ listModes: async () => ({ modes: CLAUDE_MODES.filter((mode) => mode.id === "plan" || mode.isUnattended) }) });
    const third = await startPlugin({}, undefined, writeless.paseo)();
    assert.deepEqual(third.profiles[0], {
      kind: "not-written",
      id: "poteto-agent",
      reason: "no-mode",
      message: "The claude provider has no moderate write mode and no mode with the id `default`.",
    });
    assert.deepEqual(writeless.config.agentProfiles, [commentSicko()]);
  });

  it("write nothing when the provider lists no modes", async () => {
    const failures: ApplyPaseo["providers"]["listModes"][] = [
      async () => ({ error: "provider claude is not ready" }),
      async () => {
        throw new Error("unknown provider");
      },
      async () => ({ modes: [] }),
    ];
    for (const listModes of failures) {
      const daemon = fakeDaemon({ listModes });
      const result = await startPlugin({}, undefined, daemon.paseo)();
      assert.deepEqual(result.profiles.map((profile) => profile.kind === "not-written" && profile.reason), ["no-mode", "no-mode"]);
      assert.equal(daemon.patches.length, 0);
      assert.equal(result.roleModelsFile.kind, "written");
    }
  });

  it("report each changed profile as not written when Paseo refuses the patch", async () => {
    const daemon = fakeDaemon({
      patch: async () => {
        throw new Error("config write failed");
      },
    });
    const result = await startPlugin({}, undefined, daemon.paseo)();
    assert.deepEqual(
      result.profiles.map((profile) => [profile.kind === "not-written" && profile.reason, profile.id]),
      [["failed", "poteto-agent"], ["failed", "comment-sicko"]],
    );
    assert.deepEqual(daemon.config.agentProfiles, []);
    assert.equal(result.roleModelsFile.kind, "written");
  });

  it("report a removal as not written, and keep the profile, when Paseo refuses the patch", async () => {
    const daemon = fakeDaemon({
      profiles: [potetoAgent(), commentSicko()],
      patch: async () => {
        throw new Error("config write failed");
      },
    });
    const result = await startPlugin({}, undefined, daemon.paseo, async () => new Set(["pstack"]))();
    assert.deepEqual(result.profiles[0], {
      kind: "not-written",
      id: "poteto-agent",
      reason: "failed",
      message: `It reads the \`poteto-mode\` skill, which is not in ${home}/.agents/skills. Paseo did not remove the profile: config write failed`,
    });
    assert.deepEqual(daemon.config.agentProfiles, [potetoAgent(), commentSicko()]);
  });
});

// A reviewer's steps on a scratch Paseo 0.21.3: the profile kept `bypassPermissions` and a system
// prompt that names a deleted skill folder, or a folder that someone else put in its place.
describe("a profile whose skill folder goes after an install", () => {
  const skills = () => path.join(home, ".agents", "skills");
  const roleModels = { "swarm workers": [{ profile: "poteto-agent" }] };
  const firstEntry = () => seatLines(readFile(), "swarm workers")[0]?.[0];

  /** Installs `pstack` and `poteto-mode` into the test's home, as the settings page's Install does. */
  async function install() {
    const dir = path.join(scratch, "build");
    if (!existsSync(dir)) {
      for (const [name, files] of Object.entries(build({ pstack: "1", "poteto-mode": "1" }))) writeFiles(path.join(dir, name), files);
    }
    return actions(await installFrom({ buildDir: dir, commit: COMMIT.a, home, paseoHome }));
  }

  /** Installs, saves with full access and the profile as a swarm worker, then sets the next save to no-wider. */
  async function installAndSave() {
    const daemon = fakeDaemon();
    let stored: unknown = { childMode: "full-access", roleModels };
    const apply = startPlugin(undefined, async () => stored, daemon.paseo, () => ownedSkills({ home }));
    assert.deepEqual(await install(), { pstack: "added", "poteto-mode": "added" });
    await apply();
    assert.deepEqual(daemon.config.agentProfiles, [potetoAgent("bypassPermissions"), commentSicko()]);
    assert.equal(firstEntry(), "1. profile:poteto-agent; family claude, vendor claude; from setting; available");
    stored = { childMode: "no-wider", roleModels };
    return { daemon, apply };
  }

  const outcomes = (result: ApplySettingsResult) =>
    result.profiles.map((profile) => [profile.id, profile.kind, "reason" in profile ? profile.reason : null]);
  const MISSING = "1. profile:poteto-agent; family unknown: profile missing; from setting; not available: profile missing";

  it("is removed when the user deletes the folder, and the role models file marks it missing", async () => {
    const { daemon, apply } = await installAndSave();
    rmSync(path.join(skills(), "poteto-mode"), { recursive: true });
    assert.deepEqual(await install(), { pstack: "unchanged", "poteto-mode": "kept-deleted" });
    const result = await apply();
    assert.deepEqual(outcomes(result), [
      ["poteto-agent", "removed", "skills-missing"],
      ["comment-sicko", "written", null],
    ]);
    assert.deepEqual(daemon.config.agentProfiles, [commentSicko()]);
    assert.equal(firstEntry(), MISSING);
  });

  it("is removed when a folder the plugin did not install takes the place of the folder", async () => {
    const { daemon, apply } = await installAndSave();
    rmSync(path.join(skills(), "poteto-mode"), { recursive: true });
    writeFiles(path.join(skills(), "poteto-mode"), { "SKILL.md": "---\nname: poteto-mode\ndescription: theirs\n---\n" });
    assert.deepEqual(await install(), { pstack: "unchanged", "poteto-mode": "clash" });
    const result = await apply();
    assert.deepEqual(outcomes(result), [
      ["poteto-agent", "removed", "skills-clash"],
      ["comment-sicko", "written", null],
    ]);
    assert.deepEqual(daemon.config.agentProfiles, [commentSicko()]);
    assert.equal(firstEntry(), MISSING);
  });
});
