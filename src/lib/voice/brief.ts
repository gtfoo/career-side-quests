import { decisiveRequirements } from "@/lib/pipeline/aggregate";
import type { Assessment, Gap, JobTarget, Requirement } from "@/lib/schema";
import { STAR_PARTS, clock, delivery, type Debrief, type Star, type Turn } from "@/lib/pipeline/debrief";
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
  /** On a re-check: each requirement's level before it. The coach follows up instead of starting over. */
  previous?: Record<string, number>;
  /** On a re-check: what the coaching session before it covered. From the browser; fenced as data. */
  lastSession?: LastSession;
};

/**
 * The coach's memory of the session before a re-check (owner, 2026-10-17).
 * Built in the browser from what it already holds — nothing new is stored
 * on the server — and rendered here as fenced data, like every other line
 * that comes from the user.
 */
export type LastSession = {
  kind: "review" | "walkthrough";
  /** The coach's last lines in that call: where it named what to practise. */
  closing: string[];
  /** CV edits accepted at the re-check. */
  edits: Array<{ original: string; proposed: string }>;
  /** Statements the user ticked as evidence. */
  ticked: string[];
  /** The interview debrief, when that session reviewed one. */
  debrief?: Debrief;
};

function lastSessionLines(read: ReadForVoice): string[] {
  const s = read.lastSession;
  if (!s) return [];
  const byId = new Map(read.target.requirements.map((r) => [r.id, r]));
  const lines = [
    "",
    `LAST SESSION (${s.kind === "review" ? "you reviewed their mock interview with them" : "the CV walkthrough"}):`,
  ];
  const edits = (s.edits ?? []).slice(0, 6);
  lines.push(edits.length ? "- CV edits they accepted:" : "- no CV edits accepted");
  for (const e of edits) lines.push(`  ${fence(String(e.original ?? ""), 120)} -> ${fence(String(e.proposed ?? ""), 160)}`);
  const ticked = (s.ticked ?? []).slice(0, 6);
  if (ticked.length) {
    lines.push("- statements they ticked to count as evidence:");
    for (const t of ticked) lines.push(`  ${fence(String(t), 160)}`);
  }
  const d = s.debrief;
  if (s.kind === "review" && d?.findings?.length) {
    lines.push("- what the interview debrief said to practise:");
    for (const id of (d.practise ?? []).slice(0, 3)) {
      const f = d.findings.find((x) => x.requirementId === id);
      if (!f) continue;
      const missing = f.star ? STAR_PARTS.filter((p) => !f.star![p]) : [];
      lines.push(
        `  ${id} ${byId.get(id)?.text ?? f.requirement}: ${f.covered ? `level ${f.spokenLevel} of 3 out loud` : "not reached"}${missing.length ? `; STAR-R missing: ${missing.join(", ")}` : ""}`,
      );
    }
  }
  const closing = (s.closing ?? []).slice(-3);
  if (closing.length) {
    lines.push("- how you closed that call (your own last lines):");
    for (const c of closing) lines.push(`  ${fence(String(c), 240)}`);
  }
  return lines;
}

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

  // After a re-check the walkthrough has been done: starting it again from
  // the top is what made the coach feel like a loop. Follow up instead.
  const prev = read.previous;
  const moved = prev
    ? scored(target)
        .filter((r) => r.id in prev && levelOf(read, r.id) !== prev[r.id])
        .map((r) => ({ r, from: prev[r.id]!, to: levelOf(read, r.id) }))
    : [];
  const up = moved.filter((m) => m.to > m.from).length;
  const sinceRecheck = prev
    ? [
        "",
        "SINCE THE RE-CHECK (they had a coaching session with you, edited their CV and re-checked):",
        ...(moved.length
          ? moved.map((m) => `- ${m.r.id} ${m.r.text}: level ${m.from} -> ${m.to}`)
          : ["- no level changed"]),
      ]
    : [];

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
    ...sinceRecheck,
    ...(prev ? lastSessionLines(read) : []),
  ].join("\n");

  return {
    mode: prev ? "followup" : "walkthrough",
    opening: !prev
      ? `Hi, I'm your AI coach. I've gone through your CV against the ${target.title} role, and two things really decide this one. Want to go through them?`
      : up
        ? `Welcome back. Your re-check moved ${up === 1 ? "one requirement" : `${up} requirements`} up.${read.lastSession?.closing?.length ? " And we left off on one thing to practise. Want to pick that up, or go straight to another mock interview?" : " Want to practise saying it in the mock interview next, or is there something else on your CV to fix first?"}`
        : `Welcome back. The re-check didn't move anything this time.${read.lastSession?.closing?.length ? " We can look at why, or pick up the thing we left off on. Which would you like?" : " Want to look at why, or go practise the interview?"}`,
    role_title: target.title,
    company: target.company ?? "the company",
    brief,
    cv: cvForCoach(read.candidateText),
    // Every variable the prompt names must be sent, in both modes.
    debrief: "(none — this call is the walkthrough, not an interview review)",
    transcript: "(none)",
    review_plan: "(none — this call is the walkthrough, not an interview review)",
    // The prompt tells the coach to write a missing figure as {{placeholder}},
    // and ElevenLabs reads any {{name}} as a variable to fill. Filling it with
    // itself keeps the instruction readable and the variable never missing.
    placeholder: "{{placeholder}}",
  };
}

