import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { PluginHookContext } from "@getpaseo/plugin/server";
import { readHost, type HostReader } from "../server/availability.ts";
import { markTarget, type HostView, type Mark } from "../shared/marks.ts";
import { INHERIT_PARENT_TARGET, modelTarget, type ProfileId, type Target, type ThinkingId } from "../shared/role-models.ts";
import { BUILT_IN, fakePaseo, never, withProvider } from "./host-fakes.ts";

// Paseo's own hook context must satisfy the narrow reader, or the hook could not pass it on.
const paseoIsAHostReader = (paseo: PluginHookContext["paseo"]): HostReader => paseo;
void paseoIsAHostReader;

const opus = (thinking = "high") => modelTarget("claude", "claude-opus-5-5", thinking);
const profile = (id: string, thinking: string | null = null): Target => ({
  kind: "profile",
  profile: id as ProfileId,
  thinking: thinking as ThinkingId | null,
});

/** The host as `readHost` gives it, from the fake's snapshot and profiles. */
async function hostOf(options: Parameters<typeof fakePaseo>[0] = {}): Promise<HostView> {
  const read = await readHost(fakePaseo(options), [opus()]);
  assert.equal(read.kind, "read");
  return read.kind === "read" ? read.host : (undefined as never);
}

const notAvailable = (reason: string): Mark => ({ kind: "not available", reason } as Mark);

describe("markTarget", () => {
  it("marks a model target available when its provider is ready and offers the model and thinking level", async () => {
    assert.deepEqual(markTarget(opus("xhigh"), await hostOf()), { kind: "available" });
  });

  it("marks a target whose provider the host does not have: provider missing", async () => {
    assert.deepEqual(markTarget(modelTarget("claude-alt", "claude-opus-5-5", "high"), await hostOf()), notAvailable("provider missing"));
  });

  it("marks a target whose provider is disabled: provider disabled", async () => {
    const host = await hostOf({ entries: withProvider("claude", { enabled: false }) });
    assert.deepEqual(markTarget(opus(), host), notAvailable("provider disabled"));
  });

  it("marks a target whose provider is in error or unavailable: provider not ready", async () => {
    for (const status of ["error", "unavailable"]) {
      const host = await hostOf({ entries: withProvider("claude", { status, models: [] }) });
      assert.deepEqual(markTarget(opus(), host), notAvailable("provider not ready"), status);
    }
  });

  it("marks a target whose provider is still loading as unknown, not as not available", async () => {
    const host = await hostOf({ entries: withProvider("claude", { status: "loading", models: undefined }) });
    assert.deepEqual(markTarget(opus(), host), { kind: "unknown", reason: "provider loading" });
  });

  it("marks a model the provider does not list: model not listed", async () => {
    assert.deepEqual(markTarget(modelTarget("claude", "claude-opus-6", "high"), await hostOf()), notAvailable("model not listed"));
  });

  it("finds a model by one of its aliases", async () => {
    const entries = withProvider("codex", { models: [{ id: "gpt-6.2-sol-2026", aliases: ["gpt-6.2-sol"], thinkingOptions: [{ id: "high" }] }] });
    assert.deepEqual(markTarget(modelTarget("codex", "gpt-6.2-sol", "high"), await hostOf({ entries })), { kind: "available" });
  });

  it("marks a thinking level the model does not offer: thinking not offered", async () => {
    const host = await hostOf();
    assert.deepEqual(markTarget(modelTarget("antigravity", "gemini-4-neon", "low"), host), notAvailable("thinking not offered"));
    assert.deepEqual(markTarget(modelTarget("codex", "gpt-6.2-sol", "max"), host), notAvailable("thinking not offered"));
  });

  it("marks a profile the host does not have: profile missing", async () => {
    assert.deepEqual(markTarget(profile("fast-worker"), await hostOf()), notAvailable("profile missing"));
  });

  it("checks a profile on its provider, model and thinking level, with the entry's thinking level first", async () => {
    const profiles = [{ id: "fast-worker", provider: "claude", model: "claude-haiku-5-5", thinkingOptionId: "high" }];
    assert.deepEqual(markTarget(profile("fast-worker"), await hostOf({ profiles })), { kind: "available" });
    assert.deepEqual(markTarget(profile("fast-worker", "xhigh"), await hostOf({ profiles })), notAvailable("thinking not offered"));
    const disabled = await hostOf({ profiles, entries: withProvider("claude", { enabled: false }) });
    assert.deepEqual(markTarget(profile("fast-worker"), disabled), notAvailable("provider disabled"));
  });

  it("marks a profile with no model available when its provider is ready, since it opens on the provider's default", async () => {
    const host = await hostOf({ profiles: [{ id: "fast-worker", provider: "codex" }] });
    assert.deepEqual(markTarget(profile("fast-worker"), host), { kind: "available" });
  });

  it("marks inherit-parent available: the coordinator's own provider and model already run", async () => {
    assert.deepEqual(markTarget(INHERIT_PARENT_TARGET, await hostOf({ entries: [] })), { kind: "available" });
  });

  it("marks a model unknown when the host gave no model list for a ready provider", async () => {
    const host = await hostOf({ entries: withProvider("claude", { models: undefined }), listModels: async () => ({}) });
    assert.deepEqual(markTarget(opus(), host), { kind: "unknown", reason: "no host data" });
  });
});

