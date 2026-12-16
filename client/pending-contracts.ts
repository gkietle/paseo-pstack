import { defineRpc, type RpcOutput } from "@getpaseo/plugin";
import { z } from "zod";
import { SKILL_ACTIONS } from "../shared/install.ts";

// Stand-ins for `checkUpstream` in `shared/upstream.ts` and the new `installSkills` and
// `installStatus` in `shared/install.ts`, which other branches add. The merge points the imports
// at those files and deletes this one.

/** The newest upstream commit that touches `pstack/`. Only reads. */
export const checkUpstream = defineRpc({
  name: "check-upstream",
  input: z.object({}),
  output: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("found"), commit: z.string(), date: z.string(), subject: z.string() }),
    z.object({ kind: z.literal("error"), message: z.string() }),
  ]),
});

/** Fetches upstream at `commit`, builds it, and installs the skills. */
export const installSkills = defineRpc({
  name: "install-skills",
  input: z.object({ commit: z.string() }),
  output: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("done"),
      commit: z.string(),
      backup: z.string().nullable(),
      skills: z.array(z.object({ name: z.string(), action: z.enum(SKILL_ACTIONS) })),
      warnings: z.array(z.string()),
    }),
    z.object({ kind: z.literal("error"), message: z.string() }),
  ]),
});

/** The commit installed now, if any. */
export const installStatus = defineRpc({
  name: "install-status",
  input: z.object({}),
  output: z.object({
    installed: z.object({ commit: z.string(), installedAt: z.string() }).nullable(),
    target: z.string(),
  }),
});

export type CheckUpstreamResult = RpcOutput<typeof checkUpstream>;
export type InstallSkillsResult = RpcOutput<typeof installSkills>;
export type InstallStatusResult = RpcOutput<typeof installStatus>;