/** Longest transcript the coach is given; a 25-minute interview is well under. */
const TRANSCRIPT_MAX = 20000;

const COMPARISON: Record<string, string> = {
  undersold: "UNDERSOLD — the CV shows more than they said; the cheapest fix",
  unsupported: "UNSUPPORTED — said more than the CV shows; get it onto the CV or expect to be pressed",
  consistent: "consistent with the CV",
};

/**
 * The coach, reviewing a mock interview. Same agent, same voice, mode
 * "debrief": it gets the read, the verified findings and the transcript, so
 * it can say "at 4:10 you said…" and be right. The findings are what plain
 * code kept after checking every quote against the user's own turns; the
 * coach talks about those, not its own fresh judgement of the transcript.
 */
/**
 * One line per example: each STAR-R part as their words, or MISSING. Words,
 * not symbols, because the coach reads it; quotes fenced like every other
 * line of theirs.
 */
function starLine(star: Star): string {
  return STAR_PARTS.map((p) => `${p} ${star[p] ? fence(star[p]!, 120) : "MISSING"}`).join("; ");
}

/**
 * How long a review runs and what it covers. The short test round (owner,
 * 2026-10-17) exists so a change can be tried in minutes: the CV, the one
 * interview question, done. The page ends it at 10 minutes (CallClock).
 */
const REVIEW_PLAN_FULL =
  "Aim for about fifteen minutes and follow their lead if they want to focus on one thing. The call is cut off at 25 minutes (1500 seconds). After about 20 minutes (1200 seconds), stop starting new points: name the one thing to practise, tell them about \"Re-check my fit\" if they changed anything, and close. Never let the call be cut off mid-point. Work through every step of \"How to run it\" below.";
const REVIEW_PLAN_SHORT =
  "This is a SHORT TEST ROUND: about 8 minutes, ended at 10 (600 seconds). The interview had one question. Do only two things, in this order: (1) the CV — put on it the one thing they said in the interview that it lacks most (step 2 below); (2) that one question — review it with STAR-R and have them retry it once, out loud (step 3 below). Keep what went well to one sentence, and skip steps 4 and 5 and the delivery point unless they ask. After 7 minutes (420 seconds), close: the one thing to practise, and \"Re-check my fit\" if they changed anything.";