describe("readHost", () => {
  it("reads the snapshot and the profiles, and keeps only the profile fields the marks use", async () => {
    const paseo = fakePaseo({
      profiles: [{ id: "fast-worker", provider: "claude", model: "claude-haiku-5-5", name: "name-not-kept", notes: "notes-not-kept" } as never],
    });
    const read = await readHost(paseo, [opus()]);
    assert.deepEqual(paseo.calls, ["snapshot", "config.get"]);
    assert.equal(read.kind, "read");
    if (read.kind !== "read") return;
    assert.deepEqual(read.host.profiles, [{ id: "fast-worker", provider: "claude", model: "claude-haiku-5-5", thinkingOptionId: undefined }]);
    assert.deepEqual(read.host.providers.map(({ id }) => id), BUILT_IN.map(({ provider }) => provider));
  });

  it("lists the models of a ready provider that the targets name when the snapshot has none", async () => {
    const paseo = fakePaseo({
      entries: [...withProvider("claude", { models: undefined }), { provider: "claude-alt", status: "ready", enabled: true }],
      listModels: async () => ({ models: [{ id: "claude-opus-5-5", thinkingOptions: [{ id: "high" }] }] }),
    });
    const read = await readHost(paseo, [opus()]);
    // `claude-alt` has no models either, but no target opens on it.
    assert.deepEqual(paseo.calls, ["snapshot", "config.get", "listModels claude"]);
    assert.ok(read.kind === "read" && markTarget(opus(), read.host).kind === "available");
  });

  it("does not list the models of a disabled or loading provider", async () => {
    const entries = [
      ...withProvider("claude", { enabled: false, models: undefined }),
      { provider: "claude-alt", status: "loading", enabled: true },
    ];
    const paseo = fakePaseo({ entries });
    await readHost(paseo, [opus(), modelTarget("claude-alt", "claude-opus-5-5", "high")]);
    assert.deepEqual(paseo.calls, ["snapshot", "config.get"]);
  });

  it("gives a provider whose model list fails no models, so its targets are unknown", async () => {
    const paseo = fakePaseo({
      entries: withProvider("claude", { models: undefined }),
      listModels: async () => {
        throw new Error("list failed");
      },
    });
    const read = await readHost(paseo, [opus()]);
    assert.ok(read.kind === "read");
    if (read.kind === "read") assert.deepEqual(markTarget(opus(), read.host), { kind: "unknown", reason: "no host data" });
  });

  it("returns failed, with a fixed reason and none of the error's text, when a call fails", async () => {
    const snapshotFails = fakePaseo({
      snapshot: async () => {
        throw new Error("transport closed");
      },
    });
    assert.deepEqual(await readHost(snapshotFails, [opus()]), { kind: "failed", why: "a Paseo call failed" });
    const configFails = fakePaseo({
      config: async () => {
        throw new Error("config read failed");
      },
    });
    assert.deepEqual(await readHost(configFails, [opus()]), { kind: "failed", why: "a Paseo call failed" });
  });

  it("returns failed when a call is slower than the timeout, without waiting for it", async () => {
    const started = performance.now();
    const read = await readHost(fakePaseo({ config: never }), [opus()], 50);
    assert.deepEqual(read, { kind: "failed", why: "no answer within 50 ms" });
    assert.ok(performance.now() - started < 1000);
  });

  it("returns failed when a model list is slower than the timeout", async () => {
    const paseo = fakePaseo({ entries: withProvider("claude", { models: undefined }), listModels: never });
    assert.deepEqual(await readHost(paseo, [opus()], 50), { kind: "failed", why: "no answer within 50 ms" });
  });
});
