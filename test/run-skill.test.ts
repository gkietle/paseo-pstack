import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PluginSessionOpenRequest } from "@getpaseo/plugin/server";
import contribute, { type PstackServer, type SkillSender } from "../index.server.ts";
import { pstackSettings } from "../shared/settings.ts";
import { runSkillCommand, USAGE } from "../server/run-skill.ts";
import { COMMIT, build, done, install, sandbox, ship, writeFiles, type Sandbox } from "./install-fixtures.ts";
import { fakePaseo } from "./host-fakes.ts";

let box: Sandbox;
const savedEnv = { HOME: process.env.HOME, PASEO_HOME: process.env.PASEO_HOME };

beforeEach(() => {
  box = sandbox();
});

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(box.root, { recursive: true, force: true });
});

/** A stand-in for Paseo's API that records each message an agent receives. */
function recordingPaseo() {
  const sent: string[] = [];
  const paseo: SkillSender = { agents: { ref: () => ({ send: async (text) => void sent.push(text) }) } };
  return { sent, paseo };
}

const V1 = build({ pstack: "1", "poteto-mode": "1", alpha: "1", beta: "1", gamma: "1" });

describe("/paseo-pstack", () => {
  const command = async (args: string) => {
    const { sent, paseo } = recordingPaseo();
    const result = await runSkillCommand({ input: { agentId: "agent-1", args }, paseo, home: box.home });
    return { result, sent };
  };

  it("sends nothing and points at Install before pstack is installed", async () => {
    ship(box, COMMIT.a, V1);
    assert.deepEqual(await command("alpha"), {
      result: { kind: "error", message: "pstack is not installed. Use Install on the paseo-pstack plugin's settings page." },
      sent: [],
    });
  });

  it("sends the installed skill's SKILL.md, with the arguments as typed", async () => {
    const dir = ship(box, COMMIT.a, V1);
    done(await install(box));
    const file = path.join(box.target, "alpha", "SKILL.md");

    const plain = await command("alpha");
    const withArgs = await command("  alpha fix the bug\n  in two lines ");

    assert.deepEqual(plain, { result: { kind: "sent", skill: "alpha" }, sent: [`Read ${file} and follow it.`] });
    assert.deepEqual(withArgs.sent, [`Read ${file} and follow it with these arguments: fix the bug\n  in two lines`]);
    assert.ok(![...plain.sent, ...withArgs.sent].some((text) => text.includes(dir)), "no message names the build folder");
  });

  it("sends nothing for a folder the plugin did not install, a deleted skill, an unknown name or a path", async () => {
    writeFiles(path.join(box.target, "gamma"), { "SKILL.md": "someone else's gamma\n" });
    ship(box, COMMIT.a, V1);
    done(await install(box));
    rmSync(path.join(box.target, "beta"), { recursive: true });

    for (const name of ["gamma", "beta", "delta", "../alpha", "alpha/../beta", "skills/alpha"]) {
      const { result, sent } = await command(name);
      assert.equal(result.kind, "error", name);
      assert.ok(result.kind === "error" && result.message.includes(name), `${name}: ${JSON.stringify(result)}`);
      assert.deepEqual(sent, [], name);
    }
  });

  it("sends nothing and says why when the install state cannot be read", async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    writeFileSync(box.state, "{");

    const { result, sent } = await command("alpha");

    assert.ok(result.kind === "error" && result.message.includes(box.state), JSON.stringify(result));
    assert.deepEqual(sent, []);
  });

  it("shows the usage when no skill is named", async () => {
    assert.deepEqual(await command("   "), { result: { kind: "error", message: USAGE }, sent: [] });
  });
});

describe("the plugin's handlers", () => {
  /** Registers the plugin on a fake server, with the environment pointing at the sandbox. */
  function startPlugin() {
    process.env.HOME = box.home;
    process.env.PASEO_HOME = box.paseoHome;
    const handlers = new Map<string, (input: unknown, context: unknown) => Promise<unknown>>();
    let openHook: Parameters<PstackServer["addHook"]>[1] | undefined;
    const values = pstackSettings.schema.parse({ principles: "on" });
    const server: PstackServer = {
      registerSettings: () => ({ read: async () => ({ status: "ready", revision: "1", values }) }),
      addHook: (_name, handler) => {
        openHook = handler;
        return () => {};
      },
      handle(contract: { name: string }, handler: (input: never, context: never) => Promise<unknown>) {
        handlers.set(contract.name, handler as (input: unknown, context: unknown) => Promise<unknown>);
      },
    };
    contribute(server);
    const call = (name: string, input: unknown, context: unknown = {}) => {
      const handler = handlers.get(name);
      assert.ok(handler, `no ${name} handler`);
      return handler(input, context);
    };
    const open = () => {
      assert.ok(openHook);
      const request = { agentId: "agent-1", workspaceId: null, title: null, labels: {}, appendSystemPrompt: [] } as unknown as PluginSessionOpenRequest;
      return openHook({ request }, { paseo: fakePaseo() });
    };
    return { call, open, names: () => [...handlers.keys()].sort() };
  }

  it("installs nothing on load or agent open, and Install returns the stand-in build's error", async (t) => {
    t.mock.method(console, "info", () => {});
    t.mock.method(console, "warn", () => {});
    // An installed plugin folder with the files the agent-open hook's lines name, so the hook adds its line.
    writeFiles(path.join(box.root, "plugin"), {
      "paseo-plugin.json": JSON.stringify({ id: "paseo-pstack" }),
      "pstack/skills/poteto-mode/SKILL.md": "poteto\n",
      "pstack/skills/poteto-mode/worker.md": "worker\n",
      "pstack/skill-index.md": "index\n",
    });
    writeFileSync(
      path.join(box.paseoHome, "config.json"),
      JSON.stringify({ plugins: { "paseo-pstack": { source: "directory", path: path.join(box.root, "plugin") } } }),
    );
    const plugin = startPlugin();
    assert.deepEqual(plugin.names(), ["install-skills", "install-status", "run-skill"]);

    const opened = await plugin.open();
    assert.ok(opened?.appendSystemPrompt?.length, "the hook ran and added its line");
    const installed = (await plugin.call("install-skills", { commit: COMMIT.a })) as { kind: string; message?: string };

    assert.equal(installed.kind, "error");
    assert.match(installed.message ?? "", /not wired/);
    assert.deepEqual(await plugin.call("install-status", {}), { installed: null, target: box.target });
    assert.equal(existsSync(box.agents), false);
    assert.equal(existsSync(path.join(box.home, ".local")), false);
  });

  it("points /paseo-pstack at the HOME folder's skills", async () => {
    ship(box, COMMIT.a, V1);
    done(await install(box));
    const plugin = startPlugin();
    const { sent, paseo } = recordingPaseo();

    assert.deepEqual(await plugin.call("run-skill", { agentId: "agent-1", args: "alpha" }, { paseo }), { kind: "sent", skill: "alpha" });
    assert.deepEqual(sent, [`Read ${path.join(box.target, "alpha", "SKILL.md")} and follow it.`]);
  });
});
