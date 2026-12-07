import { useCallback, useMemo, useState } from "react";
import { Text } from "react-native";
import { useSettings, type PluginSurfaceProps, type SettingsState } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsSection,
  SettingsSelect,
} from "@getpaseo/plugin/client/ui";
import { pstackSettings, type PstackSettings } from "../shared/settings.ts";

type Ready = Extract<SettingsState<typeof pstackSettings.schema>, { status: "ready" }>;

const principleOptions = [
  { label: "Off", value: "off" },
  { label: "On", value: "on" },
] as const satisfies readonly { label: string; value: PstackSettings["principles"] }[];

/** Turns "a, b,,a" into ["a", "b"]. */
export function parseLabelKeys(text: string): string[] {
  return [...new Set(text.split(",").map((key) => key.trim()).filter((key) => key.length > 0))];
}

function Controls({ settings }: { settings: Ready }) {
  const [draft, setDraft] = useState(() => settings.values.excludeLabels.join(", "));
  const changePrinciples = useCallback(
    (principles: PstackSettings["principles"]) => {
      void settings.save({ ...settings.values, principles }, settings.revision);
    },
    [settings],
  );
  const saveLabels = useCallback(() => {
    void settings.save({ ...settings.values, excludeLabels: parseLabelKeys(draft) }, settings.revision);
  }, [settings, draft]);
  return (
    <SettingsSection title="Principles">
      <SettingsCard>
        <SettingsSelect
          label="Principle line"
          hint="On adds one line to each agent that opens. A top-level agent is told to read poteto-mode/SKILL.md, a child agent poteto-mode/worker.md."
          value={settings.values.principles}
          options={principleOptions}
          disabled={settings.saving}
          onValueChange={changePrinciples}
        />
        <SettingsInput
          label="Excluded label keys"
          hint="Comma-separated. An agent with a label whose key is listed gets no line from this plugin."
          initialValue={draft}
          placeholder="role, my-plugin.agent"
          disabled={settings.saving}
          error={settings.saveError}
          onChangeText={setDraft}
        />
        <SettingsAction
          label="Save the excluded label keys"
          actionLabel="Save"
          disabled={settings.saving}
          onPress={saveLabels}
        />
      </SettingsCard>
    </SettingsSection>
  );
}

export function SettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(pstackSettings);
  const textStyle = useMemo(() => ({ color: theme.colors.foreground }), [theme]);
  switch (settings.status) {
    case "loading":
      return <Text style={textStyle}>Loading settings</Text>;
    case "ready":
      return <Controls settings={settings} />;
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
