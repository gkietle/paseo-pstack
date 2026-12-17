#!/usr/bin/env node
// Reads or saves the settings of paseo-pstack on the daemon in $PASEO_HOME, as its settings page does.
// Usage: settings.mjs read
//        settings.mjs save <json> [--then apply-settings]
// save reads the revision, writes the stored values merged with <json> against that revision,
// and with --then apply-settings calls that RPC after a write that succeeds.
import { PLUGIN_ID, enterHarness, jsonArgument, print, refuse, withClient } from "./lib.mjs";

enterHarness();
const USAGE = "usage: settings.mjs read | settings.mjs save <json> [--then apply-settings]";
const READ = "settings.settings.read";
const WRITE = "settings.settings.write";
const [command, raw, ...rest] = process.argv.slice(2);

if (command === "read" && raw === undefined) {
  print(await withClient((client) => client.invokePluginRpc(PLUGIN_ID, READ, {})));
} else if (command === "save" && raw !== undefined) {
  const then = rest.length === 0 ? null : rest.join(" ") === "--then apply-settings" ? "apply-settings" : refuse(USAGE);
  const patch = jsonArgument(raw);
  await withClient(async (client) => {
    const stored = await client.invokePluginRpc(PLUGIN_ID, READ, {});
    const values = { ...(stored.status === "ready" ? stored.values : {}), ...patch };
    const written = await client.invokePluginRpc(PLUGIN_ID, WRITE, { revision: stored.revision, values });
    print({ write: written });
    if (then && written.status === "saved") print({ [then]: await client.invokePluginRpc(PLUGIN_ID, then, {}) });
    if (written.status !== "saved") process.exitCode = 1;
  });
} else {
  refuse(USAGE);
}
