import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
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
    let createHook: Parameters<PstackServer["addHook"]>[1] | undefined;
    const values = pstackSettings.schema.parse({});
    const server: PstackServer = {
      registerSettings: () => ({ read: async () => ({ status: "ready", revision: "1", values }) }),
      addHook: (_name, handler) => {
        createHook = handler;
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
    const create = (provider: string) => {
      assert.ok(createHook);
      const request = { config: { provider, cwd: box.root }, metadata: {}, workspaceId: null } as unknown as Parameters<typeof createHook>[0]["request"];
      return createHook({ request }, { paseo: { config: { get: async () => ({ config: {} }) } } });
    };
    return { call, create, names: () => [...handlers.keys()].sort() };
  }

  it("installs nothing on load or agent creation, and Install changes nothing when it cannot build", async () => {
    const plugin = startPlugin();
    assert.deepEqual(plugin.names(), ["apply-settings", "check-upstream", "install-skills", "install-status", "run-skill"]);

    assert.equal(await plugin.create("claude"), undefined);
    const codex = await plugin.create("codex");
    assert.ok(codex?.config.toolPolicy?.preapproved.length, "the create hook granted Paseo's tools to a Codex agent");
    const installed = (await plugin.call("install-skills", { commit: COMMIT.a })) as { kind: string; message?: string };

    assert.equal(installed.kind, "error");
    // The sandbox has no installed plugin folder, so the build stops before it runs anything.
    assert.match(installed.message ?? "", /cannot find its installed folder.*The installed skills were not changed\./);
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
