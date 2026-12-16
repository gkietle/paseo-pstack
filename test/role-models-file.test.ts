import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NO_ROLE_MODELS, resolveRolePlans } from "../shared/role-models.ts";
import { PROFILE_MARK } from "../shared/apply-settings.ts";
import { INSTALL_MARKER } from "../server/install/hash.ts";
import {
  AGENT_PROFILES_RULE,
  CHILD_MODE_RULES,
  CHILD_MODE_SHARED,
  MARKER_RULES,
  OPEN_RULE,
  PROFILE_LINE,
  REASON_SENTENCE,
  REASON_WORDS,
  REPORT_LINES,
  RULES,
  renderRoleModelsFile,
  roleModelsFilePath,
  writeRoleModelsFile,
  type ChildMode,
} from "../server/role-models-file.ts";

const adapter = readFileSync(path.resolve(import.meta.dirname, "..", "pstack", "skills", "pstack", "docs", "harness", "paseo.md"), "utf8");
const render = (childMode: ChildMode) =>
  renderRoleModelsFile({ plans: resolveRolePlans(NO_ROLE_MODELS, []), host: { kind: "failed", why: "a Paseo call failed" }, warnings: [], childMode });
const header = render("no-wider");
const CHILD_MODES = ["no-wider", "full-access"] as const satisfies readonly ChildMode[];

// The coordinator reads the rules in two places: the role models file's header and the Paseo adapter.
describe("the report lines and reason words", () => {
  for (const [name, text] of [["the role models file", header], ["the Paseo adapter", adapter]] as const) {
    it(`appear word for word in ${name}`, () => {
      for (const line of REPORT_LINES) assert.ok(text.includes(line), `${name} lacks: ${line}`);
      for (const word of REASON_WORDS) assert.ok(text.includes(`\`${word}\``), `${name} lacks the reason word ${word}`);
      assert.ok(text.split("\n").includes(REASON_SENTENCE), `${name} lacks the reason words sentence as the header has it`);
    });
  }
});

describe("the six rules", () => {
  // Each rule is a numbered line of its own, so a rule that is shorter, longer or renumbered in one place fails.
  for (const [name, text] of [["the role models file", header], ["the Paseo adapter", adapter]] as const) {
    it(`appear word for word, numbered 1 to 6, in ${name}`, () => {
      const lines = text.split("\n");
      RULES.forEach((rule, index) => {
        assert.ok(lines.includes(`${index + 1}. ${rule}`), `${name} lacks rule ${index + 1} as the header has it: ${rule}`);
      });
    });
  }
});

describe("the marker line", () => {
  // Written out here, not imported, so a change to the approved text fails.
  const markerLine = "End every reply with the line `pstack: brief read`.";
  const followUp = "Your last reply did not end with the line `pstack: brief read`. Send your reply again and end it with that line.";
  for (const [name, text] of [["the role models file", header], ["the Paseo adapter", adapter]] as const) {
    it(`and the follow-up appear word for word, each on a line of its own, in ${name}`, () => {
      const lines = text.split("\n").map((line) => line.trim());
      assert.ok(lines.includes(markerLine), `${name} lacks the marker line`);
      assert.ok(lines.includes(followUp), `${name} lacks the follow-up`);
      assert.ok(text.includes("`brief not read`"), `${name} lacks the reason word brief not read`);
    });
    it(`rules appear word for word, in order, in ${name}`, () => {
      const lines = text.split("\n");
      const at = MARKER_RULES.map((rule, index) => {
        const line = lines.indexOf(rule);
        assert.ok(line >= 0, `${name} lacks marker rule ${index + 1} as the header has it: ${rule}`);
        return line;
      });
      assert.deepEqual([...at].sort((a, b) => a - b), at, `${name} has the marker rules out of order`);
      assert.ok(lines.slice(at[0], at[1]).some((line) => line.trim() === markerLine), `${name} lacks the marker line after marker rule 1`);
      assert.ok(lines.slice(at[2], at[3]).some((line) => line.trim() === followUp), `${name} lacks the follow-up after marker rule 3`);
    });
  }
});

