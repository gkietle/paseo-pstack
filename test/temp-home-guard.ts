// Refuses to let a test or an evidence run touch the real home.
// Usage: node test/temp-home-guard.ts [--port <n>]
// It only reads. It prints one "OK" line and exits 0 when HOME and PASEO_HOME are folders under
// /tmp outside the real home, no variable below points into the real home, and the port is free.
// Otherwise it prints one "REFUSE: <reason>" line for each rule that fails and exits 1.
import { existsSync, lstatSync, readlinkSync, realpathSync } from "node:fs";
import { connect } from "node:net";
import { userInfo } from "node:os";
import path from "node:path";

const LIVE_PORT = 6767;

/** Variables that tools read as a place to write. Unset or empty falls back to HOME, which is checked. */
const WRITE_DIRS = [
  "CLAUDE_CONFIG_DIR",
  "CODEX_HOME",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_STATE_HOME",
  "XDG_CACHE_HOME",
  "TMPDIR",
];

/** npm reads its `npm_config_*` variables in any letter case. */
const NPM_WRITE_DIRS = /^npm_config_(cache|logs_dir)$/i;

/**
 * The path that `input` names once every link is followed, as realpath gives it. A missing part
 * and what follows it are kept as written, after the links before them are followed, so a path
 * that does not exist yet still resolves to where a write would land.
 */
function resolveFully(input: string, cwd = process.cwd()): string {
  const pending = (path.isAbsolute(input) ? input : path.join(cwd, input)).split("/");
  let current = "/";
  let links = 0;
  while (pending.length > 0) {
    const part = pending.shift()!;
    if (part === "" || part === ".") continue;
    if (part === "..") {
      current = path.dirname(current);
      continue;
    }
    const next = path.join(current, part);
    const stat = lstatOrNull(next);
    if (stat?.isSymbolicLink()) {
      if (++links > 40) throw new Error(`too many links in ${input}`);
      const target = readlinkSync(next);
      pending.unshift(...target.split("/"));
      if (path.isAbsolute(target)) current = "/";
      continue;
    }
    current = next;
  }
  return current;
}

function lstatOrNull(file: string) {
  try {
    return lstatSync(file);
  } catch {
    return null;
  }
}

function isInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function isStrictlyInside(child: string, parent: string): boolean {
  return child !== parent && isInside(child, parent);
}

/** The reasons to refuse `env`, one per failed rule. The real home comes from the password database. */
function refusals(env: NodeJS.ProcessEnv, realHome: string, tmp: string): string[] {
  const reasons: string[] = [];
  for (const name of ["HOME", "PASEO_HOME"]) {
    const value = env[name];
    if (!value) {
      reasons.push(`${name} is unset or empty`);
      continue;
    }
    if (!existsSync(value)) reasons.push(`${name} does not exist: ${value}`);
    const resolved = resolveFully(value);
    if (isInside(resolved, realHome)) reasons.push(`${name} is in the real home: ${value} resolves to ${resolved}`);
    if (!isStrictlyInside(resolved, tmp)) reasons.push(`${name} is not inside ${tmp}: ${value} resolves to ${resolved}`);
  }
  const named = Object.keys(env).filter((name) => WRITE_DIRS.includes(name) || NPM_WRITE_DIRS.test(name));
  for (const name of named.sort()) {
    const value = env[name];
    if (!value) continue;
    const resolved = resolveFully(value);
    if (isInside(resolved, realHome)) reasons.push(`${name} is in the real home: ${value} resolves to ${resolved}`);
  }
  return reasons;
}

/** Null when nothing listens on 127.0.0.1:`port`, else the reason to refuse it. Fails closed. */
function portRefusal(port: number): Promise<string | null> {
  if (port === LIVE_PORT) return Promise.resolve(`port ${LIVE_PORT} is the live daemon's port`);
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    socket.setTimeout(2000);
    socket.once("connect", () => {
      socket.destroy();
      resolve(`port ${port} already has a listener on 127.0.0.1`);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve(`port ${port}: no answer in 2 seconds, so it may be in use`);
    });
    socket.once("error", (error: NodeJS.ErrnoException) => {
      resolve(error.code === "ECONNREFUSED" ? null : `port ${port}: ${error.code ?? error.message}`);
    });
  });
}

function parsePort(argv: string[]): { port: number | null; reasons: string[] } {
  if (argv.length === 0) return { port: null, reasons: [] };
  const [flag, value, ...rest] = argv;
  if (flag !== "--port" || value === undefined || rest.length > 0) {
    return { port: null, reasons: [`usage: node test/temp-home-guard.ts [--port <n>], got: ${argv.join(" ")}`] };
  }
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    return { port: null, reasons: [`--port needs a whole number from 1 to 65535, got: ${value}`] };
  }
  return { port, reasons: [] };
}

async function main(): Promise<number> {
  const realHome = resolveFully(userInfo().homedir);
  const tmp = realpathSync("/tmp");
  const { port, reasons } = parsePort(process.argv.slice(2));
  reasons.push(...refusals(process.env, realHome, tmp));
  if (port !== null) {
    const refused = await portRefusal(port);
    if (refused) reasons.push(refused);
  }
  for (const reason of reasons) console.log(`REFUSE: ${reason}`);
  if (reasons.length > 0) return 1;
  const portText = port === null ? "" : `, port ${port} is free`;
  console.log(`OK: HOME=${resolveFully(process.env.HOME!)} PASEO_HOME=${resolveFully(process.env.PASEO_HOME!)}${portText}`);
  return 0;
}

process.exitCode = await main();
