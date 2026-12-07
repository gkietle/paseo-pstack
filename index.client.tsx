import type { PluginClientContext } from "@getpaseo/plugin/client";
import { SettingsScreen } from "./client/settings-screen.tsx";
import { runSkill } from "./shared/run-skill.ts";

export default function contribute(client: PluginClientContext) {
  client.addSettingsScreen({
    id: "principles",
    title: "Principles",
    icon: "SlidersHorizontal",
    Component: SettingsScreen,
  });
  client.addSlashCommand({
    name: "paseo-pstack",
    description: "Run a pstack skill in this agent",
    argumentHint: "<skill> [args]",
    context: "agent",
    async onSubmit({ args, agent, rpc }) {
      const result = await rpc(runSkill, { agentId: agent.id, args });
      // Paseo shows a rejected onSubmit as an error toast.
      if (result.kind === "error") throw new Error(result.message);
    },
  });
  return () => {};
}
