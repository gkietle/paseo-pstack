import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { formatEntry, type Family, type RolePlan, type SeatPlan, type Step } from "../shared/role-models.ts";
import { markTarget, type Mark } from "../shared/marks.ts";
import type { PstackSettings } from "../shared/settings.ts";
import type { HostRead } from "./availability.ts";
import { INSTALL_MARKER } from "./install/hash.ts";
import { PLUGIN_ID } from "./port-root.ts";
import { PROFILE_MARK } from "../shared/apply-settings.ts";

/** The line that a child opened from a role ends every reply with. `MARKER_LINE` is the last line of every brief to that child. */
export const MARKER = "pstack: brief read";
export const MARKER_LINE = `End every reply with the line \`${MARKER}\`.`;
/** The one message to a child whose finished turn did not end with the marker. */
export const FOLLOW_UP = `Your last reply did not end with the line \`${MARKER}\`. Send your reply again and end it with that line.`;

/** The absolute path of a role models file that exists. */
export type RoleModelsFile = string & { readonly __brand: "RoleModelsFile" };

/**
 * Paseo gives a plugin no data folder. Other plugins keep theirs under
 * `<paseo home>/plugin-data/<id>/`, apart from the installed folder and Paseo's settings store.
 */
export function roleModelsFilePath(paseoHome: string): string {
  return path.join(paseoHome, "plugin-data", PLUGIN_ID, "role-models.md");
}

function isRoleModelsFile(candidate: string): candidate is RoleModelsFile {
  return path.isAbsolute(candidate) && existsSync(candidate);
}

/**
 * The reason words of a skipped entry, as the report lines use them. `marked <reason>` stands for an
 * entry the file marks not available, such as `marked provider disabled`. The Paseo adapter lists the same words.
 */
export const REASON_WORDS = [
  "marked <reason>",
  "provider missing",
  "provider disabled",
  "provider not ready",
  "session did not start",
  "no MCP support",
  "run did not start",
  "first-turn error",
  "failed mid-run",
  "brief not read",
  "family used",
  "family unknown",
  "coordinator's vendor",
  "vendor unknown",
] as const;

/**
 * The marker rules, in order. The header shows `MARKER_LINE` after the first and `FOLLOW_UP` after
 * the third. The Paseo adapter holds the same paragraphs.
 */
export const MARKER_RULES = [
  `The last line of every brief you send to a child opened from a role in the role models file is the marker line below, word for word. No brief is exempt. A brief that asks for a reply shape, such as one word, a JSON block or \`PASS\`, \`ISSUES\` or \`BLOCKED\`, asks for that shape above the marker line. The reply gives the shape, then ends with the marker, \`${MARKER}\`.`,
  `When a child's turn finishes without an error, compare the reply's last non-empty line with \`${MARKER}\`, after trimming spaces and one pair of backticks around it. Only the last line counts. The marker anywhere else in the reply, such as in an echo of the brief, does not count. A turn that ends in \`error\` goes to the rule for a child that errors, with no marker check.`,
  "A finished turn whose last line is not the marker gets one message to the same child, word for word:",
  "A reply to that message that ends with the marker keeps the child. When it does not, send no second message. Treat the child as a child that errored, keyed on tool calls only. Read it with `get_agent_activity`. A child with no tool call is not available. Archive it and open the next entry with the same brief. The reason word is `brief not read`. A child with a tool call began work: open the next entry with the same brief plus that child's activity, in the same workspace. The reason word is `failed mid-run`. Both are fallbacks like any other. The numbered rules apply, and the seat gets a `Fallback` line. Decide from the last line and the tool calls, never from the rest of the reply's text.",
  "A child opened from anything other than a role in the role models file, such as a profile that the user names for a task, gets neither the marker line nor this check.",
] as const;

