/**
 * The owner-mode export (account page → "Download everything", or
 * GET /api/keep?export=1), for running the evals from the command line. The
 * admin page runs the same code against the database directly.
 *
 * The file holds a CV and call transcripts: it lives in evals/data/, which is
 * gitignored, and never anywhere that is committed.
 */
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { indexKept, type Kept, type RawRecord } from "../../src/lib/evals/types";

export const DATA_DIR = join("evals", "data");

export function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

export function loadKept(path = arg("data", join(DATA_DIR, "kept.json"))!): Kept {
  try {
    return indexKept((JSON.parse(readFileSync(path, "utf8")) as { records?: RawRecord[] }).records ?? []);
  } catch {
    console.error(
      `No export at ${path}.\n` +
        `Download it from the account page ("Download everything (JSON)") and save it there, or pass --data <file>.`,
    );
    process.exit(2);
  }
}

/** Write a report into evals/data/results/ (gitignored: it quotes the CV). */
export function writeReport(name: string, body: string): string {
  const file = join(DATA_DIR, "results", `${name}-${new Date().toISOString().slice(0, 16).replace(/:/g, "")}.md`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
  return file;
}

/**
 * Use EVAL_ANTHROPIC_API_KEY for this process, if set.
 *
 * In a Claude Code cloud session, ANTHROPIC_API_KEY is reserved — the
 * environment settings warn it "won't be used", and it never reaches the
 * shell — and ANTHROPIC_BASE_URL points at the session's own routing, which
 * the AI SDK would otherwise honour. So the evals read their key under a
 * different name and drop the base URL, for this process only (the Anthropic
 * provider is created per call in src/lib/llm.ts, so this takes effect even
 * though it runs after the imports). Elsewhere a plain ANTHROPIC_API_KEY
 * works and this does nothing.
 */
export function useEvalAnthropicKey(): void {
  const k = process.env.EVAL_ANTHROPIC_API_KEY;
  if (!k) return;
  process.env.ANTHROPIC_API_KEY = k;
  delete process.env.ANTHROPIC_BASE_URL;
}
