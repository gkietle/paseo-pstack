import { useCallback, useEffect, useMemo, useState } from "react";
import { Text } from "react-native";
import { usePaseo, useRpc, useSettings, type PluginSurfaceProps, type SettingsState } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsRow, SettingsSection, SettingsSelect } from "@getpaseo/plugin/client/ui";
import { PROFILE_IDS, applySettings, type ApplySettingsResult } from "../shared/apply-settings.ts";
import { installSkills, installStatus, type InstallSkillsResult } from "../shared/install.ts";
import { checkUpstream } from "../shared/upstream.ts";
import { pstackSettings, type PstackSettings } from "../shared/settings.ts";
import { applyAfterWrite } from "./apply-after-write.ts";
import { RoleModelsSection } from "./role-model-cards.tsx";
import {
  installPlan,
  installedLine,
  profileOutcome,
  profileText,
  shortSha,
  skillGroups,
  upstreamLine,
  reviewedLine,
  offersReviewed,
  type Installed,
  type ProfileEntry,
  type Upstream,
} from "./status-text.ts";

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

type Install =
  | { kind: "idle" }
  | { kind: "running"; commit: string }
  | { kind: "done"; result: InstallSkillsResult }
  | { kind: "failed"; message: string };

/**
 * The newest upstream commit, the installed commit, Refresh, the Install or Update button, and what
 * the last install did. Opening the section checks upstream. A successful install applies the settings.
 */
function SkillsSection({ onInstalled }: { onInstalled(): void }) {
  const check = useRpc(checkUpstream);
  const readStatus = useRpc(installStatus);
  const runInstall = useRpc(installSkills);
  const [upstream, setUpstream] = useState<Upstream>({ kind: "checking" });
  const [installed, setInstalled] = useState<Installed>({ kind: "reading" });
  const [install, setInstall] = useState<Install>({ kind: "idle" });

  const readInstalled = useCallback(async () => {
    setInstalled({ kind: "reading" });
    try {
      setInstalled({ kind: "read", status: await readStatus({}) });
    } catch (error) {
      setInstalled({ kind: "error", message: errorText(error) });
    }
  }, [readStatus]);

  const refresh = useCallback(async () => {
    setUpstream({ kind: "checking" });
    const checked = check({}).then(
      (result): Upstream => ({ kind: "checked", result }),
      (error: unknown): Upstream => ({ kind: "error", message: errorText(error) }),
    );
    await Promise.all([checked.then(setUpstream), readInstalled()]);
  }, [check, readInstalled]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const press = useCallback(
    async (commit: string) => {
      setInstall({ kind: "running", commit });
      try {
        const result = await runInstall({ commit });
        setInstall({ kind: "done", result });
        if (result.kind === "done") onInstalled();
      } catch (error) {
        setInstall({ kind: "failed", message: errorText(error) });
      }
      await readInstalled();
    },
    [runInstall, onInstalled, readInstalled],
  );

  const busy = upstream.kind === "checking" || installed.kind === "reading" || install.kind === "running";
  const plan = installPlan(upstream, installed, busy);
  const reviewedPlan = installPlan(upstream, installed, busy, "reviewed");
  const upstreamRow = upstreamLine(upstream);
  const reviewedRow = reviewedLine(upstream);
  const installedRow = installedLine(installed);
  const installError =
    install.kind === "failed" ? install.message : install.kind === "done" && install.result.kind === "error" ? install.result.message : null;
  const done = install.kind === "done" && install.result.kind === "done" ? install.result : null;

  return (
    <SettingsSection title="pstack skills">
      <SettingsCard>
        <SettingsRow label="Newest upstream commit" hint={upstreamRow.hint} error={upstreamRow.error} />
        <SettingsRow label="Reviewed commit" hint={reviewedRow.hint} error={reviewedRow.error} />
        <SettingsRow label="Installed commit" hint={installedRow.hint} error={installedRow.error} />
        <SettingsAction
          label="Check upstream and the installed commit again"
          actionLabel="Refresh"
          disabled={busy}
          onPress={() => void refresh()}
        />
        <SettingsAction
          label={install.kind === "running" ? `Installing pstack at ${shortSha(install.commit)}. This fetches and builds upstream.` : plan.hint}
          actionLabel={plan.label}
          disabled={plan.commit === null}
          error={installError}
          onPress={() => {
            if (plan.commit !== null) void press(plan.commit);
          }}
        />
        {offersReviewed(upstream) ? (
          <SettingsAction
            label={reviewedPlan.hint}
            actionLabel={`${reviewedPlan.label} reviewed`}
            disabled={reviewedPlan.commit === null}
            onPress={() => {
              if (reviewedPlan.commit !== null) void press(reviewedPlan.commit);
            }}
          />
        ) : null}
        {done ? (
          <>
            {skillGroups(done.skills).map(({ label, names }) => (
              <SettingsRow key={label} label={label} hint={names.join(", ")} />
            ))}
            {done.backup ? <SettingsRow label="Backup" hint={`The files this install replaced are in ${done.backup}`} /> : null}
            {(done.warnings ?? []).map((warning) => (
              <SettingsRow key={warning} label="Warning" hint={warning} />
            ))}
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
