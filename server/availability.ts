import type { HostProfile, Target } from "../shared/role-models.ts";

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

export type NotAvailableReason =
  | "provider missing"
  | "provider disabled"
  | "provider not ready"
  | "model not listed"
  | "thinking not offered"
  | "profile missing";

/** What the host showed for a target when the role models file was written. */
export type Mark =
  | { kind: "available" }
  | { kind: "unknown"; reason: "provider loading" | "no host data" }
  | { kind: "not available"; reason: NotAvailableReason };

export type HostModel = { id: string; aliases: readonly string[]; thinking: readonly string[] };
export type HostProvider = {
  id: string;
  /** Paseo's provider status: `ready`, `loading`, `error` or `unavailable` at Paseo 0.19. */
  status: string;
  enabled: boolean;
  /** Null when the host gave no model list for the provider. */
  models: readonly HostModel[] | null;
};
/** A profile as the marks and the family resolution read it. */
export type HostAgentProfile = HostProfile & { provider: string; thinkingOptionId?: string | undefined };
export type HostView = { providers: readonly HostProvider[]; profiles: readonly HostAgentProfile[] };

const AVAILABLE: Mark = { kind: "available" };
const notAvailable = (reason: NotAvailableReason): Mark => ({ kind: "not available", reason });

/** Checks in the order Paseo's own create path does: the provider is present, then enabled, then ready. */
function markOpen(host: HostView, provider: string, model: string | null, thinking: string | null): Mark {
  const entry = host.providers.find(({ id }) => id === provider);
  if (entry === undefined) return notAvailable("provider missing");
  if (!entry.enabled) return notAvailable("provider disabled");
  if (entry.status === "loading") return { kind: "unknown", reason: "provider loading" };
  if (entry.status !== "ready") return notAvailable("provider not ready");
  // A profile with no model opens on its provider's default model.
  if (model === null) return AVAILABLE;
  if (entry.models === null) return { kind: "unknown", reason: "no host data" };
  const found = entry.models.find(({ id, aliases }) => id === model || aliases.includes(model));
  if (found === undefined) return notAvailable("model not listed");
  if (thinking !== null && !found.thinking.includes(thinking)) return notAvailable("thinking not offered");
  return AVAILABLE;
}

/**
 * The mark of one target. `inherit-parent` is your own provider and model, which already run. A
 * profile is checked on the provider, model and thinking level it opens with; a thinking level in
 * the entry takes the place of the profile's.
 */
export function markTarget(target: Target, host: HostView): Mark {
  switch (target.kind) {
    case "inherit-parent":
      return AVAILABLE;
    case "model":
      return markOpen(host, target.provider, target.model, target.thinking);
    case "profile": {
      const profile = host.profiles.find(({ id }) => id === target.profile);
      if (profile === undefined) return notAvailable("profile missing");
      return markOpen(host, profile.provider, profile.model ?? null, target.thinking ?? profile.thinkingOptionId ?? null);
    }
    default: {
      const exhaustive: never = target;
      return exhaustive;
    }
  }
}

/** How long the hook waits for the host's providers and profiles before it writes the file with no marks. */
export const HOST_READ_TIMEOUT_MS = 2000;

export type HostRead = { kind: "read"; host: HostView } | { kind: "failed"; why: string };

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
    (error: unknown): HostRead => ({ kind: "failed", why: error instanceof Error ? error.message : String(error) }),
  );
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