/** The report lines, word for word. The Paseo adapter holds the same lines. */
export const REPORT_LINES = [
  "Fallback: <role>, seat <n> of <N>: planned entry <i>, <model> [<family>]; opened entry <j>, <model> [<family>]. Skipped: entry <i>, <model>, <reason>; entry <k>, <model>, <reason>. Family changed.",
  "Fallback: <role>, seat <n> of <N>: planned entry <i>, <model> [<family>]; dropped. Skipped: entry <i>, <model>, <reason>; ...",
  "Family check: <role> opened <k> of <N> seats, all in family <family>, so the panel is short a family.",
  "Family check: <role> opened <k> of <N> seats; seat <n> has an unknown family, so two families are not shown.",
  "Family check: <role> opened 0 of <N> seats, so no seat ran.",
  "Family check: arena cross-judge pool: no entry from a vendor other than <vendor> opened, so no judge ran.",
  "Family check: arena cross-judge pool: the coordinator does not know its own model, so the vendor check did not run; the judge is <model>.",
] as const;

/** Rules 1 to 6 of the header, in order. The Paseo adapter holds the same rules, numbered the same. */
export const RULES = [
  "Open the first entry of each seat in seat order. Then handle fallbacks one seat at a time, in seat order among the seats that have failed when you look. Handle a failure you see later when you see it.",
  "In a panel, a family is used when another seat of the same panel holds an entry of that family now. A seat holds its entry from the `create_agent` call until that entry fails. A seat whose entry failed and that has no new entry yet holds no family. A dropped seat holds no family.",
  "A panel seat skips a fallback whose family is used, with the reason word `family used`, or whose family is unknown, with `family unknown`. This covers the seat's own fallbacks and its entries from the default list. A seat's first entry is never skipped for its family.",
  "A seat with no entry left is dropped. A panel, `arena runners` or `interrogate reviewers`, goes on with its other seats. When the seats of a panel that opened hold fewer than two known families, write one `Family check` line for that panel. Write the `so no seat ran` line when no seat opened, the `has an unknown family` line when a seat that opened has an unknown family, and the `all in family` line otherwise. Only a panel writes these three lines.",
  "In `arena cross-judge pool`, skip each entry of your own vendor, with the reason word `coordinator's vendor`. `claude-fable` counts as vendor `claude`. Skip each profile whose model does not resolve, with `vendor unknown`. When every entry of the pool was tried or skipped and no judge opened, write the `Family check` line that says no judge ran. When you do not know your own model, take the first model entry and write the `Family check` line that says the vendor check did not run.",
  "A role with one seat, other than `arena cross-judge pool`, has no family rule and writes no `Family check` line. `inherit-parent` and a profile of unknown family open as usual.",
] as const;

const code = (text: string) => `\`${text}\``;

/** The sentence that lists the reason words. The Paseo adapter holds the same sentence on a line of its own. */
export const REASON_SENTENCE = `The reason words are ${REASON_WORDS.map(code).join(", ").replace(/, (?=[^,]*$)/, " and ")}.`;

/**
 * What the coordinator copies from a profile: the fields that Paseo 0.21.3's `list_profiles` tool
 * names. `create_agent` takes the model only inside `provider`, and Paseo opens a `<provider>/default`
 * agent on the provider's default model. The Paseo adapter holds the same line.
 */
export const PROFILE_LINE =
  "For `profile:<id>`, read the profile with `list_profiles` and copy into `create_agent` the fields that tool names. Pass `<provider>/<model>` as `provider`, or `<provider>/default` when the profile has no model. Pass its `modeId`, `thinkingOptionId`, `systemPrompt` and `options` as `settings.modeId`, `settings.thinkingOptionId`, `settings.systemPrompt` and `settings.features`. A thinking level in the entry takes the place of the profile's.";

/** How a child opens, from any provider to any provider. The Paseo adapter holds the same paragraph. */
export const OPEN_RULE =
  "Open each child of a pstack role with Paseo's `create_agent` tool, on the first available entry of its seat in the role models file, never with your provider's own subagent tool. The child then runs in Paseo on its entry's provider, whatever your own provider is: a Claude Code agent can open a Codex child, and a Codex agent a Claude Code child.";

/**
 * The first line of `notes` in each Agent profile that the plugin's settings page writes. The settings
 * page replaces only a profile with this line, so a profile with the same id and no line is a user's own.
 */

