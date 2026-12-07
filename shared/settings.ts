import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const pstackSettings = defineSettings({
  id: "settings",
  scope: "host",
  version: 1,
  schema: z.object({
    principles: z.enum(["off", "on"]).default("off"),
    excludeLabels: z.array(z.string()).default([]),
    // Kept as written. `loadRoleModels` judges it role by role, so one broken role cannot fail the document.
    roleModels: z.json().default({}),
  }),
});

export type PstackSettings = z.output<typeof pstackSettings.schema>;
