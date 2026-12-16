import { useCallback, useEffect, useMemo, useState } from "react";
import { Text } from "react-native";
import { usePaseo, useRpc, useSettings, type PluginSurfaceProps, type SettingsState } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsRow, SettingsSection, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { PROFILE_IDS, applySettings, type ApplySettingsResult } from "../shared/apply-settings.ts";
import { installSkills, installStatus, type InstallSkillsResult, type InstallStatusResult } from "../shared/install.ts";
import { pstackSettings, type PstackSettings } from "../shared/settings.ts";
import { applyAfterWrite } from "./apply-after-write.ts";
import { RoleModelsSection } from "./role-model-cards.tsx";
import { profileOutcome, profileText, shortPin, skillGroups, type ProfileEntry } from "./status-text.ts";

type Ready = Extract<SettingsState<typeof pstackSettings.schema>, { status: "ready" }>;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

type Apply =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "done"; result: ApplySettingsResult }
  | { kind: "failed"; message: string };

/** Calls apply-settings and keeps what the last call returned. */
function useApply() {
  const call = useRpc(applySettings);
  const [state, setState] = useState<Apply>({ kind: "idle" });
  const apply = useCallback(async () => {
    setState({ kind: "running" });
    try {
      setState({ kind: "done", result: await call({}) });
    } catch (error) {
      setState({ kind: "failed", message: errorText(error) });
    }
  }, [call]);
  return { state, apply };
}

type Install = { kind: "idle" } | { kind: "running" } | { kind: "done"; result: InstallSkillsResult } | { kind: "failed"; message: string };