export function debriefBrief(
  read: ReadForVoice,
  debrief: Debrief,
  turns: Turn[],
  opts: { short?: boolean } = {},
): Record<string, string> {
  const base = coachBrief(read);
  const practise = new Set(debrief.practise);
  const findings = debrief.findings.map((f) =>
    [
      `- ${f.requirementId} ${f.requirement}${practise.has(f.requirementId) ? " | PRACTISE FIRST" : ""}`,
      f.covered
        ? `  in the interview: level ${f.spokenLevel} of 3${f.quote ? `, at ${clock(f.t)} they said ${fence(f.quote)}` : ", no answer that showed it"}`
        : "  in the interview: not reached",
      `  on the CV: level ${f.cvLevel} of 3${f.cvQuote ? ` — ${f.cvQuoteSaid ? "from something they said in a coach call, NOT on the CV yet: " : ""}${fence(f.cvQuote)}` : ""}`,
      f.comparison ? `  comparison: ${COMPARISON[f.comparison]}` : null,
      f.covered && f.star ? `  STAR-R of their example: ${starLine(f.star)}` : null,
      f.covered ? `  a stronger answer would include: ${fence(f.missing, 240)}` : null,
    ]
      .filter(Boolean)
      .join("\n"),
  );

  const lines = turns.map(
    (t) =>
      `[${clock(t.t)}] ${t.role === "user" ? "CANDIDATE" : "INTERVIEWER"}: ${t.text.replace(/<\/?transcript>/gi, "").replace(/\s+/g, " ")}`,
  );
  let transcript = lines.join("\n");
  if (transcript.length > TRANSCRIPT_MAX) transcript = `${transcript.slice(0, TRANSCRIPT_MAX)}\n[…truncated]`;

  // Delivery is counted in code, so the coach can answer "too many ums?"
  // with numbers instead of an impression.
  const d = debrief.delivery ?? delivery(turns);
  const deliveryLines = d.answers.length
    ? [
        "",
        `DELIVERY (counted, not judged): ${d.fillersPer100} fillers (um, uh…) and ${d.phrasesPer100} filler phrases ("you know", "I'll say", "basically"…) per 100 words; ${d.restarts} restarts (a word cut off or repeated); ${d.longPauses} mid-answer pauses of 3 seconds or more${d.medianThink !== null ? `; median ${d.medianThink.toFixed(1)}s before starting an answer` : ""}. Under 3 fillers per 100 words is typical of a practised answer; a few seconds to think before answering is normal and fine. Pause timings are from the microphone level, so approximate.`,
        ...d.answers.map(
          (x) =>
            `- answer at ${clock(x.t)}: ${x.seconds !== null ? `${Math.round(x.seconds)}s, ` : ""}${x.words} words, ${x.fillers} fillers, ${x.phrases} filler phrases, ${x.restarts} restarts${x.longPauses ? `, ${x.longPauses} long pause(s), longest ${x.longestPause?.toFixed(1)}s` : ""}${x.thinkSecs !== null ? `, ${x.thinkSecs.toFixed(1)}s before starting` : ""}${d.long.includes(x.turnId) ? " — LONG (over 2 minutes)" : ""}`,
        ),
      ]
    : [];

  const undersold = debrief.findings.some((f) => f.comparison === "undersold");
  return {
    ...base,
    mode: "debrief",
    review_plan: opts.short ? REVIEW_PLAN_SHORT : REVIEW_PLAN_FULL,
    opening: undersold
      ? "Hi, I'm your coach. I've been through your interview with Sarah and your CV. There's one place you undersold yourself, and that's the easiest thing to fix. Want to start there?"
      : "Hi, I'm your coach. I've been through your interview with Sarah and your CV. A few things went well, a couple are worth practising, and some of what you said belongs on your CV. Want to go through it?",
    debrief: [...(findings.length ? findings : ["(no findings)"]), ...deliveryLines].join("\n"),
    transcript,
  };
}

/**
 * The mock interview, decided before the call so the debrief scores the same
 * requirements that were asked about. Deterministic: same read, same plan.
 *
 * One interviewer — a hiring manager who also covers what a recruiter screen
 * would (background, motivation, logistics). A handoff between two agents was
 * the original design; collapsing it (owner, 2026-10-15) removes a point
 * where the plan could be lost between agents, and is closer to a first-round
 * call at a small company.
 */
export type InterviewPlan = {
  /** Every requirement the interview asks about, in the order asked. */
  askedIds: string[];
  dynamicVariables: Record<string, string>;
};

/**
 * How the interview is paced. The full round's numbers used to be written
 * into the hiring manager's prompt; they are sent per call so the short test
 * round (owner, 2026-10-17) can use the same agent. The page ends a short
 * round at 7 minutes (CallClock).
 */
