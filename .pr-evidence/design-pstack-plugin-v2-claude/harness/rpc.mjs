#!/usr/bin/env node
// Calls one plugin RPC of paseo-pstack on the daemon in $PASEO_HOME and prints its JSON result.
// Usage: rpc.mjs <method> [json|@file]
// Examples: rpc.mjs install-status; rpc.mjs install-skills '{"commit":"<40 hex>"}'; rpc.mjs apply-settings
import { PLUGIN_ID, enterHarness, jsonArgument, print, refuse, withClient } from "./lib.mjs";

enterHarness();
const [method, raw, ...rest] = process.argv.slice(2);
if (!method || rest.length > 0) refuse("usage: rpc.mjs <method> [json|@file]");
const input = jsonArgument(raw);
print(await withClient((client) => client.invokePluginRpc(PLUGIN_ID, method, input)));
