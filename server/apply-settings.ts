import type { PluginSettings } from "@getpaseo/plugin/server";
import type { ApplySettingsResult } from "../shared/apply-settings.ts";
import { loadRoleModels, resolveRolePlans, type RolePlan, type Target } from "../shared/role-models.ts";
import { pstackSettings, type PstackSettings } from "../shared/settings.ts";
import { readHost, type HostReader } from "./availability.ts";
import { writeProfiles, type OwnedSkills, type ProfileWriter } from "./profiles.ts";
import { renderRoleModelsFile, writeRoleModelsFile } from "./role-models-file.ts";

const LOG_PREFIX = "[paseo-pstack]";

export type ApplyPaseo = HostReader & ProfileWriter;
type SettingsReader = Pick<PluginSettings<typeof pstackSettings.schema>, "read">;

const targetsOf = (plans: readonly RolePlan[]): Target[] =>
  plans
    .flatMap((plan) => ("seats" in plan ? plan.seats : [plan.seat]).flatMap(({ first, fallbacks }) => [first, ...fallbacks]))
    .map(({ target }) => target);

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function readSettings(settings: SettingsReader): Promise<{ kind: "ready"; values: PstackSettings } | { kind: "error"; message: string }> {
  try {
    const state = await settings.read();
    if (state.status === "ready") return { kind: "ready", values: state.values };
    return { kind: "error", message: `The saved settings are invalid: ${state.error}` };
  } catch (error) {
    return { kind: "error", message: `Could not read the saved settings: ${errorMessage(error)}` };
  }
}

/** Writes the effective role models, with a mark for each target the host shows. A failed or slow host read writes it without marks. */
async function applyRoleModels(values: PstackSettings, paseo: HostReader, paseoHome: string): Promise<ApplySettingsResult["roleModelsFile"]> {
  try {
    const { roles, warnings } = loadRoleModels(values.roleModels);
    for (const warning of warnings) console.warn(`${LOG_PREFIX} ${warning}`);
    // Every target the roles can open, for the providers whose models the read may need to list.
    const host = await readHost(paseo, targetsOf(resolveRolePlans(roles, [])));
    if (host.kind === "failed") console.warn(`${LOG_PREFIX} no availability marks: ${host.why}`);
    const profiles = host.kind === "read" ? host.host.profiles : [];
    const path = await writeRoleModelsFile({
      paseoHome,
      text: renderRoleModelsFile({ plans: resolveRolePlans(roles, profiles), host, warnings, childMode: values.childMode }),
    });
    return { kind: "written", path, noMarks: host.kind === "failed" ? host.why : null };
  } catch (error) {
    const message = errorMessage(error);
    console.error(`${LOG_PREFIX} the role models file was not written: ${message}`);
    return { kind: "error", message };
  }
}

/**
 * Writes the profiles first, so the host read for the role models file sees what that write left. A
 * `profile:` entry for a written profile is marked available, and for a removed one `profile missing`.
 * Saved settings that cannot be read write the profiles with the default `childMode`, the narrower
 * one, and no role models file. Callers run one call at a time: `config.patch` replaces the whole
 * profile list.
 */
export async function applySettings({
  settings,
  paseo,
  paseoHome,
  home,
  ownedSkills,
}: {
  settings: SettingsReader;
  paseo: ApplyPaseo;
  paseoHome: string;
  home: string;
  ownedSkills: OwnedSkills;
}): Promise<ApplySettingsResult> {
  const read = await readSettings(settings);
  const childMode = read.kind === "ready" ? read.values.childMode : pstackSettings.schema.parse({}).childMode;
  const profiles = await writeProfiles({ paseo, home, ownedSkills, childMode });
  if (read.kind === "error") console.error(`${LOG_PREFIX} the role models file was not written: ${read.message}`);
  const roleModelsFile = read.kind === "ready" ? await applyRoleModels(read.values, paseo, paseoHome) : read;
  return { roleModelsFile, profiles };
}
