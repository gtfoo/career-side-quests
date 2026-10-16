/**
 * Eval 1 — is the quick read (the default) honest, or just fast?
 *
 *   npm run eval:reads -- --allow-spend [--quick <spec>] [--reference <spec>] [--limit N]
 *
 * For each read in the owner-mode export, holds the requirements fixed (the
 * ones the read actually scored) and scores the same CV twice:
 *
 *   quick      — runQuickRead, exactly as the app runs it (or --quick <spec>)
 *   reference  — the detailed pipeline (evidence extraction, then one call per
 *                requirement) on a DIFFERENT lab's model: --reference, default
 *                anthropic:claude-opus-4-8, with the adversarial pass on the
 *                other lab again.
 *
 * Different labs on purpose: the quick read runs on OpenAI by default, and a
 * reference from the same lab would share its blind spots — agreement would
 * prove less than it seems. The detailed read is the app's own reference, but
 * it too is a model; the owner's judgement on a few reads beats both, which is
 * why the report lists every disagreement for a human to look at.
 *
 * The number that matters most is bias: above 0 means the quick read scores
 * people higher than the reference — the default would be flattering them.
 */
import { requireExplicitApproval } from "../../src/lib/spend";
import { fromPlainText } from "../../src/lib/ingest/resume";
import { runQuickRead } from "../../src/lib/pipeline/quick";
import { extractCandidate } from "../../src/lib/pipeline/extract";
import { matchAll } from "../../src/lib/pipeline/match";
import { finishAssessment } from "../../src/lib/pipeline/assess";
import { decisiveRequirements } from "../../src/lib/pipeline/aggregate";
import type { RequirementMatch } from "../../src/lib/schema";
import { agreement, describe, overlap, pct, type LevelPair } from "../../src/lib/evals/metrics";
import { arg, hasKey, useEvalAnthropicKey, loadKept, writeReport } from "./load";

requireExplicitApproval();
useEvalAnthropicKey();

const OTHER: Record<string, string> = { anthropic: "openai:gpt-5", openai: "anthropic:claude-opus-4-8" };

async function main() {
  const kept = loadKept();
  const reference = arg("reference", "anthropic:claude-opus-4-8")!;
  const quick = arg("quick");
  const limit = Number(arg("limit", "5"));
  for (const spec of [reference, ...(quick ? [quick] : [])]) {
    if (!hasKey(spec)) {
      console.error(
        `No key for ${spec} here. Set that provider's key — in a Claude Code cloud session, as ` +
          `EVAL_ANTHROPIC_API_KEY (ANTHROPIC_API_KEY is reserved there) — or pass a different --reference.`,
      );
      process.exit(2);
    }
  }

  // Original reads only, one per posting+CV: a re-check is the same bar on an edited CV.
  const seen = new Set<string>();
  const reads = kept.reads
    .filter((r) => !r.payload.result.previous && r.payload.snapshot && r.payload.docs?.length)
    .filter((r) => {
      const key = r.ref.split("|").slice(0, 2).join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
  if (!reads.length) {
    console.log("No reads with their CV in the export yet. Run a read in owner mode, then export again.");
    return;
  }

  const all: LevelPair[] = [];
  const lines: string[] = [];
  let verdictAgree = 0;
  const decisive: number[] = [];
  let counterQ = 0;
  let counterR = 0;
  let scoredReqs = 0;

  for (const read of reads) {
    const { target } = read.payload.result;
    const docs = read.payload.docs.map((d) => fromPlainText(d.text, d.filename));
    const notes = read.payload.notes;

    if (quick) process.env.MODEL_QUICK_MATCH = quick;
    else delete process.env.MODEL_QUICK_MATCH;
    const q = await runQuickRead({ snapshot: read.payload.snapshot as never, docs, notes, target });

    process.env.MODEL_EXTRACT_EVIDENCE = reference;
    process.env.MODEL_MATCH = reference;
    process.env.MODEL_ADVERSARY = OTHER[reference.slice(0, reference.indexOf(":"))] ?? reference;
    const ev = await extractCandidate(docs, notes);
    const results = await matchAll({
      target,
      profile: ev.profile,
      candidateSource: [...docs.map((d) => d.text), notes ?? ""].join("\n\n"),
    });
    const refMatches: RequirementMatch[] = results.map((r) => r.match);
    const r = finishAssessment({ target, matches: refMatches, workAuth: ev.profile.workAuth });

    const qBy = new Map(q.assessment.matches.map((m) => [m.requirementId, m]));
    const pairs: LevelPair[] = [];
    const diffs: string[] = [];
    for (const m of refMatches) {
      const qm = qBy.get(m.requirementId);
      if (!qm) continue;
      pairs.push({ id: m.requirementId, candidate: qm.level, reference: m.level });
      counterQ += qm.counter.length;
      counterR += m.counter.length;
      scoredReqs++;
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

  const report = [
    `# Eval 1 — quick read vs a ${reference} reference`,
    ``,
    `${reads.length} read(s), the same requirements scored both ways. Bias above 0 means the quick read scores higher (more generous) than the reference.`,
    ``,
    `- levels: ${describe(agreement(all))}`,
    `- verdict agrees: ${verdictAgree}/${reads.length}`,
    `- "what decides this application" (top 2) shared: ${pct(decisive.reduce((a, b) => a + b, 0) / decisive.length)}`,
    `- counter-evidence per requirement: quick ${(counterQ / Math.max(1, scoredReqs)).toFixed(2)}, reference ${(counterR / Math.max(1, scoredReqs)).toFixed(2)} (the batch risk: does one call squeeze out what cuts against you?)`,
    ``,
    `## Per read — every disagreement, for a human to judge`,
    ...lines,
  ].join("\n");
  console.log(report);
  console.log(`\nwritten to ${writeReport("reads", report)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