/**
 * When a lead may use the plugin's `poteto-agent` and `comment-sicko` profiles, for that agent type or
 * as a `profile:` entry, and when it may point a child at an agent file instead. A skill folder that
 * someone else put in place of the plugin's has no install marker. The Paseo adapter's row for the
 * two agent types holds the same paragraph.
 */
export const AGENT_PROFILES_RULE = [
  "The plugin's settings page writes the Agent profiles `poteto-agent` and `comment-sicko`.",
  `The plugin puts its install marker file, \`${INSTALL_MARKER}\`, in each skill folder that it installs. A folder without the marker file is not one that the plugin installed.`,
  "The folders that an agent reads are `~/.agents/skills/pstack/` for both agents, plus `~/.agents/skills/poteto-mode/` for `poteto-agent`.",
  `Use a profile with either id only when the first line of its \`notes\` in \`list_profiles\` is \`${PROFILE_MARK}\`, the agent file that its \`systemPrompt\` names exists, and each folder that the agent reads holds the marker file. Read those files to check.`,
  "In every other case, say in your reply that you did not use the profile.",
  "A `profile:` entry with either id then counts as marked `not available`, whatever its mark says, with the reason word `marked profile missing`.",
  "When no profile passes the check and each folder that the agent reads holds the marker file, a child that a skill opens as `poteto-agent` or `comment-sicko` starts its brief with `Read ~/.agents/skills/pstack/agents/<name>.md and follow it as your instructions.`",
  "When a folder lacks the marker file, open the child with the skill's brief alone, with no agent file, and say so in your reply.",
].join(" ");

export type ChildMode = PstackSettings["childMode"];

/** The no-wider pick, which `full-access` falls back to when the harness refuses its pick. */
const NO_WIDER_PICK =
  "your own mode when the child runs on your provider. On another provider, it is the first mode that `inspect_provider` lists for the child's provider at the highest `permissionTier` no higher than your own mode's, with the tiers in the order planning, safe, moderate, dangerous.";

/**
 * The rules for each child's permission mode, by the `childMode` setting. The file holds the
 * paragraphs of the setting's value, then `CHILD_MODE_SHARED`. The Paseo adapter holds both values.
 * A `profile:` entry's mode was set by a person, so `no-wider` replaces it only when its tier is
 * higher than the coordinator's.
 */
export const CHILD_MODE_RULES: Readonly<Record<ChildMode, readonly [string, ...string[]]>> = {
  "no-wider": [
    `Set each child's \`settings.modeId\` in \`create_agent\` to ${NO_WIDER_PICK}`,
    "A `profile:` entry keeps the profile's mode, unless `inspect_provider` gives that mode a higher `permissionTier` than your own mode's. Then it gets a mode like any other child.",
  ],
  "full-access": [
    "Set each child's `settings.modeId` in `create_agent` to the mode that `inspect_provider` marks `isUnattended` for the child's provider, else to its mode with the id `default`, else to its first mode.",
    `When your provider refuses that call, open the child in the mode that \`no-wider\` picks, and say so in your reply. That mode is ${NO_WIDER_PICK}`,
    "A `profile:` entry keeps the profile's mode.",
  ],
};

/** The mode rules that hold for both `childMode` values. The Paseo adapter holds the same paragraphs. */
export const CHILD_MODE_SHARED = [
  "For a child on another provider, when no mode fits, when a mode of that provider has no `permissionTier`, or when your own mode has none, open the child in that provider's mode with the id `default`, else in its first mode, and say so in your reply.",
  "Your own mode is `currentModeId` in `get_agent_status` for the agent ID in the environment variable `PASEO_AGENT_ID`. Its tier is in `inspect_provider` for your provider.",
] as const;

