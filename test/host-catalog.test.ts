import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  PROFILE_OWN,
  catalogOf,
  entryText,
  hostViewOf,
  keepListedModels,
  pickableProviders,
  pickedTarget,
  providersToList,
  thinkingChoices,
  withModels,
  type Catalog,
  type PickerChoice,
  type ProfileEntry,
  type SnapshotEntry,
} from "../client/host-catalog.ts";
import { markTarget } from "../shared/marks.ts";
import { INHERIT_PARENT_TARGET, modelTarget, type ProfileId, type Target } from "../shared/role-models.ts";

const thinking = (...ids: string[]) => ids.map((id) => ({ id, label: id === "xhigh" ? "Extra high" : id[0]!.toUpperCase() + id.slice(1) }));
const ENTRIES: SnapshotEntry[] = [
  {
    provider: "claude",
    label: "Claude",
    status: "ready",
    enabled: true,
    models: [
      { id: "claude-opus-5-5", label: "Opus 5.5", description: "Most capable", thinkingOptions: thinking("high", "xhigh"), defaultThinkingOptionId: "xhigh" },
      { id: "claude-sonnet-5-5", label: "Sonnet 5.5", thinkingOptions: thinking("low", "high") },
      { id: "claude-hidden", label: "Hidden", isSelectable: false },
    ],
  },
  { provider: "codex", status: "ready", enabled: true },
  { provider: "antigravity", label: "Antigravity", status: "ready", enabled: false, models: [] },
];
// A config profile carries more than the screen reads, such as a system prompt and notes.
const PROFILES = [
  { id: "fast-worker", name: "Fast worker", provider: "claude", model: "claude-sonnet-5-5", thinkingOptionId: "low", systemPrompt: "x", notes: "y" },
] satisfies (ProfileEntry & Record<string, unknown>)[];
const catalog: Catalog = catalogOf(ENTRIES, PROFILES);
const profile = (id: string, level: string | null = null): Target => ({ kind: "profile", profile: id as ProfileId, thinking: level as never });

describe("the host catalog", () => {
  it("keeps only a profile's ID, name, provider, model and thinking level", () => {
    assert.deepEqual(catalog.profiles, [{ id: "fast-worker", name: "Fast worker", provider: "claude", model: "claude-sonnet-5-5", thinkingOptionId: "low" }]);
  });

  it("labels a provider by its label, else its ID, and leaves out models that cannot be picked", () => {
    assert.deepEqual(catalog.providers.map(({ label }) => label), ["Claude", "codex", "Antigravity"]);
    assert.deepEqual(catalog.providers[0]?.models?.map(({ id }) => id), ["claude-opus-5-5", "claude-sonnet-5-5"]);
  });

  it("offers the enabled providers that are installed, a loading one among them", () => {
    const entries: SnapshotEntry[] = [
      ...ENTRIES,
      { provider: "claude-alt", status: "unavailable", enabled: true },
      { provider: "fast-worker", status: "loading", enabled: true },
    ];
    assert.deepEqual(pickableProviders(catalogOf(entries, [])).map(({ id }) => id), ["claude", "codex", "fast-worker"]);
  });

  it("asks for the models of an enabled, ready provider that the snapshot leaves out, and keeps them across snapshots", () => {
    assert.deepEqual(providersToList(catalog), ["codex"]);
    const listed = withModels(catalog, "codex", [{ id: "gpt-6.2-sol", label: "GPT 6.2 Sol", thinkingOptions: thinking("high") }]);
    assert.deepEqual(providersToList(listed), []);
    const next = keepListedModels(catalogOf(ENTRIES, PROFILES), listed);
    assert.deepEqual(next.providers[1]?.models?.map(({ id }) => id), ["gpt-6.2-sol"]);
  });
});

describe("a row's text", () => {
  it("shows the provider label, the model's label and the thinking level's label", () => {
    assert.deepEqual(entryText(modelTarget("claude", "claude-opus-5-5", "xhigh"), catalog), { source: "Claude", model: "Opus 5.5", thinking: "Extra high" });
  });

  it("shows the IDs from the setting for a target the host lacks", () => {
    assert.deepEqual(entryText(modelTarget("claude-alt", "claude-opus-5-5", "high"), catalog), { source: "claude-alt", model: "claude-opus-5-5", thinking: "high" });
  });

  it("shows a profile by its name, with its model and the thinking level it opens with", () => {
    assert.deepEqual(entryText(profile("fast-worker"), catalog), { source: "Fast worker", model: "Sonnet 5.5", thinking: "Low (the profile's)" });
    assert.deepEqual(entryText(profile("fast-worker", "high"), catalog).thinking, "High");
    assert.deepEqual(entryText(profile("gone"), catalog).model, "Profile not on this host");
  });
});

describe("the picker", () => {
  const opus = catalog.providers[0]!.models![0]!;
  const sonnet = catalog.providers[0]!.models![1]!;

  it("selects the model's default thinking level, or its first when it has no default", () => {
    assert.deepEqual(thinkingChoices(catalog, { kind: "model", provider: "claude", model: opus }), {
      options: [
        { label: "High", value: "high" },
        { label: "Extra high", value: "xhigh" },
      ],
      initial: "xhigh",
    });
    assert.equal(thinkingChoices(catalog, { kind: "model", provider: "claude", model: sonnet })?.initial, "low");
  });

  it("offers a profile its own thinking level first, then its model's levels", () => {
    const choices = thinkingChoices(catalog, { kind: "profile", profile: catalog.profiles[0]! });
    assert.deepEqual(choices?.options.map(({ value }) => value), [PROFILE_OWN, "low", "high"]);
    assert.equal(choices?.initial, PROFILE_OWN);
  });

  it("gives the entry that a save stores, through the same parser", () => {
    assert.deepEqual(pickedTarget({ kind: "model", provider: "claude", model: opus }, "xhigh"), { kind: "ok", target: modelTarget("claude", "claude-opus-5-5", "xhigh") });
    assert.deepEqual(pickedTarget({ kind: "profile", profile: catalog.profiles[0]! }, PROFILE_OWN), { kind: "ok", target: profile("fast-worker") });
    assert.deepEqual(pickedTarget({ kind: "profile", profile: catalog.profiles[0]! }, "high"), { kind: "ok", target: profile("fast-worker", "high") });
    assert.deepEqual(pickedTarget({ kind: "inherit-parent" }, ""), { kind: "ok", target: INHERIT_PARENT_TARGET });
  });

  it("refuses a model the stored form cannot hold, with the parser's reason", () => {
    const spaced: PickerChoice = { kind: "model", provider: "codex", model: { ...opus, id: "gpt 6" } };
    assert.deepEqual(pickedTarget(spaced, "high"), { kind: "error", message: 'model "gpt 6" must start with a letter or digit and hold only printable ASCII, with no space or comma' });
    assert.equal(pickedTarget({ kind: "model", provider: "codex", model: { ...opus, thinking: [] } }, "").kind, "error");
  });
});

describe("the marks on the screen", () => {
  it("come from the same function as the role models file: a disabled provider is not available", () => {
    const host = hostViewOf(catalog);
    assert.deepEqual(markTarget(modelTarget("antigravity", "gemini-4-neon", "xhigh"), host), { kind: "not available", reason: "provider disabled" });
    assert.deepEqual(markTarget(modelTarget("claude", "claude-opus-5-5", "xhigh"), host), { kind: "available" });
    assert.deepEqual(markTarget(modelTarget("codex", "gpt-6.2-sol", "high"), host), { kind: "unknown", reason: "no host data" });
    assert.deepEqual(markTarget(profile("fast-worker"), host), { kind: "available" });
  });
});
