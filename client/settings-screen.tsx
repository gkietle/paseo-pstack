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
import { pstackSettings, type PstackSettings } from "../shared/settings.ts";
import { DEFAULT_ROLE_MODELS, ROLES, loadRoleModels, type Role } from "../shared/role-models.ts";
import { followSaved, openDraft, planLabelsSave } from "./labels-draft.ts";
import {
  draftText,
  followSavedRoleModels,
  formatRoleLine,
  openRoleModelsDraft,
  planRoleModelsSave,
  type RoleModelsDraft,
} from "./role-models-draft.ts";

type Ready = Extract<SettingsState<typeof pstackSettings.schema>, { status: "ready" }>;

/** The control whose save failed; `message` is set for a conflict found before saving. */
type Failure = { field: "principles" | "labels"; message?: string };

const principleOptions = [
  { label: "Off", value: "off" },
  { label: "On", value: "on" },
] as const satisfies readonly { label: string; value: PstackSettings["principles"] }[];

function Controls({ settings }: { settings: Ready }) {
  const input = useRef<SettingsInputHandle>(null);
  const [draft, setDraft] = useState(() => openDraft(settings.values.excludeLabels));
  const [failure, setFailure] = useState<Failure | null>(null);
  const savedKeys = settings.values.excludeLabels;

  const showDraft = useCallback((next: typeof draft) => {
    input.current?.replaceText(next.text);
    setDraft(next);
  }, []);

  useEffect(() => {
    const next = followSaved(draft, savedKeys);
    if (next !== draft) showDraft(next);
  }, [draft, savedKeys, showDraft]);

  const changeText = useCallback((text: string) => setDraft((current) => ({ ...current, text })), []);

  const changePrinciples = useCallback(
    async (principles: PstackSettings["principles"]) => {
      setFailure(null);
      if (!(await settings.save({ ...settings.values, principles }, settings.revision))) {
        setFailure({ field: "principles" });
      }
    },
    [settings],
  );

  const saveLabels = useCallback(async () => {
    setFailure(null);
    const plan = planLabelsSave(draft, settings.values);
    if (plan.kind === "conflict") {
      setFailure({ field: "labels", message: plan.message });
      return;
    }
    if (await settings.save(plan.values, settings.revision)) showDraft(openDraft(plan.values.excludeLabels));
    else setFailure({ field: "labels" });
  }, [settings, draft, showDraft]);

  const reload = useCallback(async () => {
    setFailure(null);
    showDraft(openDraft(settings.values.excludeLabels));
    await settings.reload();
  }, [settings, showDraft]);

  const errorFor = (field: Failure["field"]) =>
    failure?.field === field ? (failure.message ?? settings.saveError) : null;

  return (
    <SettingsSection title="Principles">
      <SettingsCard>
        <SettingsSelect
          label="Principle line"
          hint="On adds one line to each agent that opens. A top-level agent is told to read poteto-mode/SKILL.md, a child agent poteto-mode/worker.md."
          value={settings.values.principles}
          options={principleOptions}
          disabled={settings.saving}
          error={errorFor("principles")}
          onValueChange={(principles) => void changePrinciples(principles)}
        />
        <SettingsInput
          ref={input}
          label="Excluded label keys"
          hint="Comma-separated. An agent with a label whose key is listed gets no line from this plugin."
          initialValue={draft.text}
          placeholder="role, my-plugin.agent"
          disabled={settings.saving}
          error={errorFor("labels")}
          onChangeText={changeText}
        />
        <SettingsAction
          label="Save the excluded label keys"
          actionLabel="Save"
          disabled={settings.saving}
          onPress={() => void saveLabels()}
        />
        {failure ? (
          <SettingsAction
            label="Discard unsaved text and show the saved settings"
            actionLabel="Reload"
            disabled={settings.saving}
            onPress={() => void reload()}
          />
        ) : null}
      </SettingsCard>
    </SettingsSection>
  );
}

function RoleModels({ settings }: { settings: Ready }) {
  const inputs = useRef<Partial<Record<Role, SettingsInputHandle | null>>>({});
  const [draft, setDraft] = useState(() => openRoleModelsDraft(loadRoleModels(settings.values.roleModels).roles));
  // A refused save; `message` is set when the screen refused it before sending.
  const [failure, setFailure] = useState<{ message?: string } | null>(null);
  const raw = settings.values.roleModels;
  const { roles: saved, warnings } = useMemo(() => loadRoleModels(raw), [raw]);

  const showDraft = useCallback((next: RoleModelsDraft) => {
    for (const role of ROLES) inputs.current[role]?.replaceText(draftText(next, role));
    setDraft(next);
  }, []);

  useEffect(() => {
    const next = followSavedRoleModels(draft, saved);
    if (next !== draft) showDraft(next);
  }, [draft, saved, showDraft]);

  const changeText = useCallback(
    (role: Role, text: string) => setDraft((current) => ({ ...current, texts: { ...current.texts, [role]: text } })),
    [],
  );

  const save = useCallback(async () => {
    setFailure(null);
    const plan = planRoleModelsSave(draft, settings.values);
    if (plan.kind !== "save") {
      setFailure({ message: plan.message });
      return;
    }
    if (await settings.save(plan.values, settings.revision)) showDraft(openRoleModelsDraft(loadRoleModels(plan.values.roleModels).roles));
    else setFailure({});
  }, [settings, draft, showDraft]);

  const reload = useCallback(async () => {
    setFailure(null);
    showDraft(openRoleModelsDraft(loadRoleModels(settings.values.roleModels).roles));
    await settings.reload();
  }, [settings, showDraft]);

  return (
    <SettingsSection title="Role models">
      <SettingsCard>
        {ROLES.map((role) => (
          <SettingsInput
            key={role}
            ref={(handle) => {
              inputs.current[role] = handle;
            }}
            label={role}
            hint={`Empty uses pstack's default: ${formatRoleLine(DEFAULT_ROLE_MODELS[role])}`}
            initialValue={draftText(draft, role)}
            placeholder={formatRoleLine(DEFAULT_ROLE_MODELS[role])}
            disabled={settings.saving}
            onChangeText={(text) => changeText(role, text)}
          />
        ))}
        <SettingsAction
          label="Save the role models. Entries are <provider>/<model> <thinking> or inherit-parent, separated by commas."
          actionLabel="Save"
          disabled={settings.saving}
          error={failure ? (failure.message ?? settings.saveError) : null}
          onPress={() => void save()}
        />
        {failure ? (
          <SettingsAction
            label="Discard unsaved text and show the saved role models"
            actionLabel="Reload"
            disabled={settings.saving}
            onPress={() => void reload()}
          />
        ) : null}
        {warnings.map((warning) => (
          <SettingsRow key={warning} label="Warning" hint={warning} />
        ))}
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
      return (
        <>
          <Controls settings={settings} />
          <RoleModels settings={settings} />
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
