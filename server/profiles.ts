import { lstat } from "node:fs/promises";
import path from "node:path";
import { PROFILE_MARK, hasProfileMark, type ProfileId, type ProfileResult, type SKILL_REASONS } from "../shared/apply-settings.ts";
import type { PstackSettings } from "../shared/settings.ts";

type Mode = { id: string; colorTier?: string | undefined; isUnattended?: boolean | undefined };

/** An Agent profile as `config.json` holds it. A profile that the plugin does not own is kept whole. */
export type StoredProfile = { id: string; name: string; provider: string; [key: string]: unknown };

/** The calls the profile writer makes. The `paseo` of Paseo's RPC handler context has them. */
export type ProfileWriter = {
  providers: { listModes(provider: string): Promise<{ modes?: readonly Mode[] | undefined; error?: string | null | undefined }> };
  config: {
    get(): Promise<{ config: { agentProfiles?: readonly StoredProfile[] | undefined } }>;
    patch(patch: { agentProfiles: StoredProfile[] }): Promise<unknown>;
  };
};

/** The names of the skill folders in `~/.agents/skills` that the plugin installed and that are still there. */
export type OwnedSkills = () => Promise<ReadonlySet<string>>;

/** Which of the provider's modes a profile runs in. */
type ModeKind = "unattended" | "moderate" | "planning";

/**
 * The provider and model of both profiles: `model: claude-opus-5-5-xhigh-fast` in the poteto-agent
 * file, mapped as the Paseo adapter maps a Claude slug. The comment-sicko file has no `model:` line.
 */
const PROVIDER = "claude";
const MODEL = "claude-opus-5-5";

const skillsFolder = (home: string) => path.join(home, ".agents", "skills");
const agentFile = (home: string, id: ProfileId) => path.join(skillsFolder(home), "pstack", "agents", `${id}.md`);

/** Each profile, with its mode for each `childMode` and the skill folders its system prompt reads. */
const PROFILES: readonly {
  id: ProfileId;
  mode: Record<PstackSettings["childMode"], ModeKind>;
  thinkingOptionId: string;
  skills: readonly string[];
  systemPrompt(home: string): string;
}[] = [
  {
    // A pstack delegate runs in the background, where a mode that asks for every tool would stall it.
    // It runs without prompts only when the user picked full access for child agents.
    id: "poteto-agent",
    mode: { "full-access": "unattended", "no-wider": "moderate" },
    thinkingOptionId: "xhigh",
    skills: ["pstack", "poteto-mode"],
    systemPrompt: (home) =>
      `Read ${agentFile(home, "poteto-agent")} and follow it as your instructions. The poteto-mode skill is ${path.join(skillsFolder(home), "poteto-mode", "SKILL.md")}.`,
  },
  {
    id: "comment-sicko",
    mode: { "full-access": "planning", "no-wider": "planning" },
    thinkingOptionId: "high",
    skills: ["pstack"],
    systemPrompt: (home) => `Read ${agentFile(home, "comment-sicko")} and follow it as your instructions.`,
  },
];

/** Paseo's mode list carries `colorTier`, not `permissionTier`. The built-in providers give both the same value. */
const MODE_KINDS: Record<ModeKind, { pick(modes: readonly Mode[]): Mode | undefined; missing: string }> = {
  unattended: {
    pick: (modes) => modes.find((mode) => mode.isUnattended === true),
    missing: "has no mode that runs without permission prompts",
  },
  moderate: {
    pick: (modes) =>
      modes.find((mode) => mode.colorTier === "moderate" && mode.isUnattended !== true) ?? modes.find((mode) => mode.id === "default"),
    missing: "has no moderate write mode and no mode with the id `default`",
  },
  planning: { pick: (modes) => modes.find((mode) => mode.colorTier === "planning"), missing: "has no read-only planning mode" },
};

const NOTES = `${PROFILE_MARK}\nEach save there replaces this profile, unless you delete the line above.`;

const sameProfile = (stored: StoredProfile, wanted: StoredProfile) =>
  Object.keys(stored).length === Object.keys(wanted).length && Object.entries(wanted).every(([key, value]) => stored[key] === value);

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const listing = (names: readonly string[]) => names.map((name) => `\`${name}\``).join(" and ");

type SkillProblem = { reason: (typeof SKILL_REASONS)[number]; message: string };

/** The names whose folder is in `~/.agents/skills`, whoever put it there. */
async function presentFolders(home: string, names: readonly string[]): Promise<ReadonlySet<string>> {
  const present = await Promise.all(names.map((name) => lstat(path.join(skillsFolder(home), name)).then(() => true, () => false)));
  return new Set(names.filter((_, index) => present[index]));
}

