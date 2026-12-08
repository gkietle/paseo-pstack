import type {
  PluginHookPayload,
  PluginHookResult,
  PluginServerContribution,
  PluginSettings,
} from "@getpaseo/plugin/server";
import { loadRoleModels, resolveRoleModels } from "./shared/role-models.ts";
import { loadCoordinatorLabels, pstackSettings } from "./shared/settings.ts";
import { runSkill, type RunSkillInput, type RunSkillResult } from "./shared/run-skill.ts";
import { decideLine, lineText } from "./server/principle-line.ts";
import { findPortRoot, paseoHomeFromEnv, type PortRoot } from "./server/port-root.ts";
import { renderRoleModelsFile, writeRoleModelsFile } from "./server/role-models-file.ts";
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

/** Writes the effective role models and names the file in the coordinator line. */
async function coordinatorLine({ root, roleModels, agentId }: { root: PortRoot; roleModels: unknown; agentId: string }) {
  const { roles, warnings } = loadRoleModels(roleModels);
  for (const warning of warnings) console.warn(`${LOG_PREFIX} agent ${agentId}: ${warning}`);
  const roleModelsFile = await writeRoleModelsFile({
    paseoHome: paseoHomeFromEnv(process.env),
    text: renderRoleModelsFile({ roles: resolveRoleModels(roles), warnings }),
  });
  return lineText({ role: "coordinator", root, roleModelsFile });
}

function contribute(server: PstackServer) {
  const settings = server.registerSettings(pstackSettings);

  // One open at a time reads the settings and writes the role models file. Otherwise an open that
  // read the settings before a save could write its file after an open that read them after it.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const pending = queue.then(work);
    queue = pending.catch(() => undefined);
    return pending;
  };

  server.addHook("agent.open.before", ({ request }) => serial(async () => {
    // A throw here would fail the agent's open, so every failure adds no line and logs why.
    try {
      const state = await settings.read();
      if (state.status !== "ready") {
        console.warn(`${LOG_PREFIX} no line for agent ${request.agentId}: settings are invalid: ${state.error}`);
        return undefined;
      }
      const decision = decideLine({
        settings: state.values,
        labels: request.labels,
        workspaceId: request.workspaceId,
        title: request.title,
      });
      if (decision.kind === "none") {
        // A helper is expected, not a fault, but this line is the one trace that the rule ran.
        if (decision.reason === "helper-agent") {
          console.info(`${LOG_PREFIX} no line for agent ${request.agentId}: helper agent "${request.title}"`);
        }
        return undefined;
      }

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
        case "found": {
          for (const warning of loadCoordinatorLabels(state.values.coordinatorLabels).warnings) {
            console.warn(`${LOG_PREFIX} agent ${request.agentId}: ${warning}`);
          }
          const line =
            decision.role === "worker"
              ? lineText({ role: "worker", root: found.root })
              : await coordinatorLine({ root: found.root, roleModels: state.values.roleModels, agentId: request.agentId });
          return { ...request, appendSystemPrompt: [...(request.appendSystemPrompt ?? []), line] };
        }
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
  }));

  server.handle(runSkill, (input, { paseo }) =>
    runSkillCommand({ input, paseo, paseoHome: paseoHomeFromEnv(process.env) }),
  );

  return () => {};
}

export default contribute satisfies PluginServerContribution;
