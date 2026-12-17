// Shared by rpc.mjs, settings.mjs and mcp.mjs. Call enterHarness() before anything else: it runs
// the checks of lib.sh, and runs the script again under lib.sh's env -i when the environment
// holds more than lib.sh keeps.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const PLUGIN_ID = "paseo-pstack";
const LIB_SH = path.join(import.meta.dirname, "lib.sh");
const KEPT = new Set(["PATH", "LANG", "HOME", "PASEO_HOME", "GITHUB_TOKEN", "PWD", "SHLVL", "_", "OLDPWD"]);

export function enterHarness() {
  const clean = Object.keys(process.env).every((name) => KEPT.has(name));
  const args = clean ? ["true"] : [process.execPath, ...process.argv.slice(1)];
  const run = spawnSync("bash", [LIB_SH, ...args], { stdio: "inherit" });
  if (!clean || run.status !== 0) process.exit(run.status ?? 1);
}

export function refuse(reason) {
  console.error(`REFUSE: ${reason}`);
  process.exit(1);
}

/** The port of the daemon in $PASEO_HOME, from its pid file. Refuses 6767 and any other host. */
export function daemonPort() {
  const pidFile = path.join(process.env.PASEO_HOME, "paseo.pid");
  if (!existsSync(pidFile)) refuse(`no daemon runs in ${process.env.PASEO_HOME}`);
  const { listen } = JSON.parse(readFileSync(pidFile, "utf8"));
  const match = /^127\.0\.0\.1:(\d+)$/.exec(String(listen));
  if (!match) refuse(`the daemon in ${process.env.PASEO_HOME} listens on ${listen}, not on 127.0.0.1`);
  const port = Number(match[1]);
  if (port === 6767) refuse("port 6767 is the live daemon's port");
  if (port < 6800 || port > 6899) refuse(`port must be from 6800 to 6899, got: ${port}`);
  return port;
}

/** The owner credential of the daemon in $PASEO_HOME. Never print it. */
export function localCredential() {
  const token = readFileSync(path.join(process.env.PASEO_HOME, "local-credential"), "utf8").trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) refuse(`no local credential in ${process.env.PASEO_HOME}`);
  return token;
}

/** Paseo's daemon client from the installed CLI package. */
async function clientModule() {
  const dirs = process.env.PATH.split(":").filter(Boolean);
  const bin = dirs.map((dir) => path.join(dir, "paseo")).find((file) => existsSync(file));
  if (!bin) refuse("paseo is not on PATH");
  const root = path.join(path.dirname(bin), "..", "lib", "node_modules", "@getpaseo");
  const candidates = [
    path.join(root, "client", "dist", "node", "index.js"),
    path.join(root, "cli", "node_modules", "@getpaseo", "client", "dist", "node", "index.js"),
  ];
  const entry = candidates.find((file) => existsSync(file));
  if (!entry) refuse(`no @getpaseo/client under ${root}`);
  return import(pathToFileURL(realpathSync(entry)).href);
}

/** Connects to the daemon in $PASEO_HOME as its owner, runs `work`, and closes. */
export async function withClient(work) {
  const port = daemonPort();
  const token = localCredential();
  const { createHostClient } = await clientModule();
  const client = createHostClient(`127.0.0.1:${port}`, {
    clientId: `pstack-harness-${randomUUID()}`,
    clientType: "cli",
    localCredential: () => token,
    connectTimeoutMs: 15000,
    reconnect: { enabled: false },
  });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.close();
  }
}

/** A JSON argument, or the JSON in a file when it starts with @. Missing means {}. */
export function jsonArgument(raw) {
  if (raw === undefined) return {};
  const text = raw.startsWith("@") ? readFileSync(raw.slice(1), "utf8") : raw;
  try {
    return JSON.parse(text);
  } catch (error) {
    refuse(`not JSON: ${raw}: ${error.message}`);
  }
}

export function print(value) {
  console.log(JSON.stringify(value, null, 2));
}
