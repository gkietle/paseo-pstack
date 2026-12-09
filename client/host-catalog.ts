import type { HostView } from "../shared/marks.ts";
import { DEFAULT_KEY, INHERIT_PARENT, checkRoleModels, type Target } from "../shared/role-models.ts";

type ThinkingEntry = { id: string; label: string };
type ModelEntry = {
  id: string;
  label: string;
  description?: string | undefined;
  aliases?: readonly string[] | undefined;
  isSelectable?: boolean | undefined;
  legacy?: boolean | undefined;
  thinkingOptions?: readonly ThinkingEntry[] | undefined;
  defaultThinkingOptionId?: string | undefined;
};
/** A provider as `providers.snapshot()` gives it, with only the fields the screen reads. */
export type SnapshotEntry = { provider: string; label?: string | undefined; status: string; enabled: boolean; models?: readonly ModelEntry[] | undefined };
/** A profile as `config.get()` gives it in `agentProfiles`, with only the fields the screen reads. */
export type ProfileEntry = { id: string; name: string; provider: string; model?: string | undefined; thinkingOptionId?: string | undefined };

export type CatalogModel = {
  id: string;
  label: string;
  description: string | null;
  aliases: readonly string[];
  legacy: boolean;
  thinking: readonly ThinkingEntry[];
  defaultThinking: string | null;
};
export type CatalogProvider = {
  id: string;
  /** The provider's label, else its ID, as Paseo's own picker shows it. */
  label: string;
  status: string;
  enabled: boolean;
  /** Null until the host lists the provider's models. */
  models: readonly CatalogModel[] | null;
};
export type CatalogProfile = { id: string; name: string; provider: string; model: string | null; thinkingOptionId: string | null };
/** What the picker offers and the marks check: the host's providers with their models, and its profiles. */
export type Catalog = { providers: readonly CatalogProvider[]; profiles: readonly CatalogProfile[] };

const catalogModels = (models: readonly ModelEntry[]): CatalogModel[] =>
  models
    .filter((model) => model.isSelectable !== false)
    .map((model) => ({
      id: model.id,
      label: model.label || model.id,
      description: model.description || null,
      aliases: model.aliases ?? [],
      legacy: model.legacy === true,
      thinking: (model.thinkingOptions ?? []).map(({ id, label }) => ({ id, label: label || id })),
      defaultThinking: model.defaultThinkingOptionId ?? null,
    }));

/**
 * The catalog from a snapshot and the profiles. A profile keeps only its ID, name, provider, model
 * and thinking level: the config reply also holds keys and env values.
 */
export function catalogOf(entries: readonly SnapshotEntry[], profiles: readonly ProfileEntry[]): Catalog {
  return {
    providers: entries.map((entry) => ({
      id: entry.provider,
      label: entry.label || entry.provider,
      status: entry.status,
      enabled: entry.enabled,
      models: entry.models === undefined ? null : catalogModels(entry.models),
    })),
    profiles: profiles.map(({ id, name, provider, model, thinkingOptionId }) => ({
      id,
      name: name || id,
      provider,
      model: model ?? null,
      thinkingOptionId: thinkingOptionId ?? null,
    })),
  };
}

/** The catalog with one provider's models, as `providers.listModels(provider)` gave them. */
export function withModels(catalog: Catalog, provider: string, models: readonly ModelEntry[]): Catalog {
  return {
    ...catalog,
    providers: catalog.providers.map((entry) => (entry.id === provider ? { ...entry, models: catalogModels(models) } : entry)),
  };
}

/** A new catalog that keeps the models `previous` listed for a provider whose new snapshot leaves them out. */
export function keepListedModels(next: Catalog, previous: Catalog | null): Catalog {
  if (!previous) return next;
  return {
    ...next,
    providers: next.providers.map((entry) => {
      if (entry.models !== null) return entry;
      return { ...entry, models: previous.providers.find(({ id }) => id === entry.id)?.models ?? null };
    }),
  };
}

/** The providers whose models the screen still has to ask for: enabled, ready, and not listed in the snapshot. */
export const providersToList = (catalog: Catalog): string[] =>
  catalog.providers.filter((entry) => entry.models === null && entry.enabled && entry.status === "ready").map(({ id }) => id);

/** The providers the picker offers: enabled and installed. A loading or failing provider stays, so the picker can say why it lists no models. */
export const pickableProviders = (catalog: Catalog): CatalogProvider[] =>
  catalog.providers.filter((entry) => entry.enabled && entry.status !== "unavailable");

/** The host as the marks read it. */
export function hostViewOf(catalog: Catalog): HostView {
  return {
    providers: catalog.providers.map(({ id, status, enabled, models }) => ({
      id,
      status,
      enabled,
      models: models?.map((model) => ({ id: model.id, aliases: model.aliases, thinking: model.thinking.map((option) => option.id) })) ?? null,
    })),
    profiles: catalog.profiles.map(({ id, provider, model, thinkingOptionId }) => ({
      id,
      provider,
      model: model ?? undefined,
      thinkingOptionId: thinkingOptionId ?? undefined,
    })),
  };
}

