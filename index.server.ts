import type {
  PluginHookPayload,
  PluginHookResult,
  PluginServerContribution,
  PluginSettings,
} from "@getpaseo/plugin/server";
import path from "node:path";
import { loadRoleModels, resolveRolePlans, type RolePlan, type Target } from "./shared/role-models.ts";
import { loadCoordinatorLabels, pstackSettings, type PstackSettings } from "./shared/settings.ts";
import { runSkill, type RunSkillInput, type RunSkillResult } from "./shared/run-skill.ts";
import { checkUpstream, type CheckUpstreamResult } from "./shared/upstream.ts";
import { readHost, type HostReader } from "./server/availability.ts";
import { CODEX, isCodex, withPaseoGrants, type ProviderConfigs } from "./server/codex-tool-policy.ts";
import { decideLine, lineText } from "./server/principle-line.ts";
import { findPortRoot, paseoHomeFromEnv, type PortRoot } from "./server/port-root.ts";
import { renderRoleModelsFile, writeRoleModelsFile } from "./server/role-models-file.ts";
import { runSkillCommand, type SkillSender } from "./server/run-skill.ts";
import { upstreamCommits } from "./server/upstream.ts";

export type { SkillSender };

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
  addHook(
    name: "agent.open.before",
    handler: (
      payload: PluginHookPayload<"agent.open.before">,
      context: { paseo: HostReader },
    ) => Promise<PluginHookResult<"agent.open.before">>,
  ): () => void;
  handle(contract: typeof checkUpstream, handler: () => Promise<CheckUpstreamResult>): void;
  handle(
    contract: typeof runSkill,
    handler: (input: RunSkillInput, context: { paseo: SkillSender }) => Promise<RunSkillResult>,
  ): void;
}

const targetsOf = (plans: readonly RolePlan[]): Target[] =>
  plans.flatMap((plan) => ("seats" in plan ? plan.seats : [plan.seat]).flatMap(({ first, fallbacks }) => [first, ...fallbacks]))
    .map(({ target }) => target);

/**
 * Writes the effective role models, with a mark for each target the host shows, and names the file
 * in the coordinator line. A failed or slow read of the host writes the file without marks.
 */
async function coordinatorLine({
  root,
  roleModels,
  childMode,
  agentId,
  paseo,
}: {
  root: PortRoot;
  roleModels: unknown;
  childMode: PstackSettings["childMode"];
  agentId: string;
  paseo: HostReader;
}) {
  const started = performance.now();
  const { roles, warnings } = loadRoleModels(roleModels);
  for (const warning of warnings) console.warn(`${LOG_PREFIX} agent ${agentId}: ${warning}`);
  // Every target the roles can open, for the providers whose models the read may need to list.
  const host = await readHost(paseo, targetsOf(resolveRolePlans(roles, [])));
  const read = performance.now() - started;
  if (host.kind === "failed") console.warn(`${LOG_PREFIX} agent ${agentId}: no availability marks: ${host.why}`);
  const profiles = host.kind === "read" ? host.host.profiles : [];
  const roleModelsFile = await writeRoleModelsFile({
    paseoHome: paseoHomeFromEnv(process.env),
    text: renderRoleModelsFile({ plans: resolveRolePlans(roles, profiles), host, warnings, childMode }),
  });
  console.info(
    `${LOG_PREFIX} agent ${agentId}: role models file written in ${Math.round(performance.now() - started)} ms, host read ${Math.round(read)} ms`,
  );
  return lineText({ role: "coordinator", root, roleModelsFile, childMode });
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

  server.addHook("agent.open.before", ({ request }, { paseo }) => serial(async () => {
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
              : await coordinatorLine({
                  root: found.root,
                  roleModels: state.values.roleModels,
                  childMode: state.values.childMode,
                  agentId: request.agentId,
                  paseo,
                });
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

  server.handle(checkUpstream, async () => {
    const found = await findPortRoot({ paseoHome: paseoHomeFromEnv(process.env) });
    if (found.kind !== "found") {
      // Paseo sends a handler's error text to the page, so the paths in the reason go only to the log.
      console.warn(`${LOG_PREFIX} check-upstream: ${found.kind === "missing" ? found.reason : "more than one installation"}`);
      throw new Error("paseo-pstack cannot find its installed folder, so it cannot check upstream pstack.");
    }
    // The plugin's folder holds pstack/, sync/ and pstack.pin.
    return upstreamCommits({ pluginRoot: path.dirname(found.root) });
  });

  return () => {};
}

export default contribute satisfies PluginServerContribution;
