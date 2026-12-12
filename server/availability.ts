import type { HostAgentProfile, HostModel, HostProvider, HostView } from "../shared/marks.ts";
import type { Target } from "../shared/role-models.ts";

type ModelEntry = { id: string; aliases?: readonly string[] | undefined; thinkingOptions?: readonly { id: string }[] | undefined };
type SnapshotEntry = { provider: string; status: string; enabled: boolean; models?: readonly ModelEntry[] | undefined };
type ProfileEntry = { id: string; provider: string; model?: string | undefined; thinkingOptionId?: string | undefined };

/**
 * The calls the marks need, with only the fields they read. The `paseo` of Paseo's hook context
 * has them: `providers.snapshot()`, `providers.listModels(provider)` and `config.get()`.
 */
export type HostReader = {
  providers: {
    snapshot(): Promise<{ entries: readonly SnapshotEntry[] }>;
    listModels(provider: string): Promise<{ models?: readonly ModelEntry[] | undefined }>;
  };
  config: { get(): Promise<{ config: { agentProfiles?: readonly ProfileEntry[] | undefined } }> };
};

/** How long the hook waits for the host's providers and profiles before it writes the file with no marks. */
export const HOST_READ_TIMEOUT_MS = 2000;

/**
 * Why a host read failed, in fixed words. Never the error's text: Paseo's error text can list every
 * provider ID on the host, and this reason goes to the plugin log.
 */
export type HostReadFailure = `no answer within ${number} ms` | "a Paseo call failed";

export type HostRead = { kind: "read"; host: HostView } | { kind: "failed"; why: HostReadFailure };

const hostModels = (models: readonly ModelEntry[]): HostModel[] =>
  models.map(({ id, aliases, thinkingOptions }) => ({ id, aliases: aliases ?? [], thinking: (thinkingOptions ?? []).map((option) => option.id) }));

/** The providers that `targets` open on, through a profile or directly. */
function providersOf(targets: readonly Target[], profiles: readonly HostAgentProfile[]): Set<string> {
  const providers = new Set<string>();
  for (const target of targets) {
    if (target.kind === "model") providers.add(target.provider);
    if (target.kind === "profile") {
      const profile = profiles.find(({ id }) => id === target.profile);
      if (profile !== undefined) providers.add(profile.provider);
    }
  }
  return providers;
}

async function read(paseo: HostReader, targets: readonly Target[]): Promise<HostView> {
  const [snapshot, { config }] = await Promise.all([paseo.providers.snapshot(), paseo.config.get()]);
  // Only the fields the marks and the families use. The config also holds keys and env values.
  const profiles: HostAgentProfile[] = (config.agentProfiles ?? []).map(({ id, provider, model, thinkingOptionId }) => ({
    id,
    provider,
    model,
    thinkingOptionId,
  }));
  const wanted = providersOf(targets, profiles);
  const providers = await Promise.all(
    snapshot.entries.map(async (entry): Promise<HostProvider> => {
      const base = { id: entry.provider, status: entry.status, enabled: entry.enabled };
      if (entry.models !== undefined) return { ...base, models: hostModels(entry.models) };
      // The snapshot leaves out the models of a provider that has not listed them yet.
      if (!wanted.has(entry.provider) || !entry.enabled || entry.status !== "ready") return { ...base, models: null };
      const listed = await paseo.providers.listModels(entry.provider).catch(() => null);
      return { ...base, models: listed?.models === undefined ? null : hostModels(listed.models) };
    }),
  );
  return { providers, profiles };
}

/**
 * Reads the host's providers, their models and the profiles through the hook's `paseo`. A failed
 * read, or one slower than `timeoutMs`, returns `failed`, so the open goes on without marks.
 */
export async function readHost(paseo: HostReader, targets: readonly Target[], timeoutMs = HOST_READ_TIMEOUT_MS): Promise<HostRead> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<HostRead>((resolve) => {
    timer = setTimeout(() => resolve({ kind: "failed", why: `no answer within ${timeoutMs} ms` }), timeoutMs);
  });
  const work = read(paseo, targets).then(
    (host): HostRead => ({ kind: "read", host }),
    (): HostRead => ({ kind: "failed", why: "a Paseo call failed" }),
  );
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
