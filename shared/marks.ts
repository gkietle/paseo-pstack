import type { HostProfile, Target } from "./role-models.ts";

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
  /** Paseo's provider status: `ready`, `loading`, `error` or `unavailable` at Paseo 0.21.3. */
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
