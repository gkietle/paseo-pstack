#!/usr/bin/env node
// Calls one Paseo MCP tool on the daemon in $PASEO_HOME as its owner and prints the result.
// Usage: mcp.mjs <tool> [json|@file]      for example: mcp.mjs list_profiles
// It authenticates with $PASEO_HOME/local-credential and never prints it.
import { daemonPort, enterHarness, jsonArgument, localCredential, print, refuse } from "./lib.mjs";

enterHarness();
const [tool, raw, ...rest] = process.argv.slice(2);
if (!tool || rest.length > 0) refuse("usage: mcp.mjs <tool> [json|@file]");
const args = jsonArgument(raw);
const url = `http://127.0.0.1:${daemonPort()}/mcp/agents`;
const token = localCredential();
let session = null;
let nextId = 1;

/** One JSON-RPC message to the MCP endpoint. Returns the response with the same id, if any. */
async function send(method, params, { notify = false } = {}) {
  const id = notify ? undefined : nextId++;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(session ? { "mcp-session-id": session } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", method, ...(id === undefined ? {} : { id }), ...(params ? { params } : {}) }),
  });
  session = response.headers.get("mcp-session-id") ?? session;
  const text = await response.text();
  if (!response.ok) refuse(`${method}: HTTP ${response.status}: ${text.slice(0, 500)}`);
  if (id === undefined) return null;
  const bodies = response.headers.get("content-type")?.includes("text/event-stream")
    ? text.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim())
    : [text];
  const message = bodies.map((body) => JSON.parse(body)).find((parsed) => parsed.id === id);
  if (!message) refuse(`${method}: no response with id ${id}`);
  if (message.error) refuse(`${method}: ${JSON.stringify(message.error)}`);
  return message.result;
}

await send("initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "pstack-harness", version: "1" },
});
await send("notifications/initialized", undefined, { notify: true });
const result = await send("tools/call", { name: tool, arguments: args });
print(result);
if (result?.isError) process.exitCode = 1;
if (session) {
  await fetch(url, { method: "DELETE", headers: { authorization: `Bearer ${token}`, "mcp-session-id": session } }).catch(() => {});
}
