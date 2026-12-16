import type { PluginSettings } from "@getpaseo/plugin/server";
import type { ApplySettingsResult } from "../shared/apply-settings.ts";
import { loadRoleModels, resolveRolePlans, type RolePlan, type Target } from "../shared/role-models.ts";
import type { pstackSettings } from "../shared/settings.ts";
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

/** Writes the effective role models, with a mark for each target the host shows. A failed or slow host read writes it without marks. */
async function applyRoleModels(settings: SettingsReader, paseo: HostReader, paseoHome: string): Promise<ApplySettingsResult["roleModelsFile"]> {
  try {
    const state = await settings.read();
    if (state.status !== "ready") return { kind: "error", message: `The saved settings are invalid: ${state.error}` };
    const { roles, warnings } = loadRoleModels(state.values.roleModels);
    for (const warning of warnings) console.warn(`${LOG_PREFIX} ${warning}`);
    // Every target the roles can open, for the providers whose models the read may need to list.
    const host = await readHost(paseo, targetsOf(resolveRolePlans(roles, [])));
    if (host.kind === "failed") console.warn(`${LOG_PREFIX} no availability marks: ${host.why}`);
    const profiles = host.kind === "read" ? host.host.profiles : [];
    const path = await writeRoleModelsFile({
      paseoHome,
      text: renderRoleModelsFile({ plans: resolveRolePlans(roles, profiles), host, warnings }),
    });
    return { kind: "written", path, noMarks: host.kind === "failed" ? host.why : null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`${LOG_PREFIX} the role models file was not written: ${message}`);
    return { kind: "error", message };
  }
}

/**
 * Writes the profiles first, so the role models file marks a `profile:` entry for them as available.
 * Callers run one call at a time: `config.patch` replaces the whole profile list.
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
  const profiles = await writeProfiles({ paseo, home, ownedSkills });
  return { roleModelsFile: await applyRoleModels(settings, paseo, paseoHome), profiles };
}
