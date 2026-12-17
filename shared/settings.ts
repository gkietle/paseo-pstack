import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

// A stored document from an older version can still hold `principles`, `excludeLabels` or
// `coordinatorLabels`. The parse drops them, so it still loads.
export const pstackSettings = defineSettings({
  id: "settings",
  scope: "host",
  version: 1,
  schema: z.object({
    // Kept as written. `loadRoleModels` judges it role by role, so one broken role cannot fail the document.
    roleModels: z.json().default({}),
    // The permission mode the role models file asks for each child agent.
    childMode: z.enum(["no-wider", "full-access"]).default("no-wider"),
  }),
});

export type PstackSettings = z.output<typeof pstackSettings.schema>;
