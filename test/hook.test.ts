import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import contribute, { type PstackServer, type SkillSender } from "../index.server.ts";
import type { RunSkillInput, RunSkillResult } from "../shared/run-skill.ts";

const repoRoot = path.resolve(import.meta.dirname, "..");

// The installed tree is this repository's `pstack/`, the port the plugin ships.
const portSource = path.join(repoRoot, "pstack");

type RunSkillHandler = (input: RunSkillInput, context: { paseo: SkillSender }) => Promise<RunSkillResult>;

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
  let runSkillHandler: RunSkillHandler | undefined;
  const server: PstackServer = {
    registerSettings() {
      return { read: async () => ({ status: "ready", revision: "1", values: storedValues as never }) };
    },
    addHook: () => () => {},
    handle(contract: { name: string }, handler: unknown) {
      if (contract.name === "run-skill") runSkillHandler = handler as RunSkillHandler;
    },
  };
  contribute(server);
  /** Calls the plugin's run-skill RPC the way the slash command's client code does. */
  const runSkill = async (input: RunSkillInput, paseo: SkillSender): Promise<RunSkillResult> => {
    assert.ok(runSkillHandler, "the plugin registered no run-skill handler");
    return runSkillHandler(input, { paseo });
  };
  return { runSkill };
}

let scratch: string;
let paseoHome: string;
const savedEnv = { PASEO_HOME: process.env.PASEO_HOME };

/** Installs a copy of the plugin the way Paseo places a git install, and returns its folder. */
function install(name: string, manifestId = "paseo-pstack"): string {
  const directory = path.join(paseoHome, "plugins", "paseo-pstack", name, "checkout");
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, "paseo-plugin.json"), JSON.stringify({ id: manifestId }));
  cpSync(portSource, path.join(directory, "pstack"), { recursive: true });
  return directory;
}

function writeConfig(plugins: Record<string, { path: string; enabled?: boolean }>) {
  const entries = Object.fromEntries(
    Object.entries(plugins).map(([id, entry]) => [id, { source: "directory", ...entry }]),
  );
  writeFileSync(path.join(paseoHome, "config.json"), JSON.stringify({ plugins: entries }));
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

  it("sends the skill alone when there are no arguments", async () => {
    const directory = install("a");
    writeConfig({ "paseo-pstack": { path: directory } });
    const { sent, paseo } = recordingPaseo();
    const result = await startPlugin({}).runSkill({ agentId: "agent-7", args: "arena" }, paseo);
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
