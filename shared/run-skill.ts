import { defineRpc, type RpcInput, type RpcOutput } from "@getpaseo/plugin";
import { z } from "zod";

/** `/paseo-pstack <skill> [args]`: the client sends the agent and the text after the command. */
export const runSkill = defineRpc({
  name: "run-skill",
  input: z.object({ agentId: z.string().min(1), args: z.string() }),
  output: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("sent"), skill: z.string() }),
    z.object({ kind: z.literal("error"), message: z.string() }),
  ]),
});

export type RunSkillInput = RpcInput<typeof runSkill>;
export type RunSkillResult = RpcOutput<typeof runSkill>;
