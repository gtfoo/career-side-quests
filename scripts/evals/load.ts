/**
 * The owner-mode export (account page → "Download everything", or
 * GET /api/keep?export=1), indexed for the evals. The file holds a CV and
 * call transcripts: it lives in evals/data/, which is gitignored, and never
 * anywhere that is committed.
 */
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Debrief, Turn } from "../../src/lib/pipeline/debrief";
import type { HumanLabels } from "../../src/lib/evals/metrics";
import type { JobTarget, Assessment } from "../../src/lib/schema";

export const DATA_DIR = join("evals", "data");

export type KeptRead = {
  ref: string;
  created_at: string;
  payload: {
    result: { mode?: string; target: JobTarget; assessment: Assessment; capturedAt: string; previous?: Record<string, number> };
    docs: Array<{ filename: string; text: string }>;
    snapshot: { title: string | null; locations: string[]; fidelity: string; text: string; capturedAt: string } | null;
    notes?: string;
  };
};
export type KeptInterview = {
  ref: string;
  payload: { readKey: string; askedIds: string[]; turns: Turn[]; endedAt: string; role?: string };
};
export type KeptCall = { ref: string; payload: { mode: string; captions: Array<{ role: "user" | "agent"; text: string; at: number }> } };

export type Kept = {
  reads: KeptRead[];
  interviews: KeptInterview[];
  debriefs: Map<string, Debrief>;
  labels: Map<string, HumanLabels>;
  calls: KeptCall[];
};

export function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

export function loadKept(path = arg("data", join(DATA_DIR, "kept.json"))!): Kept {
  let raw: { records?: Array<{ kind: string; ref: string; created_at: string; payload: unknown }> };
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    console.error(
      `No export at ${path}.\n` +
        `Download it from the account page ("Download everything (JSON)") and save it there, or pass --data <file>.`,
    );
    process.exit(2);
  }
  const records = raw.records ?? [];
  const of = (k: string) => records.filter((r) => r.kind === k);
  return {
    reads: of("read") as unknown as KeptRead[],
    interviews: of("interview") as unknown as KeptInterview[],
    debriefs: new Map(of("debrief").map((r) => [r.ref, r.payload as Debrief])),
    labels: new Map(of("label").map((r) => [r.ref, (r.payload as { levels: HumanLabels }).levels])),
    calls: of("call") as unknown as KeptCall[],
  };
}

/** The read an interview was held against: same read key, the latest one before it ended. */
export function readFor(kept: Kept, interview: KeptInterview): KeptRead | undefined {
  return kept.reads
    .filter((r) => r.ref.startsWith(`${interview.payload.readKey}|`) && r.created_at <= interview.payload.endedAt)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .at(-1);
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
 * different name and drop the base URL, for this process only: the eval's
 * calls go to Anthropic's API directly, and nothing about the session
 * changes. Elsewhere (a laptop, the droplet) a plain ANTHROPIC_API_KEY works
 * as usual and this does nothing.
 */
export function useEvalAnthropicKey(): void {
  const k = process.env.EVAL_ANTHROPIC_API_KEY;
  if (!k) return;
  process.env.ANTHROPIC_API_KEY = k;
  delete process.env.ANTHROPIC_BASE_URL;
}

/** Is there a key for this "provider:model" spec? */
export function hasKey(spec: string): boolean {
  const p = spec.slice(0, spec.indexOf(":"));
  const env = { openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY", google: "GOOGLE_GENERATIVE_AI_API_KEY" }[p];
  return Boolean(env && process.env[env]);
}
