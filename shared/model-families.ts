/**
 * The model family of each model ID that `list_models` gave for the `claude` and `codex` providers
 * on 2026-12-12 and for the `antigravity` provider on 2026-12-07. The families follow arena
 * Phase A: `claude-fable`, `claude`, `gemini`, and any other ID's text before its first hyphen.
 * The family comes from the model ID, not the provider, because one provider serves models of
 * several families.
 */
export const KNOWN_MODELS: Readonly<Record<string, string>> = {
  "claude-fable-5-2": "claude-fable",
  "claude-fable-5-1": "claude-fable",
  "claude-fable-5": "claude-fable",
  "claude-fable-5[1m]": "claude-fable",
  "claude-opus-5-5": "claude",
  "claude-opus-5": "claude",
  "claude-opus-4-8": "claude",
  "claude-opus-4-8[1m]": "claude",
  "claude-opus-4-7": "claude",
  "claude-opus-4-7[1m]": "claude",
  "claude-opus-4-6": "claude",
  "claude-opus-4-6[1m]": "claude",
  "claude-sonnet-5-5": "claude",
  "claude-sonnet-5": "claude",
  "claude-sonnet-5[1m]": "claude",
  "claude-sonnet-4-6": "claude",
  "claude-sonnet-4-6[1m]": "claude",
  "claude-haiku-5-5": "claude",
  "claude-haiku-4-5": "claude",
  "gemini-4-neon": "gemini",
  "gemini-4-carbon": "gemini",
  "gemini-4-hydrogen": "gemini",
  "gemini-pro-orchestrator": "gemini",
  "gemini-pro-orchestrator-neon": "gemini",
  "gemini-pro-orchestrator-argon": "gemini",
  "gpt-6.3-astra": "gpt",
  "gpt-6.2-sol": "gpt",
  "gpt-6.2-astra": "gpt",
  "gpt-6.1-terra": "gpt",
  "gpt-6.1-sol": "gpt",
  "gpt-6-astra": "gpt",
  "gpt-6-sol": "gpt",
  "gpt-6-luna": "gpt",
  "gpt-5.6-luna": "gpt",
};

/**
 * The vendor of each table family. `claude-fable` is its own family but Claude's vendor, which is
 * how arena's judge check counts it. A family missing here is its own vendor.
 */
const VENDOR_OF_FAMILY: Readonly<Record<string, string>> = {
  "claude-fable": "claude",
  claude: "claude",
  gemini: "gemini",
  gpt: "gpt",
};

export function vendorOf(family: string): string {
  return Object.hasOwn(VENDOR_OF_FAMILY, family) ? (VENDOR_OF_FAMILY[family] ?? family) : family;
}

export type FamilyLookup = { kind: "known"; family: string } | { kind: "unknown"; family: string };

/** A model ID missing from the table is its own family, named by its text before the first `-`. */
export function familyOf(model: string): FamilyLookup {
  const known = Object.hasOwn(KNOWN_MODELS, model) ? KNOWN_MODELS[model] : undefined;
  if (known !== undefined) return { kind: "known", family: known };
  const dash = model.indexOf("-");
  return { kind: "unknown", family: dash === -1 ? model : model.slice(0, dash) };
}
