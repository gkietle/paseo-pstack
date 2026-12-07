import type {
  PluginHookPayload,
  PluginHookResult,
  PluginServerContribution,
  PluginSettings,
} from "@getpaseo/plugin/server";
import { pstackSettings } from "./shared/settings.ts";
import { runSkill, type RunSkillInput, type RunSkillResult } from "./shared/run-skill.ts";
import { decideLine, lineText } from "./server/principle-line.ts";
import { findPortRoot, paseoHomeFromEnv } from "./server/port-root.ts";
import { runSkillCommand, type SkillSender } from "./server/run-skill.ts";

export type { SkillSender };

const LOG_PREFIX = "[paseo-pstack]";

/** The registrations this plugin uses. Paseo's full server context satisfies it. */
export interface PstackServer {
  registerSettings(definition: typeof pstackSettings): Pick<PluginSettings<typeof pstackSettings.schema>, "read">;
  addHook(
    name: "agent.open.before",
    handler: (payload: PluginHookPayload<"agent.open.before">) => Promise<PluginHookResult<"agent.open.before">>,
  ): () => void;
  handle(
    contract: typeof runSkill,
    handler: (input: RunSkillInput, context: { paseo: SkillSender }) => Promise<RunSkillResult>,
  ): void;
}

function contribute(server: PstackServer) {
  const settings = server.registerSettings(pstackSettings);

  server.addHook("agent.open.before", async ({ request }) => {
    // A throw here would fail the agent's open, so every failure adds no line and logs why.
    try {
      const state = await settings.read();
      if (state.status !== "ready") {
        console.warn(`${LOG_PREFIX} no line for agent ${request.agentId}: settings are invalid: ${state.error}`);
        return undefined;
      }
      const decision = decideLine({ settings: state.values, labels: request.labels });
      if (decision.kind === "none") return undefined;

      const found = await findPortRoot({ paseoHome: paseoHomeFromEnv(process.env) });
      switch (found.kind) {
        case "missing":
          console.warn(`${LOG_PREFIX} no line for agent ${request.agentId}: ${found.reason}`);
          return undefined;
        case "ambiguous":
          console.warn(
            `${LOG_PREFIX} no line for agent ${request.agentId}: ${found.candidates.length} installations match: ${found.candidates.join(", ")}`,
          );
          return undefined;
        case "found":
          return {
            ...request,
            appendSystemPrompt: [
              ...(request.appendSystemPrompt ?? []),
              lineText({ role: decision.role, root: found.root }),
            ],
          };
        default: {
          const exhaustive: never = found;
          return exhaustive;
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`${LOG_PREFIX} no line for agent ${request.agentId}: ${message}`);
      return undefined;
    }
  });

  server.handle(runSkill, (input, { paseo }) =>
    runSkillCommand({ input, paseo, paseoHome: paseoHomeFromEnv(process.env) }),
  );

  return () => {};
}

export default contribute satisfies PluginServerContribution;
