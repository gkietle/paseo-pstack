import type { PluginHookPayload } from "@getpaseo/plugin/server";

type ToolPolicy = NonNullable<PluginHookPayload<"agent.create.before">["request"]["config"]["toolPolicy"]>;

/** The built-in provider that runs the Codex CLI. */
export const CODEX = "codex";

/** The name of the MCP server that Paseo gives every agent. */
export const PASEO_SERVER = "paseo";

/**
 * Paseo's own tools on that server, in the order of `BUILTIN_TOOL_METADATA` in Paseo 0.21.3. A
 * session gets only the groups the host turns on, so it can lack some of them; a grant for a tool
 * it lacks changes nothing. Tools that other plugins add to the server are not listed.
 */
export const PASEO_TOOLS = [
  "speak",
  "browser_list_hosts",
  "browser_list_tabs",
  "browser_new_tab",
  "browser_snapshot",
  "browser_click",
  "browser_fill",
  "browser_wait",
  "browser_type",
  "browser_keypress",
  "browser_navigate",
  "browser_back",
  "browser_forward",
  "browser_reload",
  "browser_screenshot",
  "browser_upload",
  "browser_hover",
  "browser_select",
  "browser_drag",
  "browser_logs",
  "browser_evaluate",
  "browser_scroll",
  "browser_resize",
  "browser_close_tab",
  "list_hosts",
  "create_workspace",
  "list_workspaces",
  "inspect_workspace",
  "archive_workspace",
  "rename_workspace",
  "update_workspace",
  "create_agent",
  "send_agent_prompt",
  "get_agent_status",
  "get_agent_activity",
  "list_agents",
  "cancel_agent",
  "archive_agent",
  "kill_agent",
  "update_agent",
  "set_agent_mode",
  "list_pending_permissions",
  "respond_to_permission",
  "list_providers",
  "list_models",
  "list_profiles",
  "inspect_provider",
  "list_workspace_scripts",
  "start_workspace_script",
  "stop_workspace_script",
  "list_terminals",
  "create_terminal",
  "kill_terminal",
  "capture_terminal",
  "send_terminal_keys",
  "create_schedule",
  "create_heartbeat",
  "delete_heartbeat",
  "list_schedules",
  "inspect_schedule",
  "pause_schedule",
  "resume_schedule",
  "delete_schedule",
  "update_schedule",
  "schedule_logs",
  "run_schedule_once",
  "subscribe_change_request",
  "unsubscribe_change_request",
] as const;

/**
 * The host's provider entries, as Paseo's `config.get()` returns them. Its type does not name
 * `extends`, but the entry of a custom provider keeps it.
 */
export type ProviderConfigs = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/**
 * Whether `provider` runs on Codex: the built-in provider, or a custom provider whose `extends`
 * leads to it through any number of custom providers.
 */
export function isCodex(provider: string, providers: ProviderConfigs): boolean {
  const seen = new Set<string>();
  let current: unknown = provider;
  while (typeof current === "string" && !seen.has(current)) {
    if (current === CODEX) return true;
    seen.add(current);
    current = providers[current]?.extends;
  }
  return false;
}

/** `policy` with a grant for every tool in `PASEO_TOOLS` that it does not grant yet, after the grants it holds. */
export function withPaseoGrants(policy: ToolPolicy | undefined): ToolPolicy {
  const preapproved = policy?.preapproved ?? [];
  const granted = new Set(preapproved.flatMap((ref) => (ref.kind === "mcp" && ref.server === PASEO_SERVER ? [ref.tool] : [])));
  const added = PASEO_TOOLS.filter((tool) => !granted.has(tool)).map((tool) => ({ kind: "mcp" as const, server: PASEO_SERVER, tool }));
  return { ...policy, preapproved: [...preapproved, ...added] };
}
