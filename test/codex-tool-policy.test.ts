import { describe, it, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { PluginHookContext, PluginHookPayload, PluginSettingsState } from "@getpaseo/plugin/server";
import { PASEO_TOOL_CATALOG } from "@getpaseo/protocol/paseo-tool-presentation/catalog";
import contribute, { type ConfigReader, type PstackServer } from "../index.server.ts";
import { pstackSettings } from "../shared/settings.ts";

// Paseo's own hook context must satisfy the narrow reader, or the hook could not pass it on.
const paseoIsAConfigReader = (paseo: PluginHookContext["paseo"]): ConfigReader => paseo;
void paseoIsAConfigReader;

type CreateRequest = PluginHookPayload<"agent.create.before">["request"];
type CreateHandler = (payload: { request: CreateRequest }, context: { paseo: ConfigReader }) => Promise<unknown>;

/** Registers the plugin on a stand-in server and returns its `agent.create.before` hook. */
function createHook(): CreateHandler {
  let hook: CreateHandler | undefined;
  const server = {
    registerSettings: () => ({
      read: async (): Promise<PluginSettingsState<typeof pstackSettings.schema>> => ({
        status: "ready",
        revision: "1",
        values: pstackSettings.schema.parse({}),
      }),
    }),
    addHook: (name: string, handler: unknown) => {
      if (name === "agent.create.before") hook = handler as CreateHandler;
      return () => {};
    },
    handle: () => {},
  } as unknown as PstackServer;
  contribute(server);
  assert.ok(hook, "the plugin registered no agent.create.before hook");
  return hook;
}

/** A host whose `config.json` holds `providers`, or whose config read fails. */
const host = (providers: Record<string, { extends?: unknown }> | Error = {}): ConfigReader => ({
  config: {
    get: async () => {
      if (providers instanceof Error) throw providers;
      return { config: { providers } };
    },
  },
});

const request = (provider: string, toolPolicy?: CreateRequest["config"]["toolPolicy"]): CreateRequest => ({
  config: { provider, cwd: "/tmp/work", modeId: "auto", model: "gpt-6.3-astra", ...(toolPolicy ? { toolPolicy } : {}) },
  env: { KEEP: "1" },
  metadata: { note: "kept" },
  workspaceId: "workspace-1",
});

/** Runs the hook the way Paseo does: a hook that returns undefined leaves the request unchanged. */
async function create(input: CreateRequest, paseo: ConfigReader = host()): Promise<CreateRequest> {
  return ((await createHook()({ request: structuredClone(input) }, { paseo })) as CreateRequest | undefined) ?? input;
}

// Every tool that Paseo's own tool catalog names. `change_request_update` names a timeline entry
// that Paseo shows for a change request message, not a tool, so no agent calls it.
const catalogTools = Object.keys(PASEO_TOOL_CATALOG).filter((name) => name !== "change_request_update");
const paseoGrants = (tools: readonly string[]) => tools.map((tool) => ({ kind: "mcp", server: "paseo", tool }));
const grantedPaseoTools = (result: CreateRequest) =>
  (result.config.toolPolicy?.preapproved ?? []).flatMap((ref) => (ref.kind === "mcp" && ref.server === "paseo" ? [ref.tool] : []));

const errors = (t: TestContext) => t.mock.method(console, "error", () => {});

describe("the agent.create.before hook", () => {
  it("grants a Codex agent every tool in Paseo's tool catalog and changes nothing else", async () => {
    const input = request("codex");
    const result = await create(input);
    const { toolPolicy, ...config } = result.config;
    assert.deepEqual({ ...result, config }, input);
    assert.ok(toolPolicy, "the Codex agent got no tool policy");
    for (const grant of paseoGrants(catalogTools)) assert.ok(toolPolicy.preapproved.some((ref) => JSON.stringify(ref) === JSON.stringify(grant)), `no grant for ${grant.tool}`);
    assert.equal(toolPolicy.unmatched, undefined);
  });

  it("keeps a Codex agent's own grants first, adds each Paseo tool once, and keeps the rest of its policy", async () => {
    const own = [{ kind: "tool" as const, name: "shell" }, { kind: "mcp" as const, server: "paseo", tool: "create_agent" }, { kind: "mcp" as const, server: "docs", tool: "search" }];
    const result = await create(request("codex", { preapproved: own, unmatched: "ask", denyMessage: "nobody is here" }));
    const policy = result.config.toolPolicy;
    assert.deepEqual(policy?.preapproved.slice(0, own.length), own);
    assert.equal(policy?.unmatched, "ask");
    assert.equal(policy?.denyMessage, "nobody is here");
    const tools = grantedPaseoTools(result);
    assert.equal(new Set(tools).size, tools.length, "a Paseo tool is granted twice");
    for (const tool of catalogTools) assert.ok(tools.includes(tool), `no grant for ${tool}`);
  });

  // Paseo's hub runs set `unmatched: "deny"`: the caller names every tool that the unattended agent
  // may use, and a Claude agent under that policy is refused every other tool too.
  for (const [name, preapproved] of [
    ["refuses every tool", []],
    ["allows one Paseo tool and refuses the rest", [{ kind: "mcp", server: "paseo", tool: "list_agents" }]],
  ] as const) {
    it(`leaves a Codex agent unchanged when its caller's policy ${name}`, async () => {
      const input = request("codex", { preapproved: [...preapproved], unmatched: "deny" });
      assert.deepEqual(await create(input), input);
    });
  }

  it("changes nothing when it runs again on its own result, as when Paseo registers a stored agent", async () => {
    const once = await create(request("codex"));
    assert.deepEqual(await create(once), once);
  });

  it("grants a custom provider that extends Codex, directly or through another custom provider", async () => {
    const providers = { "codex-work": { extends: "codex" }, "codex-review": { extends: "codex-work" } };
    for (const provider of ["codex-work", "codex-review"]) {
      assert.deepEqual(grantedPaseoTools(await create(request(provider), host(providers))).sort(), [...catalogTools, "speak"].sort(), provider);
    }
  });

  it("grants a Codex agent without reading the host's config", async (t) => {
    errors(t);
    assert.ok(grantedPaseoTools(await create(request("codex"), host(new Error("config unavailable")))).includes("create_agent"));
  });

  for (const [name, provider, providers] of [
    ["a Claude agent", "claude", {}],
    ["a custom provider that extends Claude", "claude-work", { "claude-work": { extends: "claude" } }],
    ["a custom provider whose extends chain loops", "loop-a", { "loop-a": { extends: "loop-b" }, "loop-b": { extends: "loop-a" } }],
    ["a custom provider whose extends is not a string", "odd", { odd: { extends: ["codex"] } }],
  ] as const) {
    it(`leaves ${name} unchanged`, async () => {
      const input = request(provider);
      assert.deepEqual(await create(input, host(providers)), input);
    });
  }

  it("leaves a custom provider's agent unchanged and logs fixed words when the config read fails", async (t) => {
    const error = errors(t);
    const input = request("codex-work");
    assert.deepEqual(await create(input, host(new Error("known providers: claude, codex, codex-acct-sentinel"))), input);
    assert.deepEqual(error.mock.calls.map((call) => String(call.arguments[0])), [
      "[paseo-pstack] a new agent got no Paseo tool grants: the create hook failed",
    ]);
  });
});
