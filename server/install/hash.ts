import { createHash } from "node:crypto";
import { lstat, readdir, readFile, readlink } from "node:fs/promises";
import path from "node:path";
import type { ContentHash } from "./plan.ts";

const sha256 = (data: string | Buffer): string => createHash("sha256").update(data).digest("hex");

/** The marker file in each folder the plugin installs. It holds the plugin ID and the folder's install token. */
export const INSTALL_MARKER = ".paseo-pstack-install";

/**
 * sha256 over one line per entry, sorted by relative POSIX path: `dir <rel>`, `file <rel> <1 if any
 * exec bit else 0> <sha256 of content>`, `link <rel> <link text>` or `other <rel>`. Links are never
 * followed. The root is `.`, so a root that is a file or a link hashes as one entry. The marker at
 * the root is left out, so an installed folder hashes like the build folder it came from.
 */
export async function hashTree(root: string): Promise<ContentHash> {
  const entries: { rel: string; line: string }[] = [];
  const visit = async (rel: string): Promise<void> => {
    const file = rel === "." ? root : path.join(root, rel);
    const stat = await lstat(file);
    if (stat.isDirectory()) {
      entries.push({ rel, line: `dir ${rel}` });
      for (const name of await readdir(file)) {
        if (rel !== "." || name !== INSTALL_MARKER) await visit(rel === "." ? name : `${rel}/${name}`);
      }
    } else if (stat.isFile()) {
      entries.push({ rel, line: `file ${rel} ${stat.mode & 0o111 ? 1 : 0} ${sha256(await readFile(file))}` });
    } else if (stat.isSymbolicLink()) {
      entries.push({ rel, line: `link ${rel} ${await readlink(file)}` });
    } else {
      entries.push({ rel, line: `other ${rel}` });
    }
  };
  await visit(".");
  entries.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return sha256(entries.map(({ line }) => `${line}\n`).join("")) as ContentHash;
}
