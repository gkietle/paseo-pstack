import type { PluginServerContext } from "@getpaseo/plugin/server";

/** The line this fixture adds to every agent that opens. */
export const ORDERING_LINE = "ordering-check: this line comes from the plugin ordering-check.";

// The ID "ordering-check" sorts before "paseo-pstack", so Paseo runs this hook first and
// this line comes before paseo-pstack's line in appendSystemPrompt.
export default function contribute(server: PluginServerContext) {
  server.addHook("agent.open.before", async ({ request }) => ({
    ...request,
    appendSystemPrompt: [...(request.appendSystemPrompt ?? []), ORDERING_LINE],
  }));
  return () => {};
}
