import { decisiveRequirements } from "@/lib/pipeline/aggregate";
import type { Assessment, Gap, JobTarget, Requirement } from "@/lib/schema";
import { cvOnly } from "./cvEdit";

/**
 * Read → what each voice agent is told. Pure, so it is testable without a
 * call, and deterministic, so the same read always briefs the same way.
 *
 * Dynamic variables reach the agent's system prompt as plain strings, so these
 * are compact text, not JSON. Everything quoted from the CV or the posting is
 * fenced and trimmed: it is the user's own material, and a line in a CV that
 * reads like an instruction must arrive as data. The agent prompts say so too.
 */

/** The parts of a read the voice features use. Works for quick and detailed. */
export type ReadForVoice = {
  mode?: "quick" | "detailed";
  target: JobTarget;
  assessment: Assessment;
  /** The CV text the read was scored against. Lets the coach rewrite real lines. */
  candidateText?: string;
};

/** Longest CV the coach is given. A one- or two-page CV is well under this. */
const CV_MAX = 15000;

/**
 * The CV as the coach sees it. Verbatim, because an edit must quote a line
 * exactly — so unlike the brief's quotes it is not trimmed or re-quoted. The
 * one thing removed is anything that could close the <cv> fence early.
 */
export function cvForCoach(candidateText: string | undefined): string {
  if (!candidateText) return "(not available — the CV view and edits are off for this call)";
  const cv = cvOnly(candidateText).replace(/<\/?cv>/gi, "");
  return cv.length > CV_MAX ? `${cv.slice(0, CV_MAX)}\n[…truncated]` : cv;
}

const VERDICT: Record<string, string> = {
  lock: "Lock — meets the bar as stated",
  stretch: "Stretch — not a lock, not a long shot",
  long_shot: "Long shot — a direct application is unlikely to land",
};

/** How the coach should talk about each kind of gap. */
const GAP_KIND: Record<Gap["kind"], string> = {
  rewrite:
    "wording — the read found related evidence, so the CV may be hiding it; offer to look at how it is phrased",
  read: "knowledge gap — closable with reading",
  drill: "needs practice, not a project",
  project: "capability gap — needs a real piece of work to show it",
  cannot_shortcut:
    "CANNOT BE SHORTCUT (years, a credential, a language) — say so plainly and do not suggest a workaround",
};