/** The pins, the Install or Update button, and what the last install did. A successful install applies the settings. */
function SkillsSection({ onInstalled }: { onInstalled(): void }) {
  const readStatus = useRpc(installStatus);
  const runInstall = useRpc(installSkills);
  const [status, setStatus] = useState<{ kind: "read"; status: InstallStatusResult } | { kind: "failed"; message: string } | null>(null);
  const [install, setInstall] = useState<Install>({ kind: "idle" });

  const refresh = useCallback(async () => {
    try {
      setStatus({ kind: "read", status: await readStatus({}) });
    } catch (error) {
      setStatus({ kind: "failed", message: errorText(error) });
    }
  }, [readStatus]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const press = useCallback(async () => {
    setInstall({ kind: "running" });
    try {
      const result = await runInstall({});
      setInstall({ kind: "done", result });
      if (result.kind === "done") onInstalled();
    } catch (error) {
      setInstall({ kind: "failed", message: errorText(error) });
    }
    await refresh();
  }, [runInstall, onInstalled, refresh]);

  const read = status?.kind === "read" ? status.status : null;
  const installed = read?.installedPin ?? null;
  const shipped = read?.shippedPin ?? null;
  const action =
    installed === null
      ? { hint: "Copies the pstack skills that ship with this plugin into your skills folder.", label: "Install" }
      : installed === shipped
        ? { hint: "The installed pstack skills match the version in this plugin.", label: "Reinstall" }
        : { hint: "Replaces the installed pstack skills with the version in this plugin.", label: "Update" };
  const installError = install.kind === "failed" ? install.message : install.kind === "done" && install.result.kind === "error" ? install.result.message : null;

  return (
    <SettingsSection title="pstack skills">
      <SettingsCard>
        {status === null ? <SettingsRow label="Reading the installed version" /> : null}
        {status?.kind === "failed" ? <SettingsRow label="Installed version" error={`Could not read it: ${status.message}`} /> : null}
        {read ? (
          <>
            <SettingsRow label="Version in this plugin" hint={shipped === null ? "Unknown" : `pstack at ${shortPin(shipped)}`} />
            <SettingsRow
              label="Installed version"
              hint={
                installed === null
                  ? `Not installed in ${read.target}`
                  : `pstack at ${shortPin(installed)}${read.installedAt ? `, installed ${read.installedAt}` : ""}, in ${read.target}`
              }
            />
          </>
        ) : null}
        <SettingsAction
          label={install.kind === "running" ? "Installing the pstack skills" : action.hint}
          actionLabel={action.label}
          disabled={install.kind === "running" || status === null}
          error={installError}
          onPress={() => void press()}
        />
        {install.kind === "done" && install.result.kind === "done" ? (
          <>
            {skillGroups(install.result.skills).map(({ label, names }) => (
              <SettingsRow key={label} label={label} hint={names.join(", ")} />
            ))}
            {install.result.backup ? (
              <SettingsRow label="Backup" hint={`The files this install replaced are in ${install.result.backup}`} />
            ) : null}
          </>
        ) : null}
      </SettingsCard>
    </SettingsSection>
  );
}

const childModeOptions = [
  { label: "No wider than the coordinator", value: "no-wider" },
  { label: "Full access", value: "full-access" },
] as const satisfies readonly { label: string; value: PstackSettings["childMode"] }[];

/** The child mode menu. A change saves at once. */
function ChildModeSection({ settings }: { settings: Ready }) {
  const [failed, setFailed] = useState(false);

  const change = useCallback(
    async (childMode: PstackSettings["childMode"]) => {
      setFailed(false);
      if (!(await settings.save({ ...settings.values, childMode }, settings.revision))) setFailed(true);
    },
    [settings],
  );

  const reload = useCallback(async () => {
    setFailed(false);
    await settings.reload();
  }, [settings]);

  return (
    <SettingsSection title="Child agents">
      <SettingsCard>
        <SettingsSelect
          label="Child agent mode"
          hint="The permission mode that the role models file asks for each child agent. No wider than the coordinator picks the coordinator's own mode for a child on its provider, else the highest mode whose permission tier is no higher than the coordinator's own, or the provider's default mode when none fits. Full access picks the mode that runs without permission prompts, where the child's provider has one. This setting also sets the mode of the poteto-agent profile. Full access gives that profile the mode that runs without permission prompts. No wider gives it a mode that edits files without asking and asks before other tools."
          value={settings.values.childMode}
          options={childModeOptions}
          disabled={settings.saving}
          error={failed ? settings.saveError : null}
          onValueChange={(next) => void change(next)}
        />
        {failed ? (
          <SettingsAction label="Show the saved settings" actionLabel="Reload" disabled={settings.saving} onPress={() => void reload()} />
        ) : null}
      </SettingsCard>
    </SettingsSection>
  );
}

/** The plugin's profiles as Paseo's config holds them, read again after each apply. */
function useProfiles(apply: Apply) {
  const paseo = usePaseo();
  const [profiles, setProfiles] = useState<{ kind: "read"; entries: readonly ProfileEntry[] } | { kind: "failed"; message: string } | null>(null);
  useEffect(() => {
    if (apply.kind === "running") return;
    let live = true;
    paseo.config.get().then(
      ({ config }) => {
        // Only the fields the page shows.
        const entries = (config.agentProfiles ?? []).map(({ id, provider, model, modeId, thinkingOptionId, notes }) => ({
          id,
          provider,
          model,
          modeId,
          thinkingOptionId,
          notes,
        }));
        if (live) setProfiles({ kind: "read", entries });
      },
      (error: unknown) => {
        if (live) setProfiles({ kind: "failed", message: errorText(error) });
      },
    );
    return () => {
      live = false;
    };
  }, [paseo, apply]);
  return profiles;
}

/** The role models file and the two profiles: what they are now, and what the last apply did. Read only. */
function WrittenSection({ apply }: { apply: Apply }) {
  const profiles = useProfiles(apply);
  const result = apply.kind === "done" ? apply.result : null;
  const file = result?.roleModelsFile;

  let fileHint = "This page writes it at each save and after each install.";
  let fileError: string | null = null;
  if (apply.kind === "running") fileHint = "Writing the role models file and the profiles.";
  if (apply.kind === "failed") fileError = `Paseo saved the settings, but the plugin could not apply them. ${apply.message}`;
  if (file?.kind === "written") {
    fileHint = file.noMarks === null ? `Written to ${file.path}` : `Written to ${file.path}, with no availability marks: ${file.noMarks}`;
  }
  if (file?.kind === "error") fileError = file.message;

  return (
    <SettingsSection title="Written by this page">
      <SettingsCard>
        <SettingsRow label="Role models file" hint={fileHint} error={fileError} />
        {PROFILE_IDS.map((id) => {
          const outcome = result?.profiles.find((profile) => profile.id === id);
          const now =
            profiles === null
              ? "Reading Paseo's profiles."
              : profiles.kind === "failed"
                ? `Could not read Paseo's profiles: ${profiles.message}`
                : profileText(profiles.entries.find((entry) => entry.id === id));
          const last = outcome ? profileOutcome(outcome) : null;
          return (
            <SettingsRow
              key={id}
              label={`Agent profile ${id}`}
              hint={last ? `${now} ${last.hint}` : now}
              error={last?.error ?? null}
            />
          );
        })}
      </SettingsCard>
    </SettingsSection>
  );
}

function SettingsBody({ settings, theme, compact }: { settings: SettingsState<typeof pstackSettings.schema> } & Pick<PluginSurfaceProps, "theme"> & { compact: boolean }) {
  const textStyle = useMemo(() => ({ color: theme.colors.foreground }), [theme]);
  switch (settings.status) {
    case "loading":
      return <Text style={textStyle}>Loading settings</Text>;
    case "ready":
      return (
        <>
          <RoleModelsSection settings={settings} theme={theme} compact={compact} />
          <ChildModeSection settings={settings} />
        </>
      );
    case "error":
    case "invalid":
      return (
        <SettingsSection title="pstack settings">
          <Text style={textStyle}>{settings.error}</Text>
          <SettingsAction label="Try again" actionLabel="Reload" onPress={settings.reload} />
          {settings.status === "invalid" ? (
            <SettingsAction label="Restore default settings" actionLabel="Reset" onPress={() => void settings.reset()} />
          ) : null}
        </SettingsSection>
      );
    default: {
      const exhaustive: never = settings;
      return exhaustive;
    }
  }
}

/**
 * The skills install, the settings, and what the page wrote. The install and its results need no
 * settings. Each write of the settings and each install applies them.
 */
export function SettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const { state: apply, apply: runApply } = useApply();
  const onApply = useCallback(() => void runApply(), [runApply]);
  const stored = useSettings(pstackSettings);
  const settings = useMemo(() => applyAfterWrite(stored, onApply), [stored, onApply]);
  return (
    <>
      <SkillsSection onInstalled={onApply} />
      <SettingsBody settings={settings} theme={theme} compact={layout.compact} />
      <WrittenSection apply={apply} />
    </>
  );
}