const TIME_PLAN_FULL = [
  "The interview should take about 20 minutes, and the call is cut off at 30, so pace it:",
  "  - By about 12 minutes (720 seconds), be on section 3 of the plan. If you are not, skip the rest of section 2.",
  "  - By about 20 minutes (1200 seconds), move to motivation, logistics and the close, even if a section is unfinished.",
  "  - After 25 minutes (1500 seconds), go straight to the close: thank them and end the call. Never let the call be cut off mid-question.",
  "  - Say the time out loud when it starts to matter, the way a real interviewer would: from about 18 minutes, before a question, \"We've got about ten minutes left, so let's keep this one short\"; from about 23 minutes, \"We're nearly out of time, so one last question.\"",
].join("\n");
const TIME_PLAN_SHORT =
  "This is a SHORT TEST ROUND with one question: about 5 minutes, ended at 7 (420 seconds). Keep every turn short. After 5 minutes (300 seconds), go straight to the close.";

export function interviewPlan(read: ReadForVoice, opts: { short?: boolean } = {}): InterviewPlan {
  const { target } = read;
  const reqs = scored(target);
  const byWeight = [...reqs].sort(
    (x, y) =>
      y.weight * (y.mustHave ? 2 : 1) - x.weight * (x.mustHave ? 2 : 1) ||
      x.id.localeCompare(y.id),
  );

  // The decisive gaps get the hardest probing; the strongest requirement is
  // asked too — an interview that only probes weaknesses is not a realistic
  // one, and a strength is where "undersold" shows up.
  const decisive = decisiveGaps(read, 2);
  const strongest = [...reqs]
    .filter((r) => !decisive.includes(r.id))
    .sort((x, y) => levelOf(read, y.id) - levelOf(read, x.id) || y.weight - x.weight)[0];
  const experience = byWeight
    .map((r) => r.id)
    .filter((id) => !decisive.includes(id) && id !== strongest?.id)
    .slice(0, 1);
  // The short test round asks the one requirement that decides the most.
  const only = decisive[0] ?? byWeight[0]?.id;
  const askedIds = opts.short
    ? only ? [only] : []
    : [...experience, ...decisive, ...(strongest ? [strongest.id] : [])];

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

  const interview_plan = opts.short ? [
    "1. Opening: introduce yourself in one sentence and say this is a short practice round with one question. Skip the background question.",
    "2. The one question: ask for one specific example (the situation, what they personally did, the result). If the answer is vague, ask one follow-up for specifics:",
    ...askedIds.map(line),
    "3. Then ask one reflection question: what they learned from it, or what they would do differently next time. Accept the answer without comment.",
    "4. Close: thank them and end the call. No motivation, logistics or questions for you in this round.",
  ].join("\n") : [
    "1. Opening: ask them to walk you through their background briefly.",
    "2. Relevant experience — one question each, a specific example each:",
    ...[...experience, ...(strongest ? [strongest.id] : [])].map(line),
    "3. The areas that matter most for this role. Dig into each: ask for one specific example (the situation, what they personally did, the result). If the answer is vague, ask one follow-up for specifics, then move on:",
    ...decisive.map(line),
    // Reflection (owner, 2026-10-17): the R in STAR-R. Asked once, so every
    // interview gives the coach a reflection to review.
    "Once in the interview, right after their most specific example so far, ask one reflection question: what they learned from it, or what they would do differently next time. Ask it once only, accept the answer without comment, and skip it if you are already short of time.",
    `4. Motivation: why this role, and why ${target.company ?? "this company"}.`,
    "5. Logistics:",
    ...logistics,
    "6. Close: ask whether they have any questions for you, answer briefly and generically, thank them, and end the call.",
  ].join("\n");

  return {
    askedIds,
    dynamicVariables: {
      role_title: target.title,
      company: target.company ?? "the company",
      interview_plan,
      time_plan: opts.short ? TIME_PLAN_SHORT : TIME_PLAN_FULL,
      cv: cvForCoach(read.candidateText),
    },
  };
}
