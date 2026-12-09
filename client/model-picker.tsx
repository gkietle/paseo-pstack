import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { Modal, ScrollView, SettingsAction, SettingsSelect } from "@getpaseo/plugin/client/ui";
import type { Target } from "../shared/role-models.ts";
import {
  findModel,
  pickableProviders,
  pickedTarget,
  thinkingChoices,
  type Catalog,
  type CatalogModel,
  type PickerChoice,
} from "./host-catalog.ts";

type Theme = PluginSurfaceProps["theme"];

/** The rail's entries: Profiles, then each provider the picker offers, then the coordinator's own model. */
type RailEntry = { kind: "profiles" } | { kind: "provider"; id: string } | { kind: "inherit-parent" };

const railKey = (entry: RailEntry) => (entry.kind === "provider" ? `provider ${entry.id}` : entry.kind);

function PickerRow({
  theme,
  title,
  detail,
  selected,
  onPress,
  chevron,
}: {
  theme: Theme;
  title: string;
  detail?: string | null;
  selected: boolean;
  onPress(): void;
  chevron?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingVertical: 8,
        paddingHorizontal: 10,
        borderRadius: 6,
        backgroundColor: selected ? theme.colors.surface2 : "transparent",
      }}
    >
      <View style={{ flex: 1 }}>
        <Text style={{ color: theme.colors.foreground, fontSize: 14 }}>{title}</Text>
        {detail ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, marginTop: 2 }}>{detail}</Text> : null}
      </View>
      {chevron ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: 14, marginLeft: 8 }}>›</Text> : null}
    </Pressable>
  );
}

const Muted = ({ theme, children }: { theme: Theme; children: ReactNode }) => (
  <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13, paddingVertical: 8, paddingHorizontal: 10 }}>{children}</Text>
);

/** The models of one provider: current ones first, then previous releases. */
const ordered = (models: readonly CatalogModel[]) => [...models.filter((model) => !model.legacy), ...models.filter((model) => model.legacy)];

/**
 * Picks one entry for a list, laid out as Paseo's own model picker: Profiles and the providers on
 * the left and the chosen entry's models on the right on a wide window, one list with a back step
 * on a compact one. A thinking select follows the model, with the model's default selected.
 */
