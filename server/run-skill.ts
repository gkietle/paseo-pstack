import { existsSync } from "node:fs";
import path from "node:path";
import type { RunSkillInput, RunSkillResult } from "../shared/run-skill.ts";
import { ownedSkills } from "./install/run.ts";
import { targetPaths } from "./install/store.ts";

export const USAGE = "Usage: /paseo-pstack <skill> [args]";

/** The part of Paseo's API the command uses. Paseo's own `PaseoApi` satisfies it. */
export interface SkillSender {
  agents: { ref(agentId: string): { send(text: string): Promise<void> } };
}

/** The skill is the first word; the arguments are the rest, as typed. */
function parseCommand(text: string): { skill: string; args: string } | null {
  const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!match?.[1]) return null;
  return { skill: match[1], args: match[2] ?? "" };
}

/**
 * Sends the agent one message that names the SKILL.md of a skill that paseo-pstack owns in
 * `<home>/.agents/skills`, or sends nothing and says why.
 */
export async function runSkillCommand({
  input,
  paseo,
  home,
}: {
  input: RunSkillInput;
  paseo: SkillSender;
  home: string;
}): Promise<RunSkillResult> {
  const command = parseCommand(input.args);
  if (!command) return { kind: "error", message: USAGE };
  const { target } = targetPaths(home);
  let owned: ReadonlySet<string>;
  try {
    owned = await ownedSkills({ home });
  } catch (error) {
    return { kind: "error", message: error instanceof Error ? error.message : String(error) };
  }
  if (owned.size === 0) {
    return { kind: "error", message: "pstack is not installed. Use Install on the paseo-pstack plugin's settings page." };
  }
  // An owned name is a checked skill name, so the path stays in the target.
  const file = path.join(target, command.skill, "SKILL.md");
  if (!owned.has(command.skill) || !existsSync(file)) {
    return { kind: "error", message: `paseo-pstack has not installed a skill named "${command.skill}" in ${target}.` };
  }
  // With no source agent, Paseo interrupts a running turn, as it does for a message the user types.
  await paseo.agents
    .ref(input.agentId)
    .send(command.args ? `Read ${file} and follow it with these arguments: ${command.args}` : `Read ${file} and follow it.`);
  return { kind: "sent", skill: command.skill };
}