/** Trim and neutralise a quote so it cannot break out of its fence. */
export function fence(text: string, max = 180): string {
  const flat = text.replace(/\s+/g, " ").replace(/"/g, "'").trim();
  return `"${flat.length > max ? `${flat.slice(0, max - 1)}…` : flat}"`;
}

function scored(target: JobTarget): Requirement[] {
  return target.requirements.filter((r) => r.kind !== "eligibility");
}

function levelOf(read: ReadForVoice, id: string): number {
  return read.assessment.matches.find((m) => m.requirementId === id)?.level ?? 0;
}

/** The read's own top gaps, most decisive first — the same order the read uses. */
export function decisiveGaps(read: ReadForVoice, n = 3): string[] {
  return decisiveRequirements(read.target, read.assessment.matches).slice(0, n);
}

export function coachBrief(read: ReadForVoice): Record<string, string> {
  const { target, assessment: a } = read;
  const byId = new Map(target.requirements.map((r) => [r.id, r]));
  const matchOf = (id: string) => a.matches.find((m) => m.requirementId === id);
  const gapOf = (id: string) => a.gaps.find((g) => g.requirementId === id);

  const strengths = scored(target)
    .filter((r) => levelOf(read, r.id) >= 3)
    .map((r) => {
      const q = matchOf(r.id)?.supporting[0]?.quote;
      return `- ${r.id} ${r.text}${q ? ` — evidence: ${fence(q)}` : ""}`;
    });

  // The same two the read screen leads with, so the call and the page agree.
  const decisive = decisiveGaps(read, 2).map((id) => {
    const r = byId.get(id)!;
    const m = matchOf(id);
    const g = gapOf(id);
    const against = m?.counter.map((c) => c.observation).filter(Boolean)[0];
    const evidence = m?.supporting[0]?.quote;
    return [
      `- ${id} ${r.text} | level ${levelOf(read, id)} of 3${r.mustHave ? " | required" : ""}`,
      evidence ? `  evidence the read used: ${fence(evidence)}` : "  evidence the read used: none found",
      against ? `  what cuts against it: ${fence(against)}` : null,
      g ? `  kind of gap: ${GAP_KIND[g.kind]}` : null,
    ]
      .filter(Boolean)
      .join("\n");
  });

  const all = scored(target).map(
    (r) =>
      `${r.id} | ${r.mustHave ? "required" : "preferred"} | level ${levelOf(read, r.id)} | ${r.text}`,
  );

  const brief = [
    `VERDICT: ${VERDICT[a.verdict] ?? a.verdict}. ${a.carriesOver}% of the bar carries over (a supporting detail, not the headline).`,
    `ELIGIBILITY: ${a.eligibility.note ?? "no location or work-authorisation conditions found"}`,
    `READ TYPE: ${read.mode === "quick" ? "quick read (one pass; levels can run a little generous)" : "detailed read"}`,
    "",
    "STRENGTHS (level 3):",
    ...(strengths.length ? strengths : ["- none at level 3"]),
    "",
    "WHAT DECIDES THIS APPLICATION (the two the user's screen leads with; most decisive first):",
    ...(decisive.length ? decisive : ["- none — every requirement is evidenced"]),
    "",
    "ALL REQUIREMENTS (id | required? | level 0-3 | requirement):",
    ...all,
  ].join("\n");

  return {
    mode: "walkthrough",
    role_title: target.title,
    company: target.company ?? "the company",
    brief,
    cv: cvForCoach(read.candidateText),
  };
}

/**
 * The mock interview, decided before the call so the debrief can score the
 * same requirements that were asked about. Deterministic: same read, same plan.
 */
export type InterviewPlan = {
  /** Requirement ids the recruiter covers (relevant experience). */
  recruiterIds: string[];
  /** Requirement ids the hiring manager digs into. */
  hmIds: string[];
  dynamicVariables: Record<string, string>;
};

export function interviewPlan(read: ReadForVoice): InterviewPlan {
  const { target } = read;
  const reqs = scored(target);
  const byWeight = [...reqs].sort(
    (x, y) =>
      y.weight * (y.mustHave ? 2 : 1) - x.weight * (x.mustHave ? 2 : 1) ||
      x.id.localeCompare(y.id),
  );
  const recruiterIds = byWeight.slice(0, 2).map((r) => r.id);

  // The hiring manager tests the read's decisive gaps, plus its strongest
  // requirement — an interview that only probes weaknesses is not a realistic
  // one, and the strength is where "undersold" shows up.
  const decisive = decisiveGaps(read, 2);
  const strongest = [...reqs]
    .filter((r) => !decisive.includes(r.id))
    .sort((x, y) => levelOf(read, y.id) - levelOf(read, x.id) || y.weight - x.weight)[0];
  const hmIds = [...decisive, ...(strongest ? [strongest.id] : [])];

  const byId = new Map(reqs.map((r) => [r.id, r]));
  const line = (id: string) => {
    const r = byId.get(id)!;
    return `- ${r.text} (the posting says: ${fence(r.quote, 140)})`;
  };

  const gated = target.requirements.some((r) => r.kind === "eligibility");
  const logistics = [
    "- Notice period or earliest start date.",
    gated && target.locations.length
      ? `- Whether they are authorised to work in ${target.locations.join(" / ")}. Ask only that — never ask about nationality, citizenship or immigration history.`
      : null,
  ].filter(Boolean);

  const recruiter_plan = [
    "1. Background: ask them to walk you through their background briefly.",
    "2. Relevant experience — one question each:",
    ...recruiterIds.map(line),
    `3. Motivation: why this role, and why ${target.company ?? "this company"}.`,
    "4. Logistics:",
    ...logistics,
  ].join("\n");

  const hm_plan = [
    "Dig into each of these. For each: ask for one specific example (the situation, what they did, the result). If the answer is vague, ask one follow-up for specifics, then move on.",
    ...hmIds.map(line),
    "Close by asking: do you have any questions for me?",
  ].join("\n");

  return {
    recruiterIds,
    hmIds,
    dynamicVariables: {
      role_title: target.title,
      company: target.company ?? "the company",
      recruiter_plan,
      hm_plan,
    },
  };
}
