import { withModels } from "@/lib/llm";
import { fromPlainText } from "@/lib/ingest/resume";
import { runQuickRead } from "@/lib/pipeline/quick";
import { extractCandidate } from "@/lib/pipeline/extract";
import { matchAll } from "@/lib/pipeline/match";
import { finishAssessment } from "@/lib/pipeline/assess";
import { decisiveRequirements } from "@/lib/pipeline/aggregate";
import { scoreInterview } from "@/lib/pipeline/debriefScore";
import type { PostingSnapshot } from "@/lib/ingest/posting";
import type { RequirementMatch } from "@/lib/schema";
import { agreement, describe, overlap, pct, type Agreement, type LevelPair } from "./metrics";
import { debriefVsLabels } from "./free";
import { readFor, type Kept } from "./types";

/**
 * The evals that make model calls. Shared by the admin page (each run is a
 * click) and the scripts (each run needs --allow-spend). Models are chosen
 * with withModels(), never by setting MODEL_* in process.env: inside the live
 * server that would change the model of every concurrent user's read.
 */

const PROVIDER_KEY: Record<string, string> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  google: "GOOGLE_GENERATIVE_AI_API_KEY",
};
export function hasKey(spec: string): boolean {
  const env = PROVIDER_KEY[spec.slice(0, spec.indexOf(":"))];
  return Boolean(env && process.env[env]);
}

const OTHER_LAB: Record<string, string> = { anthropic: "openai:gpt-5", openai: "anthropic:claude-opus-4-8" };

export type ReadsEval = {
  reference: string;
  reads: number;
  levels: Agreement;
  verdictAgree: number;
  decisiveOverlap: number;
  counterPerReq: { quick: number; reference: number };
  report: string;
};

/**
 * Eval 1: the quick read against the detailed pipeline on a different lab,
 * over the same requirements. Bias above 0 means the quick read — the
 * default — scores people higher than the reference.
 */
