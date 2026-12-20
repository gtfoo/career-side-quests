/**
 * Eval 3, part two — did the agents keep their rules on real calls?
 *
 *   npm run eval:calls          (no model calls; reads the owner-mode export)
 *
 * Runs the literal rule checks in src/lib/evals/callRules.ts over every
 * stored interview and coach call, and summarises reply latency from the
 * timings each transcript carries. A hit is a lead, quoted with its time, for
 * a person to confirm — the patterns are narrow on purpose.
 */
import { checkCall, spread, type Line } from "../../src/lib/evals/callRules";
import { stamp } from "../../src/lib/voice/timing";
import { loadKept, writeReport } from "./load";

const kept = loadKept();
const out: string[] = ["# Eval 3 — rules on real calls, and latency", ""];
const latency: Record<string, number[]> = { interviewer: [], coach: [] };
let calls = 0;
let flagged = 0;

const report = (label: string, agent: "interviewer" | "coach", lines: Line[], replies: number[]) => {
  calls++;
  latency[agent]!.push(...replies);
  const hits = checkCall(lines, agent);
  if (hits.length) flagged++;
  out.push(`- ${label}: ${hits.length ? `${hits.length} lead(s)` : "no rule hits"}`);
  for (const h of hits) out.push(`  - [${h.at !== undefined ? stamp(h.at) : "?"}] ${h.rule}: "${h.text}"`);
};

for (const i of kept.interviews) {
  const t = i.payload.turns;
  report(
    `interview ${i.payload.endedAt}`,
    "interviewer",
    t.map((x) => ({ role: x.role, text: x.text, at: x.t })),
    t.map((x) => x.afterText).filter((x): x is number => x !== undefined),
  );
}
for (const c of kept.calls) {
  const caps = c.payload.captions as Array<Line & { afterText?: number }>;
  report(
    `${c.payload.mode} call ${c.ref.split("|")[1] ?? c.ref}`,
    "coach",
    caps,
    caps.map((x) => x.afterText).filter((x): x is number => x !== undefined),
  );
}

out.splice(2, 0, `${calls} call(s) checked, ${flagged} with something to look at.`, "");
out.push("", "## Reply latency (after the candidate's words were transcribed)");
for (const [agent, xs] of Object.entries(latency)) {
  const s = spread(xs);
  out.push(s ? `- ${agent}: median ${s.median.toFixed(1)}s · 90th percentile ${s.p90.toFixed(1)}s · slowest ${s.max.toFixed(1)}s over ${s.n} replies` : `- ${agent}: no timed replies yet`);
}
const text = out.join("\n");
console.log(text);
console.log(`\nwritten to ${writeReport("calls", text)}`);
