import { useCallback, useMemo, useState } from "react";
import { Text } from "react-native";
import { useSettings, type PluginSurfaceProps, type SettingsState } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsSection, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { pstackSettings, type PstackSettings } from "../shared/settings.ts";
import { RoleModelsSection } from "./role-model-cards.tsx";

type Ready = Extract<SettingsState<typeof pstackSettings.schema>, { status: "ready" }>;

const childModeOptions = [
  { label: "No wider than the coordinator", value: "no-wider" },
  { label: "Full access", value: "full-access" },
] as const satisfies readonly { label: string; value: PstackSettings["childMode"] }[];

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
        label="Child agent mode"
        hint="The permission mode that the coordinator line asks for each child agent. No wider than the coordinator picks the coordinator's own mode for a child on its provider, else the highest mode whose permission tier is no higher than the coordinator's own, or the provider's default mode when none fits. Full access picks the mode that runs without permission prompts, where the child's provider has one."
        value={settings.values.childMode}
        options={childModeOptions}
        withValue={(childMode) => ({ ...settings.values, childMode })}
      />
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
