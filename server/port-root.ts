import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { z } from "zod";

export const PLUGIN_ID = "paseo-pstack";

/** The files Update reads from the installed plugin folder: the reviewed pin, the sync tool and the adapter it builds with. */
export const BUILD_INPUTS = ["pstack.pin", "sync/pstack_sync.py", "sync/rules.toml", "pstack/skills/pstack/docs/harness/paseo.md"] as const;

/** The absolute path of an installed plugin folder that holds every file in `BUILD_INPUTS`. */
export type PortRoot = string & { readonly __brand: "PortRoot" };

export type PortRootResult =
  | { kind: "found"; root: PortRoot }
  | { kind: "missing"; reason: string }
  | { kind: "ambiguous"; candidates: [PortRoot, PortRoot, ...PortRoot[]] };

function isPortRoot(candidate: string): candidate is PortRoot {
  return (
    path.isAbsolute(candidate) &&
    BUILD_INPUTS.every((file) => existsSync(path.join(candidate, file)))
  );
}

/** The same rule as Paseo's own `resolvePaseoHome`: `PASEO_HOME`, else `~/.paseo`. */
export function paseoHomeFromEnv(env: NodeJS.ProcessEnv): string {
  const raw = env.PASEO_HOME ?? "~/.paseo";
  const expanded = raw === "~" || raw.startsWith("~/") ? path.join(homedir(), raw.slice(1)) : raw;
  return path.resolve(expanded);
}

// Zod drops every key it does not name, so only `plugins` and each entry's `path` and
// `enabled` survive the parse. The rest of config.json is never kept or logged.
const ConfigPluginsSchema = z.object({ plugins: z.record(z.string(), z.unknown()).optional() });
const PluginEntrySchema = z.object({ path: z.string().min(1), enabled: z.boolean().optional() });
const ManifestIdSchema = z.object({ id: z.string() });

async function readJson(file: string): Promise<unknown> {
  // JSON.parse errors can quote the file's text, so callers report only that parsing failed.
  return JSON.parse(await readFile(file, "utf8"));
}

async function manifestId(directory: string): Promise<string | null> {
  try {
    const parsed = ManifestIdSchema.safeParse(await readJson(path.join(directory, "paseo-plugin.json")));
    return parsed.success ? parsed.data.id : null;
  } catch {
    return null;
  }
}

/**
 * Finds this plugin's installed folder from Paseo's `config.json`.
 * Paseo gives a plugin no path to its own folder, and this file is not a public contract.
 */
export async function findPortRoot({ paseoHome }: { paseoHome: string }): Promise<PortRootResult> {
  const configFile = path.join(paseoHome, "config.json");
  let config: unknown;
  try {
    config = await readJson(configFile);
  } catch (error) {
    const code = error instanceof Error && "code" in error ? String(error.code) : "invalid JSON";
    return { kind: "missing", reason: `cannot read ${configFile} (${code})` };
  }
  const parsed = ConfigPluginsSchema.safeParse(config);
  if (!parsed.success) return { kind: "missing", reason: `${configFile} has no plugins object` };

  const roots: PortRoot[] = [];
  for (const entry of Object.values(parsed.data.plugins ?? {})) {
    const source = PluginEntrySchema.safeParse(entry);
    if (!source.success || source.data.enabled === false) continue;
    const directory = path.resolve(source.data.path);
    if ((await manifestId(directory)) !== PLUGIN_ID) continue;
    if (isPortRoot(directory)) roots.push(directory);
  }

  const [first, second, ...rest] = roots;
  if (first === undefined) {
    return {
      kind: "missing",
      reason: `no enabled plugin in ${configFile} has id ${PLUGIN_ID} and ${BUILD_INPUTS.join(", ")}`,
    };
  }
  if (second === undefined) return { kind: "found", root: first };
  return { kind: "ambiguous", candidates: [first, second, ...rest] };
}
