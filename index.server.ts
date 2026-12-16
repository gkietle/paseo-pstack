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
import { applySettings as applyNow, type ApplyPaseo } from "./server/apply-settings.ts";
import { CODEX, isCodex, withPaseoGrants, type ProviderConfigs } from "./server/codex-tool-policy.ts";
import { paseoHomeFromEnv } from "./server/port-root.ts";
import type { OwnedSkills } from "./server/profiles.ts";
import { runSkillCommand, type SkillSender } from "./server/run-skill.ts";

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
  handle(
    contract: typeof runSkill,
    handler: (input: RunSkillInput, context: { paseo: SkillSender }) => Promise<RunSkillResult>,
  ): void;
  handle(
    contract: typeof applySettings,
    handler: (input: Record<string, never>, context: { paseo: ApplyPaseo }) => Promise<ApplySettingsResult>,
  ): void;
}

/** The plugin, given what it reads outside Paseo's API. */
export function createPlugin({ ownedSkills }: { ownedSkills: OwnedSkills }) {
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

    server.handle(runSkill, (input, { paseo }) =>
      runSkillCommand({ input, paseo, paseoHome: paseoHomeFromEnv(process.env) }),
    );

    return () => {};
  };
}

export default createPlugin({ ownedSkills: async () => new Set() }) satisfies PluginServerContribution;