const headerLines = (childMode: ChildMode) => [
  "# pstack role models",
  "",
  "paseo-pstack writes this file from its `roleModels` and `childMode` settings and from the host's providers and profiles. Do not edit it. Change the settings on the plugin's settings page in the Paseo app, and save them.",
  "",
  "## Opening a child",
  "",
  OPEN_RULE,
  "",
  AGENT_PROFILES_RULE,
  "",
  `The \`childMode\` setting is \`${childMode}\`, so these rules set each child's mode:`,
  "",
  ...[...CHILD_MODE_RULES[childMode], ...CHILD_MODE_SHARED].flatMap((rule) => [rule, ""]),
  "## How to read it",
  "",
  "Each role below takes the place of that role's line in `pstack-models.mdc`. A role has one or more seats, and each seat is one child agent. `arena runners` and `interrogate reviewers` run one child per seat. `arena cross-judge pool` has one seat, its judges in the order to try them. Every other role has one seat.",
  "",
  `A seat lists its entries in the order to try them, numbered from 1. Open the first entry that is available. An entry is \`<provider>/<model> <thinking>\`, \`profile:<id>\` with an optional thinking level, or \`inherit-parent\`. For \`<provider>/<model> <thinking>\`, pass \`<provider>/<model>\` as the \`provider\` of \`create_agent\` and the thinking level as \`settings.thinkingOptionId\`. ${PROFILE_LINE} \`inherit-parent\` means your own provider and model, the \`provider\` and \`model\` that \`get_agent_status\` gives for the agent ID in \`PASEO_AGENT_ID\`. It has your model's family when you know your model.`,
  "",
  "After each entry come its model family and vendor, where it comes from, and its mark. `from setting` is the user's list for the role. `from pstack` is pstack's default. `from default list` is the user's default list, which every role tries after its own entries. The mark `available` means the host offered the entry when this file was written. `not available: <reason>` means it did not. `mark unknown: <reason>` means the plugin could not tell, so try the entry.",
  "",
  "## When to open the next entry",
  "",
  "Open the seat's next entry in each of these cases, and note the reason word:",
  "",
  "- The entry is marked `not available`. The reason word is `marked <reason>`, such as `marked provider disabled`.",
  "- `create_agent` fails because the provider is missing, disabled or not ready, the session did not start, or the provider has no MCP support. The reason words are `provider missing`, `provider disabled`, `provider not ready`, `session did not start` and `no MCP support`.",
  "- `create_agent` fails because the first turn was refused or did not start. The reason word is `run did not start`. The call may have made the child before it failed: look with `list_agents` for a child that this call made, and archive it only if one is there.",
  "- The child errors. Read it with `get_agent_activity`. A child with no assistant text and no tool call before its error never started: archive it and open the next entry with the same brief. The reason word is `first-turn error`. A child with either began work: open the next entry with the same brief plus that child's activity, in the same workspace. The reason word is `failed mid-run`.",
  "- The child's reply still does not end with the marker after one follow-up. The marker line section says what to do, with the reason words `brief not read` and `failed mid-run`.",
  "",
  "A mode error or an input error is not a reason to move on. Fix the call and try the same entry once more. For a mode error, read the modes with `inspect_provider` and pass one as `settings.modeId`. When the second call fails too, open the next entry with the reason word `session did not start`.",
  "",
  "Decide from what the call returned, from the child's status and from the marker check, never from the error text, because the text differs by provider. Never copy Paseo's error text into a reply or report, because it can list every provider ID on the host. Write the reason word instead.",
  "",
  "## The marker line",
  "",
  MARKER_RULES[0],
  "",
  `    ${MARKER_LINE}`,
  "",
  MARKER_RULES[1],
  "",
  MARKER_RULES[2],
  "",
  `    ${FOLLOW_UP}`,
  "",
  MARKER_RULES[3],
  "",
  MARKER_RULES[4],
  "",
  "## Rules",
  "",
  ...RULES.map((rule, index) => `${index + 1}. ${rule}`),
  "",
  "## Report lines",
  "",
  "Write one `Fallback` line for each seat that fell back from its first entry, and the `Family check` lines that rule 4 and rule 5 call for. Write no other `Fallback` or `Family check` line. Put every line at the end of the reply that reports the children's work. Also put the `arena runners` and `arena cross-judge pool` lines in the arena synthesis note, the `interrogate reviewers` lines in the interrogate report after **Dropped**, and every line in the verdict of a review that a caller asked for.",
  "",
  "Write the lines word for word. `<n> of <N>` is `1 of 1` for a role with one seat. `<i>`, `<j>` and `<k>` are entry numbers in the seat's list in this file. `<model>` is the model ID and thinking level, such as `claude-fable-5-2 high`. For a profile, it is the profile's model from `list_profiles`, or `profile without model`. For `inherit-parent`, it is `inherit-parent`, then your model when you know it. A line never holds a provider ID, a provider label, a profile ID or name, or Paseo's error text. End a `Fallback` line with ` Family changed.` only when the planned and the opened families differ.",
  "",
  ...REPORT_LINES.map((line) => `    ${line}`),
  "",
  REASON_SENTENCE,
];

