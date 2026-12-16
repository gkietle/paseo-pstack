import { homedir } from "node:os";
import type { PluginServerContribution, PluginSettings } from "@getpaseo/plugin/server";
import { pstackSettings } from "./shared/settings.ts";
import { applySettings, type ApplySettingsResult } from "./shared/apply-settings.ts";
import { runSkill, type RunSkillInput, type RunSkillResult } from "./shared/run-skill.ts";
import { applySettings as applyNow, type ApplyPaseo } from "./server/apply-settings.ts";
import { paseoHomeFromEnv } from "./server/port-root.ts";
import type { OwnedSkills } from "./server/profiles.ts";
import { runSkillCommand, type SkillSender } from "./server/run-skill.ts";

export type { ApplyPaseo, OwnedSkills, SkillSender };

/** The registrations this plugin uses. Paseo's full server context satisfies it. */
export interface PstackServer {
  registerSettings(definition: typeof pstackSettings): Pick<PluginSettings<typeof pstackSettings.schema>, "read">;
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

    server.handle(runSkill, (input, { paseo }) =>
      runSkillCommand({ input, paseo, paseoHome: paseoHomeFromEnv(process.env) }),
    );

    return () => {};
  };
}

export default createPlugin({ ownedSkills: async () => new Set() }) satisfies PluginServerContribution;
