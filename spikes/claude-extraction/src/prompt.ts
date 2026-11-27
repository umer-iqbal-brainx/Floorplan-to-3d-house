// Loads the system prompt, user messages and JSON schema straight from
// docs/ai-extraction-prompt.md so the spike always runs the documented prompt.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const PROMPT_DOC = path.resolve(here, "../../../docs/ai-extraction-prompt.md");

export interface PromptParts {
  system: string;
  pass1Template: string;
  pass2Template: string;
  schema: Record<string, unknown>;
}

/** Returns the first fenced block of `lang` after the heading that starts with `heading`. */
export function fencedAfter(md: string, heading: string, lang: string): string {
  const start = md.indexOf(`\n## ${heading}`);
  if (start < 0) throw new Error(`Heading "## ${heading}" not found in prompt doc`);
  const open = md.indexOf("```" + lang + "\n", start);
  if (open < 0) throw new Error(`No \`\`\`${lang} block after "## ${heading}"`);
  const bodyStart = open + 3 + lang.length + 1;
  const close = md.indexOf("\n```", bodyStart);
  if (close < 0) throw new Error(`Unclosed block after "## ${heading}"`);
  return md.slice(bodyStart, close);
}

export function loadPrompt(docPath = PROMPT_DOC): PromptParts {
  const md = readFileSync(docPath, "utf8");
  return {
    system: fencedAfter(md, "System prompt", "text"),
    pass1Template: fencedAfter(md, "User message (pass 1)", "text"),
    pass2Template: fencedAfter(md, "User message (pass 2", "text"),
    schema: JSON.parse(fencedAfter(md, "Output schema", "json")),
  };
}

/** Replaces `{{key ...}}` placeholders. The whole `{{...}}` is swapped for vars[key]. */
export function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-z_]+)[^}]*\}\}/g, (m, key: string) => {
    if (!(key in vars)) throw new Error(`No value for template placeholder ${m}`);
    return vars[key]!;
  });
}
