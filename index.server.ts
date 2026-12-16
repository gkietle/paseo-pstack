import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type {
  PluginHookPayload,
  PluginHookResult,
  PluginServerContribution,
  PluginSettings,
} from "@getpaseo/plugin/server";
import { pstackSettings } from "./shared/settings.ts";
import { applySettings, type ApplySettingsResult } from "./shared/apply-settings.ts";
import { runSkill, type RunSkillInput, type RunSkillResult } from "./shared/run-skill.ts";
import {
  installSkills,
  installStatus,
  type InstallSkillsInput,
  type InstallSkillsResult,
  type InstallStatusResult,
} from "./shared/install.ts";
import { checkUpstream, type CheckUpstreamResult } from "./shared/upstream.ts";
import { applySettings as applyNow, type ApplyPaseo } from "./server/apply-settings.ts";
import { CODEX, isCodex, withPaseoGrants, type ProviderConfigs } from "./server/codex-tool-policy.ts";
import * as installer from "./server/install/run.ts";
import { findPortRoot, paseoHomeFromEnv, PLUGIN_ID, type PortRoot } from "./server/port-root.ts";
import type { OwnedSkills } from "./server/profiles.ts";
import { runSkillCommand, type SkillSender } from "./server/run-skill.ts";
import { buildAt, upstreamCommits } from "./server/upstream.ts";

export type { ApplyPaseo, OwnedSkills, SkillSender };

const LOG_PREFIX = "[paseo-pstack]";

/** The call the create hook makes. Paseo's `config.get()` returns the host's custom providers in `providers`. */
export type ConfigReader = { config: { get(): Promise<{ config: { providers?: ProviderConfigs | undefined } }> } };

/** The registrations this plugin uses. Paseo's full server context satisfies it. */
export interface PstackServer {
  registerSettings(definition: typeof pstackSettings): Pick<PluginSettings<typeof pstackSettings.schema>, "read">;
  addHook(
    name: "agent.create.before",
    handler: (
      payload: PluginHookPayload<"agent.create.before">,
      context: { paseo: ConfigReader },
    ) => Promise<PluginHookResult<"agent.create.before">>,
  ): () => void;
  handle(contract: typeof installSkills, handler: (input: InstallSkillsInput) => Promise<InstallSkillsResult>): void;
  handle(contract: typeof installStatus, handler: () => Promise<InstallStatusResult>): void;
  handle(contract: typeof checkUpstream, handler: () => Promise<CheckUpstreamResult>): void;
  handle(
    contract: typeof applySettings,
    handler: (input: Record<string, never>, context: { paseo: ApplyPaseo }) => Promise<ApplySettingsResult>,
  ): void;
  // Last, so `Parameters<PstackServer["handle"]>` is this overload's.
  handle(
    contract: typeof runSkill,
    handler: (input: RunSkillInput, context: { paseo: SkillSender }) => Promise<RunSkillResult>,
  ): void;
}

/** What the plugin reads and builds outside Paseo's API. Tests pass stand-ins. */
export type PluginDeps = {
  ownedSkills: OwnedSkills;
  build: installer.BuildUpstream;
  upstream: () => Promise<CheckUpstreamResult>;
};

export function createPlugin({ ownedSkills, build, upstream }: PluginDeps) {
  return function contribute(server: PstackServer) {
    const settings = server.registerSettings(pstackSettings);

    // One apply at a time. `config.patch` replaces the whole profile list, and a call that read the
    // settings before a save could otherwise write its role models file after a call that read them after it.
    let queue: Promise<unknown> = Promise.resolve();
    server.handle(applySettings, (_input, { paseo }) => {
      const run = queue.then(() =>
        applyNow({ settings, paseo, paseoHome: paseoHomeFromEnv(process.env), home: homedir(), ownedSkills }),
      );
      queue = run.catch(() => undefined);
      return run;
    });

    // Codex asks a person before each call to an MCP tool unless its config approves the tool, and a
    // child gets no grant from its parent, so every Codex agent gets the grants when it is created.
    server.addHook("agent.create.before", async ({ request }, { paseo }) => {
      try {
        const { provider } = request.config;
        const providers = provider === CODEX ? {} : ((await paseo.config.get()).config.providers ?? {});
        // A caller that refuses every unmatched request chose the agent's whole allowlist, so it stays.
        if (!isCodex(provider, providers) || request.config.toolPolicy?.unmatched === "deny") return undefined;
        return { ...request, config: { ...request.config, toolPolicy: withPaseoGrants(request.config.toolPolicy) } };
      } catch {
        // A throw would fail the agent's creation. Paseo's error text can list every provider ID on the host, so the log gets fixed words.
        console.error(`${LOG_PREFIX} a new agent got no Paseo tool grants: the create hook failed`);
        return undefined;
      }
    });

    // Only this call writes skills: nothing installs when the plugin loads or an agent opens.
    server.handle(installSkills, ({ commit }) =>
      installer.installCommit({ commit, build, home: homedir(), paseoHome: paseoHomeFromEnv(process.env) }),
    );
    server.handle(installStatus, () => installer.installStatus({ home: homedir() }));
    server.handle(checkUpstream, upstream);
    server.handle(runSkill, (input, { paseo }) => runSkillCommand({ input, paseo, home: homedir() }));

    return () => {};
  };
}

/** The installed plugin folder, which holds the sync tool, its rules, the adapter and `pstack.pin`. */
async function pluginRoot(): Promise<{ kind: "found"; root: PortRoot } | { kind: "error"; message: string }> {
  const found = await findPortRoot({ paseoHome: paseoHomeFromEnv(process.env) });
  if (found.kind === "found") return found;
  // Paseo sends a handler's error text to the page, so the paths in the reason go only to the log.
  console.warn(`${LOG_PREFIX} ${found.kind === "missing" ? found.reason : "more than one installation of the plugin"}`);
  return { kind: "error", message: "paseo-pstack cannot find its installed folder, so it cannot build upstream pstack." };
}

export default createPlugin({
  ownedSkills: () => installer.ownedSkills({ home: homedir() }),
  async build(commit) {
    const root = await pluginRoot();
    if (root.kind === "error") return { kind: "error", message: `${root.message} The installed skills were not changed.` };
    // Each build gets its own folder here; the installer deletes it after the run.
    const workDir = path.join(paseoHomeFromEnv(process.env), "plugin-data", PLUGIN_ID, "builds");
    await mkdir(workDir, { recursive: true });
    return buildAt({ pluginRoot: root.root, commit, workDir });
  },
  async upstream() {
    const root = await pluginRoot();
    if (root.kind === "error") throw new Error(root.message);
    return upstreamCommits({ pluginRoot: root.root });
  },
}) satisfies PluginServerContribution;
