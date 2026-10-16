/**
 * Eval 2 — does the debrief score answers the way the owner would?
 *
 *   npm run eval:debrief                         stored debriefs vs your scores (no model calls)
 *   npm run eval:debrief -- --rescore --allow-spend [--models a,b]
 *                                                also re-score each interview on each model
 *
 * Ground truth is the owner's own score per requirement ("Your score (eval)"
 * on the debrief page, owner mode). A human reference sidesteps the question
 * of which model should judge. --rescore adds the same transcripts scored on
 * each listed model — by default the fast model of BOTH labs — so a
 * disagreement can be told apart: one model's habit, or a hard transcript.
 *
 * Reported per source: level agreement (exact, within one, bias: positive
 * means the debrief scores higher than you — generous), whether it reached
 * the same "not covered" calls, and how much of your top-3 "practise first"
 * it also put in its top 3.
 */
import { requireExplicitApproval } from "../../src/lib/spend";
import { scoreInterview } from "../../src/lib/pipeline/debriefScore";
import type { Debrief } from "../../src/lib/pipeline/debrief";
import { agreement, describe, humanDebrief, overlap, pct, type HumanLabels, type LevelPair } from "../../src/lib/evals/metrics";
import { arg, hasKey, useEvalAnthropicKey, loadKept, readFor, writeReport } from "./load";

requireExplicitApproval();
useEvalAnthropicKey();

const DEFAULT_MODELS = "openai:gpt-5.4-mini,anthropic:claude-haiku-5-5";

function pairs(debrief: Debrief, labels: HumanLabels): { levels: LevelPair[]; coverage: [number, number] } {
  const levels: LevelPair[] = [];
  let agree = 0;
  let total = 0;
  for (const f of debrief.findings) {
    const l = labels[f.requirementId];
    if (l === undefined) continue;
    total++;
    if ((l === "nc") === !f.covered) agree++;
    if (l !== "nc") levels.push({ id: f.requirementId, candidate: f.covered ? f.spokenLevel : 0, reference: l });
  }
  return { levels, coverage: [agree, total] };
}

async function main() {
  const kept = loadKept();
  const rescore = process.argv.includes("--rescore");
  const models = (arg("models", DEFAULT_MODELS) ?? DEFAULT_MODELS).split(",").map((s) => s.trim()).filter(Boolean);

  const labelled = kept.interviews.filter((i) => kept.labels.has(i.payload.endedAt));
  if (!labelled.length) {
    console.log(
      `${kept.interviews.length} interviews in the export, none scored by you yet.\n` +
        `Open the debrief in owner mode, set "Your score (eval)" on each answer, then export again.`,
    );
    return;
  }

  type Source = { name: string; levels: LevelPair[]; coverage: [number, number]; practise: number[] };
  const sources = new Map<string, Source>();
  const add = (name: string, debrief: Debrief, labels: HumanLabels, humanPractise: string[]) => {
    const s = sources.get(name) ?? { name, levels: [], coverage: [0, 0], practise: [] };
    const p = pairs(debrief, labels);
    s.levels.push(...p.levels);
    s.coverage = [s.coverage[0] + p.coverage[0], s.coverage[1] + p.coverage[1]];
    s.practise.push(overlap(debrief.practise, humanPractise));
    sources.set(name, s);
  };

  const lines: string[] = [];
  for (const interview of labelled) {
    const labels = kept.labels.get(interview.payload.endedAt)!;
    const stored = kept.debriefs.get(interview.payload.endedAt);
    const read = readFor(kept, interview);
    if (!stored || !read) {
      lines.push(`- ${interview.payload.endedAt}: skipped (${!stored ? "no stored debrief" : "no matching read"})`);
      continue;
    }
    const { target, assessment } = read.payload.result;
    const human = humanDebrief(stored.findings, labels, target);
    add(`as shipped (${stored.modelSpec ?? "unknown model"})`, stored, labels, human.practise);
    lines.push(`- ${interview.payload.endedAt} · ${target.title}: your practise-first ${human.practise.join(", ") || "none"}; shipped ${stored.practise.join(", ") || "none"}`);

    if (rescore) {
      for (const spec of models) {
        if (!hasKey(spec)) {
          console.warn(`skipping ${spec}: no key for that provider here`);
          continue;
        }
        process.env.MODEL_DEBRIEF = spec;
        const d = await scoreInterview({
          target,
          cvMatches: assessment.matches,
          askedIds: interview.payload.askedIds,
          turns: interview.payload.turns,
        });
        add(`re-scored on ${spec}`, d, labels, human.practise);
      }
    }
  }

  const summary = [...sources.values()].map(
    (s) =>
      `**${s.name}**\n  levels: ${describe(agreement(s.levels))}\n  "not reached" calls agree: ${s.coverage[0]}/${s.coverage[1]}\n  your practise-first it also picked: ${pct(s.practise.reduce((a, b) => a + b, 0) / Math.max(1, s.practise.length))}`,
  );
  const report = [
    `# Eval 2 — debrief vs the owner's scores`,
    ``,
    `${labelled.length} interview(s) you scored. Bias above 0 means the debrief scores answers higher than you do.`,
    ``,
    ...summary,
    ``,
    `## Per interview`,
    ...lines,
  ].join("\n");
  console.log(report);
  console.log(`\nwritten to ${writeReport("debrief", report)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