export function findModel(catalog: Catalog, provider: string, model: string): CatalogModel | undefined {
  return catalog.providers.find(({ id }) => id === provider)?.models?.find(({ id, aliases }) => id === model || aliases.includes(model));
}

const thinkingLabel = (model: CatalogModel | undefined, thinking: string) => model?.thinking.find(({ id }) => id === thinking)?.label ?? thinking;

/** A row's text: the provider label or profile name, the model's label, and the thinking level. */
export type EntryText = { source: string; model: string; thinking: string | null };

/** How a row names a target. With no catalog, or a target the host lacks, the IDs from the setting stand in. */
export function entryText(target: Target, catalog: Catalog | null): EntryText {
  switch (target.kind) {
    case "inherit-parent":
      return { source: INHERIT_PARENT, model: "The coordinator's own provider and model", thinking: null };
    case "model": {
      const provider = catalog?.providers.find(({ id }) => id === target.provider);
      const model = catalog ? findModel(catalog, target.provider, target.model) : undefined;
      return { source: provider?.label ?? target.provider, model: model?.label ?? target.model, thinking: thinkingLabel(model, target.thinking) };
    }
    case "profile": {
      const profile = catalog?.profiles.find(({ id }) => id === target.profile);
      if (!profile) return { source: target.profile, model: "Profile not on this host", thinking: target.thinking };
      const model = profile.model && catalog ? findModel(catalog, profile.provider, profile.model) : undefined;
      const thinking = target.thinking ?? profile.thinkingOptionId;
      return {
        source: profile.name,
        model: model?.label ?? profile.model ?? "The provider's default model",
        thinking: thinking === null ? "The profile's own" : `${thinkingLabel(model, thinking)}${target.thinking === null ? " (the profile's)" : ""}`,
      };
    }
    default: {
      const exhaustive: never = target;
      return exhaustive;
    }
  }
}

/** What the user chose in the picker, before the thinking level. */
export type PickerChoice =
  | { kind: "model"; provider: string; model: CatalogModel }
  | { kind: "profile"; profile: CatalogProfile }
  | { kind: "inherit-parent" };

/** The thinking select's value for a profile entry with no thinking level of its own. */
export const PROFILE_OWN = "(profile)";

export type ThinkingChoices = { options: readonly { label: string; value: string }[]; initial: string };

/**
 * The thinking levels the select offers after a choice, with the model's default selected. A
 * profile offers its own level first, then its model's levels. `inherit-parent` has none.
 */
export function thinkingChoices(catalog: Catalog, choice: PickerChoice): ThinkingChoices | null {
  switch (choice.kind) {
    case "inherit-parent":
      return null;
    case "model": {
      const options = choice.model.thinking.map(({ id, label }) => ({ label, value: id }));
      const initial = options.find(({ value }) => value === choice.model.defaultThinking)?.value ?? options[0]?.value;
      return initial === undefined ? { options: [], initial: "" } : { options, initial };
    }
    case "profile": {
      const { profile } = choice;
      const model = profile.model ? findModel(catalog, profile.provider, profile.model) : undefined;
      const own = profile.thinkingOptionId ? `The profile's own: ${thinkingLabel(model, profile.thinkingOptionId)}` : "The profile's own";
      return { options: [{ label: own, value: PROFILE_OWN }, ...(model?.thinking ?? []).map(({ id, label }) => ({ label, value: id }))], initial: PROFILE_OWN };
    }
    default: {
      const exhaustive: never = choice;
      return exhaustive;
    }
  }
}

export type PickedTarget = { kind: "ok"; target: Target } | { kind: "error"; message: string };

/** The entry for a choice and a thinking level, read by the same parser as a saved list, so the picker cannot add what a save refuses. */
export function pickedTarget(choice: PickerChoice, thinking: string): PickedTarget {
  const stored =
    choice.kind === "inherit-parent"
      ? INHERIT_PARENT
      : choice.kind === "model"
        ? { provider: choice.provider, model: choice.model.id, thinking }
        : thinking === PROFILE_OWN
          ? { profile: choice.profile.id }
          : { profile: choice.profile.id, thinking };
  if (choice.kind === "model" && thinking === "") {
    return { kind: "error", message: "This model offers no thinking level, and a model entry needs one. Add it through a profile instead." };
  }
  const checked = checkRoleModels({ [DEFAULT_KEY]: [stored] });
  if (checked.kind === "error") return { kind: "error", message: checked.messages.map((message) => message.replace(/^roleModels "default" entry 1: /, "")).join("; ") };
  const target = checked.value.default?.[0];
  return target ? { kind: "ok", target } : { kind: "error", message: "The entry could not be read." };
}
