import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { DEFAULT_ROLE_MODELS, formatEntry, modelTarget, type ModelTarget } from "../shared/role-models.ts";

// A weekly sync can bring new upstream defaults. A name or a layout this file cannot read fails
// the test. Fix it with a reviewed change here and to DEFAULT_ROLE_MODELS, never with a skip.

const SOURCE = "pstack/skills/setup-pstack/SKILL.md";
const PROVIDER_BY_PREFIX = { "claude-": "claude", "gemini-": "antigravity", "gpt-": "codex" };
const THINKING = ["low", "medium", "high", "xhigh"]; // the ladder in setup-pstack step 3

/** The lines of the one fenced block under "### 5.", or a throw that names what is missing. */
function step5Block(markdown: string): string[] {
  const blocks: string[][] = [];
  let open: { char: string; length: number; indent: number; lines: string[] } | null = null;
  let inStep5 = false;
  let found = false;
  let inComment = false;
  // A fence is what CommonMark opens: 3 or more backticks or tildes, indented 0 to 3 spaces.
  // Fences come before headings, so a `#` line inside a block never ends step 5. An HTML comment
  // block (a line that starts with `<!--`, through the line that holds `-->`) holds no fences.
  for (const line of markdown.split("\n")) {
    if (open === null) {
      if (inComment || /^ {0,3}<!--/.test(line)) {
        inComment = !line.includes("-->");
        continue;
      }
      const [, indent = "", ticks = "", info = ""] = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
      if (ticks && !(ticks.startsWith("`") && info.includes("`"))) {
        open = { char: ticks.charAt(0), length: ticks.length, indent: indent.length, lines: [] };
      } else if (/^ {0,3}#{1,6}([ \t]|$)/.test(line)) {
        inStep5 = line.trimStart().startsWith("### 5. ");
        found ||= inStep5;
      }
      continue;
    }
    const [, closing = ""] = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line) ?? [];
    if (closing.startsWith(open.char) && closing.length >= open.length) {
      if (inStep5) blocks.push(open.lines);
      open = null;
    } else {
      open.lines.push(line.replace(new RegExp(`^ {0,${open.indent}}`), ""));
    }
  }
  assert.ok(found, `${SOURCE}: no "### 5." heading`);
  assert.ok(open === null || !inStep5, `${SOURCE}: step 5 has a code block that never closes`);
  const [block, ...others] = blocks;
  assert.ok(block, `${SOURCE}: step 5 has no code block`);
  assert.ok(others.length === 0, `${SOURCE}: step 5 has ${blocks.length} code blocks; it must have exactly one`);
  return block;
}

/** The `<role>: <entry>, ...` lines after the front matter, or a throw that names what is wrong. */
function roleLines(block: string[]): Map<string, string[]> {
  assert.ok(block[0] === "---", `${SOURCE}: step 5's code block does not open its front matter with "---"`);
  const close = block.indexOf("---", 1);
  assert.ok(close > 0, `${SOURCE}: step 5's code block has no closing "---" for its front matter`);
  const roles = new Map<string, string[]>();
  for (const line of block.slice(close + 1)) {
    if (line.trim() === "" || line.startsWith("#")) continue;
    const [, role, list] = /^([^:]+): (.+)$/.exec(line) ?? [];
    assert.ok(role && list, `${SOURCE}: step 5 line ${JSON.stringify(line)} is not "<role>: <entry>, <entry>"`);
    assert.ok(Object.hasOwn(DEFAULT_ROLE_MODELS, role), `${SOURCE}: step 5 has a line for unknown role "${role}"`);
    assert.ok(!roles.has(role), `${SOURCE}: step 5 has two lines for role "${role}"`);
    roles.set(role, list.split(",").map((entry) => entry.trim()));
  }
  for (const role of Object.keys(DEFAULT_ROLE_MODELS)) {
    assert.ok(roles.has(role), `${SOURCE}: step 5 has no line for role "${role}"`);
  }
  return roles;
}

/** `<model>-<thinking>[-fast]` to {provider, model, thinking}, or a throw with the role and the entry. */
function toPaseo(role: string, entry: string): ModelTarget {
  const where = `${SOURCE}: role "${role}", entry "${entry}"`;
  const provider = Object.entries(PROVIDER_BY_PREFIX).find(([prefix]) => entry.startsWith(prefix))?.[1];
  assert.ok(provider, `${where}: unknown model prefix`);
  const parts = entry.replace(/-fast$/, "").split("-");
  const thinking = parts.pop() ?? "";
  assert.ok(THINKING.includes(thinking), `${where}: unknown thinking label "${thinking}"`);
  return modelTarget(provider, parts.join("-"), thinking);
}

it("DEFAULT_ROLE_MODELS equals the defaults in setup-pstack step 5", () => {
  const markdown = readFileSync(path.resolve(import.meta.dirname, "..", SOURCE), "utf8");
  const upstream = roleLines(step5Block(markdown));
  const differences = Object.entries(DEFAULT_ROLE_MODELS).flatMap(([role, ours]) => {
    const theirs = (upstream.get(role) ?? []).map((entry) => toPaseo(role, entry));
    if (isDeepStrictEqual(theirs, ours)) return [];
    return [`"${role}": step 5 gives ${theirs.map(formatEntry).join(", ")}; ours is ${ours.map(formatEntry).join(", ")}`];
  });
  assert.ok(
    differences.length === 0,
    `DEFAULT_ROLE_MODELS in shared/role-models.ts differs from ${SOURCE}:\n${differences.join("\n")}`,
  );
});

const STEP5 = "### 5. Write it\n\n```text\n---\nalwaysApply: true\n---\nfeature: a-high\n```\n";

it("step 5 ends at a heading of 1 to 6 hashes only; seven hashes are text", () => {
  const text = `${STEP5}\n####### Example\n\n~~~text\nmore\n~~~\n`;
  assert.throws(() => step5Block(text), /2 code blocks/);
});

it("a fence inside a multi-line HTML comment is not counted", () => {
  const text = `${STEP5}\n<!--\n~~~text\nold\n~~~\n-->\n`;
  assert.equal(step5Block(text).length, 4);
});