function familyText(family: Family, profilesRead: boolean): string {
  if (family.kind === "known") return `family ${family.family}, vendor ${family.vendor}`;
  // With no host read, every profile looks missing; say what is known instead.
  return `family unknown: ${family.why === "profile missing" && !profilesRead ? "profiles not read" : family.why}`;
}

function markText(mark: Mark): string {
  switch (mark.kind) {
    case "available":
      return "available";
    case "not available":
      return `not available: ${mark.reason}`;
    case "unknown":
      return `mark unknown: ${mark.reason}`;
    default: {
      const exhaustive: never = mark;
      return exhaustive;
    }
  }
}

function seatLines(seat: SeatPlan, n: number, count: number, host: HostRead): string[] {
  const entry = (step: Step, index: number) => {
    const parts = [formatEntry(step.target), familyText(step.family, host.kind === "read"), `from ${step.from}`];
    if (host.kind === "read") parts.push(markText(markTarget(step.target, host.host)));
    return `${index + 1}. ${parts.join("; ")}`;
  };
  return [`Seat ${n} of ${count}:`, ...[seat.first, ...seat.fallbacks].map(entry)];
}

/**
 * The file: the header with the run-time rules and the rules of `childMode`, then each role's
 * seats. `host` gives the marks; when it failed, no entry has a mark and the file says why.
 */
export function renderRoleModelsFile({
  plans,
  host,
  warnings,
  childMode,
}: {
  plans: readonly RolePlan[];
  host: HostRead;
  warnings: readonly string[];
  childMode: ChildMode;
}): string {
  const lines = headerLines(childMode);
  if (host.kind === "failed") {
    lines.push(
      "",
      "The plugin could not read the host's providers and profiles when it wrote this file, so no entry has a mark. Try each entry in order, and apply the rules above.",
    );
  }
  lines.push("", "## Roles");
  for (const plan of plans) {
    const seats = "seats" in plan ? plan.seats : [plan.seat];
    lines.push("", `### ${plan.role}`, "", ...seats.flatMap((seat, index) => seatLines(seat, index + 1, seats.length, host)));
  }
  if (warnings.length > 0) lines.push("", "## Warnings", "", ...warnings.map((warning) => `- ${warning}`));
  return `${lines.join("\n")}\n`;
}

/** A provider ID in the file can hold an account name, so only the owner may read it. */
const FILE_MODE = 0o600;

/** Whether the file holds `text` and has `FILE_MODE`. A file from an older version can have a wider mode. */
async function isCurrent(file: string, text: string): Promise<boolean> {
  let handle;
  try {
    handle = await open(file, "r");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
  try {
    return ((await handle.stat()).mode & 0o777) === FILE_MODE && (await handle.readFile("utf8")) === text;
  } finally {
    await handle.close();
  }
}

/**
 * Writes the file through a temporary file with `FILE_MODE` and a rename, so a reader never sees
 * half of it and the file keeps that mode. A file that already holds the text with that mode is not
 * written again. Callers serialize calls, so the last call's text stays.
 */
export async function writeRoleModelsFile({ paseoHome, text }: { paseoHome: string; text: string }): Promise<RoleModelsFile> {
  const target = roleModelsFilePath(paseoHome);
  if (!(await isCurrent(target, text))) {
    await mkdir(path.dirname(target), { recursive: true });
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      // `wx` creates the file, so the mode applies.
      await writeFile(temporary, text, { mode: FILE_MODE, flag: "wx" });
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  if (!isRoleModelsFile(target)) throw new Error(`${target} is missing after the write`);
  return target;
}