describe("the profile line", () => {
  // Written out here, not imported, so a change to the approved text fails. The fields are the ones
  // Paseo 0.21.3's `list_profiles` tells a caller to copy, and the `create_agent` input that takes each.
  const approved =
    "For `profile:<id>`, read the profile with `list_profiles` and copy into `create_agent` the fields that tool names. Pass `<provider>/<model>` as `provider`, or `<provider>/default` when the profile has no model. Pass its `modeId`, `thinkingOptionId`, `systemPrompt` and `options` as `settings.modeId`, `settings.thinkingOptionId`, `settings.systemPrompt` and `settings.features`. A thinking level in the entry takes the place of the profile's.";
  it("is the approved text", () => assert.equal(PROFILE_LINE, approved));
  for (const [name, text] of [["the role models file", header], ["the Paseo adapter", adapter]] as const) {
    it(`appears word for word, once, in ${name}`, () => {
      assert.equal(text.split(approved).length - 1, 1, `${name} lacks the profile line, or holds it twice`);
    });
  }
});

// With no coordinator line, these paragraphs are the only place a lead reads how to open a child.
describe("the open rule", () => {
  // Written out here, not imported, so a change to the approved text fails.
  const approved =
    "Open each child of a pstack role with Paseo's `create_agent` tool, on the first available entry of its seat in the role models file, never with your provider's own subagent tool. The child then runs in Paseo on its entry's provider, whatever your own provider is: a Claude Code agent can open a Codex child, and a Codex agent a Claude Code child.";
  it("is the approved text", () => assert.equal(OPEN_RULE, approved));
  for (const [name, text] of [["the role models file", header], ["the Paseo adapter", adapter]] as const) {
    it(`is a paragraph of its own in ${name}`, () => assert.ok(text.split("\n").includes(approved), `${name} lacks the open rule`));
  }
});

// A user's own profile can carry the id `poteto-agent` or `comment-sicko`; only the mark shows the plugin wrote it.
describe("the agent profiles rule", () => {
  // Written out here, not imported, so a change to the mark that the settings page writes fails.
  const mark = "Written by the paseo-pstack plugin from its settings page.";
  it("names the mark word for word", () => {
    assert.equal(PROFILE_MARK, mark);
    assert.ok(AGENT_PROFILES_RULE.includes(`\`${mark}\``));
  });
  it("is a paragraph of its own in the role models file, for each childMode value", () => {
    for (const childMode of CHILD_MODES) assert.ok(render(childMode).split("\n").includes(AGENT_PROFILES_RULE), childMode);
  });
  it("is in the Paseo adapter's row for the two agent types", () => {
    const row = adapter.split("\n").find((line) => line.startsWith("| `poteto-agent`, `comment-sicko` |"));
    assert.ok(row?.includes(AGENT_PROFILES_RULE), "the adapter's row lacks the agent profiles rule");
  });
  it("uses a reason word that the rules define", () => {
    assert.ok(REASON_WORDS.includes("marked <reason>") && AGENT_PROFILES_RULE.includes("`marked profile missing`"));
  });

  // A folder that someone else put in place of the plugin's has no marker, so the lead checks for it.
  it("names the install marker file that the installer writes, in the role models file and the Paseo adapter", () => {
    assert.equal(INSTALL_MARKER, ".paseo-pstack-install");
    const row = adapter.split("\n").find((line) => line.startsWith("| `poteto-agent`, `comment-sicko` |"));
    for (const [name, text] of [["the role models file", header], ["the adapter's row", row ?? ""]] as const) {
      assert.ok(text.includes(`\`${INSTALL_MARKER}\``), `${name} lacks the marker file name`);
    }
  });

  it("names each skill folder that a profile's system prompt reads", () => {
    for (const folder of ["`~/.agents/skills/pstack/` for both agents", "`~/.agents/skills/poteto-mode/` for `poteto-agent`"]) {
      assert.ok(AGENT_PROFILES_RULE.includes(folder), folder);
    }
  });

  it("tells the lead in the Paseo adapter that comment-sicko edits nothing and the skill that opened it applies the deletions", () => {
    const row = adapter.split("\n").find((line) => line.startsWith("| `poteto-agent`, `comment-sicko` |"));
    const approved =
      "A `comment-sicko` child runs read-only in Paseo. Without the profile, open it as the `readonly: true` row says. It reports each deletion it proposes, with the file, the line, the comment and the reason, and edits nothing. The skill that opened it applies the accepted deletions itself.";
    assert.ok(row?.includes(approved), "the adapter's row lacks the comment-sicko sentences");
  });
});

