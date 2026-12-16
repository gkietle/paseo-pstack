import { defineRpc, type RpcOutput } from "@getpaseo/plugin";
import { z } from "zod";

/** The ids of the Agent profiles that the plugin owns in Paseo's `config.json`. */
export const PROFILE_IDS = ["poteto-agent", "comment-sicko"] as const;
export type ProfileId = (typeof PROFILE_IDS)[number];

/** The first line of `notes` in every profile the plugin writes. The plugin replaces only a profile that starts with it. */
export const PROFILE_MARK = "Written by the paseo-pstack plugin from its settings page.";

/** Whether a profile's `notes` say the plugin wrote it. */
export const hasProfileMark = (notes: unknown): boolean => typeof notes === "string" && notes.split("\n")[0] === PROFILE_MARK;

/**
 * Why the plugin does not own a skill folder that a profile's system prompt names.
 * - `skills-missing`: the folder is not in `~/.agents/skills`.
 * - `skills-clash`: the folder is there, but the plugin did not install it, or the skills CLI lists it.
 */
export const SKILL_REASONS = ["skills-missing", "skills-clash"] as const;

/**
 * Why a profile was not written.
 * - `clash`: Paseo has a profile with that id that the plugin did not write.
 * - `skills-missing`, `skills-clash`: as in `SKILL_REASONS`.
 * - `no-mode`: the provider has no mode of the kind the profile runs in.
 * - `failed`: a Paseo call, or the read of the installed skills, failed.
 */
export const NOT_WRITTEN_REASONS = ["clash", ...SKILL_REASONS, "no-mode", "failed"] as const;

const roleModelsFileResult = z.discriminatedUnion("kind", [
  // `noMarks` says why the file has no availability marks, when the host could not be read.
  z.object({ kind: z.literal("written"), path: z.string(), noMarks: z.string().nullable() }),
  z.object({ kind: z.literal("error"), message: z.string() }),
]);

const profileResult = z.discriminatedUnion("kind", [
  // `changed` is false when `config.json` already held this profile, so nothing was written.
  z.object({ kind: z.literal("written"), id: z.enum(PROFILE_IDS), changed: z.boolean() }),
  // The profile was left as it was. `message` says why, for the settings page.
  z.object({ kind: z.literal("not-written"), id: z.enum(PROFILE_IDS), reason: z.enum(NOT_WRITTEN_REASONS), message: z.string() }),
  // The plugin wrote the profile earlier and deleted it now: it no longer owns a skill folder that the
  // profile names, or the provider has no mode that `childMode` allows, so the old mode could be wider.
  z.object({ kind: z.literal("removed"), id: z.enum(PROFILE_IDS), reason: z.enum([...SKILL_REASONS, "no-mode"]), message: z.string() }),
]);

/**
 * Writes the Agent profiles, then the role models file from the saved settings. The settings
 * screen calls it after each save of `roleModels` or `childMode`, and after an install.
 */
export const applySettings = defineRpc({
  name: "apply-settings",
  input: z.object({}),
  output: z.object({ roleModelsFile: roleModelsFileResult, profiles: z.array(profileResult) }),
});

export type ApplySettingsResult = RpcOutput<typeof applySettings>;
export type ProfileResult = ApplySettingsResult["profiles"][number];