export async function evalReads(kept: Kept, opts: { reference?: string; limit?: number } = {}): Promise<ReadsEval> {
  const reference = opts.reference ?? "anthropic:claude-opus-4-8";
  if (!hasKey(reference)) throw new Error(`No key for ${reference} on this server.`);
  const seen = new Set<string>();
  const reads = kept.reads
    .filter((r) => !r.payload.result.previous && r.payload.snapshot && r.payload.docs?.length)
    .filter((r) => {
      const key = r.ref.split("|").slice(0, 2).join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, opts.limit ?? 5);
  if (!reads.length) throw new Error("No reads with their CV stored yet. Run a read in owner mode first.");

  const all: LevelPair[] = [];
  const lines: string[] = [];
  let verdictAgree = 0;
  const decisive: number[] = [];
  let counterQ = 0;
  let counterR = 0;
  let n = 0;

  for (const read of reads) {
    const { target } = read.payload.result;
    const docs = read.payload.docs.map((d) => fromPlainText(d.text, d.filename));
    const notes = read.payload.notes;
    const q = await runQuickRead({ snapshot: read.payload.snapshot as unknown as PostingSnapshot, docs, notes, target });
    const { refMatches, workAuth } = await withModels(
      {
        extract_evidence: reference,
        match: reference,
        adversary: OTHER_LAB[reference.slice(0, reference.indexOf(":"))] ?? reference,
      },
      async () => {
        const ev = await extractCandidate(docs, notes);
        const results = await matchAll({
          target,
          profile: ev.profile,
          candidateSource: [...docs.map((d) => d.text), notes ?? ""].join("\n\n"),
        });
        return { refMatches: results.map((r) => r.match) as RequirementMatch[], workAuth: ev.profile.workAuth };
      },
    );
    const r = finishAssessment({ target, matches: refMatches, workAuth });

    const qBy = new Map(q.assessment.matches.map((m) => [m.requirementId, m]));
    const pairs: LevelPair[] = [];
    const diffs: string[] = [];
    for (const m of refMatches) {
      const qm = qBy.get(m.requirementId);
      if (!qm) continue;
      pairs.push({ id: m.requirementId, candidate: qm.level, reference: m.level });
      counterQ += qm.counter.length;
      counterR += m.counter.length;
      n++;
      if (qm.level !== m.level) {
        const req = target.requirements.find((x) => x.id === m.requirementId);
        diffs.push(`  - ${m.requirementId} ${req?.text ?? ""}: quick ${qm.level}, reference ${m.level}`);
      }
    }
    all.push(...pairs);
    if (q.assessment.verdict === r.verdict) verdictAgree++;
    const dq = decisiveRequirements(target, q.assessment.matches).slice(0, 2);
    const dr = decisiveRequirements(target, refMatches).slice(0, 2);
    decisive.push(overlap(dq, dr));
    lines.push(
      `- **${target.title}${target.company ? ` — ${target.company}` : ""}**: verdict quick ${q.assessment.verdict} / reference ${r.verdict}; ` +
        `"what decides it" quick ${dq.join(", ")} / reference ${dr.join(", ")}; ${describe(agreement(pairs))}`,
      ...diffs,
    );
  }

  const levels = agreement(all);
  const decisiveOverlap = decisive.reduce((a, b) => a + b, 0) / decisive.length;
  const counterPerReq = { quick: counterQ / Math.max(1, n), reference: counterR / Math.max(1, n) };
  const report = [
    `# Eval 1 — quick read vs a ${reference} reference`,
    ``,
    `${reads.length} read(s), the same requirements scored both ways. Bias above 0 means the quick read scores higher (more generous) than the reference.`,
    ``,
    `- levels: ${describe(levels)}`,
    `- verdict agrees: ${verdictAgree}/${reads.length}`,
    `- "what decides this application" (top 2) shared: ${pct(decisiveOverlap)}`,
    `- counter-evidence per requirement: quick ${counterPerReq.quick.toFixed(2)}, reference ${counterPerReq.reference.toFixed(2)}`,
    ``,
    `## Per read — every disagreement, for a human to judge`,
    ...lines,
  ].join("\n");
  return { reference, reads: reads.length, levels, verdictAgree, decisiveOverlap, counterPerReq, report };
}

export type RescoreEval = {
  models: Array<{ model: string; levels: Agreement; practiseOverlap: number; coverage: [number, number] }>;
  interviews: number;
  report: string;
};

/**
 * Eval 2, re-scored: the same interviews scored again on each model (by
 * default both labs' fast models), each against the owner's own scores.
 */
export async function rescoreDebriefs(
  kept: Kept,
  opts: { models?: string[] } = {},
): Promise<RescoreEval> {
  const models = (opts.models ?? ["openai:gpt-5.4-mini", "anthropic:claude-haiku-5-5"]).filter(hasKey);
  if (!models.length) throw new Error("No key on this server for any of the models to re-score with.");
  const labelled = kept.interviews.filter((i) => kept.labels.has(i.payload.endedAt));
  if (!labelled.length) throw new Error('No interview has your own scores yet. Set "Your score (eval)" on a debrief first.');

  const out = models.map((model) => ({ model, levels: [] as LevelPair[], practise: [] as number[], coverage: [0, 0] as [number, number] }));
  for (const interview of labelled) {
    const read = readFor(kept, interview);
    if (!read) continue;
    const { target, assessment } = read.payload.result;
    const labels = kept.labels.get(interview.payload.endedAt)!;
    for (const o of out) {
      const d = await withModels({ debrief: o.model }, () =>
        scoreInterview({ target, cvMatches: assessment.matches, askedIds: interview.payload.askedIds, turns: interview.payload.turns }),
      );
      const v = debriefVsLabels(d, labels, target);
      o.levels.push(...v.levels);
      o.practise.push(v.practiseOverlap);
      o.coverage = [o.coverage[0] + v.coverage[0], o.coverage[1] + v.coverage[1]];
    }
  }
  const result = out.map((o) => ({
    model: o.model,
    levels: agreement(o.levels),
    practiseOverlap: o.practise.reduce((a, b) => a + b, 0) / Math.max(1, o.practise.length),
    coverage: o.coverage,
  }));
  const report = [
    `# Eval 2 — interviews re-scored on each model, against your scores`,
    ``,
    `${labelled.length} interview(s). Bias above 0 means the model scores answers higher than you do.`,
    ``,
    ...result.map(
      (r) =>
        `**${r.model}**\n  levels: ${describe(r.levels)}\n  "not reached" calls agree: ${r.coverage[0]}/${r.coverage[1]}\n  your practise-first it also picked: ${pct(r.practiseOverlap)}`,
    ),
  ].join("\n");
  return { models: result, interviews: labelled.length, report };
}