describe("the child mode rules", () => {
  const paragraphs = (text: string) => text.split("\n");
  for (const childMode of CHILD_MODES) {
    const other = CHILD_MODES.find((mode) => mode !== childMode) ?? childMode;
    const file = render(childMode);
    it(`for ${childMode}, the file names the value and holds its rules, then the shared rules, in order`, () => {
      const lines = paragraphs(file);
      assert.ok(lines.includes(`The \`childMode\` setting is \`${childMode}\`, so these rules set each child's mode:`));
      const at = [...CHILD_MODE_RULES[childMode], ...CHILD_MODE_SHARED].map((rule) => {
        const line = lines.indexOf(rule);
        assert.ok(line >= 0, `the ${childMode} file lacks: ${rule}`);
        return line;
      });
      assert.deepEqual([...at].sort((a, b) => a - b), at, `the ${childMode} file has its mode rules out of order`);
    });
    it(`for ${childMode}, the file holds no rule of ${other} alone`, () => {
      for (const rule of CHILD_MODE_RULES[other]) {
        if (CHILD_MODE_RULES[childMode].includes(rule)) continue;
        assert.ok(!paragraphs(file).includes(rule), `the ${childMode} file holds a ${other} rule: ${rule}`);
      }
    });
    it(`the Paseo adapter holds every ${childMode} rule as a paragraph of its own`, () => {
      for (const rule of CHILD_MODE_RULES[childMode]) assert.ok(paragraphs(adapter).includes(rule), `the adapter lacks: ${rule}`);
    });
  }
  it("the Paseo adapter holds the shared rules as paragraphs of their own", () => {
    for (const rule of CHILD_MODE_SHARED) assert.ok(paragraphs(adapter).includes(rule), `the adapter lacks: ${rule}`);
  });
});

// A provider ID in the file can hold an account name, so only the file's owner may read it.
describe("the written file", () => {
  const mode = (file: string) => statSync(file).mode & 0o777;

  async function writeOver(existing: string | null) {
    const paseoHome = mkdtempSync(path.join(tmpdir(), "paseo-pstack-mode-"));
    try {
      const target = roleModelsFilePath(paseoHome);
      if (existing !== null) {
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, existing);
        chmodSync(target, 0o644);
      }
      const written = await writeRoleModelsFile({ paseoHome, text: header });
      return { mode: mode(written), text: readFileSync(written, "utf8") };
    } finally {
      rmSync(paseoHome, { recursive: true, force: true });
    }
  }

  it("has mode 0600 when it is new", async () => {
    assert.deepEqual(await writeOver(null), { mode: 0o600, text: header });
  });

  it("has mode 0600 when it replaces a file with mode 0644", async () => {
    assert.deepEqual(await writeOver("an older file"), { mode: 0o600, text: header });
  });

  it("has mode 0600 when a file with mode 0644 already holds the same text", async () => {
    assert.deepEqual(await writeOver(header), { mode: 0o600, text: header });
  });
});
