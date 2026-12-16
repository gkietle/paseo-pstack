import { defineRpc, type RpcOutput } from "@getpaseo/plugin";
import { z } from "zod";

/**
 * What one install run did to one pstack skill folder in `~/.agents/skills`.
 * - `added`: the folder was not there and the plugin never installed it, so it was written.
 * - `updated`: the plugin installed it before, and its files differed from the build, so they were replaced.
 * - `unchanged`: the plugin installed it before, and its files match the build.
 * - `kept-deleted`: the plugin installed it before and the folder is gone, so it stays gone.
 * - `clash`: a folder of that name exists that the plugin did not install, so it was left alone.
 * - `removed`: the plugin installed it before and the build no longer has it, so it was removed.
 */
export const SKILL_ACTIONS = ["added", "updated", "unchanged", "kept-deleted", "clash", "removed"] as const;
export type SkillAction = (typeof SKILL_ACTIONS)[number];

/** Installs or updates the pstack skills from the build the plugin ships, at its pin. */
export const installSkills = defineRpc({
  name: "install-skills",
  input: z.object({}),
  output: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("done"),
      pin: z.string(),
      target: z.string(),
      backup: z.string().nullable(),
      skills: z.array(z.object({ name: z.string(), action: z.enum(SKILL_ACTIONS) })),
    }),
    z.object({ kind: z.literal("error"), message: z.string() }),
  ]),
});

/** The pin the plugin ships and the pin last installed, for the settings page. */
export const installStatus = defineRpc({
  name: "install-status",
  input: z.object({}),
  output: z.object({
    shippedPin: z.string().nullable(),
    installedPin: z.string().nullable(),
    installedAt: z.string().nullable(),
    target: z.string(),
  }),
});

export type InstallSkillsResult = RpcOutput<typeof installSkills>;
export type InstallStatusResult = RpcOutput<typeof installStatus>;
