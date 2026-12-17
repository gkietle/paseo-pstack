import { defineRpc, type RpcOutput } from "@getpaseo/plugin";
import { z } from "zod";

/** A full upstream commit of `cursor/plugins`. */
export const COMMIT = /^[0-9a-f]{40}$/;
const commit = z.string().regex(COMMIT);

/** The newest upstream commit on main that touches `pstack/`, or why it could not be read. */
export const latestUpstreamSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("found"), commit, date: z.string(), subject: z.string() }),
  z.object({ kind: z.literal("error"), message: z.string() }),
]);

/**
 * The two commits Update can build and install. `latest` is the newest upstream commit that touches
 * `pstack/`. `reviewed` is the commit in the plugin's `pstack.pin`: the repository's port was built
 * at it and passed CI, so this plugin version can always build it.
 */
export const checkUpstream = defineRpc({
  name: "check-upstream",
  input: z.object({}),
  output: z.object({ latest: latestUpstreamSchema, reviewed: z.object({ commit }) }),
});

export type LatestUpstream = z.infer<typeof latestUpstreamSchema>;
export type CheckUpstreamResult = RpcOutput<typeof checkUpstream>;