export function ModelPicker({
  open,
  onOpenChange,
  title,
  catalog,
  catalogError,
  loadModels,
  compact,
  theme,
  onAdd,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: string;
  catalog: Catalog | null;
  catalogError: string | null;
  loadModels(provider: string): void;
  compact: boolean;
  theme: Theme;
  onAdd(target: Target): void;
}) {
  const [rail, setRail] = useState<RailEntry | null>(null);
  const [choice, setChoice] = useState<PickerChoice | null>(null);
  const [thinking, setThinking] = useState("");

  useEffect(() => {
    if (open) return;
    setRail(null);
    setChoice(null);
  }, [open]);

  const railEntries = useMemo((): RailEntry[] => {
    if (!catalog) return [];
    return [
      ...(catalog.profiles.length > 0 ? [{ kind: "profiles" } as const] : []),
      ...pickableProviders(catalog).map((provider) => ({ kind: "provider", id: provider.id }) as const),
      { kind: "inherit-parent" },
    ];
  }, [catalog]);

  // A wide window opens on the first rail entry, as Paseo's picker does.
  const shownRail = rail ?? (compact ? null : (railEntries[0] ?? null));
  const provider = shownRail?.kind === "provider" ? catalog?.providers.find(({ id }) => id === shownRail.id) : undefined;
  useEffect(() => {
    if (provider && provider.models === null) loadModels(provider.id);
  }, [provider, loadModels]);

  const choices = catalog && choice ? thinkingChoices(catalog, choice) : null;
  const choose = (next: PickerChoice) => {
    setChoice(next);
    setThinking(catalog ? (thinkingChoices(catalog, next)?.initial ?? "") : "");
  };
  const picked = choice ? pickedTarget(choice, thinking) : null;

  const railLabel = (entry: RailEntry) => {
    if (entry.kind === "profiles") return "Profiles";
    if (entry.kind === "inherit-parent") return "The coordinator's own model";
    return catalog?.providers.find(({ id }) => id === entry.id)?.label ?? entry.id;
  };

  const choiceLabel = (picked: PickerChoice) =>
    picked.kind === "model" ? picked.model.label : picked.kind === "profile" ? picked.profile.name : "inherit-parent";

  const railList = railEntries.map((entry) => (
    <PickerRow
      key={railKey(entry)}
      theme={theme}
      title={railLabel(entry)}
      selected={!compact && shownRail !== null && railKey(shownRail) === railKey(entry)}
      chevron={compact}
      onPress={() => {
        setRail(entry);
        setChoice(null);
      }}
    />
  ));

  const isChosen = (next: PickerChoice) =>
    choice !== null &&
    choice.kind === next.kind &&
    (choice.kind !== "model" || (next.kind === "model" && choice.provider === next.provider && choice.model.id === next.model.id)) &&
    (choice.kind !== "profile" || (next.kind === "profile" && choice.profile.id === next.profile.id));

  const items = (() => {
    if (!catalog || !shownRail) return null;
    switch (shownRail.kind) {
      case "profiles":
        return catalog.profiles.map((profile) => {
          const next: PickerChoice = { kind: "profile", profile };
          const providerLabel = catalog.providers.find(({ id }) => id === profile.provider)?.label ?? profile.provider;
          const model = profile.model ? (findModel(catalog, profile.provider, profile.model)?.label ?? profile.model) : "default model";
          return <PickerRow key={profile.id} theme={theme} title={profile.name} detail={`${providerLabel} · ${model}`} selected={isChosen(next)} onPress={() => choose(next)} />;
        });
      case "inherit-parent": {
        const next: PickerChoice = { kind: "inherit-parent" };
        return [
          <PickerRow
            key="inherit-parent"
            theme={theme}
            title="inherit-parent"
            detail="The coordinator's own provider and model. It has no family until the coordinator knows its model."
            selected={isChosen(next)}
            onPress={() => choose(next)}
          />,
        ];
      }
      case "provider": {
        if (!provider) return [<Muted key="missing" theme={theme}>This provider is no longer on the host.</Muted>];
        if (provider.models === null) return [<Muted key="loading" theme={theme}>Loading models</Muted>];
        if (provider.models.length === 0) return [<Muted key="none" theme={theme}>This provider lists no models.</Muted>];
        return ordered(provider.models).map((model) => {
          const next: PickerChoice = { kind: "model", provider: provider.id, model };
          const detail = [model.description, model.legacy ? "Previous release" : null].filter(Boolean).join(" · ");
          return <PickerRow key={model.id} theme={theme} title={model.label} detail={detail || null} selected={isChosen(next)} onPress={() => choose(next)} />;
        });
      }
      default: {
        const exhaustive: never = shownRail;
        return exhaustive;
      }
    }
  })();

  const finish = (
    <View style={{ gap: 8 }}>
      {choices && choices.options.length > 0 ? (
        <SettingsSelect label="Thinking level" value={thinking} options={choices.options} onValueChange={setThinking} />
      ) : null}
      {picked?.kind === "error" ? <Text style={{ color: theme.colors.statusDanger, fontSize: 13 }}>{picked.message}</Text> : null}
      <SettingsAction
        label={choice ? "Add this entry at the end of the list" : "Choose a model or a profile"}
        actionLabel="Add"
        disabled={picked?.kind !== "ok"}
        onPress={() => {
          if (picked?.kind !== "ok") return;
          onAdd(picked.target);
          onOpenChange(false);
        }}
      />
    </View>
  );

  const body = (() => {
    if (catalogError) return <Muted theme={theme}>The host's providers could not be read: {catalogError}</Muted>;
    if (!catalog) return <Muted theme={theme}>Loading providers</Muted>;
    if (compact) {
      // One list: the rail, then the chosen entry's items, then the thinking select.
      if (!shownRail) return <View>{railList}</View>;
      return (
        <View style={{ gap: 4 }}>
          <PickerRow
            theme={theme}
            title={`‹ ${choice ? railLabel(shownRail) : "Back"}`}
            selected={false}
            onPress={() => (choice ? setChoice(null) : setRail(null))}
          />
          {choice ? (
            <>
              <Text style={{ color: theme.colors.foreground, fontSize: 15, paddingHorizontal: 10 }}>{choiceLabel(choice)}</Text>
              {finish}
            </>
          ) : (
            items
          )}
        </View>
      );
    }
    return (
      <View style={{ gap: 12 }}>
        <View style={{ flexDirection: "row", gap: 12, minHeight: 320 }}>
          <ScrollView style={{ width: 200, flexGrow: 0, maxHeight: 360 }}>{railList}</ScrollView>
          <View style={{ width: 1, backgroundColor: theme.colors.border }} />
          <ScrollView style={{ flex: 1, maxHeight: 360 }}>{items}</ScrollView>
        </View>
        {finish}
      </View>
    );
  })();

  return (
    <Modal title={title} open={open} onOpenChange={onOpenChange}>
      <Modal.Content scrollable={compact}>{body}</Modal.Content>
    </Modal>
  );
}
