import { homedir } from "node:os";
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
import { applySettings as applyNow, type ApplyPaseo } from "./server/apply-settings.ts";
import { CODEX, isCodex, withPaseoGrants, type ProviderConfigs } from "./server/codex-tool-policy.ts";
import * as installer from "./server/install/run.ts";
import { paseoHomeFromEnv } from "./server/port-root.ts";
import type { OwnedSkills } from "./server/profiles.ts";
import { runSkillCommand, type SkillSender } from "./server/run-skill.ts";

export type { ApplyPaseo, OwnedSkills, SkillSender };

const LOG_PREFIX = "[paseo-pstack]";

/** The call the create hook makes. Paseo's `config.get()` returns the host's custom providers in `providers`. */
export type ConfigReader = { config: { get(): Promise<{ config: { providers?: ProviderConfigs | undefined } }> } };

/** Stands in for the upstream build until it is wired in, so Install fails before it touches anything. */
const buildNotWired: installer.BuildUpstream = async () => ({
  kind: "error",
  message: "paseo-pstack cannot build upstream pstack yet: the upstream build is not wired into the plugin.",
});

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

/** The plugin, given what it reads and builds outside Paseo's API. */
export function createPlugin({ ownedSkills, build }: { ownedSkills: OwnedSkills; build: installer.BuildUpstream }) {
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
    server.handle(runSkill, (input, { paseo }) => runSkillCommand({ input, paseo, home: homedir() }));

    return () => {};
  };
}

export default createPlugin({
  ownedSkills: () => installer.ownedSkills({ home: homedir() }),
  build: buildNotWired,
}) satisfies PluginServerContribution;
