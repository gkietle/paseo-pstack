import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { formatEntry, type ResolvedRole } from "../shared/role-models.ts";
import { PLUGIN_ID } from "./port-root.ts";

/** The absolute path of a role models file that exists. */
export type RoleModelsFile = string & { readonly __brand: "RoleModelsFile" };

/**
 * Paseo gives a plugin no data folder. Other plugins keep theirs under
 * `<paseo home>/plugin-data/<id>/`, apart from the installed folder and Paseo's settings store.
 */
export function roleModelsFilePath(paseoHome: string): string {
  return path.join(paseoHome, "plugin-data", PLUGIN_ID, "role-models.md");
}

function isRoleModelsFile(candidate: string): candidate is RoleModelsFile {
  return path.isAbsolute(candidate) && existsSync(candidate);
}

export function renderRoleModelsFile({ roles, warnings }: { roles: readonly ResolvedRole[]; warnings: readonly string[] }): string {
  const lines = [
    "# pstack role models",
    "",
    "paseo-pstack writes this file from its `roleModels` setting each time an agent opens with the coordinator line. Do not edit it. Change the setting on the plugin's settings screen in the Paseo app, or in its settings file.",
    "",
    "Each line below takes the place of that role's line in `pstack-models.mdc`. Open each child agent with `create_agent`. Put `<provider>/<model>` in `provider` and the thinking level in `settings.thinkingOptionId`. `inherit-parent` means your own provider and model. A panel role, `arena runners` or `interrogate reviewers`, runs one child per entry. `arena cross-judge pool` lists the judges in the order to try them. Every other role has one entry. `(default)` marks pstack's default, and `(setting)` marks the user's choice.",
    "",
    ...roles.map(({ role, source, entries }) => `${role}: ${entries.map(formatEntry).join(", ")} (${source})`),
  ];
  if (warnings.length > 0) lines.push("", "## Warnings", "", ...warnings.map((warning) => `- ${warning}`));
  return `${lines.join("\n")}\n`;
}

async function currentText(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}

/**
 * Writes the file through a temporary file and a rename, so a reader never sees half of it.
 * Equal bytes are not written again. Callers serialize calls, so the last call's text stays.
 */
export async function writeRoleModelsFile({ paseoHome, text }: { paseoHome: string; text: string }): Promise<RoleModelsFile> {
  const target = roleModelsFilePath(paseoHome);
  if ((await currentText(target)) !== text) {
    await mkdir(path.dirname(target), { recursive: true });
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, text);
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  if (!isRoleModelsFile(target)) throw new Error(`${target} is missing after the write`);
  return target;
}
