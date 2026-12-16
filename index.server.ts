import type { PluginServerContribution, PluginSettings } from "@getpaseo/plugin/server";
import { pstackSettings } from "./shared/settings.ts";
import { runSkill, type RunSkillInput, type RunSkillResult } from "./shared/run-skill.ts";
import { paseoHomeFromEnv } from "./server/port-root.ts";
import { runSkillCommand, type SkillSender } from "./server/run-skill.ts";

export type { SkillSender };

/** The registrations this plugin uses. Paseo's full server context satisfies it. */
export interface PstackServer {
  registerSettings(definition: typeof pstackSettings): Pick<PluginSettings<typeof pstackSettings.schema>, "read">;
  handle(
    contract: typeof runSkill,
    handler: (input: RunSkillInput, context: { paseo: SkillSender }) => Promise<RunSkillResult>,
  ): void;
}

function contribute(server: PstackServer) {
  server.registerSettings(pstackSettings);

  server.handle(runSkill, (input, { paseo }) =>
    runSkillCommand({ input, paseo, paseoHome: paseoHomeFromEnv(process.env) }),
  );

  return () => {};
}

export default contribute satisfies PluginServerContribution;
