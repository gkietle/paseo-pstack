import type { HostReader } from "../server/availability.ts";

type Snapshot = Awaited<ReturnType<HostReader["providers"]["snapshot"]>>;
export type SnapshotEntry = Snapshot["entries"][number];
export type ProfileEntry = NonNullable<Awaited<ReturnType<HostReader["config"]["get"]>>["config"]["agentProfiles"]>[number];

const model = (id: string, thinking: readonly string[]) => ({ id, thinkingOptions: thinking.map((option) => ({ id: option })) });
const CLAUDE_THINKING = ["low", "medium", "high", "xhigh", "max"];

/** The built-in providers, ready, with the models that pstack's defaults and the tests name. */
export const BUILT_IN: readonly SnapshotEntry[] = [
  {
    provider: "claude",
    status: "ready",
    enabled: true,
    models: [
      model("claude-opus-5-5", CLAUDE_THINKING),
      model("claude-fable-5-2", CLAUDE_THINKING),
      model("claude-sonnet-5-5", CLAUDE_THINKING),
      model("claude-haiku-5-5", ["low", "medium", "high"]),
    ],
  },
  { provider: "codex", status: "ready", enabled: true, models: [model("gpt-6.2-sol", ["low", "medium", "high", "xhigh"])] },
  { provider: "antigravity", status: "ready", enabled: true, models: [model("gemini-4-neon", ["high", "xhigh"])] },
];

/** The built-in providers with one changed. */
export const withProvider = (provider: string, change: Partial<SnapshotEntry>): SnapshotEntry[] =>
  BUILT_IN.map((entry) => (entry.provider === provider ? { ...entry, ...change } : entry));

/**
 * A stand-in for the hook context's `paseo`. Each call can be replaced, such as by one that fails
 * or never answers. `calls` records the calls in order.
 */
export function fakePaseo({
  entries = BUILT_IN,
  profiles = [],
  snapshot,
  listModels,
  config,
}: {
  entries?: readonly SnapshotEntry[];
  profiles?: readonly ProfileEntry[];
  snapshot?: HostReader["providers"]["snapshot"];
  listModels?: HostReader["providers"]["listModels"];
  config?: HostReader["config"]["get"];
} = {}): HostReader & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    providers: {
      snapshot: async () => {
        calls.push("snapshot");
        return snapshot ? snapshot() : { entries };
      },
      listModels: async (provider) => {
        calls.push(`listModels ${provider}`);
        return listModels ? listModels(provider) : {};
      },
    },
    config: {
      get: async () => {
        calls.push("config.get");
        return config ? config() : { config: { agentProfiles: profiles } };
      },
    },
  };
}

/** A call that never answers. */
export const never = <T>(): Promise<T> => new Promise<T>(() => {});
