import { defineRpc, type RpcInput, type RpcOutput } from "@getpaseo/plugin";
import { z } from "zod";

/**
 * What one install run did to one pstack skill folder in `~/.agents/skills`.
 * - `added`: the folder was not there and the plugin never installed it, so it was written.
 * - `updated`: the plugin installed it before, and its files differed from the build, so they were replaced.
 * - `unchanged`: the plugin installed it before, and its files match the build.
 * - `kept-deleted`: the plugin installed it before and the folder is gone, so it stays gone.
 * - `clash`: a folder of that name exists that the plugin did not install, or the skills CLI lists
 *   the name in `.skill-lock.json`, so it was left alone.
 * - `removed`: the plugin installed it before and the build no longer has it, so it was removed.
 */
export const SKILL_ACTIONS = ["added", "updated", "unchanged", "kept-deleted", "clash", "removed"] as const;
export type SkillAction = (typeof SKILL_ACTIONS)[number];

/** A full upstream commit, 40 lowercase hex characters. */
export const COMMIT = /^[0-9a-f]{40}$/;

/**
 * Builds upstream pstack at `commit`, the commit the settings page showed, and installs it in
 * `~/.agents/skills`. A failed build returns `error` and changes nothing there.
 */
export const installSkills = defineRpc({
  name: "install-skills",
  input: z.object({ commit: z.string().regex(COMMIT) }),
  output: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("done"),
      commit: z.string(),
      target: z.string(),
      backup: z.string().nullable(),
      skills: z.array(z.object({ name: z.string(), action: z.enum(SKILL_ACTIONS) })),
      /** Problems the run left as they are, for the settings page to show, such as a deleted `pstack` skill. */
      warnings: z.array(z.string()).optional(),
    }),
    z.object({ kind: z.literal("error"), message: z.string() }),
  ]),
});

/** The commit last installed in `target` and when, or null before the first install. */
export const installStatus = defineRpc({
  name: "install-status",
  input: z.object({}),
  output: z.object({
    installed: z.object({ commit: z.string(), installedAt: z.string() }).nullable(),
    target: z.string(),
  }),
});

export type InstallSkillsInput = RpcInput<typeof installSkills>;
export type InstallSkillsResult = RpcOutput<typeof installSkills>;
export type InstallStatusResult = RpcOutput<typeof installStatus>;
