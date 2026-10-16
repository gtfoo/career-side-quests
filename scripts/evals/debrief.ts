/**
 * Eval 2 — does the debrief score answers the way the owner would?
 *
 *   npm run eval:debrief                       stored debriefs vs your scores (no model calls)
 *   npm run eval:debrief -- --rescore --allow-spend [--models a,b]
 *
 * The logic is src/lib/evals/free.ts (debriefVsLabels) and paid.ts
 * (rescoreDebriefs), shared with the admin page.
 */
import { requireExplicitApproval } from "../../src/lib/spend";
import { debriefVsLabels } from "../../src/lib/evals/free";
import { rescoreDebriefs } from "../../src/lib/evals/paid";
import { agreement, describe, pct, type LevelPair } from "../../src/lib/evals/metrics";
import { readFor } from "../../src/lib/evals/types";
import { arg, loadKept, useEvalAnthropicKey, writeReport } from "./load";

requireExplicitApproval();
useEvalAnthropicKey();

async function main() {
  const kept = loadKept();
  const labelled = kept.interviews.filter((i) => kept.labels.has(i.payload.endedAt));
  if (!labelled.length) {
    console.log(`${kept.interviews.length} interviews in the export, none scored by you yet. Set "Your score (eval)" on a debrief, then export again.`);
    return;
  }
  const levels: LevelPair[] = [];
  const practise: number[] = [];
  const lines: string[] = [];
  let models = new Set<string>();
  for (const interview of labelled) {
    const stored = kept.debriefs.get(interview.payload.endedAt);
    const read = readFor(kept, interview);
    if (!stored || !read) {
      lines.push(`- ${interview.payload.endedAt}: skipped (${!stored ? "no stored debrief" : "no matching read"})`);
      continue;
    }
    const v = debriefVsLabels(stored, kept.labels.get(interview.payload.endedAt)!, read.payload.result.target);
    levels.push(...v.levels);
    practise.push(v.practiseOverlap);
    if (stored.modelSpec) models.add(stored.modelSpec);
    lines.push(`- ${interview.payload.endedAt} · ${read.payload.result.target.title}: ${describe(v.agreement)}; your practise-first ${v.humanPractise.join(", ") || "none"}, shipped ${stored.practise.join(", ") || "none"}`);
  }
  let report = [
    `# Eval 2 — debrief vs the owner's scores`,
    ``,
    `${labelled.length} interview(s) you scored. Bias above 0 means the debrief scores answers higher than you do.`,
    ``,
    `**As shipped** (${[...models].join(", ") || "model not recorded"})`,
    `  levels: ${describe(agreement(levels))}`,
    `  your practise-first it also picked: ${pct(practise.reduce((a, b) => a + b, 0) / Math.max(1, practise.length))}`,
    ``,
    `## Per interview`,
    ...lines,
  ].join("\n");
  if (process.argv.includes("--rescore")) {
    const r = await rescoreDebriefs(kept, { models: arg("models")?.split(",").map((s) => s.trim()) });
    report += `\n\n${r.report}`;
  }
  console.log(report);
  console.log(`\nwritten to ${writeReport("debrief", report)}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
