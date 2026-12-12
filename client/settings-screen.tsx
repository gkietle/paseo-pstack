import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Text } from "react-native";
import { useSettings, type PluginSurfaceProps, type SettingsState } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  type SettingsInputHandle,
} from "@getpaseo/plugin/client/ui";
import { loadCoordinatorLabels, pstackSettings, type PstackSettings } from "../shared/settings.ts";
import { changeText, followSaved, openDraft, planLabelsSave, type LabelField } from "./labels-draft.ts";
import { RoleModelsSection } from "./role-model-cards.tsx";

type Ready = Extract<SettingsState<typeof pstackSettings.schema>, { status: "ready" }>;

const principleOptions = [
  { label: "Off", value: "off" },
  { label: "On", value: "on" },
] as const satisfies readonly { label: string; value: PstackSettings["principles"] }[];

const childModeOptions = [
  { label: "No wider than the coordinator", value: "no-wider" },
  { label: "Full access", value: "full-access" },
] as const satisfies readonly { label: string; value: PstackSettings["childMode"] }[];

const labelFields = {
  excludeLabels: {
    label: "Excluded label keys",
    hint: "Comma-separated. An agent with a label whose key is listed gets no line from this plugin.",
    placeholder: "role, my-plugin.agent",
    saveLabel: "Save the excluded label keys",
  },
  coordinatorLabels: {
    label: "Coordinator labels",
    hint: "Comma-separated key=value. A child agent with one of these labels, key and value, gets the coordinator line.",
    placeholder: "role=main, my-plugin.agent=planner",
    saveLabel: "Save the coordinator labels",
  },
} as const satisfies Record<LabelField, { label: string; hint: string; placeholder: string; saveLabel: string }>;

/** One label list field with its own Save, conflict message and Reload. */
function LabelList({ settings, field }: { settings: Ready; field: LabelField }) {
  const input = useRef<SettingsInputHandle>(null);
  const [draft, setDraft] = useState(() => openDraft(settings.values[field]));
  // A refused save; `message` is set when the screen refused it before sending.
  const [failure, setFailure] = useState<{ message?: string } | null>(null);
  const saved = settings.values[field];
  const warnings = field === "coordinatorLabels" ? loadCoordinatorLabels(saved).warnings : [];
  const copy = labelFields[field];

  const showDraft = useCallback((next: typeof draft) => {
    input.current?.replaceText(next.text);
    setDraft(next);
  }, []);

  useEffect(() => {
    const next = followSaved(draft, saved);
    if (next !== draft) showDraft(next);
  }, [draft, saved, showDraft]);

  const typeText = useCallback((text: string) => setDraft((current) => changeText(current, text)), []);

  const save = useCallback(async () => {
    setFailure(null);
    const plan = planLabelsSave(field, draft, settings.values);
    if (plan.kind !== "save") {
      setFailure({ message: plan.message });
      return;
    }
    if (await settings.save(plan.values, settings.revision)) showDraft(openDraft(plan.values[field]));
    else setFailure({});
  }, [settings, field, draft, showDraft]);

  const reload = useCallback(async () => {
    setFailure(null);
    showDraft(openDraft(settings.values[field]));
    await settings.reload();
  }, [settings, field, showDraft]);

  return (
    <SettingsCard>
      <SettingsInput
        ref={input}
        label={copy.label}
        hint={copy.hint}
        initialValue={draft.text}
        placeholder={copy.placeholder}
        disabled={settings.saving}
        error={failure ? (failure.message ?? settings.saveError) : null}
        onChangeText={typeText}
      />
      <SettingsAction label={copy.saveLabel} actionLabel="Save" disabled={settings.saving} onPress={() => void save()} />
      {failure ? (
        <SettingsAction
          label="Discard unsaved text and show the saved settings"
          actionLabel="Reload"
          disabled={settings.saving}
          onPress={() => void reload()}
        />
      ) : null}
      {warnings.map((warning, index) => (
        <SettingsRow key={`${index} ${warning}`} label="Warning" hint={warning} />
      ))}
    </SettingsCard>
  );
}

/** One menu whose change saves at once, with its own failure message and Reload. */
function SelectCard<Value extends string>({
  settings,
  label,
  hint,
  value,
  options,
  withValue,
}: {
  settings: Ready;
  label: string;
  hint: string;
  value: Value;
  options: readonly { label: string; value: Value }[];
  withValue: (value: Value) => PstackSettings;
}) {
  const [failed, setFailed] = useState(false);

  const change = useCallback(
    async (next: Value) => {
      setFailed(false);
      if (!(await settings.save(withValue(next), settings.revision))) setFailed(true);
    },
    [settings, withValue],
  );

  const reload = useCallback(async () => {
    setFailed(false);
    await settings.reload();
  }, [settings]);

  return (
    <SettingsCard>
      <SettingsSelect
        label={label}
        hint={hint}
        value={value}
        options={options}
        disabled={settings.saving}
        error={failed ? settings.saveError : null}
        onValueChange={(next) => void change(next)}
      />
      {failed ? (
        <SettingsAction
          label="Show the saved settings"
          actionLabel="Reload"
          disabled={settings.saving}
          onPress={() => void reload()}
        />
      ) : null}
    </SettingsCard>
  );
}

function Controls({ settings }: { settings: Ready }) {
  return (
    <SettingsSection title="Principles">
      <SelectCard
        settings={settings}
        label="Principle line"
        hint="On adds one line to each agent that opens. A top-level agent is told to read poteto-mode/SKILL.md, a child agent poteto-mode/worker.md unless it has a coordinator label."
        value={settings.values.principles}
        options={principleOptions}
        withValue={(principles) => ({ ...settings.values, principles })}
      />
      <SelectCard
        settings={settings}
        label="Child agent mode"
        hint="The permission mode that the coordinator line asks for each child agent. No wider than the coordinator picks the coordinator's own mode for a child on its provider, else the highest mode whose permission tier is no higher than the coordinator's own, or the provider's default mode when none fits. Full access picks the mode that runs without permission prompts, where the child's provider has one."
        value={settings.values.childMode}
        options={childModeOptions}
        withValue={(childMode) => ({ ...settings.values, childMode })}
      />
      <LabelList settings={settings} field="excludeLabels" />
      <LabelList settings={settings} field="coordinatorLabels" />
    </SettingsSection>
  );
}

export function SettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const settings = useSettings(pstackSettings);
  const textStyle = useMemo(() => ({ color: theme.colors.foreground }), [theme]);
  switch (settings.status) {
    case "loading":
      return <Text style={textStyle}>Loading settings</Text>;
    case "ready":
      return (
        <>
          <Controls settings={settings} />
          <RoleModelsSection settings={settings} theme={theme} compact={layout.compact} />
        </>
      );
    case "error":
    case "invalid":
      return (
        <SettingsSection title="Principles">
          <Text style={textStyle}>{settings.error}</Text>
          <SettingsAction label="Try again" actionLabel="Reload" onPress={settings.reload} />
          {settings.status === "invalid" ? (
            <SettingsAction label="Restore default settings" actionLabel="Reset" onPress={settings.reset} />
          ) : null}
        </SettingsSection>
      );
    default: {
      const exhaustive: never = settings;
      return exhaustive;
    }
  }
}