/** Why the plugin does not own every skill folder in `skills`, or null when it owns them all. */
function skillProblem(home: string, skills: readonly string[], owned: ReadonlySet<string>, present: ReadonlySet<string>): SkillProblem | null {
  const unowned = skills.filter((skill) => !owned.has(skill));
  if (unowned.length === 0) return null;
  const missing = unowned.filter((skill) => !present.has(skill));
  const foreign = unowned.filter((skill) => present.has(skill));
  const folder = skillsFolder(home);
  const sentences: string[] = [];
  if (missing.length > 0) {
    sentences.push(`It reads the ${listing(missing)} ${missing.length > 1 ? "skills, which are" : "skill, which is"} not in ${folder}.`);
  }
  if (foreign.length > 0) {
    const folders = foreign.length > 1 ? "skills, but this plugin does not own the folders of those names" : "skill, but this plugin does not own the folder of that name";
    sentences.push(`It reads the ${listing(foreign)} ${folders} in ${folder}.`);
  }
  return { reason: foreign.length > 0 ? "skills-clash" : "skills-missing", message: sentences.join(" ") };
}

async function providerModes(paseo: ProfileWriter): Promise<readonly Mode[]> {
  const listed = await paseo.providers.listModes(PROVIDER).catch(() => null);
  return listed?.error ? [] : (listed?.modes ?? []);
}

/**
 * Writes the two profiles into `agentProfiles`, each in place of the entry with its id, or at the
 * end. It replaces only an entry that carries `PROFILE_MARK`, and writes a profile only when the
 * plugin owns every skill folder it reads. When it does not, it deletes an entry with the mark, whose
 * system prompt would name a missing folder or someone else's. Every other entry stays as it was.
 * `config.patch` replaces the whole list, so callers must not run two writes at once. When nothing
 * changes, it patches nothing.
 */
export async function writeProfiles({
  paseo,
  home,
  ownedSkills,
  childMode,
}: {
  paseo: ProfileWriter;
  home: string;
  childMode: PstackSettings["childMode"];
  ownedSkills: OwnedSkills;
}): Promise<ProfileResult[]> {
  const failed = (message: string) => PROFILES.map(({ id }): ProfileResult => ({ kind: "not-written", id, reason: "failed", message }));
  let owned: ReadonlySet<string>;
  let current: readonly StoredProfile[];
  try {
    owned = await ownedSkills();
  } catch (error) {
    return failed(`Could not read which skills this plugin installed: ${errorMessage(error)}`);
  }
  try {
    current = (await paseo.config.get()).config.agentProfiles ?? [];
  } catch (error) {
    return failed(`Could not read Paseo's config: ${errorMessage(error)}`);
  }
  const modes = await providerModes(paseo);
  const present = await presentFolders(home, [...new Set(PROFILES.flatMap(({ skills }) => skills))].filter((skill) => !owned.has(skill)));

  const next = [...current];
  const results = PROFILES.map(({ id, mode: modeKinds, thinkingOptionId, skills, systemPrompt }): ProfileResult => {
    const index = next.findIndex((profile) => profile.id === id);
    const stored = next[index];
    if (stored !== undefined && !hasProfileMark(stored.notes)) {
      const message = `Paseo already has a profile with the id ${id} that this plugin did not write, so the plugin left it as it is.`;
      return { kind: "not-written", id, reason: "clash", message };
    }
    const problem = skillProblem(home, skills, owned, present);
    if (problem !== null) {
      if (stored === undefined) return { kind: "not-written", id, ...problem };
      next.splice(index, 1);
      return { kind: "removed", id, ...problem };
    }
    const kind = modeKinds[childMode];
    const mode = MODE_KINDS[kind].pick(modes);
    if (mode === undefined) {
      const message =
        modes.length === 0
          ? `Paseo listed no modes for the ${PROVIDER} provider. Check that it is installed and enabled.`
          : `The ${PROVIDER} provider ${MODE_KINDS[kind].missing}.`;
      // Under a narrower kind, the stored mode may be wider than `childMode` now allows, so the plugin's own
      // profile goes. Under `unattended`, any stored mode is allowed, so it stays.
      if (stored === undefined || kind === "unattended") return { kind: "not-written", id, reason: "no-mode", message };
      next.splice(index, 1);
      return { kind: "removed", id, reason: "no-mode", message: `${message} The profile this plugin wrote earlier was removed, so it cannot keep a wider mode.` };
    }
    const wanted: StoredProfile = {
      id,
      name: id,
      provider: PROVIDER,
      model: MODEL,
      modeId: mode.id,
      thinkingOptionId,
      systemPrompt: systemPrompt(home),
      notes: NOTES,
    };
    const changed = stored === undefined || !sameProfile(stored, wanted);
    if (changed) {
      if (index === -1) next.push(wanted);
      else next[index] = wanted;
    }
    return { kind: "written", id, changed };
  });

  if (!results.some((result) => result.kind === "removed" || (result.kind === "written" && result.changed))) return results;
  try {
    await paseo.config.patch({ agentProfiles: next });
    return results;
  } catch (error) {
    return results.map((result): ProfileResult => {
      const notSaved = (message: string): ProfileResult => ({ kind: "not-written", id: result.id, reason: "failed", message });
      if (result.kind === "removed") return notSaved(`${result.message} Paseo did not remove the profile: ${errorMessage(error)}`);
      if (result.kind === "written" && result.changed) return notSaved(`Paseo did not save the profile: ${errorMessage(error)}`);
      return result;
    });
  }
}
